import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './Auth';
import { api, get, send, qs } from './api';
import { MapEditor, PointPicker } from './Map';
import {
    ErrorNote, Field, Title, State, PageNav, Status, useLoad, fmtDate,
    R, statusLabel, ownerStatuses, VIDARBHA_DISTRICTS, businessCategories, useToast
} from './ui';

const staffRoleOptions = [R.A, R.T, R.S];
const emptyUser = {
    name: '', email: '', phone: '', role: R.S, areaIds: [], temporaryPassword: '',
    jurisdiction: { level: 'DISTRICT', divisions: [], districts: ['Nagpur'], talukas: [] }
};

export function Users() {
    const [page, setPage] = useState(1), [q, setQ] = useState(''), [search, setSearch] = useState(''), [role, setRole] = useState(''), [active, setActive] = useState('');
    const [editing, setEditing] = useState(null), [f, setF] = useState(emptyUser), [reset, setReset] = useState(null), [resetPassword, setResetPassword] = useState('');
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);

    const state = useLoad(() => api('/staff/users?' + qs({ page, limit: 20, q: search, role, active })), [page, search, role, active]);
    const areas = useLoad(() => get('/staff/areas?limit=100'));

    function edit(u) {
        setEditing(u || {});
        setF(u ? {
            name: u.name, email: u.email, phone: u.phone || '', role: u.role,
            areaIds: u.areaIds || [],
            jurisdiction: u.jurisdiction || { level: 'REGION', divisions: [], districts: [], talukas: [] },
            temporaryPassword: ''
        } : emptyUser);
        setReset(null);
        setError(null);
    }

    async function execute(fn) {
        setBusy(true);
        setError(null);
        try { await fn(); setEditing(null); setReset(null); state.reload(); }
        catch (e) { setError(e); }
        finally { setBusy(false); }
    }

    function save(e) {
        e.preventDefault();
        execute(() => editing._id
            ? send('/staff/users/' + editing._id, 'PATCH', { name: f.name, phone: f.phone || undefined, role: f.role, areaIds: f.areaIds, jurisdiction: f.jurisdiction })
            : send('/staff/users', 'POST', f)
        );
    }

    return (
        <>
            <Title title="Staff users" subtitle="Provision regional staff and assign jurisdictions" action={<button className="primary" onClick={() => edit(null)}>+ Add staff</button>} />
            <ErrorNote error={error} />
            {editing && (
                <form className="panel form-stack mb-4" onSubmit={save}>
                    <h2>{editing._id ? 'Edit staff' : 'Create staff account'}</h2>
                    <div className="form-grid">
                        <Field label="Full name"><input required minLength={2} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
                        <Field label="Email"><input type="email" required disabled={!!editing._id} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
                        <Field label="Role">
                            <select value={f.role} onChange={e => setF({ ...f, role: e.target.value, areaIds: [] })}>
                                {staffRoleOptions.map(r => <option key={r} value={r}>{statusLabel(r)}</option>)}
                            </select>
                        </Field>
                        <Field label="Jurisdiction scope">
                            <select value={f.jurisdiction?.level || 'REGION'} onChange={e => setF({ ...f, jurisdiction: { ...f.jurisdiction, level: e.target.value } })}>
                                <option value="REGION">Entire Vidarbha Region</option>
                                <option value="DIVISION">Division(s)</option>
                                <option value="DISTRICT">District(s)</option>
                            </select>
                        </Field>
                        {!editing._id && (
                            <Field label="Temporary password (12+ chars)"><input required type="password" minLength={12} maxLength={128} value={f.temporaryPassword} onChange={e => setF({ ...f, temporaryPassword: e.target.value })} /></Field>
                        )}
                    </div>

                    {f.jurisdiction?.level === 'DIVISION' && (
                        <div className="flex gap-4">
                            {['Nagpur', 'Amravati'].map(div => (
                                <label className="check" key={div}>
                                    <input
                                        type="checkbox"
                                        checked={f.jurisdiction.divisions?.includes(div)}
                                        onChange={e => {
                                            const cur = f.jurisdiction.divisions || [];
                                            setF({ ...f, jurisdiction: { ...f.jurisdiction, divisions: e.target.checked ? [...cur, div] : cur.filter(x => x !== div) } });
                                        }}
                                    /> {div} Division
                                </label>
                            ))}
                        </div>
                    )}

                    {f.jurisdiction?.level === 'DISTRICT' && (
                        <div>
                            <h3>Authorized districts</h3>
                            <div className="flex flex-wrap gap-3">
                                {VIDARBHA_DISTRICTS.map(d => (
                                    <label className="check" key={d.code}>
                                        <input
                                            type="checkbox"
                                            checked={f.jurisdiction.districts?.includes(d.name)}
                                            onChange={e => {
                                                const cur = f.jurisdiction.districts || [];
                                                setF({ ...f, jurisdiction: { ...f.jurisdiction, districts: e.target.checked ? [...cur, d.name] : cur.filter(x => x !== d.name) } });
                                            }}
                                        /> {d.name}
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    {f.role === R.S && (
                        <div>
                            <h3>Assigned survey areas</h3>
                            <div className="flex flex-wrap gap-3">
                                {areas.data?.filter(a => a.isActive).map(a => (
                                    <label className="check" key={a._id}>
                                        <input type="checkbox" checked={f.areaIds.includes(a._id)} onChange={e => setF({ ...f, areaIds: e.target.checked ? [...f.areaIds, a._id] : f.areaIds.filter(x => x !== a._id) })} />
                                        {a.name} ({a.district || 'Area'})
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="flex gap-2">
                        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button>
                        <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                </form>
            )}

            {reset && (
                <form className="panel form-stack mb-4" onSubmit={e => { e.preventDefault(); execute(() => send(`/staff/users/${reset._id}/reset-password`, 'POST', { temporaryPassword: resetPassword })); }}>
                    <h2>Reset password for {reset.name}</h2>
                    <Field label="Temporary password (12+ characters)"><input required minLength={12} maxLength={128} type="password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} /></Field>
                    <div className="flex gap-2"><button className="primary" disabled={busy}>Reset and revoke sessions</button><button type="button" className="secondary" onClick={() => setReset(null)}>Cancel</button></div>
                </form>
            )}

            <section className="panel">
                <div className="toolbar">
                    <form className="search-form" onSubmit={e => { e.preventDefault(); setSearch(q); setPage(1); }}>
                        <input aria-label="Search staff" placeholder="Name or email" value={q} onChange={e => setQ(e.target.value)} />
                        <button className="secondary">Search</button>
                    </form>
                    <Field label="Role">
                        <select value={role} onChange={e => { setRole(e.target.value); setPage(1); }}>
                            <option value="">All roles</option>
                            {staffRoleOptions.map(r => <option key={r} value={r}>{statusLabel(r)}</option>)}
                        </select>
                    </Field>
                    <Field label="Account status">
                        <select value={active} onChange={e => { setActive(e.target.value); setPage(1); }}>
                            <option value="">All</option><option value="true">Active</option><option value="false">Disabled</option>
                        </select>
                    </Field>
                </div>

                <State state={state}>
                    {r => (
                        <>
                            <div className="table-wrap">
                                <table>
                                    <thead><tr><th>Staff member</th><th>Role</th><th>Jurisdiction / Areas</th><th>Status</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {r.data.map(u => (
                                            <tr key={u._id}>
                                                <td><b>{u.name}</b><small>{u.email}</small></td>
                                                <td>{statusLabel(u.role)}</td>
                                                <td>
                                                    {u.jurisdiction?.level === 'DISTRICT' ? (u.jurisdiction.districts?.join(', ') || 'District') : u.jurisdiction?.level || 'Region'}
                                                    {u.areaIds?.length > 0 && <small>{u.areaIds.map(id => areas.data?.find(a => a._id === id)?.name || id).join(', ')}</small>}
                                                </td>
                                                <td>{u.isActive ? 'Active' : 'Disabled'}</td>
                                                <td>
                                                    <div className="flex flex-wrap gap-2">
                                                        {u.role !== R.O && <button className="secondary" onClick={() => edit(u)}>Edit</button>}
                                                        <button className="secondary" onClick={() => { setReset(u); setResetPassword(''); setEditing(null); }}>Reset password</button>
                                                        <button className={u.isActive ? 'danger' : 'secondary'} disabled={busy} onClick={() => confirm(`${u.isActive ? 'Disable' : 'Enable'} ${u.name}?`) && execute(() => send(`/staff/users/${u._id}/status`, 'PATCH', { active: !u.isActive }))}>{u.isActive ? 'Disable' : 'Enable'}</button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {!r.data.length && <p className="empty">No users found.</p>}
                            </div>
                            <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                        </>
                    )}
                </State>
            </section>
        </>
    );
}

export function Areas() {
    const [page, setPage] = useState(1), [districtFilter, setDistrictFilter] = useState('');
    const [editing, setEditing] = useState(null), [f, setF] = useState({}), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    const toast = useToast();
    const state = useLoad(() => api('/staff/areas?' + qs({ page, limit: 20, district: districtFilter })), [page, districtFilter]);
    const talukasState = useLoad(() => f.district ? get('/public/talukas?' + qs({ district: f.district })) : Promise.resolve([]), [f.district]);

    function edit(a) {
        setEditing(a || {});
        setF({
            name: a?.name || '', code: a?.code || '',
            district: a?.district || 'Nagpur', taluka: a?.taluka || '',
            city: a?.city || '', ward: a?.ward || '', locality: a?.locality || '',
            priority: a?.priority || 'NORMAL',
            boundary: a?.boundary
        });
        setError(null);
    }

    async function execute(fn) {
        setBusy(true);
        setError(null);
        try { await fn(); setEditing(null); state.reload(); }
        catch (e) { setError(e); }
        finally { setBusy(false); }
    }

    const distCenter = VIDARBHA_DISTRICTS.find(d => d.name === f.district)?.center;

    return (
        <>
            <Title
                title="Vidarbha Survey Areas"
                subtitle="Hierarchical survey areas across all 11 Vidarbha districts"
                action={
                    <div className="flex gap-2 flex-wrap">
                        <button className="secondary" disabled={busy} onClick={() => execute(async () => { const r = await send('/staff/geography/init-vidarbha', 'POST', {}); toast(`Initialized ${r.districts} districts & ${r.talukas} talukas`, 'success'); })}>Init Vidarbha Metadata</button>
                        <button className="primary" onClick={() => edit(null)}>+ Add Survey Area</button>
                    </div>
                }
            />
            <ErrorNote error={error} />

            {editing && (
                <form className="panel form-stack mb-4" onSubmit={e => {
                    e.preventDefault();
                    const payload = {
                        name: f.name, district: f.district, taluka: f.taluka || undefined,
                        city: f.city || undefined, ward: f.ward || undefined, locality: f.locality || undefined,
                        priority: f.priority, boundary: f.boundary || null
                    };
                    execute(() => editing._id
                        ? send('/staff/areas/' + editing._id, 'PATCH', payload)
                        : send('/staff/areas', 'POST', { ...payload, code: f.code })
                    );
                }}>
                    <h2>{editing._id ? 'Edit survey area' : 'Create Vidarbha survey area'}</h2>
                    <div className="form-grid">
                        <Field label="Area name *"><input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
                        <Field label="Unique code (e.g. VID-AMT-0001) *"><input required disabled={!!editing._id} value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
                        <Field label="District *">
                            <select value={f.district} onChange={e => setF({ ...f, district: e.target.value, taluka: '' })}>
                                {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                            </select>
                        </Field>
                        <Field label="Taluka">
                            <select value={f.taluka} onChange={e => setF({ ...f, taluka: e.target.value })}>
                                <option value="">Select taluka</option>
                                {(talukasState.data || []).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                            </select>
                        </Field>
                        <Field label="City / Town / Village"><input value={f.city} onChange={e => setF({ ...f, city: e.target.value })} /></Field>
                        <Field label="Ward (optional)"><input value={f.ward} onChange={e => setF({ ...f, ward: e.target.value })} /></Field>
                        <Field label="Locality / Market"><input value={f.locality} onChange={e => setF({ ...f, locality: e.target.value })} /></Field>
                        <Field label="Survey priority">
                            <select value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })}>
                                {['LOW', 'NORMAL', 'HIGH', 'URGENT'].map(p => <option key={p} value={p}>{p}</option>)}
                            </select>
                        </Field>
                    </div>
                    <h3>Survey boundary (optional)</h3>
                    <MapEditor key={(editing._id || 'new') + f.district} areaMode boundary={f.boundary} initialCenter={distCenter} onChange={v => setF(s => ({ ...s, ...v }))} />
                    <div className="flex gap-2">
                        <button className="primary" disabled={busy}>Save area</button>
                        <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                </form>
            )}

            <section className="panel">
                <div className="toolbar">
                    <Field label="District">
                        <select value={districtFilter} onChange={e => { setDistrictFilter(e.target.value); setPage(1); }}>
                            <option value="">All districts</option>
                            {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                        </select>
                    </Field>
                </div>
                <State state={state}>
                    {r => (
                        <>
                            <div className="table-wrap">
                                <table>
                                    <thead><tr><th>Area name</th><th>Code</th><th>District / Taluka</th><th>Survey status</th><th>Active</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {r.data.map(a => (
                                            <tr key={a._id}>
                                                <td><b>{a.name}</b><small>{[a.locality, a.ward].filter(Boolean).join(' · ')}</small></td>
                                                <td>{a.code}</td>
                                                <td>{[a.taluka, a.district].filter(Boolean).join(', ') || '—'}</td>
                                                <td><Status value={a.surveyStatus || 'UNASSIGNED'} /></td>
                                                <td>{a.isActive ? 'Active' : 'Inactive'}</td>
                                                <td>
                                                    <div className="flex gap-2">
                                                        <button className="secondary" onClick={() => edit(a)}>Edit</button>
                                                        <button className={a.isActive ? 'danger' : 'secondary'} disabled={busy} onClick={() => confirm(`${a.isActive ? 'Deactivate' : 'Reactivate'} area?`) && execute(() => send('/staff/areas/' + a._id, 'PATCH', { isActive: !a.isActive }))}>{a.isActive ? 'Deactivate' : 'Reactivate'}</button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {!r.data.length && <p className="empty">No survey areas found.</p>}
                            </div>
                            <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                        </>
                    )}
                </State>
            </section>
        </>
    );
}

function CreateOwner({ onSaved, onCancel }) {
    const { user } = useAuth();
    const j = user.jurisdiction;
    const districts = VIDARBHA_DISTRICTS.filter(d => !j?.level || j.level === 'REGION' ||
        (j.level === 'DIVISION' && j.divisions?.includes(d.division)) ||
        (['DISTRICT','MUNICIPALITY'].includes(j.level) && j.districts?.includes(d.name)) ||
        (j.level === 'TALUKA' && (!j.districts?.length || j.districts.includes(d.name))));
    const [f, setF] = useState({ name:'', email:'', phone:'', temporaryPassword:'', businessName:'', businessCategory:'SHOP', businessAddress:'', district:districts[0]?.name || '', taluka:'', city:'', locality:'', location:null, authorizationConfirmed:false });
    const [busy, setBusy] = useState(false), [error, setError] = useState(null), [showMap, setShowMap] = useState(false);
    const set = (key, value) => setF(x => ({ ...x, [key]: value }));
    async function submit(e) {
        e.preventDefault(); setBusy(true); setError(null);
        try {
            const payload = Object.fromEntries(Object.entries(f).filter(([,v]) => v !== '' && v !== null));
            await send('/staff/owners', 'POST', payload);
            onSaved();
        } catch (err) { setError(err); } finally { setBusy(false); }
    }
    return <section className="panel owner-create">
        <div className="flex justify-between items-center gap-2"><h2>Add shop owner</h2><button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancel</button></div>
        <p className="muted mt-2">Create an owner account and its first establishment. Verification is still required. The owner must change the temporary password on first sign-in.</p>
        <form className="form-stack mt-4" onSubmit={submit}>
            <h3>Account details</h3>
            <div className="owner-form-grid">
                <Field label="Full name"><input required minLength={2} value={f.name} onChange={e => set('name',e.target.value)} /></Field>
                <Field label="Email"><input required type="email" value={f.email} onChange={e => set('email',e.target.value)} /></Field>
                <Field label="Phone"><input required type="tel" minLength={8} maxLength={20} value={f.phone} onChange={e => set('phone',e.target.value)} /></Field>
                <Field label="Temporary password (12+ characters)"><input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={f.temporaryPassword} onChange={e => set('temporaryPassword',e.target.value)} /></Field>
            </div>
            <h3>Establishment details</h3>
            <div className="owner-form-grid">
                <Field label="Business name"><input required minLength={2} value={f.businessName} onChange={e => set('businessName',e.target.value)} /></Field>
                <Field label="Business category"><select value={f.businessCategory} onChange={e => set('businessCategory',e.target.value)}>{businessCategories.map(c => <option key={c} value={c}>{statusLabel(c)}</option>)}</select></Field>
                <Field label="District"><select required value={f.district} onChange={e => setF(x => ({ ...x, district:e.target.value, taluka:'', location:null }))}><option value="">Select district</option>{districts.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}</select></Field>
                <Field label="Taluka">{j?.level === 'TALUKA' ? <select required value={f.taluka} onChange={e => set('taluka',e.target.value)}><option value="">Select taluka</option>{(j.talukas || []).map(t => <option key={t}>{t}</option>)}</select> : <input value={f.taluka} onChange={e => set('taluka',e.target.value)} />}</Field>
                <Field label="City"><input value={f.city} onChange={e => set('city',e.target.value)} /></Field>
                <Field label="Locality"><input value={f.locality} onChange={e => set('locality',e.target.value)} /></Field>
            </div>
            <Field label="Business address"><textarea required minLength={5} maxLength={500} value={f.businessAddress} onChange={e => set('businessAddress',e.target.value)} /></Field>
            <button type="button" className="secondary" onClick={() => setShowMap(x => !x)}>{showMap ? 'Hide business map' : 'Set business pin (optional)'}</button>
            {showMap && <PointPicker key={f.district} value={f.location} onChange={v => set('location',v)} initialCenter={districts.find(d => d.name === f.district)?.center} />}
            <label className="check"><input type="checkbox" required checked={f.authorizationConfirmed} onChange={e => set('authorizationConfirmed',e.target.checked)} /> I have authorization to create this account for the owner.</label>
            <ErrorNote error={error} />
            {!districts.length && <p className="error">No districts are available within your assigned jurisdiction.</p>}
            <button className="primary" disabled={busy || !districts.length || !f.authorizationConfirmed}>{busy ? 'Creating…' : 'Create shop owner'}</button>
        </form>
    </section>;
}

export function OwnersAdmin() {
    const location = useLocation();
    const [adding, setAdding] = useState(new URLSearchParams(location.search).get('add') === '1');
    const [statusFilter, setStatusFilter] = useState(''), [district, setDistrict] = useState(''), [page, setPage] = useState(1);
    const [reasonMap, setReasonMap] = useState({}), [docImg, setDocImg] = useState(null), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    const toast = useToast();
    const state = useLoad(() => api('/staff/owners?' + qs({ ownerStatus: statusFilter, district, page, limit: 20 })), [statusFilter, district, page]);

    async function act(ownerId, action) {
        setBusy(true);
        setError(null);
        try {
            await send(`/staff/owners/${ownerId}/${action}`, 'POST', { reason: reasonMap[ownerId] || '', comment: reasonMap[ownerId] || '' });
            toast(`Owner ${action} completed`, 'success');
            state.reload();
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <>
            <div className="owner-page-header"><Title title="Shop owners" subtitle="Manage establishment accounts and verification" /><button type="button" className="primary" onClick={() => setAdding(x => !x)}>{adding ? 'Close form' : '+ Add shop owner'}</button></div>
            {adding && <CreateOwner onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); setStatusFilter(''); setDistrict(''); setPage(1); state.reload(); toast('Shop owner created. Share the temporary password securely.', 'success'); }} />}
            <ErrorNote error={error} />
            <section className="panel toolbar">
                <Field label="Status">
                    <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
                        <option value="">All statuses</option>
                        {ownerStatuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                </Field>
                <Field label="District">
                    <select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }}>
                        <option value="">All districts</option>
                        {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                    </select>
                </Field>
            </section>
            {docImg && (
                <div className="panel mb-4">
                    <div className="flex justify-between mb-2"><b>{docImg.label}</b><button className="secondary" onClick={() => setDocImg(null)}>Close preview</button></div>
                    <img className="parking-photo" src={docImg.image} alt={docImg.label} />
                </div>
            )}
            <State state={state}>
                {r => (
                    <div className="form-stack">
                        {r.data.map(u => (
                            <article className="panel form-stack owner-review-card" key={u._id}>
                                <div className="flex justify-between items-center flex-wrap gap-2">
                                    <div>
                                        <h2>{u.name}</h2>
                                        <p className="muted">{u.email} · {u.phone}</p>
                                    </div>
                                    <Status value={u.ownerStatus || 'PENDING_VERIFICATION'} />
                                </div>
                                {u.declarationAccepted === false && <p className="notice">Waiting for the owner to confirm their authorization in My Business.</p>}
                                {u.businesses?.map(b => (
                                    <div key={b._id} className="notice">
                                        <b>{b.name}</b> ({statusLabel(b.category)}) · {b.address} · <b>{b.district}</b>
                                        {b.website && <> · <a className="underline" href={b.website} target="_blank" rel="noreferrer">Website</a></>}
                                        {b.evidenceDocs?.length > 0 && (
                                            <div className="flex gap-2 mt-2 flex-wrap">
                                                {b.evidenceDocs.map((d, idx) => (
                                                    <button key={idx} type="button" className="secondary" onClick={async () => {
                                                        try { setDocImg(await get(`/staff/businesses/${b._id}/documents/${idx}`)); }
                                                        catch (err) { setError(err); }
                                                    }}>View proof: {d.label}</button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                                <Field label="Review comment / reason (required for return, reject, suspend)">
                                    <input value={reasonMap[u._id] || ''} onChange={e => setReasonMap({ ...reasonMap, [u._id]: e.target.value })} />
                                </Field>
                                <div className="flex gap-2 flex-wrap">
                                    {['PENDING_VERIFICATION', 'RETURNED'].includes(u.ownerStatus) && <button className="secondary" disabled={busy} onClick={() => act(u._id, 'review')}>Start Review</button>}
                                    {['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(u.ownerStatus) && <button className="primary" disabled={busy || u.declarationAccepted === false} onClick={() => act(u._id, 'approve')}>Approve &amp; Activate</button>}
                                    {['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(u.ownerStatus) && <button className="danger" disabled={busy} onClick={() => act(u._id, 'return')}>Return</button>}
                                    {['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(u.ownerStatus) && <button className="danger" disabled={busy} onClick={() => act(u._id, 'reject')}>Reject</button>}
                                    {['VERIFIED', 'ACTIVE'].includes(u.ownerStatus) && <button className="danger" disabled={busy} onClick={() => act(u._id, 'suspend')}>Suspend</button>}
                                    {['SUSPENDED', 'RETURNED'].includes(u.ownerStatus) && <button className="secondary" disabled={busy || u.declarationAccepted === false} onClick={() => act(u._id, 'restore')}>Restore</button>}
                                </div>
                            </article>
                        ))}
                        {!r.data.length && <p className="empty">No Shop Owner accounts match the filters.</p>}
                        <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                    </div>
                )}
            </State>
        </>
    );
}

export function AssignmentsAdmin() {
    const [page, setPage] = useState(1), [adding, setAdding] = useState(false), [error, setError] = useState(null), [busy, setBusy] = useState(false);
    const [f, setF] = useState({ officerId: '', targetType: 'DISTRICT', district: 'Nagpur', taluka: '', areaId: '', priority: 'NORMAL', objectives: '', deadline: '' });
    const toast = useToast();
    const state = useLoad(() => api('/staff/assignments?' + qs({ page, limit: 20 })), [page]);
    const officers = useLoad(() => get('/staff/users?role=SURVEY_OFFICER&active=true&limit=100'));
    const areas = useLoad(() => get('/staff/areas?limit=100'));

    async function create(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await send('/staff/assignments', 'POST', {
                officerId: f.officerId, targetType: f.targetType, district: f.district,
                ...(f.taluka ? { taluka: f.taluka } : {}),
                ...(f.areaId ? { areaId: f.areaId } : {}),
                priority: f.priority, objectives: f.objectives,
                ...(f.deadline ? { deadline: new Date(f.deadline + 'T18:00:00+05:30').toISOString() } : {})
            });
            toast('Survey assignment created', 'success');
            setAdding(false);
            state.reload();
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <>
            <Title title="Survey Assignments" subtitle="Assign survey officers across districts, talukas, areas, and inspections" action={<button className="primary" onClick={() => setAdding(x => !x)}>{adding ? 'Cancel' : '+ Assign Survey'}</button>} />
            <ErrorNote error={error} />
            {adding && (
                <form className="panel form-stack mb-4" onSubmit={create}>
                    <div className="form-grid">
                        <Field label="Survey officer *">
                            <select required value={f.officerId} onChange={e => setF({ ...f, officerId: e.target.value })}>
                                <option value="">Select officer</option>
                                {(officers.data || []).map(o => <option key={o._id} value={o._id}>{o.name} ({o.email})</option>)}
                            </select>
                        </Field>
                        <Field label="Target scope">
                            <select value={f.targetType} onChange={e => setF({ ...f, targetType: e.target.value })}>
                                {['DISTRICT', 'TALUKA', 'CITY', 'WARD', 'SURVEY_AREA', 'PARKING_INSPECTION'].map(t => <option key={t} value={t}>{statusLabel(t)}</option>)}
                            </select>
                        </Field>
                        <Field label="District *">
                            <select value={f.district} onChange={e => setF({ ...f, district: e.target.value })}>
                                {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                            </select>
                        </Field>
                        <Field label="Survey area (optional)">
                            <select value={f.areaId} onChange={e => setF({ ...f, areaId: e.target.value })}>
                                <option value="">None</option>
                                {(areas.data || []).map(a => <option key={a._id} value={a._id}>{a.name} ({a.district || 'Area'})</option>)}
                            </select>
                        </Field>
                        <Field label="Priority"><select value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map(p => <option key={p}>{p}</option>)}</select></Field>
                        <Field label="Deadline"><input type="date" value={f.deadline} onChange={e => setF({ ...f, deadline: e.target.value })} /></Field>
                    </div>
                    <Field label="Survey objectives"><textarea value={f.objectives} onChange={e => setF({ ...f, objectives: e.target.value })} /></Field>
                    <button className="primary" disabled={busy}>Create Assignment</button>
                </form>
            )}
            <State state={state}>
                {r => (
                    <>
                        <div className="table-wrap panel">
                            <table>
                                <thead><tr><th>Scope</th><th>District / Taluka</th><th>Priority</th><th>Status</th><th>Deadline</th><th>Update</th></tr></thead>
                                <tbody>
                                    {r.data.map(a => (
                                        <tr key={a._id}>
                                            <td><b>{statusLabel(a.targetType)}</b><small>{a.objectives}</small></td>
                                            <td>{[a.taluka, a.district].filter(Boolean).join(', ')}</td>
                                            <td>{a.priority}</td>
                                            <td><Status value={a.status} /></td>
                                            <td>{fmtDate(a.deadline)}</td>
                                            <td>
                                                <select value={a.status} onChange={async e => {
                                                    try { await send(`/staff/assignments/${a._id}`, 'PATCH', { status: e.target.value }); state.reload(); }
                                                    catch (err) { setError(err); }
                                                }}>
                                                    {['ASSIGNED', 'IN_PROGRESS', 'SURVEY_COMPLETED', 'SUBMITTED_FOR_VERIFICATION', 'RETURNED_FOR_CORRECTION', 'VERIFIED', 'CLOSED'].map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                                                </select>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {!r.data.length && <p className="empty">No survey assignments yet.</p>}
                        </div>
                        <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                    </>
                )}
            </State>
        </>
    );
}

export function AuditPage() {
    const [page, setPage] = useState(1), [f, setF] = useState({ actorId: '', entityId: '', action: '', from: '', to: '' }), [filter, setFilter] = useState({}), [expanded, setExpanded] = useState(null);
    const state = useLoad(() => api('/staff/audit?' + qs({ page, limit: 20, ...filter })), [page, filter]);
    return (
        <>
            <Title title="Audit history" subtitle="Trace staff actions in your authorized scope" />
            <section className="panel">
                <form className="toolbar" onSubmit={e => {
                    e.preventDefault();
                    setFilter({
                        ...f,
                        from: f.from ? new Date(f.from + 'T00:00:00+05:30').toISOString() : '',
                        to: f.to ? new Date(f.to + 'T23:59:59+05:30').toISOString() : ''
                    });
                    setPage(1);
                }}>
                    {[['actorId', 'Actor ID'], ['entityId', 'Record ID'], ['action', 'Action'], ['from', 'From date'], ['to', 'To date']].map(([k, l]) => (
                        <Field label={l} key={k}><input type={['from', 'to'].includes(k) ? 'date' : 'text'} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></Field>
                    ))}
                    <button className="primary">Apply filters</button>
                </form>
                <State state={state}>
                    {r => (
                        <>
                            <div className="table-wrap">
                                <table>
                                    <thead><tr><th>Time (IST)</th><th>Action</th><th>Role / actor</th><th>Entity</th><th>Details</th></tr></thead>
                                    <tbody>
                                        {r.data.map(a => (
                                            <React.Fragment key={a._id}>
                                                <tr>
                                                    <td>{fmtDate(a.createdAt)}</td>
                                                    <td>{statusLabel(a.action)}</td>
                                                    <td>{statusLabel(a.actorRole)}<small>{a.actorId}</small></td>
                                                    <td>{a.entityType}<small>{a.entityId}</small></td>
                                                    <td><button className="secondary" onClick={() => setExpanded(expanded === a._id ? null : a._id)}>View changes</button></td>
                                                </tr>
                                                {expanded === a._id && <tr><td colSpan={5}><pre>{JSON.stringify(a.changes, null, 2)}</pre><small>Request ID: {a.requestId}</small></td></tr>}
                                            </React.Fragment>
                                        ))}
                                    </tbody>
                                </table>
                                {!r.data.length && <p className="empty">No audit events found.</p>}
                            </div>
                            <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage} />
                        </>
                    )}
                </State>
            </section>
        </>
    );
}
