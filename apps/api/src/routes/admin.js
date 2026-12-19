import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import {
    User, Area, Session, Parking, Business, AdminGeography, SurveyAssignment
} from '../models/index.js';
import {
    R, fail, ownerStatuses, surveyAssignmentStatuses,
    jurisdictionFilter, inJurisdiction, assertJurisdiction
} from '../services/domain.js';
import { parse, id, account, areaInput, pagination, password, adminOwnerInput } from '../services/validation.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, list, must, escapeRegex } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import { safeUser } from './auth.js';
import { resolveDistrict, isInsideVidarbha, findDistrictForPoint } from '../services/vidarbha.js';
import { initVidarbhaGeography } from '../services/vidarbha-db.js';
import { downloadImage } from '../services/storage.js';
import { config } from '../config/env.js';

export const adminRoutes = Router();
const admin = roles(R.A);
const staff = roles(R.A, R.T, R.S);

async function assignments(role, ids, s) {
    const unique = [...new Set(ids.map(String))];
    if (role !== R.S) {
        if (unique.length) fail(422, 'AREA_ASSIGNMENT', 'Only survey officers have assigned areas');
        return [];
    }
    if (unique.length && await Area.countDocuments({ _id: { $in: unique }, isActive: true }).session(s) !== unique.length)
        fail(422, 'AREA_ASSIGNMENT', 'Choose active survey areas');
    return unique;
}

async function retainAdmin(u, nextRole, active, s) {
    if (u.role === R.A && u.isActive && (nextRole !== R.A || !active)) {
        const n = await User.countDocuments({ role: R.A, isActive: true }).session(s);
        if (n <= 1) fail(409, 'LAST_ADMIN', 'Cannot disable or demote the last administrator');
        await User.updateMany({ role: R.A, isActive: true }, { $set: { updatedAt: new Date() } }, { session: s });
    }
}

function assertStaffJurisdictionAllowed(actor, targetJurisdiction) {
    const aj = actor.jurisdiction;
    if (!aj || !aj.level || aj.level === 'REGION') return;
    if (!targetJurisdiction || targetJurisdiction.level === 'REGION') {
        fail(403, 'JURISDICTION_ESCALATION', 'District-scoped administrators cannot grant region-wide jurisdiction');
    }
    for (const d of targetJurisdiction.districts || []) {
        assertJurisdiction(actor, { district: d }, `District ${d} lies outside your jurisdiction`);
    }
}

const revoke = (u, s) => Session.updateMany({ userId: u, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: s });

adminRoutes.get('/users', admin, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        role: account.shape.role.optional(),
        active: z.enum(['true', 'false']).optional(),
        areaId: id.optional(),
        district: z.string().max(80).optional(),
        q: z.string().max(100).optional()
    }).strict(), req.query);
    const f = {};
    if (q.role) f.role = q.role;
    if (q.active) f.isActive = q.active === 'true';
    if (q.areaId) f.areaIds = q.areaId;
    if (q.district) f['jurisdiction.districts'] = q.district;
    if (q.q) f.$or = ['name', 'email'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } }));

    const aj = req.user.jurisdiction;
    if (aj?.level === 'DISTRICT' && aj.districts?.length) {
        f['jurisdiction.districts'] = { $in: aj.districts };
        f.role = q.role || { $ne: R.O };
    }
    const a = await list(User, f, q);
    ok(res, a.data.map(safeUser), a.meta);
}));

adminRoutes.post('/users', admin, wrap(async (req, res) => {
    const b = parse(account, req.body);
    if (b.role === R.O) fail(422, 'INVALID_ROLE', 'Shop Owners must register through the Shop Owner portal');
    assertStaffJurisdictionAllowed(req.user, b.jurisdiction);
    const h = await argon2.hash(b.temporaryPassword, { type: argon2.argon2id });
    const u = await transaction(async (s) => {
        const areaIds = await assignments(b.role, b.areaIds, s);
        if (b.role === R.S && !areaIds.length && !b.jurisdiction?.districts?.length)
            fail(422, 'AREA_ASSIGNMENT', 'Assign at least one survey area or district jurisdiction');
        const [u] = await User.create([{
            name: b.name,
            email: b.email,
            phone: b.phone,
            role: b.role,
            areaIds,
            jurisdiction: b.jurisdiction,
            passwordHash: h,
            createdBy: req.user._id
        }], { session: s });
        await audit(req, s, 'USER', u._id, 'USER_CREATED', { role: u.role, areaIds, jurisdiction: u.jurisdiction });
        return u;
    });
    ok(res, safeUser(u), null, 201);
}));

adminRoutes.get('/users/:id', admin, wrap(async (req, res) => {
    const u = must(await User.findById(parse(id, req.params.id)));
    ok(res, safeUser(u));
}));

adminRoutes.patch('/users/:id', admin, wrap(async (req, res) => {
    const b = parse(account.omit({ email: true, temporaryPassword: true }).partial().strict(), req.body);
    if (b.role === R.O) fail(422, 'INVALID_ROLE', 'Cannot convert staff account to Shop Owner');
    if (b.jurisdiction) assertStaffJurisdictionAllowed(req.user, b.jurisdiction);
    const u = await transaction(async (s) => {
        const u = must(await User.findById(parse(id, req.params.id)).session(s));
        const newRole = b.role ?? u.role;
        const areaIds = await assignments(newRole, b.areaIds ?? (newRole === R.S ? u.areaIds : []), s);
        await retainAdmin(u, newRole, u.isActive, s);
        const before = { name: u.name, role: u.role, areaIds: u.areaIds, jurisdiction: u.jurisdiction };
        Object.assign(u, {
            name: b.name ?? u.name,
            phone: b.phone ?? u.phone,
            role: newRole,
            areaIds,
            ...(b.jurisdiction !== undefined ? { jurisdiction: b.jurisdiction } : {}),
            tokenVersion: u.tokenVersion + 1
        });
        await u.save({ session: s });
        await revoke(u._id, s);
        await audit(req, s, 'USER', u._id, 'USER_UPDATED', { before, after: { name: u.name, role: u.role, areaIds, jurisdiction: u.jurisdiction } });
        return u;
    });
    ok(res, safeUser(u));
}));

adminRoutes.patch('/users/:id/status', admin, wrap(async (req, res) => {
    const { active } = parse(z.object({ active: z.boolean() }).strict(), req.body);
    const u = await transaction(async (s) => {
        const u = must(await User.findById(parse(id, req.params.id)).session(s));
        await retainAdmin(u, u.role, active, s);
        if (active && u.role === R.S && u.areaIds?.length) await assignments(u.role, u.areaIds, s);
        u.isActive = active;
        u.tokenVersion++;
        await u.save({ session: s });
        await revoke(u._id, s);
        await audit(req, s, 'USER', u._id, 'USER_STATUS', { active });
        return u;
    });
    ok(res, safeUser(u));
}));

adminRoutes.post('/users/:id/reset-password', admin, wrap(async (req, res) => {
    const b = parse(z.object({ temporaryPassword: password }).strict(), req.body);
    const h = await argon2.hash(b.temporaryPassword, { type: argon2.argon2id });
    await transaction(async (s) => {
        const u = must(await User.findById(parse(id, req.params.id)).session(s));
        u.passwordHash = h;
        u.mustChangePassword = true;
        u.tokenVersion++;
        await u.save({ session: s });
        await revoke(u._id, s);
        await audit(req, s, 'USER', u._id, 'PASSWORD_RESET');
    });
    ok(res, { reset: true });
}));

// Survey Areas (hierarchical across Vidarbha)
adminRoutes.get('/areas', staff, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        q: z.string().max(100).optional(),
        district: z.string().max(80).optional(),
        division: z.string().max(80).optional(),
        taluka: z.string().max(80).optional(),
        surveyStatus: z.enum(surveyAssignmentStatuses).optional()
    }).strict(), req.query);

    const f = req.user.role === R.S
        ? { $or: [{ _id: { $in: req.user.areaIds || [] } }, { assignedOfficers: req.user._id }], isActive: true }
        : { ...jurisdictionFilter(req.user) };

    if (q.district) f.district = q.district;
    if (q.division) f.division = q.division;
    if (q.taluka) f.taluka = q.taluka;
    if (q.surveyStatus) f.surveyStatus = q.surveyStatus;
    if (q.q) f.$and = [...(f.$and || []), { $or: [{ name: { $regex: escapeRegex(q.q), $options: 'i' } }, { code: { $regex: escapeRegex(q.q), $options: 'i' } }] }];

    const a = await list(Area, f, q, { name: 1 });
    ok(res, a.data, a.meta);
}));

adminRoutes.post('/areas', admin, wrap(async (req, res) => {
    const b = parse(areaInput, req.body);
    let division = b.division;
    let district = b.district;
    if (district) {
        const d = resolveDistrict(district);
        if (!d) fail(422, 'INVALID_DISTRICT', 'Select a supported Vidarbha district');
        district = d.name;
        division = division || d.division;
    }
    if (district) assertJurisdiction(req.user, { division, district, taluka: b.taluka });
    if (b.boundary) {
        const pt = b.boundary.coordinates[0][0][0];
        if (!isInsideVidarbha(pt[1], pt[0])) fail(422, 'OUTSIDE_VIDARBHA', 'Survey area boundary must lie within Vidarbha');
    }

    const a = await transaction(async (s) => {
        const [a] = await Area.create([{
            ...b,
            division,
            district,
            createdBy: req.user._id,
            updatedBy: req.user._id
        }], { session: s });
        await audit(req, s, 'AREA', a._id, 'AREA_CREATED', { name: a.name, code: a.code, district }, a._id, district);
        return a;
    });
    ok(res, a, null, 201);
}));

adminRoutes.patch('/areas/:id', admin, wrap(async (req, res) => {
    const b = parse(areaInput.omit({ code: true }).partial().extend({ isActive: z.boolean().optional() }).strict(), req.body);
    const a = await transaction(async (s) => {
        const a = must(await Area.findById(parse(id, req.params.id)).session(s));
        if (a.district) assertJurisdiction(req.user, a);
        if (b.district) {
            const d = resolveDistrict(b.district);
            if (!d) fail(422, 'INVALID_DISTRICT', 'Select a supported Vidarbha district');
            b.district = d.name;
            b.division = b.division || d.division;
            assertJurisdiction(req.user, { division: b.division, district: b.district, taluka: b.taluka });
        }
        if (b.isActive === false && (await Parking.exists({ areaId: a._id, status: { $nin: ['INACTIVE', 'DEACTIVATED'] } }).session(s) || await User.exists({ areaIds: a._id, isActive: true }).session(s)))
            fail(409, 'AREA_IN_USE', 'Area has active parking or staff assignments');
        Object.assign(a, b, { updatedBy: req.user._id });
        await a.save({ session: s });
        await audit(req, s, 'AREA', a._id, 'AREA_UPDATED', b, a._id, a.district);
        return a;
    });
    ok(res, a);
}));

// Shop Owner & Business verification management (Regional / District Admin)
adminRoutes.get('/owners', admin, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        ownerStatus: z.enum(ownerStatuses).optional(),
        district: z.string().max(80).optional(),
        q: z.string().max(100).optional()
    }).strict(), req.query);

    const scope = jurisdictionFilter(req.user);
    const bizFilter = q.district ? { $and: [scope, { district: q.district }] } : scope;
    const matchedBusinesses = await Business.find(bizFilter).lean();
    const bizByOwner = new Map();
    for (const b of matchedBusinesses) {
        const k = String(b.ownerId);
        if (!bizByOwner.has(k)) bizByOwner.set(k, []);
        bizByOwner.get(k).push(b);
    }

    const userFilter = { role: R.O };
    if (q.ownerStatus) userFilter.ownerStatus = q.ownerStatus;
    if (q.q) userFilter.$or = ['name', 'email', 'phone'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } }));

    const j = req.user.jurisdiction;
    if (q.district || (j && j.level && j.level !== 'REGION')) {
        userFilter._id = { $in: [...bizByOwner.keys()] };
    }

    const a = await list(User, userFilter, q);
    const data = a.data.map(u => ({
        ...safeUser(u),
        ownerVerification: u.ownerVerification,
        businesses: bizByOwner.get(String(u._id)) || []
    }));
    ok(res, data, a.meta);
}));

adminRoutes.post('/owners', admin, wrap(async (req, res) => {
    const b = parse(adminOwnerInput, req.body);
    const dist = resolveDistrict(b.district);
    if (!dist) fail(422, 'INVALID_DISTRICT', 'Select a valid Vidarbha district');
    assertJurisdiction(req.user, { division: dist.division, district: dist.name, taluka: b.taluka });
    if (b.location) {
        const [lng, lat] = b.location.coordinates;
        const located = findDistrictForPoint(lat, lng);
        if (!isInsideVidarbha(lat, lng) || (located && located.name !== dist.name))
            fail(422, 'INVALID_LOCATION', 'Business pin must be in the selected district');
    }
    const passwordHash = await argon2.hash(b.temporaryPassword, { type: argon2.argon2id });
    const result = await transaction(async s => {
        const now = new Date(), actorId = req.user._id;
        const history = { action: 'ADMIN_CREATED', status: 'PENDING_VERIFICATION', actorId, comment: 'Administrator confirmed authorization to create account; owner declaration not yet recorded', at: now };
        const [u] = await User.create([{
            name: b.name, email: b.email, phone: b.phone, passwordHash,
            role: R.O, areaIds: [], createdBy: actorId, ownerStatus: 'PENDING_VERIFICATION',
            declarationAccepted: false, mustChangePassword: true, ownerVerification: { history: [history] }
        }], { session: s });
        const [biz] = await Business.create([{
            ownerId: u._id, name: b.businessName, category: b.businessCategory, address: b.businessAddress,
            division: dist.division, district: dist.name, taluka: b.taluka, city: b.city, locality: b.locality,
            ward: b.ward, location: b.location, phone: b.phone, email: b.email, website: b.website,
            verificationStatus: 'PENDING_VERIFICATION', declarationAccepted: false, history: [history]
        }], { session: s });
        u.businessIds = [biz._id];
        await u.save({ session: s });
        await audit(req, s, 'USER', u._id, 'OWNER_ADMIN_CREATED', { district: dist.name, businessId: biz._id, authorizationConfirmed: true }, null, dist.name);
        return { user: safeUser(u), business: biz };
    });
    ok(res, result, null, 201);
}));

const ownerTransitions = {
    review: { from: ['PENDING_VERIFICATION', 'RETURNED'], to: 'UNDER_REVIEW', reason: false },
    approve: { from: ['PENDING_VERIFICATION', 'UNDER_REVIEW'], to: 'ACTIVE', reason: false },
    return: { from: ['PENDING_VERIFICATION', 'UNDER_REVIEW'], to: 'RETURNED', reason: true },
    reject: { from: ['PENDING_VERIFICATION', 'UNDER_REVIEW'], to: 'REJECTED', reason: true },
    suspend: { from: ['VERIFIED', 'ACTIVE'], to: 'SUSPENDED', reason: true },
    restore: { from: ['SUSPENDED', 'RETURNED'], to: 'ACTIVE', reason: false }
};

adminRoutes.post('/owners/:id/:action', admin, wrap(async (req, res, next) => {
    const act = req.params.action;
    if (!ownerTransitions[act]) return next();
    const b = parse(z.object({ reason: z.string().trim().max(1000).optional(), comment: z.string().trim().max(1000).optional() }).strict(), req.body);
    const rule = ownerTransitions[act];
    const reason = b.reason || b.comment || '';
    if (rule.reason && !reason) fail(422, 'REASON_REQUIRED', 'A reason is required for this action');

    const result = await transaction(async (s) => {
        const u = must(await User.findOne({ _id: parse(id, req.params.id), role: R.O }).session(s));
        const businesses = await Business.find({ ownerId: u._id }).session(s);
        if (businesses.length && !businesses.some(biz => inJurisdiction(req.user, biz))) {
            fail(403, 'JURISDICTION_DENIED', 'Shop Owner businesses lie outside your jurisdiction');
        }
        if (['approve', 'restore'].includes(act) && u.declarationAccepted === false) fail(422, 'DECLARATION_REQUIRED', 'The owner must confirm their authorization declaration in My Business before activation');
        const cur = u.ownerStatus || 'PENDING_VERIFICATION';
        if (!rule.from.includes(cur)) fail(409, 'INVALID_STATE', `Cannot ${act} owner in ${cur} state`);

        u.ownerStatus = rule.to;
        if (act === 'suspend' || act === 'reject') {
            u.tokenVersion++;
            await revoke(u._id, s);
        }
        u.ownerVerification = u.ownerVerification || { history: [] };
        u.ownerVerification.reviewedBy = req.user._id;
        u.ownerVerification.reviewedAt = new Date();
        u.ownerVerification.reason = reason;
        u.ownerVerification.comments = b.comment || reason;
        u.ownerVerification.history.push({
            action: act.toUpperCase(),
            status: rule.to,
            actorId: req.user._id,
            reason,
            comment: b.comment,
            at: new Date()
        });
        await u.save({ session: s });

        for (const biz of businesses) {
            if (!inJurisdiction(req.user, biz)) continue;
            biz.verificationStatus = rule.to;
            if (rule.to === 'ACTIVE') {
                biz.verifiedBy = req.user._id;
                biz.verifiedAt = new Date();
            }
            biz.comments = b.comment || reason;
            biz.history.push({
                action: act.toUpperCase(),
                status: rule.to,
                actorId: req.user._id,
                reason,
                comment: b.comment,
                at: new Date()
            });
            await biz.save({ session: s });
        }

        await audit(req, s, 'USER', u._id, `OWNER_${act.toUpperCase()}`, { from: cur, to: rule.to, reason }, null, businesses[0]?.district);
        return { user: safeUser(u), ownerVerification: u.ownerVerification, businesses };
    });
    ok(res, result);
}));

adminRoutes.get('/businesses/:id/documents/:docIndex', admin, wrap(async (req, res) => {
    const biz = must(await Business.findById(parse(id, req.params.id)).lean());
    assertJurisdiction(req.user, biz);
    const doc = biz.evidenceDocs?.[Number(req.params.docIndex)];
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found');
    const bytes = await downloadImage(doc.key, config.serverless ? 3_000_000 : undefined);
    await audit(req, null, 'BUSINESS', biz._id, 'EVIDENCE_VIEWED', { label: doc.label }, null, biz.district);
    res.set('Cache-Control', 'private, no-store');
    ok(res, { image: 'data:image/jpeg;base64,' + bytes.toString('base64'), label: doc.label });
}));

// Administrative Geography (Maharashtra -> Vidarbha -> Division -> District -> Taluka)
adminRoutes.get('/geography', staff, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        level: z.enum(['STATE', 'REGION', 'DIVISION', 'DISTRICT', 'TALUKA', 'CITY_TOWN_VILLAGE', 'WARD_LOCALITY']).optional(),
        district: z.string().max(80).optional(),
        q: z.string().max(100).optional()
    }).strict(), req.query);
    const f = {};
    if (q.level) f.level = q.level;
    if (q.district) f.district = q.district;
    if (q.q) f.$or = ['name', 'marathiName', 'altNames', 'code'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } }));
    const a = await list(AdminGeography, f, q, { level: 1, name: 1 });
    ok(res, a.data, a.meta);
}));

adminRoutes.post('/geography/init-vidarbha', admin, wrap(async (req, res) => {
    if (req.user.jurisdiction?.level && req.user.jurisdiction.level !== 'REGION') {
        fail(403, 'JURISDICTION_DENIED', 'Only region-wide administrators can initialize Vidarbha administrative geography');
    }
    const summary = await initVidarbhaGeography({ dryRun: false });
    await audit(req, null, 'GEOGRAPHY', req.user._id, 'VIDARBHA_GEO_INITIALIZED', summary);
    ok(res, summary);
}));

// Survey Officer Assignments across Vidarbha
adminRoutes.get('/assignments', staff, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        officerId: id.optional(),
        district: z.string().max(80).optional(),
        status: z.enum(surveyAssignmentStatuses).optional(),
        targetType: z.enum(['DISTRICT', 'TALUKA', 'CITY', 'WARD', 'SURVEY_AREA', 'PARKING_INSPECTION']).optional()
    }).strict(), req.query);

    const f = req.user.role === R.S
        ? { officerId: req.user._id }
        : { ...jurisdictionFilter(req.user) };

    if (q.officerId && req.user.role !== R.S) f.officerId = q.officerId;
    if (q.district) f.district = q.district;
    if (q.status) f.status = q.status;
    if (q.targetType) f.targetType = q.targetType;

    const a = await list(SurveyAssignment, f, q, { createdAt: -1 });
    ok(res, a.data, a.meta);
}));

adminRoutes.post('/assignments', admin, wrap(async (req, res) => {
    const b = parse(z.object({
        officerId: id,
        targetType: z.enum(['DISTRICT', 'TALUKA', 'CITY', 'WARD', 'SURVEY_AREA', 'PARKING_INSPECTION']),
        division: z.string().trim().max(80).optional(),
        district: z.string().trim().max(80),
        taluka: z.string().trim().max(80).optional(),
        city: z.string().trim().max(120).optional(),
        ward: z.string().trim().max(80).optional(),
        areaId: id.optional(),
        parkingId: id.optional(),
        startDate: z.string().datetime().optional(),
        deadline: z.string().datetime().optional(),
        priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
        objectives: z.string().trim().max(1000).optional(),
        requiredEvidence: z.string().trim().max(500).optional()
    }).strict(), req.body);

    const dist = resolveDistrict(b.district);
    if (!dist) fail(422, 'INVALID_DISTRICT', 'Select a supported Vidarbha district');
    assertJurisdiction(req.user, { division: dist.division, district: dist.name, taluka: b.taluka });

    const officer = must(await User.findOne({ _id: b.officerId, role: R.S, isActive: true }));
    if (b.areaId) must(await Area.findOne({ _id: b.areaId, isActive: true }));
    if (b.parkingId) must(await Parking.findById(b.parkingId));

    const item = await transaction(async (s) => {
        const [item] = await SurveyAssignment.create([{
            ...b,
            division: dist.division,
            district: dist.name,
            assignedBy: req.user._id,
            status: 'ASSIGNED',
            history: [{ status: 'ASSIGNED', remarks: b.objectives || 'Assigned', actorId: req.user._id, at: new Date() }]
        }], { session: s });
        if (b.areaId) {
            await Area.updateOne(
                { _id: b.areaId },
                { $addToSet: { assignedOfficers: officer._id }, $set: { surveyStatus: 'ASSIGNED' } },
                { session: s }
            );
        }
        await audit(req, s, 'SURVEY_ASSIGNMENT', item._id, 'ASSIGNMENT_CREATED', {
            officerId: officer._id,
            targetType: b.targetType,
            district: dist.name
        }, b.areaId || null, dist.name);
        return item;
    });
    ok(res, item, null, 201);
}));

adminRoutes.patch('/assignments/:id', roles(R.A, R.S), wrap(async (req, res) => {
    const b = parse(z.object({
        status: z.enum(surveyAssignmentStatuses),
        completionRemarks: z.string().trim().max(1000).optional()
    }).strict(), req.body);

    const item = await transaction(async (s) => {
        const filter = req.user.role === R.S
            ? { _id: parse(id, req.params.id), officerId: req.user._id }
            : { _id: parse(id, req.params.id), ...jurisdictionFilter(req.user) };
        const item = must(await SurveyAssignment.findOne(filter).session(s));
        const before = item.status;
        if (req.user.role === R.S && ['VERIFIED', 'CLOSED'].includes(b.status)) {
            fail(403, 'FORBIDDEN', 'Only administrators can verify or close survey assignments');
        }
        item.status = b.status;
        if (b.completionRemarks !== undefined) item.completionRemarks = b.completionRemarks;
        item.history.push({ status: b.status, remarks: b.completionRemarks, actorId: req.user._id, at: new Date() });
        await item.save({ session: s });
        if (item.areaId) {
            await Area.updateOne(
                { _id: item.areaId },
                {
                    $set: {
                        surveyStatus: b.status,
                        ...(b.status === 'VERIFIED' ? { actualCompletionDate: new Date(), progressPercent: 100 } : {}),
                        ...(b.status === 'IN_PROGRESS' ? { progressPercent: 50 } : {}),
                        ...(b.status === 'SURVEY_COMPLETED' ? { progressPercent: 90, lastSurveyDate: new Date() } : {})
                    }
                },
                { session: s }
            );
        }
        await audit(req, s, 'SURVEY_ASSIGNMENT', item._id, 'ASSIGNMENT_UPDATED', { before, after: b.status }, item.areaId || null, item.district);
        return item;
    });
    ok(res, item);
}));
