import { AdminGeography } from '../models/index.js';
import {
    VIDARBHA_DIVISIONS, VIDARBHA_LANDMARKS, getDistricts,
    getDatasetMeta, getVidarbhaMultiPolygon, getDivisionMultiPolygon
} from './vidarbha.js';

/**
 * Idempotently populates Maharashtra -> Vidarbha -> Divisions -> 11 Districts -> 126 Talukas -> Landmarks
 * in AdminGeography without fabricating survey areas or parking records.
 */
export async function initVidarbhaGeography({ dryRun = false } = {}) {
    const meta = getDatasetMeta();
    const summary = { upserted: 0, districts: 0, talukas: 0, landmarks: 0 };

    const ops = [];
    const upsert = (doc) => {
        summary.upserted++;
        if (dryRun) return;
        ops.push({
            updateOne: {
                filter: { code: doc.code },
                update: { $set: doc },
                upsert: true
            }
        });
    };

    upsert({
        code: 'STATE-MH',
        name: 'Maharashtra',
        marathiName: 'महाराष्ट्र',
        level: 'STATE',
        centroid: { type: 'Point', coordinates: [75.7139, 19.7515] },
        ...meta
    });

    upsert({
        code: 'REG-VID',
        name: 'Vidarbha',
        marathiName: 'विदर्भ',
        level: 'REGION',
        parentCode: 'STATE-MH',
        centroid: { type: 'Point', coordinates: [78.5, 20.6] },
        boundary: getVidarbhaMultiPolygon(),
        ...meta
    });

    for (const div of VIDARBHA_DIVISIONS) {
        upsert({
            code: div.code,
            name: `${div.name} Division`,
            marathiName: div.marathiName,
            level: 'DIVISION',
            parentCode: 'REG-VID',
            division: div.name,
            boundary: getDivisionMultiPolygon(div.name),
            ...meta
        });
    }

    for (const d of getDistricts()) {
        summary.districts++;
        const distCode = `DIST-${d.code}`;
        upsert({
            code: distCode,
            name: d.name,
            marathiName: d.marathiName,
            altNames: [d.code],
            level: 'DISTRICT',
            parentCode: d.division === 'Nagpur' ? 'DIV-NGP' : 'DIV-AMT',
            division: d.division,
            district: d.name,
            centroid: d.centroid,
            boundary: d.boundary,
            bbox: d.bbox,
            ...meta
        });

        for (let i = 0; i < d.talukas.length; i++) {
            const t = d.talukas[i];
            summary.talukas++;
            const slug = t.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
            upsert({
                code: `TAL-${d.code}-${slug}`,
                name: t.name,
                marathiName: t.marathiName,
                altNames: t.aliases || [],
                level: 'TALUKA',
                parentCode: distCode,
                division: d.division,
                district: d.name,
                taluka: t.name,
                centroid: { type: 'Point', coordinates: [t.lng, t.lat] },
                ...meta
            });
        }
    }

    for (let i = 0; i < VIDARBHA_LANDMARKS.length; i++) {
        const lm = VIDARBHA_LANDMARKS[i];
        summary.landmarks++;
        const slug = lm.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
        upsert({
            code: `PLC-${slug}-${i + 1}`,
            name: lm.name,
            marathiName: lm.marathiName,
            altNames: lm.aliases || [],
            level: 'WARD_LOCALITY',
            division: getDistricts().find(x => x.name === lm.district)?.division,
            district: lm.district,
            taluka: lm.taluka,
            centroid: { type: 'Point', coordinates: [lm.lng, lm.lat] },
            ...meta
        });
    }

    if (!dryRun && ops.length) {
        await AdminGeography.bulkWrite(ops, { ordered: false });
    }
    return summary;
}
