import React from 'react';
import { Field } from './ui';

export function PanoramaHelp() {
    return <div className="capture-help">
        <b>How to capture a 360° photo</b>
        <ol><li>Use a 360 camera or a phone app that captures a full spherical photo.</li><li>Stand in a safe spot and capture the complete surroundings, including above and below.</li><li>Export a stitched 2:1 equirectangular JPEG, PNG or WebP (at least 1000 px wide), then upload it here.</li></ol>
        <small>Normal phone camera mode and a partial panorama do not capture a full sphere. The browser displays genuine 360° files; it does not stitch a sphere.</small>
    </div>;
}

export function CaptureInput({ kind, file, onFile, queued = false }) {
    function pick(e) { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }
    return <div className="capture-input">
        <div className="capture-actions">
            <label className="secondary capture-button">{queued ? 'Add image' : 'Choose image'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} /></label>
            {kind === 'PHOTO' && <label className="secondary capture-button">Take photo<input type="file" accept="image/*" capture="environment" onChange={pick} /></label>}
        </div>
        {file && <small className="muted">{file.name}</small>}
        {kind === 'PANORAMA_360' && <PanoramaHelp />}
    </div>;
}
export function CaptureDate({ value, onChange }) {
    return <Field label="Captured at (optional, device local time)"><input type="datetime-local" value={value || ''} onChange={e => onChange(e.target.value)} /></Field>;
}
export const captureDatePayload = value => value ? { capturedAt: new Date(value).toISOString() } : {};
