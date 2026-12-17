import localRateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { createHmac } from 'node:crypto';
import { config } from '../config/env.js';
export function rateLimit(options) {
    if (!config.serverless) return localRateLimit(options);
    const { windowMs=60000, limit=60, handler } = options;
    return async (req,res,next) => {
        try {
            const now=Date.now(), end=(Math.floor(now/windowMs)+1)*windowMs;
            const scope=req.route ? `${req.method}:${req.baseUrl}:${req.route.path}` : 'global';
            const key=createHmac('sha256',config.secret).update(`${scope}|${req.ip}|${windowMs}|${end}`).digest('hex');
            const collection=mongoose.connection.collection('deploymentRateLimits');
            const update={$inc:{count:1},$setOnInsert:{expiresAt:new Date(end)}};
            let row;
            try { row=await collection.findOneAndUpdate({_id:key},update,{upsert:true,returnDocument:'after'}); }
            catch(error) { if(error.code!==11000) throw error; row=await collection.findOneAndUpdate({_id:key},{$inc:{count:1}},{returnDocument:'after'}); }
            if (!row) throw Error('Rate counter unavailable');
            if(row.count>limit){res.set('Retry-After',String(Math.max(1,Math.ceil((end-now)/1000))));return handler(req,res,next,options);}
            next();
        } catch(error) { next(error); }
    };
}
