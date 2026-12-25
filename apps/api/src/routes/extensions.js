import express, { Router } from 'express';
import { config } from '../config/env.js';
import { processUpload, downloadImage, cleanObject } from '../services/storage.js';
import { allowedMime } from '../services/image-policy.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { rateLimit } from '../middleware/rate-limit.js';
import { Parking, Report, Event, User, Review, Business, Area } from '../models/index.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, must, list, limitHandler } from '../middleware/http.js';
import { R, fail, coord, jurisdictionFilter, assertJurisdiction } from '../services/domain.js';
import { parse, id, pagination, entrance, version } from '../services/validation.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import { record, updateRecord } from '../services/parking.js';
import { publicCode } from '../services/regulations.js';
import { planNavigation } from '../services/routing.js';
import { findDistrictForPoint, resolveDistrict } from '../services/vidarbha.js';
import { restrictionLocationScope } from '../services/restricted-zones.js';

export const publicExtensions = Router();
export const staffExtensions = Router();

const limit = n => rateLimit({ windowMs: 60000, limit: n, handler: limitHandler });
const categories = ['INCORRECT_INFORMATION', 'BLOCKED_ENTRANCE', 'CONSTRUCTION', 'UNAUTHORIZED_CHARGES', 'UNSAFE', 'INCORRECT_TIMINGS', 'INCORRECT_BOUNDARIES', 'NO_LONGER_PERMITTED', 'DAMAGED_SIGN', 'SUGGEST_LOCATION'];
const reportStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED', 'REJECTED', 'DUPLICATE'];
const admin = roles(R.A);
const policeAdmin = roles(R.A, R.T);

publicExtensions.post('/reports', limit(3), wrap(async (req, res) => {
    const b = parse(z.object({
        parkingId: id.optional(),
        category: z.enum(categories),
        description: z.string().trim().min(15).max(1500),
        coordinates: entrance.optional(),
        contact: z.string().trim().max(150).optional(),
        contactConsent: z.boolean().optional(),
        website: z.string().max(0).optional()
    }).strict(), req.body);

    if (b.contact && !b.contactConsent) fail(422, 'CONSENT_REQUIRED', 'Consent is required for contact information');
    if (!b.parkingId && !['SUGGEST_LOCATION', 'BLOCKED_ENTRANCE'].includes(b.category)) fail(422, 'PARKING_REQUIRED', 'Choose a parking zone');

    if (b.category === 'BLOCKED_ENTRANCE' && !b.coordinates) fail(422, 'REPORT_LOCATION_REQUIRED', 'Attach GPS or select the blocked entrance on the map');
    const reportedDistrict = b.coordinates ? findDistrictForPoint(b.coordinates.coordinates[1], b.coordinates.coordinates[0]) : null;
    if (b.category === 'BLOCKED_ENTRANCE' && !reportedDistrict) fail(422, 'OUTSIDE_VIDARBHA', 'Select a location inside Vidarbha');
    let geoMeta = {};
    if (b.parkingId) {
        const p = must(await Parking.findOne({
            _id: b.parkingId,
            isDemo: { $ne: true },
            $or: [{ publishedAt: { $ne: null } }, { parkingCode: { $exists: true } }, { status: 'PUBLISHED' }]
        }).select('_id division district taluka ownershipType entrance').lean());
        const d = p.district ? resolveDistrict(p.district) : (p.entrance ? findDistrictForPoint(p.entrance.coordinates[1], p.entrance.coordinates[0]) : null);
        geoMeta = {
            division: p.division || d?.division,
            district: p.district || d?.name,
            taluka: p.taluka,
            ownershipType: p.ownershipType
        };
    } else if (b.coordinates) {
        const d = findDistrictForPoint(b.coordinates.coordinates[1], b.coordinates.coordinates[0]);
        if (d) geoMeta = { division: d.division, district: d.name };
    }

    // A blocked gate's selected GPS—not a nearby parking record—defines the report district.
    if (b.category === 'BLOCKED_ENTRANCE' && reportedDistrict) {
        geoMeta = { ...geoMeta, taluka:undefined, ...await restrictionLocationScope(reportedDistrict,[b.coordinates.coordinates]) };
    }
    const { website, ...data } = b;
    const r = await Report.create({
        ...data,
        ...geoMeta,
        reference: 'PLR-' + randomUUID().replaceAll('-', '').toUpperCase(),
        history: [{ status: 'SUBMITTED', at: new Date() }]
    });
    ok(res, { reference: r.reference, status: r.status }, null, 201);
}));

publicExtensions.get('/reports/:reference', limit(15), wrap(async (req, res) => {
    const r = must(await Report.findOne({ reference: parse(z.string().regex(/^PLR-[A-F0-9]{32}$/), req.params.reference) }).select('reference status createdAt resolvedAt').lean());
    ok(res, r);
}));

publicExtensions.post('/reports/:reference/evidence', limit(3), express.raw({ type: allowedMime, limit: '2mb' }), wrap(async (req, res) => {
    const reference = parse(z.string().regex(/^PLR-[A-F0-9]{32}$/), req.params.reference);
    const mime = req.get('content-type');
    if (!allowedMime.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length)
        fail(415, 'INVALID_IMAGE', 'Choose a JPEG, PNG or WebP (up to 2 MB)');
    const r = await Report.findOneAndUpdate(
        { reference, status: { $in: ['SUBMITTED','UNDER_REVIEW','ASSIGNED'] }, evidenceStatus: { $in: ['NONE', 'FAILED'] } },
        { $set: { evidenceStatus: 'UPLOADING', evidenceLeaseAt: new Date() } },
        { new: true }
    );
    if (!r) fail(409, 'EVIDENCE_NOT_AVAILABLE', 'Evidence already uploaded or report under review');
    const key = `parklane/reports/${r._id}/${randomUUID()}`;
    try {
        await processUpload({ kind: 'PHOTO', mimeType: mime, sizeBytes: req.body.length }, req.body, mime, key);
        await Report.updateOne({ _id: r._id, evidenceStatus: 'UPLOADING' }, { $set: { evidenceStatus: 'READY', evidenceKey: key }, $unset: { evidenceLeaseAt: 1 } });
        ok(res, { evidenceStatus: 'READY' });
    } catch (e) {
        await cleanObject(key);
        await Report.updateOne({ _id: r._id, evidenceStatus: 'UPLOADING' }, { $set: { evidenceStatus: 'FAILED' }, $unset: { evidenceLeaseAt: 1 } });
        throw e;
    }
}));

staffExtensions.get('/reports/:id/evidence', policeAdmin, wrap(async (req, res) => {
    const r = must(await Report.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id),evidenceStatus:'READY'}]}).select('+evidenceKey'));
    assertJurisdiction(req.user, r);
    const bytes = await downloadImage(r.evidenceKey, config.serverless ? 3_000_000 : undefined);
    res.set('Cache-Control', 'private, no-store');
    ok(res, { image: 'data:image/jpeg;base64,' + bytes.toString('base64') });
}));

staffExtensions.get('/reports/:id/contact', policeAdmin, wrap(async (req, res) => {
    const r = must(await Report.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id)}]}).select('+contact'));
    assertJurisdiction(req.user, r);
    res.set('Cache-Control', 'private, no-store');
    await audit(req, null, 'REPORT', r._id, 'CONTACT_VIEWED', {}, null, r.district);
    ok(res, { contact: r.contactConsent ? r.contact || null : null });
}));

staffExtensions.get('/reports', policeAdmin, wrap(async (req, res) => {
    const q = parse(pagination.extend({
        status: z.enum(reportStatuses).optional(),
        district: z.string().max(80).optional()
    }).strict(), req.query);
    const f = { $and: [jurisdictionFilter(req.user), ...(q.status ? [{status:q.status}] : []), ...(q.district ? [{district:q.district}] : [])] };
    const a = await list(Report, f, q);
    ok(res, a.data, a.meta);
}));

staffExtensions.get('/reports/:id', policeAdmin, wrap(async (req,res) => {
    const report = must(await Report.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id)}]}).lean());
    ok(res,report);
}));

const transitions = {
    SUBMITTED: ['UNDER_REVIEW', 'REJECTED', 'DUPLICATE'],
    UNDER_REVIEW: ['ASSIGNED', 'RESOLVED', 'REJECTED', 'DUPLICATE'],
    ASSIGNED: ['UNDER_REVIEW', 'RESOLVED', 'REJECTED', 'DUPLICATE'],
    RESOLVED: [],
    REJECTED: [],
    DUPLICATE: []
};

staffExtensions.patch('/reports/:id', policeAdmin, wrap(async (req, res) => {
    const b = parse(z.object({
        status: z.enum(reportStatuses),
        priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
        assignedTo: id.optional(),
        note: z.string().trim().min(3).max(1000)
    }).strict(), req.body);

    const r = await transaction(async s => {
        const r = must(await Report.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id)}]}).session(s));
        assertJurisdiction(req.user, r);
        if (!transitions[r.status].includes(b.status) && r.status !== b.status) fail(409, 'INVALID_STATE', 'Invalid report transition');
        if (b.status === 'ASSIGNED' && !b.assignedTo && !r.assignedTo) fail(422, 'ASSIGNEE_REQUIRED', 'Select an officer');
        if (b.assignedTo) {
            if(req.user.role===R.T && String(b.assignedTo)!==String(req.user._id) && String(b.assignedTo)!==String(r.assignedTo || ''))
                fail(403,'FORBIDDEN','Traffic Police may assign a report to themselves');
            const officer=must(await User.findOne({_id:b.assignedTo,isActive:true,role:{$in:[R.A,R.T,R.S]}}).session(s));
            assertJurisdiction(officer,r);
        }
        const before = r.status;
        r.status = b.status;
        r.priority = b.priority;
        if (b.assignedTo) r.assignedTo = b.assignedTo;
        r.history.push({ status: b.status, note: b.note, actor: req.user._id, at: new Date() });
        if (b.status === 'RESOLVED') r.resolvedAt = new Date();
        await r.save({ session: s });
        await audit(req, s, 'REPORT', r._id, 'REPORT_UPDATED', { before, after: b.status, priority: b.priority }, null, r.district);
        return r;
    });
    ok(res, r);
}));

staffExtensions.post('/parking/:id/restrictions', policeAdmin, wrap(async (req, res) => {
    const b = parse(z.object({
        version,
        kind: z.enum(['TEMPORARY', 'EMERGENCY']),
        startAt: z.string().datetime(),
        endAt: z.string().datetime(),
        vehicleTypes: z.array(z.enum(['CAR', 'BIKE'])).max(2),
        reason: z.string().trim().min(3).max(500)
    }).strict(), req.body);

    if (+new Date(b.endAt) <= +new Date(b.startAt) || +new Date(b.endAt) <= Date.now())
        fail(422, 'INVALID_DATES', 'Closure must end after its start and in the future');

    const p = await transaction(async s => {
        const p = await record(req, s);
        if (p.version !== b.version || p.status !== 'PUBLISHED') fail(409, 'INVALID_STATE', 'Reload a published record');
        const { version: _v, ...r } = b;
        if (p.temporaryRestrictions.length >= 100) fail(422, 'RESTRICTION_LIMIT', 'Maximum 100 recorded closures');
        const n = await updateRecord(req, p, {
            temporaryRestrictions: [...p.temporaryRestrictions.map(x => x.toObject()), { ...r, createdBy: req.user._id }]
        }, s);
        await audit(req, s, 'PARKING', p._id, 'TEMPORARY_CLOSURE', r, p.areaId, p.district);
        return n;
    });
    ok(res, p);
}));

staffExtensions.patch('/parking/:id/reverify', admin, wrap(async (req, res) => {
    const b = parse(z.object({ version, reverifyAt: z.string().datetime() }).strict(), req.body);
    const p = await transaction(async s => {
        const p = await record(req, s);
        if (p.version !== b.version || p.status !== 'PUBLISHED') fail(409, 'INVALID_STATE', 'Reload a published record');
        const n = await updateRecord(req, p, { reverifyAt: b.reverifyAt }, s);
        await audit(req, s, 'PARKING', p._id, 'REVERIFY_SCHEDULED', { reverifyAt: b.reverifyAt }, p.areaId, p.district);
        return n;
    });
    ok(res, p);
}));

publicExtensions.get('/code/:code', limit(30), wrap(async (req, res) => {
    const c = parse(z.string().regex(/^PKL-[A-Z]{2,4}-[A-F0-9]{24}$/), req.params.code);
    const objId = c.split('-').at(-1).toLowerCase();
    const p = must(await Parking.findOne({
        $or: [{ parkingCode: c }, { _id: objId }],
        isDemo: { $ne: true },
        parkingCode: { $exists: true }
    }).select('name status parkingCode district restrictedZoneIds').lean());
    await Event.create({ type: 'QR_SCAN', parkingId: p._id, district: p.district }).catch(() => {});
    ok(res, { _id: p._id, name: p.name, status: p.restrictedZoneIds?.length ? 'SUSPENDED' : p.status, parkingCode: p.parkingCode || publicCode(p._id, resolveDistrict(p.district)?.code || 'NGP') });
}));

export async function logSearch(q) {
    const d = q.district ? resolveDistrict(q.district) : findDistrictForPoint(q.lat, q.lng);
    await Event.create({
        type: 'SEARCH',
        district: d?.name || undefined,
        destinationCell: `${Math.round(q.lat * 100) / 100},${Math.round(q.lng * 100) / 100}`,
        vehicle: q.vehicle || 'ALL'
    });
}

publicExtensions.post('/navigation', limit(10), wrap(async (req, res) => {
    const b = parse(z.object({
        parkingId: id,
        origin: z.array(z.number()).refine(coord),
        destination: z.array(z.number()).refine(coord)
    }).strict(), req.body);

    const p = must(await Parking.findOne({
        _id: b.parkingId,
        status: 'PUBLISHED',
        isDemo: { $ne: true },
        'safetyFlag.active': { $ne: true },
        'restrictedZoneIds.0': { $exists: false }
    }).select('entrance district boundary exit').lean());
    if (!p.entrance) fail(422, 'ENTRANCE_MISSING', 'Verified entrance missing');
    const result = await planNavigation(b.origin, p.entrance.coordinates, b.destination);
    for (const warning of Object.values(result.warnings)) {
        console.warn(req.requestId, warning.code, warning.fields);
    }
    await Event.create({ type: 'NAVIGATION', parkingId: p._id, district: p.district }).catch(() => {});
    ok(res, { ...result, entrance: p.entrance });
}));

staffExtensions.get('/analytics', admin, wrap(async (req, res) => {
    const q = parse(z.object({
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
        division: z.string().max(80).optional(),
        district: z.string().max(80).optional(),
        taluka: z.string().max(80).optional(),
        ward: z.string().max(80).optional(),
        locality: z.string().max(120).optional(),
        ownershipType: z.enum(['GOVERNMENT', 'BUSINESS']).optional(),
        vehicle: z.enum(['CAR', 'BIKE']).optional()
    }).strict(), req.query);

    const jScope = jurisdictionFilter(req.user);
    if (q.district) assertJurisdiction(req.user, { district: q.district });

    const match = {
        isDemo: { $ne: true },
        ...jScope,
        ...(q.division ? { division: q.division } : {}),
        ...(q.district ? { district: q.district } : {}),
        ...(q.taluka ? { taluka: q.taluka } : {}),
        ...(q.ward ? { ward: q.ward } : {}),
        ...(q.locality ? { locality: q.locality } : {}),
        ...(q.ownershipType ? { ownershipType: q.ownershipType } : {}),
        ...(q.vehicle ? { vehicleTypes: q.vehicle } : {})
    };

    const dates = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
    const dateMatch = Object.keys(dates).length ? { createdAt: dates } : {};
    const scopedIds = await Parking.find(match).distinct('_id');
    const hasFilter = Boolean(q.division || q.district || q.taluka || q.ward || q.locality || q.ownershipType || q.vehicle || Object.keys(jScope).length);
    const reportMatch = { ...dateMatch, ...jScope, ...(q.district ? { district: q.district } : {}), ...(hasFilter ? { parkingId: { $in: scopedIds } } : {}) };
    const eventMatch = { ...dateMatch, ...jScope, ...(q.district ? { district: q.district } : {}), ...(q.ward || q.locality || q.ownershipType ? { parkingId: { $in: scopedIds } } : {}), ...(q.vehicle ? { vehicle: q.vehicle } : {}) };

    const bizFilter = { ...jScope, ...(q.district ? { district: q.district } : {}), ...(q.taluka ? { taluka: q.taluka } : {}) };
    const areaFilter = { isActive: true, ...jScope, ...(q.district ? { district: q.district } : {}), ...(q.taluka ? { taluka: q.taluka } : {}) };

    const [inventory, complaints, events, demand, demandByDistrict, officers, verifiedOwners, registeredBusinesses, surveyCoverage, verificationTrend, reportTrend, topReports, qrByZone] = await Promise.all([
        Parking.aggregate([
            { $match: match },
            {
                $facet: {
                    statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
                    districts: [{ $group: { _id: { $ifNull: ['$district', 'Unspecified'] }, count: { $sum: 1 }, capacity: { $sum: '$capacity.total' } } }],
                    talukas: [{ $group: { _id: { $ifNull: ['$taluka', 'Unspecified'] }, count: { $sum: 1 }, capacity: { $sum: '$capacity.total' } } }],
                    ownerships: [{ $group: { _id: { $ifNull: ['$ownershipType', 'GOVERNMENT'] }, count: { $sum: 1 }, capacity: { $sum: '$capacity.total' } } }],
                    wards: [{ $group: { _id: { $ifNull: ['$ward', 'Unspecified'] }, count: { $sum: 1 }, capacity: { $sum: '$capacity.total' }, mappedAreaSqMeters: { $sum: '$areaSqMeters' } } }],
                    localities: [{ $group: { _id: { $ifNull: ['$locality', 'Unspecified'] }, count: { $sum: 1 }, capacity: { $sum: '$capacity.total' } } }],
                    published: [{ $match: { status: 'PUBLISHED' } }, { $group: { _id: null, car: { $sum: '$capacity.car' }, bike: { $sum: '$capacity.bike' }, total: { $sum: '$capacity.total' }, unknownSplit: { $sum: { $cond: [{ $or: [{ $eq: [{ $ifNull: ['$capacity.car', null] }, null] }, { $eq: [{ $ifNull: ['$capacity.bike', null] }, null] }] }, 1, 0] } } } }],
                    fees: [{ $match: { status: 'PUBLISHED' } }, { $group: { _id: '$fee.type', count: { $sum: 1 } } }],
                    reverify: [{ $match: { status: 'PUBLISHED', reverifyAt: { $lte: new Date() } } }, { $count: 'count' }]
                }
            }
        ]),
        Report.aggregate([{ $match: reportMatch }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
        Event.aggregate([{ $match: eventMatch }, { $group: { _id: '$type', count: { $sum: 1 } } }]),
        Event.aggregate([{ $match: { ...eventMatch, type: 'SEARCH' } }, { $group: { _id: '$destinationCell', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 100 }]),
        Event.aggregate([{ $match: { ...eventMatch, type: 'SEARCH' } }, { $group: { _id: { $ifNull: ['$district', 'Unspecified'] }, count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
        User.countDocuments({ role: R.S, isActive: true }),
        User.countDocuments({ role: R.O, ownerStatus: { $in: ['VERIFIED', 'ACTIVE'] } }),
        Business.countDocuments(bizFilter),
        Area.aggregate([{ $match: areaFilter }, { $group: { _id: '$surveyStatus', count: { $sum: 1 } } }]),
        Review.aggregate([{ $match: { ...dateMatch, parkingId: { $in: scopedIds }, action: { $in: ['SUBMIT', 'APPROVE', 'REJECT', 'RETURN', 'PUBLISH'] } } }, { $group: { _id: { $concat: [{ $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' } }, ' · ', '$action'] }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 120 }]),
        Report.aggregate([{ $match: reportMatch }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 120 }]),
        Report.aggregate([{ $match: { ...reportMatch, parkingId: { $ne: null, ...(reportMatch.parkingId || {}) } } }, { $group: { _id: '$parkingId', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 20 }, { $lookup: { from: 'parkingAreas', localField: '_id', foreignField: '_id', as: 'p' } }, { $project: { _id: { $ifNull: [{ $arrayElemAt: ['$p.name', 0] }, { $toString: '$_id' }] }, count: 1 } }]),
        Event.aggregate([{ $match: { ...eventMatch, type: 'QR_SCAN' } }, { $group: { _id: '$parkingId', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 30 }, { $lookup: { from: 'parkingAreas', localField: '_id', foreignField: '_id', as: 'p' } }, { $project: { _id: { $ifNull: [{ $arrayElemAt: ['$p.name', 0] }, { $toString: '$_id' }] }, count: 1 } }])
    ]);

    ok(res, {
        ...inventory[0],
        complaints,
        events,
        demand,
        demandByDistrict,
        officers,
        verifiedOwners,
        registeredBusinesses,
        surveyCoverage,
        verificationTrend,
        reportTrend,
        topReports,
        qrByZone
    });
}));
