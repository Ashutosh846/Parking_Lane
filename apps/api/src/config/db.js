import mongoose from 'mongoose';
import { config } from './env.js';
import { models } from '../models/index.js';
let connectionTask;
export async function connect({ serverless = config.serverless } = {}) {
    if (connectionTask) return connectionTask;
    connectionTask = (async () => {
        if (mongoose.connection.readyState !== 1) await mongoose.connect(config.mongo, {
            maxPoolSize: serverless ? 5 : 20, minPoolSize: 0, maxIdleTimeMS: 60000,
            serverSelectionTimeoutMS: 12000, autoIndex: !serverless, autoCreate: !serverless
        });
        if (!serverless) await Promise.all(models.map(m => m.init()));
        if (serverless) await mongoose.connection.collection('deploymentRateLimits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
        return mongoose.connection;
    })();
    try { return await connectionTask; } catch (error) { connectionTask = undefined; throw error; }
}
mongoose.connection.on('disconnected', () => { connectionTask = undefined; });
export async function transaction(fn) { const s = await mongoose.startSession(); try {
    let result;
    await s.withTransaction(async () => { result = await fn(s); });
    return result;
}
finally {
    await s.endSession();
} }
