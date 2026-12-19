import React, { useEffect, useRef, useState } from 'react';
import { get, qs } from './api';
import { measureBoundary, lookupPoint, matchingAreas } from './parking-geometry';

const fields = ['district','division','taluka','city','locality','lane','address','ward'];
// Only completed user drawings (or explicit refresh) trigger a debounced lookup.
export function useParkingSurvey(form, setForm, areas = null) {
    const [request, setRequest] = useState(0);
    const [status,setStatus] = useState(null);
    const lastKey=useRef(''), lastStatus=useRef(null);
    const point=lookupPoint(form);
    const key=point ? point.map(n=>n.toFixed(5)).join(',') : '';
    const formRef=useRef(form); formRef.current=form;
    const previous=useRef({});
    const changeGeometry = d => {
        setForm(old=>{
            const next={...old,...d};
            if (areas) {
                const matches=matchingAreas(areas,next);
                const chosen=matches.find(a=>a._id===old.areaId) || (matches.length===1 ? matches[0] : null);
                const existing=areas.find(a=>a._id===old.areaId);
                if (chosen) {
                    next.areaId=chosen._id;
                    for(const k of ['district','division','taluka','city','ward','locality']) if(chosen[k] && (chosen._id!==old.areaId || !old[k])) next[k]=chosen[k];
                } else if(existing?.boundary && next.boundary) next.areaId='';
            }
            return next;
        });
        setRequest(n=>n+1);
    };
    const refresh=()=>{ lastKey.current=''; setRequest(n=>n+1); };
    useEffect(()=>{
        if(!request || !key) { if(!key) setStatus(null); return; }
        if(lastKey.current===key) { setStatus(lastStatus.current); return; }
        const controller=new AbortController();
        const snapshot=formRef.current;
        setStatus({ kind:'loading', message:'Finding address from the drawn parking location…' });
        const timer=setTimeout(async()=>{
            try {
                const [lng,lat]=key.split(',').map(Number);
                const result=await get('/public/location-details?'+qs({lat,lng}),{signal:controller.signal});
                if(controller.signal.aborted) return;
                const data=result.details || {};
                const previousValues=previous.current;
                setForm(old=>{
                    // Never overwrite a field typed or changed while the lookup was running.
                    const next={...old};
                    for(const k of fields) {
                        if(!(k in old)) continue;
                        if(old[k] === snapshot[k] && data[k]) next[k]=data[k];
                        else if(old[k] === snapshot[k] && previousValues[k] && old[k]===previousValues[k] && !data[k]) next[k]='';
                    }
                    if(data.district && old.district!==data.district && !data.taluka && old.taluka===snapshot.taluka) next.taluka='';
                    return next;
                });
                previous.current=data;
                lastKey.current=key;
                const message={kind:result.source==='osm'?'success':'notice',message:result.source==='osm'?'Location details detected. Review them before saving.':result.message || 'District detected from map boundaries. Complete unavailable address details manually.'};
                lastStatus.current=message; setStatus(message);
            }catch(e){
                if(!controller.signal.aborted) setStatus({kind:'error',message:e.message || 'Could not detect the address. Enter it manually or retry.'});
            }
        },650);
        return()=>{clearTimeout(timer);controller.abort();};
    },[key,request]);
    return { changeGeometry, refresh, status, point, measurement:measureBoundary(form.boundary) };
}
export function SurveyMeasurement({ survey }) {
    const m=survey.measurement;
    return <section className="notice mt-3" aria-live="polite">
        <h3>Measured parking boundary</h3>
        <div className="facts">
            <div><span>Parking area</span><b>{m.polygons.length ? m.area.toLocaleString('en-IN')+' m²' : 'Draw a boundary'}</b></div>
            <div><span>Area (sq ft)</span><b>{m.polygons.length ? (m.area*10.7639).toLocaleString('en-IN',{maximumFractionDigits:1})+' ft²' : '—'}</b></div>
            <div><span>Total perimeter</span><b>{m.polygons.length ? m.perimeter.toLocaleString('en-IN')+' m' : '—'}</b></div>
            <div><span>Mapped sections</span><b>{m.polygons.length}</b></div>
        </div>
        {!!m.polygons.length && <details><summary>Individual edge measurements</summary>{m.polygons.map((p,i)=><p key={i} className="muted">Section {i+1}: {p.edges.map((edge,j)=>'Edge '+(j+1)+': '+edge+' m').join(' · ')}</p>)}</details>}
        {survey.point && <p className="muted">Address lookup point: {survey.point[1].toFixed(5)}, {survey.point[0].toFixed(5)}</p>}
        {survey.status && <p role="status" className={survey.status.kind==='error'?'error':'muted'}>{survey.status.message}</p>}
        {survey.point && <button type="button" className="secondary mt-2" disabled={survey.status?.kind==='loading'} onClick={survey.refresh}>Refresh location details</button>}
        <small className="muted block mt-2">Measurements are map-derived estimates. Road width and clear usable road width must be measured on site. Address lookup uses the drawn parking location, not the GPS marker; address data © OpenStreetMap contributors.</small>
    </section>;
}
