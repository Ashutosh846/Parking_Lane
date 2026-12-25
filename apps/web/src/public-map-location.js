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
