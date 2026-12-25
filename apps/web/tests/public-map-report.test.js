import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PUBLIC_MAP_CENTER, PUBLIC_MAP_ZOOM, PUBLIC_MAP_BBOX, viewportCenter, zoneInViewport } from '../src/public-map-location.js';
import { lookupPoint, containsPoint, measureBoundary } from '../src/parking-geometry.js';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const [lat,lng] = PUBLIC_MAP_CENTER;
const rectangle = (x,y,step=.0001) => [[x,y],[x+step,y],[x+step,y+step],[x,y+step],[x,y]];
const zone = (x,y,active=true) => ({active,boundary:{type:'MultiPolygon',coordinates:[[rectangle(x,y)]]}});
test('public map default is the exact requested coordinate at street-level zoom', () => {
    assert.deepEqual(PUBLIC_MAP_CENTER,[21.18753082993942,79.07848464914572]);
    assert.equal(PUBLIC_MAP_ZOOM,17);
    const center = viewportCenter(PUBLIC_MAP_BBOX);
    assert.ok(Math.abs(center[0]-lat)<1e-10 && Math.abs(center[1]-lng)<1e-10);
    assert.match(read('Public.jsx'), /initialCenter=\{PUBLIC_MAP_CENTER\}/);
    assert.match(read('Public.jsx'), /const \[target, setTarget\] = useState\(null\)/);
});
test('sidebar lists active restrictions in the visible area, not unrelated distant zones', () => {
    assert.equal(zoneInViewport(zone(lng,lat),PUBLIC_MAP_BBOX),true);
    assert.equal(zoneInViewport(zone(lng,lat,false),PUBLIC_MAP_BBOX),false);
    assert.equal(zoneInViewport(zone(lng+1,lat+1),PUBLIC_MAP_BBOX),false);
    assert.equal(zoneInViewport({active:true},PUBLIC_MAP_BBOX),false);
    assert.deepEqual(viewportCenter('invalid'),PUBLIC_MAP_CENTER);
});
test('no-parking marker is derived from the zone geometry and inside the drawn zone', () => {
    const z=zone(lng,lat);
    const point=lookupPoint(z);
    assert.ok(containsPoint(z.boundary,point));
    assert.ok(measureBoundary(z.boundary).area>0);
    assert.equal(zoneInViewport(z,[lng-.001,lat-.001,lng+.001,lat+.001].join(',')),true);
});
test('public restriction click opens separate red preview, not a parking navigation request', () => {
    const src=read('Public.jsx'), map=read('Map.jsx');
    assert.match(src,/onSelectRestricted=\{selectRestrictedZone\}/);
    assert.match(src,/<ParkingMapPreview p=\{zone\} restrictedZone/);
    assert.match(src,/selectedZone \? \(/);
    assert.match(src,/setSelected\(null\); setSelectedRestricted\(zone._id\)/);
    assert.match(map,/icon:noParkingIcon/);
    assert.match(map,/layer.on\('click', e => onSelect\?\.\(z,e\)\)/);
});
test('report button opens an accessible native popup without navigating away', () => {
    const src=read('Extensions.jsx'), publicSrc=read('Public.jsx');
    assert.match(publicSrc,/<ReportForm initialCenter=\{reportCenter\}/);
    assert.doesNotMatch(publicSrc,/to="\/report\/new"/);
    assert.match(src,/el.showModal\(\)/);
    assert.match(src,/onCancel=\{e => \{ e.preventDefault\(\); requestClose\(\); \}\}/);
    assert.match(src,/PointPicker enableArcgis compact showGps=\{false\}/);
    assert.match(src,/URL.revokeObjectURL\(url\)/);
    assert.match(src,/setGps\(pt\); setSource\('Map-selected point'\)/);
});
