// Coordinate helpers use named latitude/longitude for UI and GeoJSON [lng,lat]
// for the server. Never derive a road route from straight-line distance.
export function validLngLat(p) {
    return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}
export function locationCoords(p) {
    if (!p) return null;
    const coords = [p.lng, p.lat];
    return validLngLat(coords) ? coords : null;
}
export const NAVIGATION_ACCURACY_METERS = 100;
const MAX_FIX_AGE_MS = 30000;
export function gpsLocation(position) {
    const { latitude: lat, longitude: lng, accuracy } = position.coords;
    if (!validLngLat([lng, lat])) throw Error('GPS returned invalid coordinates. Retry GPS.');
    return { lat, lng, source: 'gps', accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
        ...(Number.isFinite(position.timestamp) ? { capturedAt: position.timestamp } : {}) };
}
// Request a new position for each navigation action. A successful but low-quality
// fix may improve with one additional read; permission errors are not retried here.
function isFresh(fix, now) {
    return fix.capturedAt == null || (now - fix.capturedAt <= MAX_FIX_AGE_MS && fix.capturedAt <= now + 5000);
}
export function hasNavigationAccuracy(fix) {
    return Number.isFinite(fix?.accuracy) && fix.accuracy >= 0 && fix.accuracy <= NAVIGATION_ACCURACY_METERS;
}
export async function freshNavigationLocation(readPosition, now = Date.now) {
    let best = gpsLocation(await readPosition());
    if (isFresh(best, now()) && hasNavigationAccuracy(best)) return best;
    try {
        const next = gpsLocation(await readPosition());
        if (isFresh(next, now()) && (
            !isFresh(best, now()) ||
            (next.accuracy ?? Infinity) <= (best.accuracy ?? Infinity)
        )) best = next;
    } catch { /* Preserve the first fresh estimate, if available, rather than inventing a fix. */ }
    if (!isFresh(best, now())) throw Error('The browser returned an old location. Refresh GPS or use Google Maps current location.');
    return best;
}
export function straightLineMeters(a, b) {
    if (!validLngLat(a) || !validLngLat(b)) return null;
    const rad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
    const h = Math.sin(dLat/2)**2 + Math.cos(a[1]*rad) * Math.cos(b[1]*rad) * Math.sin(dLng/2)**2;
    return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0,h))));
}
export function formatDistance(meters) {
    if (!Number.isFinite(meters) || meters < 0) return '—';
    return meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(1) + ' km';
}
export function mapsDirectionsUrl(destination, origin, mode = 'drive') {
    if (!validLngLat(destination)) return null;
    const latLng = p => p[1] + ',' + p[0];
    const query = new URLSearchParams({ api: '1', destination: latLng(destination), travelmode: mode === 'walk' ? 'walking' : 'driving' });
    if (validLngLat(origin)) query.set('origin', latLng(origin));
    return 'https://www.google.com/maps/dir/?' + query;
}
// Live navigation delegates the origin to Google Maps. Never forward a stale or
// potentially different ParkLane location as a fixed origin for this action.
export function currentLocationDirectionsUrl(destination, mode = 'drive') {
    const url = mapsDirectionsUrl(destination, null, mode);
    return url ? url + '&dir_action=navigate' : null;
}
export function routeStartOffsetMeters(route, origin) {
    const geometry = (route?.drive || route?.approachWalk)?.geometry;
    return straightLineMeters(locationCoords(origin), geometry?.coordinates?.[0]);
}
export function navigationPayload(parkingId, origin, target, mode) {
    const start = locationCoords(origin);
    if (!start) throw Error('GPS location unavailable. Retry GPS.');
    const destination = target?.source !== 'gps' ? locationCoords(target) : null;
    return { parkingId, origin: start, mode, ...(destination ? { destination } : {}) };
}
