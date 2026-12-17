import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User, Session } from '../models/index.js';
import { fail, AppError } from '../services/domain.js';
import { wrap } from './http.js';
export const auth = wrap(async (req, res, next) => { let claims; try {
    claims = jwt.verify(req.get('authorization')?.replace(/^Bearer /, '') || '', config.secret, { algorithms: ['HS256'], issuer: 'parklane', audience: 'staff' });
}
catch {
    fail(401, 'UNAUTHORIZED', 'Sign in required');
} ; const [u, s] = await Promise.all([User.findById(claims.sub), Session.findOne({ _id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } })]); if (!u?.isActive || !s || u.tokenVersion !== claims.tv)
    fail(401, 'SESSION_EXPIRED', 'Session expired'); req.user = u; req.session = s; next(); });
export const roles = (...allowed) => (req, res, next) => { if (req.user.mustChangePassword)
    return next(new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change temporary password first')); if (!allowed.includes(req.user.role))
    return next(new AppError(403, 'FORBIDDEN', 'Access denied')); next(); };
