import { sharedGeocode } from '../services/shared-geocode.js';
import {permissionAt,recommend,publicCode,configuredWeights} from '../services/regulations.js';
import {logSearch} from './extensions.js';
import { Router } from 'express';
import { rateLimit } from '../middleware/rate-limit.js';
import { z } from 'zod';
import { Parking, Media } from '../models/index.js';
import { config } from '../config/env.js';
import { parse, id, pagination, vehicle } from '../services/validation.js';
import { publicVehicle, fail, bboxFilter } from '../services/domain.js';
import { wrap, ok, must, limitHandler, escapeRegex } from '../middleware/http.js';
import { downloadImage } from '../services/storage.js';
import { viewUrl, authorizeMedia } from '../services/media-access.js';
export const publicRoutes = Router();
const fields = 'name lane landmark address vehicleTypes capacity fee timing restrictions entrance boundary isDemo status safetyFlag approvedAt parkingCode exit ward locality areaSqMeters roadWidthMeters usableWidthMeters maxDurationMinutes specialSchedules temporaryRestrictions roadAccessConfirmed';
const projection = Object.fromEntries(fields.split(' ').map(k => [k, 1]));
const cleanPublic=p=>{const {safetyFlag,temporaryRestrictions,...rest}=p;return {...rest,...(safetyFlag?.active?{safetyFlag:{active:true}}:{}),temporaryRestrictions:(temporaryRestrictions||[]).map(r=>({kind:r.kind,startAt:r.startAt,endAt:r.endAt,vehicleTypes:r.vehicleTypes,reason:r.reason}))};};
const base = () => ({ status: 'PUBLISHED', ...(config.demo ? {} : { isDemo: false }) });
publicRoutes.get('/parking', wrap(async (req, res) => { const q = parse(pagination.extend({ bbox: z.string(), vehicle: vehicle.optional() }).strict(), req.query), f = { ...base(), ...bboxFilter(q.bbox), ...(q.vehicle ? { vehicleTypes: publicVehicle(q.vehicle) } : {}) }; const [data, total] = await Promise.all([Parking.find(f).select(fields).sort({ _id: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), Parking.countDocuments(f)]); ok(res, data.map(p=>({...cleanPublic(p),permission:permissionAt(p)})), { page: q.page, limit: q.limit, total }); }));
publicRoutes.get('/parking/nearby', wrap(async(req,res)=>{const q=parse(z.object({lat:z.coerce.number().min(-90).max(90),lng:z.coerce.number().min(-180).max(180),radius:z.coerce.number().refine(x=>[100,250,500,1000,2000].includes(x)),vehicle:vehicle.optional(),arrival:z.string().datetime().optional(),duration:z.coerce.number().int().min(1).max(10080).default(1),fee:z.enum(['FREE','PAID']).optional(),accessible:z.enum(['true','false']).optional(),maxCost:z.coerce.number().nonnegative().optional(),maxWalk:z.coerce.number().positive().max(10000).optional()}).strict(),req.query);const query={...base(),...(q.vehicle?{vehicleTypes:publicVehicle(q.vehicle)}:{})};const data=await Parking.aggregate([{$geoNear:{near:{type:'Point',coordinates:[q.lng,q.lat]},key:'entrance',spherical:true,distanceField:'distanceMeters',maxDistance:q.radius,query}},{$limit:1001},{$project:{...projection,distanceMeters:1}}]);const now=Date.now(),params={...q,arrival:q.arrival?+new Date(q.arrival):now,accessible:q.accessible==='true'};const real=data.filter(p=>!p.isDemo).map(p=>recommend(p,params,now,configuredWeights(process.env.RECOMMENDATION_WEIGHTS))).filter(Boolean).sort((a,b)=>b.score-a.score||a.distanceMeters-b.distanceMeters);const demos=data.filter(p=>p.isDemo).map(p=>({...cleanPublic(p),permission:permissionAt(p)}));const best=real[0],closest=[...real].sort((a,b)=>a.distanceMeters-b.distanceMeters)[0],budget=real.filter(p=>p.estimatedCost!=null).sort((a,b)=>a.estimatedCost-b.estimatedCost)[0];const categories={best:best?._id,closest:closest?._id,budget:budget?._id,accessible:real.find(p=>p.capacity?.accessible>0)?._id,bike:real.find(p=>p.vehicleTypes.includes('BIKE'))?._id,planned:q.arrival?best?._id:undefined};await logSearch(q).catch(e=>console.error('Analytics event failed',e.code));ok(res,[...real,...demos].slice(0,100).map(cleanPublic),{truncated:data.length>1000||real.length+demos.length>100,categories});}));
// Local autocomplete only: no per-keystroke requests to public Nominatim.
publicRoutes.get('/suggestions',rateLimit({handler:limitHandler,windowMs:60000,limit:30}),wrap(async(req,res)=>{const {q}=parse(z.object({q:z.string().trim().min(2).max(100)}).strict(),req.query);const r=await Parking.find({...base(),isDemo:{$ne:true},name:{$regex:escapeRegex(q),$options:'i'}}).select('name entrance').limit(6).lean();ok(res,r.filter(p=>p.entrance).map(p=>({name:p.name+' · registered parking entrance',lat:p.entrance.coordinates[1],lng:p.entrance.coordinates[0]})));}));
publicRoutes.get('/parking/:id', wrap(async (req, res) => { const p = must(await Parking.findOne({ ...base(), _id: parse(id, req.params.id) }).select(fields).lean()), m = await Media.find({ parkingId: p._id, status: 'READY' }).lean(); res.set('Cache-Control','no-store'); ok(res, { ...cleanPublic(p), permission:permissionAt(p), parkingCode:p.parkingCode||publicCode(p._id), media: m.map(x => ({ _id: x._id, kind: x.kind, hotspots:x.hotspots||[], url: viewUrl(x) })).filter(x => x.url) }); }));
const cache = new Map();
let last = 0, pending = Promise.resolve();
async function fetchGeocode(q) {
    const url = new URL(config.geocoder.replace(/\/$/, '') + '/search');
    url.search = new URLSearchParams({ q: `${q}, Nagpur, Maharashtra, India`, format: 'jsonv2', limit: '5', countrycodes: 'in' });
    let response;
    try { response = await fetch(url, { headers: { 'User-Agent': `ParkLane/1.0 (${config.contact || 'local development'})` }, signal: AbortSignal.timeout(9000) }); }
    catch { fail(503, 'GEOCODER_UNAVAILABLE', 'Place search unavailable; try GPS or map selection'); }
    if (!response.ok) fail(503, 'GEOCODER_UNAVAILABLE', 'Place search unavailable');
    return (await response.json()).map(x => ({ name:x.display_name, lat:Number(x.lat), lng:Number(x.lon) }));
}
async function geocode(q) {
    if (config.serverless) {
        if (!config.contact || config.contact.startsWith('replace-')) fail(503,'GEOCODER_NOT_CONFIGURED','Set GEOCODER_CONTACT to a real contact address; use GPS or map selection meanwhile');
        return sharedGeocode(q,fetchGeocode);
    }
    const key=q.toLowerCase(), hit=cache.get(key);
    if(hit && Date.now()-hit.time<86400000) return hit.data;
    const task=pending.then(async()=>{
        const again=cache.get(key);if(again&&Date.now()-again.time<86400000)return again.data;
        await new Promise(r=>setTimeout(r,Math.max(0,1100-(Date.now()-last))));last=Date.now();
        const data=await fetchGeocode(q);if(cache.size>=500)cache.delete(cache.keys().next().value);
        cache.set(key,{time:Date.now(),data});return data;
    });pending=task.catch(()=>{});return task;
}
publicRoutes.get('/geocode', rateLimit({ handler: limitHandler, windowMs: 60000, limit: 10 }), wrap(async (req, res) => { const { q } = parse(z.object({ q: z.string().trim().min(2).max(120) }).strict(), req.query); ok(res, await geocode(q)); }));

// Short-lived app-level media tickets: recheck parking state and current staff scope on every read.
publicRoutes.get('/media/:mediaId/content', wrap(async (req,res) => {
    const media = await authorizeMedia(parse(id,req.params.mediaId),req.query.ticket);
    const bytes = await downloadImage(media.objectKey);
    res.set({ 'Cache-Control':'private, no-store', 'Content-Type':'image/jpeg', 'Cross-Origin-Resource-Policy':'same-origin', 'Referrer-Policy':'no-referrer' });
    res.send(bytes);
}));
