import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { satelliteConfig, ARCGIS_IMAGERY_URL, ARCGIS_ATTRIBUTION } from '../src/satellite-config.js';

test('requested maps get the ArcGIS URL in zoom/row/column order with attribution', () => {
    assert.deepEqual(satelliteConfig({}, true), {url: ARCGIS_IMAGERY_URL, attribution: ARCGIS_ATTRIBUTION});
    assert.match(ARCGIS_IMAGERY_URL, /\/tile\/\{z\}\/\{y\}\/\{x\}$/);
    assert.match(ARCGIS_ATTRIBUTION, /Powered by/);
});
test('other maps do not get an unrequested default layer', () => {
    assert.equal(satelliteConfig({}), null);
});
test('configured provider and attribution always override default', () => {
    const env = {VITE_SATELLITE_TILE_URL: 'https://example.com/{z}/{y}/{x}', VITE_SATELLITE_ATTRIBUTION: 'Licensed provider'};
    assert.deepEqual(satelliteConfig(env, true), {url: env.VITE_SATELLITE_TILE_URL, attribution: env.VITE_SATELLITE_ATTRIBUTION});
    assert.equal(satelliteConfig({...env, VITE_SATELLITE_ATTRIBUTION: ''}, true), null);
});
test('blank env defaults, ArcGIS-only URL uses provider credit, and disable works', () => {
    assert.equal(satelliteConfig({VITE_SATELLITE_TILE_URL: ''}, true).url, ARCGIS_IMAGERY_URL);
    assert.equal(satelliteConfig({VITE_SATELLITE_TILE_URL: ARCGIS_IMAGERY_URL}).attribution, ARCGIS_ATTRIBUTION);
    assert.equal(satelliteConfig({VITE_SATELLITE_TILE_URL: 'off'}, true), null);
    assert.equal(satelliteConfig({VITE_SATELLITE_ENABLED: 'false'}, true), null);
});
test('both public map entry points and the Add Parking editor opt in', () => {
    const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
    assert.equal((source('Public.jsx').match(/<MapView\s+enableArcgis|<MapView records=\{\[p\]\} fit enableArcgis/g) || []).length, 2);
    assert.match(source('Staff.jsx'), /<MapEditor enableArcgis boundary=/);
    assert.match(source('Map.jsx'), /satelliteConfig\(import\.meta\.env, true\)/);
});
