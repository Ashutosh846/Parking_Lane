import { Router } from 'express';
import { randomBytes, createHash } from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { rateLimit } from '../middleware/rate-limit.js';
import { User, Session } from '../models/index.js';
import { config, duration } from '../config/env.js';
import { transaction } from '../config/db.js';
import { fail } from '../services/domain.js';
import { parse, password } from '../services/validation.js';
import { wrap, ok, limitHandler } from '../middleware/http.js';
import { auth } from '../middleware/auth.js';
import { audit } from '../services/audit.js';

export const authRoutes = Router();

const hash = t => createHash('sha256').update(t).digest('hex');
const token = () => randomBytes(48).toString('base64url');
const cookie = { httpOnly: true, secure: config.production, sameSite: 'lax', path: '/api/v1/auth' };

export const accessTokenFor = (u, s) => jwt.sign(
    { tv: u.tokenVersion, sid: String(s._id) },
    config.secret,
    { subject: String(u._id), issuer: 'parklane', audience: 'staff', algorithm: 'HS256', expiresIn: config.accessTtl }
);

export const safeUser = u => ({
    _id: u._id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    areaIds: u.areaIds,
    jurisdiction: u.jurisdiction,
    assignedDistricts: u.assignedDistricts,
    ownerStatus: u.ownerStatus,
    declarationAccepted: u.declarationAccepted,
    businessIds: u.businessIds,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword
});

export const respondWithSession = (res, u, s, t, status = 200) => {
    res.cookie('pl_refresh', t, { ...cookie, maxAge: Math.max(0, s.expiresAt - Date.now()) });
    ok(res, { accessToken: accessTokenFor(u, s), user: safeUser(u) }, null, status);
};

export async function createSessionForUser(req, tx, u) {
    const t = token();
    const [s] = await Session.create([{
        userId: u._id,
        refreshTokenHash: hash(t),
        expiresAt: new Date(Date.now() + duration(config.refreshTtl))
    }], { session: tx });
    req.user = u;
    await audit(req, tx, 'SESSION', s._id, 'LOGIN');
    return { s, t };
}

authRoutes.post('/login', rateLimit({ handler: limitHandler, windowMs: 900000, limit: 20 }), wrap(async (req, res) => {
    const b = parse(z.object({
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(1).max(128)
    }).strict(), req.body);
    const u = await User.findOne({ email: b.email }).select('+passwordHash');
    if (!u?.isActive || !await argon2.verify(u.passwordHash, b.password))
        fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    const { s, t } = await transaction(tx => createSessionForUser(req, tx, u));
    respondWithSession(res, u, s, t);
}));

authRoutes.post('/refresh', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 60 }), wrap(async (req, res) => {
    const old = req.cookies.pl_refresh;
    if (!old) fail(401, 'SESSION_EXPIRED', 'Sign in again');
    const t = token();
    const s = await Session.findOneAndUpdate(
        { refreshTokenHash: hash(old), revokedAt: null, expiresAt: { $gt: new Date() } },
        { $set: { refreshTokenHash: hash(t), lastUsedAt: new Date() } },
        { new: true }
    );
    const u = s && await User.findById(s.userId);
    if (!u?.isActive) fail(401, 'SESSION_EXPIRED', 'Sign in again');
    respondWithSession(res, u, s, t);
}));

authRoutes.post('/logout', wrap(async (req, res) => {
    if (req.cookies.pl_refresh) {
        await transaction(async (tx) => {
            const s = await Session.findOneAndUpdate(
                { refreshTokenHash: hash(req.cookies.pl_refresh), revokedAt: null },
                { $set: { revokedAt: new Date() } },
                { session: tx }
            );
            if (s) {
                req.user = await User.findById(s.userId).session(tx);
                if (req.user) await audit(req, tx, 'SESSION', s._id, 'LOGOUT');
            }
        });
    }
    res.clearCookie('pl_refresh', cookie);
    ok(res, { loggedOut: true });
}));

authRoutes.get('/me', auth, (req, res) => ok(res, safeUser(req.user)));

authRoutes.patch('/password', auth, wrap(async (req, res) => {
    const b = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }).strict(), req.body);
    const u = await User.findById(req.user._id).select('+passwordHash');
    if (!await argon2.verify(u.passwordHash, b.currentPassword))
        fail(400, 'INVALID_PASSWORD', 'Current password is incorrect');
    if (b.currentPassword === b.newPassword)
        fail(422, 'PASSWORD_REUSE', 'Choose a different password');
    const passwordHash = await argon2.hash(b.newPassword, { type: argon2.argon2id });
    await transaction(async (s) => {
        const r = await User.updateOne(
            { _id: u._id, tokenVersion: u.tokenVersion },
            { $set: { passwordHash, mustChangePassword: false }, $inc: { tokenVersion: 1 } },
            { session: s }
        );
        if (!r.modifiedCount) fail(409, 'STALE_USER', 'Sign in again');
        await Session.updateMany({ userId: u._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: s });
        await audit(req, s, 'USER', u._id, 'PASSWORD_CHANGED');
    });
    res.clearCookie('pl_refresh', cookie);
    ok(res, { signInAgain: true });
}));
