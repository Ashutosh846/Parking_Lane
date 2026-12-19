import { randomUUID } from 'node:crypto';
import { AppError, fail } from '../services/domain.js';
import { config } from '../config/env.js';
export const wrap = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
export const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
export const requestId = (req, res, next) => { req.requestId = randomUUID(); res.set('X-Request-Id', req.requestId); next(); };
export function checkOrigin(req, res, next) { if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') !== config.origin)
    return next(new AppError(403, 'ORIGIN_DENIED', 'Request origin not allowed')); next(); }
export const notFound = (req, res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found'));
export function errorHandler(e, req, res, next) { if (res.headersSent)
    return next(e); let status = e.status || 500, code = e.code || 'INTERNAL_ERROR', message = e.message; if (e.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    message = 'Record already exists';
}
else if (['CastError', 'ValidationError'].includes(e.name)) {
    status = 422;
    code = 'VALIDATION_ERROR';
}
else if (e instanceof AppError && code.startsWith('ROUTING_')) {
    // Routing errors are constructed from fixed messages and numeric provider
    // diagnostics. Do not log raw upstream responses or request coordinates.
    console.warn(req.requestId, code, e.fields);
}
else if (status >= 500 && !(e instanceof AppError && code.startsWith('STORAGE_'))) {
    console.error(req.requestId, e);
    message = 'Service error';
    code = 'SERVICE_ERROR';
} res.status(status).json({ success: false, error: { code, message, ...(e.fields ? { fields: e.fields } : {}) } }); }
export function limitHandler(req, res) { res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests; retry later' } }); }
export async function list(M, f, { page, limit }, sort = { updatedAt: -1 }) { const [data, total] = await Promise.all([M.find(f).sort(sort).skip((page - 1) * limit).limit(limit).lean(), M.countDocuments(f)]); return { data, meta: { page, limit, total } }; }
export const must = r => { if (!r)
    fail(404, 'NOT_FOUND', 'Record not found'); return r; };
export const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
