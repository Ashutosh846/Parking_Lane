# Vercel hosting edition

This archive extends V4 for **one Vercel project** hosting the React build and Express API at the same HTTPS origin. MongoDB Atlas and Cloudinary remain external services. Docker is not required. See [Vercel deployment guide](docs/VERCEL_DEPLOYMENT.md) before importing this repository. Local `npm run dev` remains supported.

# ParkLane V4 — Atlas + Cloudinary GIS upgrade (no Docker)

**Start with [V4 upgrade instructions and feature/limitation matrix](docs/UPGRADE_V4.md).** The [V4 API contract](docs/API_V4.md) documents new routes and intentional workflow changes. V4 is an upgrade of the actual V3 source, retains existing authentication, collections and cloud stack, and adds regulation-based recommendations, reporting, QR codes, analytics and advanced geometry. It does not track vacancy. No Docker is needed. The remainder of this README and the original technical/testing documents describe the V3 baseline; V4 docs supersede differences in status, fields, route counts and features. For existing users, copy both `.env` files securely, do not re-seed, back up Atlas, and run `npm run migrate:v4` before development.

## 1. Install and open

Use Node.js 22+ and npm. Extract this ZIP into a **new location** rather than overwriting an existing modified copy. Open the extracted `ParkLane` folder (the folder with `package.json`) in VS Code and use PowerShell:

```powershell
npm install
npm run setup:env
```

The setup script creates missing `.env` files and generates a random JWT secret. It never overwrites an existing `.env`. No Docker Desktop, MongoDB local server, MinIO, SILO or AWS setup is necessary. If you already have an Atlas database, keep its URI and database name; do not accidentally point production and demo deployments to the same database.

If npm reports blocked build scripts for trusted dependencies, review the warning and your npm version. For npm versions supporting `npm approve-scripts`, inspect the pending scripts and approve only the reviewed `argon2`/`esbuild` packages if necessary, then rebuild those packages. Do not globally enable arbitrary install scripts.

## 2. MongoDB Atlas

1. Open https://cloud.mongodb.com/ and select/create a development cluster supporting transactions (Atlas replica set).
2. Under Database Access create a database user with access to the development database. This is not your Atlas website login.
3. Under Network Access add your current public IP; update it when your network changes. Avoid allowing all IP addresses permanently.
4. Open Connect → Drivers → Node.js and copy the provided `mongodb+srv://...` URI. Substitute the database user's URL-encoded password, include the database name `parklane` before `?`, and remove any angle brackets or trailing backslashes.

## 3. Cloudinary

1. Create a free Cloudinary account at https://cloudinary.com/users/register/free (or use an existing account) and open https://console.cloudinary.com/.
2. Select your product environment. In Settings / API Keys find the Cloud Name, API Key and API Secret. Create a key if required. No unsigned upload preset is needed.
3. Open `apps/api/.env` and fill in the Atlas URI plus the three Cloudinary values. Do not share the secret values or put them in frontend variables.

```dotenv
NODE_ENV=development
PORT=5006
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@YOUR_CLUSTER.mongodb.net/parklane?retryWrites=true&w=majority
JWT_SECRET=KEEP_THE_RANDOM_VALUE_CREATED_BY_SETUP
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL=7d
WEB_ORIGIN=http://localhost:3006
DEMO_MODE=true
GEOCODER_BASE_URL=https://nominatim.openstreetmap.org
GEOCODER_CONTACT=your-contact@example.com
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret
```

Only the placeholders must be replaced; preserve the generated secret. Use the API key value exactly as provided. If using a previous `.env`, add the three Cloudinary settings, change the database URI to Atlas if needed, remove old S3/MinIO storage variables (no longer used), and preserve JWT secret. If you exposed any real credentials, rotate them.

`apps/web/.env` defaults to the correct API proxy and OpenStreetMap tiles. No map API key is required. Optional satellite tiles need a suitable provider and attribution.

## 4. Seed and run

PowerShell from the root folder (first run for a new database only):

```powershell
Remove-Item Env:MONGODB_URI -ErrorAction SilentlyContinue
$env:ADMIN_NAME = 'NMC Administrator'
$env:ADMIN_EMAIL = 'admin@parklane.local'
$env:ADMIN_PASSWORD = Read-Host 'Enter your own admin password (at least 12 characters)'
npm run seed:admin
Remove-Item Env:ADMIN_PASSWORD
npm run seed:demo
npm run dev
```

If an active admin already exists in the selected database, skip admin seeding. Demo seeding is optional and idempotent; seeded records are illustrative, not approved parking. The first admin must change their temporary password at first login.

| App | URL |
|---|---|
| Public parking finder | http://localhost:3006/ |
| Staff login | http://localhost:3006/staff/login |
| Staff dashboard | http://localhost:3006/staff/dashboard |
| Health | http://localhost:5006/api/v1/health |

For daily startup only `npm run dev` is required. Internet is required for Atlas, Cloudinary, geocoding and map tiles. A database connection is needed before the API listens. Media credentials are required only for media operations; the map, authentication and approval workflow can start without them.

## 5. Workflow and included features

NMC Admin provisions Traffic Police and Survey Officer accounts, assigns survey areas and publishes approved records. Survey Officer draws boundaries, sets a road-accessible entrance, enters parking details, uploads ordinary photos / 2:1 panoramas and submits. Traffic Police reviews and approves or returns with reason. Public users search only published parking with GPS, map selection, landmark search, vehicle filters and 100/250/500 m radius, without accounts. Full-screen desktop map, mobile result sheet, full-screen polygon editor, geocoding failure handling, tile indicators and optional satellite configuration from V2 are unchanged. Details show capacity, not vacancies; navigation targets the entrance. Safety flags and audit history are included.

## 6. Image storage and security

The original media initiation route reserves a record. The same completion route now accepts raw JPEG/PNG/WebP bytes and the `If-Match` record version header, rather than a JSON completion after an S3 upload. The API validates staff role, assigned area, draft state, file size/type, and 2:1 panorama geometry before re-encoding with Sharp. It uploads only processed JPEGs to Cloudinary as `authenticated` assets, using the server SDK and unique public IDs. No Cloudinary secret or upload-signing capability is exposed to the browser. Ordinary photo input cap 10 MiB; panorama input cap 25 MiB; at most ten media records per parking area. Cloudinary currently documents a 10 MB/25 MP free-plan image limit; the backend caps stored JPEGs at 9.5 million bytes and 25 MP, with panorama width at most 6400px (preserving aspect ratio) to fit. The Cloudinary account may impose other quotas; monitor usage. See https://cloudinary.com/pricing/compare-plans and https://cloudinary.com/documentation/control_access_to_media.

A new route, `GET /api/v1/public/media/:mediaId/content?ticket=...`, returns image bytes via the API. It checks a five-minute application-signed media ticket, current parking visibility or current staff account/session/scope, and ready status. Then the API fetches the private Cloudinary JPEG with a short-lived signed download URL. Same-origin delivery avoids browser cross-origin issues for Pannellum; no-store headers prevent ordinary browser caching. Reload parking details to obtain new tickets. Staff tickets are bearer capabilities, so keep them out of logs and do not share them. Already downloaded images cannot be recalled. Backend image proxy traffic and Cloudinary delivery count toward hosting and service quotas.

If a photo upload fails after reserving a record, reselect the original file in the pending item's Retry field or remove it and register a fresh upload. Delete removes the database record from view and attempts Cloudinary deletion. A cleanup warning means the asset still needs reconciliation; MongoDB and Cloudinary cannot share one atomic transaction. Admin may need to remove orphaned assets from the Cloudinary console after checking references. Never delete by a whole shared prefix without checking references. Image metadata remains in the original `parkingMedia` collection; `storageProvider: 'cloudinary'` is added and `objectKey` stores a Cloudinary public ID.

Existing S3/MinIO images from V2 are **not migrated automatically**. Their metadata stays in MongoDB, but the new public API omits them and the staff UI shows a legacy warning; to migrate, back up original photos, reopen the parking record as a draft, remove the old media record, upload the original photo to Cloudinary, and re-verify/publish. Old image objects remain in their original storage. This does not affect parking or staff records. If no photos were uploaded before, nothing needs migration.

## 7. Verification and troubleshooting

```powershell
npm run check
npm test
npm run build
```

- `ECONNREFUSED 127.0.0.1:27017` means a local database URI or environment override remains. Set Atlas URI in `apps/api/.env`, remove the shell override, restart. Do not start Docker.
- `querySrv EBADNAME` usually means a malformed SRV hostname, such as a trailing backslash. Copy the connection string from Atlas and remove placeholders. `querySrv ENOTFOUND`/timeout can indicate DNS/network issues or a paused cluster. Check Network Access and credentials. Do not paste credentials into chat or logs.
- API proxy `ECONNREFUSED 127.0.0.1:5006`: inspect backend terminal; verify the Atlas connection and health before refreshing the map.
- `STORAGE_NOT_CONFIGURED`: set Cloudinary variables, restart API. `STORAGE_UPLOAD_FAILED`: confirm the key belongs to the chosen cloud, secret is correct, account permits authenticated uploads and quota remains. For panorama, use a real 2:1 image, not a normal photo. Reload details if image ticket expires.
- Map tiles need internet; manual location/map selection works when GPS or geocoder is unavailable. Demo data requires `DEMO_MODE=true` and seeding.

Current checks: 13 dependency-free unit tests (nine existing plus four image-policy tests), syntax checks. Full build and real Atlas/Cloudinary integration are not verified here because npm registry DNS is unavailable and no cloud credentials were supplied. `docs/TESTING.md` includes optional actual upload and role/visibility checks. No credentials are bundled.

## 8. Production

Deploy only after integration and field verification. Use HTTPS and a trusted reverse proxy; serve `apps/web/dist` and proxy `/api/v1` to the Node API on the same origin. Set `NODE_ENV=production`, `DEMO_MODE=false`, `WEB_ORIGIN=https://your-host`. Use separate development/production Atlas databases and Cloudinary environments, appropriate network access, least-privilege keys, monitoring, quotas, backups, privacy review and orphan reconciliation. Configure proxy request body limits for 25 MiB uploads and request timeouts for image processing; redact `ticket` and all credentials from proxy access logs. No official NMC authorization or inventory is bundled. Follow `docs/TECHNICAL_SPEC.md` for API/schema details and `docs/TESTING.md` for acceptance checks.
