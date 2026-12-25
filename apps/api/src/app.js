import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from './middleware/rate-limit.js';
import mongoose from 'mongoose';
import { config } from './config/env.js';
import { requestId, checkOrigin, notFound, errorHandler, ok, limitHandler } from './middleware/http.js';
import { auth } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin.js';
import { parkingRoutes } from './routes/parking.js';
import { mediaRoutes } from './routes/media.js';
import { publicRoutes } from './routes/public.js';
import { ownerRoutes } from './routes/owners.js';
import { publicExtensions, staffExtensions } from './routes/extensions.js';
import { publicRestrictedZones, staffRestrictedZones } from './routes/restricted-zones.js';

const app = express();
app.disable('x-powered-by');
if (config.production) app.set('trust proxy', 1);

app.use(
    helmet(),
    requestId,
    (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
    cors({
        origin: config.origin,
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'If-Match'],
        methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']
    }),
    express.json({ limit: '1mb' }),
    cookieParser(),
    checkOrigin,
    rateLimit({ handler: limitHandler, windowMs: 60000, limit: 300, standardHeaders: true, legacyHeaders: false })
);

app.get('/api/v1/health', (req, res) =>
    mongoose.connection.readyState === 1
        ? ok(res, { status: 'ok', region: 'Vidarbha' })
        : res.status(503).json({ success: false, error: { code: 'UNAVAILABLE', message: 'Service unavailable' } })
);

app.use('/api/v1/public', publicRestrictedZones, publicExtensions, publicRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/owners', ownerRoutes);
app.use('/api/v1/staff', auth, adminRoutes, staffRestrictedZones, staffExtensions, parkingRoutes, mediaRoutes);
app.use(notFound, errorHandler);

export default app;
