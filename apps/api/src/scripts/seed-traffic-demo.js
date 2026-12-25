import mongoose from 'mongoose';
import argon2 from 'argon2';
import { User } from '../models/index.js';
import { R } from '../services/domain.js';
import { checkConfig } from '../config/env.js';
import { connect } from '../config/db.js';

// Same public demo credential used by the web quick-login button.
// Never run against real municipal data.
if (!process.argv.includes('--confirm-demo')) {
    throw Error('Demo database only. Pass --confirm-demo to create the public Traffic Police demo account.');
}
const email = 'traffic@parklane.local';
const password = 'ParkLaneTrafficDemo2027!';
checkConfig();
await connect({serverless:false});
try {
    const existing = await User.findOne({ email }).select('+passwordHash');
    if (existing) {
        if (existing.role !== R.T || !existing.isActive || existing.mustChangePassword || !await argon2.verify(existing.passwordHash, password))
            throw Error('Email already belongs to a different account. No existing account was changed.');
        console.log('Traffic Police demo already configured.');
    } else {
        await User.create({
            name:'Traffic Police Demo', email, role:R.T, isActive:true, mustChangePassword:false,
            jurisdiction:{level:'REGION', divisions:[], districts:[], talukas:[]}, areaIds:[],
            passwordHash:await argon2.hash(password,{type:argon2.argon2id})
        });
        console.log('Traffic Police demo account created.');
    }
} finally {
    await mongoose.disconnect();
}
