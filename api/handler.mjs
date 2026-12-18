
import app from '../apps/api/src/app.js';
import { checkConfig } from '../apps/api/src/config/env.js';
import { connect } from '../apps/api/src/config/db.js';
import { apiRequestUrl } from '../apps/api/src/config/vercel-path.js';

export default async function handler(req, res) {

    const url = apiRequestUrl(req.url);

    if (!url) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');

        return res.end(JSON.stringify({
            success: false,
            error: {
                code: 'NOT_FOUND',
                message: 'API route not found'
            }
        }));
    }

    // Normalize the API request URL
    req.url = url;

    // Rebuild query parameters after Vercel routing
    const queryParser = app.get('query parser fn');

    req.query = queryParser(
        new URL(url, 'http://localhost').search.slice(1)
    );

    // Log parameter names without exposing sensitive values
    console.log('API Query Keys:', Object.keys(req.query));

    try {
        checkConfig();
        await connect({ serverless: true });
    } catch (error) {

        console.error(
            'ParkLane database/config initialization failed',
            error.name,
            error.code || ''
        );

        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');

        return res.end(JSON.stringify({
            success: false,
            error: {
                code: 'UNAVAILABLE',
                message: 'Database or server configuration unavailable'
            }
        }));
    }

    await new Promise((resolve, reject) => {
        res.once('finish', resolve);
        res.once('close', resolve);

        try {
            app(req, res);
        } catch (error) {
            reject(error);
        }
    });
}
