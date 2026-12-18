// Fetches simplified OpenStreetMap (ODbL) administrative boundaries for the 11 districts of Vidarbha.
// Usage: node scripts/fetch-vidarbha-boundaries.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DISTRICTS = [
    { code: 'NGP', name: 'Nagpur', division: 'Nagpur', marathiName: 'नागपूर', query: 'Nagpur district, Maharashtra, India' },
    { code: 'WRD', name: 'Wardha', division: 'Nagpur', marathiName: 'वर्धा', query: 'Wardha district, Maharashtra, India' },
    { code: 'BHD', name: 'Bhandara', division: 'Nagpur', marathiName: 'भंडारा', query: 'Bhandara district, Maharashtra, India' },
    { code: 'GND', name: 'Gondia', division: 'Nagpur', marathiName: 'गोंदिया', query: 'Gondia district, Maharashtra, India' },
    { code: 'CDP', name: 'Chandrapur', division: 'Nagpur', marathiName: 'चंद्रपूर', query: 'Chandrapur district, Maharashtra, India' },
    { code: 'GDC', name: 'Gadchiroli', division: 'Nagpur', marathiName: 'गडचिरोली', query: 'Gadchiroli district, Maharashtra, India' },
    { code: 'AMT', name: 'Amravati', division: 'Amravati', marathiName: 'अमरावती', query: 'Amravati district, Maharashtra, India' },
    { code: 'AKL', name: 'Akola', division: 'Amravati', marathiName: 'अकोला', query: 'Akola district, Maharashtra, India' },
    { code: 'BLD', name: 'Buldhana', division: 'Amravati', marathiName: 'बुलढाणा', query: 'Buldhana district, Maharashtra, India' },
    { code: 'WSM', name: 'Washim', division: 'Amravati', marathiName: 'वाशिम', query: 'Washim district, Maharashtra, India' },
    { code: 'YVT', name: 'Yavatmal', division: 'Amravati', marathiName: 'यवतमाळ', query: 'Yavatmal district, Maharashtra, India' }
];

function toMultiPolygon(geojson) {
    if (!geojson) return null;
    if (geojson.type === 'Polygon') return { type: 'MultiPolygon', coordinates: [geojson.coordinates] };
    if (geojson.type === 'MultiPolygon') return geojson;
    return null;
}

const out = {
    source: 'OpenStreetMap contributors via Nominatim',
    attribution: '© OpenStreetMap contributors (ODbL)',
    datasetVersion: new Date().toISOString().slice(0, 10),
    districts: {}
};

for (const d of DISTRICTS) {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({
        q: d.query,
        format: 'jsonv2',
        limit: '5',
        countrycodes: 'in',
        polygon_geojson: '1',
        polygon_threshold: '0.008'
    });
    const res = await fetch(url, {
        headers: { 'User-Agent': 'ParkLane-Vidarbha-DatasetBuilder/1.0 (contact@parklane.local)' },
        signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw Error(`HTTP ${res.status} for ${d.name}`);
    const items = await res.json();
    const match = items.find(x =>
        (x.class === 'boundary' || x.type === 'administrative') &&
        (x.geojson?.type === 'Polygon' || x.geojson?.type === 'MultiPolygon')
    ) || items.find(x => x.geojson?.type === 'Polygon' || x.geojson?.type === 'MultiPolygon');
    if (!match) throw Error(`No polygon found for ${d.name}`);
    out.districts[d.code] = {
        code: d.code,
        name: d.name,
        division: d.division,
        marathiName: d.marathiName,
        osmId: match.osm_id,
        osmType: match.osm_type,
        centroid: { type: 'Point', coordinates: [Number(match.lon), Number(match.lat)] },
        bbox: [Number(match.boundingbox[2]), Number(match.boundingbox[0]), Number(match.boundingbox[3]), Number(match.boundingbox[1])],
        boundary: toMultiPolygon(match.geojson)
    };
    console.log(`Fetched ${d.name} (${d.code}): ${out.districts[d.code].boundary.coordinates.length} polygon(s)`);
    await new Promise(r => setTimeout(r, 1150));
}

const target = resolve('apps/api/src/data/vidarbha-boundaries.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out));
console.log(`Saved ${target}`);
