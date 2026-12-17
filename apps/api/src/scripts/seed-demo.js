import mongoose from 'mongoose';
import { config, checkConfig } from '../config/env.js';
import { connect } from '../config/db.js';
import { User, Area, Parking } from '../models/index.js';
import { R } from '../services/domain.js';
checkConfig();
if (!config.demo)
    throw Error('Demo mode must be enabled outside production');
await connect();
try {
    const u = await User.findOne({ role: R.A, isActive: true });
    if (!u)
        throw Error('Seed admin first');
    let area = await Area.findOne({ code: 'DEMO_NAGPUR' });
    if (!area)
        area = await Area.create({ name: 'Demo survey area (not verified)', code: 'DEMO_NAGPUR', createdBy: u._id, updatedBy: u._id });
    for (let i = 0; i < 3; i++) {
        const x = 79.088 + i * .001, y = 21.1458 + i * .0005, name = `DEMO Parking ${i + 1} — not verified`;
        if (await Parking.exists({ areaId: area._id, name, isDemo: true }))
            continue;
        await Parking.create({ areaId: area._id, name, lane: 'Illustrative location only', address: 'Sample coordinates — do not use for parking', vehicleTypes: i === 1 ? ['BIKE'] : ['CAR', 'BIKE'], capacity: { total: 10 + i }, fee: { type: 'FREE' }, timing: { mode: 'ALL_DAY' }, surveyDate: new Date(), entrance: { type: 'Point', coordinates: [x, y] }, boundary: { type: 'MultiPolygon', coordinates: [[[[x, y], [x + .0002, y], [x + .0002, y + .00008], [x, y + .00008], [x, y]]]] }, roadAccessConfirmed: true, status: 'PUBLISHED', isDemo: true, createdBy: u._id, updatedBy: u._id, restrictions: 'Demonstration only. Not authorized parking.' });
    }
    console.log('Demo parking created (no real authorization)');
}
finally {
    await mongoose.disconnect();
}
