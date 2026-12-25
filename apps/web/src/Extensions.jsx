import React, { useState, useEffect, useRef, useId } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { get, api, send, qs } from './api';
import { Title, Field, State, useLoad, ErrorNote, PageNav, Status, fmtDate, VIDARBHA_DISTRICTS } from './ui';
import { useGps } from './use-gps';
import { MapView, PointPicker } from './Map';
import { useAuth } from './Auth';
import { R } from './ui';
import { prepareImage } from './prepare-image';
import { PUBLIC_MAP_CENTER } from './public-map-location';

const statuses = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED', 'REJECTED', 'DUPLICATE'];
const label = s => s.replaceAll('_', ' ').toLowerCase().replace(/^./, x => x.toUpperCase());

const pointUrl = p => {
    const [lng, lat] = p.coordinates;
    return 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lng + '#map=19/' + lat + '/' + lng;
};
const nextStatuses = {
    SUBMITTED:['UNDER_REVIEW','REJECTED','DUPLICATE'],
    UNDER_REVIEW:['ASSIGNED','RESOLVED','REJECTED','DUPLICATE'],
    ASSIGNED:['UNDER_REVIEW','RESOLVED','REJECTED','DUPLICATE'],
    RESOLVED:[], REJECTED:[], DUPLICATE:[]
};

// Keep the visitor on the current map and mount a fresh form for each report.
export function ReportForm({ parkingId, expanded = false, initialCenter = PUBLIC_MAP_CENTER, triggerClassName = 'secondary' }) {
    const [open, setOpen] = useState(expanded);
    const trigger = useRef(null);
    const close = () => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); };
    return <>
        <button ref={trigger} type="button" className={triggerClassName} onClick={() => setOpen(true)} aria-haspopup="dialog">Report blocked entrance</button>
        {open && <BlockedEntranceDialog parkingId={parkingId} initialCenter={initialCenter} onClose={close} />}
    </>;
}

function BlockedEntranceDialog({ parkingId, initialCenter, onClose }) {
    const dialog = useRef(null), fileInput = useRef(null);
    const titleId = useId();
    const [description, setDescription] = useState('');
    const [contact, setContact] = useState('');
    const [consent, setConsent] = useState(false);
    const [gps, setGps] = useState(null);
    const location = useGps();
    const [waitingForGps, setWaitingForGps] = useState(false);
    useEffect(() => { if (!location.busy) setWaitingForGps(false); }, [location.busy]);
    const [mapOpen, setMapOpen] = useState(false);
    const locationVersion = useRef(0);
    const [source, setSource] = useState(null);
    const [accuracy, setAccuracy] = useState(null);
    const [lat, lng] = gps ? [gps.coordinates[1], gps.coordinates[0]] : [null, null];
    const [website, setWebsite] = useState('');
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState(null);
    const [uploadError, setUploadError] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState(null);
    useEffect(() => {
        const el = dialog.current;
        if (!el.open) el.showModal();
        return () => { if (el.open) el.close(); };
    }, []);
    useEffect(() => {
        if (!file) { setPreview(null); return; }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const address = useLoad(async () => {
        if (lat === null) return null;
        const r = await get('/public/location-details?' + qs({ lat, lng }));
        return { ...r.details, requestedLat:lat, requestedLng:lng };
    }, [lat, lng]);
    const details = address.data?.requestedLat === lat && address.data?.requestedLng === lng ? address.data : null;
    function attachGps() {
        const request = ++locationVersion.current;
        setWaitingForGps(true);
        location.locate(p => {
            if (request !== locationVersion.current) return;
            setGps({type:'Point',coordinates:[p.coords.longitude,p.coords.latitude]});
            setSource('Browser GPS'); setAccuracy(p.coords.accuracy); setWaitingForGps(false);
            setMapOpen(true);
        });
    }
    function selectPoint(pt) {
        if (busy) return;
        locationVersion.current++; setWaitingForGps(false);
        setGps(pt); setSource('Map-selected point'); setAccuracy(null);
    }
    function clearPhoto() {
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
    }
    function choosePhoto(e) {
        const chosen = e.target.files?.[0];
        if (!chosen) return;
        if (!['image/jpeg','image/png','image/webp'].includes(chosen.type) || chosen.size > 10 * 1024 * 1024) {
            setError(new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.'));
            e.target.value = '';
            return;
        }
        setError(null); setFile(chosen);
    }
    async function submit(e) {
        e.preventDefault();
        if (busy || waitingForGps) return;
        locationVersion.current++;
        setBusy(true);
        setError(null);
        try {
            if (!gps) throw Error('Select the blocked entrance location first.');
            const photo = file ? await prepareImage(file, 'PHOTO', true, 2 * 1024 * 1024) : null;
            if (photo) setFile(photo);
            const r = await send('/public/reports', 'POST', {
                parkingId, category:'BLOCKED_ENTRANCE',
                description: description.trim() ? ('Blocked entrance. ' + description.trim()) : 'Blocked entrance reported.',
                coordinates:gps,
                ...(contact && consent ? { contact, contactConsent: true } : {}),
                website
            });
            setReceipt(r);
            if (photo) {
                try { await api('/public/reports/' + r.reference + '/evidence', { method: 'POST', binary: photo, headers: { 'Content-Type': photo.type } }); }
                catch (err) { setUploadError(err); }
            }
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }
    function requestClose() {
        if (!busy) onClose();
    }
    return (
        <dialog ref={dialog} className="blocked-report-dialog" aria-labelledby={titleId}
            onCancel={e => { e.preventDefault(); requestClose(); }}
            onClick={e => {
                if (e.target !== e.currentTarget) return;
                const box = e.currentTarget.getBoundingClientRect();
                if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) requestClose();
            }}>
            <header className="blocked-report-header">
                <div><h2 id={titleId}>Report blocked entrance</h2><p>Share the affected location with NMC and Traffic Police.</p></div>
                <button type="button" className="report-close" aria-label="Close report" disabled={busy} onClick={requestClose}>×</button>
            </header>
            {receipt ? (
                <div className="blocked-report-body" role="status">
                    <div className="report-submitted"><strong>Report submitted</strong><p>Save your private tracking reference.</p><code className="break-all">{receipt.reference}</code></div>
                    {busy && <p role="status">Uploading photo evidence…</p>}
                    {uploadError && <>
                        <ErrorNote error={uploadError} />
                        <p>The report was saved; the photo was not.</p>
                        <button className="secondary" disabled={busy} onClick={async () => {
                            setBusy(true);
                            try { await api('/public/reports/' + receipt.reference + '/evidence', { method: 'POST', binary: file, headers: { 'Content-Type': file.type } }); setUploadError(null); }
                            catch (err) { setUploadError(err); }
                            finally { setBusy(false); }
                        }}>Retry photo upload</button>
                    </>}
                    {!busy && <div className="report-footer report-success-footer"><button type="button" className="secondary" onClick={requestClose}>Done</button><Link className="primary" to={'/report/' + receipt.reference}>Track report</Link></div>}
                </div>
            ) : (
                <form className="blocked-report-form" onSubmit={submit}>
                    <div className="blocked-report-body">
                        <section className="report-section" aria-label="Entrance location">
                            <div className="report-section-heading"><strong>Entrance location</strong><span className="report-required">Required</span></div>
                            <div className="report-location-options">
                                <button type="button" className={'report-location-option' + (mapOpen ? ' is-active' : '')} disabled={busy} aria-pressed={mapOpen} onClick={() => setMapOpen(x => !x)}>
                                    <span className="report-option-icon" aria-hidden="true">⌖</span><span>{mapOpen ? 'Hide map' : 'Select on map'}</span>
                                </button>
                                <button type="button" className={'report-location-option' + (source === 'Browser GPS' ? ' is-active' : '')} disabled={location.busy || busy} onClick={attachGps}>
                                    <span className="report-option-icon" aria-hidden="true">◎</span><span>{location.busy ? 'Locating…' : gps && source === 'Browser GPS' ? 'Refresh GPS' : 'Use my GPS'}</span>
                                </button>
                            </div>
                            {location.error && source === 'Map-selected point' ? <p className="report-help">GPS unavailable — using the selected map pin.</p> : <ErrorNote error={location.error} />}
                            {mapOpen && <PointPicker enableArcgis compact showGps={false} label="blocked entrance" initialCenter={initialCenter} initialZoom={17} height={185} value={gps} onChange={selectPoint} />}
                            {gps ? <div className="report-selected-location" role="status">
                                <div className="report-location-marker" aria-hidden="true">✓</div>
                                <div className="report-location-copy">
                                    <strong>{details?.address || [details?.locality,details?.taluka,details?.district].filter(Boolean).join(', ') || (address.loading ? 'Looking up address…' : 'Selected entrance')}</strong>
                                    <small>{lat.toFixed(6)}, {lng.toFixed(6)}{Number.isFinite(accuracy) ? ' · ±' + Math.round(accuracy) + ' m' : ''}</small>
                                    <small>{source}{!details && !address.loading ? ' · address unavailable' : ''}</small>
                                </div>
                                <a href={pointUrl(gps)} target="_blank" rel="noreferrer">Open map ↗</a>
                            </div> : <p className="report-help">Choose the exact entrance, or use GPS if you are at the gate.</p>}
                        </section>
                        <section className="report-section" aria-label="Photo evidence">
                            <div className="report-section-heading"><strong>Photo evidence</strong><span>Optional</span></div>
                            <input ref={fileInput} className="report-file-input" id={titleId + '-photo'} type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} disabled={busy} />
                            {file ? <div className="report-photo-preview">
                                {preview && <img src={preview} alt="Selected evidence" />}
                                <div><b>{file.name}</b><small>{(file.size / (1024 * 1024)).toFixed(2)} MB</small></div>
                                <button type="button" className="report-remove-photo" disabled={busy} onClick={clearPhoto} aria-label="Remove selected photo">×</button>
                            </div> : <label className="report-upload" htmlFor={titleId + '-photo'}><span className="report-upload-icon" aria-hidden="true">＋</span><span><b>Upload photo</b><small>JPEG, PNG or WebP · up to 10 MB</small></span><span className="report-browse">Browse</span></label>}
                        </section>
                        <Field label="Additional details (optional)"><textarea rows={2} maxLength={1450} disabled={busy} placeholder="Anything the officer should know?" value={description} onChange={e => setDescription(e.target.value)} /></Field>
                        <details className="report-contact"><summary>Add contact details (optional)</summary>
                            <Field label="Contact"><input value={contact} maxLength={150} disabled={busy} onChange={e => setContact(e.target.value)} /></Field>
                            <label className="check"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} /> I consent to use of my contact details for this report.</label>
                        </details>
                        <div hidden><input tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} /></div>
                        <ErrorNote error={error} />
                    </div>
                    <footer className="report-footer">
                        <button type="button" className="secondary" disabled={busy} onClick={requestClose}>Cancel</button>
                        <button type="submit" className="primary" disabled={busy || !gps || waitingForGps || (!!contact && !consent)}>{busy ? 'Submitting…' : 'Submit report'}</button>
                    </footer>
                </form>
            )}
        </dialog>
    );
}

export function ReportSubmission() {
    return <main className="public-detail">
        <Link to="/">← Parking map</Link>
        <Title title="Report a blocked entrance" subtitle="Identify the affected gate and send the location to NMC Admin and Traffic Police." />
        <ReportForm expanded />
    </main>;
}

export function ReportTracking() {
    const { reference } = useParams();
    const s = useLoad(() => get('/public/reports/' + reference), [reference]);
    return (
        <main className="public-detail">
            <Link to="/">← Parking map</Link>
            <Title title="Track citizen report" />
            <State state={s}>{r => <div className="panel"><p>{r.reference}</p><Status value={r.status} /><p>Submitted {fmtDate(r.createdAt)}</p>{r.resolvedAt && <p>Resolved {fmtDate(r.resolvedAt)}</p>}</div>}</State>
        </main>
    );
}

function ReportRow({ r, users, reload, selected }) {
    const [status, setStatus] = useState(r.status), [priority, setPriority] = useState(r.priority), [assignedTo, setAssigned] = useState(r.assignedTo || ''), [note, setNote] = useState('');
    const [evidence, setEvidence] = useState(null), [contact, setContact] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    useEffect(() => {
        setStatus(r.status); setPriority(r.priority); setAssigned(r.assignedTo || '');
    }, [r.status, r.priority, r.assignedTo]);
    return (
        <article id={'report-' + r._id} className={'panel form-stack report-card' + (selected ? ' report-card-selected' : '')}>
            <div className="flex justify-between"><b>{label(r.category)} {r.district ? `· ${r.district}` : ''}</b><Status value={r.status} /></div>
            <small>{r.reference} · {fmtDate(r.createdAt)}</small>
            <p>{r.description}</p>
            {r.evidenceStatus === 'READY' && <button className="secondary" onClick={async () => { try { setEvidence((await get('/staff/reports/' + r._id + '/evidence')).image); } catch (e) { setError(e); } }}>View evidence</button>}
            {evidence && <img className="parking-photo" src={evidence} alt="Citizen report evidence" />}
            {r.contactConsent && <button className="secondary" onClick={async () => { try { setContact((await get('/staff/reports/' + r._id + '/contact')).contact || 'No contact provided'); } catch (e) { setError(e); } }}>View consented contact</button>}
            {contact && <p>{contact}</p>}
            {r.parkingId && <Link to={'/staff/parking/' + r.parkingId}>Inspect parking</Link>}
            {r.coordinates && <div className="report-location form-stack">
                <b>Reported entrance</b>
                <span>{r.coordinates.coordinates[1].toFixed(6)}, {r.coordinates.coordinates[0].toFixed(6)}</span>
                <a href={pointUrl(r.coordinates)} target="_blank" rel="noreferrer">Open reported point in map ↗</a>
                {r.category === 'BLOCKED_ENTRANCE' && (r.restrictedZoneId
                    ? <Link className="secondary" to={'/staff/restricted-zones?zoneId=' + r.restrictedZoneId}>View / edit restricted zone</Link>
                    : !['REJECTED','DUPLICATE'].includes(r.status) && <Link className="primary" to={'/staff/restricted-zones?reportId=' + r._id}>Take action — create restricted zone</Link>)}
            </div>}
            <form className="form-stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setError(null); try { await send('/staff/reports/' + r._id, 'PATCH', { status, priority, ...(assignedTo && assignedTo !== (r.assignedTo || '') ? { assignedTo } : {}), note }); setNote(''); reload(); } catch (err) { setError(err); } finally { setBusy(false); } }}>
                <div className="form-grid">
                    <Field label="Status"><select value={status} onChange={e => setStatus(e.target.value)}>{[r.status, ...(nextStatuses[r.status] || [])].map(s => <option key={s}>{s}</option>)}</select></Field>
                    <Field label="Priority"><select value={priority} onChange={e => setPriority(e.target.value)}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map(s => <option key={s}>{s}</option>)}</select></Field>
                    <Field label="Assigned officer"><select value={assignedTo} onChange={e => setAssigned(e.target.value)}><option value="">Choose officer</option>{r.assignedTo && !users.some(u => u._id === r.assignedTo) && <option value={r.assignedTo}>Current assigned officer</option>}{users.map(u => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Field>
                </div>
                <Field label="Resolution / update note"><input value={note} onChange={e => setNote(e.target.value)} minLength={3} maxLength={1000} required /></Field>
                <ErrorNote error={error} />
                <button className="primary" disabled={busy}>Save update</button>
            </form>
            <details><summary>Status history</summary>{r.history?.map((h, i) => <p key={i}>{fmtDate(h.at)} · {h.status} · {h.note}</p>)}</details>
        </article>
    );
}

export function Reports() {
    const [status, setStatus] = useState(''), [district, setDistrict] = useState(''), [page, setPage] = useState(1);
    const s = useLoad(() => api('/staff/reports?' + qs({ status, district, page, limit: 20 })), [status, district, page]);
    const {user} = useAuth();
    const [selectedReport, setSelectedReport] = useState(null);
    const users = useLoad(() => user.role === R.T ? Promise.resolve([user]) : get('/staff/users?active=true&limit=100'), [user.role,user._id]);
    return (
        <>
            <Title title="Citizen reports" subtitle="Select a reported entrance on the map to inspect evidence, update its status, or protect the entrance." />
            <div className="toolbar">
                <Field label="Filter status"><select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{statuses.map(s => <option key={s}>{s}</option>)}</select></Field>
                <Field label="District"><select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }}><option value="">All districts</option>{VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}</select></Field>
            </div>
            <State state={s}>
                {r => (
                    <div className="form-stack">
                        {r.data.some(x => x.coordinates) && <div className="inventory-map"><MapView records={r.data.filter(x => x.coordinates).map(x => ({ _id: x._id, name: label(x.category), entrance: x.coordinates, report: true }))} selected={selectedReport} onSelect={p => { setSelectedReport(p._id); requestAnimationFrame(() => document.getElementById('report-' + p._id)?.scrollIntoView({behavior:'smooth',block:'start'})); }} fit enableArcgis showRestrictedZones /></div>}
                        {r.data.map(x => <ReportRow key={x._id} r={x} users={(users.data || []).filter(u => [R.A,R.T,R.S].includes(u.role))} selected={selectedReport === x._id} reload={s.reload} />)}
                        {!r.data.length && <p className="empty">No reports.</p>}
                        <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                    </div>
                )}
            </State>
        </>
    );
}

function Bars({ title, rows = [], field = 'count' }) {
    const max = Math.max(1, ...rows.map(x => x[field] || 0));
    return (
        <section className="panel analytics-bars">
            <h2>{title}</h2>
            {rows.length ? rows.map(x => (
                <div key={String(x._id)}><span>{x._id || 'Unknown'}</span><div className="bar-track"><i style={{ width: 100 * (x[field] || 0) / max + '%' }} /></div><b>{x[field] || 0}</b></div>
            )) : <p className="muted">No data in this selection.</p>}
        </section>
    );
}

export function Analytics() {
    const [f, setF] = useState({ division: '', district: '', taluka: '', locality: '', vehicle: '', from: '', to: '' });
    const change = (k, v) => setF(x => ({ ...x, [k]: v }));
    const s = useLoad(() => get('/staff/analytics?' + qs({
        ...f,
        from: f.from ? new Date(f.from + 'T00:00:00+05:30').toISOString() : '',
        to: f.to ? new Date(f.to + 'T23:59:59+05:30').toISOString() : ''
    })), Object.values(f));

    function csv(d) {
        const keys = ['statuses', 'districts', 'talukas', 'ownerships', 'wards', 'localities', 'fees', 'complaints', 'events', 'demandByDistrict', 'surveyCoverage', 'demand', 'verificationTrend', 'reportTrend', 'topReports', 'qrByZone'];
        const rows = [
            'metric,label,value',
            ...keys.flatMap(k => (d[k] || []).flatMap(x => [
                [k, x._id, x.count],
                ...(x.capacity != null ? [[k + '_capacity', x._id, x.capacity]] : []),
                ...(x.mappedAreaSqMeters != null ? [[k + '_mapped_area_m2', x._id, x.mappedAreaSqMeters]] : [])
            ]).map(x => x.map(v => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""') + '"').join(',')))
        ];
        const u = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = u;
        a.download = 'parklane-vidarbha-analytics.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
    }

    return (
        <>
            <Title title="Vidarbha Parking Intelligence" subtitle="Registered capacity and regional activity — not live occupancy" />
            <section className="panel toolbar">
                <Field label="Division"><select value={f.division} onChange={e => change('division', e.target.value)}><option value="">All</option><option>Nagpur</option><option>Amravati</option></select></Field>
                <Field label="District"><select value={f.district} onChange={e => change('district', e.target.value)}><option value="">All districts</option>{VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}</select></Field>
                <Field label="Taluka"><input value={f.taluka} onChange={e => change('taluka', e.target.value)} /></Field>
                <Field label="Locality"><input value={f.locality} onChange={e => change('locality', e.target.value)} /></Field>
                <Field label="Vehicle"><select value={f.vehicle} onChange={e => change('vehicle', e.target.value)}><option value="">All</option><option>CAR</option><option>BIKE</option></select></Field>
                <Field label="From"><input type="date" value={f.from} onChange={e => change('from', e.target.value)} /></Field>
                <Field label="To"><input type="date" value={f.to} onChange={e => change('to', e.target.value)} /></Field>
            </section>
            <State state={s}>
                {d => (
                    <>
                        <div className="stat-grid mt-4">
                            {[
                                ['Published capacity', d.published[0]?.total || 0],
                                ['Known car capacity', d.published[0]?.car || 0],
                                ['Known bike capacity', d.published[0]?.bike || 0],
                                ['Verified Shop Owners', d.verifiedOwners || 0],
                                ['Registered businesses', d.registeredBusinesses || 0],
                                ['Active survey officers', d.officers],
                                ['Re-verification due', d.reverify[0]?.count || 0]
                            ].map(([k, v]) => <div className="panel stat" key={k}><span>{k}</span><strong>{v}</strong></div>)}
                        </div>
                        <div className="toolbar mt-3">
                            <button className="secondary" onClick={() => csv(d)}>Export CSV</button>
                            <button className="secondary" onClick={() => window.print()}>Print report</button>
                        </div>
                        <div className="analytics-grid">
                            <Bars title="District-wise parking distribution" rows={d.districts} />
                            <Bars title="District-wise permitted capacity" rows={d.districts} field="capacity" />
                            <Bars title="Government vs Business parking" rows={d.ownerships} />
                            <Bars title="Taluka distribution" rows={d.talukas} />
                            <Bars title="Verification status" rows={d.statuses} />
                            <Bars title="Survey area progress" rows={d.surveyCoverage} />
                            <Bars title="Search demand by district" rows={d.demandByDistrict} />
                            <Bars title="Locality capacity" rows={d.localities} field="capacity" />
                            <Bars title="Free vs paid" rows={d.fees} />
                            <Bars title="Citizen reports" rows={d.complaints} />
                            <Bars title="Recorded activities" rows={d.events} />
                            {d.demand?.length > 0 && (
                                <section className="panel">
                                    <h2>Search activity heat map</h2>
                                    <div className="inventory-map"><MapView demand={d.demand} fit showLegend={false} /></div>
                                    <p className="muted">Coarse 0.01° cells representing search queries, not occupancy.</p>
                                </section>
                            )}
                            <Bars title="Monthly verification activity" rows={d.verificationTrend} />
                            <Bars title="Monthly report submissions" rows={d.reportTrend} />
                            <Bars title="Frequently reported zones" rows={d.topReports} />
                            <Bars title="QR page loads by zone" rows={d.qrByZone} />
                        </div>
                    </>
                )}
            </State>
        </>
    );
}

export function RestrictionPanel({ p, reload, admin }) {
    const [kind, setKind] = useState('TEMPORARY'), [start, setStart] = useState(''), [end, setEnd] = useState(''), [reason, setReason] = useState(''), [vehicle, setVehicle] = useState(''), [due, setDue] = useState('');
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);
    async function run(fn) { setBusy(true); setError(null); try { await fn(); reload(); } catch (e) { setError(e); } finally { setBusy(false); } }
    return (
        <section className="panel mt-4 form-stack">
            <h2>Time-based controls</h2>
            {p.temporaryRestrictions?.map((r, i) => <p key={i}>{r.kind} · {fmtDate(r.startAt)} – {fmtDate(r.endAt)} · {r.reason}</p>)}
            {p.status === 'PUBLISHED' && (
                <>
                    <form className="form-stack" onSubmit={e => {
                        e.preventDefault();
                        run(() => send('/staff/parking/' + p._id + '/restrictions', 'POST', {
                            version: p.version, kind,
                            startAt: new Date(start + ':00+05:30').toISOString(),
                            endAt: new Date(end + ':00+05:30').toISOString(),
                            vehicleTypes: vehicle ? [vehicle] : [], reason
                        }));
                    }}>
                        <div className="form-grid">
                            <Field label="Closure type"><select value={kind} onChange={e => setKind(e.target.value)}><option>TEMPORARY</option><option>EMERGENCY</option></select></Field>
                            <Field label="Start (IST)"><input required type="datetime-local" value={start} onChange={e => setStart(e.target.value)} /></Field>
                            <Field label="End (IST)"><input required type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} /></Field>
                            <Field label="Applies to"><select value={vehicle} onChange={e => setVehicle(e.target.value)}><option value="">All vehicles</option><option>CAR</option><option>BIKE</option></select></Field>
                        </div>
                        <Field label="Closure reason"><input required minLength={3} value={reason} onChange={e => setReason(e.target.value)} /></Field>
                        <button className="danger" disabled={busy}>Add closure</button>
                    </form>
                    {admin && (
                        <form className="toolbar" onSubmit={e => { e.preventDefault(); run(() => send('/staff/parking/' + p._id + '/reverify', 'PATCH', { version: p.version, reverifyAt: new Date(due + 'T00:00:00+05:30').toISOString() })); }}>
                            <Field label="Re-verification due"><input type="date" required value={due} onChange={e => setDue(e.target.value)} /></Field>
                            <button className="secondary" disabled={busy}>Schedule</button>
                            <small>Current: {fmtDate(p.reverifyAt)}</small>
                        </form>
                    )}
                </>
            )}
            <ErrorNote error={error} />
        </section>
    );
}

export function QRPanel({ p }) {
    const [svg, setSvg] = useState(''), [error, setError] = useState(null);
    const url = p.parkingCode ? `${(import.meta.env.VITE_PUBLIC_URL || window.location.origin).replace(/\/$/, '')}/p/${p.parkingCode}` : null;
    useEffect(() => {
        let live = true;
        if (url) import('qrcode').then(m => m.default.toString(url, { type: 'svg', margin: 2 })).then(x => live && setSvg(x)).catch(e => live && setError(e));
        return () => { live = false; };
    }, [url]);
    function download(data, name) { const a = document.createElement('a'); a.href = data; a.download = name; a.click(); }
    return url ? (
        <section className="panel mt-4 form-stack">
            <h2>Permanent parking identification</h2>
            <div className="signboard">
                <h2>ParkLane · {p.ownershipType === 'BUSINESS' ? 'Registered Business Parking' : 'Official Parking'}</h2>
                <strong>{p.name}</strong>
                <p>{p.parkingCode}</p>
                {svg && <img alt="Parking QR code" width="180" height="180" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} />}
                <p>{p.vehicleTypes?.join(' / ')} · {p.fee?.type === 'FREE' ? 'Free' : p.fee?.amount == null ? 'Paid — amount unspecified' : `₹${p.fee.amount}/${p.fee.unit}`}</p>
                <small>Scan for current regulations. Vacancy not tracked.</small>
            </div>
            <div className="toolbar">
                <button className="secondary" disabled={!svg} onClick={() => download('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), p.parkingCode + '.svg')}>SVG</button>
                <button className="secondary" onClick={async () => { try { const m = await import('qrcode'); download(await m.default.toDataURL(url, { width: 600 }), p.parkingCode + '.png'); } catch (e) { setError(e); } }}>PNG</button>
                <button className="secondary" onClick={() => { document.body.dataset.print = 'signboard'; try { window.print(); } finally { delete document.body.dataset.print; } }}>Print</button>
                <a href={url} target="_blank" rel="noreferrer">Open public code</a>
            </div>
            <ErrorNote error={error} />
        </section>
    ) : null;
}

export function CodePage() {
    const { code } = useParams();
    const s = useLoad(() => get('/public/code/' + code), [code]);
    return (
        <main className="public-detail">
            <Title title="Parking identification" />
            <State state={s}>
                {p => (
                    <div className="panel">
                        <h2>{p.name}</h2>
                        <p>{p.parkingCode}</p>
                        {p.status === 'PUBLISHED' ? <Navigate replace to={'/parking/' + p._id} /> : <p className="error">This parking is not currently published or permitted. Do not navigate here.</p>}
                    </div>
                )}
            </State>
            <Link to="/">Return to finder</Link>
        </main>
    );
}
