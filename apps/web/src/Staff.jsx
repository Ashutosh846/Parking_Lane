import { CaptureInput, CaptureDate, captureDatePayload } from './Capture';
import { prepareImage } from './prepare-image';
import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { get, api, send, qs, uploadImage, mediaUrl } from './api';
import { useAuth } from './Auth';
import { useParkingSurvey, SurveyMeasurement } from './ParkingSurvey';
import { MapView, MapEditor } from './Map';
import { RestrictionPanel, QRPanel } from './Extensions';
import { ParkingInfo, Panorama } from './Public';
import {
    ErrorNote, Field, Title, State, Status, PageNav, useLoad, fmtDate,
    R, statusLabel, statuses, VIDARBHA_DISTRICTS, useToast
} from './ui';

export function Dashboard() {
    const { user } = useAuth();
    const state = useLoad(() => get('/staff/dashboard'));
    return (
        <>
            <Title title="Overview" subtitle="Vidarbha parking directory status — not live occupancy" />
            <State state={state}>
                {d => (
                    <>
                        <div className="stat-grid overview-metrics">
                            <div className="panel stat"><span>Total records in scope</span><strong>{Object.values(d.counts).reduce((a, b) => a + b, 0)}</strong></div>
                            {[R.A, R.T].includes(user.role)
                                ? <Link className="panel stat" to="/staff/reviews"><span>Pending verification</span><strong>{(d.counts.SUBMITTED || 0) + (d.counts.UNDER_REVIEW || 0)}</strong></Link>
                                : <div className="panel stat"><span>Pending verification</span><strong>{(d.counts.SUBMITTED || 0) + (d.counts.UNDER_REVIEW || 0)}</strong></div>}
                            <Link className="panel stat" to="/staff/parking?status=PUBLISHED"><span>Published parking</span><strong>{d.counts.PUBLISHED || 0}</strong></Link>
                            <Link className="panel stat" to={[R.A, R.T].includes(user.role) ? '/staff/reviews' : '/staff/parking?status=PUBLISHED'}><span>Safety flags</span><strong>{d.flagged || 0}</strong></Link>
                        </div>
                        {user.role === R.A && <section className="panel admin-actions"><h2>Quick actions</h2><div className="toolbar mt-2"><Link className="primary" to="/staff/reviews">Review parking requests</Link><Link className="secondary" to="/staff/owners?add=1">Add shop owner</Link><Link className="secondary" to="/staff/owners">Manage shop owners</Link><Link className="secondary" to="/staff/analytics">Analytics</Link><Link className="secondary" to="/staff/revisions">Revisions</Link><Link className="secondary" to="/staff/reports">Citizen reports</Link></div></section>}
                        <section className="panel dashboard-section"><h2>Parking workflow</h2><div className="stat-grid mt-3 workflow-metrics">
                            {statuses.map(s => <Link className="panel stat" to={'/staff/parking?status=' + s} key={s}><Status value={s} /><strong>{d.counts[s]}</strong></Link>)}
                        </div></section>
                        <section className="panel dashboard-section"><h2>Capacity &amp; operations</h2><div className="stat-grid mt-3 workflow-metrics">
                            {[
                                ['Published permitted capacity', d.capacity.total],
                                ['Known car capacity', d.capacity.car],
                                ['Known bike capacity', d.capacity.bike],
                                ['Unsplit legacy capacity records', d.capacity.unknownSplit],
                                ...(user.role === R.A ? [
                                    ['Active survey officers', d.activeSurveyOfficers],
                                    ['Pending Shop Owners', d.pendingOwners || 0],
                                    ['Pending revisions', d.pendingRevisions || 0],
                                    ['Pending citizen reports', d.pendingReports],
                                    ['Re-verification due', d.reverificationDue]
                                ] : [])
                            ].map(([k, v]) => <div className="panel stat" key={k}><span>{k}</span><strong>{v}</strong></div>)}
                        </div></section>
                    </>
                )}
            </State>
        </>
    );
}

export function ParkingList({ reviews = false }) {
    const { user } = useAuth(), nav = useNavigate(), loc = useLocation();
    const [q, setQ] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(new URLSearchParams(loc.search).get('status') || '');
    const [vehicle, setVehicle] = useState(''), [areaId, setArea] = useState(''), [district, setDistrict] = useState(''), [ownershipType, setOwnershipType] = useState('');
    const [page, setPage] = useState(1), [view, setView] = useState('list');

    const areas = useLoad(() => get('/staff/areas?limit=100'));
    const state = useLoad(() => api((reviews ? '/staff/reviews' : '/staff/parking') + '?' + qs({
        page, limit: 20, areaId, district, ownershipType,
        ...(!reviews ? { q: search, status, vehicle } : { status })
    })), [page, areaId, district, ownershipType, search, status, vehicle, reviews]);

    const route = p => (reviews ? '/staff/reviews/' : '/staff/parking/') + p._id;

    return (
        <>
            <Title
                title={reviews ? 'Review queue' : 'Parking areas'}
                subtitle={reviews ? 'Submitted government & business records and unresolved safety flags' : 'Manage and inspect registered parking areas across Vidarbha'}
                action={!reviews && [R.A, R.S].includes(user.role) && <Link className="primary" to="/staff/parking/new">+ Add parking</Link>}
            />
            <section className="panel">
                <div className="toolbar">
                    {!reviews && (
                        <>
                            <form className="search-form" onSubmit={e => { e.preventDefault(); setSearch(q); setPage(1); }}>
                                <input aria-label="Search parking" placeholder="Search name, locality, or lane" value={q} onChange={e => setQ(e.target.value)} />
                                <button className="secondary">Search</button>
                            </form>
                            <Field label="Status"><select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></Field>
                            <Field label="Vehicle"><select value={vehicle} onChange={e => { setVehicle(e.target.value); setPage(1); }}><option value="">All vehicles</option><option value="CAR">Car</option><option value="BIKE">Bike</option><option value="BOTH">Both</option></select></Field>
                        </>
                    )}
                    {reviews && (
                        <Field label="Review status">
                            <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
                                <option value="">Pending / flagged</option>
                                {['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'RETURNED', 'REJECTED', 'SUSPENDED'].map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                            </select>
                        </Field>
                    )}
                    <Field label="District">
                        <select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }}>
                            <option value="">All districts</option>
                            {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                        </select>
                    </Field>
                    <Field label="Ownership">
                        <select value={ownershipType} onChange={e => { setOwnershipType(e.target.value); setPage(1); }}>
                            <option value="">All</option>
                            <option value="GOVERNMENT">Government</option>
                            <option value="BUSINESS">Business</option>
                        </select>
                    </Field>
                    <Field label="Area">
                        <select value={areaId} onChange={e => { setArea(e.target.value); setPage(1); }}>
                            <option value="">All areas</option>
                            {areas.data?.map(a => <option key={a._id} value={a._id}>{a.name}</option>)}
                        </select>
                    </Field>
                    <button className="secondary" onClick={() => setView(v => v === 'map' ? 'list' : 'map')}>{view === 'map' ? 'List view' : 'Map view'}</button>
                </div>

                <State state={state}>
                    {r => (
                        <>
                            {view === 'map' && <div className="inventory-map"><MapView records={r.data} fit onSelect={p => nav(route(p))} /></div>}
                            <div className="table-wrap">
                                <table>
                                    <thead><tr><th>Parking name / address</th><th>District</th><th>Type</th><th>Capacity</th><th>Status</th><th>Updated</th><th></th></tr></thead>
                                    <tbody>
                                        {r.data.map(p => (
                                            <tr key={p._id}>
                                                <td>
                                                    <Link className="table-link" to={route(p)}>{p.name || 'Untitled draft'}</Link>
                                                    <small>{p.address}</small>
                                                    {p.isDemo && <span className="demo">DEMO</span>}
                                                </td>
                                                <td>{[p.taluka, p.district].filter(Boolean).join(', ') || '—'}</td>
                                                <td>{p.ownershipType === 'BUSINESS' ? 'Business' : 'Government'}</td>
                                                <td>{p.capacity?.total ?? '—'}</td>
                                                <td><Status value={p.status} />{p.safetyFlag?.active && <div className="error text-xs">Safety flag</div>}</td>
                                                <td>{fmtDate(p.updatedAt)}</td>
                                                <td><Link className="secondary" to={route(p)}>Open</Link></td>
                                            </tr>
                                        ))}
                                        {!r.data.length && <tr><td colSpan={7} className="empty">No matching records</td></tr>}
                                    </tbody>
                                </table>
                            </div>
                            <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                        </>
                    )}
                </State>
            </section>
        </>
    );
}

export function RevisionsQueue() {
    const { user } = useAuth();
    const toast = useToast();
    const [status, setStatus] = useState(''), [page, setPage] = useState(1), [reasonMap, setReasonMap] = useState({}), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    const state = useLoad(() => api('/staff/revisions?' + qs({ status, page, limit: 20 })), [status, page]);

    async function act(revId, action) {
        setBusy(true);
        setError(null);
        try {
            await send(`/staff/revisions/${revId}/${action}`, 'POST', { reason: reasonMap[revId] || '' });
            toast(`Revision ${action} completed`, 'success');
            state.reload();
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <>
            <Title title="Parking Revisions" subtitle="Verify and publish material updates requested by Shop Owners" />
            <ErrorNote error={error} />
            <section className="panel toolbar">
                <Field label="Status">
                    <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
                        <option value="">All</option>
                        {['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'RETURNED', 'REJECTED'].map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                </Field>
            </section>
            <State state={state}>
                {r => (
                    <div className="form-stack">
                        {r.data.map(rev => (
                            <article className="panel form-stack" key={rev._id}>
                                <div className="flex justify-between items-center flex-wrap gap-2">
                                    <div><b>{rev.parking?.name || rev.parkingId}</b> <small className="muted">Revision #{rev.revisionNumber} · {rev.parking?.district}</small></div>
                                    <Status value={rev.status} />
                                </div>
                                <pre>{JSON.stringify(rev.proposedChanges, null, 2)}</pre>
                                <Field label="Comments / reason"><input value={reasonMap[rev._id] || ''} onChange={e => setReasonMap({ ...reasonMap, [rev._id]: e.target.value })} /></Field>
                                <div className="flex gap-2 flex-wrap">
                                    {user.role === R.T && rev.status === 'SUBMITTED' && <button className="secondary" disabled={busy} onClick={() => act(rev._id, 'review')}>Start Review</button>}
                                    {user.role === R.T && rev.status === 'UNDER_REVIEW' && <button className="primary" disabled={busy} onClick={() => act(rev._id, 'approve')}>Approve</button>}
                                    {user.role === R.T && ['SUBMITTED', 'UNDER_REVIEW'].includes(rev.status) && <button className="danger" disabled={busy} onClick={() => act(rev._id, 'return')}>Return</button>}
                                    {user.role === R.T && ['SUBMITTED', 'UNDER_REVIEW'].includes(rev.status) && <button className="danger" disabled={busy} onClick={() => act(rev._id, 'reject')}>Reject</button>}
                                    {user.role === R.A && rev.status === 'APPROVED' && <button className="primary" disabled={busy} onClick={() => act(rev._id, 'publish')}>Publish Revision</button>}
                                </div>
                            </article>
                        ))}
                        {!r.data.length && <p className="empty">No revisions found.</p>}
                        <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                    </div>
                )}
            </State>
        </>
    );
}

function HotspotEditor({ initial, onSave }) {
    const [rows, setRows] = useState(initial.map(({ kind, label, pitch, yaw }) => ({ kind, label, pitch, yaw })));
    function edit(i, k, v) { setRows(r => r.map((h, j) => i === j ? { ...h, [k]: v } : h)); }
    return (
        <details>
            <summary>Edit panorama hotspots</summary>
            <form className="form-stack" onSubmit={e => { e.preventDefault(); onSave(rows.map(h => ({ ...h, pitch: Number(h.pitch), yaw: Number(h.yaw) }))); }}>
                {rows.map((h, i) => (
                    <div className="window-editor" key={i}>
                        <Field label="Type"><select value={h.kind} onChange={e => edit(i, 'kind', e.target.value)}>{['ENTRANCE', 'EXIT', 'LANDMARK'].map(k => <option key={k}>{k}</option>)}</select></Field>
                        <Field label="Label"><input required maxLength={100} value={h.label} onChange={e => edit(i, 'label', e.target.value)} /></Field>
                        <Field label="Pitch (−90 to 90°)"><input required type="number" min="-90" max="90" step="0.1" value={h.pitch} onChange={e => edit(i, 'pitch', e.target.value)} /></Field>
                        <Field label="Yaw (−180 to 180°)"><input required type="number" min="-180" max="180" step="0.1" value={h.yaw} onChange={e => edit(i, 'yaw', e.target.value)} /></Field>
                        <button type="button" className="danger" onClick={() => setRows(r => r.filter((_, j) => i !== j))}>Remove hotspot</button>
                    </div>
                ))}
                <button type="button" className="secondary" disabled={rows.length >= 20} onClick={() => setRows(r => [...r, { kind: 'ENTRANCE', label: '', pitch: 0, yaw: 0 }])}>Add hotspot</button>
                <button className="primary">Save hotspots</button>
            </form>
        </details>
    );
}

function MediaItem({ m, id, onDelete, canEdit, onComplete, onHotspots }) {
    const state = useLoad(() => m.status === 'READY' ? get(`/staff/parking/${id}/media/${m._id}`) : Promise.resolve(null), [id, m._id, m.status]);
    return (
        <article className="media-item">
            <div className="flex flex-wrap justify-between gap-2"><b>{m.kind === 'PHOTO' ? 'Photo' : '360° panorama'}</b><Status value={m.status} /></div>
            {m.status === 'READY' && <State state={state}>{asset => asset?.url ? (m.kind === 'PANORAMA_360' ? <Panorama url={mediaUrl(asset.url)} hotspots={asset.hotspots} /> : <img className="parking-photo" src={mediaUrl(asset.url)} alt="Parking survey" />) : <p className="notice">Legacy storage asset.</p>}</State>}
            {canEdit && m.kind === 'PANORAMA_360' && m.status === 'READY' && <HotspotEditor key={JSON.stringify(m.hotspots)} initial={m.hotspots || []} onSave={onHotspots} />}
            {canEdit && <div className="form-stack">{['PENDING', 'FAILED'].includes(m.status) && m.storageProvider === 'cloudinary' && <Field label="Retry: select the original image"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const file = e.target.files[0]; if (file) onComplete(m, file); e.target.value = ''; }} /></Field>}<button className="danger" onClick={onDelete}>Remove</button></div>}
        </article>
    );
}

export function MediaManager({ p, reload, canEdit }) {
    const [file, setFile] = useState(null), [kind, setKind] = useState('PHOTO'), [busy, setBusy] = useState(false), [error, setError] = useState(null);
    const [capturedAt, setCapturedAt] = useState('');
    const endpoint = `/staff/parking/${p._id}/media`;
    async function perform(fn) { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); reload(); } }
    async function upload(e) {
        e.preventDefault();
        const form = e.currentTarget;
        if (!file) return;
        await perform(async () => {
            const selected = await prepareImage(file, kind);
            const result = await send(endpoint, 'POST', { kind, mimeType: selected.type, sizeBytes: selected.size, version: p.version, ...captureDatePayload(capturedAt) });
            await uploadImage(`${endpoint}/${result.media._id}/complete`, selected, result.version);
            setFile(null); setCapturedAt('');
            form.reset();
        });
    }
    return (
        <section className="panel">
            <h2>Survey media</h2>
            <p className="muted">Cloudinary storage · JPEG, PNG or WebP. Avoid faces and vehicle plates.</p>
            <ErrorNote error={error} />
            {canEdit && (
                <form className="toolbar mt-3" onSubmit={upload}>
                    <Field label="Media type"><select value={kind} onChange={e => { setKind(e.target.value); setFile(null); }}><option value="PHOTO">Photo</option><option value="PANORAMA_360">360° panorama</option></select></Field>
                    <CaptureInput kind={kind} file={file} onFile={setFile} />
                    <CaptureDate value={capturedAt} onChange={setCapturedAt} />
                    <button className="primary" disabled={!file || busy}>{busy ? 'Processing…' : 'Upload image'}</button>
                </form>
            )}
            <div className="media-grid">
                {p.media?.map(m => (
                    <MediaItem
                        key={m._id} m={m} id={p._id} canEdit={canEdit && !busy}
                        onDelete={() => confirm('Remove this image?') && perform(async () => { const r = await send(`${endpoint}/${m._id}`, 'DELETE', undefined, { 'If-Match': String(p.version) }); if (r.cleanupPending) throw Error('Cleanup pending'); })}
                        onHotspots={hotspots => perform(() => send(`${endpoint}/${m._id}/hotspots`, 'PATCH', { version: p.version, hotspots }))}
                        onComplete={(item, f) => perform(async () => { const prepared = await prepareImage(f, item.kind); return uploadImage(`${endpoint}/${item._id}/complete`, prepared, p.version); })}
                    />
                ))}
            </div>
            {!p.media?.length && <p className="muted">No media uploaded.</p>}
        </section>
    );
}

const actionNames = { submit: 'Submit for verification', approve: 'Approve', return: 'Return for correction', review: 'Start review', reject: 'Reject survey', suspend: 'Emergency suspension', publish: 'Publish parking', flag: 'Flag unsafe parking', deactivate: 'Deactivate', reopen: 'Reopen as draft' };

export function ParkingDetail() {
    const nav = useNavigate(), { user } = useAuth(), { id } = useParams();
    const loc = useLocation(), toast = useToast();
    const inReviewQueue = loc.pathname.startsWith('/staff/reviews/');
    const state = useLoad(() => get('/staff/parking/' + id), [id]);
    const history = useLoad(() => get('/staff/parking/' + id + '/history'), [id]);
    const [act, setAct] = useState(''), [reason, setReason] = useState(''), [overlap, setOverlap] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(null);

    function reload() { state.reload(); history.reload(); }

    async function action(e, p) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const updated = await send(`/staff/parking/${id}/${act}`, 'POST', { version: p.version, reason, overlapAcknowledged: overlap });
            if (act === 'submit' && updated.status === 'APPROVED') toast('Parking automatically approved. You can now publish it.', 'success');
            else if (act === 'approve') toast('Parking approved.', 'success');
            else if (act === 'publish') toast('Parking published.', 'success');
            setAct(''); setReason(''); setOverlap(false);
            if (act === 'return' && (inReviewQueue || user.role === R.T)) nav('/staff/reviews');
            else reload();
        } catch (err) {
            setError(err);
            if (err.code === 'STALE_VERSION') reload();
        } finally {
            setBusy(false);
        }
    }

    const p = state.data;
    const ownPending = p?.autoApprovalEligible && ['SUBMITTED', 'UNDER_REVIEW'].includes(p.status);
    const actionLabel = a => a === 'submit' && p?.autoApprovalEligible
        ? 'Submit & auto-approve'
        : a === 'publish' && ownPending ? 'Publish parking (auto-approve)' : actionNames[a];
    return (
        <>
            <Link className="text-brand" to={inReviewQueue || user.role === R.T ? '/staff/reviews' : '/staff/parking'}>← Back to records</Link>
            {state.error ? <ErrorNote error={state.error} /> : !p ? <p>Loading…</p> : (
                <>
                    <Title
                        title={p.name || 'Untitled draft'}
                        subtitle={`Record version ${p.version} · ${p.ownershipType === 'BUSINESS' ? 'Business-managed' : 'Government-managed'}`}
                        action={<div className="flex gap-2"><Status value={p.status} />{p.canEdit && p.ownershipType !== 'BUSINESS' && <Link className="secondary" to={'/staff/parking/' + id + '/edit'}>Edit draft</Link>}</div>}
                    />
                    {p.safetyFlag?.active && <div className="error">Safety flag: {p.safetyFlag.reason}</div>}
                    {p.business && (
                        <div className="notice mb-3">
                            Associated Business: <b>{p.business.name}</b> ({statusLabel(p.business.category)}) · Verification: <Status value={p.business.verificationStatus} /> · {p.business.district}
                        </div>
                    )}
                    <div className="detail-grid">
                        <section className="panel">
                            <ParkingInfo p={{ ...p, businessName: p.business?.name, media: [] }} internal />
                            <div className="facts">
                                <div><span>Lane</span><b>{p.lane || '—'}</b></div>
                                <div><span>Survey date</span><b>{fmtDate(p.surveyDate)}</b></div>
                                <div><span>Road access confirmed</span><b>{p.roadAccessConfirmed ? 'Yes' : 'No'}</b></div>
                                <div><span>Landmark</span><b>{p.landmark || '—'}</b></div>
                            </div>
                        </section>
                        <MapView records={[p]} fit />
                    </div>

                    <div className="mt-4">
                        {p.canEdit && p.ownershipType !== 'BUSINESS' && <h2>Step 5 · Survey evidence</h2>}
                        <MediaManager p={p} canEdit={p.canEdit && p.ownershipType !== 'BUSINESS' && !state.loading} reload={reload} />
                    </div>

                    <section className="panel mt-4">
                        <h2>{p.canEdit ? 'Step 6 · Review and submit' : 'Workflow actions'}</h2>
                        {p.autoApprovalEligible && p.canEdit && <p className="muted">Your government parking is approved automatically after successful submission. Publish it when ready.</p>}
                        {ownPending && <p className="muted">This parking was created by you. Publishing will automatically approve it first.</p>}
                        {p.status === 'APPROVED' && user.role === R.A && <p className="muted">Approved. Publish this parking to make it visible on the public map.</p>}
                        <div className="flex flex-wrap gap-2 my-3">
                            {p.allowedActions.filter(a => actionNames[a]).map(a => (
                                <button disabled={state.loading} key={a} className={['flag', 'deactivate', 'return', 'reject'].includes(a) ? 'danger' : 'primary'} onClick={() => { setAct(a); setReason(''); setError(null); setOverlap(false); }}>
                                    {actionLabel(a)}
                                </button>
                            ))}
                            {!p.allowedActions.length && <p className="muted">No actions available for your role and record status.</p>}
                        </div>
                        {act && (
                            <form className="action-dialog" onSubmit={e => action(e, p)}>
                                <h3>Confirm: {actionLabel(act)}</h3>
                                <ErrorNote error={error} />
                                <Field label={['return', 'reject', 'suspend', 'flag', 'deactivate', 'reopen'].includes(act) ? 'Reason (required)' : 'Note (optional)'}>
                                    <textarea value={reason} required={['return', 'reject', 'suspend', 'flag', 'deactivate', 'reopen'].includes(act)} onChange={e => setReason(e.target.value)} />
                                </Field>
                                {act === 'submit' && error?.code === 'OVERLAP_WARNING' && (
                                    <label className="check"><input type="checkbox" checked={overlap} onChange={e => setOverlap(e.target.checked)} /> I reviewed the overlap and confirmed it is not a duplicate.</label>
                                )}
                                <div className="flex gap-2">
                                    <button className="primary" disabled={busy || state.loading}>{busy ? 'Saving…' : 'Confirm'}</button>
                                    <button type="button" className="secondary" onClick={() => setAct('')}>Cancel</button>
                                </div>
                            </form>
                        )}
                    </section>

                    {[R.A, R.T].includes(user.role) && <RestrictionPanel p={p} reload={reload} admin={user.role === R.A} />}
                    {user.role === R.A && !p.isDemo && p.parkingCode && <QRPanel p={p} />}

                    <section className="panel mt-4">
                        <h2>Review history</h2>
                        <State state={history}>
                            {h => (
                                <>
                                    <div className="timeline">
                                        {h.reviews.map(x => (
                                            <article key={x._id}>
                                                <b>{statusLabel(x.action)}</b> <small>{fmtDate(x.createdAt)}</small>
                                                <p>{x.fromStatus} → {x.toStatus} · v{x.recordVersion}</p>
                                                {x.reason && <p>{x.reason}</p>}
                                            </article>
                                        ))}
                                        {!h.reviews.length && <p className="muted">No review actions in your scope.</p>}
                                    </div>
                                    <h3>Audit actions</h3>
                                    {h.auditLogs.map(x => <p key={x._id} className="muted text-sm">{fmtDate(x.createdAt)} · {x.action} · {statusLabel(x.actorRole)}</p>)}
                                </>
                            )}
                        </State>
                    </section>
                </>
            )}
        </>
    );
}

function initial(p) {
    return {
        areaId: p?.areaId || '', name: p?.name || '', lane: p?.lane || '', landmark: p?.landmark || '', address: p?.address || '',
        division: p?.division || 'Nagpur', district: p?.district || 'Nagpur', taluka: p?.taluka || '', city: p?.city || '',
        vehicleTypes: p?.vehicleTypes || ['CAR'], capacity: p?.capacity?.total ?? '', feeType: p?.fee?.type || 'FREE',
        amount: p?.fee?.amount ?? '', unit: p?.fee?.unit || 'ENTRY', timingMode: p?.timing?.mode || 'ALL_DAY',
        windows: p?.timing?.windows || [], restrictions: p?.restrictions || '',
        surveyDate: (p?.surveyDate ? new Date(p.surveyDate) : new Date()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }),
        entrance: p?.entrance, exit: p?.exit, ward: p?.ward || '', locality: p?.locality || '',
        roadWidthMeters: p?.roadWidthMeters ?? '', usableWidthMeters: p?.usableWidthMeters ?? '', maxDurationMinutes: p?.maxDurationMinutes ?? '',
        car: p?.capacity?.car ?? '', bike: p?.capacity?.bike ?? '', accessible: p?.capacity?.accessible ?? '',
        specialSchedules: p?.specialSchedules || [], boundary: p?.boundary, roadAccessConfirmed: p?.roadAccessConfirmed || false
    };
}

function SurveyForm({ p, areas }) {
    const [f, set] = useState(() => initial(p)), [error, setError] = useState(null), [busy, setBusy] = useState(false), nav = useNavigate();
    const [step, setStep] = useState(0);
    const saved = useRef(false);
    useEffect(() => {
        const fn = e => { if (!saved.current) { e.preventDefault(); e.returnValue = ''; } };
        window.addEventListener('beforeunload', fn);
        return () => window.removeEventListener('beforeunload', fn);
    }, []);

    const change = (k, v) => set(s => ({ ...s, [k]: v }));
    function field(k, l, props = {}) { return <Field label={l}><input value={f[k]} onChange={e => change(k, e.target.value)} {...props} /></Field>; }
    const talukasState = useLoad(() => f.district ? get('/public/talukas?' + qs({ district: f.district })) : Promise.resolve([]), [f.district]);
    const distCenter = VIDARBHA_DISTRICTS.find(d => d.name === f.district)?.center;
    const survey = useParkingSurvey(f, set, areas);
    function next() {
        if (step === 0 && (!survey.measurement.area || !f.entrance)) {
            setError(Error('Draw the parking boundary and set its entrance before continuing.')); return;
        }
        if (step === 1 && !f.areaId) { setError(Error('Select the survey area containing your parking.')); return; }
        setError(null); setStep(x => Math.min(3,x+1));
    }

    async function save(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            if (!f.areaId) throw Error('Select a survey area in Location details (step 2)');
            const dObj = VIDARBHA_DISTRICTS.find(d => d.name === f.district);
            const b = {
                areaId: f.areaId, name: f.name, lane: f.lane, landmark: f.landmark, address: f.address,
                division: dObj?.division || f.division, district: f.district, taluka: f.taluka, city: f.city,
                vehicleTypes: f.vehicleTypes,
                capacity: f.capacity !== '' ? { total: Number(f.capacity), ...(f.car !== '' ? { car: Number(f.car) } : {}), ...(f.bike !== '' ? { bike: Number(f.bike) } : {}), ...(f.accessible !== '' ? { accessible: Number(f.accessible) } : {}) } : null,
                fee: { type: f.feeType, ...(f.feeType === 'PAID' && f.amount !== '' ? { amount: Number(f.amount), unit: f.unit } : {}) },
                timing: { mode: f.timingMode, windows: f.timingMode === 'SCHEDULED' ? f.windows : [] },
                restrictions: f.restrictions,
                surveyDate: f.surveyDate ? new Date(f.surveyDate + 'T00:00:00+05:30').toISOString() : null,
                entrance: f.entrance || null, exit: f.exit || null, ward: f.ward, locality: f.locality,
                roadWidthMeters: f.roadWidthMeters === '' ? null : Number(f.roadWidthMeters),
                usableWidthMeters: f.usableWidthMeters === '' ? null : Number(f.usableWidthMeters),
                maxDurationMinutes: f.maxDurationMinutes === '' ? null : Number(f.maxDurationMinutes),
                specialSchedules: f.specialSchedules.map(({ _id, ...w }) => w),
                boundary: f.boundary || null, roadAccessConfirmed: f.roadAccessConfirmed
            };
            const result = await send(p ? '/staff/parking/' + p._id : '/staff/parking', p ? 'PATCH' : 'POST', p ? { ...b, version: p.version } : b);
            saved.current = true;
            nav('/staff/parking/' + result._id);
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <form className="form-stack survey-wizard" onSubmit={e => { if (step < 3) { e.preventDefault(); next(); } else save(e); }}>
            <div className="panel">
                <div className="survey-steps">{['Map & measurements', 'Location details', 'Capacity & fees', 'Timings'].map((l, i) => <span key={l} className={i === step ? 'current' : i < step ? 'done' : ''}>{i + 1}. {l}</span>)}</div>
                <progress value={step + 1} max="4" aria-label="Survey progress" />
                <p className="muted">Step {step + 1} of 4 · Media and submission follow after saving the draft.</p>
            </div>
            <ErrorNote error={error} />

            {step === 0 && <section className="panel">
                <h2>Draw parking &amp; measure area</h2>
                <p className="muted mb-3">Use My location or pan to the parking site. Draw the boundary, then set the entrance. The area and address are calculated from your drawing.</p>
                <MapEditor enableArcgis boundary={f.boundary} showRestrictedZones entrance={f.entrance} exit={f.exit} initialCenter={distCenter} areaBoundary={areas.find(a => a._id === f.areaId)?.boundary} onChange={survey.changeGeometry} />
                <div className="muted text-sm">{f.boundary?.coordinates?.length || 0} polygons · Entrance: {f.entrance?.coordinates?.map(v => v.toFixed(6)).join(', ') || 'not set'}</div>
                <SurveyMeasurement survey={survey} />
                <div className="form-grid mt-3">{field('roadWidthMeters', 'Road width (m)', { type: 'number', min: 0.1, step: 0.1 })}{field('usableWidthMeters', 'Usable parking width (m)', { type: 'number', min: 0.1, step: 0.1 })}</div>
                <label className="check mt-3"><input type="checkbox" checked={f.roadAccessConfirmed} onChange={e => change('roadAccessConfirmed', e.target.checked)} /> I have checked road access to the entrance on site.</label>
            </section>}

            <section className="panel" hidden={step !== 1}>
                <h2>Location details</h2>
                {survey.status && <p className="notice mb-3">{survey.status.message} Check the address and survey area before continuing.</p>}
                <div className="form-grid">
                    <Field label="Survey area *">
                        <select value={f.areaId} onChange={e => {
                            const area = areas.find(a => a._id === e.target.value);
                            set(s => ({ ...s, areaId: e.target.value, ...(area?.district ? { district: area.district, taluka: area.taluka || s.taluka } : {}) }));
                        }}>
                            <option value="">Select area</option>
                            {areas.filter(a => a.isActive).map(a => <option key={a._id} value={a._id}>{a.name} ({a.district || 'Area'})</option>)}
                        </select>
                    </Field>
                    <Field label="District *">
                        <select value={f.district} onChange={e => set(s => ({ ...s, district: e.target.value, taluka: '' }))}>
                            {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                        </select>
                    </Field>
                    <Field label="Taluka">
                        <select value={f.taluka} onChange={e => change('taluka', e.target.value)}>
                            <option value="">Select taluka</option>
                            {(talukasState.data || []).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                        </select>
                    </Field>
                    {field('city', 'City / Town / Village')}
                    {field('name', 'Parking name')}
                    {field('lane', 'Lane / galli')}
                    {field('ward', 'Ward (optional)')}
                    {field('locality', 'Locality')}
                    {field('landmark', 'Landmark')}
                    {field('address', 'Full address')}
                    {field('surveyDate', 'Survey date', { type: 'date' })}
                </div>
            </section>

            <section className="panel" hidden={step !== 2}>
                <h2>Capacity and fees</h2>
                <div className="form-grid">
                    <div><span className="field-label">Permitted vehicles</span>{['CAR', 'BIKE'].map(v => <label className="check" key={v}><input type="checkbox" checked={f.vehicleTypes.includes(v)} onChange={e => change('vehicleTypes', e.target.checked ? [...f.vehicleTypes, v] : f.vehicleTypes.filter(x => x !== v))} />{v === 'CAR' ? 'Car' : 'Two-wheeler'}</label>)}</div>
                    {field('capacity', 'Total permitted capacity', { type: 'number', min: 1, step: 1 })}
                    {field('car', 'Car capacity (optional)', { type: 'number', min: 0, step: 1 })}
                    {field('bike', 'Bike capacity (optional)', { type: 'number', min: 0, step: 1 })}
                    {field('accessible', 'Accessible spaces (optional)', { type: 'number', min: 0, step: 1 })}
                    {field('maxDurationMinutes', 'Maximum duration (minutes)', { type: 'number', min: 1, max: 10080, step: 1 })}
                    <Field label="Fee type"><select value={f.feeType} onChange={e => change('feeType', e.target.value)}><option value="FREE">Free</option><option value="PAID">Paid</option></select></Field>
                    {f.feeType === 'PAID' && <>{field('amount', 'Fee amount (₹, optional)', { type: 'number', min: 0, step: '0.01' })}<Field label="Fee unit"><select value={f.unit} onChange={e => change('unit', e.target.value)}>{['ENTRY', 'HOUR', 'DAY'].map(u => <option key={u}>{u}</option>)}</select></Field></>}
                </div>
            </section>

            <section className="panel" hidden={step !== 3}>
                <h2>Timings and restrictions</h2>
                <div className="form-grid"><Field label="Allowed timings (IST)"><select value={f.timingMode} onChange={e => change('timingMode', e.target.value)}><option value="ALL_DAY">All day</option><option value="SCHEDULED">Scheduled</option></select></Field></div>
                {f.timingMode === 'SCHEDULED' && (
                    <div className="form-stack my-3">
                        {f.windows.map((w, i) => {
                            const update = (k, v) => change('windows', f.windows.map((x, j) => i === j ? { ...x, [k]: v } : x));
                            return (
                                <div className="window-editor" key={i}>
                                    <div className="flex flex-wrap gap-2">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, j) => <label className="check" key={d}><input type="checkbox" checked={w.days.includes(j)} onChange={e => update('days', e.target.checked ? [...w.days, j] : w.days.filter(x => x !== j))} />{d}</label>)}</div>
                                    <div className="flex flex-wrap gap-2">
                                        <Field label="Start"><input type="time" value={w.start} onChange={e => update('start', e.target.value)} /></Field>
                                        <Field label="End"><input type="time" value={w.end} onChange={e => update('end', e.target.value)} /></Field>
                                        <Field label="Rule"><select value={w.permission || 'PERMITTED'} onChange={e => update('permission', e.target.value)}><option>PERMITTED</option><option>PROHIBITED</option></select></Field>
                                        <Field label="Vehicle"><select value={w.vehicleTypes?.[0] || ''} onChange={e => update('vehicleTypes', e.target.value ? [e.target.value] : [])}><option value="">All</option><option>CAR</option><option>BIKE</option></select></Field>
                                        <button type="button" className="danger" onClick={() => change('windows', f.windows.filter((x, j) => i !== j))}>Remove</button>
                                    </div>
                                </div>
                            );
                        })}
                        <button type="button" className="secondary" onClick={() => change('windows', [...f.windows, { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }])}>+ Add timing window</button>
                    </div>
                )}
                <h3>Special-date schedules</h3>
                {f.specialSchedules.map((w, i) => (
                    <div key={i} className="toolbar">
                        {['date', 'start', 'end'].map(k => <Field key={k} label={k}><input type={k === 'date' ? 'date' : 'time'} required value={w[k]} onChange={e => change('specialSchedules', f.specialSchedules.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x))} /></Field>)}
                        <Field label="Permission"><select value={w.permission} onChange={e => change('specialSchedules', f.specialSchedules.map((x, j) => j === i ? { ...x, permission: e.target.value } : x))}><option>PERMITTED</option><option>PROHIBITED</option></select></Field>
                        <button type="button" className="danger" onClick={() => change('specialSchedules', f.specialSchedules.filter((_, j) => j !== i))}>Remove</button>
                    </div>
                ))}
                <button type="button" className="secondary" onClick={() => change('specialSchedules', [...f.specialSchedules, { date: f.surveyDate, start: '08:00', end: '18:00', permission: 'PERMITTED' }])}>Add special date</button>
                <Field label="Parking rules and restrictions"><textarea value={f.restrictions} onChange={e => change('restrictions', e.target.value)} /></Field>
            </section>

            <div className="save-bar">
                <p className="muted">Save draft, attach media if needed, then submit from the detail page.</p>
                <div className="flex gap-2">
                    <button type="button" className="secondary" disabled={step === 0 || busy} onClick={() => setStep(x => x - 1)}>Back</button>
                    {step < 3
                        ? <button type="button" className="primary" onClick={next}>Next</button>
                        : <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft & continue'}</button>}
                </div>
            </div>
        </form>
    );
}

export function SurveyPage() {
    const { id } = useParams();
    const state = useLoad(async () => ({ areas: await get('/staff/areas?limit=100'), p: id ? await get('/staff/parking/' + id) : null }), [id]);
    return (
        <>
            <Title title={id ? 'Edit parking draft' : 'Register parking area'} subtitle="Physical survey and GIS registration across Vidarbha" />
            <State state={state}>
                {({ areas, p }) => p && !p.canEdit ? <p className="error">This record cannot be edited.</p> : <SurveyForm key={id || 'new'} p={p} areas={areas} />}
            </State>
        </>
    );
}
