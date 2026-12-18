import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSuggestions, scoreTextMatch } from '../src/services/suggestions.js';

test('suggestions match prefixes and landmarks locally before search submit', () => {
    const res = buildSuggestions('sit');
    assert(res.some(x => x.name === 'Sitabuldi'));
    const stn = buildSuggestions('station');
    assert(stn.some(x => x.name === 'Nagpur Railway Station'));
});

test('suggestions return similar fuzzy matches for typos and missing spaces', () => {
    assert.equal(buildSuggestions('sitabldi')[0].name, 'Sitabuldi');
    assert.equal(buildSuggestions('dharampet')[0].name, 'Dharampeth');
    assert.equal(buildSuggestions('zeromile')[0].name, 'Zero Mile Freedom Park');
    assert(buildSuggestions('railwy staton').some(x => x.name === 'Nagpur Railway Station'));
});

test('suggestions search parking landmark, locality, lane and rank real above demo', () => {
    const parkings = [
        { name: 'DEMO Zone', isDemo: true, landmark: 'Sitabuldi', entrance: { coordinates: [79.082, 21.144] } },
        { name: 'Variety Lane Bay', isDemo: false, landmark: 'Sitabuldi Market', locality: 'Sitabuldi', lane: 'Main Road', entrance: { coordinates: [79.083, 21.145] } }
    ];
    const res = buildSuggestions('sitabldi', { parkings });
    const varietyIdx = res.findIndex(x => x.name === 'Variety Lane Bay');
    const demoIdx = res.findIndex(x => x.name === 'DEMO Zone');
    assert(varietyIdx !== -1);
    assert(demoIdx === -1 || varietyIdx < demoIdx);
    assert.equal(res[varietyIdx].subtitle, 'Registered parking · Sitabuldi');
});

test('suggestions include active survey areas with boundary centroids and ignore unrelated noise', () => {
    const areas = [
        {
            name: 'Central Zone Alpha',
            code: 'CZA',
            boundary: { type: 'MultiPolygon', coordinates: [[[[79.08, 21.14], [79.09, 21.14], [79.09, 21.15], [79.08, 21.15], [79.08, 21.14]]]] }
        }
    ];
    const res = buildSuggestions('central zon', { areas });
    assert(res.some(x => x.name === 'Central Zone Alpha' && x.kind === 'area'));
    assert.deepEqual(buildSuggestions('zzzzqqqq'), []);
    assert.deepEqual(buildSuggestions('a'), []);
    assert.equal(scoreTextMatch('a', ['Sitabuldi']).score, 0);
});
