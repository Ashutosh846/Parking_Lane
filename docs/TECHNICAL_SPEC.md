> V3 baseline documentation. For the current V4 lifecycle, API additions, migration and known limits see [UPGRADE_V4.md](UPGRADE_V4.md) and [API_V4.md](API_V4.md).

# ParkLane technical blueprint

Scope: Nagpur side-lane parking discovery. The system records legally designated places, not occupancy. Proposed source architecture: React/Vite/Tailwind → Express REST → MongoDB Atlas/Mongoose + Cloudinary authenticated image storage; Leaflet/OpenStreetMap/Geoman, Nominatim, browser geolocation, Google Maps directions links, Pannellum.

## Roles and permission matrix

A = NMC_ADMIN, T = TRAFFIC_POLICE, S = SURVEY_OFFICER, P = anonymous PUBLIC. Public users have no MongoDB user record. Staff accounts provisioned by admin, not self-registered. Survey scope is assigned active areas. Police scope is submitted/approved/published records. Admin cannot approve; police cannot publish.

| Feature | A | T | S | P |
|---|---|---|---|---|
| View public directory | Yes | Yes | Yes | Yes |
| Internal inventory | All | Review scope | Assigned | No |
| Create/edit draft, draw, upload | Yes | No | Assigned | No |
| Submit draft | Yes | No | Assigned | No |
| Approve/return | No | Yes | No | No |
| Publish approved | Yes | No | No | No |
| Flag unsafe published | Yes | Yes | No | No |
| Deactivate/reopen | Yes | No | No | No |
| Manage staff and survey areas | Yes | No | No | No |
| Audit history | All | Review scope | Own actions, assigned areas | No |

## Page inventory

| Route | Access | Function |
|---|---|---|
| `/` | All | Public map, list, location search, GPS, map-point selection, vehicle/radius filters, full-screen and mobile sheet |
| `/parking/:id` | All | Published details, boundary, entrance, media, directions |
| `/about` | All | Usage, limitations, privacy |
| `/staff/login` | Staff | Staff sign-in |
| `/staff/dashboard` | A/T/S | Role-scoped counts, flags |
| `/staff/parking` | A/T/S | Inventory search/filter, list/map |
| `/staff/parking/new` | A/S | Survey draft form, map editor |
| `/staff/parking/:id` | A/T/S | Details, media, review/actions, history |
| `/staff/parking/:id/edit` | A/S | Edit draft with version |
| `/staff/reviews` | T | Pending and flagged queue |
| `/staff/reviews/:id` | T | Review details and action |
| `/staff/areas` | A | Survey area management and optional boundary |
| `/staff/users` | A | Staff and assignments, reset/disable |
| `/staff/audit` | A/T/S | Scoped audit filters |
| `/staff/profile` | A/T/S | Account info, password change |
| `/403` / `*` | All | Access denied/not found |

## 38 REST endpoints

Base `/api/v1`. JSON body except binary image completion and binary media content. `{success:true,data,meta?}` or `{success:false,error:{code,message,fields?}}`. Staff bearer JWT plus current active account/session and role/area scope. Origin required for state changes. Pagination page=1, limit=20 default, max 100. Invalid inputs 422, auth 401, permission 403, not found 404, stale version/state 409. 429 rate limit.

| Method | Endpoint | Access | Contract |
|---|---|---|---|
| GET | `/health` | All | Service readiness |
| GET | `/public/parking` | All | bbox=west,south,east,north; vehicle,page,limit |
| GET | `/public/parking/nearby` | All | lat,lng,radius=100/250/500; vehicle |
| GET | `/public/parking/:id` | All | Published detail, ready media |
| GET | `/public/geocode` | All | q |
| POST | `/auth/login` | Staff | email,password |
| POST | `/auth/refresh` | Staff | Refresh cookie |
| POST | `/auth/logout` | Staff | Refresh cookie |
| GET | `/auth/me` | Staff | Current account |
| PATCH | `/auth/password` | Staff | currentPassword,newPassword |
| GET | `/staff/users` | A | role,active,areaId,q,page,limit |
| POST | `/staff/users` | A | name,email,role,areaIds,temporaryPassword |
| GET | `/staff/users/:id` | A | Sanitized account |
| PATCH | `/staff/users/:id` | A | name,role,areaIds |
| PATCH | `/staff/users/:id/status` | A | active |
| POST | `/staff/users/:id/reset-password` | A | temporaryPassword |
| GET | `/staff/areas` | A/T/S | q,page,limit |
| POST | `/staff/areas` | A | name,code,boundary? |
| PATCH | `/staff/areas/:id` | A | name,boundary,isActive |
| GET | `/staff/dashboard` | A/T/S | Scoped counts and flags |
| GET | `/staff/parking` | A/T/S | areaId,status,vehicle,q,bbox,page,limit |
| POST | `/staff/parking` | A/S | Survey fields, required areaId |
| GET | `/staff/parking/:id` | A/T/S | Scoped detail, media metadata, actions |
| PATCH | `/staff/parking/:id` | A/S | Survey fields and version |
| POST | `/staff/parking/:id/submit` | A/S | version, note?, overlapAcknowledged? |
| GET | `/staff/reviews` | T | areaId,page,limit |
| POST | `/staff/parking/:id/approve` | T | version,note? |
| POST | `/staff/parking/:id/return` | T | version,reason |
| POST | `/staff/parking/:id/publish` | A | version |
| POST | `/staff/parking/:id/flag` | A/T | version,reason |
| POST | `/staff/parking/:id/deactivate` | A | version,reason |
| POST | `/staff/parking/:id/reopen` | A | version,reason |
| GET | `/staff/parking/:id/history` | A/T/S | Review and audit history |
| GET | `/staff/audit` | A/T/S | actorId,entityId,action,from,to,page,limit |
| POST | `/staff/parking/:id/media` | A/S | version,kind,mimeType,sizeBytes; reserve pending metadata |
| POST | `/staff/parking/:id/media/:mediaId/complete` | A/S | If-Match: version, raw JPEG/PNG/WebP bytes; validate, compress, upload and finalize |
| GET | `/staff/parking/:id/media/:mediaId` | A/T/S | Metadata and short-lived app-signed media URL |
| DELETE | `/staff/parking/:id/media/:mediaId` | A/S | If-Match: version; soft-delete |
| GET | `/public/media/:mediaId/content` | Valid media ticket | Recheck current scope/status; proxy JPEG bytes from Cloudinary |

Survey JSON example (illustrative coordinates only):

```json
{"areaId":"000000000000000000000001","name":"Demo side-lane parking","lane":"Demo lane","landmark":"Demo landmark","address":"Illustrative only","vehicleTypes":["CAR","BIKE"],"capacity":{"total":12},"fee":{"type":"FREE"},"timing":{"mode":"ALL_DAY","windows":[]},"restrictions":"Sample only","surveyDate":"2025-01-01T00:00:00.000Z","entrance":{"type":"Point","coordinates":[79.0882,21.1458]},"boundary":{"type":"MultiPolygon","coordinates":[[[[79.0882,21.1458],[79.0884,21.1458],[79.0884,21.1459],[79.0882,21.1459],[79.0882,21.1458]]]]},"roadAccessConfirmed":true}
```

Replace area ID with an assigned real database area. Empty draft fields allowed; submission validates required content. CAR or BIKE matches that type; BOTH requires both. Nearby distance is straight-line distance to entrance, sorted with `$geoNear`; maximum 100, truncation flag. Public overview bounded to map viewport. Only published public data projected, not staff/audit fields.

## MongoDB models and fields

All collections have ObjectId `_id`. See `apps/api/src/models/index.js` for Mongoose schema definitions and indexes; `services/validation.js` for strict JSON validators. OID = ObjectId, Date = UTC date. Enumerations below match code.

### users
- name String (required, 2–100); email String unique lowercased; passwordHash String (Argon2id, select:false).
- role enum NMC_ADMIN/TRAFFIC_POLICE/SURVEY_OFFICER; areaIds OID[] refs areas, required nonempty for survey; isActive Boolean; mustChangePassword Boolean; tokenVersion Number; createdBy OID ref users; createdAt/updatedAt Date.
- Indexes: unique email; role + isActive.

### areas
- name String, code String unique uppercase, boundary optional GeoJSON MultiPolygon, isActive Boolean, createdBy/updatedBy OID refs users, createdAt/updatedAt Date.
- Index: unique code.

### sessions
- userId OID ref users, refreshTokenHash String unique SHA-256, expiresAt Date TTL, revokedAt Date nullable, createdAt/lastUsedAt Date.
- Indexes: userId, unique refreshTokenHash, expiresAt TTL (0).

### parkingAreas
- areaId OID ref areas; name/lane/landmark/address String; vehicleTypes CAR/BIKE enum array.
- capacity.total Number (positive integer); fee.type FREE/PAID, fee.amount Number optional INR, fee.unit ENTRY/HOUR/DAY.
- timing.mode ALL_DAY/SCHEDULED; timing.windows[] {days Number[] 0–6, start/end HH:mm}; IST. Split overnight windows.
- restrictions String; surveyDate Date; entrance GeoJSON Point; boundary GeoJSON MultiPolygon; roadAccessConfirmed Boolean.
- status DRAFT/SUBMITTED/APPROVED/PUBLISHED/INACTIVE; version Number; approvedVersion Number/null; safetyFlag {active Boolean,reason String,flaggedBy OID,flaggedAt Date}.
- createdBy,updatedBy,approvedBy,publishedBy OID refs users; submittedAt,approvedAt,publishedAt,deactivatedAt Date/null; isDemo Boolean; createdAt/updatedAt Date.
- Indexes: entrance 2dsphere; status+areaId+updatedAt; status+vehicleTypes.

### parkingMedia
- parkingId OID ref parkingAreas, uploadedBy OID ref users, kind PHOTO/PANORAMA_360, objectKey String unique (Cloudinary public ID), storageProvider optional enum cloudinary (missing = legacy), mimeType String, sizeBytes Number, status PENDING/READY/FAILED/DELETED, createdAt/updatedAt Date.
- Indexes: unique objectKey; parkingId+status.

### reviewEvents
- parkingId OID, actorId OID, action SUBMIT/APPROVE/RETURN/PUBLISH/FLAG/DEACTIVATE/REOPEN, fromStatus/toStatus String, reason String, recordVersion Number, createdAt Date. Immutable event history.
- Index: parkingId+createdAt.

### auditLogs
- actorId OID, actorRole String, entityType USER/AREA/PARKING/MEDIA/SESSION, entityId OID, areaId OID nullable, action String, requestId String, changes Object (allowlisted, no passwords/tokens), createdAt Date.
- Indexes: entityType+entityId+createdAt; actorId+createdAt; areaId+createdAt.

Relations: areas 1:N parkingAreas; users N:M areas; parkingAreas 1:N parkingMedia/reviewEvents; users 1:N sessions and auditLogs.

## Workflow and GIS

DRAFT → SUBMITTED → APPROVED → PUBLISHED. Return to draft with reason; deactivate to INACTIVE; reopen approved/published/inactive to DRAFT and invalidate approval. Publishing requires approvedVersion = current version. All draft/media changes increment version. Transaction-backed lifecycle and audit. No hard deletion of parking. Police safety flags alert staff; listing remains public until NMC deactivates/reopens. Coordinates [longitude,latitude]. Validate simple closed non-overlapping exterior polygons (max 20; 500 vertices/ring; no holes), entrance within proposed 75 m and physical road-access confirmation; warn and require acknowledgment for overlaps. Area boundary vertex checks are a preliminary spatial constraint, not a legal/authoritative boundary guarantee. Public full-screen map and details use actual Leaflet tile layers; mobile collapsible results sit above map. Directions point to registered entrance, not a polygon centroid. GPS isn't stored as public location history.

## Media, security and deployment decisions

Photo JPEG/PNG/WebP up to 10 MB, panorama up to 25 MB; 10 assets per record. Reserve pending record, send binary image to protected completion route with If-Match, validate size/type and panorama aspect ratio; Sharp re-encode to remove metadata and fit Cloudinary free-plan stored-image limits (9.5 MB and 25 MP). Cloudinary authenticated upload; five-minute media tickets checked against current parking/staff access on each read; backend proxies bytes. No pending/failed/deleted/legacy assets in public response. Require manual privacy care (avoid identifiable faces/plates). Cloudinary authenticated delivery type, short-lived private download only on server, no-store responses. Cloudinary/Mongo commits are not one distributed transaction; reconcile possible orphaned assets after failures. V2 images require manual re-upload; legacy metadata is not deleted. Exact CORS, Origin checks on mutations, secure HttpOnly SameSite refresh cookie, access JWT 15 min, refresh 7 days, 12+ character passwords, no frontend secrets, rate limits and strict input validation. Geocoding explicitly submitted, single-process cache and serialized requests ~1/s; configure service terms/attribution and appropriate provider before scaling. Optional satellite imagery needs licensed source and attribution, no default imagery key. MongoDB Atlas replica set required; no Docker. Same-origin API proxy recommended for images. 38 original routes plus 1 protected image-content route; seven collections unchanged. Production official NMC data/permissions, hosting, retention, monitoring, privacy and backups remain unconfirmed. Last active admin protection; staff credentials created on setup. Demo records isolated from production, not authorized places. Verify geometry containment for complex concave survey areas and large datasets. Proposed thresholds and rules are engineering defaults, not official policy.
