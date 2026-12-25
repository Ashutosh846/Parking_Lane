import { R, fail, assertJurisdiction, validBoundary } from './domain.js';
import { pointInGeoJSON } from './vidarbha.js';
import { restrictionDistrict } from './restriction-geometry.js';
import { Parking, RestrictedZone, Area, AdminGeography } from '../models/index.js';

// Only actual geometry—not a client-supplied district—determines authority scope.
export async function restrictedZoneGeo(actor, boundary, session) {
    if (![R.A, R.T].includes(actor?.role)) fail(403, 'FORBIDDEN', 'Only NMC Admin or Traffic Police can manage restricted zones');
    const {district,vertices} = restrictionDistrict(boundary);
    const geo = await restrictionLocationScope(district, vertices, actor, session);
    assertJurisdiction(actor, geo);
    return geo;
}

// Apply narrower scope only when authoritative stored boundaries cover the point/zone.
export async function restrictionLocationScope(district, vertices, actor, session) {
    const geo = { district:district.name, division:district.division };
    const j = actor?.jurisdiction;
    const places = await AdminGeography.find({
        level:'TALUKA', district:geo.district, boundary:{$exists:true},
        ...(j?.level === 'TALUKA' ? {name:{$in:j.talukas || []}} : {})
    }).select('name boundary').session(session || null).lean();
    const place = places.find(p => vertices.every(c => pointInGeoJSON(c,p.boundary)));
    if (place) geo.taluka = place.name;
    const areas = await Area.find({
        district:geo.district, isActive:true, boundary:{$exists:true},
        ...(j?.level === 'AREA' ? {_id:{$in:actor.areaIds || []}} : {})
    }).select('boundary taluka').sort({_id:1}).session(session || null).lean();
    const area = areas.find(a => vertices.every(c => pointInGeoJSON(c,a.boundary)));
    if (area) {
        geo.areaId = area._id;
        if (!geo.taluka && area.taluka) geo.taluka = area.taluka;
    }
    return geo;
}

export async function assertNoRestrictedZone(parking, session) {
    if (!parking.boundary && !parking.entrance) return;
    const geometry = [];
    if (validBoundary(parking.boundary)) geometry.push(parking.boundary);
    for (const point of [parking.entrance, parking.exit]) if (point?.type === 'Point') geometry.push(point);
    if (!geometry.length) return;
    const query = { active: true, $or: geometry.map(g => ({boundary:{$geoIntersects:{$geometry:g.toObject ? g.toObject() : g}}})) };
    const conflict = await RestrictedZone.findOne(query).select('name').session(session || null).lean();
    if (conflict) fail(409, 'RESTRICTED_ZONE_CONFLICT', 'Parking overlaps an active no-parking zone. Correct the boundary or ask Traffic Police to verify the restriction.');
}

// Keep previously published parking suppressed while any active restriction overlaps it.
// This does not alter its published status, fee, capacity, or approval history.
export async function syncRestrictedParking(zone, session) {
    await Parking.updateMany({restrictedZoneIds: zone._id}, {$pull:{restrictedZoneIds:zone._id}}, {session});
    if (!zone.active) return 0;
    const geometry = zone.boundary.toObject ? zone.boundary.toObject() : zone.boundary;
    const match = {
        status: 'PUBLISHED',
        $or: ['boundary','entrance','exit'].map(key => ({[key]:{$geoIntersects:{$geometry:geometry}}}))
    };
    const result = await Parking.updateMany(match, {$addToSet:{restrictedZoneIds:zone._id}}, {session});
    return result.modifiedCount;
}
