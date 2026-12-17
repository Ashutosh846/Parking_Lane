// Keep original query arguments, but never pass the internal routing argument to Zod.
export function apiRequestUrl(raw) {
    const url = new URL(raw || '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/v1/')) {
        if (url.pathname !== '/api/handler') return null;
        const paths = url.searchParams.getAll('__pl_route');
        if (paths.length !== 1 || !/^[A-Za-z0-9_./-]+$/.test(paths[0]) || paths[0].split('/').some(p=>p==='..'||p==='.')) return null;
        url.pathname = '/api/v1/' + paths[0];
    }
    url.searchParams.delete('__pl_route');
    return url.pathname + url.search;
}
