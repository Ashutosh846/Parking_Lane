import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, api, qs, mediaUrl } from './api';
import { MapView, VIDARBHA_BBOX } from './Map';
import {
    Brand, ErrorNote, Field, State, Skeleton, useLoad, navUrl,
    PageNav, ThemeToggle, VIDARBHA_DISTRICTS, eligibilityOptions, statusLabel
} from './ui';
import 'pannellum/build/pannellum.css';
import { ReportForm } from './Extensions';

const RECENT_KEY = 'parklane-recent-searches';
const DISTRICT_KEY = 'parklane-selected-district';

function loadRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 5); }
    catch { return []; }
}

function saveRecent(item) {
    try {
        const prev = loadRecent().filter(x => x.name !== item.name || x.district !== item.district);
        localStorage.setItem(RECENT_KEY, JSON.stringify([{
            name: item.name, district: item.district || '', locality: item.locality || '',
            category: item.category || 'Recent search', lat: item.lat, lng: item.lng
        }, ...prev].slice(0, 5)));
    } catch { /* ignore storage errors */ }
}

function Highlight({ text, query }) {
    const str = String(text || '');
    const q = String(query || '').trim();
    if (!q || q.length < 2) return str;
    const idx = str.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return str;
    return <>{str.slice(0, idx)}<mark>{str.slice(idx, idx + q.length)}</mark>{str.slice(idx + q.length)}</>;
}

export function Panorama({ url, hotspots = [] }) {
    const node = useRef();
    const [error, setError] = useState(false);
    useEffect(() => {
        let live = true, viewer;
        import('pannellum/build/pannellum.js').then(() => {
            if (live && window.pannellum) {
                viewer = window.pannellum.viewer(node.current, {
                    type: 'equirectangular',
                    panorama: url,
                    autoLoad: true,
                    showControls: true,
                    escapeHTML: true,
                    hotSpots: hotspots.map(h => ({ pitch: h.pitch, yaw: h.yaw, type: 'info', text: h.kind + ': ' + h.label }))
                });
            } else if (live) {
                setError(true);
            }
        }).catch(() => live && setError(true));
        return () => { live = false; viewer?.destroy(); };
    }, [url, JSON.stringify(hotspots)]);

    return (
        <>
            <div ref={node} className="panorama" />
            {error && <p>Panorama unavailable. <a href={url} target="_blank" rel="noreferrer">Open image</a></p>}
        </>
    );
}

export function Header() {
    return (
        <header className="public-header">
            <Brand />
            <nav>
                <ThemeToggle />
                <Link to="/about">About</Link>
                <Link className="secondary" to="/owner/register">List Business Parking</Link>
                <Link className="secondary" to="/owner/login">Owner Login</Link>
                <Link className="secondary" to="/staff/login">Authority Login</Link>
            </nav>
        </header>
    );
}

export function ParkingInfo({ p, internal = false }) {
    const isBiz = p.ownershipType === 'BUSINESS';
    const eligText = eligibilityOptions.find(([k]) => k === p.eligibility)?.[1] || statusLabel(p.eligibility || 'PUBLIC_FREE');

    return (
        <>
            <div className="flex items-center gap-2 flex-wrap">
                <h2>{p.name || 'Untitled draft'}</h2>
                <span className={isBiz ? 'badge-biz' : 'badge-gov'}>
                    {isBiz ? 'Business-managed' : 'Government-managed'}
                </span>
                {p.isDemo && <span className="demo">DEMO · NOT VERIFIED</span>}
            </div>

            {isBiz && p.businessName && (
                <p className="text-sm font-semibold mt-1">Operated by: {p.businessName}</p>
            )}

            <p className="muted">
                {[p.address, p.locality, p.taluka, p.district ? `${p.district} District` : ''].filter(Boolean).join(' · ')}
                {p.distanceMeters != null && ` · ${Math.round(p.distanceMeters)} m straight-line distance`}
            </p>

            <div className="facts">
                <div><span>Eligibility</span><b>{eligText}</b></div>
                <div><span>Vehicles</span><b>{p.vehicleTypes?.join(' / ') || '—'}</b></div>
                <div><span>Permitted capacity</span><b>{p.capacity?.total ?? '—'}</b></div>
                <div><span>Fee</span><b>{!p.fee?.type ? '—' : p.fee.type === 'FREE' ? 'Free' : p.fee?.amount != null ? `₹${p.fee.amount} / ${p.fee.unit || 'entry'}` : p.fee?.hourlyRate != null ? `₹${p.fee.hourlyRate}/hr` : 'Paid · amount unknown'}</b></div>
                <div><span>Timings (IST)</span><b>{!p.timing?.mode ? '—' : p.timing.mode === 'ALL_DAY' ? 'All day' : 'Scheduled'}</b></div>
                <div><span>Verification</span><b>{p.isDemo ? 'Demo' : p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('en-IN') : 'Pending / unavailable'}</b></div>
            </div>

            {p.timing?.mode === 'SCHEDULED' && (
                <div className="muted">
                    {p.timing.windows?.map((w, i) => (
                        <div key={i}>{w.days.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}: {w.start} – {w.end}</div>
                    ))}
                </div>
            )}

            {p.customerConditions && <p className="notice">Eligibility conditions: {p.customerConditions}</p>}
            <p>{p.restrictions || 'Follow posted parking rules.'}</p>

            <div className="facts">
                <div><span>Regulation</span><b>{p.permission?.label || p.status || 'See posted rules'}</b></div>
                <div><span>Car / bike capacity</span><b>{p.capacity?.car ?? '—'} / {p.capacity?.bike ?? '—'}</b></div>
                <div><span>Accessible spaces</span><b>{p.capacity?.accessible ?? '—'}</b></div>
                <div><span>Area / road width</span><b>{p.areaSqMeters ?? '—'} m² / {p.roadWidthMeters ?? '—'} m · usable {p.usableWidthMeters ?? '—'} m</b></div>
                {p.score != null && <div><span>Suitability (not vacancy)</span><b>{p.score}/100</b></div>}
            </div>

            {p.visitPermission && <p className="notice">{p.visitPermission.label} · {p.recommendedVehicle}</p>}
            {p.recommendationReason && <p>{p.recommendationReason}</p>}

            <div className="notice">
                Designated parking only. Live vacancy is not tracked.
                {isBiz && ' Verification confirms parking registration compliance, not government endorsement of the associated business.'}
            </div>

            {!internal && !p.isDemo && (p.permission?.allowed !== false || p.visitPermission?.allowed) && navUrl(p) && (
                <a className="primary w-full mt-3" href={navUrl(p)} target="_blank" rel="noreferrer">Get directions ↗</a>
            )}
            {p.isDemo && <p className="error">Sample location only. Do not navigate here for parking.</p>}
            {p.media?.map(m => (
                <div key={m._id} className="mt-3">
                    {m.kind === 'PANORAMA_360'
                        ? <Panorama url={mediaUrl(m.url)} hotspots={m.hotspots} />
                        : <a href={mediaUrl(m.url)} target="_blank" rel="noreferrer"><img className="parking-photo" loading="lazy" src={mediaUrl(m.url)} alt="Surveyed parking area — open full size" /></a>}
                    {m.description && <small className="muted block mt-1">{m.description}</small>}
                </div>
            ))}
            {!internal && !p.isDemo && <ReportForm parkingId={p._id} />}
        </>
    );
}

export function PublicHome() {
    const [target, setTarget] = useState(null);
    const [district, setDistrict] = useState(() => localStorage.getItem(DISTRICT_KEY) || '');
    const [taluka, setTaluka] = useState('');
    const [locality, setLocality] = useState('');
    const [ownershipType, setOwnershipType] = useState('');
    const [eligibility, setEligibility] = useState('');
    const [radius, setRadius] = useState(500);
    const [vehicle, setVehicle] = useState('');
    const [bbox, setBbox] = useState(VIDARBHA_BBOX);
    const [q, setQ] = useState('');
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState(null);
    const [selected, setSelected] = useState(null);
    const [sheet, setSheet] = useState(true);
    const [full, setFull] = useState(false);
    const [picking, setPicking] = useState(false);
    const [page, setPage] = useState(1);

    const [fee, setFee] = useState('');
    const [accessible, setAccessible] = useState(false);
    const [arrival, setArrival] = useState('');
    const [duration, setDuration] = useState(60);
    const [maxCost, setMaxCost] = useState('');
    const [maxWalk, setMaxWalk] = useState('');
    const [route, setRoute] = useState(null);
    const [origin, setOrigin] = useState(null);
    const [routeBusy, setRouteBusy] = useState(false);
    const [routeError, setRouteError] = useState(null);

    const [suggestions, setSuggestions] = useState([]);
    const [suggestMeta, setSuggestMeta] = useState(null);
    const [suggestLoading, setSuggestLoading] = useState(false);
    const [suggestError, setSuggestError] = useState(null);
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [activeSuggest, setActiveSuggest] = useState(-1);
    const [recentSearches, setRecentSearches] = useState(loadRecent);
    const [sheetHeight, setSheetHeight] = useState(43);

    const dragging = useRef(null), searchInput = useRef(false), timer = useRef(), abortRef = useRef(null);

    const districtsState = useLoad(() => get('/public/districts'), []);
    const talukasState = useLoad(() => district ? get('/public/talukas?' + qs({ district })) : Promise.resolve([]), [district]);

    useEffect(() => () => {
        clearTimeout(timer.current);
        abortRef.current?.abort();
    }, []);

    // Remember selected district
    useEffect(() => {
        try {
            if (district) localStorage.setItem(DISTRICT_KEY, district);
            else localStorage.removeItem(DISTRICT_KEY);
        } catch { /* ignore */ }
    }, [district]);

    // Check already-granted GPS permission on startup (does not prompt aggressively)
    useEffect(() => {
        if (!navigator.permissions || !navigator.geolocation) return;
        navigator.permissions.query({ name: 'geolocation' }).then(res => {
            if (res.state === 'granted') {
                navigator.geolocation.getCurrentPosition(pos => {
                    const { latitude: lat, longitude: lng } = pos.coords;
                    if (lat >= 18.7 && lat <= 21.8 && lng >= 75.8 && lng <= 81.1) {
                        setTarget(prev => prev || { lat, lng, name: 'My location' });
                    }
                }, () => {}, { timeout: 5000 });
            }
        }).catch(() => {});
    }, []);

    // Debounced Vidarbha-wide autocomplete with request cancellation
    useEffect(() => {
        const trimmed = q.trim();
        if (!searchInput.current || trimmed.length < 2) {
            abortRef.current?.abort();
            setSuggestions([]);
            setSuggestLoading(false);
            setSuggestError(null);
            setActiveSuggest(-1);
            return;
        }
        setSuggestLoading(true);
        setSuggestError(null);
        const t = setTimeout(() => {
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;
            api('/public/places/suggest?' + qs({
                q: trimmed,
                district,
                limit: 8,
                ...(target ? { lat: target.lat, lng: target.lng } : {})
            }), { signal: controller.signal })
                .then(res => {
                    setSuggestions(res.data || []);
                    setSuggestMeta(res.meta || null);
                    setActiveSuggest(-1);
                })
                .catch(err => {
                    if (err?.name === 'AbortError') return;
                    setSuggestions([]);
                    setSuggestError(err);
                })
                .finally(() => {
                    if (!controller.signal.aborted) setSuggestLoading(false);
                });
        }, 380);
        return () => clearTimeout(t);
    }, [q, district, target?.lat, target?.lng]);

    useEffect(() => {
        const key = e => {
            if (e.key === 'Escape') {
                setFull(false);
                setPicking(false);
                setSuggestOpen(false);
                setActiveSuggest(-1);
            }
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, []);

    const data = useLoad(() => target
        ? api('/public/parking/nearby?' + qs({
            lat: target.lat, lng: target.lng, radius, vehicle, fee,
            accessible: accessible ? 'true' : '',
            arrival: arrival ? new Date(arrival + ':00+05:30').toISOString() : '',
            duration, maxCost, maxWalk, district, ownershipType, eligibility,
            includeRestricted: eligibility ? 'true' : ''
        }))
        : api('/public/parking?' + qs({
            bbox: district ? '' : bbox,
            district, taluka, locality, ownershipType, eligibility, fee,
            accessible: accessible ? 'true' : '',
            vehicle, limit: 100, page
        })),
        [target?.lat, target?.lng, radius, vehicle, bbox, page, fee, accessible, arrival, duration, maxCost, maxWalk, district, taluka, locality, ownershipType, eligibility]
    );

    const detail = useLoad(() => selected ? get('/public/parking/' + selected._id) : Promise.resolve(null), [selected?._id]);
    const records = data.data?.data || [];

    async function search(e) {
        e.preventDefault();
        searchInput.current = false;
        setSuggestOpen(false);
        setActiveSuggest(-1);
        setSearchError(null);
        setSearching(true);
        try {
            if (suggestions.length) {
                choose(suggestions[0]);
                return;
            }
            const res = await api('/public/places/suggest?' + qs({ q: q.trim(), district, limit: 8 }));
            if (res.data?.length) {
                choose(res.data[0]);
                return;
            }
            const geo = await get('/public/geocode?' + qs({ q: q.trim() })).catch(() => []);
            if (geo.length) {
                choose(geo[0]);
                return;
            }
            setSearchError(new Error('No matching destination found within Vidarbha'));
        } catch (err) {
            setSearchError(err);
        } finally {
            setSearching(false);
        }
    }

    function choose(p) {
        searchInput.current = false;
        abortRef.current?.abort();
        setSuggestions([]);
        setSuggestOpen(false);
        setActiveSuggest(-1);
        clearTimeout(timer.current);
        setTarget({ lat: p.lat, lng: p.lng });
        if (p.district) setDistrict(p.district);
        setSelected(null);
        setPicking(false);
        setSheet(true);
        setQ(p.name || 'My location');
        if (p.name && p.name !== 'My location' && p.name !== 'Selected map location') {
            saveRecent(p);
            setRecentSearches(loadRecent());
        }
    }

    function gps() {
        setSearchError(null);
        setSuggestOpen(false);
        if (!navigator.geolocation) return setSearchError(new Error('GPS unavailable; search or choose on map.'));
        navigator.geolocation.getCurrentPosition(p => {
            const { latitude: lat, longitude: lng } = p.coords;
            if (lat < 18.7 || lat > 21.8 || lng < 75.8 || lng > 81.1) {
                setSearchError(new Error('Detected GPS location is outside the Vidarbha region. Choose a Vidarbha district or place instead.'));
                return;
            }
            choose({ lat, lng, name: 'My location' });
        }, () => setSearchError(new Error('Location access denied or unavailable. Use manual search.')), { timeout: 10000, enableHighAccuracy: true });
    }

    function bounds(b) {
        if (target) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { setBbox(b); setPage(1); }, 250);
    }

    function select(p) { setRoute(null); setRouteError(null); setSelected(p); setSheet(true); }

    function previewRoute() {
        setRouteBusy(true);
        setRouteError(null);
        if (!navigator.geolocation) { setRouteBusy(false); return setRouteError(Error('GPS unavailable')); }
        const parkingId = selected._id, destination = [target.lng, target.lat];
        navigator.geolocation.getCurrentPosition(async p => {
            const here = { lat: p.coords.latitude, lng: p.coords.longitude };
            try {
                const r = await api('/public/navigation', { method: 'POST', body: { parkingId, origin: [here.lng, here.lat], destination } });
                setOrigin(here);
                setRoute(r.data);
            } catch (e) { setRouteError(e); }
            finally { setRouteBusy(false); }
        }, () => { setRouteBusy(false); setRouteError(Error('GPS permission required for route preview')); }, { timeout: 10000 });
    }

    useEffect(() => { setRoute(null); setRouteError(null); }, [selected?._id, target?.lat, target?.lng]);

    const districtList = districtsState.data || VIDARBHA_DISTRICTS;
    const showDropdown = suggestOpen && (q.trim().length >= 2 || recentSearches.length > 0);
    const activeItems = q.trim().length >= 2 ? suggestions : recentSearches;

    return (
        <div className={'public-shell ' + (full ? 'public-full' : '')}>
            <Header />
            <section className="finder-controls">
                <div className="intro">
                    <h1>Smart Parking Across Vidarbha</h1>
                    <p className="muted">Verified municipal &amp; registered business parking across all 11 Vidarbha districts.</p>
                </div>

                <form onSubmit={search} className="search-form">
                    <input
                        aria-label="Search destination across Vidarbha"
                        aria-autocomplete="list"
                        aria-expanded={showDropdown}
                        value={q}
                        onFocus={() => setSuggestOpen(true)}
                        onBlur={() => setTimeout(() => setSuggestOpen(false), 160)}
                        onChange={e => { searchInput.current = true; setSuggestOpen(true); setSearchError(null); setQ(e.target.value); }}
                        onKeyDown={e => {
                            if (!activeItems.length) return;
                            if (e.key === 'ArrowDown') { e.preventDefault(); setSuggestOpen(true); setActiveSuggest(i => (i + 1) % activeItems.length); }
                            else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveSuggest(i => i <= 0 ? activeItems.length - 1 : i - 1); }
                            else if (e.key === 'Enter' && activeSuggest >= 0 && activeItems[activeSuggest]) { e.preventDefault(); choose(activeItems[activeSuggest]); }
                        }}
                        placeholder="Search city, taluka, landmark, station, or shop (English / मराठी)"
                        required
                        minLength={2}
                    />
                    <button className="primary" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
                    <button type="button" className="secondary" onClick={gps}>◎ GPS</button>
                </form>

                <ErrorNote error={searchError} />

                {showDropdown && (
                    <div className="suggestions" role="listbox" aria-label="Vidarbha place suggestions">
                        <div className="flex items-center justify-between px-3 py-1 border-b border-slate-100">
                            <span className="muted text-xs">
                                {q.trim().length >= 2
                                    ? (suggestLoading ? 'Searching Vidarbha places…' : `Suggestions${district ? ` in ${district}` : ' across Vidarbha'}`)
                                    : 'Recent searches & quick actions'}
                            </span>
                            {suggestMeta?.attribution && <span className="muted text-xs">{suggestMeta.attribution}</span>}
                        </div>

                        <button type="button" className="suggest-gps" onMouseDown={ev => ev.preventDefault()} onClick={gps}>
                            <b>◎ Use current GPS location</b>
                            <small className="muted">Detect location within Vidarbha</small>
                        </button>

                        {suggestLoading && q.trim().length >= 2 && <div className="px-3 py-2"><Skeleton rows={2} /></div>}

                        {!suggestLoading && suggestError && <p className="px-3 py-2 text-xs error">{suggestError.message}</p>}

                        {!suggestLoading && q.trim().length >= 2 && !suggestions.length && !suggestError && (
                            <p className="px-3 py-2 text-sm muted">No matching places found in Vidarbha. Try selecting a district or picking on the map.</p>
                        )}

                        {!suggestLoading && activeItems.map((p, i) => (
                            <button
                                key={`${p.name}-${p.lat}-${p.lng}-${i}`}
                                type="button"
                                role="option"
                                aria-selected={i === activeSuggest}
                                className={i === activeSuggest ? 'active' : ''}
                                onMouseDown={ev => ev.preventDefault()}
                                onClick={() => choose(p)}
                            >
                                <div className="flex items-center justify-between gap-2 w-full">
                                    <b><Highlight text={p.name} query={q} />{p.marathiName ? ` (${p.marathiName})` : ''}</b>
                                    <span className="suggest-cat">{p.category || 'Place'}</span>
                                </div>
                                <small className="muted">
                                    {[p.locality, p.district ? `${p.district} District` : '', p.state || 'Maharashtra', Number.isFinite(p.lat) ? `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}` : ''].filter(Boolean).join(' · ')}
                                </small>
                            </button>
                        ))}
                    </div>
                )}

                <div className="filters">
                    <Field label="District">
                        <select value={district} onChange={e => { setDistrict(e.target.value); setTaluka(''); setTarget(null); setSelected(null); setPage(1); }}>
                            <option value="">All 11 Vidarbha districts</option>
                            {districtList.map(d => <option key={d.code} value={d.name}>{d.name}</option>)}
                        </select>
                    </Field>

                    {district && (
                        <Field label="Taluka">
                            <select value={taluka} onChange={e => { setTaluka(e.target.value); setPage(1); }}>
                                <option value="">All talukas</option>
                                {(talukasState.data || []).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
                            </select>
                        </Field>
                    )}

                    <Field label="Ownership">
                        <select value={ownershipType} onChange={e => { setOwnershipType(e.target.value); setPage(1); setSelected(null); }}>
                            <option value="">All parking</option>
                            <option value="GOVERNMENT">Government-managed</option>
                            <option value="BUSINESS">Business-managed</option>
                        </select>
                    </Field>

                    <div className="segmented" aria-label="Vehicle type">
                        {[['', 'All'], ['CAR', 'Car'], ['BIKE', 'Bike'], ['BOTH', 'Both']].map(([v, l]) => (
                            <button key={v} className={vehicle === v ? 'active' : ''} aria-pressed={vehicle === v} onClick={() => { setVehicle(v); setPage(1); setSelected(null); }}>{l}</button>
                        ))}
                    </div>

                    <Field label="Radius">
                        <select value={radius} onChange={e => { setRadius(Number(e.target.value)); setSelected(null); }}>
                            {[100, 250, 500, 1000, 2000].map(n => <option key={n} value={n}>{n} m</option>)}
                        </select>
                    </Field>

                    <button className={picking ? 'primary' : 'secondary'} onClick={() => setPicking(x => !x)}>
                        {picking ? 'Tap map to search' : 'Choose on map'}
                    </button>

                    {(target || district) && (
                        <button className="secondary" onClick={() => { setTarget(null); setDistrict(''); setTaluka(''); setLocality(''); setQ(''); setSelected(null); setPage(1); setBbox(VIDARBHA_BBOX); }}>
                            Vidarbha overview
                        </button>
                    )}

                    <button className="secondary" onClick={() => setFull(x => !x)}>
                        {full ? 'Exit full screen' : '⛶ Full screen map'}
                    </button>
                </div>

                {!target && !district && (
                    <div className="district-strip" aria-label="Quick select Vidarbha district">
                        {districtList.map(d => (
                            <button key={d.code} type="button" className="district-chip" onClick={() => { setDistrict(d.name); setPage(1); }}>
                                {d.name}
                            </button>
                        ))}
                    </div>
                )}

                <details className="advanced-filters">
                    <summary>More filters · eligibility, fees &amp; visit preferences</summary>
                    <div className="toolbar">
                        <Field label="Locality">
                            <input value={locality} placeholder="e.g. Sitabuldi" onChange={e => { setLocality(e.target.value); setPage(1); }} />
                        </Field>
                        <Field label="Eligibility">
                            <select value={eligibility} onChange={e => { setEligibility(e.target.value); setPage(1); }}>
                                <option value="">Public eligible</option>
                                {eligibilityOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </select>
                        </Field>
                        <Field label="Fee">
                            <select value={fee} onChange={e => setFee(e.target.value)}>
                                <option value="">Any</option>
                                <option value="FREE">Free</option>
                                <option value="PAID">Paid</option>
                            </select>
                        </Field>
                        <label className="check">
                            <input type="checkbox" checked={accessible} onChange={e => setAccessible(e.target.checked)} />
                            Accessible spaces
                        </label>
                        {target && (
                            <>
                                <Field label="Arrival (IST; blank = now)"><input type="datetime-local" value={arrival} onChange={e => setArrival(e.target.value)} /></Field>
                                <Field label="Duration (min)"><input type="number" min="1" max="10080" value={duration} onChange={e => setDuration(e.target.value)} /></Field>
                                <Field label="Maximum cost (₹)"><input type="number" min="0" value={maxCost} onChange={e => setMaxCost(e.target.value)} /></Field>
                                <Field label="Maximum walk (m)"><input type="number" min="1" max="10000" value={maxWalk} onChange={e => setMaxWalk(e.target.value)} /></Field>
                            </>
                        )}
                    </div>
                </details>
            </section>

            <main className="finder-layout">
                <aside className={'results ' + (!sheet ? 'sheet-closed' : '')} style={{ '--sheet-height': sheetHeight + 'dvh' }}>
                    <div
                        className="sheet-grip"
                        role="slider"
                        tabIndex={0}
                        aria-label="Results panel height"
                        aria-valuemin={20}
                        aria-valuemax={70}
                        aria-valuenow={sheetHeight}
                        onKeyDown={e => { if (['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); setSheet(true); setSheetHeight(h => Math.min(70, Math.max(20, h + (e.key === 'ArrowUp' ? 5 : -5)))); } }}
                        onPointerDown={e => { dragging.current = { y: e.clientY, h: sheetHeight }; e.currentTarget.setPointerCapture(e.pointerId); setSheet(true); }}
                        onPointerMove={e => { if (dragging.current) setSheetHeight(Math.round(Math.min(70, Math.max(20, dragging.current.h + (dragging.current.y - e.clientY) / window.innerHeight * 100)))); }}
                        onPointerUp={() => { dragging.current = null; }}
                        onPointerCancel={() => { dragging.current = null; }}
                    ><span /></div>

                    <div className="flex items-center justify-between gap-2">
                        <h2>{selected ? 'Parking details' : target ? 'Nearby parking' : district ? `${district} parking` : 'Vidarbha parking'}</h2>
                        <button className="secondary sheet-button" onClick={() => setSheet(x => !x)}>{sheet ? 'Collapse' : 'Show results'}</button>
                        <span className="muted desktop-count">{records.length} results</span>
                    </div>

                    <div className="sheet-content">
                        {selected ? (
                            <>
                                <button className="secondary my-2" onClick={() => setSelected(null)}>← Back to results</button>
                                <State state={detail}>
                                    {p => p && (
                                        <ParkingInfo p={{
                                            ...p,
                                            ...Object.fromEntries(['distanceMeters', 'score', 'estimatedWalkingMeters', 'estimatedWalkingMinutes', 'recommendationReason', 'visitPermission', 'recommendedVehicle', 'businessName'].map(k => [k, selected[k] ?? p[k]]))
                                        }} />
                                    )}
                                </State>
                                {target && !selected.isDemo && (selected.permission?.allowed !== false || selected.visitPermission?.allowed) && (
                                    <section className="panel mt-3">
                                        <button className="secondary" disabled={routeBusy} onClick={previewRoute}>{routeBusy ? 'Calculating…' : 'Preview drive + walk'}</button>
                                        <ErrorNote error={routeError} />
                                        {route && (
                                            <>
                                                <p>Drive: {(route.drive.distanceMeters / 1000).toFixed(1)} km · {Math.ceil(route.drive.durationSeconds / 60)} min</p>
                                                <p>Walk: {Math.round(route.walk.distanceMeters)} m · {Math.ceil(route.walk.durationSeconds / 60)} min</p>
                                            </>
                                        )}
                                        <a className="secondary mt-2" href={`https://www.google.com/maps/dir/?api=1&origin=${selected.entrance?.coordinates[1]},${selected.entrance?.coordinates[0]}&destination=${target.lat},${target.lng}&travelmode=walking`} target="_blank" rel="noreferrer">Walk to destination ↗</a>
                                    </section>
                                )}
                                <Link className="text-brand underline block mt-2" to={'/parking/' + selected._id}>Open details page</Link>
                            </>
                        ) : (
                            <State state={data}>
                                {r => (
                                    <>
                                        {r.data.length ? r.data.map(p => (
                                            <button className="result-card" key={p._id} onClick={() => select(p)}>
                                                <span className={'p-icon ' + (p.ownershipType === 'BUSINESS' ? 'biz-icon' : '')}>{p.ownershipType === 'BUSINESS' ? 'B' : 'P'}</span>
                                                <span>
                                                    <b>{p.name}</b>
                                                    {p.businessName && <small>{p.businessName}</small>}
                                                    <small>
                                                        {p.distanceMeters != null ? `${Math.round(p.distanceMeters)} m away · ` : ''}
                                                        {p.vehicleTypes?.join(' / ')} · {p.ownershipType === 'BUSINESS' ? 'Business' : 'Government'}
                                                    </small>
                                                    <small>{p.isDemo ? 'Demo, not verified' : [p.locality, p.district].filter(Boolean).join(', ') || p.address}</small>
                                                    {p.score != null && (
                                                        <small className="score-chip">
                                                            {p.score}/100 · ~{p.estimatedWalkingMinutes} min walk · {Object.entries(r.meta.categories || {}).filter(([, id]) => id === p._id).map(([k]) => ({
                                                                best: 'Best overall', closest: 'Closest', budget: 'Budget friendly',
                                                                accessible: 'Accessible', bike: 'Two-wheelers', planned: 'Planned visit'
                                                            })[k]).join(' / ')}
                                                        </small>
                                                    )}
                                                </span>
                                                <span>›</span>
                                            </button>
                                        )) : (
                                            <div className="empty">
                                                <p>No verified parking registered near this selection yet.</p>
                                                <p className="muted text-xs mt-1">Try expanding the search radius, changing filters, or <Link className="text-brand underline" to="/owner/register">register a business parking facility</Link>.</p>
                                            </div>
                                        )}
                                        {!target && r.meta.total > 100 && <PageNav page={page} total={r.meta.total} limit={100} onPage={setPage} />}
                                        {target && r.meta.truncated && <p className="muted">Showing nearest 100 results.</p>}
                                    </>
                                )}
                            </State>
                        )}
                    </div>
                    <small className="muted">P = Government · B = Business · Designated capacity only, not vacancy</small>
                </aside>

                <div className="map-area">
                    <MapView
                        records={records}
                        target={target}
                        radius={target ? radius : undefined}
                        selected={selected?._id}
                        onSelect={select}
                        onBounds={bounds}
                        onPick={choose}
                        picking={picking}
                        fullControl={false}
                        routes={route}
                        origin={origin}
                        districts={districtList}
                        selectedDistrict={district}
                        onSelectDistrict={name => { setDistrict(name); setTarget(null); setSelected(null); setPage(1); }}
                    />
                </div>
            </main>
        </div>
    );
}

export function PublicDetail() {
    const { id } = useParams();
    const state = useLoad(() => get('/public/parking/' + id), [id]);
    return (
        <>
            <Header />
            <main className="public-detail">
                <Link to="/" className="text-brand">← Vidarbha parking finder</Link>
                <State state={state}>
                    {p => (
                        <div className="detail-grid">
                            <section className="panel"><ParkingInfo p={p} /></section>
                            <MapView records={[p]} fit />
                        </div>
                    )}
                </State>
            </main>
        </>
    );
}

export function About() {
    return (
        <>
            <Header />
            <main className="public-detail">
                <section className="panel form-stack max-w-3xl">
                    <h1>About ParkLane Vidarbha</h1>
                    <p>ParkLane is a regional public directory of designated municipal and verified business-managed parking across all 11 districts of Vidarbha, Maharashtra (Nagpur and Amravati Divisions).</p>
                    <h2>How to use the map</h2>
                    <p>Select any district or search for cities, towns, talukas, stations, landmarks, or registered businesses in English or Marathi. Choose a radius, ownership filter, eligibility, and vehicle type, inspect regulations, and navigate to the registered entrance.</p>
                    <h2>Shop Owner participation</h2>
                    <p>Authorized shops, malls, hospitals, hotels, and private operators can register parking facilities through the <Link className="text-brand underline" to="/owner/register">Shop Owner Portal</Link>. Every parking facility requires Traffic Police safety verification and Regional Admin publication before appearing publicly.</p>
                    <h2>Limitations and privacy</h2>
                    <p>No real-time vacancy, reservations, or payments. Verification does not imply government endorsement of an associated commercial business. GPS is used locally for your search and not stored as public location history. Demo records are illustrative only.</p>
                    <div className="flex gap-2 flex-wrap">
                        <Link className="primary" to="/">Find parking</Link>
                        <Link className="secondary" to="/owner/register">Register business parking</Link>
                    </div>
                    <ReportForm />
                </section>
            </main>
        </>
    );
}
