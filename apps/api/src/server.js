import mongoose from 'mongoose';
import app from './app.js';
import { config, checkConfig } from './config/env.js';
import { connect } from './config/db.js';
checkConfig();
await connect();
const server = app.listen(config.port, () => console.log(`ParkLane API listening on ${config.port}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(async () => { await mongoose.disconnect(); process.exit(0); }));
