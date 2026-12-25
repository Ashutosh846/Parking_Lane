import { Router } from 'express';
import { z } from 'zod';
import { RestrictedZone, Report } from '../models/index.js';
import { R, fail, jurisdictionFilter, assertJurisdiction } from '../services/domain.js';
import { boundary, parse, id, pagination, version } from '../services/validation.js';
import { roles } from '../middleware/auth.js';
import { wrap, ok, list, must } from '../middleware/http.js';
import { transaction } from '../config/db.js';
import { audit } from '../services/audit.js';
import { assertReportNearZone } from '../services/restriction-geometry.js';
import { restrictedZoneGeo, syncRestrictedParking } from '../services/restricted-zones.js';

export const publicRestrictedZones = Router();
export const staffRestrictedZones = Router();
const police = roles(R.A, R.T);
const input = z.object({
    name:z.string().trim().min(2).max(150),
    reason:z.string().trim().min(3).max(500),
    boundary,
    active:z.boolean().default(true)
}).strict();

publicRestrictedZones.get('/restricted-zones', wrap(async (req,res) => {
    const q = parse(pagination.extend({district:z.string().max(80).optional()}).strict(),req.query);
    const filter = {active:true,...(q.district ? {district:q.district} : {})};
    // Public output excludes report IDs, contact details, internal notes and user IDs.
    const [data,total] = await Promise.all([
        RestrictedZone.find(filter).select('name boundary district division active').sort({_id:1}).skip((q.page-1)*q.limit).limit(q.limit).lean(),
        RestrictedZone.countDocuments(filter)
    ]);
    ok(res,data,{page:q.page,limit:q.limit,total});
}));

staffRestrictedZones.get('/restricted-zones', police, wrap(async (req,res) => {
    const q = parse(pagination.extend({active:z.enum(['true','false']).optional()}).strict(),req.query);
    const a = await list(RestrictedZone,{$and:[jurisdictionFilter(req.user),...(q.active?[{active:q.active==='true'}]:[])]},q);
    ok(res,a.data,a.meta);
}));

staffRestrictedZones.get('/restricted-zones/:id', police, wrap(async (req,res) => {
    const zone = must(await RestrictedZone.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id)}]}).lean());
    ok(res,zone);
}));

staffRestrictedZones.post('/restricted-zones', police, wrap(async (req,res) => {
    const b = parse(input.extend({sourceReportId:id.optional()}),req.body);
    const result = await transaction(async s => {
        const geo = await restrictedZoneGeo(req.user,b.boundary,s);
        let report;
        if (b.sourceReportId) {
            report = must(await Report.findOne({$and:[jurisdictionFilter(req.user),{_id:b.sourceReportId}]}).session(s));
            assertJurisdiction(req.user,report);
            if (report.category !== 'BLOCKED_ENTRANCE' || !report.coordinates) fail(422,'REPORT_LOCATION_REQUIRED','Choose a blocked-entrance report with GPS coordinates');
            if (report.restrictedZoneId) fail(409,'ZONE_ALREADY_LINKED','A restricted zone is already linked to this report');
            if (['REJECTED','DUPLICATE'].includes(report.status)) fail(409,'REPORT_CLOSED','This report cannot be used to create a restriction');
            if (!b.active) fail(422,'ZONE_INACTIVE','Create an active restriction for the entrance');
            assertReportNearZone(report.coordinates,b.boundary);
        }
        const [zone] = await RestrictedZone.create([{...b,...geo,createdBy:req.user._id,updatedBy:req.user._id}],{session:s});
        const affectedParking = await syncRestrictedParking(zone,s);
        if (report) {
            report.restrictedZoneId = zone._id;
            if(report.status==='SUBMITTED') report.status='UNDER_REVIEW';
            report.history.push({status:report.status,note:'Restricted zone created at the reported location; verify the outcome before resolving.',actor:req.user._id,at:new Date()});
            await report.save({session:s});
        }
        await audit(req,s,'RESTRICTED_ZONE',zone._id,'CREATE',{district:zone.district,affectedParking},zone.areaId,zone.district);
        return {zone,affectedParking};
    });
    ok(res,result,null,201);
}));

staffRestrictedZones.patch('/restricted-zones/:id', police, wrap(async (req,res) => {
    const b = parse(input.extend({version}),req.body);
    const result = await transaction(async s => {
        const zone = must(await RestrictedZone.findOne({$and:[jurisdictionFilter(req.user),{_id:parse(id,req.params.id)}]}).session(s));
        if(zone.version!==b.version) fail(409,'STALE_VERSION','Restricted zone changed; reload before editing');
        const geo = await restrictedZoneGeo(req.user,b.boundary,s);
        if(zone.sourceReportId && b.active) {
            const report=await Report.findById(zone.sourceReportId).session(s);
            if(report?.coordinates) assertReportNearZone(report.coordinates,b.boundary);
        }
        const before={name:zone.name,reason:zone.reason,boundary:zone.boundary,active:zone.active,district:zone.district};
        const next = await RestrictedZone.findOneAndUpdate(
            {_id:zone._id,version:zone.version},
            {$set:{name:b.name,reason:b.reason,boundary:b.boundary,active:b.active,district:geo.district,division:geo.division,taluka:geo.taluka ?? null,areaId:geo.areaId ?? null,updatedBy:req.user._id},$inc:{version:1}},
            {session:s,new:true,runValidators:true}
        );
        if(!next) fail(409,'STALE_VERSION','Restricted zone changed; reload before editing');
        const affectedParking=await syncRestrictedParking(next,s);
        await audit(req,s,'RESTRICTED_ZONE',next._id,'UPDATE',{before,after:{name:next.name,reason:next.reason,active:next.active,district:next.district},affectedParking},next.areaId,next.district);
        return {zone:next,affectedParking};
    });
    ok(res,result);
}));
