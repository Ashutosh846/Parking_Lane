import { districtLocation, normalizeReverse } from '../services/reverse-location.js';
import { sharedGeocode } from '../services/shared-geocode.js';
import { permissionAt, recommend, publicCode, configuredWeights, effectiveEligibility, isEligibleForQuery } from '../services/regulations.js';
import { logSearch } from './extensions.js';
import { Router } from 'express';
import { rateLimit } from '../middleware/rate-limit.js';
import { z } from 'zod';
import { Parking, Media, Area, Business, AdminGeography } from '../models/index.js';
import { config } from '../config/env.js';
import { parse, id, pagination, vehicle } from '../services/validation.js';
import { publicVehicle, fail, bboxFilter, ownershipTypes, parkingEligibility } from '../services/domain.js';
import { wrap, ok, must, limitHandler } from '../middleware/http.js';
import { downloadImage } from '../services/storage.js';
import { viewUrl, authorizeMedia } from '../services/media-access.js';
import { suggestPlaces } from '../services/geocoder.js';
import {
    VIDARBHA_DIVISIONS, getDistricts, getTalukasForDistrict,
    getVidarbhaMultiPolygon, getDatasetMeta, isInsideVidarbha, resolveDistrict, findDistrictForPoint
} from '../services/vidarbha.js';

export const publicRoutes = Router();

const fields = 'name lane landmark address division district taluka city ward locality ownershipType ownerId businessId eligibility category description contactPhone customerConditions maxVehicleDimensions vehicleTypes capacity fee timing restrictions entrance boundary isDemo status safetyFlag approvedAt surveyDate publishedAt parkingCode exit areaSqMeters roadWidthMeters usableWidthMeters maxDurationMinutes specialSchedules temporaryRestrictions ownerClosure roadAccessConfirmed';
const projection = Object.fromEntries(fields.split(' ').map(k => [k, 1]));

const cleanPublic = p => {
    const { safetyFlag, temporaryRestrictions, contactPhone, ownerId, ...rest } = p;
    return {
        ...rest,
        eligibility: effectiveEligibility(p),
        ...(safetyFlag?.active ? { safetyFlag: { active: true } } : {}),
        temporaryRestrictions: (temporaryRestrictions || []).map(r => ({
            kind: r.kind, startAt: r.startAt, endAt: r.endAt, vehicleTypes: r.vehicleTypes, reason: r.reason
        }))
    };
};

const base = () => ({ status: 'PUBLISHED', 'restrictedZoneIds.0': { $exists: false }, ...(config.demo ? {} : { isDemo: false }) });

async function attachBusinessNames(records) {
    const bizIds = [...new Set(records.map(r => r.businessId).filter(Boolean).map(String))];
    if (!bizIds.length) return records;
    const businesses = await Business.find({ _id: { $in: bizIds } }).select('name category verificationStatus').lean();
    const map = new Map(businesses.map(b => [String(b._id), b]));
    return records.map(r => {
        const b = r.businessId ? map.get(String(r.businessId)) : null;
        return b ? { ...r, businessName: b.name, businessCategory: b.category } : r;
    });
}

// Regional administrative hierarchy endpoints
publicRoutes.get('/regions', wrap(async (req, res) => {
    const meta = getDatasetMeta();
    const boundary = getVidarbhaMultiPolygon();
    ok(res, {
        state: 'Maharashtra',
        region: 'Vidarbha',
        divisions: VIDARBHA_DIVISIONS,
        districtCount: 11,
        boundary
    }, meta);
}));

publicRoutes.get('/districts', wrap(async (req, res) => {
    const includeBoundary = req.query.boundary !== 'false';
    const districts = getDistricts().map(d => ({
        code: d.code,
        name: d.name,
        marathiName: d.marathiName,
        division: d.division,
        centroid: d.centroid,
        bbox: d.bbox,
        talukaCount: d.talukas.length,
        ...(includeBoundary ? { boundary: d.boundary } : {})
    }));
    ok(res, districts, getDatasetMeta());
}));

publicRoutes.get('/talukas', wrap(async (req, res) => {
    const district = String(req.query.district || '').trim();
    if (!district) fail(422, 'DISTRICT_REQUIRED', 'Specify a Vidarbha district');
    const resolved = resolveDistrict(district);
    if (!resolved) fail(404, 'NOT_FOUND', 'District not found in Vidarbha');
    ok(res, getTalukasForDistrict(resolved.name), { district: resolved.name, division: resolved.division });
}));

publicRoutes.get('/parking', wrap(async (req, res) => {
    const q = parse(pagination.extend({
        bbox: z.string().optional(),
        district: z.string().trim().max(80).optional(),
        taluka: z.string().trim().max(80).optional(),
        city: z.string().trim().max(120).optional(),
        locality: z.string().trim().max(120).optional(),
        ownershipType: z.enum(ownershipTypes).optional(),
        eligibility: z.enum(parkingEligibility).optional(),
        fee: z.enum(['FREE', 'PAID']).optional(),
        accessible: z.enum(['true', 'false']).optional(),
        vehicle: vehicle.optional()
    }).strict(), req.query);

    const f = {
        ...base(),
        ...(q.bbox ? bboxFilter(q.bbox) : {}),
        ...(q.district ? { district: resolveDistrict(q.district)?.name || q.district } : {}),
        ...(q.taluka ? { taluka: q.taluka } : {}),
        ...(q.city ? { city: q.city } : {}),
        ...(q.locality ? { locality: q.locality } : {}),
        ...(q.ownershipType ? { ownershipType: q.ownershipType } : {}),
        ...(q.eligibility ? { eligibility: q.eligibility } : {}),
        ...(q.fee ? { 'fee.type': q.fee } : {}),
        ...(q.accessible === 'true' ? { 'capacity.accessible': { $gt: 0 } } : {}),
        ...(q.vehicle ? { vehicleTypes: publicVehicle(q.vehicle) } : {})
    };
    const [raw, total] = await Promise.all([
        Parking.find(f).select(fields).sort({ _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
        Parking.countDocuments(f)
    ]);
    const withBiz = await attachBusinessNames(raw);
    ok(res, withBiz.map(p => ({ ...cleanPublic(p), permission: permissionAt(p) })), { page: q.page, limit: q.limit, total });
}));

publicRoutes.get('/parking/nearby', wrap(async (req, res) => {
    const q = parse(z.object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        radius: z.coerce.number().refine(x => [100, 250, 500, 1000, 2000].includes(x)),
        vehicle: vehicle.optional(),
        arrival: z.string().datetime().optional(),
        duration: z.coerce.number().int().min(1).max(10080).default(1),
        fee: z.enum(['FREE', 'PAID']).optional(),
        accessible: z.enum(['true', 'false']).optional(),
        maxCost: z.coerce.number().nonnegative().optional(),
        maxWalk: z.coerce.number().positive().max(10000).optional(),
        district: z.string().trim().max(80).optional(),
        ownershipType: z.enum(ownershipTypes).optional(),
        eligibility: z.enum(parkingEligibility).optional(),
        includeRestricted: z.enum(['true', 'false']).optional()
    }).strict(), req.query);

    const query = {
        ...base(),
        ...(q.vehicle ? { vehicleTypes: publicVehicle(q.vehicle) } : {}),
        ...(q.ownershipType ? { ownershipType: q.ownershipType } : {}),
        ...(q.district ? { district: resolveDistrict(q.district)?.name || q.district } : {})
    };

    const data = await Parking.aggregate([
        { $geoNear: { near: { type: 'Point', coordinates: [q.lng, q.lat] }, key: 'entrance', spherical: true, distanceField: 'distanceMeters', maxDistance: q.radius, query } },
        { $limit: 1001 },
        { $project: { ...projection, distanceMeters: 1 } }
    ]);

    const withBiz = await attachBusinessNames(data);
    const now = Date.now();
    const params = {
        ...q,
        arrival: q.arrival ? +new Date(q.arrival) : now,
        accessible: q.accessible === 'true',
        includeRestricted: q.includeRestricted === 'true'
    };

    const real = withBiz
        .filter(p => !p.isDemo)
        .map(p => recommend(p, params, now, configuredWeights(process.env.RECOMMENDATION_WEIGHTS)))
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || a.distanceMeters - b.distanceMeters);

    const demos = withBiz
        .filter(p => p.isDemo && isEligibleForQuery(p, params))
        .map(p => ({ ...cleanPublic(p), permission: permissionAt(p) }));

    const best = real[0];
    const closest = [...real].sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
    const budget = real.filter(p => p.estimatedCost != null).sort((a, b) => a.estimatedCost - b.estimatedCost)[0];
    const categories = {
        best: best?._id,
        closest: closest?._id,
        budget: budget?._id,
        accessible: real.find(p => p.capacity?.accessible > 0)?._id,
        bike: real.find(p => p.vehicleTypes.includes('BIKE'))?._id,
        planned: q.arrival ? best?._id : undefined
    };

    await logSearch(q).catch(e => console.error('Analytics event failed', e.code));
    ok(res, [...real, ...demos].slice(0, 100).map(cleanPublic), {
        truncated: data.length > 1000 || real.length + demos.length > 100,
        categories
    });
}));

async function loadSuggestionContext() {
    const [parkings, areas, businesses, adminGeos] = await Promise.all([
        Parking.find({ ...base(), entrance: { $exists: true } }).select('name landmark lane address ward locality taluka district ownershipType entrance isDemo parkingCode').limit(500).lean(),
        Area.find({ isActive: true, boundary: { $exists: true } }).select('name code locality taluka district boundary').limit(150).lean(),
        Business.find({ verificationStatus: { $in: ['VERIFIED', 'ACTIVE'] }, location: { $exists: true } }).select('name category locality taluka district address location').limit(300).lean(),
        AdminGeography.find({ centroid: { $exists: true } }).select('name marathiName altNames level taluka district centroid').limit(400).lean()
    ]);
    const cachedPlaces = [];
    for (const hit of cache.values()) {
        if (Array.isArray(hit?.data)) cachedPlaces.push(...hit.data);
    }
    return { parkings, areas, businesses, adminGeos, cachedPlaces };
}

// Configurable Vidarbha-wide autocomplete: never calls public Nominatim per keystroke.
publicRoutes.get('/places/suggest', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 60 }), wrap(async (req, res) => {
    const q = parse(z.object({
        q: z.string().trim().min(2).max(100),
        district: z.string().trim().max(80).optional(),
        limit: z.coerce.number().int().min(1).max(15).default(8),
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional()
    }).strict(), req.query);

    const ctx = await loadSuggestionContext();
    const out = await suggestPlaces(q.q, {
        ...ctx,
        district: q.district || '',
        limit: q.limit,
        lat: q.lat ?? null,
        lng: q.lng ?? null
    });
    ok(res, out.results, out.meta);
}));

// Backward-compatible local suggestion endpoint
publicRoutes.get('/suggestions', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 60 }), wrap(async (req, res) => {
    const { q, district } = parse(z.object({ q: z.string().trim().min(2).max(100), district: z.string().trim().max(80).optional() }).strict(), req.query);
    const ctx = await loadSuggestionContext();
    const out = await suggestPlaces(q, { ...ctx, district: district || '', limit: 8 });
    ok(res, out.results, out.meta);
}));

publicRoutes.get('/parking/:id', wrap(async (req, res) => {
    const p = must(await Parking.findOne({ ...base(), _id: parse(id, req.params.id) }).select(fields).lean());
    const [m, withBiz] = await Promise.all([
        Media.find({ parkingId: p._id, status: 'READY' }).lean(),
        attachBusinessNames([p])
    ]);
    const item = withBiz[0];
    res.set('Cache-Control', 'no-store');
    ok(res, {
        ...cleanPublic(item),
        permission: permissionAt(item),
        parkingCode: item.parkingCode || publicCode(item._id, resolveDistrict(item.district)?.code || 'NGP'),
        media: m.map(x => ({ _id: x._id, kind: x.kind, category: x.category, description: x.description, capturedAt: x.capturedAt, uploadedAt: x.uploadedAt, createdAt: x.createdAt, hotspots: x.hotspots || [], url: viewUrl(x) })).filter(x => x.url)
    });
}));

const cache = new Map();
let last = 0, pending = Promise.resolve();
async function fetchGeocode(q) {
    const url = new URL(config.geocoder.replace(/\/$/, '') + '/search');
    url.search = new URLSearchParams({
        q: `${q}, Vidarbha, Maharashtra, India`,
        format: 'jsonv2',
        limit: '8',
        countrycodes: 'in'
    });
    let response;
    try {
        response = await fetch(url, {
            headers: { 'User-Agent': `ParkLane/2.0 (${config.contact || 'local development'})` },
            signal: AbortSignal.timeout(9000)
        });
    } catch {
        fail(503, 'GEOCODER_UNAVAILABLE', 'Place search unavailable; try GPS or map selection');
    }
    if (!response.ok) fail(503, 'GEOCODER_UNAVAILABLE', 'Place search unavailable');
    return (await response.json())
        .map(x => ({
            name: x.display_name,
            lat: Number(x.lat),
            lng: Number(x.lon),
            district: findDistrictForPoint(Number(x.lat), Number(x.lon))?.name || ''
        }))
        .filter(x => isInsideVidarbha(x.lat, x.lng));
}

async function cachedGeocode(q, lookup) {
    if (config.serverless) {
        if (!config.contact || config.contact.startsWith('replace-'))
            fail(503, 'GEOCODER_NOT_CONFIGURED', 'Set GEOCODER_CONTACT to a real contact address; use GPS or map selection meanwhile');
        return sharedGeocode(q, lookup);
    }
    const key = q.toLowerCase(), hit = cache.get(key);
    if (hit && Date.now() - hit.time < 86400000) return hit.data;
    const task = pending.then(async () => {
        const again = cache.get(key);
        if (again && Date.now() - again.time < 86400000) return again.data;
        await new Promise(r => setTimeout(r, Math.max(0, 1100 - (Date.now() - last))));
        last = Date.now();
        const data = await lookup(q);
        if (cache.size >= 500) cache.delete(cache.keys().next().value);
        cache.set(key, { time: Date.now(), data });
        return data;
    });
    pending = task.catch(() => {});
    return task;
}

publicRoutes.get('/geocode', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 10 }), wrap(async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(2).max(120) }).strict(), req.query);
    ok(res, await cachedGeocode('forward:v1:' + q, () => fetchGeocode(q)));
}));

// Explicit parking drawing requests only. Use the same cache and provider pacing as forward geocoding.
publicRoutes.get('/location-details', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 10 }), wrap(async (req, res) => {
    const { lat, lng } = parse(z.object({
        lat: z.coerce.number().finite().min(-90).max(90),
        lng: z.coerce.number().finite().min(-180).max(180)
    }).strict(), req.query);
    if (!isInsideVidarbha(lat,lng)) fail(422,'OUTSIDE_VIDARBHA','Draw the parking within the Vidarbha region');
    const local = districtLocation(lat,lng);
    if (!config.contact || /^(replace-|your-real-contact|your-contact@example\.com)/i.test(config.contact)) {
        return ok(res,{ source:'local', details:local, message:'District detected where boundary data is available. Configure GEOCODER_CONTACT for street-address lookup, or complete address fields manually.' });
    }
    try {
        const key = 'reverse:v1:' + lat.toFixed(5) + ',' + lng.toFixed(5);
        const response = await cachedGeocode(key, async () => {
            const url = new URL(config.geocoder.replace(/\/$/, '') + '/reverse');
            url.search = new URLSearchParams({lat: lat.toFixed(5), lon: lng.toFixed(5), format:'jsonv2', addressdetails:'1', zoom:'18', 'accept-language':'en'});
            const r = await fetch(url,{headers:{'User-Agent': 'ParkLane/2.0 (' + config.contact + ')'},signal:AbortSignal.timeout(9000)});
            if (!r.ok) throw Error('Reverse geocoder unavailable');
            return await r.json();
        });
        if (!response?.display_name || response.error) return ok(res,{source:'local',details:local,message:'No mapped street address found. Enter missing details manually.'});
        const details=normalizeReverse(lat,lng,response);
        if (!details.address) return ok(res,{source:'local',details:local,message:'No matching street address found. Enter missing details manually.'});
        return ok(res,{source:'osm',details});
    } catch {
        return ok(res,{source:'local',details:local,message:'Street-address service unavailable. District filled when known; enter missing details or refresh later.'});
    }
}));

// Short-lived app-level media tickets: recheck parking state and current staff/owner scope on every read.
publicRoutes.get('/media/:mediaId/content', wrap(async (req, res) => {
    const media = await authorizeMedia(parse(id, req.params.mediaId), req.query.ticket);
    const bytes = await downloadImage(media.objectKey);
    res.set({
        'Cache-Control': 'private, no-store',
        'Content-Type': 'image/jpeg',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer'
    });
    res.send(bytes);
}));
