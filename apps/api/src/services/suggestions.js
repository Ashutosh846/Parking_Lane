import { getDistricts, getAllTalukas, VIDARBHA_LANDMARKS, resolveDistrict } from './vidarbha.js';

function normalize(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function damerauLevenshtein(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                best = Math.min(best, dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = best;
        }
    }
    return dp[m][n];
}

function diceBigrams(a, b) {
    if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
    const counts = new Map();
    for (let i = 0; i < a.length - 1; i++) {
        const bg = a.slice(i, i + 2);
        counts.set(bg, (counts.get(bg) || 0) + 1);
    }
    let matches = 0;
    for (let i = 0; i < b.length - 1; i++) {
        const bg = b.slice(i, i + 2);
        const c = counts.get(bg) || 0;
        if (c > 0) {
            counts.set(bg, c - 1);
            matches++;
        }
    }
    return (2 * matches) / ((a.length - 1) + (b.length - 1));
}

function tokenSimilarity(qt, ct) {
    if (!qt || !ct) return 0;
    if (ct === qt) return 1;
    if (ct.startsWith(qt)) return 0.94 - Math.min(0.08, (ct.length - qt.length) * 0.01);
    if (qt.length >= 3 && ct.includes(qt)) return 0.84;
    if (qt.length < 3) return 0;
    const maxLen = Math.max(qt.length, ct.length);
    if (Math.abs(qt.length - ct.length) > Math.max(2, Math.floor(maxLen * 0.5))) return 0;
    const dist = damerauLevenshtein(qt, ct);
    const editScore = 1 - dist / maxLen;
    const bigramScore = diceBigrams(qt, ct);
    return Math.max(editScore, (editScore * 0.65) + (bigramScore * 0.35));
}

export function scoreTextMatch(query, texts) {
    const nq = normalize(query);
    if (nq.length < 2) return { score: 0, matchType: 'none' };
    const qCompact = nq.replace(/\s+/g, '');
    const qTokens = nq.split(' ').filter(Boolean);

    let best = 0;
    let matchType = 'fuzzy';
    for (const raw of texts) {
        const nc = normalize(raw);
        if (!nc) continue;
        const cCompact = nc.replace(/\s+/g, '');
        const cTokens = nc.split(' ').filter(Boolean);

        if (nc === nq || cCompact === qCompact) return { score: 1, matchType: 'exact' };
        if (nc.startsWith(nq) || cCompact.startsWith(qCompact)) {
            if (0.95 > best) { best = 0.95; matchType = 'prefix'; }
            continue;
        }
        if (nq.length >= 3 && (nc.includes(nq) || cCompact.includes(qCompact))) {
            if (0.88 > best) { best = 0.88; matchType = 'substring'; }
        }

        if (qTokens.length) {
            let tokenSum = 0;
            let strongTokens = 0;
            for (const qt of qTokens) {
                let top = 0;
                for (const ct of cTokens) top = Math.max(top, tokenSimilarity(qt, ct));
                if (top >= 0.55) strongTokens++;
                tokenSum += top;
            }
            const avg = tokenSum / qTokens.length;
            if (strongTokens > 0) {
                const candidate = avg * (0.75 + 0.25 * (strongTokens / qTokens.length));
                if (candidate > best) { best = candidate; matchType = 'fuzzy'; }
            }
        }

        if (qCompact.length >= 3) {
            const candidate = tokenSimilarity(qCompact, cCompact) * 0.92;
            if (candidate > best) { best = candidate; matchType = 'fuzzy'; }
        }
    }
    return { score: best, matchType };
}

export function boundaryCentroid(boundary) {
    const ring = boundary?.coordinates?.[0]?.[0];
    if (!Array.isArray(ring) || !ring.length) return null;
    let sumLng = 0, sumLat = 0, count = 0;
    for (const pt of ring) {
        if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            sumLng += pt[0];
            sumLat += pt[1];
            count++;
        }
    }
    return count ? { lat: sumLat / count, lng: sumLng / count } : null;
}

function approxKm(lat1, lng1, lat2, lng2) {
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
    const kx = Math.cos(((lat1 + lat2) / 2) * Math.PI / 180) * 111.32;
    return Math.hypot((lng2 - lng1) * kx, (lat2 - lat1) * 111.32);
}

/**
 * Ranks local Vidarbha districts, talukas, landmarks, DB AdminGeography records,
 * verified Businesses, Parking zones, Survey Areas, and cached places by relevance.
 */
export function buildSuggestions(query, {
    parkings = [],
    areas = [],
    businesses = [],
    adminGeos = [],
    cachedPlaces = [],
    district = '',
    lat = null,
    lng = null,
    limit = 8
} = {}) {
    const q = String(query || '').trim();
    if (q.length < 2) return [];

    const selectedDistrict = district ? resolveDistrict(district) : null;
    const candidates = [];

    // 1. Registered Parking locations
    for (const p of parkings) {
        if (!p?.entrance?.coordinates) continue;
        const [pLng, pLat] = p.entrance.coordinates;
        if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;
        const distName = p.district || '';
        const locality = p.locality || p.taluka || p.landmark || '';
        candidates.push({
            name: p.name || 'Registered parking',
            subtitle: [p.ownershipType === 'BUSINESS' ? 'Business parking' : 'Registered parking', locality, distName].filter(Boolean).join(' · '),
            kind: p.isDemo ? 'demo' : 'parking',
            category: p.ownershipType === 'BUSINESS' ? 'Business Parking' : 'Registered Parking',
            locality,
            district: distName,
            state: 'Maharashtra',
            lat: pLat,
            lng: pLng,
            boost: p.isDemo ? -0.1 : 0.05,
            primaryTexts: [p.name],
            aliasTexts: [p.landmark, p.parkingCode],
            texts: [p.locality, p.taluka, p.district, p.ward, p.lane, p.address]
        });
    }

    // 2. Verified Businesses with parking
    for (const b of businesses) {
        if (!b?.location?.coordinates) continue;
        const [bLng, bLat] = b.location.coordinates;
        if (!Number.isFinite(bLat) || !Number.isFinite(bLng)) continue;
        candidates.push({
            name: b.name,
            category: `Registered ${String(b.category || 'Business').replaceAll('_', ' ').toLowerCase()}`,
            locality: b.locality || b.taluka || '',
            district: b.district || '',
            state: 'Maharashtra',
            subtitle: [b.locality || b.taluka, b.district, 'Registered Business'].filter(Boolean).join(' · '),
            kind: 'business',
            lat: bLat,
            lng: bLng,
            boost: 0.04,
            primaryTexts: [b.name],
            aliasTexts: [],
            texts: [b.locality, b.taluka, b.district, b.address]
        });
    }

    // 3. DB AdminGeography entries (cities, towns, villages, talukas, wards)
    for (const g of adminGeos) {
        const coords = g.centroid?.coordinates;
        if (!coords || coords.length < 2) continue;
        candidates.push({
            name: g.name,
            marathiName: g.marathiName,
            category: String(g.level || 'Place').replaceAll('_', ' '),
            locality: g.taluka || '',
            district: g.district || '',
            state: 'Maharashtra',
            subtitle: [g.marathiName, g.taluka, g.district].filter(Boolean).join(' · ') || 'Vidarbha, Maharashtra',
            kind: 'place',
            lat: coords[1],
            lng: coords[0],
            boost: g.level === 'DISTRICT' ? 0.03 : 0.02,
            primaryTexts: [g.name, g.marathiName],
            aliasTexts: g.altNames || [],
            texts: [g.taluka, g.district]
        });
    }

    // 4. Built-in 11 Vidarbha Districts
    for (const d of getDistricts()) {
        const [dLng, dLat] = d.centroid.coordinates;
        candidates.push({
            name: d.name,
            marathiName: d.marathiName,
            category: 'District',
            locality: `${d.division} Division`,
            district: d.name,
            state: 'Maharashtra',
            subtitle: `${d.marathiName} · District · ${d.division} Division, Maharashtra`,
            kind: 'district',
            lat: dLat,
            lng: dLng,
            boost: 0.03,
            primaryTexts: [d.name, d.marathiName],
            aliasTexts: [`${d.name} district`, d.code],
            texts: []
        });
    }

    // 5. Built-in 126 Talukas across Vidarbha
    for (const t of getAllTalukas()) {
        candidates.push({
            name: t.name,
            marathiName: t.marathiName,
            category: 'Taluka',
            locality: t.name,
            district: t.district,
            state: 'Maharashtra',
            subtitle: `${t.marathiName} · Taluka · ${t.district} District, Maharashtra`,
            kind: 'taluka',
            lat: t.lat,
            lng: t.lng,
            boost: 0.02,
            primaryTexts: [t.name, t.marathiName],
            aliasTexts: t.aliases || [],
            texts: [`${t.name} ${t.district}`]
        });
    }

    // 6. Built-in Vidarbha Landmarks, Transit Hubs, Temples, Hospitals & Colleges
    for (const lm of VIDARBHA_LANDMARKS) {
        candidates.push({
            name: lm.name,
            marathiName: lm.marathiName,
            category: lm.category,
            locality: lm.locality || lm.taluka,
            district: lm.district,
            state: 'Maharashtra',
            subtitle: [lm.category, lm.locality || lm.taluka, `${lm.district} District`].filter(Boolean).join(' · '),
            kind: 'landmark',
            lat: lm.lat,
            lng: lm.lng,
            boost: 0.02,
            primaryTexts: [lm.name, lm.marathiName],
            aliasTexts: lm.aliases || [],
            texts: [lm.locality, lm.taluka, `${lm.name} ${lm.district}`]
        });
    }

    // 7. Survey areas with configured boundaries
    for (const a of areas) {
        const center = boundaryCentroid(a.boundary);
        if (!center) continue;
        candidates.push({
            name: a.name,
            category: 'Survey Area',
            locality: a.locality || a.taluka || '',
            district: a.district || '',
            state: 'Maharashtra',
            subtitle: ['Survey Area', a.taluka, a.district || 'Vidarbha'].filter(Boolean).join(' · '),
            kind: 'area',
            lat: center.lat,
            lng: center.lng,
            boost: 0.01,
            primaryTexts: [a.name],
            aliasTexts: [a.code],
            texts: [a.locality, a.taluka, a.district]
        });
    }

    // 8. Cached provider place entries
    for (const c of cachedPlaces) {
        if (!c?.name || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
        candidates.push({
            name: c.name,
            category: c.category || 'Place',
            locality: c.locality || '',
            district: c.district || '',
            state: c.state || 'Maharashtra',
            subtitle: c.subtitle || [c.locality, c.district, 'Maharashtra'].filter(Boolean).join(' · '),
            kind: c.kind || 'cached',
            lat: c.lat,
            lng: c.lng,
            boost: -0.01,
            primaryTexts: [c.name],
            aliasTexts: [],
            texts: [c.locality, c.district]
        });
    }

    const minScore = normalize(q).length < 3 ? 0.62 : 0.45;
    const scored = [];
    for (const item of candidates) {
        if (selectedDistrict && item.district && item.district.toLowerCase() !== selectedDistrict.name.toLowerCase()) {
            continue;
        }
        const primaryMatch = scoreTextMatch(q, item.primaryTexts || [item.name]);
        const aliasMatch = scoreTextMatch(q, item.aliasTexts || []);
        const secondaryMatch = scoreTextMatch(q, item.texts || []);
        const rawScore = Math.max(primaryMatch.score, aliasMatch.score * 0.92, secondaryMatch.score * 0.85);
        const matchType = primaryMatch.score >= Math.max(aliasMatch.score * 0.92, secondaryMatch.score * 0.85) ? primaryMatch.matchType : aliasMatch.matchType;
        if (rawScore < minScore) continue;
        let bonus = item.boost;
        if (selectedDistrict && item.district && item.district.toLowerCase() === selectedDistrict.name.toLowerCase()) {
            bonus += 0.06;
        }
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            const km = approxKm(lat, lng, item.lat, item.lng);
            if (km != null) bonus += Math.max(0, 0.04 * (1 - Math.min(km, 200) / 200));
        }
        scored.push({
            ...item,
            matchType,
            score: Math.min(1.15, rawScore + bonus)
        });
    }

    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    const seen = new Set();
    const results = [];
    for (const item of scored) {
        const dedupKey = `${normalize(item.name)}:${normalize(item.district || '')}:${item.kind === 'parking' ? 'parking' : 'place'}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        results.push({
            name: item.name,
            marathiName: item.marathiName || undefined,
            category: item.category,
            locality: item.locality,
            district: item.district,
            state: item.state,
            subtitle: item.subtitle,
            kind: item.kind,
            lat: item.lat,
            lng: item.lng
        });
        if (results.length >= limit) break;
    }
    return results;
}
