export const R = { A: 'NMC_ADMIN', T: 'TRAFFIC_POLICE', S: 'SURVEY_OFFICER', O: 'SHOP_OWNER' };
export const statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'INACTIVE', 'UNDER_REVIEW', 'RETURNED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'];
export const ownerStatuses = ['PENDING_VERIFICATION', 'UNDER_REVIEW', 'VERIFIED', 'ACTIVE', 'RETURNED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'];
export const ownershipTypes = ['GOVERNMENT', 'BUSINESS'];
export const parkingEligibility = ['PUBLIC_FREE', 'PUBLIC_PAID', 'CUSTOMER_ONLY', 'EMPLOYEE_ONLY', 'PRIVATE_RESTRICTED', 'SHARED_COMMERCIAL'];
export const businessCategories = ['SHOP', 'RESTAURANT', 'HOTEL', 'SHOPPING_COMPLEX', 'HOSPITAL', 'COMMERCIAL_BUILDING', 'PRIVATE_OPERATOR', 'OTHER'];
export const surveyAssignmentStatuses = ['UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS', 'SURVEY_COMPLETED', 'SUBMITTED_FOR_VERIFICATION', 'RETURNED_FOR_CORRECTION', 'VERIFIED', 'CLOSED'];
export const jurisdictionLevels = ['REGION', 'DIVISION', 'DISTRICT', 'TALUKA', 'MUNICIPALITY', 'AREA'];

export class AppError extends Error {
    constructor(status, code, message, fields) { super(message); Object.assign(this, { status, code, fields }); }
}
export const fail = (status, code, message, fields) => { throw new AppError(status, code, message, fields); };

export function jurisdictionFilter(u) {
    const j = u?.jurisdiction;
    if (!j || !j.level || j.level === 'REGION') return {};
    if (j.level === 'DIVISION' && j.divisions?.length) return { division: { $in: j.divisions } };
    if (j.level === 'DISTRICT' && j.districts?.length) return { district: { $in: j.districts } };
    if (j.level === 'TALUKA' && j.talukas?.length) return {
        ...(j.districts?.length ? { district: { $in: j.districts } } : {}),
        taluka: { $in: j.talukas }
    };
    if (j.level === 'AREA' && u.areaIds?.length) return { areaId: { $in: u.areaIds } };
    if (j.level === 'MUNICIPALITY' && j.districts?.length) return { district: { $in: j.districts } };
    return { _id: null };
}

export function inJurisdiction(u, target = {}) {
    if (!u) return false;
    if (u.role === R.O) return String(target.ownerId || '') === String(u._id || '');
    const j = u.jurisdiction;
    if (!j || !j.level || j.level === 'REGION') return true;
    if (j.level === 'DIVISION') {
        if (!j.divisions?.length) return false;
        return !target.division || j.divisions.includes(target.division);
    }
    if (j.level === 'DISTRICT' || j.level === 'MUNICIPALITY') {
        if (!j.districts?.length) return false;
        return target.district ? j.districts.includes(target.district) : false;
    }
    if (j.level === 'TALUKA') {
        if (!j.talukas?.length) return false;
        const okDistrict = !j.districts?.length || (target.district && j.districts.includes(target.district));
        return okDistrict && Boolean(target.taluka && j.talukas.includes(target.taluka));
    }
    if (j.level === 'AREA') {
        return Boolean(target.areaId && u.areaIds?.some(id => String(id) === String(target.areaId)));
    }
    return false;
}

export function assertJurisdiction(u, target = {}, message = 'Record lies outside your authorized jurisdiction') {
    if (!inJurisdiction(u, target)) fail(403, 'JURISDICTION_DENIED', message);
}

export function roleScope(u) {
    if (u.role === R.O) return { ownershipType: 'BUSINESS', ownerId: u._id };
    if (u.role === R.A) return jurisdictionFilter(u);
    if (u.role === R.T) {
        return {
            status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'RETURNED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED', 'INACTIVE'] },
            ...jurisdictionFilter(u)
        };
    }
    return { areaId: { $in: u.areaIds || [] } };
}

export const rules = {
    submit: { roles: [R.A, R.S, R.O], from: ['DRAFT', 'RETURNED'], to: 'SUBMITTED' },
    review: { roles: [R.T, R.A], from: ['SUBMITTED'], to: 'UNDER_REVIEW' },
    approve: { roles: [R.T, R.A], from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'APPROVED' },
    return: { roles: [R.T, R.A], from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'RETURNED', reason: true },
    reject: { roles: [R.T, R.A], from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'REJECTED', reason: true },
    publish: { roles: [R.A], from: ['APPROVED'], to: 'PUBLISHED' },
    flag: { roles: [R.A, R.T], from: ['PUBLISHED'], to: 'PUBLISHED', reason: true },
    suspend: { roles: [R.T, R.A], from: ['PUBLISHED'], to: 'SUSPENDED', reason: true },
    deactivate: { roles: [R.A], from: ['PUBLISHED', 'APPROVED', 'SUSPENDED'], to: 'DEACTIVATED', reason: true },
    reopen: { roles: [R.A], from: ['APPROVED', 'PUBLISHED', 'INACTIVE', 'DEACTIVATED', 'REJECTED', 'SUSPENDED'], to: 'DRAFT', reason: true }
};

// Only the authenticated NMC creator of a government record qualifies.
export const isAdminOwnParking = (u, p) => Boolean(
    u?.role === R.A && u._id && p?.createdBy &&
    String(u._id) === String(p.createdBy) && p.ownershipType === 'GOVERNMENT' &&
    inJurisdiction(u, p)
);
export const isOwnAdminPending = (u, p) =>
    isAdminOwnParking(u, p) && ['SUBMITTED', 'UNDER_REVIEW'].includes(p.status);

function actionStateAllowed(u, p, action) {
    // Traffic Police retain their review-before-approval workflow.
    if (action === 'approve' && p.status === 'SUBMITTED' && u.role !== R.A) return false;
    // Recover older NMC-created records with automatic approval before publication.
    if (action === 'publish' && isOwnAdminPending(u, p)) return true;
    return rules[action].from.includes(p.status);
}

export const allowedActions = (u, p) => Object.keys(rules).filter(k =>
    rules[k].roles.includes(u.role) && actionStateAllowed(u, p, k) &&
    !(isOwnAdminPending(u, p) && ['review', 'approve'].includes(k))
);

export function transition(u, p, action, version, reason) {
    const r = rules[action];
    if (!r || !r.roles.includes(u.role))
        fail(403, 'FORBIDDEN', 'Action not permitted');
    if (u.role === R.O && !['VERIFIED', 'ACTIVE'].includes(u.ownerStatus))
        fail(403, 'OWNER_UNVERIFIED', 'Account verification required before submitting parking');
    if (p.version !== version)
        fail(409, 'STALE_VERSION', 'Reload the changed record');
    if (!actionStateAllowed(u, p, action))
        fail(409, 'INVALID_STATE', 'Action not allowed in current state');
    if (r.reason && !reason?.trim())
        fail(422, 'REASON_REQUIRED', 'A reason is required');
    if (action === 'publish' && !isOwnAdminPending(u, p) && p.approvedVersion !== p.version)
        fail(409, 'APPROVAL_STALE', 'Approval is no longer current');
    return r.to;
}

export const coord = c => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
const eq = (a, b) => a[0] === b[0] && a[1] === b[1];
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function on(a, b, c) { return Math.abs(cross(a, b, c)) < 1e-12 && c[0] >= Math.min(a[0], b[0]) - 1e-12 && c[0] <= Math.max(a[0], b[0]) + 1e-12 && c[1] >= Math.min(a[1], b[1]) - 1e-12 && c[1] <= Math.max(a[1], b[1]) + 1e-12; }
function intersects(a, b, c, d) { return ((cross(a, b, c) > 0) !== (cross(a, b, d) > 0) && (cross(c, d, a) > 0) !== (cross(c, d, b) > 0)) || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b); }
function ringValid(r) {
    if (!Array.isArray(r) || r.length < 4 || r.length > 500 || !r.every(coord) || !eq(r[0], r.at(-1)))
        return false;
    let area = 0;
    for (let i = 0; i < r.length - 1; i++) {
        if (eq(r[i], r[i + 1])) return false;
        area += (r[i][0] - r[0][0]) * (r[i + 1][1] - r[0][1]) - (r[i + 1][0] - r[0][0]) * (r[i][1] - r[0][1]);
        for (let j = i + 2; j < r.length - 1; j++) {
            if (i === 0 && j === r.length - 2) continue;
            if (intersects(r[i], r[i + 1], r[j], r[j + 1])) return false;
        }
    }
    return Math.abs(area) > 1e-12;
}
export function insideRing(c, r) {
    let hit = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i], b = r[j];
        if (on(a, b, c)) return true;
        if ((a[1] > c[1]) !== (b[1] > c[1]) && c[0] < (b[0] - a[0]) * (c[1] - a[1]) / (b[1] - a[1]) + a[0])
            hit = !hit;
    }
    return hit;
}
export function boundaryOverlap(a, b) {
    return a.coordinates.some(([r]) => b.coordinates.some(([s]) => insideRing(r[0], s) || insideRing(s[0], r) || r.slice(0, -1).some((p, i) => s.slice(0, -1).some((q, j) => intersects(p, r[i + 1], q, s[j + 1])))));
}
export function validBoundary(b) {
    return b?.type === 'MultiPolygon' && Array.isArray(b.coordinates) && b.coordinates.length > 0 && b.coordinates.length <= 20 && b.coordinates.every(p => Array.isArray(p) && p.length === 1 && ringValid(p[0])) && !b.coordinates.some((p, i) => b.coordinates.slice(i + 1).some(q => boundaryOverlap({ coordinates: [p] }, { coordinates: [q] })));
}
export function distanceToBoundary(c, b) {
    const scale = Math.cos(c[1] * Math.PI / 180) * 111320;
    let best = Infinity;
    for (const [r] of b.coordinates) {
        if (insideRing(c, r)) return 0;
        for (let i = 0; i < r.length - 1; i++) {
            const a = [(r[i][0] - c[0]) * scale, (r[i][1] - c[1]) * 111320];
            const d = [(r[i + 1][0] - c[0]) * scale, (r[i + 1][1] - c[1]) * 111320];
            const v = [d[0] - a[0], d[1] - a[1]];
            const t = Math.max(0, Math.min(1, -(a[0] * v[0] + a[1] * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1)));
            best = Math.min(best, Math.hypot(a[0] + t * v[0], a[1] + t * v[1]));
        }
    }
    return best;
}

export function validateSurvey(p) {
    if (!p.name?.trim() || !p.lane?.trim() || !p.address?.trim() || !p.vehicleTypes?.length || !Number.isInteger(p.capacity?.total) || p.capacity.total < 1 || !p.fee?.type || !p.timing?.mode || !p.surveyDate)
        fail(422, 'INCOMPLETE_SURVEY', 'Complete all required survey fields');
    if (new Date(p.surveyDate) > new Date())
        fail(422, 'INVALID_DATE', 'Survey date cannot be in the future');
    if (p.entrance?.type !== 'Point' || !coord(p.entrance.coordinates) || !validBoundary(p.boundary))
        fail(422, 'INVALID_GEOMETRY', 'Draw valid polygons and set entrance');
    if (distanceToBoundary(p.entrance.coordinates, p.boundary) > 75)
        fail(422, 'ENTRANCE_TOO_FAR', 'Entrance must be within 75 m of the boundary');
    if (p.exit && (!coord(p.exit.coordinates) || distanceToBoundary(p.exit.coordinates, p.boundary) > 75))
        fail(422, 'INVALID_EXIT', 'Exit must be within 75 m of the boundary');
    if (p.roadWidthMeters != null && p.usableWidthMeters != null && p.usableWidthMeters > p.roadWidthMeters)
        fail(422, 'INVALID_WIDTH', 'Usable width cannot exceed road width');
    if ((p.capacity.car != null || p.capacity.bike != null) && ((p.capacity.car ?? 0) + (p.capacity.bike ?? 0) !== p.capacity.total))
        fail(422, 'CAPACITY_MISMATCH', 'Car and bike capacity must equal total');
    if ((p.capacity.car > 0 && !p.vehicleTypes.includes('CAR')) || (p.capacity.bike > 0 && !p.vehicleTypes.includes('BIKE')))
        fail(422, 'CAPACITY_MISMATCH', 'Capacity must match supported vehicles');
    if (p.capacity.accessible != null && p.capacity.accessible > (p.capacity.car ?? p.capacity.total))
        fail(422, 'CAPACITY_MISMATCH', 'Accessible capacity exceeds car capacity');
    if (!p.roadAccessConfirmed)
        fail(422, 'ROAD_ACCESS_REQUIRED', 'Confirm road accessibility');
    if (p.ownershipType === 'BUSINESS' && !p.authorizationDeclaration)
        fail(422, 'AUTHORIZATION_REQUIRED', 'Confirm parking authorization declaration');
    if (p.timing.mode === 'SCHEDULED' && (!p.timing.windows?.length || p.timing.windows.some(w => !w.days?.length || w.start === w.end)))
        fail(422, 'INVALID_TIMING', 'Provide valid timing windows (overnight allowed)');
}

export const publicVehicle = v => v === 'BOTH' ? { $all: ['CAR', 'BIKE'] } : v || undefined;

export function bboxFilter(str) {
    const b = str?.split(',').map(Number);
    if (!b || b.length !== 4 || !b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3] || Math.abs(b[0]) > 180 || Math.abs(b[2]) > 180 || Math.abs(b[1]) > 90 || Math.abs(b[3]) > 90 || b[2] - b[0] > 12 || b[3] - b[1] > 12)
        fail(422, 'INVALID_BBOX', 'Zoom to a bounded regional viewport');
    const [w, s, e, n] = b;
    return { entrance: { $geoWithin: { $geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } } } };
}
