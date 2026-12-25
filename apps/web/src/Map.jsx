import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useGps } from './use-gps';
import { satelliteConfig } from './satellite-config';
import { EMPTY_ZONES, usePublicRestrictedZones } from './restricted-zones-api';
import { lookupPoint } from './parking-geometry';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import '@geoman-io/leaflet-geoman-free';
import '@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css';

export const VIDARBHA_CENTER = [20.75, 78.35];
export const VIDARBHA_BBOX = '75.95,18.70,80.95,21.80';
export const CITY = VIDARBHA_CENTER;
export const CITY_BBOX = VIDARBHA_BBOX;

const exitIcon = L.divIcon({ className: 'entrance-icon exit-icon', html: 'X', iconSize: [29, 29], iconAnchor: [14, 14] });
const validPoint = p => Array.isArray(p?.coordinates) && p.coordinates.length === 2 && p.coordinates.every(Number.isFinite) && Math.abs(p.coordinates[0]) <= 180 && Math.abs(p.coordinates[1]) <= 90;
const palette = { green: '#10b981', blue: '#3b82f6', amber: '#f59e0b', red: '#ef4444', gray: '#64748b', purple: '#8b5cf6' };

function zoneColor(p) {
    if (['INACTIVE', 'DEACTIVATED'].includes(p.status)) return palette.gray;
    if (p.status === 'SUSPENDED' || p.safetyFlag?.active || p.ownerClosure?.active || /closure|closed|warning/i.test(p.permission?.label || '')) return palette.red;
    if (p.status && p.status !== 'PUBLISHED') return palette.purple;
    if (p.isDemo) return palette.gray;
    if (p.permission?.allowed === false || p.timing?.mode === 'SCHEDULED') return palette.amber;
    return p.fee?.type === 'PAID' ? palette.blue : palette.green;
}

const entranceIcon = L.divIcon({ className: 'entrance-icon', html: 'E', iconSize: [29, 29], iconAnchor: [14, 14] });
const pointIcon = L.divIcon({ className: 'location-icon', html: '', iconSize: [18, 18], iconAnchor: [9, 9] });

function init(node, setTileState, center = VIDARBHA_CENTER, zoom = 7, { enableArcgis = false, defaultSatellite = false, layerControlPosition = 'topright' } = {}) {
    const m = L.map(node, { center, zoom, minZoom: 6, maxZoom: 19, zoomControl: false, preferCanvas: true });
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    const street = L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    });
    function track(layer) {
        let errors = 0;
        layer.on('loading', () => { errors = 0; if (m.hasLayer(layer)) setTileState?.('loading'); });
        layer.on('tileerror', () => { errors++; if (m.hasLayer(layer)) setTileState?.('error'); });
        layer.on('load', () => { if (m.hasLayer(layer)) setTileState?.(errors ? 'error' : 'ready'); });
        return layer;
    }
    track(street);
    const imagery = satelliteConfig(import.meta.env, enableArcgis);
    if (imagery) {
        const sat = track(L.tileLayer(imagery.url, { maxZoom: 19, attribution: imagery.attribution }));
        L.control.layers({ 'Street map': street, 'Satellite': sat }, null, { position: layerControlPosition, collapsed: false }).addTo(m);
        // If every tile in the first automatic satellite load fails, give the user a usable street map.
        // Subsequent manual layer choices are respected.
        let initialAttempt = defaultSatellite, loaded = 0;
        sat.on('tileload', () => { loaded++; });
        sat.on('load', () => {
            if (!initialAttempt) return;
            initialAttempt = false;
            if (m.hasLayer(sat) && loaded === 0) {
                m.removeLayer(sat);
                street.addTo(m);
            }
        });
        (defaultSatellite ? sat : street).addTo(m);
        m.on('baselayerchange', () => { initialAttempt = false; });
    } else {
        street.addTo(m);
    }
    return m;
}

const noParkingIcon = L.divIcon({
    className:'restricted-zone-pin', html:'<span class="no-parking-symbol" aria-hidden="true">P</span>',
    iconSize:[32,32], iconAnchor:[16,16], tooltipAnchor:[0,-17]
});
const restrictedStyle = selected => ({color:'#b91c1c',fillColor:'#ef4444',weight:selected ? 5 : 3,fillOpacity:selected ? .52 : .35});
function safeZoneLabel(z) {
    const span = document.createElement('span');
    span.textContent = 'No parking · ' + (z.name || 'Protected entrance');
    return span;
}

function drawRestrictions(group, zones, excludeId, showLabel = false, {selected, onSelect, pane, renderer} = {}) {
    group.clearLayers();
    for (const z of zones) {
        if (z.active === false || !z.boundary || z._id === excludeId) continue;
        try {
            const layer = L.geoJSON(z.boundary, {
                ...(pane ? {pane} : {}),
                ...(renderer ? {renderer} : {}),
                pmIgnore:true, interactive:showLabel, bubblingMouseEvents:false,
                style:restrictedStyle(z._id === selected)
            }).addTo(group);
            if (showLabel) {
                layer.bindTooltip(safeZoneLabel(z));
                layer.on('click', e => onSelect?.(z,e));
                const coordinates = lookupPoint(z);
                if (validPoint({coordinates})) {
                    const marker = L.marker([coordinates[1],coordinates[0]], {
                        icon:noParkingIcon, title:'No parking — ' + (z.name || 'Restricted zone'),
                        keyboard:true, pmIgnore:true, zIndexOffset:250
                    }).addTo(group);
                    marker.bindTooltip(safeZoneLabel(z));
                    marker.on('click', e => onSelect?.(z,e));
                }
            }
        } catch { /* Skip malformed historical boundaries. */ }
    }
}

function useFullScreen() {
    const [full, setFull] = useState(false);
    useEffect(() => {
        function key(e) { if (e.key === 'Escape') setFull(false); }
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, []);
    return [full, () => setFull(x => !x)];
}

export function MapView({
    records = [], target, radius, selected, onSelect, onBounds, onPick,
    picking = false, fit = false, fullControl = true, routes, origin, demand,
    showLegend = true, districts = [], selectedDistrict = '', onSelectDistrict,
    initialCenter, initialZoom, defaultSatellite = false, fitSelected = false, enableArcgis = false, showRestrictedZones = false, restrictedZones = EMPTY_ZONES, fitRestricted = false, restrictedError, selectedRestricted, onSelectRestricted
}) {
    const node = useRef(), map = useRef(), group = useRef(), boundaryGroup = useRef(), restrictionGroup = useRef(), restrictionRenderer = useRef(), outer = useRef();
    const restricted = usePublicRestrictedZones(showRestrictedZones);
    const visibleZones = showRestrictedZones ? restricted.zones : restrictedZones;
    const zoneError = restrictedError || restricted.error;
    const callbacks = useRef({});
    callbacks.current = { onSelect, onBounds, onPick, picking, onSelectDistrict, onSelectRestricted };
    const [tile, setTile] = useState('loading'), [full, toggle] = useFullScreen();

    useEffect(() => {
        const m = map.current = init(node.current, setTile, initialCenter || VIDARBHA_CENTER, initialZoom || 7, { enableArcgis, defaultSatellite, layerControlPosition: fullControl ? 'topleft' : 'topright' });
        boundaryGroup.current = L.featureGroup().addTo(m);
        m.createPane('restrictedZones').style.zIndex = '425';
        // SVG paths only capture clicks on their actual painted areas, not the entire map canvas.
        restrictionRenderer.current = L.svg({pane:'restrictedZones'});
        restrictionGroup.current = L.featureGroup().addTo(m);
        group.current = L.featureGroup().addTo(m);
        const emit = () => callbacks.current.onBounds?.(m.getBounds().toBBoxString());
        m.on('moveend', emit);
        m.on('click', e => {
            if (callbacks.current.picking) {
                callbacks.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng, name: 'Selected map location' });
            }
        });
        const obs = new ResizeObserver(() => m.invalidateSize({ pan: false }));
        obs.observe(node.current);
        emit(); // The first public query uses the actual initial viewport.
        return () => { obs.disconnect(); m.remove(); map.current = null; };
    }, []);

    useEffect(() => {
        const g = restrictionGroup.current;
        if (!g || !map.current) return;
        drawRestrictions(g, visibleZones, undefined, true, {
            pane:'restrictedZones', renderer:restrictionRenderer.current, selected:selectedRestricted,
            onSelect:(z,e) => {
                if (callbacks.current.picking) {
                    callbacks.current.onPick?.({lat:e.latlng.lat,lng:e.latlng.lng,name:'Selected map location'});
                    return;
                }
                callbacks.current.onSelectRestricted?.(z);
            }
        });
        if (fitRestricted && g.getBounds().isValid()) map.current.fitBounds(g.getBounds(), {padding:[30,30],maxZoom:18});
    }, [visibleZones, fitRestricted, selectedRestricted]);

    useEffect(() => {
        if (!map.current || !selectedRestricted) return;
        const zone = visibleZones.find(z => z._id === selectedRestricted && z.active !== false);
        if (!zone) return;
        const point = lookupPoint(zone);
        if (point) map.current.panTo([point[1],point[0]], {animate:false});
    }, [selectedRestricted]);

    // Render Vidarbha district GeoJSON boundaries and highlight selected district
    useEffect(() => {
        const bg = boundaryGroup.current;
        if (!bg || !map.current) return;
        bg.clearLayers();
        let activeLayer = null;
        for (const d of districts) {
            if (!d.boundary) continue;
            const isSel = selectedDistrict && (d.name.toLowerCase() === selectedDistrict.toLowerCase() || d.code === selectedDistrict);
            const layer = L.geoJSON(d.boundary, {
                style: {
                    color: isSel ? '#0d9488' : '#475569',
                    weight: isSel ? 3 : 1.2,
                    dashArray: isSel ? undefined : '4 4',
                    fillColor: isSel ? '#0d9488' : '#94a3b8',
                    fillOpacity: isSel ? 0.08 : 0.02
                }
            }).addTo(bg);
            layer.bindTooltip(`${d.name} (${d.marathiName})`, { sticky: true });
            if (callbacks.current.onSelectDistrict) {
                layer.on('click', e => {
                    if (callbacks.current.picking) return;
                    L.DomEvent.stopPropagation(e.originalEvent);
                    callbacks.current.onSelectDistrict?.(d.name);
                });
            }
            if (isSel) activeLayer = layer;
        }
        if (activeLayer && !target && activeLayer.getBounds().isValid()) {
            const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            map.current.fitBounds(activeLayer.getBounds(), { padding: [24, 24], animate: !reduced, maxZoom: 11 });
        } else if (!selectedDistrict && !target && !fit && districts.length && bg.getBounds().isValid() && !initialCenter) {
            map.current.fitBounds(bg.getBounds(), { padding: [18, 18], animate: false });
        }
    }, [districts, selectedDistrict, target]);

    useEffect(() => {
        const g = group.current;
        if (!g) return;
        g.clearLayers();
        const cluster = L.markerClusterGroup({ maxClusterRadius: 45, disableClusteringAtZoom: 18 });
        if (records.some(p => validPoint(p.entrance))) g.addLayer(cluster);

        if (demand?.length) {
            const max = Math.max(1, ...demand.map(x => x.count));
            for (const d of demand) {
                const [lat, lng] = String(d._id).split(',').map(Number);
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
                const intensity = d.count / max;
                const c = L.circle([lat, lng], {
                    radius: 300 + intensity * 400,
                    color: '#f97316',
                    weight: 1,
                    fillColor: intensity > .6 ? '#ef4444' : '#f59e0b',
                    fillOpacity: .15 + intensity * .45
                }).addTo(g);
                c.bindTooltip(String(d.count) + ' recorded searches');
            }
        }

        for (const p of records) {
            if (p.boundary) {
                try {
                    const layer = L.geoJSON(p.boundary, {
                        style: { color: zoneColor(p), weight: p._id === selected ? 5 : 3, fillOpacity: p._id === selected ? .5 : .24 }
                    }).addTo(g);
                    layer.on('click', e => { L.DomEvent.stopPropagation(e.originalEvent); callbacks.current.onSelect?.(p); });
                } catch { /* An invalid legacy boundary must not crash the whole map. */ }
            }
            if (validPoint(p.entrance)) {
                const [lng, lat] = p.entrance.coordinates;
                const isBiz = p.ownershipType === 'BUSINESS';
                const markerLabel = p.report ? '!' : isBiz ? 'B' : 'P';
                const shapeClass = isBiz ? 'regulation-pin biz-pin' : 'regulation-pin';
                const m = L.marker([lat, lng], {
                    icon: L.divIcon({
                        className: `parking-icon ${shapeClass}`,
                        html: `<span style="background:${p.report ? '#f59e0b' : zoneColor(p)}">${markerLabel}</span>`,
                        iconSize: [29, 29],
                        iconAnchor: [14, 14]
                    }),
                    title: p.name || 'Parking',
                    keyboard: true
                }).addTo(cluster);
                m.on('click', () => callbacks.current.onSelect?.(p));
            }
            if (validPoint(p.exit) && records.length === 1) {
                L.marker([p.exit.coordinates[1], p.exit.coordinates[0]], { icon: exitIcon, title: 'Exit' }).addTo(g);
            }
        }

        if (routes) {
            const routeBounds = L.latLngBounds([]);
            const routeLayers = [
                [routes.drive, { color: '#2563eb', weight: 5 }],
                [routes.approachWalk, { color: '#2563eb', weight: 5, dashArray: '7 7' }],
                [routes.walk, { color: '#0d9488', weight: 4, dashArray: '7 7' }]
            ];
            for (const [leg, style] of routeLayers) {
                if (leg?.geometry?.type !== 'LineString') continue;
                L.geoJSON(leg.geometry, { style }).addTo(g);
                for (const coordinates of leg.geometry.coordinates) {
                    if (validPoint({ coordinates })) routeBounds.extend([coordinates[1], coordinates[0]]);
                }
            }
            if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
                routeBounds.extend([origin.lat, origin.lng]);

            }
            if (validPoint(routes.entrance)) routeBounds.extend([routes.entrance.coordinates[1], routes.entrance.coordinates[0]]);
            if (routeBounds.isValid()) map.current.fitBounds(routeBounds, { padding: [30, 30], maxZoom: 17 });
        }

        if (origin && validPoint({ coordinates: [origin.lng, origin.lat] })) {
            const latLng = [origin.lat, origin.lng];
            if (target?.source !== 'gps') L.marker(latLng, { icon: pointIcon, title: 'Browser GPS location' }).addTo(g);
            if (Number.isFinite(origin.accuracy) && origin.accuracy > 0) L.circle(latLng, {
                radius: origin.accuracy, color: '#2563eb', weight: 1, fillOpacity: .10, interactive: false
            }).addTo(g);
        }

        if (target?.lat != null && target?.lng != null) {
            const lat = Number(target.lat), lng = Number(target.lng), meters = Number(radius);
            if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
                L.marker([lat, lng], { icon: pointIcon, title: target.source === 'gps' ? 'Browser GPS location' : 'Search location', interactive: false }).addTo(g);
                if (Number.isFinite(meters) && meters > 0) L.circle([lat, lng], { radius: meters, color: '#2563eb', weight: 2, dashArray: '6 6', fillOpacity: .06, interactive: false }).addTo(g);
            }
        }

        if (fit && g.getLayers().length && g.getBounds().isValid()) {
            map.current.fitBounds(g.getBounds(), { maxZoom: 18, padding: [40, 40] });
        }
    }, [records, target, radius, selected, fit, routes, origin, demand]);

    useEffect(() => {
        if (!map.current || !target) return;

        const lat = Number(target.lat);
        const lng = Number(target.lng);
        if (target.lat == null || target.lng == null || !Number.isFinite(lat) ||
            !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;

        const meters = Number(radius);
        const searchRadius = Number.isFinite(meters) && meters > 0 ? meters : 250;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        // A detached L.circle cannot calculate its bounds: it has no internal map.
        // LatLng.toBounds works directly in geographic coordinates, without a layer.
        const bounds = L.latLng(lat, lng).toBounds(2 * searchRadius);
        map.current.fitBounds(bounds, {
            maxZoom: 17,
            padding: [25, 25],
            animate: !reduced
        });
    }, [target?.lat, target?.lng, radius]);

    useEffect(() => {
        const p = records.find(x => x._id === selected);
        if (!p || routes || !map.current) return;
        const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        // Fit the actual recorded polygon, not just its entrance pin.
        if (fitSelected && p.boundary) {
            try {
                const boundary = L.geoJSON(p.boundary).getBounds();
                if (boundary.isValid()) {
                    if (validPoint(p.entrance)) boundary.extend([p.entrance.coordinates[1],p.entrance.coordinates[0]]);
                    map.current.fitBounds(boundary, {padding:[45,45], maxZoom:19, animate});
                    return;
                }
            } catch { /* legacy geometry: fall back to the entrance point */ }
        }
        if (validPoint(p.entrance)) {
            const [lng, lat] = p.entrance.coordinates;
            map.current.panTo([lat, lng], { animate });
        }
    }, [selected, routes, fitSelected]);

    return (
        <div ref={outer} className={'map-frame ' + (full ? 'map-fullscreen' : '')}>
            <div ref={node} className={'map ' + (picking ? 'picking' : '')} aria-label="Interactive Vidarbha parking map" />
            {fullControl && (
                <button type="button" className="secondary expand-map" onClick={toggle}>
                    {full ? '✕ Exit full screen' : '⛶ Full screen'}
                </button>
            )}
            {showLegend && (
                <details className="map-legend">
                    <summary>Map legend</summary>
                    {[['green', 'Permitted'], ['blue', 'Paid'], ['amber', 'Time restricted'], ['red', 'Closure / safety'], ['gray', 'Inactive / demo'], ['purple', 'Authority review']].map(([k, v]) => (
                        <span key={k}><i style={{ background: palette[k] }} />{v}</span>
                    ))}
                    {(showRestrictedZones || onSelectRestricted || restrictedZones.length > 0) && <span><span className="no-parking-symbol legend-no-parking" aria-hidden="true">P</span> No parking / restricted zone</span>}
                    <span><b>P</b> Government-managed</span>
                    <span><b>B</b> Business-managed</span>
                </details>
            )}
            {(zoneError || tile === 'loading') && <div className="tile-note" role="status">{zoneError ? 'Restricted zones unavailable — verify before parking.' : 'Loading map…'}</div>}
            {tile === 'error' && <div role="status" className="tile-note">Some map tiles unavailable. Check internet connection.</div>}
        </div>
    );
}

export function ParkingMapPreview({ p, restrictedZone = false }) {
    const node = useRef();
    const [failed, setFailed] = useState(false);
    const imagery = satelliteConfig(import.meta.env, true);
    const satellite = Boolean(imagery);
    useEffect(() => {
        setFailed(false);
        const m = L.map(node.current, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, touchZoom: false, keyboard: false, attributionControl: true });
        let layer;
        const street = () => L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
        if (satellite) {
            layer = L.tileLayer(imagery.url, { maxZoom: 19, attribution: imagery.attribution });
            layer.once('tileerror', () => { if (m.hasLayer(layer)) { m.removeLayer(layer); street().addTo(m); setFailed(true); } });
        } else layer = street();
        layer.addTo(m);
        const g = L.featureGroup().addTo(m);
        if (p.boundary) { try { L.geoJSON(p.boundary, { style: restrictedZone ? restrictedStyle(false) : { color: '#14b8a6', weight: 3, fillOpacity: .3 } }).addTo(g); } catch { /* legacy geometry: show valid entrance instead */ } }
        const coordinates = restrictedZone ? lookupPoint(p) : p.entrance?.coordinates;
        if (validPoint({coordinates})) L.marker([coordinates[1],coordinates[0]], { icon: restrictedZone ? noParkingIcon : entranceIcon }).addTo(g);
        if (g.getBounds().isValid()) m.fitBounds(g.getBounds(), { maxZoom: 18, padding: [20,20] });
        else m.setView(VIDARBHA_CENTER, 7);
        const obs = new ResizeObserver(() => m.invalidateSize());
        obs.observe(node.current);
        return () => { obs.disconnect(); m.remove(); };
    }, [p._id, p.boundary, p.entrance, satellite, restrictedZone]);
    const caption = restrictedZone ? 'restricted boundary' : 'parking boundary';
    return <figure className="parking-map-preview"><div ref={node} aria-label={restrictedZone ? 'Mapped no-parking area' : 'Mapped parking area'} /><figcaption>{satellite && !failed ? 'Satellite imagery · mapped ' + caption : 'Street map · mapped ' + caption + (failed ? ' (satellite unavailable)' : '')}</figcaption></figure>;
}

export function MapEditor({ boundary, entrance, exit, onChange, areaMode = false, areaBoundary, initialCenter, initialZoom, enableArcgis = false, showRestrictedZones = false, referencePoint, excludeZoneId, restrictedMode = false }) {
    const restricted = usePublicRestrictedZones(showRestrictedZones);
    const restrictionLayer = useRef();
    const node = useRef(), map = useRef(), tools = useRef(), callback = useRef(onChange), placingRef = useRef(''), gpsLayer = useRef(), areaLayer = useRef();
    callback.current = onChange;
    const gps = useGps();
    const [gpsInfo, setGpsInfo] = useState(null);
    const [placing, setPlacing] = useState(''), [full, setFull] = useState(false), [tile, setTile] = useState('loading'), [historyState, setHistory] = useState([false, false]);

    useEffect(() => {
        const startCenter = entrance?.coordinates ? [entrance.coordinates[1], entrance.coordinates[0]] : (initialCenter || VIDARBHA_CENTER);
        const startZoom = initialZoom ?? (entrance?.coordinates ? 17 : (initialCenter ? 12 : 7));
        const m = map.current = init(node.current, setTile, startCenter, startZoom, { enableArcgis });
        restrictionLayer.current = L.featureGroup().addTo(m);
        if (validPoint(referencePoint)) {
            L.marker([referencePoint.coordinates[1], referencePoint.coordinates[0]], {
                icon:L.divIcon({className:'entrance-icon', html:'!', iconSize:[29,29],iconAnchor:[14,14]}),
                title:'Reported blocked entrance', pmIgnore:true, interactive:false
            }).addTo(m);
        }
        const drawColor = restrictedMode ? '#dc2626' : '#0d9488';
        const g = L.featureGroup().addTo(m);
        let pins = {}, history = [], index = -1, restoring = false;

        const data = () => {
            const polys = [];
            g.eachLayer(l => {
                const geo = l.toGeoJSON().geometry;
                if (geo.type === 'Polygon') polys.push(geo.coordinates);
                if (geo.type === 'MultiPolygon') polys.push(...geo.coordinates);
            });
            const d = { boundary: polys.length ? { type: 'MultiPolygon', coordinates: polys } : undefined };
            if (!areaMode) {
                for (const k of ['entrance', 'exit']) {
                    const q = pins[k]?.getLatLng();
                    d[k] = q ? { type: 'Point', coordinates: [q.lng, q.lat] } : undefined;
                }
            }
            return d;
        };
        const sync = () => setHistory([index > 0, index < history.length - 1]);
        const emit = () => {
            if (restoring) return;
            const d = data();
            if (JSON.stringify(d) === JSON.stringify(history[index])) return;
            history = history.slice(0, index + 1);
            history.push(d);
            if (history.length > 100) history.shift();
            index = history.length - 1;
            sync();
            callback.current(d);
        };
        function add(l) { g.addLayer(l); l.on('pm:edit pm:update pm:dragend', emit); }
        function setPin(k, p) {
            pins[k]?.remove();
            delete pins[k];
            if (p) pins[k] = L.marker([p.coordinates[1], p.coordinates[0]], { icon: k === 'exit' ? exitIcon : entranceIcon, pmIgnore: true }).addTo(m);
        }
        function restore(d) {
            restoring = true;
            g.clearLayers();
            for (const [ring] of d.boundary?.coordinates || []) add(L.polygon(ring.map(([x, y]) => [y, x]), { color: drawColor }));
            if (!areaMode) { setPin('entrance', d.entrance); setPin('exit', d.exit); }
            restoring = false;
        }
        restore({ boundary, entrance, exit });
        history = [data()];
        index = 0;
        sync();

        L.control.scale({imperial:false, position:'bottomleft'}).addTo(m);
        if (g.getBounds().isValid()) m.fitBounds(g.getBounds(), { maxZoom: 18, padding: [30, 30] });
        else if (entrance) m.setView([entrance.coordinates[1], entrance.coordinates[0]], 17);

        m.pm.addControls({
            position: 'topleft',
            drawMarker: false, drawCircleMarker: false, drawPolyline: false,
            drawRectangle: true, drawPolygon: true, drawCircle: false, drawText: false,
            cutPolygon: false, rotateMode: false, dragMode: true, editMode: true, removalMode: true
        });
        m.pm.setGlobalOptions({ allowSelfIntersection: false, pathOptions: { color: drawColor } });
        m.on('pm:create', e => { add(e.layer); emit(); });
        m.on('pm:remove', e => { g.removeLayer(e.layer); emit(); });
        m.on('click', e => {
            const k = placingRef.current;
            if (!k || areaMode) return;
            setPin(k, { type: 'Point', coordinates: [e.latlng.lng, e.latlng.lat] });
            placingRef.current = '';
            setPlacing('');
            emit();
        });
        tools.current = {
            step(delta) {
                const n = index + delta;
                if (n < 0 || n >= history.length) return;
                m.pm.disableDraw();
                m.pm.disableGlobalEditMode();
                m.pm.disableGlobalDragMode();
                m.pm.disableGlobalRemovalMode();
                index = n;
                restore(history[index]);
                sync();
                callback.current(data());
            },
            clear() { restore({}); emit(); }
        };
        const obs = new ResizeObserver(() => m.invalidateSize({ pan: false }));
        obs.observe(node.current);
        return () => { obs.disconnect(); m.remove(); map.current = null; gpsLayer.current = null; areaLayer.current = null; restrictionLayer.current = null; };
    }, []);

    useEffect(() => {
        if (restrictionLayer.current && map.current) drawRestrictions(restrictionLayer.current, restricted.zones, excludeZoneId);
    }, [restricted.zones, excludeZoneId]);

    useEffect(() => {
        areaLayer.current?.remove(); areaLayer.current = null;
        if (map.current && areaBoundary) {
            try { areaLayer.current = L.geoJSON(areaBoundary, {pmIgnore:true, interactive:false, style:{color:'#64748b',dashArray:'5 5',fillOpacity:.03}}).addTo(map.current); } catch { /* invalid legacy survey area outline */ }
        }
    },[areaBoundary]);

    useEffect(() => {
        const fn = e => { if (e.key === 'Escape') setFull(false); };
        window.addEventListener('keydown', fn);
        return () => window.removeEventListener('keydown', fn);
    }, []);

    function pick(k) { map.current.pm.disableDraw(); placingRef.current = k; setPlacing(k); }
    function locateHere(p) {
        const m = map.current;
        if (!m) return;
        const { latitude:lat, longitude:lng, accuracy } = p.coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) throw Error('GPS returned invalid coordinates. Please retry.');
        gpsLayer.current?.remove();
        gpsLayer.current = L.featureGroup().addTo(m);
        if (Number.isFinite(accuracy) && accuracy > 0 && accuracy <= 10000) {
            L.circle([lat,lng],{radius:accuracy,pmIgnore:true,interactive:false,color:'#2563eb',fillOpacity:.08,weight:1}).addTo(gpsLayer.current);
        }
        L.circleMarker([lat,lng],{radius:8,pmIgnore:true,interactive:false,color:'#fff',fillColor:'#2563eb',fillOpacity:1,weight:3}).addTo(gpsLayer.current);
        m.invalidateSize({pan:false});
        m.setView([lat,lng],18,{animate:false});
        setGpsInfo({lat,lng,accuracy});
    }

    return (
        <div className={'editor-wrap ' + (full ? 'editor-fullscreen' : '')}>
            <div className="flex flex-wrap gap-2 mb-2">
                <button type="button" className="secondary" onClick={() => { placingRef.current = ''; setPlacing(''); map.current.pm.enableDraw('Polygon', { allowSelfIntersection: false }); }}>Draw boundary</button>
                {!areaMode && ['entrance', 'exit'].map(k => (
                    <button key={k} type="button" className={placing === k ? 'primary' : 'secondary'} onClick={() => pick(k)}>
                        {placing === k ? 'Click map for ' + k : 'Set ' + k}
                    </button>
                ))}
                <button type="button" className="secondary" disabled={!historyState[0]} onClick={() => tools.current.step(-1)}>Undo</button>
                <button type="button" className="secondary" disabled={!historyState[1]} onClick={() => tools.current.step(1)}>Redo</button>
                <button type="button" className="secondary" disabled={gps.busy} onClick={() => gps.locate(locateHere)}>{gps.busy ? 'Locating…' : 'My location'}</button>
                <button type="button" className="secondary" onClick={() => tools.current.clear()}>Clear</button>
                <button type="button" className="secondary" onClick={() => setFull(x => !x)}>{full ? 'Exit full screen' : '⛶ Full screen'}</button>
            </div>
            {gps.error && <p role="alert" className="error">{gps.error.message}</p>}
            {gpsInfo && <p role="status" className="muted mb-2">Current location: {gpsInfo.lat.toFixed(5)}, {gpsInfo.lng.toFixed(5)}{Number.isFinite(gpsInfo.accuracy) ? ' · accuracy ±'+Math.round(gpsInfo.accuracy)+' m' : ''}. Draw the area outline separately.</p>}
            <div ref={node} className="map editor-map" />
            {tile === 'error' && <p className="error">Map tiles unavailable.</p>}
            {restricted.error && <p role="alert" className="error">Restricted zones currently unavailable.</p>}
            <p className="muted">{restrictedMode ? 'Draw the no-parking boundary around the protected entrance. The ! marker is the reported location.' : 'Draw separate zones and edit with the map toolbar. E = entrance; X = exit. Red dashed areas are active no-parking zones.'}</p>
        </div>
    );
}

export function PointPicker({ value, onChange, initialCenter, initialZoom, height = 260, compact = false, enableArcgis = false, showGps = true, label = "establishment" }) {
    const node = useRef(), map = useRef(), marker = useRef(), cb = useRef(onChange);
    cb.current = onChange;
    const gps = useGps();
    const [tile, setTile] = useState('loading');

    useEffect(() => {
        const start = value?.coordinates ? [value.coordinates[1], value.coordinates[0]] : (initialCenter || VIDARBHA_CENTER);
        const zoom = value?.coordinates ? (initialZoom ?? 16) : (initialZoom ?? (initialCenter ? 11 : 7));
        const m = map.current = init(node.current, setTile, start, zoom, {enableArcgis});
        if (value?.coordinates) {
            marker.current = L.marker([value.coordinates[1], value.coordinates[0]], { icon: entranceIcon }).addTo(m);
        }
        m.on('click', e => {
            const pt = { type: 'Point', coordinates: [e.latlng.lng, e.latlng.lat] };
            marker.current?.remove();
            marker.current = L.marker([e.latlng.lat, e.latlng.lng], { icon: entranceIcon }).addTo(m);
            cb.current?.(pt);
        });
        const obs = new ResizeObserver(() => m.invalidateSize({ pan: false }));
        obs.observe(node.current);
        return () => { obs.disconnect(); m.remove(); map.current = null; marker.current = null; };
    }, []);

    useEffect(() => {
        if (!map.current) return;
        if (!validPoint(value)) { marker.current?.remove(); marker.current = null; return; }
        const [lng, lat] = value.coordinates;
        const prior = marker.current?.getLatLng();
        if (prior && prior.lat === lat && prior.lng === lng) return;
        marker.current?.remove();
        marker.current = L.marker([lat,lng], {icon:entranceIcon}).addTo(map.current);
        map.current.setView([lat,lng], 18);
    }, [value]);

    return (
        <div>
            {showGps && <div className="flex gap-2 mb-2">
                <button type="button" className="secondary" disabled={gps.busy} onClick={() => gps.locate(p => {
                    if (!map.current) return;
                    const pt = { type: 'Point', coordinates: [p.coords.longitude, p.coords.latitude] };
                    marker.current?.remove();
                    marker.current = L.marker([p.coords.latitude, p.coords.longitude], { icon: entranceIcon }).addTo(map.current);
                    map.current.setView([p.coords.latitude, p.coords.longitude], 16);
                    cb.current?.(pt);
                })}>{gps.busy ? 'Locating…' : 'Use my GPS location'}</button>
            </div>}
            {gps.error && <p role="alert" className="error">{gps.error.message}</p>}
            <div ref={node} className="map" style={{ height: height + 'px' }} />
            {tile === 'error' && <p className="error">Map tiles unavailable.</p>}
            <p className="muted text-xs mt-1">{compact ? 'Tap the map to place the entrance pin.' : <>Click the map to select the {label} location. {value?.coordinates ? `Selected: ${value.coordinates[1].toFixed(5)}, ${value.coordinates[0].toFixed(5)}` : 'No pin placed yet.'}</>}</p>
        </div>
    );
}
