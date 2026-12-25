import { assertNoRestrictedZone } from '../services/restricted-zones.js';
import { areaSqMeters, publicCode } from '../services/regulations.js';
import { Router } from 'express';
import { z } from 'zod';
import {
    Parking, ParkingRevision, Media, Review, Audit, User, Report, Business
} from '../models/index.js';
import {
    R, statuses, roleScope, rules, fail, jurisdictionFilter, assertJurisdiction
} from '../services/domain.js';
import { parse, survey, id, version, action, queryParking, pagination } from '../services/validation.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, list, must } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import {
    scoped, surveyScope, record, areaCheck, draft, updateRecord,
    lifecycle, filters, detail, auditScope, resolveParkingGeo
} from '../services/parking.js';
import { resolveDistrict } from '../services/vidarbha.js';

export const parkingRoutes = Router();
const staff = roles(R.A, R.T, R.S);
const editor = roles(R.A, R.S);

parkingRoutes.get('/dashboard', staff, wrap(async (req, res) => {
    const scope = req.user.role === R.S ? await surveyScope(req, {}) : roleScope(req.user);
    const counts = Object.fromEntries(await Promise.all(statuses.map(async status => [
        status,
        await Parking.countDocuments({ $and: [scope, { status }] })
    ])));
    const [flagged, capacity] = await Promise.all([
        Parking.countDocuments({ $and: [scope, { 'safetyFlag.active': true, status: 'PUBLISHED' }] }),
        Parking.aggregate([
            { $match: { $and: [scope, { status: 'PUBLISHED', isDemo: { $ne: true } }] } },
            {
                $group: {
                    _id: null,
                    total: { $sum: '$capacity.total' },
                    car: { $sum: '$capacity.car' },
                    bike: { $sum: '$capacity.bike' },
                    unknownSplit: {
                        $sum: {
                            $cond: [{ $or: [{ $eq: [{ $ifNull: ['$capacity.car', null] }, null] }, { $eq: [{ $ifNull: ['$capacity.bike', null] }, null] }] }, 1, 0]
                        }
                    }
                }
            }
        ])
    ]);
    const extra = req.user.role === R.A ? {
        activeSurveyOfficers: await User.countDocuments({ role: R.S, isActive: true }),
        pendingReports: await Report.countDocuments({ ...jurisdictionFilter(req.user), status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED'] } }),
        pendingOwners: await User.countDocuments({ role: R.O, ownerStatus: { $in: ['PENDING_VERIFICATION', 'UNDER_REVIEW'] } }),
        pendingRevisions: await ParkingRevision.countDocuments({ status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } }),
        reverificationDue: await Parking.countDocuments({ $and: [scope, { status: 'PUBLISHED', isDemo: { $ne: true }, reverifyAt: { $lte: new Date() } }] })
    } : {};
    ok(res, { counts, flagged, capacity: capacity[0] || { total: 0, car: 0, bike: 0, unknownSplit: 0 }, ...extra });
}));

parkingRoutes.get('/parking', staff, wrap(async (req, res) => {
    const q = parse(queryParking, req.query);
    const f = req.user.role === R.S
        ? await surveyScope(req, filters(q))
        : scoped(req, filters(q));
    const a = await list(Parking, f, q);
    ok(res, a.data, a.meta);
}));

parkingRoutes.post('/parking', editor, wrap(async (req, res) => {
    const b = parse(survey.extend({ areaId: id }), req.body);
    const p = await transaction(async (s) => {
        const a = await areaCheck(req, b.areaId, s);
        const geo = resolveParkingGeo(b, a);
        const [p] = await Parking.create([{
            ...b,
            ...geo,
            ownershipType: 'GOVERNMENT',
            areaSqMeters: areaSqMeters(b.boundary),
            isDemo: a.code.startsWith('DEMO_'),
            createdBy: req.user._id,
            updatedBy: req.user._id
        }], { session: s });
        await audit(req, s, 'PARKING', p._id, 'CREATE_DRAFT', { name: p.name, district: geo.district }, p.areaId, geo.district);
        return p;
    });
    ok(res, detail(p, req.user), null, 201);
}));

parkingRoutes.get('/parking/:id', staff, wrap(async (req, res) => {
    const p = await record(req);
    const [media, business, revisions] = await Promise.all([
        Media.find({ parkingId: p._id, status: { $ne: 'DELETED' } }).select('-objectKey').lean(),
        p.businessId ? Business.findById(p.businessId).lean() : Promise.resolve(null),
        ParkingRevision.find({ parkingId: p._id }).sort({ revisionNumber: -1 }).limit(10).lean()
    ]);
    ok(res, { ...detail(p, req.user), media, business, revisions });
}));

parkingRoutes.patch('/parking/:id', editor, wrap(async (req, res) => {
    const { version: v, ...b } = parse(survey.extend({ version }), req.body);
    const p = await transaction(async (s) => {
        const p = await record(req, s);
        draft(p, v);
        if (p.ownershipType === 'BUSINESS') fail(403, 'FORBIDDEN', 'Shop Owner parking drafts are edited by the Shop Owner');
        const a = await areaCheck(req, b.areaId || p.areaId, s);
        const geo = resolveParkingGeo({ ...p.toObject(), ...b }, a);
        const n = await updateRecord(req, p, {
            ...b,
            ...geo,
            isDemo: p.isDemo || a.code.startsWith('DEMO_')
        }, s);
        await audit(req, s, 'PARKING', p._id, 'EDIT_DRAFT', { before: Object.fromEntries(Object.keys(b).map(k => [k, p[k]])), after: b }, n.areaId, n.district);
        return n;
    });
    ok(res, detail(p, req.user));
}));

for (const [act, rule] of Object.entries(rules)) {
    const allowedStaff = rule.roles.filter(r => [R.A, R.T, R.S].includes(r));
    if (!allowedStaff.length) continue;
    parkingRoutes.post(`/parking/:id/${act}`, roles(...allowedStaff), wrap(async (req, res) => {
        const b = parse(action, req.body);
        const p = await transaction(async (s) => lifecycle(req, await record(req, s), act, b, s));
        ok(res, detail(p, req.user));
    }));
}

parkingRoutes.get('/reviews', roles(R.A, R.T), wrap(async (req, res) => {
    const q = parse(pagination.extend({
        areaId: id.optional(),
        district: z.string().max(80).optional(),
        ownershipType: z.enum(['GOVERNMENT', 'BUSINESS']).optional(),
        status: z.enum(statuses).optional()
    }).strict(), req.query);
    const f = {
        $or: q.status ? [{ status: q.status }] : [{ status: { $in: ['SUBMITTED', 'UNDER_REVIEW'] } }, { status: 'PUBLISHED', 'safetyFlag.active': true }],
        ...(q.areaId ? { areaId: q.areaId } : {}),
        ...(q.district ? { district: q.district } : {}),
        ...(q.ownershipType ? { ownershipType: q.ownershipType } : {})
    };
    const a = await list(Parking, scoped(req, f), q);
    ok(res, a.data, a.meta);
}));

// Parking Revision queue & lifecycle (Traffic Police verify -> Regional Admin publish)
parkingRoutes.get('/revisions', roles(R.A, R.T), wrap(async (req, res) => {
    const q = parse(pagination.extend({
        status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'RETURNED', 'REJECTED']).optional(),
        district: z.string().max(80).optional()
    }).strict(), req.query);
    const pScope = await Parking.find({
        ...jurisdictionFilter(req.user),
        ...(q.district ? { district: q.district } : {})
    }).distinct('_id');
    const f = {
        parkingId: { $in: pScope },
        ...(q.status ? { status: q.status } : {})
    };
    const a = await list(ParkingRevision, f, q, { createdAt: -1 });
    const pMap = new Map((await Parking.find({ _id: { $in: a.data.map(x => x.parkingId) } }).select('name district locality ownershipType status').lean()).map(p => [String(p._id), p]));
    ok(res, a.data.map(r => ({ ...r, parking: pMap.get(String(r.parkingId)) || null })), a.meta);
}));

const revisionTransitions = {
    review: { roles: [R.T], from: ['SUBMITTED'], to: 'UNDER_REVIEW', reason: false },
    approve: { roles: [R.T], from: ['UNDER_REVIEW'], to: 'APPROVED', reason: false },
    return: { roles: [R.T], from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'RETURNED', reason: true },
    reject: { roles: [R.T], from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'REJECTED', reason: true },
    publish: { roles: [R.A], from: ['APPROVED'], to: 'PUBLISHED', reason: false }
};

parkingRoutes.post('/revisions/:revId/:act', roles(R.A, R.T), wrap(async (req, res, next) => {
    const rule = revisionTransitions[req.params.act];
    if (!rule) return next();
    if (!rule.roles.includes(req.user.role)) fail(403, 'FORBIDDEN', 'Role not permitted for this revision action');
    const b = parse(z.object({ reason: z.string().trim().max(1000).optional() }).strict(), req.body);
    if (rule.reason && !b.reason) fail(422, 'REASON_REQUIRED', 'A reason is required');

    const result = await transaction(async (s) => {
        const rev = must(await ParkingRevision.findById(parse(id, req.params.revId)).session(s));
        const p = must(await Parking.findById(rev.parkingId).session(s));
        if (p.district) assertJurisdiction(req.user, p);
        if (!rule.from.includes(rev.status)) fail(409, 'INVALID_STATE', `Cannot ${req.params.act} revision from ${rev.status}`);

        rev.status = rule.to;
        rev.reviewedBy = req.user._id;
        if (b.reason) rev.reviewComments = b.reason;
        const now = new Date();

        if (req.params.act === 'approve') {
            rev.approvedBy = req.user._id;
            rev.approvedAt = now;
        }
        if (req.params.act === 'publish') {
            rev.publishedBy = req.user._id;
            rev.publishedAt = now;
            const changes = { ...rev.proposedChanges };
            await assertNoRestrictedZone({ ...p.toObject(), ...changes }, s);
            if (changes.boundary) changes.areaSqMeters = areaSqMeters(changes.boundary);
            const dist = resolveDistrict(changes.district || p.district);
            Object.assign(p, changes, {
                approvedRevisionId: rev._id,
                pendingRevisionId: null,
                restrictedZoneIds: [],
                approvedAt: rev.approvedAt || now,
                approvedBy: rev.approvedBy || p.approvedBy,
                publishedAt: now,
                publishedBy: req.user._id,
                status: 'PUBLISHED',
                parkingCode: p.parkingCode || publicCode(p._id, dist?.code || 'NGP'),
                updatedBy: req.user._id,
                version: p.version + 1
            });
            await p.save({ session: s });
            await Review.create([{
                parkingId: p._id,
                actorId: req.user._id,
                action: 'REVISION_PUBLISHED',
                fromStatus: 'APPROVED',
                toStatus: 'PUBLISHED',
                reason: `Published revision #${rev.revisionNumber}`,
                recordVersion: p.version
            }], { session: s });
        } else if (['return', 'reject'].includes(req.params.act)) {
            await Parking.updateOne({ _id: p._id }, { $set: { pendingRevisionId: null } }, { session: s });
        }

        await rev.save({ session: s });
        await audit(req, s, 'PARKING_REVISION', rev._id, `REVISION_${req.params.act.toUpperCase()}`, {
            parkingId: p._id,
            revisionNumber: rev.revisionNumber,
            reason: b.reason
        }, p.areaId, p.district);
        return { revision: rev, parking: p };
    });

    ok(res, result);
}));

parkingRoutes.get('/parking/:id/history', staff, wrap(async (req, res) => {
    const p = await record(req);
    const f = req.user.role === R.S ? { actorId: req.user._id } : {};
    const [reviews, auditLogs] = await Promise.all([
        Review.find({ parkingId: p._id, ...f }).sort({ createdAt: -1 }).limit(100).lean(),
        Audit.find({ entityType: 'PARKING', entityId: p._id, ...f }).sort({ createdAt: -1 }).limit(100).lean()
    ]);
    ok(res, { reviews, auditLogs });
}));

parkingRoutes.get('/audit', staff, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        actorId: id.optional(),
        entityId: id.optional(),
        action: z.string().max(80).optional(),
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional()
    }).strict(), req.query);
    const f = {};
    for (const k of ['actorId', 'entityId', 'action']) if (q[k]) f[k] = q[k];
    if (q.from || q.to) f.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
    const a = await list(Audit, { $and: [await auditScope(req), f] }, q, { createdAt: -1 });
    ok(res, a.data, a.meta);
}));
