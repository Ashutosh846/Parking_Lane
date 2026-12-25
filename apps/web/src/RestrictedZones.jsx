import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, get, qs, send } from './api';
import { Title, Field, State, useLoad, PageNav, ErrorNote, fmtDate, VIDARBHA_DISTRICTS } from './ui';
import { MapView, MapEditor } from './Map';
import { useAuth } from './Auth';

function ZoneEditor({ zone, report }) {
    const { user } = useAuth();
    const [name, setName] = useState(zone?.name || (report ? 'Protected residential entrance' : ''));
    const [reason, setReason] = useState(zone?.reason || (report ? 'Blocked residential entrance' : ''));
    const [boundary, setBoundary] = useState(zone?.boundary);
    const [active, setActive] = useState(zone?.active ?? true);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const coordinates = report?.coordinates?.coordinates || zone?.boundary?.coordinates?.[0]?.[0]?.[0];
    const initialCenter = coordinates
        ? [coordinates[1],coordinates[0]]
        : VIDARBHA_DISTRICTS.find(d => d.name === user.jurisdiction?.districts?.[0])?.center || [21.1498,79.0806];
    async function save(e) {
        e.preventDefault();
        setError(null); setBusy(true);
        try {
            const payload = {name,reason,boundary,active};
            const saved = zone
                ? await send('/staff/restricted-zones/' + zone._id, 'PATCH', {...payload,version:zone.version})
                : await send('/staff/restricted-zones', 'POST', {...payload,...(report ? {sourceReportId:report._id} : {})});
            setResult(saved);
        } catch (err) { setError(err); }
        finally { setBusy(false); }
    }
    if (result) return <section className="panel form-stack" role="status">
        <h2>Restricted zone saved</h2>
        <p>{result.zone.name} · {result.zone.active ? 'Active' : 'Inactive'}</p>
        <p>{result.affectedParking} currently published parking area(s) overlap this active zone. They will not be offered for public navigation while restricted.</p>
        {report && <p>The report is linked to the restriction. Confirm the entrance is clear before marking it resolved.</p>}
        <div className="flex flex-wrap gap-2"><Link to="/staff/restricted-zones" className="primary">Restricted zones</Link><Link to="/staff/reports" className="secondary">Citizen reports</Link></div>
    </section>;
    return <form className="form-stack panel" onSubmit={save}>
        {report && <div className="report-location">
            <b>Reported blocked entrance</b>
            <p>{report.reference} · {report.district} · {fmtDate(report.createdAt)}</p>
            <p>{report.description}</p>
            <p>Coordinates: {coordinates[1].toFixed(6)}, {coordinates[0].toFixed(6)}</p>
            <p className="muted">The map opens at this point. Draw the protected area around the entrance, not the entire neighbourhood.</p>
        </div>}
        <Field label="Zone name (visible on public map)"><input required minLength={2} maxLength={150} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Protected entrance near lane 2" /></Field>
        <Field label="Reason"><textarea required minLength={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why should parking be restricted here?" /></Field>
        <MapEditor boundary={zone?.boundary} initialCenter={initialCenter} initialZoom={coordinates ? 18 : 14}
            areaMode restrictedMode enableArcgis showRestrictedZones excludeZoneId={zone?._id}
            referencePoint={report?.coordinates} onChange={d=>setBoundary(d.boundary)} />
        {zone && <label className="check"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)} /> Active no-parking zone</label>}
        <p className="muted">Active restrictions are displayed in red on the public map and block overlapping parking listings. Add only verified, authorized restrictions. No citizen contact or photo is published.</p>
        <ErrorNote error={error} />
        <div className="flex flex-wrap gap-2">
            <button className="primary" disabled={busy || !boundary}>{busy ? 'Saving…' : zone ? 'Update restricted zone' : 'Save restricted zone'}</button>
            <Link className="secondary" to={report ? '/staff/reports' : '/staff/restricted-zones'}>Cancel</Link>
        </div>
    </form>;
}

function ZoneEditorPage({ zoneId, reportId }) {
    const s = useLoad(async () => {
        if (zoneId) {
            const zone = await get('/staff/restricted-zones/' + zoneId);
            const report = zone.sourceReportId ? await get('/staff/reports/' + zone.sourceReportId).catch(() => null) : null;
            return {zone,report};
        }
        if (reportId) return {report:await get('/staff/reports/' + reportId)};
        return {};
    }, [zoneId,reportId]);
    return <>
        <Link to="/staff/restricted-zones">← Restricted zones</Link>
        <Title title={zoneId ? 'Edit restricted zone' : reportId ? 'Protect reported entrance' : 'Add restricted zone'} />
        <State state={s}>{({zone,report}) => (
            !zone && report?.restrictedZoneId ? <section className="panel">This report already has a restriction. <Link to={'/staff/restricted-zones?zoneId='+report.restrictedZoneId}>View zone</Link></section>
            : !zone && report && (!report.coordinates || report.category !== 'BLOCKED_ENTRANCE' || ['REJECTED','DUPLICATE'].includes(report.status))
            ? <section className="panel">This report cannot be used to create a restricted zone. <Link to="/staff/reports">Back to reports</Link></section>
            : <ZoneEditor key={zone?._id || report?._id || 'new'} zone={zone} report={report} />
        )}</State>
    </>;
}

function ZoneList() {
    const [active,setActive] = useState('');
    const [page,setPage] = useState(1);
    const s = useLoad(()=>api('/staff/restricted-zones?' + qs({active,page,limit:20})), [active,page]);
    return <>
        <Title title="Restricted zones" subtitle="Manage no-parking areas and protected residential entrances." />
        <div className="toolbar">
            <Link to="/staff/restricted-zones?new=1" className="primary">+ Add restricted zone</Link>
            <Field label="Status"><select value={active} onChange={e=>{setActive(e.target.value);setPage(1);}}><option value="">All zones</option><option value="true">Active</option><option value="false">Inactive</option></select></Field>
            <button type="button" className="secondary" onClick={s.reload}>Refresh</button>
        </div>
        <State state={s}>{r=><div className="form-stack">
            <div className="inventory-map"><MapView restrictedZones={r.data} fitRestricted enableArcgis /></div>
            {r.data.map(z=><article className="panel form-stack" key={z._id}>
                <div className="flex justify-between gap-2"><b>{z.name}</b><span className={'status '+(z.active ? 'suspended' : 'deactivated')}>{z.active ? 'Active restriction' : 'Inactive'}</span></div>
                <p>{z.reason}</p><small className="muted">{z.district} · Updated {fmtDate(z.updatedAt)}</small>
                {z.sourceReportId && <small>Linked to a citizen report</small>}
                <Link className="secondary" to={'/staff/restricted-zones?zoneId='+z._id}>Edit zone / change status</Link>
            </article>)}
            {!r.data.length && <p className="empty">No restricted zones in this selection.</p>}
            <PageNav page={page} total={r.meta.total} limit={20} onPage={setPage}/>
        </div>}</State>
    </>;
}

export function RestrictedZones() {
    const [params] = useSearchParams();
    const zoneId = params.get('zoneId'), reportId = params.get('reportId');
    return zoneId || reportId || params.has('new')
        ? <ZoneEditorPage key={zoneId || reportId || 'new'} zoneId={zoneId} reportId={reportId} />
        : <ZoneList />;
}
