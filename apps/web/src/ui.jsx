import React, { createContext, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { currentLocationDirectionsUrl } from './navigation';
import parkLaneLogo from './public/logo.jpeg';

export const R = { A: 'NMC_ADMIN', T: 'TRAFFIC_POLICE', S: 'SURVEY_OFFICER', O: 'SHOP_OWNER' };
export const statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'INACTIVE', 'UNDER_REVIEW', 'RETURNED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'];
export const ownerStatuses = ['PENDING_VERIFICATION', 'UNDER_REVIEW', 'VERIFIED', 'ACTIVE', 'RETURNED', 'REJECTED', 'SUSPENDED', 'DEACTIVATED'];
export const businessCategories = ['SHOP', 'RESTAURANT', 'HOTEL', 'SHOPPING_COMPLEX', 'HOSPITAL', 'COMMERCIAL_BUILDING', 'PRIVATE_OPERATOR', 'OTHER'];
export const eligibilityOptions = [
    ['PUBLIC_FREE', 'Free public parking'],
    ['PUBLIC_PAID', 'Paid public parking'],
    ['CUSTOMER_ONLY', 'Customer-only parking'],
    ['EMPLOYEE_ONLY', 'Employee-only parking'],
    ['PRIVATE_RESTRICTED', 'Private restricted parking'],
    ['SHARED_COMMERCIAL', 'Shared commercial parking']
];

export const VIDARBHA_DISTRICTS = [
    { code: 'NGP', name: 'Nagpur', division: 'Nagpur', center: [21.1498, 79.0806] },
    { code: 'WRD', name: 'Wardha', division: 'Nagpur', center: [20.7453, 78.6022] },
    { code: 'BHD', name: 'Bhandara', division: 'Nagpur', center: [21.1702, 79.6489] },
    { code: 'GND', name: 'Gondia', division: 'Nagpur', center: [21.4598, 80.1950] },
    { code: 'CDP', name: 'Chandrapur', division: 'Nagpur', center: [19.9615, 79.2961] },
    { code: 'GDC', name: 'Gadchiroli', division: 'Nagpur', center: [20.1861, 80.0053] },
    { code: 'AMT', name: 'Amravati', division: 'Amravati', center: [20.9320, 77.7523] },
    { code: 'AKL', name: 'Akola', division: 'Amravati', center: [20.7002, 77.0082] },
    { code: 'BLD', name: 'Buldhana', division: 'Amravati', center: [20.5292, 76.1842] },
    { code: 'WSM', name: 'Washim', division: 'Amravati', center: [20.1113, 77.1330] },
    { code: 'YVT', name: 'Yavatmal', division: 'Amravati', center: [20.3888, 78.1204] }
];

export const statusLabel = s => {
    if (s === 'NMC_ADMIN') return 'Regional / Municipal Admin';
    return (s || '').replaceAll('_', ' ').toLowerCase().replace(/^./, x => x.toUpperCase());
};

export const fmtDate = d => d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';
export const navUrl = (p, mode = 'drive') => currentLocationDirectionsUrl(p?.entrance?.coordinates, mode);

export function useLoad(load, deps = []) {
    const [state, set] = useState({ loading: true, data: null, error: null });
    const [rev, bump] = useState(0);
    useEffect(() => {
        let live = true;
        set(s => ({ ...s, loading: true, error: null }));
        Promise.resolve()
            .then(load)
            .then(data => live && set({ loading: false, data, error: null }))
            .catch(error => live && set(s => ({ ...s, loading: false, error })));
        return () => { live = false; };
    }, [...deps, rev]);
    return { ...state, reload: () => bump(x => x + 1) };
}

export function ErrorNote({ error }) {
    return error && (
        <div role="alert" className="error">
            {error.message || String(error)}
            {error.fields && Object.entries(error.fields).map(([k, v]) => (
                <div key={k}>{k}: {Array.isArray(v) ? v.join(', ') : String(v)}</div>
            ))}
        </div>
    );
}

export function Skeleton({ rows = 3 }) {
    return (
        <div className="skeleton-stack" aria-busy="true" aria-label="Loading">
            {Array.from({ length: rows }).map((_, i) => <div className="skeleton-line" key={i} />)}
        </div>
    );
}

export function State({ state, children }) {
    if (state.loading) return <Skeleton rows={3} />;
    if (state.error) return <><ErrorNote error={state.error} /><button className="secondary" onClick={state.reload}>Retry</button></>;
    return children(state.data);
}

export function Field({ label, children }) {
    return <label className="field"><span>{label}</span>{children}</label>;
}

export function Title({ title, subtitle, action }) {
    return (
        <div className="page-title">
            <div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
            {action}
        </div>
    );
}

export function Status({ value }) {
    return <span className={'status ' + value?.toLowerCase()}>{statusLabel(value)}</span>;
}

export function Brand({ subtitle = '' }) {
    return (
        <Link to="/" className="brand" aria-label={subtitle ? `ParkLane · ${subtitle} — Home` : 'ParkLane — Home'}>
            <img className="brand-logo" src={parkLaneLogo} alt="ParkLane" width="1536" height="1024" />
            {subtitle && <small>{subtitle}</small>}
        </Link>
    );
}

export function PageNav({ page, total, limit, onPage }) {
    return (
        <div className="flex items-center justify-between gap-2 mt-4">
            <span className="muted">{total} records · Page {page}</span>
            <div className="flex gap-2">
                <button className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
                <button className="secondary" disabled={page * limit >= total} onClick={() => onPage(page + 1)}>Next</button>
            </div>
        </div>
    );
}

export function ThemeToggle() {
    const [dark, setDark] = useState(() => localStorage.getItem('parklane-theme') === 'dark');
    useEffect(() => {
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        localStorage.setItem('parklane-theme', dark ? 'dark' : 'light');
    }, [dark]);
    return (
        <button type="button" className="secondary" aria-label="Toggle light or dark mode" onClick={() => setDark(x => !x)}>
            {dark ? '☀ Light' : '◐ Dark'}
        </button>
    );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);
    const notify = (message, kind = 'info') => {
        const id = Date.now() + Math.random();
        setToasts(t => [...t.slice(-3), { id, message, kind }]);
        setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000);
    };
    return (
        <ToastContext.Provider value={notify}>
            {children}
            {toasts.length > 0 && (
                <div className="toast-stack" role="status" aria-live="polite">
                    {toasts.map(t => <div key={t.id} className={'toast ' + t.kind}>{t.message}</div>)}
                </div>
            )}
        </ToastContext.Provider>
    );
}
