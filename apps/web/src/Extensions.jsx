import React, { useState, useEffect } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { get, api, send, qs } from './api';
import { Title, Field, State, useLoad, ErrorNote, PageNav, Status, fmtDate, VIDARBHA_DISTRICTS } from './ui';
import { MapView } from './Map';

const categories = ['INCORRECT_INFORMATION', 'BLOCKED_ENTRANCE', 'CONSTRUCTION', 'UNAUTHORIZED_CHARGES', 'UNSAFE', 'INCORRECT_TIMINGS', 'INCORRECT_BOUNDARIES', 'NO_LONGER_PERMITTED', 'DAMAGED_SIGN', 'SUGGEST_LOCATION'];
const statuses = ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'RESOLVED', 'REJECTED', 'DUPLICATE'];
const label = s => s.replaceAll('_', ' ').toLowerCase().replace(/^./, x => x.toUpperCase());

export function ReportForm({ parkingId }) {
    const [category, setCategory] = useState(parkingId ? categories[0] : 'SUGGEST_LOCATION');
    const [description, setDescription] = useState('');
    const [contact, setContact] = useState('');
    const [consent, setConsent] = useState(false);
    const [gps, setGps] = useState(null);
    const [website, setWebsite] = useState('');
    const [file, setFile] = useState(null);
    const [uploadError, setUploadError] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [receipt, setReceipt] = useState(null);

    async function submit(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            if (file && file.size > 2 * 1024 * 1024) throw Error('Evidence must be 2 MB or smaller');
            const r = await send('/public/reports', 'POST', {
                parkingId, category, description,
                ...(gps ? { coordinates: gps } : {}),
                ...(contact && consent ? { contact, contactConsent: true } : {}),
                website
            });
            setReceipt(r);
            if (file) {
                try { await api('/public/reports/' + r.reference + '/evidence', { method: 'POST', binary: file, headers: { 'Content-Type': file.type } }); }
                catch (err) { setUploadError(err); }
            }
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <details className="panel mt-3">
            <summary>Report issue {parkingId ? '' : '/ suggest parking'}</summary>
            {receipt ? (
                <div role="status">
                    <p>Report submitted. Save your private tracking reference:</p>
                    <code className="break-all">{receipt.reference}</code>
                    {uploadError && (
                        <>
                            <ErrorNote error={uploadError} />
                            <p>The report was saved; the evidence was not.</p>
                            <button className="secondary" disabled={busy} onClick={async () => {
                                setBusy(true);
                                try { await api('/public/reports/' + receipt.reference + '/evidence', { method: 'POST', binary: file, headers: { 'Content-Type': file.type } }); setUploadError(null); }
                                catch (e) { setUploadError(e); }
                                finally { setBusy(false); }
                            }}>Retry evidence upload</button>
                        </>
                    )}
                    <Link className="secondary mt-2" to={'/report/' + receipt.reference}>Track report</Link>
                </div>
            ) : (
                <form className="form-stack mt-3" onSubmit={submit}>
                    <Field label="Category"><select value={category} onChange={e => setCategory(e.target.value)}>{(parkingId ? categories : ['SUGGEST_LOCATION']).map(c => <option key={c} value={c}>{label(c)}</option>)}</select></Field>
                    <Field label="Description"><textarea minLength={15} maxLength={1500} required value={description} onChange={e => setDescription(e.target.value)} /></Field>
                    <button type="button" className="secondary" onClick={() => navigator.geolocation?.getCurrentPosition(p => setGps({ type: 'Point', coordinates: [p.coords.longitude, p.coords.latitude] }), () => setError(Error('Location unavailable')))}>{gps ? 'GPS attached' : 'Attach GPS (optional)'}</button>
                    <Field label="Photo evidence (optional, up to 2 MB)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files[0] || null)} /></Field>
                    <Field label="Contact (optional)"><input value={contact} maxLength={150} onChange={e => setContact(e.target.value)} /></Field>
                    <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> I consent to use of my contact details for this report.</label>
                    <div hidden><input tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} /></div>
                    <p className="muted">Your report does not change official parking records. Do not include personal details in the description.</p>
                    <ErrorNote error={error} />
                    <button className="primary" disabled={busy || (!!contact && !consent)}>{busy ? 'Submitting…' : 'Submit report'}</button>
                </form>
            )}
        </details>
    );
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

function ReportRow({ r, users, reload }) {
    const [status, setStatus] = useState(r.status), [priority, setPriority] = useState(r.priority), [assignedTo, setAssigned] = useState(r.assignedTo || ''), [note, setNote] = useState('');
    const [evidence, setEvidence] = useState(null), [contact, setContact] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    return (
        <article className="panel form-stack">
            <div className="flex justify-between"><b>{label(r.category)} {r.district ? `· ${r.district}` : ''}</b><Status value={r.status} /></div>
            <small>{r.reference} · {fmtDate(r.createdAt)}</small>
            <p>{r.description}</p>
            {r.evidenceStatus === 'READY' && <button className="secondary" onClick={async () => { try { setEvidence((await get('/staff/reports/' + r._id + '/evidence')).image); } catch (e) { setError(e); } }}>View evidence</button>}
            {evidence && <img className="parking-photo" src={evidence} alt="Citizen report evidence" />}
            {r.contactConsent && <button className="secondary" onClick={async () => { try { setContact((await get('/staff/reports/' + r._id + '/contact')).contact || 'No contact provided'); } catch (e) { setError(e); } }}>View consented contact</button>}
            {contact && <p>{contact}</p>}
            {r.parkingId && <Link to={'/staff/parking/' + r.parkingId}>Inspect parking</Link>}
            {r.coordinates && <a href={`https://www.openstreetmap.org/?mlat=${r.coordinates.coordinates[1]}&mlon=${r.coordinates.coordinates[0]}#map=17/${r.coordinates.coordinates[1]}/${r.coordinates.coordinates[0]}`} target="_blank" rel="noreferrer">Report coordinates ↗</a>}
            <form className="form-stack" onSubmit={async e => { e.preventDefault(); setBusy(true); setError(null); try { await send('/staff/reports/' + r._id, 'PATCH', { status, priority, ...(assignedTo ? { assignedTo } : {}), note }); setNote(''); reload(); } catch (err) { setError(err); } finally { setBusy(false); } }}>
                <div className="form-grid">
                    <Field label="Status"><select value={status} onChange={e => setStatus(e.target.value)}>{statuses.map(s => <option key={s}>{s}</option>)}</select></Field>
                    <Field label="Priority"><select value={priority} onChange={e => setPriority(e.target.value)}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map(s => <option key={s}>{s}</option>)}</select></Field>
                    <Field label="Assigned officer"><select value={assignedTo} onChange={e => setAssigned(e.target.value)}><option value="">Choose officer</option>{users.map(u => <option key={u._id} value={u._id}>{u.name}</option>)}</select></Field>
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
    const users = useLoad(() => get('/staff/users?active=true&limit=100'));
    return (
        <>
            <Title title="Citizen reports" subtitle="District-wise reports within your jurisdiction (does not alter official parking directly)" />
            <div className="toolbar">
                <Field label="Filter status"><select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{statuses.map(s => <option key={s}>{s}</option>)}</select></Field>
                <Field label="District"><select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }}><option value="">All districts</option>{VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}</select></Field>
            </div>
            <State state={s}>
                {r => (
                    <div className="form-stack">
                        {r.data.some(x => x.coordinates) && <div className="inventory-map"><MapView records={r.data.filter(x => x.coordinates).map(x => ({ _id: x._id, name: x.category, entrance: x.coordinates, report: true }))} fit showLegend={false} /></div>}
                        {r.data.map(x => <ReportRow key={x._id} r={x} users={users.data || []} reload={s.reload} />)}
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
    const [f, setF] = useState({ division: '', district: '', taluka: '', ward: '', locality: '', ownershipType: '', vehicle: '', from: '', to: '' });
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
                <Field label="Ownership"><select value={f.ownershipType} onChange={e => change('ownershipType', e.target.value)}><option value="">All</option><option value="GOVERNMENT">Government</option><option value="BUSINESS">Business</option></select></Field>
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
