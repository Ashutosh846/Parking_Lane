import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, api, qs, mediaUrl } from './api';
import { MapView, ParkingMapPreview } from './Map';
import { PUBLIC_MAP_CENTER, PUBLIC_MAP_ZOOM, PUBLIC_MAP_BBOX, DEFAULT_PARKING_BBOX, chooseDefaultParking, viewportCenter, zoneInViewport } from './public-map-location';
import { usePublicRestrictedZones } from './restricted-zones-api';
import { lookupPoint, measureBoundary } from './parking-geometry';
import {
    Brand, ErrorNote, Field, State, Skeleton, useLoad, navUrl,
    PageNav, ThemeToggle, VIDARBHA_DISTRICTS, eligibilityOptions, statusLabel
} from './ui';
import 'pannellum/build/pannellum.css';
import { getGps } from './gps';
import { gpsLocation, formatDistance, locationCoords, mapsDirectionsUrl, straightLineMeters, navigationPayload, freshNavigationLocation, hasNavigationAccuracy, routeStartOffsetMeters } from './navigation';
import { ReportForm } from './Extensions';

const RECENT_KEY = 'parklane-recent-searches';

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

export function Header({ reportCenter = PUBLIC_MAP_CENTER } = {}) {
    return (
        <header className="public-header">
            <Brand />
            <nav>
                <ThemeToggle />
                <Link to="/about">About</Link>
                <ReportForm initialCenter={reportCenter} triggerClassName="secondary report-entry-button" />
                <Link className="secondary" to="/staff/login">Authority Login</Link>
            </nav>
        </header>
    );
}

export function ParkingInfo({ p, internal = false, navigation, distanceSource }) {
    const isBiz = p.ownershipType === 'BUSINESS';
    const eligText = eligibilityOptions.find(([k]) => k === p.eligibility)?.[1] || statusLabel(p.eligibility || 'PUBLIC_FREE');

    return (
        <>
            {!internal && (p.boundary || p.entrance) && <ParkingMapPreview p={p} />}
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
                {p.distanceMeters != null && ` · ${formatDistance(p.distanceMeters)} straight-line${distanceSource ? ' from ' + distanceSource : ''}`}
            </p>

            <div className="facts">
                <div><span>Eligibility</span><b>{eligText}</b></div>
                <div><span>Vehicles</span><b>{p.vehicleTypes?.join(' / ') || '—'}</b></div>
                <div><span>Permitted capacity</span><b>{p.capacity?.total ?? '—'}</b></div>
                <div><span>Fee</span><b>{!p.fee?.type ? '—' : p.fee.type === 'FREE' ? 'Free' : p.fee?.amount != null ? `₹${p.fee.amount} / ${p.fee.unit || 'entry'}` : p.fee?.hourlyRate != null ? `₹${p.fee.hourlyRate}/hr` : 'Paid · amount unknown'}</b></div>
                <div><span>Timings (IST)</span><b>{!p.timing?.mode ? '—' : p.timing.mode === 'ALL_DAY' ? 'All day' : 'Scheduled'}</b></div>
                <div><span>Verification</span><b>{p.isDemo ? 'Demo' : p.approvedAt ? new Date(p.approvedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : 'Pending / unavailable'}</b></div>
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
                navigation || <div className="flex flex-wrap gap-2 mt-3">
                    <a className="primary" href={navUrl(p, 'drive')} target="_blank" rel="noreferrer">Drive from my location ↗</a>
                    <a className="secondary" href={navUrl(p, 'walk')} target="_blank" rel="noreferrer">Walk from my location ↗</a>
                </div>
            )}
            {p.isDemo && <p className="error">Sample location only. Do not navigate here for parking.</p>}
            <h3 className="mt-4">Recorded survey images</h3>
            {p.surveyDate && <p className="muted">Survey: {new Date(p.surveyDate).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>}
            {!p.media?.length && <p className="muted">No published photographs yet.</p>}
            {p.media?.map(m => (
                <div key={m._id} className="mt-3">
                    {m.kind === 'PANORAMA_360'
                        ? <Panorama url={mediaUrl(m.url)} hotspots={m.hotspots} />
                        : <a href={mediaUrl(m.url)} target="_blank" rel="noreferrer"><img className="parking-photo" loading="lazy" src={mediaUrl(m.url)} alt="Surveyed parking area — open full size" /></a>}
                    {m.kind === 'PANORAMA_360' && <small className="muted block">Drag to explore the 360° view.</small>}
                    {(m.capturedAt || m.uploadedAt || m.createdAt) && <small className="muted block">{m.capturedAt ? 'Captured' : m.uploadedAt ? 'Uploaded' : 'Media record created'}: {new Date(m.capturedAt || m.uploadedAt || m.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</small>}
                    {m.description && <small className="muted block mt-1">{m.description}</small>}
                </div>
            ))}
            {!internal && !p.isDemo && <ReportForm parkingId={p._id} initialCenter={p.entrance?.coordinates ? [p.entrance.coordinates[1],p.entrance.coordinates[0]] : PUBLIC_MAP_CENTER} />}
        </>
    );
}

function RestrictedAreaInfo({ zone }) {
    const point = lookupPoint(zone);
    const { area } = measureBoundary(zone.boundary);
    return <section className="restricted-details">
        <ParkingMapPreview p={zone} restrictedZone />
        <div className="flex items-center gap-2">
            <span className="no-parking-symbol" aria-hidden="true">P</span>
            <span className="restricted-badge">No parking</span>
        </div>
        <h2>{zone.name || 'Restricted area'}</h2>
        <p className="muted">{[zone.district && zone.district + ' District', zone.division && zone.division + ' Division'].filter(Boolean).join(' · ')}</p>
        <div className="restricted-notice">Parking is not permitted inside this marked area. Keep the entrance clear.</div>
        <dl className="restricted-facts">
            <div><dt>Restriction</dt><dd>Active</dd></div>
            <div><dt>Mapped area (approx.)</dt><dd>{area.toLocaleString('en-IN')} m²</dd></div>
            {point && <div className="restricted-coordinate"><dt>Location</dt><dd>{point[1].toFixed(6)}, {point[0].toFixed(6)}</dd></div>}
        </dl>
        <ReportForm initialCenter={point ? [point[1],point[0]] : PUBLIC_MAP_CENTER} />
    </section>;
}

export function PublicHome() {
    const [target, setTarget] = useState(null);
    const [district, setDistrict] = useState(''); // Always start at the configured public viewport.
    const [taluka, setTaluka] = useState('');
    const [locality, setLocality] = useState('');
    const [ownershipType, setOwnershipType] = useState('');
    const [eligibility, setEligibility] = useState('');
    const [radius, setRadius] = useState(500);
    const [vehicle, setVehicle] = useState('');
    const [bbox, setBbox] = useState(PUBLIC_MAP_BBOX);
    const [viewport, setViewport] = useState(PUBLIC_MAP_BBOX);
    const [q, setQ] = useState('');
    const [searching, setSearching] = useState(false);
    const [gpsBusy, setGpsBusy] = useState(false);
    const locationRequest = useRef(0);
    const [searchError, setSearchError] = useState(null);
    const [selected, setSelected] = useState(null);
    const startupPending = useRef(true);
    const startupRequest = useRef(null);
    const [selectedRestricted, setSelectedRestricted] = useState(null);
    const restrictions = usePublicRestrictedZones(true);
    const selectedZone = restrictions.zones.find(z => z._id === selectedRestricted && z.active !== false);
    const visibleRestrictions = restrictions.zones.filter(z => zoneInViewport(z, viewport));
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
    const [routeMode, setRouteMode] = useState('drive');
    const [routeBusy, setRouteBusy] = useState(false);
    const [routeError, setRouteError] = useState(null);
    const routeRequest = useRef(0);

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

    // Location is requested only by explicit GPS or in-app navigation actions.
    useEffect(() => () => { locationRequest.current++; }, []);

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
    // Use a fixed local search on startup; the viewport query may change while the map initializes.
    // A user gesture always wins over a delayed startup response.
    useEffect(() => {
        let live = true;
        const controller = new AbortController();
        startupRequest.current = controller;
        (async () => {
            try {
                if (!startupPending.current) return;
                const candidates = [];
                let page = 1;
                for (;;) {
                    const result = await api('/public/parking?' + qs({bbox:DEFAULT_PARKING_BBOX,limit:100,page}), {signal:controller.signal});
                    if (!live || !startupPending.current) return;
                    candidates.push(...(result.data || []));
                    if (!result.data?.length || candidates.length >= (result.meta?.total ?? candidates.length)) break;
                    page++;
                }
                const first = chooseDefaultParking(candidates);
                startupPending.current = false;
                if (first) {
                    setSelected(first);
                    setSheet(true);
                }
            } catch {
                // The normal viewport query and its retry UI remain usable if startup fails.
                if (live) startupPending.current = false;
            }
        })();
        return () => { live = false; controller.abort(); if (startupRequest.current === controller) startupRequest.current = null; };
    }, []);
    function cancelStartupSelection() {
        if (!startupPending.current) return;
        startupPending.current = false;
        startupRequest.current?.abort();
    }
    // Keep a valid selected parking visible while the new viewport loads, but do not
    // retain a record if it was hidden/deactivated or a restriction now prevents its detail.
    const selectedUnavailable = detail.error?.status === 404;
    const mapRecords = useMemo(() => {
        if (selectedUnavailable && selected) return records.filter(p => p._id !== selected._id);
        return selected && !records.some(p => p._id === selected._id) ? [selected, ...records] : records;
    }, [selected, records, selectedUnavailable]);
    // The restriction overlay polls independently; refresh parking recommendations when
    // boundaries change so a newly blocked published parking does not stay in search results.
    const restrictionSignature = useMemo(() => JSON.stringify(restrictions.zones.map(z => [z._id,z.boundary])), [restrictions.zones]);
    const lastRestrictionSignature = useRef(restrictionSignature);
    useEffect(() => {
        if (restrictionSignature === lastRestrictionSignature.current) return;
        lastRestrictionSignature.current = restrictionSignature;
        data.reload();
        if (selected) detail.reload();
    }, [restrictionSignature]);
    useEffect(() => {
        if (selectedRestricted && !selectedZone && !restrictions.error) setSelectedRestricted(null);
    }, [selectedRestricted, selectedZone, restrictions.error]);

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
        locationRequest.current++;
        routeRequest.current++;
        setRouteBusy(false); setRoute(null); setRouteError(null);
        setGpsBusy(false);
        searchInput.current = false;
        abortRef.current?.abort();
        setSuggestions([]);
        setSuggestOpen(false);
        setActiveSuggest(-1);
        clearTimeout(timer.current);
        const fix = { lat: p.lat, lng: p.lng, source: p.source === 'gps' ? 'gps' : 'place', accuracy: p.accuracy, capturedAt: p.capturedAt };
        setTarget(fix);
        setOrigin(fix.source === 'gps' ? fix : null);
        setDistrict(p.district || '');
        setTaluka(''); setLocality(''); setPage(1);
        setSelected(null); setSelectedRestricted(null);
        setPicking(false);
        setSheet(true);
        setQ(p.name || 'My location');
        if (p.name && p.name !== 'My location' && p.name !== 'Selected map location') {
            saveRecent(p);
            setRecentSearches(loadRecent());
        }
    }

    async function gps() {
        const request = ++locationRequest.current;
        setGpsBusy(true); setSearchError(null); setSuggestOpen(false);
        try {
            const p = await getGps();
            if (request !== locationRequest.current) return;
            const fix = gpsLocation(p);
            const { lat, lng } = fix;
            if (lat < 18.7 || lat > 21.8 || lng < 75.8 || lng > 81.1) throw Error('Detected location is outside the Vidarbha search region. Choose a covered district or place.');
            choose({ ...fix, name: 'My location' });
        } catch (err) {
            if (request === locationRequest.current) setSearchError(err);
        } finally { if (request === locationRequest.current) setGpsBusy(false); }
    }

    function bounds(b) {
        setViewport(b);
        if (target) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { setBbox(b); setPage(1); }, 250);
    }

    function select(p) { locationRequest.current++; routeRequest.current++; setRouteBusy(false); setGpsBusy(false); setRoute(null); setRouteError(null); setSelectedRestricted(null); setSelected(p); setSheet(true); }

    function selectRestrictedZone(zone) {
        locationRequest.current++; routeRequest.current++;
        setGpsBusy(false); setRouteBusy(false); setRoute(null); setRouteError(null);
        setSelected(null); setSelectedRestricted(zone._id); setSheet(true);
    }

    function syncNavigationOrigin(here) {
        if (target?.source === 'gps') {
            if (here.lat < 18.7 || here.lat > 21.8 || here.lng < 75.8 || here.lng > 81.1) throw Error('Detected location is outside the Vidarbha search region.');
            setTarget(here);
            setPage(1);
            setSelected(p => p && ({
                ...p,
                distanceMeters: straightLineMeters(locationCoords(here), p.entrance?.coordinates),
                score: undefined, estimatedWalkingMeters: undefined, estimatedWalkingMinutes: undefined, recommendationReason: undefined
            }));
        }
        setOrigin(here);
    }

    async function previewRoute(mode = routeMode) {
        if (!selected?._id) return;
        const request = ++routeRequest.current;
        setRouteMode(mode);
        setRouteBusy(true); setRouteError(null); setRoute(null);
        const parkingId = selected._id;
        try {
            // Never reuse an old search fix for a new navigation request.
            const here = await freshNavigationLocation(() => getGps());
            if (request !== routeRequest.current) return;
            syncNavigationOrigin(here);
            if (!hasNavigationAccuracy(here))
                throw Error('Your browser location is too approximate for a reliable route. Use Google Maps from your current location or refresh GPS.');
            const r = await api('/public/navigation', { method: 'POST', body: navigationPayload(parkingId, here, target, mode) });
            if (request === routeRequest.current) setRoute(r.data);
        } catch (e) { if (request === routeRequest.current) setRouteError(e); }
        finally { if (request === routeRequest.current) setRouteBusy(false); }
    }

    async function refreshNavigationGps() {
        const request = ++locationRequest.current;
        routeRequest.current++;
        setGpsBusy(true); setRouteBusy(false); setRoute(null); setRouteError(null);
        try {
            const here = await freshNavigationLocation(() => getGps());
            if (request !== locationRequest.current) return;
            syncNavigationOrigin(here);
        } catch (error) { if (request === locationRequest.current) setRouteError(error); }
        finally { if (request === locationRequest.current) setGpsBusy(false); }
    }

    function changeRouteMode(mode) {
        routeRequest.current++;
        setRouteMode(mode); setRoute(null); setRouteError(null); setRouteBusy(false);
    }

    useEffect(() => { routeRequest.current++; setRoute(null); setRouteError(null); setRouteBusy(false); return () => { routeRequest.current++; }; }, [selected?._id, target?.source, target?.source === 'gps' ? null : target?.lat, target?.source === 'gps' ? null : target?.lng]);

    const distanceSource = target?.source === 'gps' ? 'your GPS location' : 'selected search location';
    const entrance = detail.data?.entrance?.coordinates || selected?.entrance?.coordinates;
    const directDistance = straightLineMeters(locationCoords(origin), entrance);
    const snappedStartDistance = routeStartOffsetMeters(route, origin);
    const googleNavigationUrl = navUrl({ entrance: { coordinates: entrance } }, routeMode);
    const onwardTarget = target?.source !== 'gps' ? locationCoords(target) : null;
    const directions = selected && (
        <section className="panel mt-3">
            <h3>Directions to parking</h3>
            <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" className={routeMode === 'drive' ? 'primary' : 'secondary'} disabled={routeBusy || gpsBusy} aria-pressed={routeMode === 'drive'} onClick={() => changeRouteMode('drive')}>Drive</button>
                <button type="button" className={routeMode === 'walk' ? 'primary' : 'secondary'} disabled={routeBusy || gpsBusy} aria-pressed={routeMode === 'walk'} onClick={() => changeRouteMode('walk')}>Walk</button>
                <button type="button" className="secondary" disabled={routeBusy || gpsBusy} onClick={refreshNavigationGps}>Refresh GPS</button>
            </div>
            {googleNavigationUrl && <a className="primary w-full mt-2" href={googleNavigationUrl} target="_blank" rel="noreferrer">Get directions in Google Maps ↗</a>}
            <button type="button" className="secondary w-full mt-2" disabled={routeBusy || gpsBusy} onClick={() => previewRoute()}>{routeBusy ? 'Locating / calculating…' : 'Preview route on ParkLane'}</button>
            {origin && <>
                <p className="muted mt-2">ParkLane browser location{origin.accuracy != null ? ' · accuracy ±' + formatDistance(origin.accuracy) : ''}</p>
                {!hasNavigationAccuracy(origin) && <p className="notice">This browser location is approximate. Refresh GPS or use Google Maps current location.</p>}
                {directDistance != null && <p>From your GPS (straight-line): <b>{formatDistance(directDistance)}</b>{!hasNavigationAccuracy(origin) ? ' (approximate)' : ''}</p>}
            </>}
            <ErrorNote error={routeError} />
            {route && <>
                {snappedStartDistance > 75 && <p className="notice">The road route starts {formatDistance(snappedStartDistance)} from the browser location because the provider matched it to a road. Use Google Maps if this is not the correct start.</p>}
                {route.drive && <p>Driving distance: <b>{formatDistance(route.drive.distanceMeters)}</b> · {Math.ceil(route.drive.durationSeconds / 60)} min</p>}
                {route.approachWalk && <p>Walking distance to parking: <b>{formatDistance(route.approachWalk.distanceMeters)}</b> · {Math.ceil(route.approachWalk.durationSeconds / 60)} min</p>}
                {route.walk && <p>Walk from parking to destination: {formatDistance(route.walk.distanceMeters)} · {Math.ceil(route.walk.durationSeconds / 60)} min</p>}
                {Object.entries(route.warnings || {}).map(([leg, warning]) => <ErrorNote key={leg} error={warning} />)}
            </>}
            <p className="muted text-xs">Google Maps uses its own current location; it does not reuse ParkLane's browser coordinates. Allow location access in Google Maps if requested.</p>
            {onwardTarget && mapsDirectionsUrl(onwardTarget, entrance, 'walk') && <a className="secondary mt-2" href={mapsDirectionsUrl(onwardTarget, entrance, 'walk')} target="_blank" rel="noreferrer">Walk from parking to destination ↗</a>}
        </section>
    );

    const districtList = districtsState.data || VIDARBHA_DISTRICTS;
    const showDropdown = suggestOpen && (q.trim().length >= 2 || recentSearches.length > 0);
    const activeItems = q.trim().length >= 2 ? suggestions : recentSearches;

    return (
        <div className={'public-shell map-first ' + (full ? 'public-full' : '')}
            onPointerDownCapture={cancelStartupSelection} onKeyDownCapture={cancelStartupSelection} onWheelCapture={cancelStartupSelection}>
            <Header reportCenter={viewportCenter(viewport)} />
            <section className="finder-controls">
                <button type="button" className="secondary map-full-toggle" onClick={() => setFull(x => !x)}>{full ? 'Exit full screen' : 'Full screen'}</button>
                <form onSubmit={search} className="search-form">
                    <input
                        aria-label="Search destination across Vidarbha"
                        aria-autocomplete="list"
                        aria-expanded={showDropdown}
                        value={q}
                        onFocus={() => setSuggestOpen(true)}
                        onBlur={() => setTimeout(() => setSuggestOpen(false), 160)}
                        onChange={e => { locationRequest.current++; setGpsBusy(false); searchInput.current = true; setSuggestOpen(true); setSearchError(null); setQ(e.target.value); }}
                        onKeyDown={e => {
                            if (!activeItems.length) return;
                            if (e.key === 'ArrowDown') { e.preventDefault(); setSuggestOpen(true); setActiveSuggest(i => (i + 1) % activeItems.length); }
                            else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveSuggest(i => i <= 0 ? activeItems.length - 1 : i - 1); }
                            else if (e.key === 'Enter' && activeSuggest >= 0 && activeItems[activeSuggest]) { e.preventDefault(); choose(activeItems[activeSuggest]); }
                        }}
                        placeholder="Search a place or parking"
                        required
                        minLength={2}
                    />
                    <button className="primary" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
                    <button type="button" className="secondary" disabled={gpsBusy} onClick={gps}>{gpsBusy ? 'Locating…' : '◎ GPS'}</button>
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

                <details className="compact-filters"><summary>Filters</summary><div className="filters">
                    <Field label="District">
                        <select value={district} onChange={e => { locationRequest.current++; setGpsBusy(false); setDistrict(e.target.value); setTaluka(''); setLocality(''); setTarget(null); setSelected(null); setSelectedRestricted(null); setOrigin(null); setPage(1); }}>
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
                        <select value={ownershipType} onChange={e => { setOwnershipType(e.target.value); setPage(1); setSelected(null); setSelectedRestricted(null); }}>
                            <option value="">All parking</option>
                            <option value="GOVERNMENT">Government-managed</option>
                            <option value="BUSINESS">Business-managed</option>
                        </select>
                    </Field>

                    <div className="segmented" aria-label="Vehicle type">
                        {[['', 'All'], ['CAR', 'Car'], ['BIKE', 'Bike'], ['BOTH', 'Both']].map(([v, l]) => (
                            <button key={v} className={vehicle === v ? 'active' : ''} aria-pressed={vehicle === v} onClick={() => { setVehicle(v); setPage(1); setSelected(null); setSelectedRestricted(null); }}>{l}</button>
                        ))}
                    </div>

                    <Field label="Radius">
                        <select value={radius} onChange={e => { setRadius(Number(e.target.value)); setSelected(null); setSelectedRestricted(null); }}>
                            {[100, 250, 500, 1000, 2000].map(n => <option key={n} value={n}>{n} m</option>)}
                        </select>
                    </Field>

                    <button className={picking ? 'primary' : 'secondary'} onClick={() => { locationRequest.current++; setGpsBusy(false); setPicking(x => !x); }}>
                        {picking ? 'Tap map to search' : 'Choose on map'}
                    </button>

                    {(target || district) && (
                        <button className="secondary" onClick={() => { locationRequest.current++; setGpsBusy(false); setTarget(null); setDistrict(''); setTaluka(''); setLocality(''); setQ(''); setSelected(null); setSelectedRestricted(null); setOrigin(null); setPage(1); setBbox(viewport); }}>
                            Vidarbha overview
                        </button>
                    )}


                </div>

                </details>
                <details className="advanced-filters">
                    <summary>More filters</summary>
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
                        <h2>{selectedZone ? 'Restricted area' : selected ? 'Parking details' : target ? 'Nearby parking' : 'Parking on map'}</h2>
                        <button className="secondary sheet-button" onClick={() => setSheet(x => !x)}>{sheet ? 'Collapse' : 'Show results'}</button>
                        <span className="muted desktop-count">{records.length} parking</span>
                    </div>
                    {target && !selected && !selectedZone && <small className="muted">Distances from {distanceSource}{target.source === 'gps' && target.accuracy != null ? ' · GPS ±' + formatDistance(target.accuracy) : ''}</small>}

                    <div className="sheet-content">
                        {full && <div className="mt-2"><ReportForm initialCenter={viewportCenter(viewport)} triggerClassName="secondary w-full" /></div>}
                        {selectedZone ? (
                            <>
                                <button type="button" className="secondary my-2" onClick={() => setSelectedRestricted(null)}>← Back to results</button>
                                <RestrictedAreaInfo zone={selectedZone} />
                            </>
                        ) : selected ? (
                            <>
                                <button className="secondary my-2" onClick={() => setSelected(null)}>← Back to results</button>
                                <State state={detail}>
                                    {p => p && (
                                        <ParkingInfo p={{
                                            ...p,
                                            ...Object.fromEntries(['distanceMeters', 'score', 'estimatedWalkingMeters', 'estimatedWalkingMinutes', 'recommendationReason', 'visitPermission', 'recommendedVehicle', 'businessName'].map(k => [k, selected[k] ?? p[k]]))
                                        }} navigation={directions} distanceSource={distanceSource} />
                                    )}
                                </State>
                                <Link className="text-brand underline block mt-2" to={'/parking/' + selected._id}>Open details page</Link>
                            </>
                        ) : (
                            <>
                            {visibleRestrictions.length > 0 && <section className="restricted-results" aria-label="Restricted areas on the map">
                                <h3>No-parking areas <span>{visibleRestrictions.length}</span></h3>
                                {visibleRestrictions.map(z => <button type="button" key={z._id} className="result-card restricted-result-card" onClick={() => selectRestrictedZone(z)}>
                                    <span className="no-parking-symbol" aria-hidden="true">P</span>
                                    <span><b>{z.name || 'Restricted area'}</b><small className="restricted-result-label">No parking · Active restriction</small><small>{z.district}</small></span>
                                    <span aria-hidden="true">›</span>
                                </button>)}
                            </section>}
                            <ErrorNote error={restrictions.error} />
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
                                                        {p.distanceMeters != null ? `${formatDistance(p.distanceMeters)} straight-line · ` : ''}
                                                        {p.vehicleTypes?.join(' / ')} · {p.ownershipType === 'BUSINESS' ? 'Business' : 'Government'}
                                                    </small>
                                                    <small>{p.isDemo ? 'Demo, not verified' : [p.locality, p.district].filter(Boolean).join(', ') || p.address}</small>
                                                    {p.score != null && (
                                                        <small className="score-chip">
                                                            {p.score}/100 · ~{p.estimatedWalkingMinutes} min estimated walk · {Object.entries(r.meta.categories || {}).filter(([, id]) => id === p._id).map(([k]) => ({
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
                            </>
                        )}
                    </div>
                    <div className="map-result-key"><span>P = Government · B = Business</span><span><span className="no-parking-symbol legend-no-parking" aria-hidden="true">P</span> No parking</span></div>
                </aside>

                <div className="map-area">
                    <MapView
                        enableArcgis
                        defaultSatellite
                        fitSelected
                        initialCenter={PUBLIC_MAP_CENTER}
                        initialZoom={PUBLIC_MAP_ZOOM}
                        restrictedZones={restrictions.zones}
                        restrictedError={restrictions.error}
                        selectedRestricted={selectedZone?._id}
                        onSelectRestricted={selectRestrictedZone}
                        records={mapRecords}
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
                        onSelectDistrict={name => { locationRequest.current++; setGpsBusy(false); setDistrict(name); setTaluka(''); setLocality(''); setTarget(null); setSelected(null); setSelectedRestricted(null); setOrigin(null); setPage(1); }}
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
                            <MapView records={[p]} fit enableArcgis showRestrictedZones />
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
                    <p>Authorized shops, malls, hospitals, hotels, and private operators can register parking facilities through the <Link className="text-brand underline" to="/owner/register">Shop Owner Portal</Link>. Parking facilities require authority approval and NMC Admin publication before appearing publicly.</p>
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
