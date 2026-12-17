import app from '../apps/api/src/app.js';
import { checkConfig } from '../apps/api/src/config/env.js';
import { connect } from '../apps/api/src/config/db.js';
import { apiRequestUrl } from '../apps/api/src/config/vercel-path.js';
// Node.js function: do not start a listener or disconnect the shared Mongo pool per request.
export default async function handler(req, res) {
    const url = apiRequestUrl(req.url);
    if (!url) { res.statusCode = 404; res.setHeader('Content-Type','application/json'); res.setHeader('Cache-Control','no-store'); return res.end(JSON.stringify({success:false,error:{code:'NOT_FOUND',message:'API route not found'}})); }
    req.url = url;
    try { checkConfig(); await connect({serverless:true}); }
    catch (error) {
        console.error('ParkLane database/config initialization failed',error.name, error.code || '');
        res.statusCode = 503; res.setHeader('Content-Type','application/json'); res.setHeader('Cache-Control','no-store');
        return res.end(JSON.stringify({success:false,error:{code:'UNAVAILABLE',message:'Database or server configuration unavailable'}}));
    }
    await new Promise((resolve,reject)=>{
        res.once('finish',resolve);res.once('close',resolve);
        try { app(req,res); } catch(error) { reject(error); }
    });
}
