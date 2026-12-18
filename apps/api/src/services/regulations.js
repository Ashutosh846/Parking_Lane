// Fixed IST offset (India has no daylight-saving transitions). End times are exclusive.
const IST = 330 * 60000;
const minute = s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const local = t => {
    const d = new Date(t + IST);
    return {
        day: d.getUTCDay(),
        date: d.toISOString().slice(0, 10),
        minute: d.getUTCHours() * 60 + d.getUTCMinutes(),
        previous: new Date(t + IST - 86400000).toISOString().slice(0, 10)
    };
};
const applies = (r, v) => !r.vehicleTypes?.length || !v || (v === 'BOTH' ? ['CAR', 'BIKE'].every(x => r.vehicleTypes.includes(x)) : r.vehicleTypes.includes(v));
function matches(w, l, special = false) {
    const a = minute(w.start), b = minute(w.end);
    const today = special ? w.date === l.date : w.days?.includes(l.day);
    const prev = special ? w.date === l.previous : w.days?.includes((l.day + 6) % 7);
    return a < b ? today && l.minute >= a && l.minute < b : (a > b && ((today && l.minute >= a) || (prev && l.minute < b)));
}

export function effectiveEligibility(p) {
    if (p?.eligibility) return p.eligibility;
    return p?.fee?.type === 'PAID' ? 'PUBLIC_PAID' : 'PUBLIC_FREE';
}

export function isEligibleForQuery(p, q = {}) {
    const elig = effectiveEligibility(p);
    if (q.eligibility) return elig === q.eligibility;
    if (q.includeRestricted) return true;
    return ['PUBLIC_FREE', 'PUBLIC_PAID', 'SHARED_COMMERCIAL'].includes(elig);
}

export function permissionAt(p, t = Date.now(), vehicle) {
    if (vehicle === 'BOTH') {
        const a = permissionAt(p, t, 'CAR'), b = permissionAt(p, t, 'BIKE');
        return !a.allowed ? a : b;
    }
    if (p.status !== 'PUBLISHED') return { allowed: false, label: p.status === 'SUSPENDED' ? 'Suspended' : 'Not published' };
    if (p.safetyFlag?.active) return { allowed: false, label: 'Safety warning — do not use' };
    if (p.isDemo) return { allowed: false, label: 'Demo — not verified' };
    if (p.ownerClosure?.active) {
        const s = p.ownerClosure.startAt ? +new Date(p.ownerClosure.startAt) : 0;
        const e = p.ownerClosure.expectedReopenAt ? +new Date(p.ownerClosure.expectedReopenAt) : Infinity;
        if (t >= s && t < e) return { allowed: false, label: 'Temporarily closed by operator' };
    }
    if (vehicle && !p.vehicleTypes?.includes(vehicle)) return { allowed: false, label: 'Vehicle not permitted' };
    const blocked = (p.temporaryRestrictions || []).filter(r => applies(r, vehicle) && +new Date(r.startAt) <= t && t < +new Date(r.endAt));
    if (blocked.length) return { allowed: false, label: blocked.some(r => r.kind === 'EMERGENCY') ? 'Emergency closure' : 'Temporarily closed' };
    const l = local(t);
    const special = (p.specialSchedules || []).filter(r => applies(r, vehicle) && (r.date === l.date || (r.date === l.previous && minute(r.start) > minute(r.end) && l.minute < minute(r.end))));
    if (special.length) {
        const active = special.filter(r => matches(r, l, true));
        const allowed = active.some(r => r.permission !== 'PROHIBITED') && !active.some(r => r.permission === 'PROHIBITED');
        return { allowed, label: allowed ? 'Special-date permission' : 'Special-date restriction' };
    }
    if (p.timing?.mode === 'ALL_DAY') return { allowed: true, label: 'Parking permitted' };
    const active = (p.timing?.windows || []).filter(w => applies(w, vehicle) && matches(w, l));
    const allowed = active.some(w => w.permission !== 'PROHIBITED') && !active.some(w => w.permission === 'PROHIBITED');
    return { allowed, label: allowed ? 'Parking permitted' : 'Time-restricted parking' };
}

export function permissionForVisit(p, start, duration = 1, vehicle) {
    const end = start + duration * 60000;
    if (!Number.isFinite(start) || !Number.isInteger(duration) || duration < 1 || duration > 10080) return { allowed: false, label: 'Invalid visit' };
    if (p.maxDurationMinutes != null && duration > p.maxDurationMinutes) return { allowed: false, label: 'Maximum duration exceeded' };
    const times = [start, end - 1];
    for (let t = Math.floor(start / 60000) * 60000 + 60000; t < end; t += 60000) times.push(t);
    for (const r of p.temporaryRestrictions || []) { const t = +new Date(r.startAt); if (t > start && t < end) times.push(t); }
    for (const t of times) { const a = permissionAt(p, t, vehicle); if (!a.allowed) return a; }
    return { allowed: true, label: 'Parking permitted for visit' };
}

export function areaSqMeters(b) {
    if (!b?.coordinates) return null;
    let a = 0;
    for (const [r] of b.coordinates) {
        const [x, y] = r[0], sx = 111320 * Math.cos(y * Math.PI / 180), sy = 111320;
        let sum = 0;
        for (let i = 0; i < r.length - 1; i++) sum += (r[i][0] - x) * (r[i + 1][1] - y) - (r[i + 1][0] - x) * (r[i][1] - y);
        a += Math.abs(sum) * sx * sy / 2;
    }
    return Math.round(a * 10) / 10;
}

export const publicCode = (id, districtCode = 'NGP') => `PKL-${String(districtCode || 'NGP').toUpperCase()}-${String(id).toUpperCase()}`;
export const WEIGHTS = Object.freeze({ distance: 35, vehicle: 20, cost: 15, duration: 15, freshness: 10, access: 5 });
const clamp = x => Math.min(1, Math.max(0, x));

export function estimatedCost(p, duration) {
    if (p.fee?.type === 'FREE') return 0;
    if (p.fee?.hourlyRate != null && duration <= 720) return Math.max(p.fee.minimumCharge || 0, p.fee.hourlyRate * Math.ceil(duration / 60));
    if (p.fee?.dailyRate != null && duration > 720) return Math.max(p.fee.minimumCharge || 0, p.fee.dailyRate * Math.ceil(duration / 1440));
    if (!Number.isFinite(p.fee?.amount) || !p.fee.unit) return null;
    const raw = p.fee.amount * (p.fee.unit === 'HOUR' ? Math.ceil(duration / 60) : p.fee.unit === 'DAY' ? Math.ceil(duration / 1440) : 1);
    return p.fee.minimumCharge != null ? Math.max(p.fee.minimumCharge, raw) : raw;
}

export function configuredWeights(raw) {
    if (!raw) return WEIGHTS;
    let w;
    try { w = JSON.parse(raw); } catch { throw Error('Invalid RECOMMENDATION_WEIGHTS JSON'); }
    if (Object.keys(w || {}).length !== 6 || !Object.keys(WEIGHTS).every(k => Number.isFinite(w[k]) && w[k] >= 0) || Object.values(w).reduce((a, b) => a + b, 0) <= 0)
        throw Error('Invalid recommendation weights');
    return w;
}

export function recommend(p, q, now = Date.now(), weights = WEIGHTS) {
    if (!isEligibleForQuery(p, q)) return null;
    const visitVehicle = q.vehicle || p.vehicleTypes?.find(v => permissionForVisit(p, q.arrival ?? now, q.duration ?? 1, v).allowed);
    if (!visitVehicle || p.distanceMeters > q.radius || !permissionForVisit(p, q.arrival ?? now, q.duration ?? 1, visitVehicle).allowed) return null;
    const duration = q.duration ?? 1, cost = estimatedCost(p, duration);
    if (q.fee && p.fee?.type !== q.fee || q.accessible && !(p.capacity?.accessible > 0) || q.maxCost != null && (cost == null || cost > q.maxCost)) return null;
    const walk = Math.round(p.distanceMeters * 1.25), minutes = Math.max(1, Math.ceil(walk / 80));
    if (q.maxWalk != null && walk > q.maxWalk) return null;
    const verified = p.approvedAt ? +new Date(p.approvedAt) : null;
    const metrics = {
        distance: clamp(1 - walk / (q.radius * 1.25)),
        vehicle: p.roadAccessConfirmed ? 1 : 0,
        cost: cost == null ? .3 : 1 / (1 + cost / 50),
        duration: p.maxDurationMinutes == null ? .5 : clamp(p.maxDurationMinutes / (duration * 2)),
        freshness: verified == null ? 0 : clamp(1 - (now - verified) / 31536000000),
        access: q.accessible ? (p.capacity?.accessible > 0 ? 1 : 0) : .5
    };
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const score = Math.round(Object.entries(weights).reduce((a, [k, w]) => a + w * metrics[k], 0) / total * 100);
    const eligLabel = effectiveEligibility(p).replaceAll('_', ' ').toLowerCase();
    const ownershipLabel = p.ownershipType === 'BUSINESS' ? 'Business-managed' : 'Government-managed';
    return {
        ...p,
        eligibility: effectiveEligibility(p),
        estimatedWalkingMeters: walk,
        estimatedWalkingMinutes: minutes,
        estimatedCost: cost,
        score,
        permission: permissionAt(p, now, visitVehicle),
        visitPermission: permissionForVisit(p, q.arrival ?? now, duration, visitVehicle),
        recommendedVehicle: visitVehicle,
        recommendationReason: `${ownershipLabel} (${eligLabel}); estimated ${minutes}-minute walk; ${cost === null ? 'fee unknown' : cost === 0 ? 'free parking' : `estimated ₹${cost}`}; ${verified ? 'verified ' + new Date(verified).toISOString().slice(0, 10) : 'verification date unavailable'}. Walk estimate is not a routed distance.`
    };
}
