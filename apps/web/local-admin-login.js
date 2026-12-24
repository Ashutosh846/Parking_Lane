// Local Vite development middleware. Credentials stay in the Node process.
// This module is not imported by the browser or included in a production build.
export const LOCAL_ADMIN_PATH = '/__parklane/local-admin-login';
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const hosts = new Set(['localhost:3006', '127.0.0.1:3006', '[::1]:3006']);

export function isLocalAdminRequest(req) {
    const host = req.headers.host;
    return req.method === 'POST' && loopback.has(req.socket.remoteAddress) &&
        hosts.has(host) && req.headers.origin === 'http://' + host &&
        (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin');
}

function error(res, status, message) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ success: false, error: { message } }));
}

export function localAdminLoginPlugin({email, password, apiOrigin, fetchImpl = fetch}) {
    return {
        name: 'parklane-local-admin-login',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
                if (req.url !== LOCAL_ADMIN_PATH) return next();
                if (!isLocalAdminRequest(req)) return error(res, 403, 'Local development sign-in only.');
                if (!email || !password) return error(res, 503, 'Local admin credentials are not configured.');
                try {
                    const upstream = await fetchImpl(apiOrigin + '/api/v1/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Origin: req.headers.origin },
                        body: JSON.stringify({ email, password }),
                        redirect: 'error',
                        signal: AbortSignal.timeout(15000)
                    });
                    const result = await upstream.json();
                    if (upstream.ok && result.success && result.data?.user?.role !== 'NMC_ADMIN') {
                        return error(res, 403, 'Configured account is not an NMC Admin.');
                    }
                    const cookies = upstream.headers.getSetCookie();
                    if (cookies.length) res.setHeader('Set-Cookie', cookies);
                    res.statusCode = upstream.status;
                    res.setHeader('Content-Type', 'application/json');
                    res.setHeader('Cache-Control', 'no-store');
                    res.end(JSON.stringify(result));
                } catch {
                    return error(res, 502, 'Cannot connect to the local ParkLane API.');
                }
            });
        }
    };
}
