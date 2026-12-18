const base = import.meta.env.VITE_API_BASE_URL || '/api/v1';
let token = null, refreshTask = null;
const listeners = new Set();
export const onSession = fn => { listeners.add(fn); return () => listeners.delete(fn); };
function session(data) {
    token = data?.accessToken || null;
    for (const fn of listeners) fn(data?.user || null);
}
export function setSessionData(data) { session(data); }

export class ApiError extends Error {
    constructor(status, error) {
        super(error?.message || `Request failed (${status})`);
        this.status = status;
        this.code = error?.code;
        this.fields = error?.fields;
    }
}

async function raw(path, opts = {}) {
    const { body, headers, binary, ...rest } = opts;
    let response;
    try {
        response = await fetch(base + path, {
            ...rest,
            credentials: 'include',
            headers: {
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...headers
            },
            ...(binary !== undefined ? { body: binary } : body !== undefined ? { body: JSON.stringify(body) } : {})
        });
    } catch (err) {
        if (err?.name === 'AbortError') throw err;
        throw new ApiError(0, { message: 'Cannot connect to ParkLane. Check your connection or the API deployment.' });
    }
    let result;
    try {
        result = await response.json();
    } catch {
        throw new ApiError(response.status, {
            message: response.status === 413 ? 'Image exceeds the hosted upload limit. Choose a smaller file.' : 'Unexpected server response'
        });
    }
    if (!response.ok || !result.success) throw new ApiError(response.status, result.error);
    return result;
}

export async function refresh() {
    if (!refreshTask) {
        refreshTask = raw('/auth/refresh', { method: 'POST' })
            .then(r => { session(r.data); return r.data.user; })
            .catch(e => { session(null); throw e; })
            .finally(() => { refreshTask = null; });
    }
    return refreshTask;
}

export async function login(email, password) {
    const r = await raw('/auth/login', { method: 'POST', body: { email, password } });
    session(r.data);
    return r.data.user;
}

export async function logout() {
    await raw('/auth/logout', { method: 'POST' });
    session(null);
}

export function clearSession() { session(null); }

export async function api(path, opts = {}) {
    try {
        return await raw(path, opts);
    } catch (e) {
        if (e.status === 401 && (path.startsWith('/staff') || path.startsWith('/owners') || path === '/auth/password' || path === '/auth/me')) {
            await refresh();
            return raw(path, opts);
        }
        throw e;
    }
}

export const get = async (path, opts) => (await api(path, opts)).data;
export const send = async (path, method, body, headers) => (await api(path, { method, body, headers })).data;
export const qs = obj => new URLSearchParams(Object.entries(obj).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();
export const uploadImage = async (path, file, version) => (await api(path, { method: 'POST', binary: file, headers: { 'Content-Type': file.type, 'If-Match': String(version) } })).data;
export const mediaUrl = url => url?.startsWith('/api/v1/') ? base.replace(/\/$/, '') + url.slice('/api/v1'.length) : url;
