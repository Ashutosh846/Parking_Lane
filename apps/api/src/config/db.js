import mongoose from 'mongoose';
import { config } from './env.js';
import { models } from '../models/index.js';
export async function connect() { await mongoose.connect(config.mongo); await Promise.all(models.map(m => m.init())); }
export async function transaction(fn) { const s = await mongoose.startSession(); try {
    let result;
    await s.withTransaction(async () => { result = await fn(s); });
    return result;
}
finally {
    await s.endSession();
} }
