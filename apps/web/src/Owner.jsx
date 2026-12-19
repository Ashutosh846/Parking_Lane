import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { api, get, login, logout, mediaUrl, qs, send, setSessionData, uploadImage } from './api';
import { useAuth, Profile } from './Auth';
import { useParkingSurvey, SurveyMeasurement } from './ParkingSurvey';
import { MapEditor, MapView, PointPicker } from './Map';
import { Panorama, ParkingInfo } from './Public';
import { CaptureInput, CaptureDate, captureDatePayload } from './Capture';
import { prepareImage } from './prepare-image';
import { QRPanel } from './Extensions';
import {
    Brand, ErrorNote, Field, PageNav, R, State, Status, ThemeToggle, Title,
    VIDARBHA_DISTRICTS, businessCategories, eligibilityOptions, fmtDate, statusLabel, useLoad, useToast
} from './ui';

export function OwnerLogin() {
    const { user, loading } = useAuth();
    const nav = useNavigate();
    const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false);

    if (!loading && user) {
        return <Navigate to={user.role === R.O ? '/owner/dashboard' : '/staff/dashboard'} replace />;
    }

    async function submit(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const u = await login(email, password);
            nav(u.role === R.O ? '/owner/dashboard' : '/staff/dashboard', { replace: true });
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="login-screen">
            <section className="login-visual">
                <Brand />
                <div>
                    <h1>Business parking</h1>
                    <p>Register and manage your establishment’s parking.</p>
                </div>
                <p>ParkLane · Shop Owner Portal</p>
            </section>
            <section className="login-body">
                <form className="panel login-form" onSubmit={submit}>
                    <h1>Shop Owner Sign In</h1>
                    <p className="muted">Manage your establishment parking facilities, timings, revisions, and QR codes.</p>
                    <ErrorNote error={error} />
                    <Field label="Email address"><input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
                    <Field label="Password"><input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
                    <button className="primary w-full" disabled={busy || loading}>{busy ? 'Signing in…' : 'Sign in to Owner Portal'}</button>
                    <div className="flex justify-between text-sm mt-2">
                        <Link className="text-brand underline" to="/owner/register">Register new business</Link>
                        <Link className="text-brand underline" to="/">Public map</Link>
                    </div>
                </form>
            </section>
        </main>
    );
}

export function OwnerRegister() {
    const { user, loading } = useAuth();
    const nav = useNavigate();
    const toast = useToast();
    const [f, setF] = useState({
        name: '', email: '', phone: '', password: '', confirm: '',
        businessName: '', businessCategory: 'SHOP', businessAddress: '',
        district: 'Nagpur', taluka: '', city: '', locality: '', website: '',
        location: null, declarationAccepted: false
    });
    const [docFile, setDocFile] = useState(null);
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);

    const talukasState = useLoad(() => f.district ? get('/public/talukas?' + qs({ district: f.district })) : Promise.resolve([]), [f.district]);
    if (!loading && user) return <Navigate to={user.role === R.O ? '/owner/dashboard' : '/staff/dashboard'} replace />;

    const set = (k, v) => setF(s => ({ ...s, [k]: v }));
    const distObj = VIDARBHA_DISTRICTS.find(d => d.name === f.district);

    async function submit(e) {
        e.preventDefault();
        setError(null);
        if (f.password !== f.confirm) return setError(Error('Passwords do not match'));
        if (!f.declarationAccepted) return setError(Error('Confirm ownership or operating authorization declaration'));
        setBusy(true);
        try {
            const payload = {
                name: f.name, email: f.email, phone: f.phone, password: f.password,
                businessName: f.businessName, businessCategory: f.businessCategory,
                businessAddress: f.businessAddress,
                division: distObj?.division || 'Nagpur',
                district: f.district,
                ...(f.taluka ? { taluka: f.taluka } : {}),
                ...(f.city ? { city: f.city } : {}),
                ...(f.locality ? { locality: f.locality } : {}),
                ...(f.website ? { website: f.website } : {}),
                ...(f.location ? { location: f.location } : {}),
                declarationAccepted: true
            };
            const res = await send('/owners/register', 'POST', payload);
            setSessionData(res);
            if (docFile && res.business?._id) {
                try {
                    await api(`/owners/businesses/${res.business._id}/documents?` + qs({ label: 'Business authorization proof' }), {
                        method: 'POST', binary: docFile, headers: { 'Content-Type': docFile.type }
                    });
                } catch {
                    toast('Account created, but document upload failed. You can upload it from My Business.', 'error');
                }
            }
            toast('Registration submitted for verification!', 'success');
            nav('/owner/dashboard', { replace: true });
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="public-detail">
            <div className="flex justify-between items-center mb-4">
                <Brand />
                <div className="flex gap-2">
                    <Link className="secondary" to="/owner/login">Owner Sign In</Link>
                    <Link className="secondary" to="/">Public Map</Link>
                </div>
            </div>
            <form className="panel form-stack max-w-4xl mx-auto" onSubmit={submit}>
                <Title title="Register as a Shop Owner" subtitle="Submit your establishment for verification across Vidarbha. You may prepare draft parking facilities while verification is pending." />
                <ErrorNote error={error} />
                <h3>1. Owner details</h3>
                <div className="form-grid">
                    <Field label="Full name *"><input required minLength={2} value={f.name} onChange={e => set('name', e.target.value)} /></Field>
                    <Field label="Email address *"><input type="email" required value={f.email} onChange={e => set('email', e.target.value)} /></Field>
                    <Field label="Mobile number *"><input required minLength={8} maxLength={20} value={f.phone} onChange={e => set('phone', e.target.value)} /></Field>
                    <Field label="Password (12+ chars) *"><input type="password" required minLength={12} maxLength={128} value={f.password} onChange={e => set('password', e.target.value)} /></Field>
                    <Field label="Confirm password *"><input type="password" required minLength={12} value={f.confirm} onChange={e => set('confirm', e.target.value)} /></Field>
                </div>

                <h3>2. Business &amp; Vidarbha location</h3>
                <div className="form-grid">
                    <Field label="Business name *"><input required minLength={2} value={f.businessName} onChange={e => set('businessName', e.target.value)} /></Field>
                    <Field label="Category *">
                        <select value={f.businessCategory} onChange={e => set('businessCategory', e.target.value)}>
                            {businessCategories.map(c => <option key={c} value={c}>{statusLabel(c)}</option>)}
                        </select>
                    </Field>
                    <Field label="District *">
                        <select value={f.district} onChange={e => setF(s => ({ ...s, district: e.target.value, taluka: '' }))}>
                            {VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name} ({d.division} Div.)</option>)}
                        </select>
                    </Field>
                    <Field label="Taluka">
                        <select value={f.taluka} onChange={e => set('taluka', e.target.value)}>
                            <option value="">Select taluka</option>
                            {(talukasState.data || []).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                        </select>
                    </Field>
                    <Field label="City / Town / Village"><input value={f.city} onChange={e => set('city', e.target.value)} /></Field>
                    <Field label="Locality / Market"><input value={f.locality} onChange={e => set('locality', e.target.value)} /></Field>
                    <Field label="Business website (optional)"><input value={f.website} placeholder="https://" onChange={e => set('website', e.target.value)} /></Field>
                </div>
                <Field label="Full business address *"><input required minLength={5} value={f.businessAddress} onChange={e => set('businessAddress', e.target.value)} /></Field>

                <h3>3. Pin business location on map</h3>
                <PointPicker key={f.district} value={f.location} initialCenter={distObj?.center} onChange={loc => set('location', loc)} />

                <h3>4. Authorization &amp; supporting proof</h3>
                <Field label="Ownership or parking authorization document (optional JPEG/PNG/WebP, up to 2 MB)">
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setDocFile(e.target.files[0] || null)} />
                </Field>
                <label className="check">
                    <input type="checkbox" checked={f.declarationAccepted} onChange={e => set('declarationAccepted', e.target.checked)} />
                    <span>I declare that I own or hold documented operating authority for this establishment and will not claim public roads, footpaths, or government land as private parking.</span>
                </label>
                <button className="primary" disabled={busy}>{busy ? 'Submitting registration…' : 'Create Shop Owner Account'}</button>
            </form>
        </main>
    );
}

const ownerLinks = [
    ['Overview', '/owner/dashboard'],
    ['My Business', '/owner/business'],
    ['My Parking Areas', '/owner/parking'],
    ['Add Parking', '/owner/parking/new'],
    ['Verification Status', '/owner/verification'],
    ['Parking Timings', '/owner/timings'],
    ['Parking Restrictions', '/owner/restrictions'],
    ['Photo Gallery', '/owner/media'],
    ['Citizen Feedback', '/owner/feedback'],
    ['QR Codes', '/owner/qr'],
    ['Analytics', '/owner/analytics'],
    ['Profile Settings', '/owner/profile']
];

export function OwnerLayout() {
    const { user, loading } = useAuth();
    const [open, setOpen] = useState(false);
    const [error, setError] = useState(null);
    const nav = useNavigate();

    if (loading) return <div className="center">Checking session…</div>;
    if (!user) return <Navigate to="/owner/login" replace />;
    if (user.role !== R.O) return <Navigate to="/403" replace />;

    async function exit() {
        try { await logout(); nav('/owner/login'); }
        catch (e) { setError(e); }
    }

    if (user.mustChangePassword) return <main className="public-detail"><Profile loginPath="/owner/login" /><button className="secondary mt-3" onClick={exit}>Sign out</button><ErrorNote error={error} /></main>;

    return (
        <div className="staff-shell">
            <aside className={'sidebar ' + (open ? 'open' : '')}>
                <Brand subtitle="OWNER PORTAL" />
                <span className="side-heading">SHOP OWNER WORKSPACE</span>
                <nav>
                    {ownerLinks.map(([l, p]) => (
                        <NavLink key={p} end={p === '/owner/parking'} to={p} onClick={() => setOpen(false)}>{l}</NavLink>
                    ))}
                </nav>
                <div className="sidebar-bottom">
                    <div>{user.name}</div>
                    <small><Status value={user.ownerStatus || 'PENDING_VERIFICATION'} /></small>
                    <button onClick={exit} className="secondary">Sign out</button>
                </div>
            </aside>
            <section className="staff-main">
                <header className="staff-header">
                    <button className="secondary menu-button" aria-label="Toggle menu" onClick={() => setOpen(x => !x)}>☰</button>
                    <span className="muted">Vidarbha · Shop Owner Portal</span>
                    <div className="flex gap-2">
                        <ThemeToggle />
                        <NavLink className="secondary" to="/" target="_blank">Public map ↗</NavLink>
                    </div>
                </header>
                <ErrorNote error={error} />
                <main className="staff-content"><Outlet /></main>
            </section>
        </div>
    );
}

function OwnerDashboard() {
    const state = useLoad(() => get('/owners/dashboard'));
    return (
        <>
            <Title
                title="Shop Owner Overview"
                subtitle="Manage your establishment parking facilities across Vidarbha"
                action={<Link className="primary" to="/owner/parking/new">+ Add Parking</Link>}
            />
            <State state={state}>
                {d => (
                    <>
                        {!['VERIFIED', 'ACTIVE'].includes(d.ownerStatus) && (
                            <div className="notice mb-4">
                                Account verification status: <Status value={d.ownerStatus} />. You may create and edit drafts now; submitting for public verification becomes available once an administrator approves your business verification.
                            </div>
                        )}
                        {d.businesses?.some(b => b.declarationAccepted === false) && <div className="notice mb-4">Confirm your authorization declaration under <Link className="underline" to="/owner/business">My Business</Link> before account activation.</div>}
                        <div className="stat-grid">
                            <div className="panel stat"><span>Total facilities</span><strong>{d.totalFacilities}</strong></div>
                            <div className="panel stat"><span>Drafts</span><strong>{d.counts.DRAFT || 0}</strong></div>
                            <div className="panel stat"><span>Pending verification</span><strong>{(d.counts.SUBMITTED || 0) + (d.counts.UNDER_REVIEW || 0)}</strong></div>
                            <div className="panel stat"><span>Approved</span><strong>{d.counts.APPROVED || 0}</strong></div>
                            <div className="panel stat"><span>Published</span><strong>{d.counts.PUBLISHED || 0}</strong></div>
                            <div className="panel stat"><span>Returned</span><strong>{d.counts.RETURNED || 0}</strong></div>
                            <div className="panel stat"><span>Rejected</span><strong>{d.counts.REJECTED || 0}</strong></div>
                            <div className="panel stat"><span>Suspended</span><strong>{d.counts.SUSPENDED || 0}</strong></div>
                            <div className="panel stat"><span>Permitted car capacity</span><strong>{d.capacity.car || 0}</strong></div>
                            <div className="panel stat"><span>Permitted 2W capacity</span><strong>{d.capacity.bike || 0}</strong></div>
                            <div className="panel stat"><span>Citizen reports</span><strong>{d.reportsCount}</strong></div>
                            <div className="panel stat"><span>Last updated</span><strong style={{ fontSize: '15px' }}>{fmtDate(d.lastUpdated)}</strong></div>
                        </div>
                    </>
                )}
            </State>
        </>
    );
}

function OwnerBusiness() {
    const state = useLoad(() => get('/owners/businesses'));
    const toast = useToast();
    const [adding, setAdding] = useState(false);
    const [f, setF] = useState({ name: '', category: 'SHOP', address: '', district: 'Nagpur', taluka: '', locality: '', phone: '', website: '', location: null });
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);

    async function create(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const d = VIDARBHA_DISTRICTS.find(x => x.name === f.district);
        try {
            await send('/owners/businesses', 'POST', {
                ...f,
                division: d?.division || 'Nagpur',
                ...(f.location ? { location: f.location } : {}),
                declarationAccepted: true
            });
            toast('Business added', 'success');
            setAdding(false);
            state.reload();
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    async function uploadDoc(bizId, file) {
        if (!file) return;
        try {
            await api(`/owners/businesses/${bizId}/documents?label=${encodeURIComponent(file.name)}`, {
                method: 'POST', binary: file, headers: { 'Content-Type': file.type }
            });
            toast('Document uploaded', 'success');
            state.reload();
        } catch (err) { setError(err); }
    }

    return (
        <>
            <Title title="My Business" subtitle="Registered commercial establishments and authorization proof" action={<button className="primary" onClick={() => setAdding(x => !x)}>{adding ? 'Cancel' : '+ Add Business'}</button>} />
            <ErrorNote error={error} />
            {adding && (
                <form className="panel form-stack mb-4" onSubmit={create}>
                    <div className="form-grid">
                        <Field label="Business name *"><input required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
                        <Field label="Category"><select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{businessCategories.map(c => <option key={c} value={c}>{statusLabel(c)}</option>)}</select></Field>
                        <Field label="District"><select value={f.district} onChange={e => setF({ ...f, district: e.target.value })}>{VIDARBHA_DISTRICTS.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}</select></Field>
                        <Field label="Locality"><input value={f.locality} onChange={e => setF({ ...f, locality: e.target.value })} /></Field>
                    </div>
                    <Field label="Address *"><input required value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /></Field>
                    <PointPicker value={f.location} onChange={loc => setF({ ...f, location: loc })} />
                    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save Business'}</button>
                </form>
            )}
            <State state={state}>
                {rows => (
                    <div className="form-stack">
                        {rows.map(b => (
                            <article className="panel form-stack" key={b._id}>
                                <div className="flex justify-between items-center flex-wrap gap-2">
                                    <div><h2>{b.name}</h2><p className="muted">{statusLabel(b.category)} · {b.address} · {b.district}</p></div>
                                    <Status value={b.verificationStatus} />
                                </div>
                                {b.declarationAccepted === false && <div className="notice"><p>Confirm that you own this establishment or have permission to operate its parking.</p><button type="button" className="primary mt-2" disabled={busy} onClick={async () => {
                                    if (!confirm('I confirm that I own this establishment or have operating authorization.')) return;
                                    setBusy(true); setError(null);
                                    try { await send('/owners/businesses/' + b._id + '/declaration', 'POST', { accepted: true }); state.reload(); toast('Declaration recorded', 'success'); }
                                    catch (err) { setError(err); } finally { setBusy(false); }
                                }}>Confirm authorization</button></div>}
                                {b.comments && <p className="notice">Reviewer note: {b.comments}</p>}
                                <div>
                                    <h3>Authorization documents ({b.evidenceDocs?.length || 0}/6)</h3>
                                    <ul className="muted text-sm mb-2">
                                        {(b.evidenceDocs || []).map((d, i) => <li key={i}>{d.label} · {fmtDate(d.uploadedAt)}</li>)}
                                    </ul>
                                    <Field label="Upload supporting authorization proof (JPEG/PNG/WebP ≤ 2 MB)">
                                        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => uploadDoc(b._id, e.target.files[0])} />
                                    </Field>
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </State>
        </>
    );
}

function OwnerParkingList({ mode = 'all' }) {
    const [status, setStatus] = useState(mode === 'verification' ? '' : '');
    const [page, setPage] = useState(1);
    const state = useLoad(() => api('/owners/parking?' + qs({ page, limit: 20, status })), [page, status]);
    return (
        <>
            <Title
                title={mode === 'verification' ? 'Verification Status' : 'My Parking Areas'}
                subtitle="Your registered business parking facilities"
                action={<Link className="primary" to="/owner/parking/new">+ Add Parking</Link>}
            />
            <section className="panel">
                <div className="toolbar">
                    <Field label="Status">
                        <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
                            <option value="">All statuses</option>
                            {['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'RETURNED', 'REJECTED', 'SUSPENDED'].map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                        </select>
                    </Field>
                </div>
                <State state={state}>
                    {r => (
                        <>
                            <div className="table-wrap">
                                <table>
                                    <thead><tr><th>Facility</th><th>District / Locality</th><th>Eligibility</th><th>Capacity</th><th>Status</th><th>Updated</th><th></th></tr></thead>
                                    <tbody>
                                        {r.data.map(p => (
                                            <tr key={p._id}>
                                                <td><Link className="table-link" to={'/owner/parking/' + p._id}>{p.name || 'Untitled'}</Link><small>{p.address}</small></td>
                                                <td>{[p.locality, p.district].filter(Boolean).join(', ') || '—'}</td>
                                                <td>{statusLabel(p.eligibility || 'PUBLIC_FREE')}</td>
                                                <td>{p.capacity?.total ?? '—'}</td>
                                                <td><Status value={p.status} />{p.ownerClosure?.active && <small className="error">Owner closed</small>}</td>
                                                <td>{fmtDate(p.updatedAt)}</td>
                                                <td><Link className="secondary" to={'/owner/parking/' + p._id}>Manage</Link></td>
                                            </tr>
                                        ))}
                                        {!r.data.length && <tr><td colSpan={7} className="empty">No parking facilities registered yet.</td></tr>}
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

function initialWizard(p, businesses) {
    return {
        businessId: p?.businessId || businesses[0]?._id || '',
        name: p?.name || '',
        category: p?.category || 'Commercial lot',
        description: p?.description || '',
        address: p?.address || businesses[0]?.address || '',
        lane: p?.lane || businesses[0]?.locality || 'Main access',
        landmark: p?.landmark || '',
        district: p?.district || businesses[0]?.district || 'Nagpur',
        taluka: p?.taluka || businesses[0]?.taluka || '',
        city: p?.city || businesses[0]?.city || '',
        locality: p?.locality || businesses[0]?.locality || '',
        contactPhone: p?.contactPhone || businesses[0]?.phone || '',
        authorizationDeclaration: p?.authorizationDeclaration ?? true,
        boundary: p?.boundary,
        entrance: p?.entrance,
        exit: p?.exit,
        roadWidthMeters: p?.roadWidthMeters ?? '',
        usableWidthMeters: p?.usableWidthMeters ?? '',
        roadAccessConfirmed: p?.roadAccessConfirmed || false,
        vehicleTypes: p?.vehicleTypes || ['CAR', 'BIKE'],
        capacity: p?.capacity?.total ?? '',
        car: p?.capacity?.car ?? '',
        bike: p?.capacity?.bike ?? '',
        accessible: p?.capacity?.accessible ?? '',
        maxLength: p?.maxVehicleDimensions?.lengthMeters ?? '',
        maxWidth: p?.maxVehicleDimensions?.widthMeters ?? '',
        maxHeight: p?.maxVehicleDimensions?.heightMeters ?? '',
        eligibility: p?.eligibility || 'PUBLIC_FREE',
        feeType: p?.fee?.type || 'FREE',
        amount: p?.fee?.amount ?? '',
        unit: p?.fee?.unit || 'HOUR',
        hourlyRate: p?.fee?.hourlyRate ?? '',
        dailyRate: p?.fee?.dailyRate ?? '',
        minimumCharge: p?.fee?.minimumCharge ?? '',
        customerConditions: p?.customerConditions || '',
        maxDurationMinutes: p?.maxDurationMinutes ?? '',
        timingMode: p?.timing?.mode || 'ALL_DAY',
        windows: p?.timing?.windows || [],
        specialSchedules: p?.specialSchedules || [],
        restrictions: p?.restrictions || '',
        surveyDate: (p?.surveyDate ? new Date(p.surveyDate) : new Date()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })
    };
}

function OwnerParkingWizard() {
    const { id } = useParams();
    const state = useLoad(async () => ({
        businesses: await get('/owners/businesses'),
        p: id ? await get('/owners/parking/' + id) : null
    }), [id]);

    return (
        <>
            <Title title={id ? 'Edit Business Parking' : 'Register Business Parking'} subtitle="7-step facility registration across Vidarbha" />
            <State state={state}>
                {({ businesses, p }) => (
                    !businesses.length ? <p className="error">Register a business first in My Business.</p>
                        : p && !p.canEdit ? <p className="error">This record is currently {statusLabel(p.status)}. Use Revision Request on the management page to propose updates.</p>
                            : <OwnerWizardForm key={id || 'new'} p={p} businesses={businesses} />
                )}
            </State>
        </>
    );
}

function OwnerWizardForm({ p, businesses }) {
    const [f, set] = useState(() => initialWizard(p, businesses));
    const [step, setStep] = useState(0);
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);
    const [pendingMedia, setPendingMedia] = useState([]);
    const nav = useNavigate();
    const toast = useToast();
    const saved = useRef(false);

    useEffect(() => {
        const fn = e => { if (!saved.current) { e.preventDefault(); e.returnValue = ''; } };
        window.addEventListener('beforeunload', fn);
        return () => window.removeEventListener('beforeunload', fn);
    }, []);

    const change = (k, v) => set(s => ({ ...s, [k]: v }));
    const talukasState = useLoad(() => f.district ? get('/public/talukas?' + qs({ district: f.district })) : Promise.resolve([]), [f.district]);
    const distCenter = VIDARBHA_DISTRICTS.find(d => d.name === f.district)?.center;
    const survey = useParkingSurvey(f, set);
    function next() {
        if (step===0 && (!survey.measurement.area || !f.entrance)) {
            setError(Error('Draw the parking boundary and set its entrance before continuing.')); return;
        }
        setError(null); setStep(x=>Math.min(6,x+1));
    }

    function buildPayload() {
        const dist = VIDARBHA_DISTRICTS.find(d => d.name === f.district);
        return {
            businessId: f.businessId,
            ownershipType: 'BUSINESS',
            name: f.name,
            category: f.category,
            description: f.description,
            address: f.address,
            lane: f.lane,
            landmark: f.landmark,
            division: dist?.division || 'Nagpur',
            district: f.district,
            taluka: f.taluka,
            city: f.city,
            locality: f.locality,
            contactPhone: f.contactPhone,
            authorizationDeclaration: f.authorizationDeclaration,
            boundary: f.boundary || null,
            entrance: f.entrance || null,
            exit: f.exit || null,
            roadWidthMeters: f.roadWidthMeters === '' ? null : Number(f.roadWidthMeters),
            usableWidthMeters: f.usableWidthMeters === '' ? null : Number(f.usableWidthMeters),
            roadAccessConfirmed: f.roadAccessConfirmed,
            vehicleTypes: f.vehicleTypes,
            capacity: f.capacity !== '' ? {
                total: Number(f.capacity),
                ...(f.car !== '' ? { car: Number(f.car) } : {}),
                ...(f.bike !== '' ? { bike: Number(f.bike) } : {}),
                ...(f.accessible !== '' ? { accessible: Number(f.accessible) } : {})
            } : null,
            maxVehicleDimensions: (f.maxLength || f.maxWidth || f.maxHeight) ? {
                lengthMeters: f.maxLength === '' ? null : Number(f.maxLength),
                widthMeters: f.maxWidth === '' ? null : Number(f.maxWidth),
                heightMeters: f.maxHeight === '' ? null : Number(f.maxHeight)
            } : null,
            eligibility: f.eligibility,
            fee: {
                type: f.feeType,
                ...(f.feeType === 'PAID' && f.amount !== '' ? { amount: Number(f.amount), unit: f.unit } : {}),
                ...(f.feeType === 'PAID' && f.hourlyRate !== '' ? { hourlyRate: Number(f.hourlyRate) } : {}),
                ...(f.feeType === 'PAID' && f.dailyRate !== '' ? { dailyRate: Number(f.dailyRate) } : {}),
                ...(f.feeType === 'PAID' && f.minimumCharge !== '' ? { minimumCharge: Number(f.minimumCharge) } : {})
            },
            customerConditions: f.customerConditions,
            maxDurationMinutes: f.maxDurationMinutes === '' ? null : Number(f.maxDurationMinutes),
            timing: { mode: f.timingMode, windows: f.timingMode === 'SCHEDULED' ? f.windows : [] },
            specialSchedules: f.specialSchedules.map(({ _id, ...w }) => w),
            restrictions: f.restrictions,
            surveyDate: f.surveyDate ? new Date(f.surveyDate + 'T00:00:00+05:30').toISOString() : null
        };
    }

    async function save(submitAfter = false) {
        setBusy(true);
        setError(null);
        try {
            const payload = buildPayload();
            let result = await send(p ? '/owners/parking/' + p._id : '/owners/parking', p ? 'PATCH' : 'POST', p ? { ...payload, version: p.version } : payload);
            let curVer = result.version;
            for (const item of pendingMedia) {
                const selected = await prepareImage(item.file, item.kind);
                const init = await send(`/owners/parking/${result._id}/media`, 'POST', {
                    version: curVer, kind: item.kind, category: item.category, description: item.description,
                    mimeType: selected.type, sizeBytes: selected.size, ...captureDatePayload(item.capturedAt)
                });
                const comp = await uploadImage(`/owners/parking/${result._id}/media/${init.media._id}/complete`, selected, init.version);
                curVer = comp.version;
            }
            if (submitAfter) {
                await send(`/owners/parking/${result._id}/submit`, 'POST', { version: curVer });
                toast('Parking submitted for authority verification!', 'success');
            } else {
                toast('Draft saved', 'success');
            }
            saved.current = true;
            nav('/owner/parking/' + result._id);
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    }

    const steps = ['Map & measurements', 'Business & location', 'Capacity', 'Fees & eligibility', 'Timings & rules', 'Media', 'Review & submit'];

    return (
        <form className="form-stack survey-wizard" onSubmit={e => { e.preventDefault(); if (step < 6) next(); else save(false); }}>
            <div className="panel">
                <div className="survey-steps">
                    {steps.map((l, i) => <span key={l} className={i === step ? 'current' : i < step ? 'done' : ''} onClick={() => { if(i < step) setStep(i); }} style={{ cursor: i < step ? 'pointer' : 'default' }}>{i + 1}. {l}</span>)}
                </div>
                <progress value={step + 1} max="7" aria-label="Registration progress" />
            </div>
            <ErrorNote error={error} />

            {step === 0 && <section className="panel">
                <h2>Draw parking &amp; measure area</h2>
                <p className="muted mb-3">Use My location or pan to the parking site. Draw the parking boundary, then mark the entrance.</p>
                <MapEditor boundary={f.boundary} entrance={f.entrance} exit={f.exit} initialCenter={distCenter} onChange={survey.changeGeometry} />
                <SurveyMeasurement survey={survey} />
                <div className="form-grid mt-3">
                    <Field label="Access road width (m)"><input type="number" min="0.1" step="0.1" value={f.roadWidthMeters} onChange={e => change('roadWidthMeters', e.target.value)} /></Field>
                    <Field label="Usable parking width (m)"><input type="number" min="0.1" step="0.1" value={f.usableWidthMeters} onChange={e => change('usableWidthMeters', e.target.value)} /></Field>
                </div>
                <label className="check"><input type="checkbox" checked={f.roadAccessConfirmed} onChange={e => change('roadAccessConfirmed', e.target.checked)} /> Road accessibility to entrance verified.</label>
            </section>}

            <section className="panel" hidden={step !== 1}>
                <h2>Business &amp; location information</h2>
                {survey.status && <p className="notice mb-3">{survey.status.message} Confirm the detected address.</p>}
                <div className="form-grid">
                    <Field label="Associated Business *">
                        <select value={f.businessId} onChange={e => change('businessId', e.target.value)}>
                            {businesses.map(b => <option key={b._id} value={b._id}>{b.name} ({b.district})</option>)}
                        </select>
                    </Field>
                    <Field label="Parking facility name *"><input value={f.name} onChange={e => change('name', e.target.value)} placeholder="e.g. City Mall Basement Parking" /></Field>
                    <Field label="Category"><input value={f.category} onChange={e => change('category', e.target.value)} /></Field>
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
                    <Field label="City / Town"><input value={f.city} onChange={e => change('city', e.target.value)} /></Field>
                    <Field label="Locality"><input value={f.locality} onChange={e => change('locality', e.target.value)} /></Field>
                    <Field label="Access lane / road"><input value={f.lane} onChange={e => change('lane', e.target.value)} /></Field>
                    <Field label="Contact phone"><input value={f.contactPhone} onChange={e => change('contactPhone', e.target.value)} /></Field>
                </div>
                <Field label="Full address *"><input value={f.address} onChange={e => change('address', e.target.value)} /></Field>
                <Field label="Facility description"><textarea value={f.description} onChange={e => change('description', e.target.value)} /></Field>
                <label className="check mt-2"><input type="checkbox" checked={f.authorizationDeclaration} onChange={e => change('authorizationDeclaration', e.target.checked)} /> I confirm legal authority to operate parking on this private/authorized property (no public road encroachment).</label>
            </section>

            <section className="panel" hidden={step !== 2}>
                <h2>3. Permitted parking capacity</h2>
                <p className="muted mb-2">Enter registered permitted capacity (not live vacancy).</p>
                <div className="form-grid">
                    <div>
                        <span className="field-label">Supported vehicles</span>
                        {['CAR', 'BIKE'].map(v => (
                            <label className="check" key={v}><input type="checkbox" checked={f.vehicleTypes.includes(v)} onChange={e => change('vehicleTypes', e.target.checked ? [...f.vehicleTypes, v] : f.vehicleTypes.filter(x => x !== v))} />{v === 'CAR' ? 'Car' : 'Two-wheeler'}</label>
                        ))}
                    </div>
                    <Field label="Total permitted capacity *"><input type="number" min="1" step="1" value={f.capacity} onChange={e => change('capacity', e.target.value)} /></Field>
                    <Field label="Car capacity"><input type="number" min="0" step="1" value={f.car} onChange={e => change('car', e.target.value)} /></Field>
                    <Field label="Two-wheeler capacity"><input type="number" min="0" step="1" value={f.bike} onChange={e => change('bike', e.target.value)} /></Field>
                    <Field label="Accessible spaces"><input type="number" min="0" step="1" value={f.accessible} onChange={e => change('accessible', e.target.value)} /></Field>
                    <Field label="Max vehicle length (m)"><input type="number" min="1" step="0.1" value={f.maxLength} onChange={e => change('maxLength', e.target.value)} /></Field>
                    <Field label="Max vehicle height (m)"><input type="number" min="1" step="0.1" value={f.maxHeight} onChange={e => change('maxHeight', e.target.value)} /></Field>
                </div>
            </section>

            <section className="panel" hidden={step !== 3}>
                <h2>4. Fees &amp; eligibility</h2>
                <div className="form-grid">
                    <Field label="Parking eligibility *">
                        <select value={f.eligibility} onChange={e => change('eligibility', e.target.value)}>
                            {eligibilityOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                    </Field>
                    <Field label="Fee type">
                        <select value={f.feeType} onChange={e => change('feeType', e.target.value)}>
                            <option value="FREE">Free</option>
                            <option value="PAID">Paid</option>
                        </select>
                    </Field>
                    {f.feeType === 'PAID' && (
                        <>
                            <Field label="Base fee (₹)"><input type="number" min="0" step="0.01" value={f.amount} onChange={e => change('amount', e.target.value)} /></Field>
                            <Field label="Base unit"><select value={f.unit} onChange={e => change('unit', e.target.value)}>{['HOUR', 'DAY', 'ENTRY'].map(u => <option key={u}>{u}</option>)}</select></Field>
                            <Field label="Hourly fee (₹)"><input type="number" min="0" value={f.hourlyRate} onChange={e => change('hourlyRate', e.target.value)} /></Field>
                            <Field label="Daily fee (₹)"><input type="number" min="0" value={f.dailyRate} onChange={e => change('dailyRate', e.target.value)} /></Field>
                            <Field label="Minimum charge (₹)"><input type="number" min="0" value={f.minimumCharge} onChange={e => change('minimumCharge', e.target.value)} /></Field>
                        </>
                    )}
                    <Field label="Maximum duration (minutes)"><input type="number" min="1" max="10080" value={f.maxDurationMinutes} onChange={e => change('maxDurationMinutes', e.target.value)} /></Field>
                </div>
                <Field label="Customer / eligibility conditions"><textarea value={f.customerConditions} placeholder="e.g. Valid store receipt required for customer parking" onChange={e => change('customerConditions', e.target.value)} /></Field>
            </section>

            <section className="panel" hidden={step !== 4}>
                <h2>5. Timings &amp; restrictions (IST)</h2>
                <Field label="Timing mode">
                    <select value={f.timingMode} onChange={e => change('timingMode', e.target.value)}>
                        <option value="ALL_DAY">All day (24x7)</option>
                        <option value="SCHEDULED">Scheduled windows</option>
                    </select>
                </Field>
                {f.timingMode === 'SCHEDULED' && (
                    <div className="form-stack my-3">
                        {f.windows.map((w, i) => {
                            const update = (k, v) => change('windows', f.windows.map((x, j) => i === j ? { ...x, [k]: v } : x));
                            return (
                                <div className="window-editor" key={i}>
                                    <div className="flex flex-wrap gap-2">
                                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, j) => (
                                            <label className="check" key={d}><input type="checkbox" checked={w.days.includes(j)} onChange={e => update('days', e.target.checked ? [...w.days, j] : w.days.filter(x => x !== j))} />{d}</label>
                                        ))}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <Field label="Start"><input type="time" value={w.start} onChange={e => update('start', e.target.value)} /></Field>
                                        <Field label="End"><input type="time" value={w.end} onChange={e => update('end', e.target.value)} /></Field>
                                        <Field label="Rule"><select value={w.permission || 'PERMITTED'} onChange={e => update('permission', e.target.value)}><option>PERMITTED</option><option>PROHIBITED</option></select></Field>
                                        <button type="button" className="danger" onClick={() => change('windows', f.windows.filter((_, j) => i !== j))}>Remove</button>
                                    </div>
                                </div>
                            );
                        })}
                        <button type="button" className="secondary" onClick={() => change('windows', [...f.windows, { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '22:00' }])}>+ Add timing window</button>
                    </div>
                )}
                <Field label="Parking rules and restrictions"><textarea value={f.restrictions} onChange={e => change('restrictions', e.target.value)} /></Field>
            </section>

            <section className="panel" hidden={step !== 5}>
                <h2>6. Photographs &amp; 360° panoramas</h2>
                <p className="muted mb-2">Attach entrance, boundary, or signboard photographs (JPEG/PNG/WebP). You can also add/replace images anytime while in draft.</p>
                <div className="media-grid">
                    <div><h3>Standard photograph</h3><CaptureInput kind="PHOTO" queued onFile={file => setPendingMedia(m => [...m, { file, kind: 'PHOTO', category: 'ENTRANCE', description: '' }])} /></div>
                    <div><h3>360° spherical photo</h3><CaptureInput kind="PANORAMA_360" queued onFile={file => setPendingMedia(m => [...m, { file, kind: 'PANORAMA_360', category: 'GENERAL', description: '' }])} /></div>
                </div>
                {pendingMedia.map((m, i) => (
                    <div className="panel mt-2 flex items-center justify-between gap-2 flex-wrap" key={i}>
                        <span><b>{m.kind}</b> · {m.file.name}</span>
                        <CaptureDate value={m.capturedAt} onChange={capturedAt => setPendingMedia(list => list.map((x,j) => i === j ? { ...x, capturedAt } : x))} />
                        <select value={m.category} onChange={e => setPendingMedia(list => list.map((x, j) => i === j ? { ...x, category: e.target.value } : x))}>
                            <option value="ENTRANCE">Entrance</option>
                            <option value="BOUNDARY">Boundary</option>
                            <option value="SIGNBOARD">Signboard</option>
                            <option value="GENERAL">General</option>
                        </select>
                        <button type="button" className="danger" onClick={() => setPendingMedia(list => list.filter((_, j) => i !== j))}>Remove</button>
                    </div>
                ))}
            </section>

            <section className="panel" hidden={step !== 6}>
                <h2>7. Review &amp; submission</h2>
                <div className="facts">
                    <div><span>Facility</span><b>{f.name || '—'}</b></div>
                    <div><span>Location</span><b>{[f.locality, f.taluka, f.district].filter(Boolean).join(', ')}</b></div>
                    <div><span>Eligibility</span><b>{statusLabel(f.eligibility)}</b></div>
                    <div><span>Capacity</span><b>{f.capacity || '—'} (Car: {f.car || '—'} / Bike: {f.bike || '—'})</b></div>
                    <div><span>Measured parking area</span><b>{survey.measurement.area} m² · {survey.measurement.perimeter} m perimeter</b></div>
                    <div><span>Polygons / Entrance</span><b>{f.boundary?.coordinates?.length || 0} polygons / {f.entrance ? 'Set' : 'Not set'}</b></div>
                    <div><span>Queued Media</span><b>{pendingMedia.length} file(s)</b></div>
                </div>
            </section>

            <div className="save-bar">
                <span className="muted">Step {step + 1} of 7</span>
                <div className="flex gap-2 flex-wrap">
                    <button type="button" className="secondary" disabled={step === 0 || busy} onClick={() => setStep(x => x - 1)}>Back</button>
                    {step < 6 ? (
                        <button type="button" className="primary" onClick={next}>Next</button>
                    ) : (
                        <>
                            <button type="submit" className="secondary" disabled={busy}>{busy ? 'Saving…' : 'Save Draft'}</button>
                            <button type="button" className="primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Submitting…' : 'Save & Submit for Verification'}</button>
                        </>
                    )}
                </div>
            </div>
        </form>
    );
}

function OwnerMedia({ p, reload }) {
    const [file, setFile] = useState(null), [kind, setKind] = useState('PHOTO'), [cat, setCat] = useState('ENTRANCE'), [desc, setDesc] = useState('');
    const [busy, setBusy] = useState(false), [error, setError] = useState(null);
    const [capturedAt, setCapturedAt] = useState('');
    const ep = `/owners/parking/${p._id}/media`;

    async function upload(e) {
        e.preventDefault();
        if (!file) return;
        setBusy(true);
        setError(null);
        try {
            const selected = await prepareImage(file, kind);
            const init = await send(ep, 'POST', { version: p.version, kind, category: cat, description: desc, mimeType: selected.type, sizeBytes: selected.size, ...captureDatePayload(capturedAt) });
            await uploadImage(`${ep}/${init.media._id}/complete`, selected, init.version);
            setFile(null);
            setDesc(''); setCapturedAt('');
            reload();
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <section className="panel mt-4">
            <h2>Facility Photographs &amp; 360° Media</h2>
            <ErrorNote error={error} />
            {p.canEdit && (
                <form className="toolbar mt-2" onSubmit={upload}>
                    <Field label="Type"><select value={kind} onChange={e => { setKind(e.target.value); setFile(null); }}><option value="PHOTO">Photo</option><option value="PANORAMA_360">360° panorama</option></select></Field>
                    <Field label="Category"><select value={cat} onChange={e => setCat(e.target.value)}><option value="ENTRANCE">Entrance</option><option value="BOUNDARY">Boundary</option><option value="SIGNBOARD">Signboard</option><option value="GENERAL">General</option></select></Field>
                    <Field label="Description"><input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Optional caption" /></Field>
                    <CaptureInput kind={kind} file={file} onFile={setFile} />
                    <CaptureDate value={capturedAt} onChange={setCapturedAt} />
                    <button className="primary" disabled={busy || !file}>{busy ? 'Uploading…' : 'Upload'}</button>
                </form>
            )}
            <div className="media-grid mt-2">
                {(p.media || []).map(m => <OwnerMediaCard key={m._id} m={m} parkingId={p._id} version={p.version} canEdit={p.canEdit && !busy} reload={reload} setError={setError} />)}
            </div>
        </section>
    );
}

function OwnerMediaCard({ m, parkingId, version, canEdit, reload, setError }) {
    const asset = useLoad(() => m.status === 'READY' ? get(`/owners/parking/${parkingId}/media/${m._id}`) : Promise.resolve(null), [parkingId, m._id, m.status]);
    return (
        <article className="media-item">
            <div className="flex justify-between"><b>{m.category || m.kind}</b><Status value={m.status} /></div>
            {m.status === 'READY' && (
                <State state={asset}>
                    {a => a?.url && (m.kind === 'PANORAMA_360' ? <Panorama url={mediaUrl(a.url)} hotspots={a.hotspots} /> : <img className="parking-photo" src={mediaUrl(a.url)} alt={m.description || 'Parking'} />)}
                </State>
            )}
            {canEdit && (
                <button className="danger" onClick={async () => {
                    try { await send(`/owners/parking/${parkingId}/media/${m._id}`, 'DELETE', undefined, { 'If-Match': String(version) }); reload(); }
                    catch (err) { setError(err); }
                }}>Remove</button>
            )}
        </article>
    );
}

function OwnerParkingDetail() {
    const { id } = useParams();
    const state = useLoad(() => get('/owners/parking/' + id), [id]);
    const toast = useToast();
    const [busy, setBusy] = useState(false), [error, setError] = useState(null);
    const [nonMat, setNonMat] = useState({ contactPhone: '', description: '', customerConditions: '' });
    const [mat, setMat] = useState({ capacityTotal: '', feeAmount: '', restrictions: '', unsafe: false });
    const [closure, setClosure] = useState({ reason: '', expectedReopenAt: '' });

    async function run(fn, msg) {
        setBusy(true);
        setError(null);
        try { await fn(); toast(msg, 'success'); state.reload(); }
        catch (err) { setError(err); }
        finally { setBusy(false); }
    }

    return (
        <>
            <Link className="text-brand" to="/owner/parking">← Back to my parking</Link>
            <State state={state}>
                {p => (
                    <>
                        <Title
                            title={p.name || 'Untitled'}
                            subtitle={`Version ${p.version} · ${p.district || ''}`}
                            action={<div className="flex gap-2"><Status value={p.status} />{p.canEdit && <Link className="secondary" to={`/owner/parking/${p._id}/edit`}>Edit Draft</Link>}</div>}
                        />
                        <ErrorNote error={error} />
                        <div className="detail-grid">
                            <section className="panel"><ParkingInfo p={{ ...p, media: [] }} internal /></section>
                            <MapView records={[p]} fit />
                        </div>

                        {p.canEdit && (
                            <section className="panel mt-4">
                                <h2>Submit for Authority Verification</h2>
                                <button className="primary mt-2" disabled={busy} onClick={() => run(() => send(`/owners/parking/${p._id}/submit`, 'POST', { version: p.version }), 'Submitted for verification')}>
                                    {busy ? 'Submitting…' : 'Submit Application'}
                                </button>
                            </section>
                        )}

                        <OwnerMedia p={p} reload={state.reload} />

                        {['PUBLISHED', 'APPROVED', 'SUSPENDED'].includes(p.status) && (
                            <div className="analytics-grid mt-4">
                                <form className="panel form-stack" onSubmit={e => {
                                    e.preventDefault();
                                    const changes = {};
                                    if (nonMat.contactPhone) changes.contactPhone = nonMat.contactPhone;
                                    if (nonMat.description) changes.description = nonMat.description;
                                    if (nonMat.customerConditions) changes.customerConditions = nonMat.customerConditions;
                                    run(() => send(`/owners/parking/${p._id}/revisions`, 'POST', { version: p.version, changes }), 'Non-material details updated');
                                }}>
                                    <h3>Quick Non-Material Update</h3>
                                    <p className="muted text-xs">Applies immediately with audit trail (no re-verification needed).</p>
                                    <Field label="Contact phone"><input value={nonMat.contactPhone} placeholder={p.contactPhone || ''} onChange={e => setNonMat({ ...nonMat, contactPhone: e.target.value })} /></Field>
                                    <Field label="Description"><textarea value={nonMat.description} placeholder={p.description || ''} onChange={e => setNonMat({ ...nonMat, description: e.target.value })} /></Field>
                                    <Field label="Customer conditions"><input value={nonMat.customerConditions} placeholder={p.customerConditions || ''} onChange={e => setNonMat({ ...nonMat, customerConditions: e.target.value })} /></Field>
                                    <button className="secondary" disabled={busy}>Save Non-Material Update</button>
                                </form>

                                <form className="panel form-stack" onSubmit={e => {
                                    e.preventDefault();
                                    const changes = {};
                                    if (mat.capacityTotal) changes.capacity = { total: Number(mat.capacityTotal) };
                                    if (mat.feeAmount !== '') changes.fee = { type: Number(mat.feeAmount) > 0 ? 'PAID' : 'FREE', ...(Number(mat.feeAmount) > 0 ? { amount: Number(mat.feeAmount), unit: p.fee?.unit || 'HOUR' } : {}) };
                                    if (mat.restrictions) changes.restrictions = mat.restrictions;
                                    run(() => send(`/owners/parking/${p._id}/revisions`, 'POST', { version: p.version, changes, unsafeCurrentInfo: mat.unsafe }), 'Material revision submitted for Traffic Police review');
                                }}>
                                    <h3>Request Material Revision</h3>
                                    <p className="muted text-xs">Requires Traffic Police approval &amp; Admin publication. Current safe record remains live unless flagged unsafe.</p>
                                    <Field label="New total capacity"><input type="number" min="1" value={mat.capacityTotal} onChange={e => setMat({ ...mat, capacityTotal: e.target.value })} /></Field>
                                    <Field label="New fee amount (₹, 0 = Free)"><input type="number" min="0" value={mat.feeAmount} onChange={e => setMat({ ...mat, feeAmount: e.target.value })} /></Field>
                                    <Field label="Updated restrictions"><input value={mat.restrictions} onChange={e => setMat({ ...mat, restrictions: e.target.value })} /></Field>
                                    <label className="check"><input type="checkbox" checked={mat.unsafe} onChange={e => setMat({ ...mat, unsafe: e.target.checked })} /> Current published info is unsafe (suspend until verified)</label>
                                    <button className="primary" disabled={busy}>Submit Material Revision</button>
                                </form>
                            </div>
                        )}

                        {p.status === 'PUBLISHED' && (
                            <section className="panel mt-4 form-stack">
                                <h3>Temporary Operator Closure</h3>
                                {p.ownerClosure?.active ? (
                                    <>
                                        <p className="error">Currently temporarily closed: {p.ownerClosure.reason}</p>
                                        <button className="secondary" disabled={busy} onClick={() => run(() => send(`/owners/parking/${p._id}/temporary-closure`, 'POST', { version: p.version, reason: 'Facility reopened by operator', reopen: true }), 'Facility reopened')}>Reopen Parking</button>
                                    </>
                                ) : (
                                    <form className="form-stack" onSubmit={e => {
                                        e.preventDefault();
                                        run(() => send(`/owners/parking/${p._id}/temporary-closure`, 'POST', {
                                            version: p.version, reason: closure.reason,
                                            ...(closure.expectedReopenAt ? { expectedReopenAt: new Date(closure.expectedReopenAt + ':00+05:30').toISOString() } : {})
                                        }), 'Temporary closure activated');
                                    }}>
                                        <div className="form-grid">
                                            <Field label="Closure reason *"><input required minLength={3} value={closure.reason} onChange={e => setClosure({ ...closure, reason: e.target.value })} /></Field>
                                            <Field label="Expected reopening (IST, optional)"><input type="datetime-local" value={closure.expectedReopenAt} onChange={e => setClosure({ ...closure, expectedReopenAt: e.target.value })} /></Field>
                                        </div>
                                        <button className="danger" disabled={busy}>Close Temporarily Immediately</button>
                                    </form>
                                )}
                            </section>
                        )}

                        {p.parkingCode && <QRPanel p={p} />}

                        {(p.revisions?.length > 0) && (
                            <section className="panel mt-4">
                                <h2>Revision Requests</h2>
                                {p.revisions.map(rev => (
                                    <div key={rev._id} className="timeline">
                                        <article>
                                            <b>Revision #{rev.revisionNumber}</b> <Status value={rev.status} /> <small>{fmtDate(rev.createdAt)}</small>
                                            {rev.reviewComments && <p>{rev.reviewComments}</p>}
                                        </article>
                                    </div>
                                ))}
                            </section>
                        )}
                    </>
                )}
            </State>
        </>
    );
}

function OwnerFeedback() {
    const state = useLoad(() => get('/owners/reports'));
    return (
        <>
            <Title title="Citizen Feedback" subtitle="Reports linked to your parking facilities (private citizen contacts omitted)" />
            <State state={state}>
                {rows => (
                    <div className="form-stack">
                        {rows.map(r => (
                            <article className="panel" key={r._id}>
                                <div className="flex justify-between"><b>{statusLabel(r.category)}</b><Status value={r.status} /></div>
                                <small className="muted">{r.reference} · {fmtDate(r.createdAt)}</small>
                                <p className="mt-1">{r.description}</p>
                            </article>
                        ))}
                        {!rows.length && <p className="empty">No citizen reports for your facilities.</p>}
                    </div>
                )}
            </State>
        </>
    );
}

function OwnerQRList() {
    const state = useLoad(() => get('/owners/parking?limit=100'));
    return (
        <>
            <Title title="QR Codes" subtitle="Approved permanent QR signboards for your published facilities" />
            <State state={state}>
                {rows => (
                    <div className="form-stack">
                        {rows.filter(p => p.parkingCode).map(p => <QRPanel key={p._id} p={p} />)}
                        {!rows.some(p => p.parkingCode) && <p className="empty">QR codes are generated once a parking facility is approved and published.</p>}
                    </div>
                )}
            </State>
        </>
    );
}

function OwnerAnalytics() {
    const state = useLoad(() => get('/owners/analytics'));
    return (
        <>
            <Title title="Facility Analytics" subtitle="QR scans, route previews, and report summaries for your facilities" />
            <State state={state}>
                {d => (
                    <div className="analytics-grid">
                        <section className="panel">
                            <h2>Your Facilities ({d.parkings.length})</h2>
                            {d.parkings.map(p => <div key={p._id} className="flex justify-between py-2 border-b border-slate-100"><span>{p.name}</span><Status value={p.status} /></div>)}
                        </section>
                        <section className="panel">
                            <h2>Recorded Activity</h2>
                            {d.events.map((e, i) => <p key={i}>{statusLabel(e._id.type)}: <b>{e.count}</b></p>)}
                            {!d.events.length && <p className="muted">No QR scan or navigation events recorded yet.</p>}
                        </section>
                    </div>
                )}
            </State>
        </>
    );
}

function OwnerProfileSettings() {
    const state = useLoad(() => get('/owners/profile'));
    const toast = useToast();
    const [name, setName] = useState(''), [phone, setPhone] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null);
    return (
        <>
            <Title title="Profile Settings" />
            <State state={state}>
                {d => (
                    <form className="panel form-stack max-w-xl" onSubmit={async e => {
                        e.preventDefault();
                        setBusy(true);
                        setError(null);
                        try {
                            await send('/owners/profile', 'PATCH', { ...(name ? { name } : {}), ...(phone ? { phone } : {}) });
                            toast('Profile updated', 'success');
                            state.reload();
                        } catch (err) { setError(err); }
                        finally { setBusy(false); }
                    }}>
                        <ErrorNote error={error} />
                        <p><b>Email:</b> {d.user.email}</p>
                        <p><b>Verification Status:</b> <Status value={d.user.ownerStatus} /></p>
                        <Field label="Owner name"><input defaultValue={d.user.name} onChange={e => setName(e.target.value)} /></Field>
                        <Field label="Mobile number"><input defaultValue={d.user.phone || ''} onChange={e => setPhone(e.target.value)} /></Field>
                        <button className="primary" disabled={busy}>Save Profile</button>
                    </form>
                )}
            </State>
        </>
    );
}

export function OwnerRoutes() {
    return (
        <Routes>
            <Route path="dashboard" element={<OwnerDashboard />} />
            <Route path="business" element={<OwnerBusiness />} />
            <Route path="parking" element={<OwnerParkingList />} />
            <Route path="parking/new" element={<OwnerParkingWizard />} />
            <Route path="parking/:id" element={<OwnerParkingDetail />} />
            <Route path="parking/:id/edit" element={<OwnerParkingWizard />} />
            <Route path="verification" element={<OwnerParkingList mode="verification" />} />
            <Route path="timings" element={<OwnerParkingList />} />
            <Route path="restrictions" element={<OwnerParkingList />} />
            <Route path="media" element={<OwnerParkingList />} />
            <Route path="feedback" element={<OwnerFeedback />} />
            <Route path="qr" element={<OwnerQRList />} />
            <Route path="analytics" element={<OwnerAnalytics />} />
            <Route path="profile" element={<OwnerProfileSettings />} />
            <Route index element={<Navigate to="dashboard" replace />} />
        </Routes>
    );
}
