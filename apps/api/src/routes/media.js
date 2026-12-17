import express, { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { rateLimit } from '../middleware/rate-limit.js';
import { z } from 'zod';
import { Media } from '../models/index.js';
import { R, fail } from '../services/domain.js';
import { parse, id, version } from '../services/validation.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, must, limitHandler } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import { record, draft, updateRecord, areaCheck } from '../services/parking.js';
import { maxBytes, ensureStorage, processUpload, cleanObject } from '../services/storage.js';
import { config } from '../config/env.js';
import { allowedMime, VERCEL_IMAGE_BYTES } from '../services/image-policy.js';
import { viewUrl } from '../services/media-access.js';
export const mediaRoutes = Router();
const editor = roles(R.A, R.S), staff = roles(R.A, R.T, R.S);
const fileSchema = z.object({ version, kind: z.enum(['PHOTO', 'PANORAMA_360']), mimeType: z.enum(allowedMime), sizeBytes: z.number().int().positive() }).strict();
const clean = m => ({ _id: m._id, parkingId: m.parkingId, kind: m.kind, status: m.status, mimeType: m.mimeType, sizeBytes: m.sizeBytes, storageProvider: m.storageProvider || 'legacy', hotspots:m.hotspots||[] });
const matchVersion = req => parse(version, Number(req.get('If-Match') ?? NaN));
mediaRoutes.post('/parking/:id/media', editor, wrap(async (req, res) => {
    const b = parse(fileSchema, req.body);
    if (b.sizeBytes > Math.min(maxBytes(b.kind), config.serverless ? VERCEL_IMAGE_BYTES : Infinity)) fail(413, 'FILE_TOO_LARGE', 'File exceeds limit');
    ensureStorage();
    const key = `parklane/parking/${parse(id, req.params.id)}/${randomUUID()}`;
    const result = await transaction(async s => {
        const p = await record(req, s); draft(p, b.version); await areaCheck(req, p.areaId, s);
        if (await Media.countDocuments({ parkingId: p._id, status: { $ne: 'DELETED' } }).session(s) >= 10) fail(422, 'MEDIA_LIMIT', 'Maximum ten images');
        const [m] = await Media.create([{ parkingId: p._id, uploadedBy: req.user._id, objectKey: key, storageProvider: 'cloudinary', kind: b.kind, mimeType: b.mimeType, sizeBytes: b.sizeBytes }], { session: s });
        const n = await updateRecord(req, p, {}, s);
        await audit(req, s, 'MEDIA', m._id, 'UPLOAD_INIT', { parkingId: p._id }, p.areaId);
        return { media: clean(m), version: n.version };
    }); ok(res, result, null, 201);
}));
// Validate scope before reading large bodies; cap rate and concurrent memory use.
let activeUploads = 0;
const uploadSlot = (req,res,next) => {
    if (activeUploads >= 3) return res.status(429).json({ success: false, error: { code:'UPLOAD_BUSY', message:'Image processing is busy. Retry shortly.' } });
    activeUploads++; let released = false;
    const release = () => { if (!released) { activeUploads--; released = true; } };
    res.once('finish', release); res.once('close', release); next();
};
mediaRoutes.post('/parking/:id/media/:mediaId/complete', editor, rateLimit({ windowMs: 60000, limit: 12, handler: limitHandler }), wrap(async (req,res,next) => {
    const v = matchVersion(req), p = await record(req); draft(p, v); await areaCheck(req, p.areaId);
    const m = must(await Media.findOne({ _id: parse(id, req.params.mediaId), parkingId: p._id, status: { $in: ['PENDING','FAILED'] }, storageProvider: 'cloudinary' }));
    if (!allowedMime.includes(req.get('Content-Type')) || req.get('Content-Type') !== m.mimeType) fail(415, 'INVALID_IMAGE', 'Select the same image file type as the pending upload');
    ensureStorage(); req.uploadInfo = { p, m, v }; next();
}), uploadSlot, express.raw({ type: allowedMime, limit: config.serverless ? VERCEL_IMAGE_BYTES : '25mb', inflate: false }), wrap(async (req,res) => {
    const { p,m,v } = req.uploadInfo;
    if (!Buffer.isBuffer(req.body)) fail(422, 'UPLOAD_MISSING', 'Choose an image file and retry');
    // Unique attempt IDs prevent a stale concurrent request replacing an approved file.
    const key = `${m.objectKey}/${randomUUID()}`;
    let processed;
    try { processed = await processUpload(m, req.body, req.get('Content-Type'), key); }
    catch (error) {
        // An uncertain provider response can leave an orphan; attempt cleanup of this unique ID.
        if (error.code === 'STORAGE_UPLOAD_FAILED') await cleanObject(key);
        // Leave the reservation pending so retry is possible without re-registering a record.
        throw error;
    }
    let result;
    try {
        result = await transaction(async s => {
            const current = await record(req, s); draft(current, v); await areaCheck(req,current.areaId,s);
            const updated = must(await Media.findOneAndUpdate({ _id: m._id, parkingId: current._id, status: { $in: ['PENDING','FAILED'] }, objectKey: m.objectKey }, { $set: { ...processed, status: 'READY' } }, { new: true, session: s }));
            const n = await updateRecord(req, current, {}, s);
            await audit(req, s, 'MEDIA', m._id, 'UPLOAD_COMPLETE', { parkingId: current._id }, current.areaId);
            return { media: clean(updated), version: n.version };
        });
    } catch (error) {
        // Verify before cleanup because a transaction's commit can be ambiguous on a network failure.
        try { if (!await Media.exists({ objectKey: key, status: 'READY' })) await cleanObject(key); }
        catch { console.warn('Reconcile possible Cloudinary orphan:', key); }
        throw error;
    }
    ok(res,result);
}));
mediaRoutes.get('/parking/:id/media/:mediaId', staff, wrap(async (req,res) => {
    const p = await record(req), m = must(await Media.findOne({ _id: parse(id, req.params.mediaId), parkingId: p._id, status: { $ne: 'DELETED' } }));
    res.set('Cache-Control','no-store'); ok(res,{ ...clean(m), url: m.status === 'READY' ? viewUrl(m,req) : null });
}));
mediaRoutes.delete('/parking/:id/media/:mediaId', editor, wrap(async (req,res) => {
    const v = matchVersion(req);
    const result = await transaction(async s => {
        const p = await record(req,s); draft(p,v); await areaCheck(req,p.areaId,s);
        const m = must(await Media.findOneAndUpdate({ _id: parse(id,req.params.mediaId), parkingId: p._id, status: { $ne: 'DELETED' } }, { $set: { status:'DELETED' } }, { new:false,session:s }));
        const n = await updateRecord(req,p,{},s);
        await audit(req,s,'MEDIA',m._id,'MEDIA_DELETED',{parkingId:p._id},p.areaId);
        return { key:m.objectKey, ready:m.status === 'READY', provider:m.storageProvider, version:n.version };
    });
    const cleanupPending = result.ready && result.provider === 'cloudinary' ? !await cleanObject(result.key) : false;
    ok(res,{ version:result.version, cleanupPending });
}));

mediaRoutes.patch('/parking/:id/media/:mediaId/hotspots',editor,wrap(async(req,res)=>{const b=parse(z.object({version,hotspots:z.array(z.object({kind:z.enum(['ENTRANCE','EXIT','LANDMARK']),label:z.string().trim().min(1).max(100),pitch:z.number().min(-90).max(90),yaw:z.number().min(-180).max(180)}).strict()).max(20)}).strict(),req.body);const result=await transaction(async s=>{const p=await record(req,s);draft(p,b.version);await areaCheck(req,p.areaId,s);const m=must(await Media.findOneAndUpdate({_id:parse(id,req.params.mediaId),parkingId:p._id,kind:'PANORAMA_360',status:'READY'},{$set:{hotspots:b.hotspots}},{new:true,session:s,runValidators:true}));const n=await updateRecord(req,p,{},s);await audit(req,s,'MEDIA',m._id,'HOTSPOTS_UPDATED',{parkingId:p._id,count:b.hotspots.length},p.areaId);return {media:clean(m),version:n.version};});ok(res,result);}));
