# V4 API additions and changes

Base: `/api/v1`. Existing routes and JWT authorization remain; the V4 lifecycle deliberately adds a mandatory review step and distinct return/deactivation states. Responses use `{success,data,meta?}`; errors retain `{success:false,error:{code,message,fields?}}`. Existing routes are documented in the baseline `TECHNICAL_SPEC.md`; this file supersedes old lifecycle and media/nearby behavior where different.

| Method / route | Role | Notes |
|---|---|---|
| POST `/staff/parking/:id/review` | Police | `{version}`; submitted → under review |
| POST `/staff/parking/:id/approve` | Police | `{version}`; now only under review |
| POST `/staff/parking/:id/return` | Police | `{version,reason}`; returned, editable |
| POST `/staff/parking/:id/reject` | Police | `{version,reason}`; rejected |
| POST `/staff/parking/:id/suspend` | Police/NMC | `{version,reason}`; suspended |
| POST `/staff/parking/:id/deactivate` | NMC | `{version,reason}`; deactivated |
| POST `/staff/parking/:id/restrictions` | Police/NMC | `{version,kind,startAt,endAt,vehicleTypes,reason}` ISO timestamps, TEMPORARY/EMERGENCY, empty vehicle list = all |
| PATCH `/staff/parking/:id/reverify` | NMC | `{version,reverifyAt}` ISO timestamp |
| PATCH `/staff/parking/:id/media/:mediaId/hotspots` | Editor in draft scope | `{version,hotspots:[{kind,label,pitch,yaw}]}`, at most 20 |
| GET `/staff/reviews?status=UNDER_REVIEW` | Police | Optional status and area/pagination |
| GET `/staff/dashboard` | Staff scoped | Status and capacity metrics; admin-only report/staff/due stats |
| GET `/public/parking/nearby` | Anonymous | lat,lng,radius (100,250,500,1000,2000), vehicle, optional arrival ISO, duration minutes, fee, accessible, maxCost, maxWalk; real eligible records ordered by score; demo records clearly identified |
| GET `/public/suggestions?q=...` | Anonymous | Registered parking-name suggestions; not Nominatim autocomplete |
| POST `/public/navigation` | Anonymous | `{parkingId,origin:[lng,lat],destination:[lng,lat]}`; actual provider data when configured |
| POST `/public/reports` | Anonymous | `{parkingId?,category,description,coordinates?,contact?,contactConsent?,website?}`; creates report reference; website honeypot must be empty |
| POST `/public/reports/:reference/evidence` | Anonymous with private reference | Binary JPEG/PNG/WebP ≤2 MB; one photo, only while submitted; private Cloudinary |
| GET `/public/reports/:reference` | Anonymous with private reference | Status and timestamps only |
| GET `/staff/reports` | NMC | status,page,limit; private details |
| PATCH `/staff/reports/:id` | NMC | `{status,priority,assignedTo?,note}`; status transition checked |
| GET `/staff/reports/:id/evidence` | NMC | private image data URI, no-store |
| GET `/staff/reports/:id/contact` | NMC | consented contact only, audit logged, no-store |
| GET `/public/code/:code` | Anonymous | Permanent code lookup, records QR page-load event |
| GET `/staff/analytics` | NMC | from,to (ISO), ward,locality,vehicle; aggregates (inventory is snapshot) |

New survey fields on existing create/patch: `exit`, `ward`, `locality`, `roadWidthMeters`, `usableWidthMeters`, `capacity.car`, `capacity.bike`, `capacity.accessible`, `maxDurationMinutes`, optional `timing.windows[].vehicleTypes/permission`, and `specialSchedules:[{date,start,end,vehicleTypes?,permission}]`. No client-provided parking code or approval allowed. Existing records with total-only capacity remain supported and are shown as unsplit. Dates/times evaluated in Asia/Kolkata; intervals are end-exclusive. Special schedules override the regular schedule for that vehicle/date. Material edits require draft state.
