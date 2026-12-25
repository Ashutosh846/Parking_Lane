import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PUBLIC_MAP_CENTER, DEFAULT_PARKING_BBOX, chooseDefaultParking } from '../src/public-map-location.js';

const [lat,lng] = PUBLIC_MAP_CENTER;
const parking = (id,x,y,extra={}) => ({
    _id:id, status:'PUBLISHED', eligibility:'PUBLIC_FREE', permission:{allowed:true},
    entrance:{type:'Point',coordinates:[x,y]},
    boundary:{type:'MultiPolygon',coordinates:[[[[x,y],[x+.0001,y],[x+.0001,y+.0001],[x,y+.0001],[x,y]]]]},
    ...extra
});
test('prefer actual parking polygon containing the requested coordinate', () => {
    const containing = parking('contains',lng-.00005,lat-.00005);
    const nearby = parking('near',lng+.000001,lat+.000001);
    assert.equal(chooseDefaultParking([nearby,containing]),containing);
});
test('when not contained, pick nearest permitted genuine parking area', () => {
    const close = parking('close',lng+.0004,lat);
    const farther = parking('far',lng+.002,lat);
    const blocked = parking('blocked',lng,lat,{permission:{allowed:false}});
    const demo = parking('demo',lng,lat,{isDemo:true});
    const privateOnly = parking('private',lng,lat,{eligibility:'PRIVATE_RESTRICTED'});
    const noGeometry = parking('no-boundary',lng,lat,{boundary:null});
    const invalid = parking('bad',lng,lat,{boundary:{type:'MultiPolygon',coordinates:{}}});
    assert.equal(chooseDefaultParking([blocked,demo,privateOnly,noGeometry,invalid,farther,close]),close);
});
test('do not select a remote parking, unrelated demo, or unmapped place', () => {
    assert.equal(chooseDefaultParking([]),null);
    assert.equal(chooseDefaultParking([parking('outside',lng+.02,lat)]),null);
    assert.equal(chooseDefaultParking([parking('demo',lng,lat,{isDemo:true})]),null);
});
test('startup search covers one kilometer with longitude/latitude in correct order', () => {
    const [w,s,e,n] = DEFAULT_PARKING_BBOX.split(',').map(Number);
    assert.ok(w<lng && e>lng && s<lat && n>lat);
    assert.ok(e-w>.018 && n-s>.018);
});
test('satellite is default only when requested and selected polygon is fitted', () => {
    const map=readFileSync(new URL('../src/Map.jsx',import.meta.url),'utf8');
    const page=readFileSync(new URL('../src/Public.jsx',import.meta.url),'utf8');
    assert.match(page,/<MapView\s+enableArcgis\s+defaultSatellite\s+fitSelected/);
    assert.match(map,/\(defaultSatellite \? sat : street\).addTo\(m\)/);
    assert.match(map,/map.current.fitBounds\(boundary, \{padding:\[45,45\], maxZoom:19, animate\}\)/);
    assert.match(page,/onPointerDownCapture=\{cancelStartupSelection\}/);
    assert.match(page,/setSelected\(first\)/);
    assert.match(page,/const \[target, setTarget\] = useState\(null\)/);
});
