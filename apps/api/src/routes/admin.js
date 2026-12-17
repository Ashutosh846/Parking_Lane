import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { User, Area, Session, Parking } from '../models/index.js';
import { R, fail } from '../services/domain.js';
import { parse, id, account, areaInput, pagination, password } from '../services/validation.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, list, must, escapeRegex } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import { safeUser } from './auth.js';
export const adminRoutes = Router();
const admin = roles(R.A), staff = roles(R.A, R.T, R.S);
async function assignments(role, ids, s) { const unique = [...new Set(ids.map(String))]; if (role !== R.S) {
    if (unique.length)
        fail(422, 'AREA_ASSIGNMENT', 'Only survey officers have assigned areas');
    return [];
} if (!unique.length || await Area.countDocuments({ _id: { $in: unique }, isActive: true }).session(s) !== unique.length)
    fail(422, 'AREA_ASSIGNMENT', 'Choose at least one active survey area'); return unique; }
async function retainAdmin(u, nextRole, active, s) { if (u.role === R.A && u.isActive && (nextRole !== R.A || !active)) {
    const n = await User.countDocuments({ role: R.A, isActive: true }).session(s);
    if (n <= 1)
        fail(409, 'LAST_ADMIN', 'Cannot disable or demote the last administrator');
    await User.updateMany({ role: R.A, isActive: true }, { $set: { updatedAt: new Date() } }, { session: s });
} }
const revoke = (u, s) => Session.updateMany({ userId: u, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: s });
adminRoutes.get('/users', admin, wrap(async (req, res) => { const q = parse(pagination.extend({ role: account.shape.role.optional(), active: z.enum(['true', 'false']).optional(), areaId: id.optional(), q: z.string().max(100).optional() }).strict(), req.query); const f = {}; if (q.role)
    f.role = q.role; if (q.active)
    f.isActive = q.active === 'true'; if (q.areaId)
    f.areaIds = q.areaId; if (q.q)
    f.$or = ['name', 'email'].map(k => ({ [k]: { $regex: escapeRegex(q.q), $options: 'i' } })); const a = await list(User, f, q); ok(res, a.data.map(safeUser), a.meta); }));
adminRoutes.post('/users', admin, wrap(async (req, res) => { const b = parse(account, req.body); const h = await argon2.hash(b.temporaryPassword, { type: argon2.argon2id }); const u = await transaction(async (s) => { const areaIds = await assignments(b.role, b.areaIds, s); const [u] = await User.create([{ name: b.name, email: b.email, role: b.role, areaIds, passwordHash: h, createdBy: req.user._id }], { session: s }); await audit(req, s, 'USER', u._id, 'USER_CREATED', { role: u.role, areaIds }); return u; }); ok(res, safeUser(u), null, 201); }));
adminRoutes.get('/users/:id', admin, wrap(async (req, res) => ok(res, safeUser(must(await User.findById(parse(id, req.params.id)))))));
adminRoutes.patch('/users/:id', admin, wrap(async (req, res) => { const b = parse(account.omit({ email: true, temporaryPassword: true }).partial().strict(), req.body); const u = await transaction(async (s) => { const u = must(await User.findById(parse(id, req.params.id)).session(s)); const newRole = b.role ?? u.role; const areaIds = await assignments(newRole, b.areaIds ?? (newRole === R.S ? u.areaIds : []), s); await retainAdmin(u, newRole, u.isActive, s); const before = { name: u.name, role: u.role, areaIds: u.areaIds }; Object.assign(u, { name: b.name ?? u.name, role: newRole, areaIds, tokenVersion: u.tokenVersion + 1 }); await u.save({ session: s }); await revoke(u._id, s); await audit(req, s, 'USER', u._id, 'USER_UPDATED', { before, after: { name: u.name, role: u.role, areaIds } }); return u; }); ok(res, safeUser(u)); }));
adminRoutes.patch('/users/:id/status', admin, wrap(async (req, res) => { const { active } = parse(z.object({ active: z.boolean() }).strict(), req.body); const u = await transaction(async (s) => { const u = must(await User.findById(parse(id, req.params.id)).session(s)); await retainAdmin(u, u.role, active, s); if (active)
    await assignments(u.role, u.areaIds, s); u.isActive = active; u.tokenVersion++; await u.save({ session: s }); await revoke(u._id, s); await audit(req, s, 'USER', u._id, 'USER_STATUS', { active }); return u; }); ok(res, safeUser(u)); }));
adminRoutes.post('/users/:id/reset-password', admin, wrap(async (req, res) => { const b = parse(z.object({ temporaryPassword: password }).strict(), req.body); const h = await argon2.hash(b.temporaryPassword, { type: argon2.argon2id }); await transaction(async (s) => { const u = must(await User.findById(parse(id, req.params.id)).session(s)); u.passwordHash = h; u.mustChangePassword = true; u.tokenVersion++; await u.save({ session: s }); await revoke(u._id, s); await audit(req, s, 'USER', u._id, 'PASSWORD_RESET'); }); ok(res, { reset: true }); }));
adminRoutes.get('/areas', staff, wrap(async (req, res) => { const q = parse(pagination.extend({ q: z.string().max(100).optional() }).strict(), req.query); const f = req.user.role === R.S ? { _id: { $in: req.user.areaIds }, isActive: true } : {}; if (q.q)
    f.name = { $regex: escapeRegex(q.q), $options: 'i' }; const a = await list(Area, f, q, { name: 1 }); ok(res, a.data, a.meta); }));
adminRoutes.post('/areas', admin, wrap(async (req, res) => { const b = parse(areaInput, req.body); const a = await transaction(async (s) => { const [a] = await Area.create([{ ...b, createdBy: req.user._id, updatedBy: req.user._id }], { session: s }); await audit(req, s, 'AREA', a._id, 'AREA_CREATED', { name: a.name, code: a.code }, a._id); return a; }); ok(res, a, null, 201); }));
adminRoutes.patch('/areas/:id', admin, wrap(async (req, res) => { const b = parse(areaInput.omit({ code: true }).partial().extend({ isActive: z.boolean().optional() }).strict(), req.body); const a = await transaction(async (s) => { const a = must(await Area.findById(parse(id, req.params.id)).session(s)); if (b.isActive === false && (await Parking.exists({ areaId: a._id, status: { $nin: ['INACTIVE','DEACTIVATED'] } }).session(s) || await User.exists({ areaIds: a._id, isActive: true }).session(s)))
    fail(409, 'AREA_IN_USE', 'Area has active parking or staff assignments'); Object.assign(a, b, { updatedBy: req.user._id }); await a.save({ session: s }); await audit(req, s, 'AREA', a._id, 'AREA_UPDATED', b, a._id); return a; }); ok(res, a); }));
