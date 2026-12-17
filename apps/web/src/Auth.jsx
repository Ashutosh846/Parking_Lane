import React, { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { onSession, refresh, login, logout, send, clearSession } from './api';
import { Brand, ErrorNote, Field, R, Title, statusLabel } from './ui';
import {ThemeToggle} from './ui';
const Context = createContext(null);
export const useAuth = () => useContext(Context);
export function AuthProvider({ children }) { const [user, setUser] = useState(null), [loading, setLoading] = useState(true); useEffect(() => { const off = onSession(setUser); refresh().catch(() => { }).finally(() => setLoading(false)); return off; }, []); return <Context.Provider value={{ user, loading }}>{children}</Context.Provider>; }
export function Login() { const { user, loading } = useAuth(), nav = useNavigate(), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false); if (!loading && user)
    return <Navigate to={user.mustChangePassword ? '/staff/profile' : '/staff/dashboard'} replace/>; async function submit(e) { e.preventDefault(); setBusy(true); setError(null); try {
    const u = await login(email, password);
    nav(u.mustChangePassword ? '/staff/profile' : '/staff/dashboard', { replace: true });
}
catch (e) {
    setError(e);
}
finally {
    setBusy(false);
} } return <main className="login-screen"><section className="login-visual"><Brand /><div><h1>Better parking.<br />Clearer roads.</h1><p>Municipal parking registration and verification workspace.</p></div><p>ParkLane · Nagpur</p></section><section className="login-body"><form className="panel login-form" onSubmit={submit}><h1>Authority sign in</h1><p className="muted">For authorized NMC, Traffic Police and survey staff.</p><ErrorNote error={error}/><Field label="Email address"><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required/></Field><Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required/></Field><button className="primary w-full" disabled={busy || loading}>{busy ? 'Signing in…' : 'Sign in'}</button><NavLink className="text-brand text-center" to="/">Back to public map</NavLink></form></section></main>; }
export function Guard({ roles, children }) { const { user, loading } = useAuth(), loc = useLocation(); if (loading)
    return <div className="center">Checking session…</div>; if (!user)
    return <Navigate to="/staff/login" replace/>; if (user.mustChangePassword && loc.pathname !== '/staff/profile')
    return <Navigate to="/staff/profile" replace/>; if (roles && !roles.includes(user.role))
    return <Navigate to="/403" replace/>; return children || <Outlet />; }
const links = [['Citizen reports','/staff/reports',[R.A]],['Analytics','/staff/analytics',[R.A]],['Overview', '/staff/dashboard', [R.A, R.T, R.S]], ['Parking areas', '/staff/parking', [R.A, R.T, R.S]], ['Add parking', '/staff/parking/new', [R.A, R.S]], ['Review queue', '/staff/reviews', [R.T]], ['Survey areas', '/staff/areas', [R.A]], ['Staff users', '/staff/users', [R.A]], ['Audit history', '/staff/audit', [R.A, R.T, R.S]], ['My profile', '/staff/profile', [R.A, R.T, R.S]]];
export function StaffLayout() { const { user } = useAuth(), [open, setOpen] = useState(false), [error, setError] = useState(null), nav = useNavigate(); async function exit() { try {
    await logout();
    nav('/staff/login');
}
catch (e) {
    setError(e);
} } return <div className="staff-shell"><aside className={'sidebar ' + (open ? 'open' : '')}><Brand /><span className="side-heading">AUTHORITY WORKSPACE</span><nav>{links.filter(([l, p, r]) => r.includes(user.role) && (!user.mustChangePassword || p === '/staff/profile')).map(([l, p]) => <NavLink key={p} end={p === '/staff/parking'} to={p} onClick={() => setOpen(false)}>{l}</NavLink>)}</nav><div className="sidebar-bottom"><div>{user.name}</div><small>{statusLabel(user.role)}</small><button onClick={exit} className="secondary">Sign out</button></div></aside><section className="staff-main"><header className="staff-header"><button className="secondary menu-button" aria-label="Toggle menu" onClick={() => setOpen(x => !x)}>☰</button><span className="muted">Nagpur · Authority workspace</span><div className="flex gap-2"><ThemeToggle/><NavLink className="secondary" to="/" target="_blank">Public map ↗</NavLink></div></header><ErrorNote error={error}/><main className="staff-content"><Outlet /></main></section></div>; }
export function Profile() { const { user } = useAuth(), nav = useNavigate(), [currentPassword, setCurrent] = useState(''), [newPassword, setNew] = useState(''), [confirm, setConfirm] = useState(''), [error, setError] = useState(null), [busy, setBusy] = useState(false); async function submit(e) { e.preventDefault(); setError(null); if (newPassword !== confirm)
    return setError(new Error('Passwords do not match')); setBusy(true); try {
    await send('/auth/password', 'PATCH', { currentPassword, newPassword });
    clearSession();
    nav('/staff/login', { replace: true });
}
catch (e) {
    setError(e);
}
finally {
    setBusy(false);
} } return <><Title title="My profile"/><div className="panel max-w-xl"><h2>{user.name}</h2><p>{user.email}</p><p className="muted">{statusLabel(user.role)}</p>{user.mustChangePassword && <div className="notice">Change your temporary password before accessing the workspace.</div>}<form className="form-stack mt-4" onSubmit={submit}><h2>Change password</h2><ErrorNote error={error}/><Field label="Current password"><input required type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrent(e.target.value)}/></Field><Field label="New password (12+ characters)"><input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={e => setNew(e.target.value)}/></Field><Field label="Confirm password"><input required type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)}/></Field><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password and sign in again'}</button></form></div></>; }
