import mongoose from 'mongoose';
import {checkConfig} from '../config/env.js';
import {connect} from '../config/db.js';
import {Parking} from '../models/index.js';
import {publicCode,areaSqMeters} from '../services/regulations.js';
checkConfig();await connect();try{let count=0;for await(const p of Parking.find({}).cursor()){const set={};if(!p.parkingCode&&!p.isDemo&&(p.publishedAt||p.status==='PUBLISHED'))set.parkingCode=publicCode(p._id);if(p.areaSqMeters==null&&p.boundary)set.areaSqMeters=areaSqMeters(p.boundary);if(Object.keys(set).length){await Parking.updateOne({_id:p._id,version:p.version},{$set:set});count++;}}console.log(`Updated ${count} records (derived fields only; no status or capacity changes)`);}finally{await mongoose.disconnect();}
