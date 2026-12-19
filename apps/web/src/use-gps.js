import { useState, useRef, useEffect } from 'react';
import { getGps } from './gps';

export function useGps() {
    const [busy, setBusy] = useState(false), [error, setError] = useState(null);
    const active = useRef(true), pending = useRef(false);
    useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
    async function locate(onPosition) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true); setError(null);
        try {
            const pos = await getGps(undefined, undefined, { highAccuracy: false });
            if (active.current) await onPosition(pos);
        } catch (e) { if (active.current) setError(e); }
        finally { pending.current = false; if (active.current) setBusy(false); }
    }
    return { busy, error, locate };
}
