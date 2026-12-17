# ParkLane V4 — upgrade and deployment notes

## Basis and scope

This source tree is an in-place extension of the delivered `ParkLane_V3_Atlas_Cloudinary_No_Docker.zip` (47 source files). It is not a rewrite. A separately edited copy on the user's Windows machine was not available, so merge any local changes before switching. React/Vite/Tailwind, Leaflet/Geoman/Pannellum, Express, MongoDB Atlas, JWT/Argon2 and authenticated Cloudinary media remain. No Docker, AWS or MinIO is needed. Added browser dependencies are `leaflet.markercluster` and `qrcode`. Optional route previews use server-side openrouteservice; they are never simulated.

## Upgrade a working V3 installation (Windows PowerShell)

1. Stop V3 (`Ctrl+C`). Make a backup of the project and take an Atlas backup or export your database using your existing approved backup method. Extract V4 into a **different folder**. Keep the V3 project for rollback and merge any local edits. Do not overwrite V3 files blindly.
2. Copy your existing `apps/api/.env` and `apps/web/.env` from V3 into the new matching directories. Do not share the contents or put them into version control. Retain the existing JWT secret, Atlas URI **including the same database name**, and Cloudinary configuration. Use `DEMO_MODE=false` for real records.
3. From the V4 root (folder containing `package.json`):
   ```powershell
   npm install
   npm run setup:env
   npm test
   npm run check
   npm run build
   npm run migrate:v4
   npm run dev
   ```
   `setup:env` only fills missing files. The migration initializes new indexes/collections, fills missing derived polygon areas and permanent codes for previously published real parking only, and does not delete, reclassify, reseed or change capacity or status of existing records. It is repeatable. A staging copy is recommended before changing an existing operational database. Avoid running V3 and V4 against the same database concurrently; V3 does not understand the new statuses. Rollback is safest using a pre-upgrade backup, as V4 writes new status values and data.
4. Do **not** seed an existing admin or demo data just to upgrade. For a genuinely new database only, configure Atlas/Cloudinary first, then use `npm run seed:admin` (with `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`) and optionally `npm run seed:demo` while demo mode is enabled. See the baseline README for initial configuration.
5. Optional: set `ORS_API_KEY` in `apps/api/.env` for live route preview. `ORS_BASE_URL` defaults to `https://api.openrouteservice.org` and can be configured for a compatible service. Server-side key only. Without the key the map, recommendations, reports, and external Google Maps directions still work; preview returns an explicit error. Two legs are driving-car and foot-walking, not live traffic or a specialized motorbike route. Provider coverage, quotas, and terms apply.
6. Set `VITE_PUBLIC_URL` in `apps/web/.env` to the externally reachable frontend origin (e.g. your HTTPS deployment URL) **before printing QR signboards**. `localhost` codes will not work from another device. Configure a licensed satellite layer if desired; existing optional map settings are retained.

## What changed, by requested section

| Requested area | V3 baseline | V4 implementation and remaining limits |
|---|---|---|
| GIS | MultiPolygon editor, entrance, overlap warning, GPS, full-screen, map selection | Added exit markers, local approximate area in m², road/usable width, undo/redo snapshots, cluster markers, regulation colors/legend, selected-marker pan, expanded radius. Existing overlap check is warning with acknowledgement, not a hard concurrent spatial uniqueness constraint. No separate official no-parking-zone inventory. Satellite remains configured externally. |
| NMC | Areas, users/roles, audit, parking management | Existing dashboard extended with status/known capacity/staff/report/reverification metrics, new analytics/reports, ward/locality fields, closures and QR panel. Ward is a text field, not an official ward-boundary dataset; no separate ward master list. |
| Traffic Police | Review and approval, flags | Explicit UNDER_REVIEW, RETURNED, REJECTED, SUSPENDED, DEACTIVATED plus legacy INACTIVE. Review queue status filter; reason required on negative transitions. Approval requires review; only admin publishes a current approved version. Emergency suspension and timed restrictive closures. No automatic reinstatement; reopen as draft and reverify. |
| Survey officer | Area assignments, map editor, draft, Cloudinary media | Four-step draft editor followed by saved draft media and review panels (six stages total), width/exit/vehicle capacity/schedules, returned draft editing, before-unload warning. Existing area assignments retained; not individual task tickets or full in-app navigation blocking. Upload photos one at a time; existing multiple-image collection retained. |
| Public finder | Map/list, GPS, explicit geocoding, public details | 100/250/500/1000/2000 m; fee, accessibility, planned IST visit, maximum estimated walk and cost, local registered-name suggestions, score/reason, draggable mobile result panel, map styles, regulation display. Preferences apply to destination search; city overview remains inventory. No unrestricted landmark autocomplete on public Nominatim. |
| Recommendation | Nearby distance query | Server-side weighted suitability with closure/duration/vehicle/cost/access filters, configurable weights, missing-data handling, best/closest/budget/access/bike/planned tags. Walking is a heuristic (1.25× straight-line distance at 80 m/min), not routed distance until actual preview. Cost estimate uses rounded fee units, not actual charged amount. Not vacancy probability. |
| Navigation | Google Maps entrance link | Optional real openrouteservice driving-car + foot-walking GeoJSON legs, metrics, errors, preview, separate colors/dashed walking line, recomputation by preview button, Google Maps external walking link. No turn-by-turn or real-time route tracking, no animated line drawing. |
| Citizen reports | None | Anonymous submission, all ten categories, unique private tracking reference, optional GPS/consented contact and private photo evidence (2 MB), rate limits/honeypot, admin queue/status/assignment/priority/history/contact audit and GIS pin preview. In-memory limits need distributed enforcement in production; evidence upload is separate from report creation and may need retry if upload fails. Assigned officer is recorded, but dedicated non-admin report inbox is not implemented. |
| Analytics | Status counts | Database-driven groupings for ward/locality/capacity/fees/status, review activity, report trends, frequently reported zones, QR loads, coarse search activity heatmap, CSV/print. Date applies to events/reports; inventory is snapshot. Unknown legacy capacity split stays unknown. Search events count API queries, not people; route preview counts successful requests, QR counts page loads. No official ward area/density denominator, formal coverage analysis, detailed resolution-time trends or traffic reduction estimates. |
| QR | None | Permanent `PKL-NGP-` + original ObjectId code, public lookup, warning on nonpublished zones, PNG/SVG download, signboard print and aggregate scan counts. Code is intentionally longer than a four-digit sequence to avoid counter races. Configure reachable public URL for physical signs. |
| Media | Private Cloudinary photographs, Pannellum, validated panoramas | Retains media upload/delete/retry and secure content tickets; adds panorama angle-based entrance/exit/landmark hotspots on draft media, lazy photo loading and full-size link. No full gallery carousel/lightbox or visual hotspot placement tool; replace panorama by removing and uploading in draft. |
| Time rules | All-day and same-day windows | Overnight, multiple intervals, per-window vehicle permission, explicit special dates, maximum duration, temporary/emergency restrictions. IST priority and whole-visit checks. Special dates are entered manually (no holiday feed), closures are append-only until expiry; no recurring festival rule generator, next-opening countdown, or automatic re-verification scheduler. |
| UI / animation | Responsive map-first and staff screens | Reused screens, teal/navy palette, card/chart transitions, light/dark toggle, legend, drag sheet, staged form, reduced-motion rules. No complete landing-page animation redesign, Motion/GSAP, swipeable cards, skeleton suite or page transition system. |
| Backend | Express routers, transactions, RBAC, request validation, audit | Existing modules extended; new regulations service and extensions router; no duplicate auth, no mock APIs. Central errors/rate limiting/transactions retained. No new centralized structured logging stack, distributed limiter or OpenAPI generation. |
| Database | 7 collections, GeoJSON entrance index | 9 collections (adds citizenReports and analyticsEvents), new parking/schedule/media fields, sparse unique parking code, boundary 2dsphere index, status/ward/locality/reverification and report indexes, anonymous analytics TTL. Schedules/closures embedded in parking records to reuse model and atomic versioning. Legacy state/records preserved. |

## Recommendation policy and security decisions

Default weights: distance 35, vehicle access 20, cost 15, allowed duration 15, freshness 10, accessibility preference 5. Override all six with valid nonnegative JSON `RECOMMENDATION_WEIGHTS`; the sum is normalized. Published real records only; demo results are marked and have no recommendation score. Unknown fee/freshness/accessibility data is not fabricated. If vehicle is unspecified, the service finds an eligible supported vehicle; BOTH requires both. When a real record is reopened for a material change, it becomes non-public and must repeat police verification; previously generated QR codes remain stable and resolve to an appropriate warning. Temporary closures only restrict permission, never expand it; only Traffic Police/NMC roles can add them. Do not treat map colors as current vacancy.

## Test and release checklist

Executed here: Node built-in unit suite (21 passed), JavaScript and JSX syntax scan (zero parse errors), source archive integrity. Existing end-to-end test adapted for explicit review state, but not executed. `npm install` could not complete because registry DNS is unavailable in this build environment; there was no access to live Atlas, Cloudinary, ORS or a browser with installed dependencies. No claim of production readiness. Run the install/build/test commands locally first, and smoke-test all three authority roles, actual uploads, QR scanning on a phone, route preview, reports with evidence, expired closure, and migration against a disposable database. Do not use real citizen contact or sensitive imagery for testing. Preserve a backup before production migration.

## Provider documentation
- Public Nominatim acceptable use (no per-keystroke autocomplete): https://operations.osmfoundation.org/policies/nominatim/
- openrouteservice GeoJSON directions: https://giscience.github.io/openrouteservice/api-reference/endpoints/directions/
