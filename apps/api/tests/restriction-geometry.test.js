import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictionDistrict, assertReportNearZone } from '../src/services/restriction-geometry.js';
import { R, assertJurisdiction, boundaryOverlap } from '../src/services/domain.js';

const polygon = (lng,lat,step=.0001) => ({type:'MultiPolygon',coordinates:[[[[lng,lat],[lng+step,lat],[lng+step,lat+step],[lng,lat+step],[lng,lat]]]]});
const nagpur = polygon(79.0806,21.1498);
test('restricted area derives its scope from geometry',()=>{
    const {district,vertices}=restrictionDistrict(nagpur);
    assert.equal(district.name,'Nagpur'); assert.equal(vertices.length,4);
    assert.throws(()=>restrictionDistrict(polygon(72.8,19.1)), {code:'OUTSIDE_DISTRICT'});
    assert.throws(()=>restrictionDistrict({type:'MultiPolygon',coordinates:[]}), {code:'INVALID_GEOMETRY'});
});
test('zone must cover or be within 30 m of a reported entrance',()=>{
    assert.doesNotThrow(()=>assertReportNearZone({type:'Point',coordinates:[79.08065,21.14985]},nagpur));
    assert.doesNotThrow(()=>assertReportNearZone({type:'Point',coordinates:[79.08059,21.1498]},nagpur));
    assert.throws(()=>assertReportNearZone({type:'Point',coordinates:[79.1,21.1498]},nagpur), {code:'ZONE_LOCATION_MISMATCH'});
    assert.throws(()=>assertReportNearZone(null,nagpur), {code:'ZONE_LOCATION_MISMATCH'});
});
test('Traffic Police district jurisdiction is enforced',()=>{
    const geo={district:'Nagpur',division:'Nagpur'};
    assert.doesNotThrow(()=>assertJurisdiction({role:R.T,jurisdiction:{level:'DISTRICT',districts:['Nagpur']}},geo));
    assert.throws(()=>assertJurisdiction({role:R.T,jurisdiction:{level:'DISTRICT',districts:['Wardha']}},geo), {code:'JURISDICTION_DENIED'});
});
test('geometric overlap detects a conflicting boundary',()=>{
    assert.equal(boundaryOverlap(nagpur,polygon(79.08065,21.14985)),true);
    assert.equal(boundaryOverlap(nagpur,polygon(79.082,21.15)),false);
});
