import { AppError, coord } from './domain.js';

const profiles = { drive: 'driving-car', walk: 'foot-walking' };
const label = leg => leg === 'drive' ? 'Driving route' : 'Walking route';
const zeroLeg = () => ({ geometry: null, distanceMeters: 0, durationSeconds: 0 });

// Keep diagnostics useful without returning or logging provider bodies, GPS
// coordinates, request URLs, authorization headers or API keys.
function errorFor(leg, code, message, { status = 503, providerStatus, providerCode } = {}) {
    return new AppError(status, code, message, {
        leg,
        ...(Number.isInteger(providerStatus) ? { providerStatus } : {}),
        ...(Number.isInteger(providerCode) ? { providerCode } : {})
    });
}

function upstreamError(leg, status, body) {
    const rawCode = body?.error?.code;
    const providerCode = Number.isInteger(rawCode) ? rawCode : undefined;
    const details = { providerStatus: status, providerCode };
    if (status === 401 || status === 403)
        return errorFor(leg, 'ROUTING_AUTH_FAILED', 'Routing service rejected its API credentials or access. Use external directions until the administrator checks the routing configuration.', details);
    if (status === 429)
        return errorFor(leg, 'ROUTING_QUOTA_EXCEEDED', 'Routing service request limit reached. Try again later or use external directions.', details);
    if (providerCode === 2010)
        return errorFor(leg, 'ROUTING_POINT_NOT_FOUND', label(leg) + ': a location could not be matched to a routable road. Check that the parking entrance and selected locations are on accessible mapped roads.', { ...details, status: 422 });
    if (providerCode === 2009 || providerCode === 2016)
        return errorFor(leg, 'ROUTING_NO_ROUTE', label(leg) + ': no connected route was found between the locations. Try choosing another parking area or use external directions.', { ...details, status: 422 });
    if (providerCode === 2004 || status === 413)
        return errorFor(leg, 'ROUTING_LIMIT_EXCEEDED', label(leg) + ': the request exceeds the routing provider limits. Try a nearer location.', { ...details, status: 422 });
    if (status >= 500)
        return errorFor(leg, 'ROUTING_PROVIDER_UNAVAILABLE', 'Routing service is temporarily unavailable. Try again or use external directions.', details);
    return errorFor(leg, 'ROUTING_PROVIDER_REJECTED', label(leg) + ': routing service rejected the request. Use external directions or ask the administrator to check the provider configuration.', details);
}

export async function requestRouteLeg(leg, coordinates, {
    apiKey = process.env.ORS_API_KEY,
    baseUrl = process.env.ORS_BASE_URL || 'https://api.openrouteservice.org',
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000
} = {}) {
    const profile = profiles[leg];
    if (!profile || !Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(coord))
        throw errorFor(leg, 'ROUTING_INVALID_COORDINATES', 'Invalid routing coordinates. Check the selected location and parking entrance.', { status: 422 });

    // Identical endpoints do not require a provider request or a fabricated road.
    if (coordinates[0][0] === coordinates[1][0] && coordinates[0][1] === coordinates[1][1])
        return zeroLeg();

    const key = apiKey?.trim();
    if (!key)
        throw errorFor(leg, 'ROUTING_NOT_CONFIGURED', 'In-app routing is not configured. Use external directions.');
    let url;
    try {
        const base = new URL(baseUrl.trim().replace(/\/+$/, '') + '/v2/directions/' + profile + '/geojson');
        if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw Error();
        url = base.href;
    } catch {
        throw errorFor(leg, 'ROUTING_NOT_CONFIGURED', 'The configured routing service URL is invalid. Use external directions.');
    }

    let r;
    try {
        r = await fetchImpl(url, {
            method: 'POST',
            headers: { Authorization: key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ coordinates, instructions: false }),
            signal: AbortSignal.timeout(timeoutMs),
            redirect: 'error'
        });
    } catch (e) {
        if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
            throw errorFor(leg, 'ROUTING_TIMEOUT', label(leg) + ': routing service timed out. Try again or use external directions.');
        throw errorFor(leg, 'ROUTING_NETWORK_ERROR', 'Could not connect to the routing service. Check the server connection or use external directions.');
    }

    let body;
    try {
        body = await r.json();
    } catch (e) {
        if (!r.ok) throw upstreamError(leg, r.status, undefined);
        if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
            throw errorFor(leg, 'ROUTING_TIMEOUT', label(leg) + ': routing service timed out. Try again or use external directions.');
        throw errorFor(leg, 'ROUTING_INVALID_RESPONSE', 'Routing service returned an invalid response. Use external directions.', { providerStatus: r.status });
    }
    if (!r.ok) throw upstreamError(leg, r.status, body);

    const feature = body?.features?.[0], geometry = feature?.geometry, summary = feature?.properties?.summary;
    if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2 || !geometry.coordinates.every(coord)
        || !Number.isFinite(summary?.distance) || summary.distance < 0
        || !Number.isFinite(summary?.duration) || summary.duration < 0)
        throw errorFor(leg, 'ROUTING_INVALID_RESPONSE', label(leg) + ': routing service returned invalid route data. Use external directions.', { providerStatus: r.status });
    return { geometry: { type: 'LineString', coordinates: geometry.coordinates }, distanceMeters: summary.distance, durationSeconds: summary.duration };
}

// Each leg is independent. A failed walking leg must not erase the driving
// route (and vice versa). Both failures still return a structured API error.
export async function planNavigation(origin, entrance, destination, options = {}) {
    const legs = await Promise.allSettled([
        requestRouteLeg('drive', [origin, entrance], options),
        requestRouteLeg('walk', [entrance, destination], options)
    ]);
    const [drive, walk] = legs;
    if (drive.status === 'rejected' && walk.status === 'rejected') throw drive.reason;
    const warnings = {};
    for (const [i, leg] of ['drive', 'walk'].entries()) {
        if (legs[i].status === 'rejected') {
            const e = legs[i].reason;
            if (!(e instanceof AppError)) throw e;
            warnings[leg] = { code: e.code, message: e.message, fields: e.fields };
        }
    }
    return {
        drive: drive.status === 'fulfilled' ? drive.value : null,
        walk: walk.status === 'fulfilled' ? walk.value : null,
        warnings
    };
}
