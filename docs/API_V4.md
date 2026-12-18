# ParkLane API Documentation (Vidarbha & Shop Owner Release)

Base: `/api/v1`. Responses use `{success,data,meta?}`; errors use `{success:false,error:{code,message,fields?}}`.

## Public Endpoints (Anonymous)

| Method / route | Notes |
|---|---|
| GET `/public/regions` | Vidarbha regional metadata, divisions, and GeoJSON MultiPolygon boundary with OSM attribution |
| GET `/public/districts` | All 11 Vidarbha districts (Nagpur & Amravati Divisions) with centroids, bounding boxes, and GeoJSON MultiPolygons |
| GET `/public/talukas?district=...` | Verified talukas for a Vidarbha district |
| GET `/public/places/suggest?q=&district=&limit=&lat=&lng=` | Vidarbha-wide place autocomplete using configured provider (`geoapify` / `locationiq` / `photon` / `local`) + DB fallback; filtered to Vidarbha boundary |
| GET `/public/suggestions?q=&district=` | Local Vidarbha directory suggestions (backward-compatible alias) |
| GET `/public/parking` | Filters: `bbox`, `district`, `taluka`, `city`, `locality`, `ownershipType` (`GOVERNMENT`/`BUSINESS`), `eligibility`, `fee`, `accessible`, `vehicle`, `page`, `limit` |
| GET `/public/parking/nearby` | Nearby weighted recommendations across Vidarbha: `lat`, `lng`, `radius` (100..2000), `vehicle`, `arrival`, `duration`, `fee`, `accessible`, `maxCost`, `maxWalk`, `district`, `ownershipType`, `eligibility`, `includeRestricted` |
| GET `/public/parking/:id` | Public parking detail with associated business name, eligibility, media, and regulations |
| POST `/public/navigation` | `{parkingId,origin:[lng,lat],destination:[lng,lat]}` drive + walk GeoJSON legs via openrouteservice |
| POST `/public/reports` | Citizen reports with automatic district/taluka tagging |
| GET `/public/code/:code` | Permanent QR lookup (`PKL-NGP-...`, `PKL-AMT-...`, etc.) |

## Shop Owner Endpoints (`SHOP_OWNER` role)

| Method / route | Notes |
|---|---|
| POST `/owners/register` | Public Shop Owner + initial Business registration (rate-limited, forces `SHOP_OWNER` role & `PENDING_VERIFICATION` status) |
| GET / PATCH `/owners/profile` | Owner profile and verification status |
| GET `/owners/dashboard` | Database-driven facility counts, car/2W capacity, reports count, last updated |
| GET / POST `/owners/businesses` & PATCH `/owners/businesses/:id` | Manage owner's commercial establishments |
| POST `/owners/businesses/:id/documents` & GET `/owners/businesses/:id/documents/:docIndex` | Private Cloudinary upload/view for authorization proof |
| GET / POST `/owners/parking`, GET / PATCH `/owners/parking/:id` | Create & edit own business parking drafts (7-step wizard) |
| POST `/owners/parking/:id/submit` | Submit own draft for Traffic Police verification (requires verified owner account) |
| POST/COMPLETE/DELETE/PATCH `/owners/parking/:id/media*` | Cloudinary photo & 360° panorama management |
| GET / POST `/owners/parking/:id/revisions` | Non-material updates apply with audit; material changes create a `ParkingRevision` while retaining safe published info |
| POST `/owners/parking/:id/temporary-closure` | Immediate operator temporary closure / reopening |
| GET `/owners/reports` & GET `/owners/analytics` | Facility-scoped citizen feedback (without citizen contacts) and activity analytics |

## Staff & Regional Authority Endpoints

| Method / route | Role | Notes |
|---|---|---|
| GET `/staff/owners` | Admin (jurisdiction) | List Shop Owners & businesses in jurisdiction |
| POST `/staff/owners/:id/:action` | Admin (jurisdiction) | `review`, `approve`, `return`, `reject`, `suspend`, `restore` (reasons required for negative transitions) |
| GET `/staff/businesses/:id/documents/:docIndex` | Admin (jurisdiction) | View private owner authorization evidence (audit logged) |
| GET `/staff/revisions` & POST `/staff/revisions/:revId/:act` | Police / Admin | `review`/`approve`/`return`/`reject` (Police), `publish` (Admin) |
| GET `/staff/geography` & POST `/staff/geography/init-vidarbha` | Staff / Region Admin | Query & initialize 11 districts and 126 talukas |
| GET / POST / PATCH `/staff/assignments` | Admin / Survey Officer | Assign and update district, taluka, area, and inspection tasks |
| GET `/staff/analytics` | Admin (jurisdiction) | Regional analytics with `division`, `district`, `taluka`, `ownershipType`, `from`, `to` filters |
