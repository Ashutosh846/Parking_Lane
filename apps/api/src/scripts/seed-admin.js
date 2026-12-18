import mongoose from 'mongoose';
import argon2 from 'argon2';
import { User } from '../models/index.js';
import { R } from '../services/domain.js';
import { checkConfig } from '../config/env.js';
import { connect } from '../config/db.js';
import { account, parse } from '../services/validation.js';

checkConfig();
const scope = (process.env.ADMIN_JURISDICTION || 'REGION').toUpperCase();
const jurisdiction = scope === 'DISTRICT'
    ? { level: 'DISTRICT', divisions: ['Nagpur'], districts: [process.env.ADMIN_DISTRICT || 'Nagpur'], talukas: [] }
    : { level: 'REGION', divisions: [], districts: [], talukas: [] };

const b = parse(account, {
    name: process.env.ADMIN_NAME || 'Vidarbha Regional Administrator',
    email: process.env.ADMIN_EMAIL,
    role: R.A,
    areaIds: [],
    jurisdiction,
    temporaryPassword: process.env.ADMIN_PASSWORD
});

await connect();
try {
    if (await User.exists({ role: R.A, isActive: true }))
        throw Error('An active admin already exists. Use staff management.');
    await User.create({
        name: b.name,
        email: b.email,
        role: R.A,
        jurisdiction: b.jurisdiction,
        passwordHash: await argon2.hash(b.temporaryPassword, { type: argon2.argon2id }),
        areaIds: [],
        mustChangePassword: true
    });
    console.log(`Admin created (${jurisdiction.level} scope). Change temporary password on login.`);
} finally {
    await mongoose.disconnect();
}
