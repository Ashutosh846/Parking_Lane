import React, { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { onSession, refresh, login, logout, send, clearSession } from './api';
import { Brand, ErrorNote, Field, R, Title, statusLabel, ThemeToggle } from './ui';
import { staffLandingPath, staffNavigation } from './staff-navigation';
import { signInAsDemoAdmin, signInAsDemoTraffic } from './demo-admin-login';

const Context = createContext(null);
export const useAuth = () => useContext(Context);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        const off = onSession(setUser);
        refresh().catch(() => {}).finally(() => setLoading(false));
        return off;
    }, []);
    return <Context.Provider value={{ user, loading }}>{children}</Context.Provider>;
}

export function Login() {
    const { user, loading } = useAuth();
    const nav = useNavigate();
    const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false);

    if (!loading && user) {
        if (user.role === R.O) return <Navigate to="/owner/dashboard" replace />;
        return <Navigate to={staffLandingPath(user)} replace />;
    }

    async function signIn(request) {
        setBusy(true);
        setError(null);
        try {
            const u = await request();
            if (u.role === R.O) nav('/owner/dashboard', { replace: true });
            else nav(staffLandingPath(u), { replace: true });
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    }

    function submit(e) {
        e.preventDefault();
        return signIn(() => login(email, password));
    }

    function quickLogin() {
        return signIn(() => signInAsDemoAdmin(login));
    }

    return (
        <main className="login-screen">
            <section className="login-visual">
                <Brand />
                <div><h1>Parking management</h1><p>Register and verify designated parking areas.</p></div>
                <p>ParkLane · Vidarbha Authority</p>
            </section>
            <section className="login-body">
                <form className="panel login-form" onSubmit={submit}>
                    <h1>Authority sign in</h1>
                    <p className="muted">For authorized Regional/Municipal Admins, Traffic Police and Survey Officers.</p>
                    <ErrorNote error={error} />
                    <Field label="Email address"><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></Field>
                    <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></Field>
                    <button className="primary w-full" disabled={busy || loading}>{busy ? 'Signing in…' : 'Sign in'}</button>
                    <button type="button" className="secondary w-full" disabled={busy || loading} onClick={quickLogin}>
                        NMC Admin — Quick sign in
                    </button>
                    <button type="button" className="secondary w-full" disabled={busy || loading} onClick={() => signIn(() => signInAsDemoTraffic(login))}>
                        Traffic Police — Quick sign in
                    </button>
                    <div className="flex justify-between text-sm mt-2">
                        <NavLink className="text-brand underline" to="/owner/login">Shop Owner login</NavLink>
                        <NavLink className="text-brand underline" to="/">Public map</NavLink>
                    </div>
                </form>
            </section>
        </main>
    );
}

export function Guard({ roles, children }) {
    const { user, loading } = useAuth();
    const loc = useLocation();
    if (loading) return <div className="center">Checking session…</div>;
    if (!user) return <Navigate to="/staff/login" replace />;
    if (user.role === R.O) return <Navigate to="/owner/dashboard" replace />;
    if (user.mustChangePassword && loc.pathname !== '/staff/profile') return <Navigate to="/staff/profile" replace />;
    if (roles && !roles.includes(user.role)) return <Navigate to="/403" replace />;
    return children || <Outlet />;
}

export function StaffLayout() {
    const { user } = useAuth();
    const [open, setOpen] = useState(false), [error, setError] = useState(null);
    const nav = useNavigate();

    async function exit() {
        try { await logout(); nav('/staff/login'); }
        catch (e) { setError(e); }
    }

    const jLabel = user.jurisdiction?.level === 'DISTRICT' && user.jurisdiction?.districts?.length
        ? `${user.jurisdiction.districts.join(', ')} jurisdiction`
        : 'Vidarbha region';

    return (
        <div className="staff-shell">
            <aside className={'sidebar ' + (open ? 'open' : '')}>
                <Brand />
                <span className="side-heading">AUTHORITY WORKSPACE</span>
                <nav>
                    {staffNavigation(user)
                        .map(([l, p]) => <NavLink key={p} end={p === '/staff/parking'} to={p} onClick={() => setOpen(false)}>{l}</NavLink>)}
                </nav>
                <div className="sidebar-bottom">
                    <div>{user.name}</div>
                    {user.role !== R.A && <>
                        <small>{statusLabel(user.role)}</small>
                        <small>{jLabel}</small>
                    </>}
                    <button onClick={exit} className="secondary">Sign out</button>
                </div>
            </aside>
            <section className="staff-main">
                <header className="staff-header">
                    <button className="secondary menu-button" aria-label="Toggle menu" onClick={() => setOpen(x => !x)}>☰</button>
                    <span className="muted">{user.role === R.A ? 'Authority workspace' : `Vidarbha · Authority workspace (${jLabel})`}</span>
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

export function Profile({ loginPath = '/staff/login' }) {
    const { user } = useAuth();
    const nav = useNavigate();
    const [currentPassword, setCurrent] = useState(''), [newPassword, setNew] = useState(''), [confirm, setConfirm] = useState('');
    const [error, setError] = useState(null), [busy, setBusy] = useState(false);

    async function submit(e) {
        e.preventDefault();
        setError(null);
        if (newPassword !== confirm) return setError(new Error('Passwords do not match'));
        setBusy(true);
        try {
            await send('/auth/password', 'PATCH', { currentPassword, newPassword });
            clearSession();
            nav(loginPath, { replace: true });
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Title title="My profile" />
            <div className="panel max-w-xl">
                <h2>{user.name}</h2>
                <p>{user.email}</p>
                <p className="muted">{statusLabel(user.role)}</p>
                {user.mustChangePassword && <div className="notice">Change your temporary password before accessing the workspace.</div>}
                <form className="form-stack mt-4" onSubmit={submit}>
                    <h2>Change password</h2>
                    <ErrorNote error={error} />
                    <Field label="Current password"><input required type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrent(e.target.value)} /></Field>
                    <Field label="New password (12+ characters)"><input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={e => setNew(e.target.value)} /></Field>
                    <Field label="Confirm password"><input required type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
                    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password and sign in again'}</button>
                </form>
            </div>
        </>
    );
}
