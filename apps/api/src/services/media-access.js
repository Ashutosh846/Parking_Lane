import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { Parking, Media, User, Session } from '../models/index.js';
import { R, fail, roleScope } from './domain.js';
import { validKey } from './storage.js';
export function viewUrl(media, req) {
    if (media.storageProvider !== 'cloudinary' || !validKey(media.objectKey)) return null;
    const claims = { mid: String(media._id), key: media.objectKey, scope: req ? 'staff' : 'public' };
    if (req) Object.assign(claims, { uid: String(req.user._id), sid: String(req.session._id), tv: req.user.tokenVersion });
    const ticket = jwt.sign(claims, config.secret, { algorithm: 'HS256', issuer: 'parklane', audience: 'media', expiresIn: 300 });
    return `/api/v1/public/media/${media._id}/content?ticket=${encodeURIComponent(ticket)}`;
}
export async function authorizeMedia(mediaId, ticket) {
    if (typeof ticket !== 'string' || ticket.length > 4096) fail(401, 'MEDIA_ACCESS_DENIED', 'Reload the parking details to view the image');
    let claims;
    try { claims = jwt.verify(ticket, config.secret, { algorithms: ['HS256'], issuer: 'parklane', audience: 'media' }); }
    catch { fail(401, 'MEDIA_ACCESS_DENIED', 'Image access expired. Reload the parking details.'); }
    if (claims.mid !== mediaId || !['staff','public'].includes(claims.scope)) fail(403, 'MEDIA_ACCESS_DENIED', 'Image access denied');
    const media = await Media.findOne({ _id: mediaId, status: 'READY', storageProvider: 'cloudinary', objectKey: claims.key }).lean();
    if (!media || !validKey(media.objectKey)) fail(404, 'NOT_FOUND', 'Image not found');
    let scope;
    if (claims.scope === 'public') scope = { status: 'PUBLISHED', ...(config.demo ? {} : { isDemo: false }) };
    else {
        const [user, session] = await Promise.all([User.findById(claims.uid), Session.findOne({ _id: claims.sid, userId: claims.uid, revokedAt: null, expiresAt: { $gt: new Date() } })]);
        if (!user?.isActive || user.mustChangePassword || !Object.values(R).includes(user.role) || !session || user.tokenVersion !== claims.tv) fail(403, 'MEDIA_ACCESS_DENIED', 'Staff session no longer permits image access');
        scope = roleScope(user);
    }
    if (!await Parking.exists({ $and: [{ _id: media.parkingId }, scope] })) fail(404, 'NOT_FOUND', 'Image not available');
    return media;
}
