import { Audit } from '../models/index.js';
export async function audit(req, s, entityType, entityId, action, changes = {}, areaId = null, district = null) {
    await Audit.create([{
        actorId: req.user._id,
        actorRole: req.user.role,
        entityType,
        entityId,
        action,
        changes,
        areaId,
        district: district || changes?.district || undefined,
        requestId: req.requestId
    }], { session: s });
}
