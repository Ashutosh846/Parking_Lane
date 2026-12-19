// WGS84 GeoJSON uses [longitude, latitude]. Area matches the existing API's local projection.
const valid = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
function outerRings(b) {
    const polygons = b?.type === 'Polygon' ? [b.coordinates] : b?.type === 'MultiPolygon' ? b.coordinates : [];
    return (polygons || []).map(p => p?.[0]).filter(r => Array.isArray(r) && r.length >= 4 && r.every(valid));
}
const rad = Math.PI / 180;
function distance(a,b) {
    const h = Math.sin((b[1]-a[1])*rad/2)**2 + Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin((b[0]-a[0])*rad/2)**2;
    return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
const round = v => Math.round(v*10)/10;
export function measureBoundary(b) {
    let area = 0, perimeter = 0;
    const polygons = outerRings(b).map(r => {
        const [x,y] = r[0], sx = 111320*Math.cos(y*rad), sy = 111320;
        let sum = 0, length = 0;
        const edges = [];
        for (let i = 0; i < r.length - 1; i++) {
            sum += (r[i][0]-x)*(r[i+1][1]-y) - (r[i+1][0]-x)*(r[i][1]-y);
            const d = distance(r[i],r[i+1]); length += d; edges.push(round(d));
        }
        const a = Math.abs(sum)*sx*sy/2;
        area += a; perimeter += length;
        return { area:round(a), perimeter:round(length), edges };
    });
    return { area:round(area), perimeter:round(perimeter), polygons };
}
function onSegment(p,a,b) {
    const dx = b[0]-a[0], dy = b[1]-a[1], px = p[0]-a[0], py = p[1]-a[1];
    const len = dx*dx+dy*dy;
    if (len === 0) return Math.abs(px)<1e-10 && Math.abs(py)<1e-10;
    const t = (px*dx+py*dy)/len;
    return t>=-1e-9 && t<=1+1e-9 && Math.abs(dx*py-dy*px) < 1e-10*Math.sqrt(len);
}
function inRing(p,r) {
    let inside = false;
    for (let i=0,j=r.length-1; i<r.length; j=i++) {
        const a=r[i], b=r[j];
        if (onSegment(p,a,b)) return true;
        if ((a[1]>p[1]) !== (b[1]>p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
    }
    return inside;
}
export function containsPoint(b,p) {
    return valid(p) && outerRings(b).some(r=>inRing(p,r));
}
export function lookupPoint(d) {
    const rings=outerRings(d?.boundary);
    if (!rings.length) return null;
    if (valid(d.entrance?.coordinates)) return d.entrance.coordinates;
    // Use the largest polygon's centroid; for concave shapes use an interior edge fallback.
    const ring = rings.reduce((a,b)=>measureBoundary({type:'Polygon',coordinates:[a]}).area >= measureBoundary({type:'Polygon',coordinates:[b]}).area?a:b);
    const [x,y]=ring[0]; let cross=0,cx=0,cy=0;
    for(let i=0;i<ring.length-1;i++){
        const ax=ring[i][0]-x,ay=ring[i][1]-y,bx=ring[i+1][0]-x,by=ring[i+1][1]-y;
        const c=ax*by-bx*ay; cross+=c;cx+=(ax+bx)*c;cy+=(ay+by)*c;
    }
    const center=cross ? [x+cx/(3*cross),y+cy/(3*cross)] : ring[0];
    return inRing(center,ring) ? center : [(ring[0][0]+ring[1][0])/2,(ring[0][1]+ring[1][1])/2];
}
export function matchingAreas(areas,d) {
    const rings=outerRings(d.boundary);
    if (!rings.length) return [];
    return areas.filter(a=>a.isActive && a.boundary && rings.every(r=>r.every(p=>containsPoint(a.boundary,p))) && (!d.entrance || containsPoint(a.boundary,d.entrance.coordinates)));
}
