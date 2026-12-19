// Only request location after a user action. Do not read/cache coordinates in storage.
// One native request chain per tab, shared by the public map, editors and reports.
const inFlight = new WeakMap();

async function permissionState(nav) {
    try { return (await nav.permissions?.query({ name:'geolocation' }))?.state || 'unknown'; }
    catch { return 'unknown'; }
}

function policyAllowsLocation() {
    try {
        const doc=globalThis.document;
        return (doc?.permissionsPolicy || doc?.featurePolicy)?.allowsFeature('geolocation');
    } catch { return undefined; }
}

function describeFailure(error, state, policy) {
    const code=error?.code ?? 'unknown';
    const detail=String(error?.message || 'No browser error text').slice(0,250);
    let reason;
    if(code===1) {
        reason=policy===false ? 'This page’s Permissions Policy blocks GPS.'
            : state==='denied' ? 'Browser location permission is denied. Enable location and retry.'
            : state==='granted' ? 'Browser permission is granted, but the device rejected the location request.'
            : 'The native browser location request was denied.';
    } else if(code===2) reason='Location is currently unavailable. Please retry or select a point on the map.';
    else if(code===3) reason='GPS request timed out. Please retry or select a point on the map.';
    else reason='GPS request failed. Please retry.';
    const result=Error(reason+' (GPS code '+code+'; permission: '+state+'; native reason: '+detail+')');
    result.code=code;
    return result;
}

async function requestPosition(nav, highAccuracy) {
    // Original working public-map request options; the editor uses normal accuracy first.
    // maximumAge is omitted, which uses the native default (fresh location).
    const read=high=>new Promise((resolve,reject)=>{
        nav.geolocation.getCurrentPosition(resolve,reject,{ enableHighAccuracy:high, timeout:10000 });
    });
    try { return await read(highAccuracy); }
    catch(first) {
        const state=await permissionState(nav);
        const policy=policyAllowsLocation();
        // Never re-prompt or bypass genuinely denied permission. If the browser explicitly
        // reports granted but its location provider fails, try the alternate accuracy once.
        const canRetry=policy!==false && state!=='denied' && (first?.code===2 || first?.code===3 || (first?.code===1 && state==='granted'));
        if(!canRetry) throw describeFailure(first,state,policy);
        try { return await read(!highAccuracy); }
        catch(last) { throw describeFailure(last,await permissionState(nav),policyAllowsLocation()); }
    }
}

export async function getGps(nav=globalThis.navigator, secure=globalThis.isSecureContext, {highAccuracy=true}={}) {
    if(secure===false) throw Error('GPS requires HTTPS or localhost. Open this site securely and retry.');
    if(!nav?.geolocation) throw Error('GPS is not supported on this device. Choose a location on the map.');
    if(inFlight.has(nav)) return inFlight.get(nav);
    const task=requestPosition(nav,highAccuracy);
    inFlight.set(nav,task);
    try { return await task; }
    finally { if(inFlight.get(nav)===task) inFlight.delete(nav); }
}
