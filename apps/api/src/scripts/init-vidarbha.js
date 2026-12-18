import mongoose from 'mongoose';
import { checkConfig } from '../config/env.js';
import { connect } from '../config/db.js';
import { AdminGeography } from '../models/index.js';
import { initVidarbhaGeography } from '../services/vidarbha-db.js';

const dryRun = process.argv.includes('--dry-run');
checkConfig();
await connect();
try {
    if (!dryRun) await AdminGeography.createIndexes();
    const summary = await initVidarbhaGeography({ dryRun });
    console.log(dryRun ? '[DRY RUN] Vidarbha geography initialization preview:' : 'Vidarbha administrative geography initialized:', summary);
} finally {
    await mongoose.disconnect();
}
