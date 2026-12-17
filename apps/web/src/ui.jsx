import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
export const R = { A: 'NMC_ADMIN', T: 'TRAFFIC_POLICE', S: 'SURVEY_OFFICER' }, statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'INACTIVE','UNDER_REVIEW','RETURNED','REJECTED','SUSPENDED','DEACTIVATED'];
export const statusLabel = s => (s || '').replaceAll('_', ' ').toLowerCase().replace(/^./, x => x.toUpperCase());
export const fmtDate = d => d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
export const navUrl = p => p.entrance ? `https://www.google.com/maps/dir/?api=1&destination=${p.entrance.coordinates[1]},${p.entrance.coordinates[0]}` : null;
export function useLoad(load, deps = []) { const [state, set] = useState({ loading: true, data: null, error: null }), [rev, bump] = useState(0); useEffect(() => { let live = true; set(s => ({ ...s, loading: true, error: null })); Promise.resolve().then(load).then(data => live && set({ loading: false, data, error: null })).catch(error => live && set(s => ({ ...s, loading: false, error }))); return () => { live = false; }; }, [...deps, rev]); return { ...state, reload: () => bump(x => x + 1) }; }
export function ErrorNote({ error }) { return error && <div role="alert" className="error">{error.message || String(error)}{error.fields && Object.entries(error.fields).map(([k, v]) => <div key={k}>{k}: {Array.isArray(v) ? v.join(', ') : String(v)}</div>)}</div>; }
export function State({ state, children }) { if (state.loading)
    return <p className="muted py-3" role="status">Loading…</p>; if (state.error)
    return <><ErrorNote error={state.error}/><button className="secondary" onClick={state.reload}>Retry</button></>; return children(state.data); }
export function Field({ label, children }) { return <label className="field"><span>{label}</span>{children}</label>; }
export function Title({ title, subtitle, action }) { return <div className="page-title"><div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>{action}</div>; }
export function Status({ value }) { return <span className={'status ' + value?.toLowerCase()}>{statusLabel(value)}</span>; }
export function Brand() { return <Link to="/" className="brand"><span className="brand-mark">P</span><span>ParkLane <small>NAGPUR</small></span></Link>; }
export function PageNav({ page, total, limit, onPage }) { return <div className="flex items-center justify-between gap-2 mt-4"><span className="muted">{total} records · Page {page}</span><div className="flex gap-2"><button className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><button className="secondary" disabled={page * limit >= total} onClick={() => onPage(page + 1)}>Next</button></div></div>; }

export function ThemeToggle(){const [dark,setDark]=useState(()=>localStorage.getItem('parklane-theme')==='dark');useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';localStorage.setItem('parklane-theme',dark?'dark':'light');},[dark]);return <button type="button" className="secondary" aria-label="Toggle light or dark mode" onClick={()=>setDark(x=>!x)}>{dark?'☀ Light':'◐ Dark'}</button>;}
