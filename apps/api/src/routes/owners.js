import express, { Router } from 'express';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { rateLimit } from '../middleware/rate-limit.js';
import { auth, roles } from '../middleware/auth.js';
import { wrap, ok, must, list, limitHandler } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import {
    User, Business, Parking, ParkingRevision, Media, Review, Report, Event
} from '../models/index.js';
import { R, fail, coord } from '../services/domain.js';
import {
    parse, id, version, survey, pagination, queryParking,
    ownerRegistrationSchema, businessInputSchema
} from '../services/validation.js';
import { areaSqMeters } from '../services/regulations.js';
import { resolveDistrict, isInsideVidarbha, findDistrictForPoint } from '../services/vidarbha.js';
import {
    record, draft, updateRecord, lifecycle, filters, detail, resolveParkingGeo
} from '../services/parking.js';
import { createSessionForUser, respondWithSession, safeUser } from './auth.js';
import { attachMediaRoutes } from './media.js';
import { allowedMime } from '../services/image-policy.js';
import { processUpload, cleanObject, downloadImage } from '../services/storage.js';
import { config } from '../config/env.js';

export const ownerRoutes = Router();

const MATERIAL_FIELDS = new Set([
    'name', 'address', 'division', 'district', 'taluka', 'city',
    'boundary', 'entrance', 'exit', 'vehicleTypes', 'capacity',
    'fee', 'eligibility', 'timing', 'specialSchedules', 'restrictions',
    'roadWidthMeters', 'usableWidthMeters', 'roadAccessConfirmed',
    'maxDurationMinutes', 'maxVehicleDimensions', 'authorizationDeclaration'
]);

const NON_MATERIAL_FIELDS = new Set([
    'lane', 'landmark', 'ward', 'locality', 'category',
    'description', 'contactPhone', 'customerConditions'
]);

export function classifyParkingChanges(changes) {
    const keys = Object.keys(changes || {});
    const material = keys.some(k => MATERIAL_FIELDS.has(k));
    const unknown = keys.filter(k => !MATERIAL_FIELDS.has(k) && !NON_MATERIAL_FIELDS.has(k));
    if (unknown.length) fail(422, 'VALIDATION_ERROR', `Unsupported update fields: ${unknown.join(', ')}`);
    return material;
}

// Public Shop Owner registration (force role = SHOP_OWNER, prevent privilege escalation)
ownerRoutes.post('/register', rateLimit({ handler: limitHandler, windowMs: 900000, limit: 8 }), wrap(async (req, res) => {
    const b = parse(ownerRegistrationSchema, req.body);
    const dist = resolveDistrict(b.district);
    if (!dist) fail(422, 'INVALID_DISTRICT', 'Select one of the 11 Vidarbha districts');
    if (b.location) {
        const [lng, lat] = b.location.coordinates;
        if (!isInsideVidarbha(lat, lng)) fail(422, 'OUTSIDE_VIDARBHA', 'Business coordinates must lie within Vidarbha');
    }

    const passwordHash = await argon2.hash(b.password, { type: argon2.argon2id });
    const result = await transaction(async (s) => {
        const [u] = await User.create([{
            name: b.name,
            email: b.email,
            phone: b.phone,
            passwordHash,
            role: R.O,
            areaIds: [],
            ownerStatus: 'PENDING_VERIFICATION',
            declarationAccepted: true,
            mustChangePassword: false,
            ownerVerification: {
                history: [{ action: 'REGISTERED', status: 'PENDING_VERIFICATION', comment: 'Initial Shop Owner registration', at: new Date() }]
            }
        }], { session: s });

        const [biz] = await Business.create([{
            ownerId: u._id,
            name: b.businessName,
            category: b.businessCategory,
            address: b.businessAddress,
            division: dist.division,
            district: dist.name,
            taluka: b.taluka,
            city: b.city,
            locality: b.locality,
            ward: b.ward,
            location: b.location,
            phone: b.phone,
            email: b.email,
            website: b.website,
            declarationAccepted: true,
            verificationStatus: 'PENDING_VERIFICATION',
            history: [{ action: 'REGISTERED', status: 'PENDING_VERIFICATION', actorId: u._id, comment: 'Submitted during registration', at: new Date() }]
        }], { session: s });

        u.businessIds = [biz._id];
        await u.save({ session: s });

        req.user = u;
        await audit(req, s, 'USER', u._id, 'OWNER_REGISTERED', { district: dist.name, businessId: biz._id }, null, dist.name);
        const { s: sess, t } = await createSessionForUser(req, s, u);
        return { u, biz, sess, t };
    });

    res.cookie('pl_refresh', result.t, {
        httpOnly: true,
        secure: config.production,
        sameSite: 'lax',
        path: '/api/v1/auth',
        maxAge: Math.max(0, result.sess.expiresAt - Date.now())
    });
    const { accessTokenFor } = await import('./auth.js');
    ok(res, {
        accessToken: accessTokenFor(result.u, result.sess),
        user: safeUser(result.u),
        business: result.biz
    }, null, 201);
}));

// Authenticated Shop Owner workspace
const protectedOwner = Router();
protectedOwner.use(auth, roles(R.O));

protectedOwner.get('/profile', wrap(async (req, res) => {
    const businesses = await Business.find({ ownerId: req.user._id }).sort({ createdAt: -1 }).lean();
    ok(res, { user: safeUser(req.user), ownerVerification: req.user.ownerVerification, businesses });
}));

protectedOwner.patch('/profile', wrap(async (req, res) => {
    const b = parse(z.object({
        name: z.string().trim().min(2).max(100).optional(),
        phone: z.string().trim().min(8).max(20).optional()
    }).strict(), req.body);
    const u = await transaction(async (s) => {
        const u = must(await User.findById(req.user._id).session(s));
        if (b.name) u.name = b.name;
        if (b.phone) u.phone = b.phone;
        await u.save({ session: s });
        await audit(req, s, 'USER', u._id, 'OWNER_PROFILE_UPDATED', b);
        return u;
    });
    ok(res, safeUser(u));
}));

protectedOwner.post('/businesses/:id/declaration', wrap(async (req, res) => {
    parse(z.object({ accepted: z.literal(true) }).strict(), req.body);
    const biz = await transaction(async s => {
        const biz = must(await Business.findOne({ _id: parse(id, req.params.id), ownerId: req.user._id }).session(s));
        if (!biz.declarationAccepted) {
            biz.declarationAccepted = true;
            await biz.save({ session: s });
            await audit(req, s, 'BUSINESS', biz._id, 'OWNER_DECLARATION_ACCEPTED', { district: biz.district }, null, biz.district);
        }
        await User.updateOne({ _id: req.user._id }, { $set: { declarationAccepted: true } }, { session: s });
        return biz;
    });
    ok(res, biz);
}));

protectedOwner.get('/dashboard', wrap(async (req, res) => {
    const scope = { ownershipType: 'BUSINESS', ownerId: req.user._id };
    const [parkings, businesses] = await Promise.all([
        Parking.find(scope).select('status capacity updatedAt').lean(),
        Business.find({ ownerId: req.user._id }).select('name verificationStatus district declarationAccepted').lean()
    ]);
    const counts = {};
    let carCapacity = 0, bikeCapacity = 0, totalCapacity = 0, lastUpdated = null;
    const parkingIds = [];
    for (const p of parkings) {
        parkingIds.push(p._id);
        counts[p.status] = (counts[p.status] || 0) + 1;
        if (p.status === 'PUBLISHED') {
            totalCapacity += p.capacity?.total || 0;
            carCapacity += p.capacity?.car || 0;
            bikeCapacity += p.capacity?.bike || 0;
        }
        if (!lastUpdated || new Date(p.updatedAt) > new Date(lastUpdated)) lastUpdated = p.updatedAt;
    }
    const reportsCount = parkingIds.length
        ? await Report.countDocuments({ parkingId: { $in: parkingIds } })
        : 0;
    ok(res, {
        ownerStatus: req.user.ownerStatus,
        ownerVerification: req.user.ownerVerification,
        businesses,
        totalFacilities: parkings.length,
        counts,
        capacity: { total: totalCapacity, car: carCapacity, bike: bikeCapacity },
        reportsCount,
        lastUpdated
    });
}));

protectedOwner.get('/businesses', wrap(async (req, res) => {
    const rows = await Business.find({ ownerId: req.user._id }).sort({ createdAt: -1 }).lean();
    ok(res, rows);
}));

protectedOwner.post('/businesses', wrap(async (req, res) => {
    const b = parse(businessInputSchema, req.body);
    const dist = resolveDistrict(b.district);
    if (!dist) fail(422, 'INVALID_DISTRICT', 'Select a valid Vidarbha district');
    if (b.location && !isInsideVidarbha(b.location.coordinates[1], b.location.coordinates[0]))
        fail(422, 'OUTSIDE_VIDARBHA', 'Business coordinates must lie within Vidarbha');
    const biz = await transaction(async (s) => {
        const [biz] = await Business.create([{
            ...b,
            ownerId: req.user._id,
            division: dist.division,
            district: dist.name,
            verificationStatus: ['VERIFIED', 'ACTIVE'].includes(req.user.ownerStatus) ? 'PENDING_VERIFICATION' : req.user.ownerStatus
        }], { session: s });
        await User.updateOne({ _id: req.user._id }, { $addToSet: { businessIds: biz._id } }, { session: s });
        await audit(req, s, 'BUSINESS', biz._id, 'BUSINESS_CREATED', { name: biz.name, district: dist.name }, null, dist.name);
        return biz;
    });
    ok(res, biz, null, 201);
}));

protectedOwner.patch('/businesses/:id', wrap(async (req, res) => {
    const b = parse(businessInputSchema.partial(), req.body);
    const biz = await transaction(async (s) => {
        const biz = must(await Business.findOne({ _id: parse(id, req.params.id), ownerId: req.user._id }).session(s));
        if (b.district) {
            const dist = resolveDistrict(b.district);
            if (!dist) fail(422, 'INVALID_DISTRICT', 'Select a valid Vidarbha district');
            b.division = dist.division;
            b.district = dist.name;
        }
        if (b.location && !isInsideVidarbha(b.location.coordinates[1], b.location.coordinates[0]))
            fail(422, 'OUTSIDE_VIDARBHA', 'Business coordinates must lie within Vidarbha');
        Object.assign(biz, b);
        await biz.save({ session: s });
        await audit(req, s, 'BUSINESS', biz._id, 'BUSINESS_UPDATED', b, null, biz.district);
        return biz;
    });
    ok(res, biz);
}));

protectedOwner.post('/businesses/:id/documents', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 10 }), express.raw({ type: allowedMime, limit: '2mb' }), wrap(async (req, res) => {
    const mime = req.get('content-type');
    if (!allowedMime.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length)
        fail(415, 'INVALID_IMAGE', 'Upload a JPEG, PNG, or WebP document image (up to 2 MB)');
    const bizId = parse(id, req.params.id);
    const biz = must(await Business.findOne({ _id: bizId, ownerId: req.user._id }));
    if (biz.evidenceDocs.length >= 6) fail(422, 'DOC_LIMIT', 'Maximum six authorization documents per business');
    const key = `parklane/businesses/${biz._id}/${randomUUID()}`;
    const label = String(req.query.label || 'Ownership / Authorization proof').trim().slice(0, 120);
    const processed = await processUpload({ kind: 'PHOTO', mimeType: mime, sizeBytes: req.body.length }, req.body, mime, key);
    try {
        biz.evidenceDocs.push({
            key: processed.objectKey,
            mimeType: processed.mimeType,
            sizeBytes: processed.sizeBytes,
            kind: String(req.query.kind || 'AUTHORIZATION').slice(0, 40),
            label
        });
        await biz.save();
        await audit(req, null, 'BUSINESS', biz._id, 'DOCUMENT_UPLOADED', { label }, null, biz.district);
    } catch (err) {
        await cleanObject(processed.objectKey);
        throw err;
    }
    ok(res, biz.evidenceDocs, null, 201);
}));

protectedOwner.get('/businesses/:id/documents/:docIndex', wrap(async (req, res) => {
    const biz = must(await Business.findOne({ _id: parse(id, req.params.id), ownerId: req.user._id }).lean());
    const idx = Number(req.params.docIndex);
    const doc = biz.evidenceDocs?.[idx];
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found');
    const bytes = await downloadImage(doc.key, config.serverless ? 3_000_000 : undefined);
    res.set('Cache-Control', 'private, no-store');
    ok(res, { image: 'data:image/jpeg;base64,' + bytes.toString('base64'), label: doc.label });
}));

protectedOwner.get('/parking', wrap(async (req, res) => {
    const q = parse(queryParking, req.query);
    const f = { ...filters(q), ownershipType: 'BUSINESS', ownerId: req.user._id };
    const a = await list(Parking, f, q);
    ok(res, a.data, a.meta);
}));

protectedOwner.post('/parking', wrap(async (req, res) => {
    const b = parse(survey, req.body);
    if (!b.businessId) fail(422, 'BUSINESS_REQUIRED', 'Select one of your registered businesses');
    const biz = must(await Business.findOne({ _id: b.businessId, ownerId: req.user._id }).lean());
    const geo = resolveParkingGeo({ ...b, district: b.district || biz.district, division: b.division || biz.division }, null);
    if (b.entrance?.coordinates && !isInsideVidarbha(b.entrance.coordinates[1], b.entrance.coordinates[0]))
        fail(422, 'OUTSIDE_VIDARBHA', 'Parking location must lie within Vidarbha');
    const p = await transaction(async (s) => {
        const [p] = await Parking.create([{
            ...b,
            ...geo,
            ownershipType: 'BUSINESS',
            ownerId: req.user._id,
            businessId: biz._id,
            areaId: null,
            areaSqMeters: areaSqMeters(b.boundary),
            isDemo: false,
            createdBy: req.user._id,
            updatedBy: req.user._id
        }], { session: s });
        await audit(req, s, 'PARKING', p._id, 'CREATE_OWNER_DRAFT', { name: p.name, district: geo.district }, null, geo.district);
        return p;
    });
    ok(res, detail(p, req.user), null, 201);
}));

protectedOwner.get('/parking/:id', wrap(async (req, res) => {
    const p = await record(req);
    const [media, revisions] = await Promise.all([
        Media.find({ parkingId: p._id, status: { $ne: 'DELETED' } }).select('-objectKey').lean(),
        ParkingRevision.find({ parkingId: p._id }).sort({ revisionNumber: -1 }).limit(20).lean()
    ]);
    ok(res, { ...detail(p, req.user), media, revisions });
}));

protectedOwner.patch('/parking/:id', wrap(async (req, res) => {
    const { version: v, ...b } = parse(survey.extend({ version }), req.body);
    if (b.businessId) {
        must(await Business.findOne({ _id: b.businessId, ownerId: req.user._id }).lean());
    }
    const p = await transaction(async (s) => {
        const p = await record(req, s);
        draft(p, v);
        if (b.entrance?.coordinates && !isInsideVidarbha(b.entrance.coordinates[1], b.entrance.coordinates[0]))
            fail(422, 'OUTSIDE_VIDARBHA', 'Parking location must lie within Vidarbha');
        const geo = resolveParkingGeo({ ...p.toObject(), ...b }, null);
        const n = await updateRecord(req, p, {
            ...b,
            ...geo,
            ownershipType: 'BUSINESS',
            ownerId: req.user._id,
            areaId: null,
            isDemo: false
        }, s);
        await audit(req, s, 'PARKING', p._id, 'EDIT_OWNER_DRAFT', { after: b }, null, n.district);
        return n;
    });
    ok(res, detail(p, req.user));
}));

protectedOwner.post('/parking/:id/submit', wrap(async (req, res) => {
    const b = parse(z.object({ version, overlapAcknowledged: z.boolean().optional(), note: z.string().trim().max(500).optional() }).strict(), req.body);
    const p = await transaction(async (s) => lifecycle(req, await record(req, s), 'submit', b, s));
    ok(res, detail(p, req.user));
}));

protectedOwner.get('/parking/:id/history', wrap(async (req, res) => {
    const p = await record(req);
    const [reviews, revisions, auditLogs] = await Promise.all([
        Review.find({ parkingId: p._id }).sort({ createdAt: -1 }).limit(100).lean(),
        ParkingRevision.find({ parkingId: p._id }).sort({ revisionNumber: -1 }).limit(50).lean(),
        // Expose only owner-related audit actions without internal staff-only details
        (await import('../models/index.js')).Audit.find({ entityType: { $in: ['PARKING', 'PARKING_REVISION'] }, entityId: p._id }).sort({ createdAt: -1 }).limit(100).lean()
    ]);
    ok(res, { reviews, revisions, auditLogs });
}));

protectedOwner.get('/parking/:id/revisions', wrap(async (req, res) => {
    const p = await record(req);
    const rows = await ParkingRevision.find({ parkingId: p._id }).sort({ revisionNumber: -1 }).lean();
    ok(res, rows);
}));

protectedOwner.post('/parking/:id/revisions', wrap(async (req, res) => {
    const b = parse(z.object({
        version,
        changes: survey.omit({ areaId: true, ownershipType: true, businessId: true }),
        unsafeCurrentInfo: z.boolean().optional()
    }).strict(), req.body);

    const changes = b.changes || {};
    if (!Object.keys(changes).length) fail(422, 'NO_CHANGES', 'Provide at least one updated field');
    const isMaterial = classifyParkingChanges(changes);
    if (changes.entrance?.coordinates && !isInsideVidarbha(changes.entrance.coordinates[1], changes.entrance.coordinates[0]))
        fail(422, 'OUTSIDE_VIDARBHA', 'Entrance coordinates must lie within Vidarbha');

    const result = await transaction(async (s) => {
        const p = await record(req, s);
        if (p.version !== b.version) fail(409, 'STALE_VERSION', 'Reload the parking record');
        if (!['PUBLISHED', 'APPROVED', 'SUSPENDED'].includes(p.status))
            fail(409, 'INVALID_STATE', 'Use draft editing before the parking facility is published');

        if (!isMaterial) {
            const n = await updateRecord(req, p, { ...changes, lastOwnerUpdateAt: new Date() }, s);
            await audit(req, s, 'PARKING', p._id, 'NON_MATERIAL_OWNER_UPDATE', { changes }, null, p.district);
            return { mode: 'DIRECT_NON_MATERIAL', parking: detail(n, req.user) };
        }

        if (p.pendingRevisionId) {
            const existing = await ParkingRevision.findOne({ _id: p.pendingRevisionId, status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } }).session(s);
            if (existing) fail(409, 'REVISION_PENDING', 'A material revision is already awaiting review');
        }

        const lastRev = await ParkingRevision.findOne({ parkingId: p._id }).sort({ revisionNumber: -1 }).session(s).lean();
        const revisionNumber = (lastRev?.revisionNumber || 0) + 1;
        const previousValues = Object.fromEntries(Object.keys(changes).map(k => [k, p[k]]));

        const [rev] = await ParkingRevision.create([{
            parkingId: p._id,
            requestedBy: req.user._id,
            revisionNumber,
            proposedChanges: changes,
            previousValues,
            isMaterial: true,
            unsafeCurrentInfo: Boolean(b.unsafeCurrentInfo),
            status: 'SUBMITTED'
        }], { session: s });

        const patch = {
            pendingRevisionId: rev._id,
            lastOwnerUpdateAt: new Date(),
            ...(b.unsafeCurrentInfo && p.status === 'PUBLISHED' ? { status: 'SUSPENDED' } : {})
        };
        const n = await updateRecord(req, p, patch, s);
        if (b.unsafeCurrentInfo && p.status === 'PUBLISHED') {
            await Review.create([{
                parkingId: p._id,
                actorId: req.user._id,
                action: 'SUSPEND',
                fromStatus: 'PUBLISHED',
                toStatus: 'SUSPENDED',
                reason: 'Suspended by owner during material revision because published info was marked unsafe',
                recordVersion: n.version
            }], { session: s });
        }
        await audit(req, s, 'PARKING_REVISION', rev._id, 'REVISION_SUBMITTED', {
            parkingId: p._id,
            revisionNumber,
            fields: Object.keys(changes),
            suspendedForSafety: Boolean(b.unsafeCurrentInfo)
        }, null, p.district);
        return { mode: 'MATERIAL_REVISION', revision: rev, parking: detail(n, req.user) };
    });

    ok(res, result, null, result.mode === 'MATERIAL_REVISION' ? 201 : 200);
}));

protectedOwner.post('/parking/:id/temporary-closure', wrap(async (req, res) => {
    const b = parse(z.object({
        version,
        reason: z.string().trim().min(3).max(500),
        startAt: z.string().datetime().optional(),
        expectedReopenAt: z.string().datetime().optional(),
        reopen: z.boolean().optional()
    }).strict(), req.body);

    const p = await transaction(async (s) => {
        const p = await record(req, s);
        if (p.version !== b.version) fail(409, 'STALE_VERSION', 'Reload the parking record');
        if (p.status !== 'PUBLISHED') fail(409, 'INVALID_STATE', 'Only published parking can toggle owner temporary closure');

        if (b.reopen) {
            const n = await updateRecord(req, p, {
                ownerClosure: { active: false, reason: '', startAt: null, expectedReopenAt: null, reviewStatus: 'NONE' }
            }, s);
            await audit(req, s, 'PARKING', p._id, 'OWNER_CLOSURE_CLEARED', { reason: b.reason }, null, p.district);
            return n;
        }

        const startAt = b.startAt ? new Date(b.startAt) : new Date();
        const expectedReopenAt = b.expectedReopenAt ? new Date(b.expectedReopenAt) : null;
        if (expectedReopenAt && expectedReopenAt <= startAt)
            fail(422, 'INVALID_DATES', 'Expected reopening time must be after start time');

        const n = await updateRecord(req, p, {
            ownerClosure: {
                active: true,
                reason: b.reason,
                startAt,
                expectedReopenAt,
                reviewStatus: 'PENDING_REVIEW'
            }
        }, s);

        await Review.create([{
            parkingId: p._id,
            actorId: req.user._id,
            action: 'OWNER_CLOSURE',
            fromStatus: p.status,
            toStatus: p.status,
            reason: b.reason,
            recordVersion: n.version
        }], { session: s });

        await audit(req, s, 'PARKING', p._id, 'OWNER_TEMPORARY_CLOSURE', {
            reason: b.reason,
            startAt,
            expectedReopenAt
        }, null, p.district);
        return n;
    });

    ok(res, detail(p, req.user));
}));

protectedOwner.get('/reports', wrap(async (req, res) => {
    const q = parse(pagination, req.query);
    const ids = await Parking.find({ ownershipType: 'BUSINESS', ownerId: req.user._id }).distinct('_id');
    if (!ids.length) return ok(res, [], { page: q.page, limit: q.limit, total: 0 });
    const a = await list(Report, { parkingId: { $in: ids } }, q);
    // Strip private citizen contact fields explicitly
    ok(res, a.data.map(({ contact, evidenceKey, ...rest }) => rest), a.meta);
}));

protectedOwner.get('/analytics', wrap(async (req, res) => {
    const parkings = await Parking.find({ ownershipType: 'BUSINESS', ownerId: req.user._id }).select('name status capacity district').lean();
    const ids = parkings.map(p => p._id);
    const [events, reports] = ids.length ? await Promise.all([
        Event.aggregate([
            { $match: { parkingId: { $in: ids } } },
            { $group: { _id: { type: '$type', parkingId: '$parkingId' }, count: { $sum: 1 } } }
        ]),
        Report.aggregate([
            { $match: { parkingId: { $in: ids } } },
            { $group: { _id: '$status', count: { $sum: 1 } } }
        ])
    ]) : [[], []];
    ok(res, { parkings, events, reports });
}));

// Reuse shared Cloudinary media pipeline for Shop Owners' own drafts
attachMediaRoutes(protectedOwner, { editorRoles: [R.O], viewerRoles: [R.O] });

ownerRoutes.use('/', protectedOwner);
