> V3 baseline documentation. For the current V4 lifecycle, API additions, migration and known limits see [UPGRADE_V4.md](UPGRADE_V4.md) and [API_V4.md](API_V4.md).

# Acceptance and verification checklist

Use a disposable development database with `DEMO_MODE=true`. Run `npm run check`, `npm test`, `npm run build` after dependency installation.

## HTTP integration

Seed admin, change temporary password in UI, run app, then in another PowerShell terminal:

```powershell
$env:ALLOW_DISPOSABLE_DB_TEST = 'yes'
$env:TEST_ADMIN_EMAIL = 'admin@parklane.local'
$env:TEST_ADMIN_PASSWORD = 'YOUR_CHANGED_ADMIN_PASSWORD'
npm run test:integration
Remove-Item Env:TEST_ADMIN_PASSWORD
Remove-Item Env:ALLOW_DISPOSABLE_DB_TEST
```

The script creates labelled demo test areas, staff, and parking records, checks password change, access scope, stale versions, approval, publication, nearby GIS, flags, deactivation, history and session revocation. Test records remain in the disposable database. Do not run against production. This integration script is provided but not executed in generation environment.

## Manual browser checks

1. Public map loads actual tiles (network required); zoom/pan, choose on map, GPS success/denied, manual geocode and failure. Confirm 100/250/500 m circles, vehicle filters, nearest ordering and no login. Test full-screen desktop, exit via button and Escape; mobile map fills viewport with overlay controls and collapsible bottom sheet. Check tile loading/failure states, details, attribution. If permitted satellite source configured, switch and verify attribution. Demo labels and disabled navigation are mandatory.
2. Admin logs in, must change temporary password, sign in again. Create survey area with optional polygon, create survey officer assigned to area, create police. Edit role/assignments, disable and reset test user, verify sessions revoked. Last active admin cannot be disabled.
3. Survey officer: register draft with name/lane/address/vehicles/capacity/fees/timing/date, draw/modify/delete polygons, full-screen editor, mark entrance, confirm on-site road access. Save; reload. Check another area denied and invalid entrance/geometry rejected. Upload normal photo and real 2:1 panorama; verify preview and removal; reject oversized/wrong-format files; pending/failed never public.
4. Submit draft. Check no public visibility. Test overlap acknowledgment and stale version rejection. Police sees queue, reviews polygon and media, returns with reason or approves. Admin cannot approve; police cannot publish. Admin publishes current approval, anonymous detail and nearby search show it. Reopen and verify hidden until reapproval. Safety flag appears in admin records; deactivate and confirm public 404. Verify review/audit history scope and no leaked hashes/staff fields.
5. Verify responsive forms, loading/empty/retry/error states, keyboard navigation, protected media URL expiry/reload, mobile browser compatibility. Confirm MongoDB indexes, transaction rollback and backup restoration. Validate official parking on-site before public release.

## Current validation status

- JavaScript and JSX syntax checks: run in generation environment.
- Nine dependency-free domain tests and four image-policy tests: run in generation environment.
- Dependency installation blocked by registry DNS (EAI_AGAIN). Full production bundle, actual Atlas/Cloudinary integration, browser rendering and integration script remain unverified. This is source code, not a hosted or production-certified system.

## Cloudinary integration (optional)

Run only with a disposable Atlas development database and a Cloudinary test environment. Add `$env:TEST_CLOUDINARY_MEDIA = 'yes'` before `npm run test:integration`. The script generates JPEG fixtures, reserves media, uploads through the real protected API, checks authenticated reads and invalid-ticket rejection, removes a photo, publishes a panorama, checks public delivery, deactivates and verifies the previously issued public ticket is denied. It leaves the test panorama and test records for inspection; remove test assets after verifying references. Test actual interactive Pannellum viewing separately in a browser. No paid plan is required for the small synthetic fixtures if account quotas are available.

Free-tier fit: server limits processed output to 9.5 MB and 25 MP, photo inputs 10 MiB and panorama inputs 25 MiB. Verify the actual plan limits; large panoramas are resized without changing their aspect ratio.
