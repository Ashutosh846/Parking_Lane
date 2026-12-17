import mongoose from 'mongoose';
import { createHmac, randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { fail } from './domain.js';
// One provider call at a time across all warm/cold instances sharing this database.
// Cache only results for explicit place queries, never associate them with a user or IP.
export async function sharedGeocode(q, lookup) {
    const c=mongoose.connection.collection('deploymentRateLimits');
    const key='geocode:'+createHmac('sha256',config.secret).update(config.geocoder+'|'+q.toLowerCase()).digest('hex');
    const cached=await c.findOne({_id:key,expiresAt:{$gt:new Date()}});
    if(cached) return cached.data;
    const lock='geocode-lock', lease=randomUUID(), now=Date.now();
    try { await c.findOneAndUpdate({_id:lock,expiresAt:{$lte:new Date(now)}},{$set:{lease,expiresAt:new Date(now+15000)}},{upsert:true,returnDocument:'after'}); }
    catch(e){if(e.code===11000)fail(429,'GEOCODER_BUSY','Place search is busy. Retry in a moment or choose a point on the map.');throw e;}
    try {
        const data=await lookup(q);
        await c.updateOne({_id:key},{$set:{data,expiresAt:new Date(Date.now()+86400000)}},{upsert:true});
        return data;
    } finally {
        await c.updateOne({_id:lock,lease},{$set:{expiresAt:new Date(Math.max(now+1100,Date.now()))}});
    }
}
