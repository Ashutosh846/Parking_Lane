import { fail } from './domain.js';
export const MAX_STORED_BYTES = 9_500_000;
export const VERCEL_IMAGE_BYTES = 4_000_000;
export const MAX_PIXELS = 25_000_000;
export const MAX_INPUT_PIXELS = 80_000_000;
export const maxBytes = kind => (kind === 'PANORAMA_360' ? 25 : 10) * 1024 * 1024;
export const allowedMime = ['image/jpeg', 'image/png', 'image/webp'];
export function checkInput(bytes, media, mime) {
    if (!allowedMime.includes(mime) || mime !== media.mimeType) fail(415, 'INVALID_IMAGE', 'Select the same JPEG, PNG or WebP file type as the pending upload');
    if (!bytes || bytes !== media.sizeBytes || bytes > maxBytes(media.kind)) fail(413, 'INVALID_FILE_SIZE', 'File size does not match the selected upload or exceeds the limit');
}
export function checkMetadata(meta, media) {
    const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
    if (!meta.width || !meta.height || meta.pages > 1 || meta.format !== formats[media.mimeType] || meta.width * meta.height > MAX_INPUT_PIXELS) fail(415, 'INVALID_IMAGE', 'Invalid, unsupported or oversized image');
    const rotated = [5,6,7,8].includes(meta.orientation);
    const width = rotated ? meta.height : meta.width, height = rotated ? meta.width : meta.height;
    if (media.kind === 'PANORAMA_360' && (Math.abs(width / height - 2) > .05 || width < 1000)) fail(422, 'INVALID_PANORAMA', 'Use a 2:1 equirectangular panorama at least 1000 pixels wide');
}
