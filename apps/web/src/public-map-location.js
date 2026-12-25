import { containsPoint, lookupPoint, measureBoundary } from './parking-geometry.js';
import { straightLineMeters } from './navigation.js';

// The initial public map location is a viewport, not the visitor's GPS or a restriction.
export const PUBLIC_MAP_CENTER = Object.freeze([21.18753082993942, 79.07848464914572]);
export const PUBLIC_MAP_ZOOM = 17;
export const PUBLIC_MAP_BBOX = [
    PUBLIC_MAP_CENTER[1] - .008, PUBLIC_MAP_CENTER[0] - .005,
    PUBLIC_MAP_CENTER[1] + .008, PUBLIC_MAP_CENTER[0] + .005
].join(',');

function parseBounds(bbox) {
    const b = String(bbox || '').split(',').map(Number);
    return b.length === 4 && b.every(Number.isFinite) && b[0] <= b[2] && b[1] <= b[3] ? b : null;
}
export function viewportCenter(bbox) {
    const b = parseBounds(bbox);
    return b ? [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2] : PUBLIC_MAP_CENTER;
}
export function zoneInViewport(zone, bbox) {
    const b = parseBounds(bbox);
    if (!b || zone?.active === false) return false;
    const polygons = zone?.boundary?.type === 'MultiPolygon' ? zone.boundary.coordinates
        : zone?.boundary?.type === 'Polygon' ? [zone.boundary.coordinates] : [];
    return (polygons || []).some(polygon => {
        const points = (polygon?.[0] || []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (!points.length) return false;
        let west=Infinity, south=Infinity, east=-Infinity, north=-Infinity;
        for (const [lng,lat] of points) {
            west=Math.min(west,lng); south=Math.min(south,lat);
            east=Math.max(east,lng); north=Math.max(north,lat);
        }
        return west <= b[2] && east >= b[0] && south <= b[3] && north >= b[1];
    });
}

// Pick a nearby real, published, currently permitted parking area with a recorded boundary.
// Never manufacture a parking record or use the startup coordinate as GPS.
export const DEFAULT_PARKING_RADIUS_METERS = 1000;
const latitudeDelta = DEFAULT_PARKING_RADIUS_METERS / 111000;
const longitudeDelta = latitudeDelta / Math.cos(PUBLIC_MAP_CENTER[0] * Math.PI / 180);
export const DEFAULT_PARKING_BBOX = [
    PUBLIC_MAP_CENTER[1] - longitudeDelta, PUBLIC_MAP_CENTER[0] - latitudeDelta,
    PUBLIC_MAP_CENTER[1] + longitudeDelta, PUBLIC_MAP_CENTER[0] + latitudeDelta
].join(',');

export function chooseDefaultParking(records, center = PUBLIC_MAP_CENTER) {
    const point = [center[1], center[0]];
    const publicEligibility = new Set(['PUBLIC_FREE','PUBLIC_PAID','SHARED_COMMERCIAL']);
    let best = null, bestDistance = Infinity, bestContains = false;
    for (const p of records || []) {
        if (!p?._id || p.isDemo || p.status !== 'PUBLISHED' || p.permission?.allowed !== true ||
            !publicEligibility.has(p.eligibility || (p.fee?.type === 'PAID' ? 'PUBLIC_PAID' : 'PUBLIC_FREE'))) continue;
        let actual, contains;
        try {
            if (!(measureBoundary(p.boundary).area > 0)) continue;
            actual = lookupPoint(p);
            contains = containsPoint(p.boundary,point);
        } catch { continue; } // Invalid legacy boundaries must not prevent other candidates.

        const meters = straightLineMeters(point,actual);
        if (!contains && (meters == null || meters > DEFAULT_PARKING_RADIUS_METERS)) continue;
        // A surveyed parking covering the reference point wins over a merely nearby entrance.
        const distance = meters ?? Infinity;
        if (!best || (contains && !bestContains) || (contains === bestContains && distance < bestDistance)) {
            best = p; bestDistance = distance; bestContains = contains;
        }
    }
    return best;
}
