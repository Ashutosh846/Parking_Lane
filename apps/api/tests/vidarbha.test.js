import test from 'node:test';
import assert from 'node:assert/strict';
import {
    VIDARBHA_DIVISIONS, getDistricts, findDistrictForPoint,
    isInsideVidarbha, getVidarbhaMultiPolygon, getTalukasForDistrict
} from '../src/services/vidarbha.js';
import { buildSuggestions } from '../src/services/suggestions.js';
import { recommend, permissionAt } from '../src/services/regulations.js';

test('Vidarbha dataset covers both divisions and all 11 districts with GeoJSON boundaries', () => {
    const districts = getDistricts();
    assert.equal(VIDARBHA_DIVISIONS.length, 2);
    assert.equal(districts.length, 11);
    const names = new Set(districts.map(d => d.name));
    for (const expected of ['Nagpur', 'Wardha', 'Bhandara', 'Gondia', 'Chandrapur', 'Gadchiroli', 'Amravati', 'Akola', 'Buldhana', 'Washim', 'Yavatmal']) {
        assert(names.has(expected), `Missing district ${expected}`);
    }
    const region = getVidarbhaMultiPolygon();
    assert.equal(region.type, 'MultiPolygon');
    assert(region.coordinates.length >= 11);
});

test('point-in-polygon detects all 11 districts and excludes coordinates outside Vidarbha', () => {
    for (const d of getDistricts()) {
        const [lng, lat] = d.centroid.coordinates;
        assert(isInsideVidarbha(lat, lng), `Centroid should be inside Vidarbha for ${d.name}`);
        const hit = findDistrictForPoint(lat, lng);
        assert.equal(hit?.name, d.name, `Centroid lookup failed for ${d.name}`);
    }
    // Mumbai, Pune, New Delhi must be excluded
    assert.equal(isInsideVidarbha(19.0760, 72.8777), false);
    assert.equal(isInsideVidarbha(18.5204, 73.8567), false);
    assert.equal(isInsideVidarbha(28.6139, 77.2090), false);
});

test('Vidarbha autocomplete covers towns, landmarks, Marathi names, and district filtering', () => {
    const examples = [
        ['Sitabuldi', 'Nagpur'],
        ['Ambazari Lake', 'Nagpur'],
        ['Ramtek', 'Nagpur'],
        ['Hinganghat', 'Wardha'],
        ['Sevagram', 'Wardha'],
        ['Chikhaldara', 'Amravati'],
        ['Rajkamal Chowk', 'Amravati'],
        ['Shegaon', 'Buldhana'],
        ['Lonar', 'Buldhana'],
        ['Khamgaon', 'Buldhana'],
        ['Akot', 'Akola'],
        ['Pusad', 'Yavatmal'],
        ['Wani', 'Yavatmal'],
        ['Warora', 'Chandrapur'],
        ['Ballarpur', 'Chandrapur'],
        ['Brahmapuri', 'Chandrapur'],
        ['Tirora', 'Gondia'],
        ['Sakoli', 'Bhandara'],
        ['Desaiganj', 'Gadchiroli'],
        ['Aheri', 'Gadchiroli'],
        ['Karanja (Lad)', 'Washim']
    ];
    for (const [q, expectedDistrict] of examples) {
        const res = buildSuggestions(q);
        assert(res.some(x => x.district === expectedDistrict), `Expected ${expectedDistrict} match for ${q}`);
    }

    // Marathi place names
    assert(buildSuggestions('अमरावती').some(x => x.name === 'Amravati'));
    assert(buildSuggestions('शेगाव').some(x => x.district === 'Buldhana'));

    // District filtering
    const filtered = buildSuggestions('Station', { district: 'Amravati' });
    assert(filtered.length > 0);
    assert(filtered.every(x => x.district === 'Amravati'));

    assert(getTalukasForDistrict('Yavatmal').length >= 16);
});

test('recommendation excludes restricted private parking from general public queries and treats business/gov fairly', () => {
    const base = {
        status: 'PUBLISHED',
        vehicleTypes: ['CAR', 'BIKE'],
        fee: { type: 'FREE' },
        timing: { mode: 'ALL_DAY' },
        roadAccessConfirmed: true,
        capacity: { total: 10, car: 5, bike: 5, accessible: 1 },
        approvedAt: '2026-12-01T00:00:00Z',
        distanceMeters: 100
    };
    const q = { radius: 500, vehicle: 'CAR', duration: 60 };
    assert.equal(recommend({ ...base, ownershipType: 'BUSINESS', eligibility: 'CUSTOMER_ONLY' }, q), null);
    assert.equal(recommend({ ...base, ownershipType: 'BUSINESS', eligibility: 'EMPLOYEE_ONLY' }, q), null);
    assert(recommend({ ...base, ownershipType: 'BUSINESS', eligibility: 'CUSTOMER_ONLY' }, { ...q, eligibility: 'CUSTOMER_ONLY' }) !== null);

    // Identical attributes -> identical score regardless of GOVERNMENT vs BUSINESS
    const gov = recommend({ ...base, ownershipType: 'GOVERNMENT', eligibility: 'PUBLIC_FREE' }, q);
    const biz = recommend({ ...base, ownershipType: 'BUSINESS', eligibility: 'PUBLIC_FREE' }, q);
    assert.equal(gov.score, biz.score);

    // Operator immediate temporary closure blocks permission
    const closed = {
        ...base,
        ownerClosure: { active: true, reason: 'Maintenance', startAt: new Date(Date.now() - 60000).toISOString() }
    };
    assert.equal(permissionAt(closed, Date.now(), 'CAR').allowed, false);
});
