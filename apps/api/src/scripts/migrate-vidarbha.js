import mongoose from 'mongoose';
import { checkConfig } from '../config/env.js';
import { connect } from '../config/db.js';
import { models, User, Area, Parking, Report, AdminGeography } from '../models/index.js';
import { R } from '../services/domain.js';
import { findDistrictForPoint, resolveDistrict } from '../services/vidarbha.js';
import { initVidarbhaGeography } from '../services/vidarbha-db.js';
import { publicCode, areaSqMeters } from '../services/regulations.js';

const dryRun = process.argv.includes('--dry-run');
checkConfig();
await connect();

const summary = {
    dryRun,
    geography: null,
    indexesEnsured: 0,
    adminsScopedToNagpur: 0,
    areasUpdated: 0,
    parkingUpdated: 0,
    parkingAmbiguous: 0,
    reportsUpdated: 0
};

try {
    // 1. Ensure new indexes safely (additive only; never drops existing indexes)
    if (!dryRun) {
        for (const M of models) {
            await M.createIndexes();
            summary.indexesEnsured++;
        }
    }

    // 2. Initialize 11 Vidarbha districts and 126 talukas in AdminGeography
    summary.geography = await initVidarbhaGeography({ dryRun });

    const geoByDistrict = new Map(
        (await AdminGeography.find({ level: 'DISTRICT' }).select('_id name').lean())
            .map(g => [g.name, g._id])
    );

    // 3. Preserve existing NMC_ADMIN permissions without expanding them region-wide
    for await (const u of User.find({ role: R.A, 'jurisdiction.level': { $exists: false } }).cursor()) {
        summary.adminsScopedToNagpur++;
        if (!dryRun) {
            await User.updateOne(
                { _id: u._id },
                { $set: { jurisdiction: { level: 'DISTRICT', divisions: ['Nagpur'], districts: ['Nagpur'], talukas: [] } } }
            );
        }
    }

    // 4. Backfill Areas only when district can be determined reliably
    for await (const a of Area.find({}).cursor()) {
        const set = {};
        let dist = a.district ? resolveDistrict(a.district) : null;
        if (!dist && a.boundary?.coordinates?.[0]?.[0]?.[0]) {
            const [lng, lat] = a.boundary.coordinates[0][0][0];
            dist = findDistrictForPoint(lat, lng);
        }
        if (!dist && a.code?.includes('NGP')) dist = resolveDistrict('Nagpur');
        if (dist) {
            if (!a.district) set.district = dist.name;
            if (!a.division) set.division = dist.division;
            if (!a.adminGeoId && geoByDistrict.get(dist.name)) set.adminGeoId = geoByDistrict.get(dist.name);
        }
        if (!a.surveyStatus) set.surveyStatus = 'UNASSIGNED';
        if (Object.keys(set).length) {
            summary.areasUpdated++;
            if (!dryRun) await Area.updateOne({ _id: a._id }, { $set: set });
        }
    }

    const areaMap = new Map((await Area.find({}).select('division district taluka').lean()).map(a => [String(a._id), a]));

    // 5. Backfill Parking records non-destructively (preserve codes, statuses, capacities, media, history)
    for await (const p of Parking.find({}).cursor()) {
        const set = {};
        if (!p.ownershipType) set.ownershipType = 'GOVERNMENT';
        if (!p.eligibility) set.eligibility = p.fee?.type === 'PAID' ? 'PUBLIC_PAID' : 'PUBLIC_FREE';
        if (!p.parkingCode && !p.isDemo && (p.publishedAt || p.status === 'PUBLISHED')) {
            set.parkingCode = publicCode(p._id, resolveDistrict(p.district)?.code || 'NGP');
        }
        if (p.areaSqMeters == null && p.boundary) set.areaSqMeters = areaSqMeters(p.boundary);

        if (!p.district) {
            let detected = null;
            if (p.entrance?.coordinates?.length === 2) {
                const [lng, lat] = p.entrance.coordinates;
                detected = findDistrictForPoint(lat, lng);
            }
            if (!detected && p.areaId) {
                const areaDoc = areaMap.get(String(p.areaId));
                if (areaDoc?.district) detected = resolveDistrict(areaDoc.district);
            }
            if (detected) {
                set.district = detected.name;
                set.division = detected.division;
                if (geoByDistrict.get(detected.name)) set.adminGeoId = geoByDistrict.get(detected.name);
                set.geographyAmbiguous = false;
            } else if (!p.geographyAmbiguous) {
                set.geographyAmbiguous = true;
                summary.parkingAmbiguous++;
            }
        }

        if (Object.keys(set).length) {
            summary.parkingUpdated++;
            if (!dryRun) await Parking.updateOne({ _id: p._id, version: p.version }, { $set: set });
        }
    }

    // 6. Backfill Citizen Reports geographical metadata from linked parking or coordinates
    const parkingGeoMap = new Map(
        (await Parking.find({}).select('division district taluka ownershipType').lean())
            .map(p => [String(p._id), p])
    );
    for await (const r of Report.find({ district: { $exists: false } }).cursor()) {
        const set = {};
        if (r.parkingId && parkingGeoMap.get(String(r.parkingId))) {
            const p = parkingGeoMap.get(String(r.parkingId));
            if (p.district) set.district = p.district;
            if (p.division) set.division = p.division;
            if (p.taluka) set.taluka = p.taluka;
            if (p.ownershipType) set.ownershipType = p.ownershipType;
        } else if (r.coordinates?.coordinates?.length === 2) {
            const d = findDistrictForPoint(r.coordinates.coordinates[1], r.coordinates.coordinates[0]);
            if (d) { set.district = d.name; set.division = d.division; }
        }
        if (Object.keys(set).length) {
            summary.reportsUpdated++;
            if (!dryRun) await Report.updateOne({ _id: r._id }, { $set: set });
        }
    }

    console.log(dryRun ? '[DRY RUN] Vidarbha migration summary:' : 'Vidarbha migration completed:', summary);
} finally {
    await mongoose.disconnect();
}
