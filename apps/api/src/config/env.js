import 'dotenv/config';
const e = process.env;
export const config = {
    serverless: e.VERCEL === '1' || e.PARKLANE_SERVERLESS === 'true',
    production: e.NODE_ENV === 'production' || e.VERCEL === '1' || e.PARKLANE_SERVERLESS === 'true',
    port: Number(e.PORT || 5006),
    mongo: e.MONGODB_URI,
    secret: e.JWT_SECRET,
    accessTtl: e.ACCESS_TOKEN_TTL || '15m',
    refreshTtl: e.REFRESH_TOKEN_TTL || '7d',
    origin: e.WEB_ORIGIN || 'http://localhost:3006',
    demo: e.NODE_ENV !== 'production' && e.VERCEL !== '1' && e.PARKLANE_SERVERLESS !== 'true' && e.DEMO_MODE === 'true',
    geocoder: e.GEOCODER_BASE_URL || 'https://nominatim.openstreetmap.org',
    geocoderProvider: (e.GEOCODER_PROVIDER || 'local').toLowerCase(),
    geocoderApiKey: e.GEOCODER_API_KEY?.trim() || '',
    geocoderBaseUrl: e.GEOCODER_BASE_URL?.trim() || '',
    contact: e.GEOCODER_CONTACT || '',
    cloudName: e.CLOUDINARY_CLOUD_NAME?.trim(),
    cloudKey: e.CLOUDINARY_API_KEY?.trim(),
    cloudSecret: e.CLOUDINARY_API_SECRET?.trim()
};

export function duration(s) {
    const m = /^(\d+)(s|m|h|d)$/.exec(s);
    if (!m || !Number(m[1])) throw Error('Invalid TTL');
    return Number(m[1]) * ({ s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]]);
}

export function checkConfig() {
    if (!config.mongo || !config.secret || config.secret.length < 32 || config.secret.startsWith('replace-'))
        throw Error('Set MONGODB_URI and a unique JWT_SECRET (32+ characters)');
    if (!/^mongodb(?:\+srv)?:\/\//.test(config.mongo) || config.mongo.includes('\\') || config.mongo.includes('<') || config.mongo.includes('>') || config.mongo.includes('USERNAME:PASSWORD'))
        throw Error('Use a valid MongoDB connection string with real credentials; remove any backslashes or placeholders.');
    duration(config.accessTtl);
    duration(config.refreshTtl);
    if (config.production && (!config.origin.startsWith('https://') || new URL(config.origin).origin !== config.origin))
        throw Error('HTTPS WEB_ORIGIN required');
}
