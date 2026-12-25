import { useEffect } from 'react';
import { api } from './api';
import { useLoad } from './ui';

export const EMPTY_ZONES = Object.freeze([]);
export async function fetchPublicRestrictedZones() {
    const zones = [];
    let page = 1;
    for (;;) {
        const r = await api('/public/restricted-zones?limit=100&page=' + page);
        zones.push(...r.data);
        if (!r.data.length || zones.length >= r.meta.total) return zones;
        page++;
    }
}

export function usePublicRestrictedZones(enabled) {
    const state = useLoad(() => enabled ? fetchPublicRestrictedZones() : Promise.resolve(EMPTY_ZONES), [enabled]);
    useEffect(() => {
        if (!enabled) return;
        const refresh = () => { if (!document.hidden) state.reload(); };
        window.addEventListener('focus', refresh);
        const timer = setInterval(refresh, 30000);
        return () => { window.removeEventListener('focus', refresh); clearInterval(timer); };
    }, [enabled]);
    return { zones: enabled ? state.data || EMPTY_ZONES : EMPTY_ZONES, error: enabled ? state.error : null };
}
