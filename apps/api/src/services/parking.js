import { areaSqMeters, publicCode } from './regulations.js';
import { Area, Parking, Media, Review, SurveyAssignment } from '../models/index.js';
import {
    R, fail, roleScope, allowedActions, transition, validateSurvey,
    boundaryOverlap, insideRing, distanceToBoundary, publicVehicle,
    bboxFilter, assertJurisdiction, isAdminOwnParking, isOwnAdminPending
} from './domain.js';
import { findDistrictForPoint, resolveDistrict, isInsideVidarbha } from './vidarbha.js';
import { audit } from './audit.js';
import { assertNoRestrictedZone } from './restricted-zones.js';
import { must, escapeRegex } from '../middleware/http.js';
import { parse, id } from './validation.js';

export const scoped = (req, extra = {}) => ({ $and: [roleScope(req.user), extra] });

export async function surveyScope(req, extra = {}) {
    if (req.user.role !== R.S) return scoped(req, extra);
    const assignments = await SurveyAssignment.find({
        officerId: req.user._id,
        status: { $in: ['ASSIGNED', 'IN_PROGRESS', 'SURVEY_COMPLETED', 'SUBMITTED_FOR_VERIFICATION', 'RETURNED_FOR_CORRECTION'] }
    }).lean();
    const or = [{ areaId: { $in: req.user.areaIds || [] } }];
    const areaIds = assignments.map(a => a.areaId).filter(Boolean);
    const parkingIds = assignments.map(a => a.parkingId).filter(Boolean);
    const districts = assignments.filter(a => a.targetType === 'DISTRICT' && a.district).map(a => a.district);
    const talukas = assignments.filter(a => a.targetType === 'TALUKA' && a.taluka).map(a => a.taluka);
    if (areaIds.length) or.push({ areaId: { $in: areaIds } });
    if (parkingIds.length) or.push({ _id: { $in: parkingIds } });
    if (districts.length) or.push({ district: { $in: districts } });
    if (talukas.length) or.push({ taluka: { $in: talukas } });
    return { $and: [{ $or: or }, extra] };
}

export async function record(req, s) {
    const filter = req.user.role === R.S
        ? await surveyScope(req, { _id: parse(id, req.params.id) })
        : scoped(req, { _id: parse(id, req.params.id) });
    return must(await Parking.findOne(filter).session(s || null));
}

export async function areaCheck(req, areaId, s) {
    if (!areaId) fail(422, 'AREA_REQUIRED', 'Select an area');
    if (req.user.role === R.S) {
        const direct = req.user.areaIds?.some(a => String(a) === String(areaId));
        if (!direct) {
            const assigned = await SurveyAssignment.exists({
                officerId: req.user._id,
                areaId,
                status: { $in: ['ASSIGNED', 'IN_PROGRESS', 'RETURNED_FOR_CORRECTION'] }
            }).session(s || null);
            if (!assigned) fail(403, 'AREA_DENIED', 'Area is not assigned');
        }
    }
    const a = await Area.findOne({ _id: areaId, isActive: true }).session(s || null);
    if (!a) fail(422, 'AREA_INACTIVE', 'Select an active area');
    if ([R.A, R.T].includes(req.user.role) && a.district) {
        assertJurisdiction(req.user, { division: a.division, district: a.district, taluka: a.taluka, areaId: a._id }, 'Survey area lies outside your jurisdiction');
    }
    return a;
}

export function checkSurveyLimits(p, a) {
    if (p.entrance?.coordinates) {
        const [lng, lat] = p.entrance.coordinates;
        if (!isInsideVidarbha(lat, lng)) {
            fail(422, 'OUTSIDE_VIDARBHA', 'Parking location must lie within the supported Vidarbha region');
        }
    }
    if (!a?.boundary) return;
    if (!p.boundary.coordinates.every(([ring]) => a.boundary.coordinates.some(([outer]) => ring.every(c => insideRing(c, outer)))) || distanceToBoundary(p.entrance.coordinates, a.boundary) > 75)
        fail(422, 'OUTSIDE_SURVEY_AREA', 'Parking geometry lies outside the configured survey area');
}

export function resolveParkingGeo(b, a) {
    const coords = b.entrance?.coordinates;
    const detected = coords ? findDistrictForPoint(coords[1], coords[0]) : null;
    const named = b.district ? resolveDistrict(b.district) : null;
    const areaDist = a?.district ? resolveDistrict(a.district) : null;
    const d = detected || named || areaDist;
    return {
        division: b.division || d?.division || a?.division,
        district: b.district || d?.name || a?.district,
        taluka: b.taluka || a?.taluka,
        city: b.city || a?.city,
        ward: b.ward ?? a?.ward,
        locality: b.locality ?? a?.locality
    };
}

export function draft(p, version) {
    if (!['DRAFT', 'RETURNED'].includes(p.status)) fail(409, 'INVALID_STATE', 'Only drafts can be changed');
    if (p.version !== version) fail(409, 'STALE_VERSION', 'Reload before editing');
}

export async function updateRecord(req, p, patch, s) {
    const n = await Parking.findOneAndUpdate(
        { _id: p._id, version: p.version, status: p.status },
        { $set: { ...patch, ...('boundary' in patch ? { areaSqMeters: areaSqMeters(patch.boundary) } : {}), updatedBy: req.user._id }, $inc: { version: 1 } },
        { session: s, new: true, runValidators: true }
    );
    if (!n) fail(409, 'STALE_VERSION', 'Record changed; reload');
    return n;
}

export async function lifecycle(req, p, act, b, s, { automatic = false } = {}) {
    const reason = b.reason || b.note || '';
    const to = transition(req.user, p, act, b.version, reason);
    const now = new Date();
    const patch = { status: to };

    if ([R.A, R.T].includes(req.user.role) && p.district) {
        assertJurisdiction(req.user, p);
    }

    // Older self-created submissions may still be pending after an upgrade.
    // Approve and publish in the same transaction, preserving version/history.
    if (act === 'publish' && isOwnAdminPending(req.user, p)) {
        const approved = await lifecycle(req, p, 'approve', {
            version: p.version,
            note: 'Automatically approved: previously submitted NMC-created government parking'
        }, s, { automatic: true });
        return lifecycle(req, approved, 'publish', { ...b, version: approved.version }, s);
    }

    if (act === 'submit') {
        const a = p.areaId ? await areaCheck(req, p.areaId, s) : null;
        if (!a && p.ownershipType !== 'BUSINESS') fail(422, 'AREA_REQUIRED', 'Select an area');
        validateSurvey(p);
        checkSurveyLimits(p, a);
        await assertNoRestrictedZone(p, s);
        if (await Media.exists({ parkingId: p._id, status: { $in: ['PENDING', 'FAILED'] } }).session(s))
            fail(422, 'MEDIA_NOT_READY', 'Complete or remove pending/failed media');
        const others = await Parking.find({
            _id: { $ne: p._id },
            isDemo: p.isDemo,
            status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'SUSPENDED'] },
            boundary: { $ne: null }
        }).select('boundary').session(s).lean();
        if (!b.overlapAcknowledged && others.some(o => boundaryOverlap(p.boundary, o.boundary)))
            fail(409, 'OVERLAP_WARNING', 'Possible overlapping parking boundary. Check duplicates before acknowledging.');
        patch.submittedAt = now;
    }

    if (act === 'approve') {
        Object.assign(patch, { approvedAt: now, approvedBy: req.user._id, approvedVersion: p.version + 1 });
    }
    if (act === 'publish') {
        const a = p.areaId ? await areaCheck(req, p.areaId, s) : null;
        if (!a && p.ownershipType !== 'BUSINESS') fail(422, 'AREA_REQUIRED', 'Select an area');
        validateSurvey(p);
        checkSurveyLimits(p, a);
        await assertNoRestrictedZone(p, s);
        const dist = resolveDistrict(p.district || a?.district);
        Object.assign(patch, {
            publishedAt: now,
            restrictedZoneIds: [],
            publishedBy: req.user._id,
            parkingCode: p.parkingCode || publicCode(p._id, dist?.code || 'NGP')
        });
    }
    if (['return', 'reject', 'reopen'].includes(act)) {
        Object.assign(patch, { approvedAt: null, approvedBy: null, approvedVersion: null, publishedAt: null, publishedBy: null, submittedAt: null, safetyFlag: { active: false } });
    }
    if (act === 'flag') {
        patch.safetyFlag = { active: true, reason, flaggedBy: req.user._id, flaggedAt: now };
    }
    if (act === 'deactivate') {
        Object.assign(patch, { deactivatedAt: now, safetyFlag: { active: false } });
    }

    const n = await updateRecord(req, p, patch, s);
    await Review.create([{ parkingId: p._id, actorId: req.user._id, action: act.toUpperCase(), fromStatus: p.status, toStatus: to, reason, recordVersion: n.version }], { session: s });
    await audit(req, s, 'PARKING', p._id, act.toUpperCase(), {
        fromStatus: p.status,
        toStatus: to,
        version: n.version,
        reason,
        ...(act === 'submit' ? { overlapAcknowledged: !!b.overlapAcknowledged } : {}),
        ...(automatic ? { automatic: true } : {})
    }, p.areaId, p.district);
    // Run only after the ordinary submit checks and write have succeeded.
    // Both transitions share the caller's MongoDB transaction.
    if (act === 'submit' && isAdminOwnParking(req.user, n)) {
        return lifecycle(req, n, 'approve', {
            version: n.version,
            note: 'Automatically approved: government parking created and submitted by its NMC administrator'
        }, s, { automatic: true });
    }
    return n;
}

export function filters(q) {
    const f = {};
    if (q.areaId) f.areaId = q.areaId;
    if (q.district) f.district = q.district;
    if (q.taluka) f.taluka = q.taluka;
    if (q.ownershipType) f.ownershipType = q.ownershipType;
    if (q.status) f.status = q.status;
    if (q.vehicle) f.vehicleTypes = publicVehicle(q.vehicle);
    if (q.bbox) Object.assign(f, bboxFilter(q.bbox));
    if (q.q) f.$or = ['name', 'lane', 'landmark', 'address', 'locality', 'taluka', 'district'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } }));
    return f;
}

export const detail = (p, u) => ({
    ...(p.toObject ? p.toObject() : p),
    allowedActions: allowedActions(u, p),
    autoApprovalEligible: isAdminOwnParking(u, p),
    canEdit: ([R.A, R.S].includes(u.role) || (u.role === R.O && String(p.ownerId) === String(u._id))) && ['DRAFT', 'RETURNED'].includes(p.status)
});

export async function auditScope(req) {
    if (req.user.role === R.A) {
        const j = req.user.jurisdiction;
        if (!j || !j.level || j.level === 'REGION') return {};
        if (j.level === 'DISTRICT' && j.districts?.length) return { district: { $in: j.districts } };
        const ids = await Parking.find(roleScope(req.user)).distinct('_id');
        return { entityId: { $in: ids } };
    }
    if (req.user.role === R.S) return { actorId: req.user._id, areaId: { $in: req.user.areaIds || [] } };
    if (req.user.role === R.O) return { actorId: req.user._id };
    const ids = await Parking.find(roleScope(req.user)).distinct('_id');
    return { entityType: 'PARKING', entityId: { $in: ids } };
}
