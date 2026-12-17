import {areaSqMeters,publicCode} from './regulations.js';
import { Area, Parking, Media, Review } from '../models/index.js';
import { R, fail, roleScope, allowedActions, transition, validateSurvey, boundaryOverlap, insideRing, distanceToBoundary, publicVehicle, bboxFilter } from './domain.js';
import { audit } from './audit.js';
import { must, escapeRegex } from '../middleware/http.js';
import { parse, id } from './validation.js';
export const scoped = (req, extra = {}) => ({ $and: [roleScope(req.user), extra] });
export async function record(req, s) { return must(await Parking.findOne(scoped(req, { _id: parse(id, req.params.id) })).session(s || null)); }
export async function areaCheck(req, areaId, s) { if (!areaId)
    fail(422, 'AREA_REQUIRED', 'Select an area'); if (req.user.role === R.S && !req.user.areaIds.some(a => String(a) === String(areaId)))
    fail(403, 'AREA_DENIED', 'Area is not assigned'); const a = await Area.findOne({ _id: areaId, isActive: true }).session(s || null); if (!a)
    fail(422, 'AREA_INACTIVE', 'Select an active area'); return a; }
export function checkSurveyLimits(p, a) { if (!a.boundary)
    return; if (!p.boundary.coordinates.every(([ring]) => a.boundary.coordinates.some(([outer]) => ring.every(c => insideRing(c, outer)))) || distanceToBoundary(p.entrance.coordinates, a.boundary) > 75)
    fail(422, 'OUTSIDE_SURVEY_AREA', 'Parking geometry lies outside the configured survey area'); }
export function draft(p, version) { if (!['DRAFT','RETURNED'].includes(p.status))
    fail(409, 'INVALID_STATE', 'Only drafts can be changed'); if (p.version !== version)
    fail(409, 'STALE_VERSION', 'Reload before editing'); }
export async function updateRecord(req, p, patch, s) { const n = await Parking.findOneAndUpdate({ _id: p._id, version: p.version, status: p.status }, { $set: { ...patch, ...('boundary' in patch ? {areaSqMeters:areaSqMeters(patch.boundary)} : {}), updatedBy: req.user._id }, $inc: { version: 1 } }, { session: s, new: true, runValidators: true }); if (!n)
    fail(409, 'STALE_VERSION', 'Record changed; reload'); return n; }
export async function lifecycle(req, p, act, b, s) { const reason = b.reason || b.note || '', to = transition(req.user, p, act, b.version, reason), now = new Date(), patch = { status: to }; if (act === 'submit') {
    const a = await areaCheck(req, p.areaId, s);
    validateSurvey(p);
    checkSurveyLimits(p, a);
    if (await Media.exists({ parkingId: p._id, status: { $in: ['PENDING', 'FAILED'] } }).session(s))
        fail(422, 'MEDIA_NOT_READY', 'Complete or remove pending/failed media');
    const others = await Parking.find({ _id: { $ne: p._id }, isDemo: p.isDemo, status: { $in: ['SUBMITTED','UNDER_REVIEW','APPROVED','PUBLISHED','SUSPENDED'] }, boundary: { $ne: null } }).select('boundary').session(s).lean();
    if (!b.overlapAcknowledged && others.some(o => boundaryOverlap(p.boundary, o.boundary)))
        fail(409, 'OVERLAP_WARNING', 'Possible overlapping parking boundary. Check duplicates before acknowledging.');
    patch.submittedAt = now;
} if (act === 'approve')
    Object.assign(patch, { approvedAt: now, approvedBy: req.user._id, approvedVersion: p.version + 1 }); if (act === 'publish') {
    const a = await areaCheck(req, p.areaId, s);
    validateSurvey(p);
    checkSurveyLimits(p, a);
    Object.assign(patch, { publishedAt: now, publishedBy: req.user._id, parkingCode:p.parkingCode||publicCode(p._id) });
} if (['return','reject','reopen'].includes(act))
    Object.assign(patch, { approvedAt: null, approvedBy: null, approvedVersion: null, publishedAt: null, publishedBy: null, submittedAt: null, safetyFlag: { active: false } }); if (act === 'flag')
    patch.safetyFlag = { active: true, reason, flaggedBy: req.user._id, flaggedAt: now }; if (act === 'deactivate')
    Object.assign(patch, { deactivatedAt: now, safetyFlag: { active: false } }); const n = await updateRecord(req, p, patch, s); await Review.create([{ parkingId: p._id, actorId: req.user._id, action: act.toUpperCase(), fromStatus: p.status, toStatus: to, reason, recordVersion: n.version }], { session: s }); await audit(req, s, 'PARKING', p._id, act.toUpperCase(), { fromStatus: p.status, toStatus: to, version: n.version, reason, ...(act === 'submit' ? { overlapAcknowledged: !!b.overlapAcknowledged } : {}) }, p.areaId); return n; }
export function filters(q) { const f = {}; if (q.areaId)
    f.areaId = q.areaId; if (q.status)
    f.status = q.status; if (q.vehicle)
    f.vehicleTypes = publicVehicle(q.vehicle); if (q.bbox)
    Object.assign(f, bboxFilter(q.bbox)); if (q.q)
    f.$or = ['name', 'lane', 'landmark', 'address'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } })); return f; }
export const detail = (p, u) => ({ ...p.toObject(), allowedActions: allowedActions(u, p), canEdit: [R.A, R.S].includes(u.role) && ['DRAFT','RETURNED'].includes(p.status) });
export async function auditScope(req) { if (req.user.role === R.A)
    return {}; if (req.user.role === R.S)
    return { actorId: req.user._id, areaId: { $in: req.user.areaIds } }; const ids = await Parking.find(roleScope(req.user)).distinct('_id'); return { entityType: 'PARKING', entityId: { $in: ids } }; }
