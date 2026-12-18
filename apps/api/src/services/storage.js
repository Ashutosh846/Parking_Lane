import { v2 as cloudinary } from 'cloudinary';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { fail, AppError } from './domain.js';
import { checkInput, checkMetadata, MAX_STORED_BYTES, MAX_PIXELS, MAX_INPUT_PIXELS, VERCEL_IMAGE_BYTES } from './image-policy.js';
export { maxBytes } from './image-policy.js';
export function ensureStorage() {
    if (!config.cloudName || !config.cloudKey || !config.cloudSecret || !/^[a-zA-Z0-9_-]+$/.test(config.cloudName)) fail(503, 'STORAGE_NOT_CONFIGURED', 'Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in apps/api/.env');
    cloudinary.config({ cloud_name: config.cloudName, api_key: config.cloudKey, api_secret: config.cloudSecret, secure: true });
}
export const validKey = key => typeof key === 'string' && /^parklane\/(?:parking|reports|owners|businesses)\/[a-f0-9]{24}\/[a-f0-9-]{36}(?:\/[a-f0-9-]{36})?$/.test(key);
function checkKey(key) { if (!validKey(key)) fail(422, 'LEGACY_MEDIA', 'This asset is not stored in Cloudinary. Re-upload the original image in a draft.'); }
export async function processUpload(m, bytes, mime, key) {
    ensureStorage(); checkKey(key); checkInput(bytes.length, m, mime);
    let output;
    try {
        const source = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });
        checkMetadata(await source.metadata(), m);
        // Re-encode to JPEG, strip metadata, preserve aspect ratio, fit the free-plan limits.
        const panorama = m.kind === 'PANORAMA_360';
        for (const [width, quality] of (panorama ? [[6400,85],[4800,78],[3200,72]] : [[2400,85],[1800,78],[1200,72]])) {
            const result = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate().resize({ width, height: panorama ? width : 2400, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality }).toBuffer({ resolveWithObject: true });
            if (result.data.length <= (config.serverless ? VERCEL_IMAGE_BYTES : MAX_STORED_BYTES) && result.info.width * result.info.height <= MAX_PIXELS) { output = result.data; break; }
        }
        if (!output) fail(413, 'IMAGE_TOO_LARGE', 'Image cannot be compressed within the Cloudinary limits');
    } catch (error) { if (error instanceof AppError) throw error; fail(415, 'INVALID_IMAGE', 'Unable to decode the image'); }
    try {
        const uploaded = await new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream({ resource_type: 'image', type: 'authenticated', public_id: key, overwrite: false, format: 'jpg', timeout: 60000 }, (error, result) => error ? reject(error) : resolve(result));
            stream.on('error', reject); stream.end(output);
        });
        if (!uploaded || uploaded.public_id !== key || uploaded.type !== 'authenticated' || uploaded.format !== 'jpg') throw Error('Unexpected upload response');
        return { objectKey: key, storageProvider: 'cloudinary', sizeBytes: output.length, mimeType: 'image/jpeg' };
    } catch { fail(503, 'STORAGE_UPLOAD_FAILED', 'Cloudinary upload failed. Check API credentials, account limits and internet connection. Retry the pending upload.'); }
}
export async function cleanObject(key) {
    if (!validKey(key)) return false; // Never delete unrelated or legacy S3 media.
    try {
        ensureStorage(); const r = await cloudinary.uploader.destroy(key, { resource_type: 'image', type: 'authenticated', invalidate: true });
        if (!['ok','not found'].includes(r?.result)) throw Error('Unexpected delete response');
        return true;
    } catch { console.warn('Cloudinary cleanup required for asset:', key); return false; }
}
export async function downloadImage(key, responseLimit = config.serverless ? VERCEL_IMAGE_BYTES : MAX_STORED_BYTES) {
    ensureStorage(); checkKey(key);
    try {
        const url = cloudinary.utils.private_download_url(key, 'jpg', { resource_type: 'image', type: 'authenticated', expires_at: Math.floor(Date.now()/1000) + 60, attachment: false });
        const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok || !response.body) throw Error('Download failed');
        const reader = response.body.getReader(); const chunks = []; let total = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.byteLength; if (total > MAX_STORED_BYTES) { await reader.cancel(); throw Error('Download too large'); } chunks.push(Buffer.from(value)); }
        const data = Buffer.concat(chunks, total);
        if (data.length < 3 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) throw Error('Unexpected content');
        if (data.length <= responseLimit) return data;
        // Existing Cloudinary originals stay intact; only resize the delivered copy.
        for (const [width,quality] of [[4800,80],[3200,75],[2000,70],[1200,65]]) {
            const resized=await sharp(data,{limitInputPixels:MAX_INPUT_PIXELS}).resize({width,height:width,fit:'inside',withoutEnlargement:true}).jpeg({quality}).toBuffer();
            if (resized.length <= responseLimit) return resized;
        }
        throw Error('Image exceeds delivery limit');
    } catch { fail(503, 'STORAGE_READ_FAILED', 'Unable to read the image from Cloudinary. Check storage credentials and image availability.'); }
}
