import mongoose from 'mongoose';
import { createHmac } from 'node:crypto';
import { config } from '../config/env.js';
import { isInsideVidarbha, findDistrictForPoint, getVidarbhaBBox, resolveDistrict } from './vidarbha.js';
import { buildSuggestions, scoreTextMatch } from './suggestions.js';

const memCache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

function cacheKey(provider, q, district) {
    return `${provider}|${String(district || '').toLowerCase()}|${String(q || '').trim().toLowerCase()}`;
}

async function readCache(key) {
    const hit = memCache.get(key);
    if (hit && Date.now() - hit.time < CACHE_TTL_MS) return hit.data;
    if (config.serverless && mongoose.connection.readyState === 1) {
        try {
            const doc = await mongoose.connection.collection('deploymentRateLimits').findOne({
                _id: 'suggest:' + createHmac('sha256', config.secret).update(key).digest('hex'),
                expiresAt: { $gt: new Date() }
            });
            if (doc?.data) return doc.data;
        } catch {
            // Fall through on transient cache read error
        }
    }
    return null;
}

async function writeCache(key, data) {
    if (memCache.size >= 500) memCache.delete(memCache.keys().next().value);
    memCache.set(key, { time: Date.now(), data });
    if (config.serverless && mongoose.connection.readyState === 1) {
        try {
            await mongoose.connection.collection('deploymentRateLimits').updateOne(
                { _id: 'suggest:' + createHmac('sha256', config.secret).update(key).digest('hex') },
                { $set: { data, expiresAt: new Date(Date.now() + CACHE_TTL_MS) } },
                { upsert: true }
            );
        } catch {
            // Non-fatal cache write error
        }
    }
}

export function getProviderAttribution() {
    switch (config.geocoderProvider) {
        case 'geoapify':
            return 'Powered by Geoapify · © OpenStreetMap contributors';
        case 'locationiq':
            return 'Search by LocationIQ · © OpenStreetMap contributors';
        case 'photon':
            return 'Search by Photon · © OpenStreetMap contributors';
        default:
            return 'ParkLane Vidarbha Directory · © OpenStreetMap contributors';
    }
}

function normalizeProviderFeature({ name, category, locality, district, state, lat, lng }) {
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (!isInsideVidarbha(lat, lng)) return null;
    const matchedDistrict = findDistrictForPoint(lat, lng) || resolveDistrict(district);
    const districtName = matchedDistrict?.name || district || '';
    const subtitle = [category, locality, districtName ? `${districtName} District` : '', state || 'Maharashtra'].filter(Boolean).join(' · ');
    return {
        name,
        category: category || 'Place',
        locality: locality || '',
        district: districtName,
        state: state || 'Maharashtra',
        subtitle,
        kind: 'provider',
        lat,
        lng
    };
}

async function fetchExternalAutocomplete(q, { district = '', limit = 8, lat = null, lng = null } = {}) {
    const provider = config.geocoderProvider;
    if (provider === 'local') return [];
    const bbox = getVidarbhaBBox(); // [minLng, minLat, maxLng, maxLat]
    const queryText = district ? `${q}, ${district}, Maharashtra, India` : `${q}, Vidarbha, Maharashtra, India`;

    if (provider === 'geoapify') {
        if (!config.geocoderApiKey) return [];
        const base = config.geocoderBaseUrl || 'https://api.geoapify.com/v1/geocode/autocomplete';
        const url = new URL(base);
        url.search = new URLSearchParams({
            text: queryText,
            filter: `rect:${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]}`,
            lang: 'en',
            limit: String(Math.min(15, limit + 4)),
            apiKey: config.geocoderApiKey,
            ...(Number.isFinite(lat) && Number.isFinite(lng) ? { bias: `proximity:${lng},${lat}` } : {})
        });
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw Error(`Geoapify HTTP ${res.status}`);
        const json = await res.json();
        return (json.features || []).map(f => {
            const p = f.properties || {};
            const coords = f.geometry?.coordinates || [p.lon, p.lat];
            return normalizeProviderFeature({
                name: p.name || p.address_line1 || p.city || p.county,
                category: p.category || p.result_type || 'Place',
                locality: p.suburb || p.city || p.town || p.village || '',
                district: p.state_district || p.county || '',
                state: p.state || 'Maharashtra',
                lat: Number(coords[1]),
                lng: Number(coords[0])
            });
        }).filter(Boolean);
    }

    if (provider === 'locationiq') {
        if (!config.geocoderApiKey) return [];
        const base = config.geocoderBaseUrl || 'https://api.locationiq.com/v1/autocomplete';
        const url = new URL(base);
        url.search = new URLSearchParams({
            key: config.geocoderApiKey,
            q: queryText,
            countrycodes: 'in',
            viewbox: `${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]}`,
            bounded: '1',
            limit: String(Math.min(15, limit + 4)),
            format: 'json'
        });
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw Error(`LocationIQ HTTP ${res.status}`);
        const items = await res.json();
        return (Array.isArray(items) ? items : []).map(x => {
            const a = x.address || {};
            return normalizeProviderFeature({
                name: x.display_place || x.display_name?.split(',')[0],
                category: x.type || x.class || 'Place',
                locality: a.suburb || a.city || a.town || a.village || '',
                district: a.state_district || a.county || '',
                state: a.state || 'Maharashtra',
                lat: Number(x.lat),
                lng: Number(x.lon)
            });
        }).filter(Boolean);
    }

    if (provider === 'photon') {
        // Managed Photon-compatible endpoint only (never public Nominatim for autocomplete).
        const base = config.geocoderBaseUrl;
        if (!base) return [];
        const url = new URL(base.replace(/\/$/, '') + '/api');
        url.search = new URLSearchParams({
            q: queryText,
            bbox: bbox.join(','),
            limit: String(Math.min(15, limit + 4)),
            ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat: String(lat), lon: String(lng) } : {})
        });
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw Error(`Photon HTTP ${res.status}`);
        const json = await res.json();
        return (json.features || []).map(f => {
            const p = f.properties || {};
            const coords = f.geometry?.coordinates || [];
            return normalizeProviderFeature({
                name: p.name || p.street || p.city,
                category: p.osm_value || p.osm_key || 'Place',
                locality: p.district || p.city || p.locality || '',
                district: p.county || '',
                state: p.state || 'Maharashtra',
                lat: Number(coords[1]),
                lng: Number(coords[0])
            });
        }).filter(Boolean);
    }

    return [];
}

/**
 * Combines configurable external autocomplete provider results (when configured & available)
 * with Vidarbha database-backed places, registered businesses, and parking locations.
 * Never calls public Nominatim for per-keystroke autocomplete.
 */
export async function suggestPlaces(q, options = {}) {
    const { district = '', limit = 8, lat = null, lng = null, parkings = [], areas = [], businesses = [], adminGeos = [], cachedPlaces = [] } = options;
    const key = cacheKey(config.geocoderProvider, q, district);
    let providerItems = await readCache(key);
    let providerUsed = config.geocoderProvider;
    let providerFallback = false;

    if (!providerItems) {
        try {
            providerItems = await fetchExternalAutocomplete(q, { district, limit, lat, lng });
            if (providerItems.length) await writeCache(key, providerItems);
        } catch {
            providerItems = [];
            providerFallback = true;
            providerUsed = 'local';
        }
    }

    const localItems = buildSuggestions(q, {
        parkings,
        areas,
        businesses,
        adminGeos,
        cachedPlaces,
        district,
        lat,
        lng,
        limit: limit * 2
    });

    const selectedDistrict = district ? resolveDistrict(district) : null;
    const merged = [...localItems, ...providerItems].map(item => {
        const { score } = scoreTextMatch(q, [item.name, item.marathiName, item.locality, item.district]);
        let rank = score;
        if (selectedDistrict && item.district?.toLowerCase() === selectedDistrict.name.toLowerCase()) rank += 0.1;
        if (item.kind === 'parking' || item.kind === 'business') rank += 0.04;
        if (item.kind === 'provider') rank += 0.02;
        return { ...item, _rank: rank };
    });

    merged.sort((a, b) => b._rank - a._rank || a.name.localeCompare(b.name));

    const seen = new Set();
    const results = [];
    for (const item of merged) {
        if (selectedDistrict && item.district && item.district.toLowerCase() !== selectedDistrict.name.toLowerCase()) continue;
        const dedup = `${item.name.toLowerCase()}|${(item.district || '').toLowerCase()}|${item.kind === 'parking' ? 'parking' : 'place'}`;
        if (seen.has(dedup)) continue;
        seen.add(dedup);
        const { _rank, ...clean } = item;
        results.push(clean);
        if (results.length >= limit) break;
    }

    return {
        results,
        meta: {
            provider: providerUsed,
            fallback: providerFallback,
            attribution: getProviderAttribution()
        }
    };
}
