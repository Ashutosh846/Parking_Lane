import mongoose from 'mongoose';
import {
    R, statuses, ownerStatuses, ownershipTypes, parkingEligibility,
    businessCategories, surveyAssignmentStatuses, jurisdictionLevels,
    coord, validBoundary
} from '../services/domain.js';

const { Schema } = mongoose;
const O = Schema.Types.ObjectId;
const ref = (name, required = false) => ({ type: O, ref: name, required });
const stamp = { timestamps: true, versionKey: false };

const point = new Schema({
    type: { type: String, enum: ['Point'], required: true },
    coordinates: { type: [Number], required: true, validate: coord }
}, { _id: false });

const polygon = new Schema({
    type: { type: String, enum: ['MultiPolygon'], required: true },
    coordinates: { type: [[[[Number]]]], required: true }
}, { _id: false });

const jurisdictionSchema = new Schema({
    level: { type: String, enum: jurisdictionLevels, default: 'REGION' },
    divisions: [String],
    districts: [String],
    talukas: [String]
}, { _id: false });

const user = new Schema({
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, lowercase: true, unique: true, trim: true },
    phone: { type: String, trim: true, maxlength: 20 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(R), required: true },
    areaIds: [ref('Area')],
    jurisdiction: { type: jurisdictionSchema, default: undefined },
    assignedDistricts: [String],
    ownerStatus: { type: String, enum: ownerStatuses, default: undefined },
    ownerVerification: {
        reviewedBy: ref('User'),
        reviewedAt: Date,
        reason: String,
        comments: String,
        history: [{
            action: String,
            status: String,
            actorId: ref('User'),
            reason: String,
            comment: String,
            at: { type: Date, default: Date.now }
        }]
    },
    declarationAccepted: Boolean,
    evidenceDocs: [{
        key: String,
        mimeType: String,
        sizeBytes: Number,
        label: String,
        uploadedAt: { type: Date, default: Date.now }
    }],
    businessIds: [ref('Business')],
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    createdBy: ref('User')
}, stamp);
user.index({ role: 1, isActive: 1 });
user.index({ role: 1, ownerStatus: 1 });
user.index({ 'jurisdiction.districts': 1 });

const area = new Schema({
    name: { type: String, required: true },
    code: { type: String, required: true, unique: true, uppercase: true },
    parentAreaId: ref('Area'),
    adminGeoId: ref('AdminGeography'),
    level: { type: String, enum: ['DIVISION', 'DISTRICT', 'TALUKA', 'CITY', 'WARD', 'LOCALITY', 'SURVEY_AREA'], default: 'SURVEY_AREA' },
    division: String,
    district: String,
    taluka: String,
    city: String,
    ward: String,
    locality: String,
    boundary: { type: polygon, validate: v => v == null || validBoundary(v) },
    priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' },
    assignedOfficers: [ref('User')],
    assignedAuthority: ref('User'),
    surveyStatus: { type: String, enum: surveyAssignmentStatuses, default: 'UNASSIGNED' },
    expectedCompletionDate: Date,
    actualCompletionDate: Date,
    lastSurveyDate: Date,
    nextVerificationDate: Date,
    progressPercent: { type: Number, min: 0, max: 100, default: 0 },
    isActive: { type: Boolean, default: true },
    createdBy: ref('User', true),
    updatedBy: ref('User', true)
}, stamp);
area.index({ division: 1, district: 1, taluka: 1, isActive: 1 });
area.index({ parentAreaId: 1 });
area.index({ assignedOfficers: 1, surveyStatus: 1 });

const session = new Schema({
    userId: ref('User', true),
    refreshTokenHash: { type: String, unique: true, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    createdAt: { type: Date, default: Date.now },
    lastUsedAt: { type: Date, default: Date.now }
}, { versionKey: false });
session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
session.index({ userId: 1 });

const timingWindow = new Schema({
    days: [Number],
    start: String,
    end: String,
    vehicleTypes: { type: [String], default: undefined },
    permission: String
}, { _id: false });

const adminGeography = new Schema({
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    altNames: [String],
    marathiName: { type: String, trim: true },
    level: { type: String, enum: ['STATE', 'REGION', 'DIVISION', 'DISTRICT', 'TALUKA', 'CITY_TOWN_VILLAGE', 'WARD_LOCALITY'], required: true },
    parentId: ref('AdminGeography'),
    parentCode: String,
    division: String,
    district: String,
    taluka: String,
    centroid: { type: point, default: undefined },
    boundary: { type: Schema.Types.Mixed, default: undefined },
    bbox: [Number],
    source: { type: String, default: 'OpenStreetMap contributors' },
    attribution: { type: String, default: '© OpenStreetMap contributors (ODbL)' },
    datasetVersion: { type: String, default: '2026-12-18' }
}, stamp);
adminGeography.index({ level: 1, division: 1, district: 1, taluka: 1 });
adminGeography.index({ name: 1 });
adminGeography.index({ altNames: 1 });
adminGeography.index({ marathiName: 1 });
adminGeography.index({ centroid: '2dsphere' });

const business = new Schema({
    ownerId: ref('User', true),
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    category: { type: String, enum: businessCategories, default: 'SHOP' },
    address: { type: String, required: true, trim: true, maxlength: 500 },
    division: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    taluka: { type: String, trim: true },
    city: { type: String, trim: true },
    locality: { type: String, trim: true },
    ward: { type: String, trim: true },
    location: { type: point, default: undefined },
    phone: { type: String, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120 },
    website: { type: String, trim: true, maxlength: 300 },
    declarationAccepted: { type: Boolean, default: false },
    evidenceDocs: [{
        key: String,
        mimeType: String,
        sizeBytes: Number,
        kind: { type: String, default: 'AUTHORIZATION' },
        label: String,
        uploadedAt: { type: Date, default: Date.now }
    }],
    verificationStatus: { type: String, enum: ownerStatuses, default: 'PENDING_VERIFICATION' },
    verifiedBy: ref('User'),
    verifiedAt: Date,
    comments: String,
    history: [{
        action: String,
        status: String,
        actorId: ref('User'),
        reason: String,
        comment: String,
        at: { type: Date, default: Date.now }
    }]
}, stamp);
business.index({ ownerId: 1, verificationStatus: 1 });
business.index({ district: 1, taluka: 1, verificationStatus: 1 });
business.index({ location: '2dsphere' });
business.index({ name: 1 });

const parking = new Schema({
    areaId: ref('Area'),
    ownershipType: { type: String, enum: ownershipTypes, default: 'GOVERNMENT' },
    ownerId: ref('User'),
    businessId: ref('Business'),
    eligibility: { type: String, enum: parkingEligibility, default: 'PUBLIC_FREE' },
    category: String,
    description: String,
    contactPhone: String,
    customerConditions: String,
    maxVehicleDimensions: {
        lengthMeters: Number,
        widthMeters: Number,
        heightMeters: Number
    },
    name: String,
    lane: String,
    landmark: String,
    address: String,
    vehicleTypes: [{ type: String, enum: ['CAR', 'BIKE'] }],
    capacity: { total: Number, car: Number, bike: Number, accessible: Number },
    fee: {
        type: { type: String, enum: ['FREE', 'PAID'] },
        amount: Number,
        unit: { type: String, enum: ['HOUR', 'DAY', 'ENTRY'] },
        hourlyRate: Number,
        dailyRate: Number,
        minimumCharge: Number
    },
    timing: { mode: { type: String, enum: ['ALL_DAY', 'SCHEDULED'] }, windows: [timingWindow] },
    restrictions: String,
    surveyDate: Date,
    entrance: { type: point, default: undefined },
    boundary: { type: polygon, validate: v => v == null || validBoundary(v), default: undefined },
    restrictedZoneIds: [ref('RestrictedZone')],
    exit: { type: point, default: undefined },
    division: String,
    district: String,
    taluka: String,
    city: String,
    ward: String,
    locality: String,
    adminGeoId: ref('AdminGeography'),
    geographyAmbiguous: { type: Boolean, default: false },
    roadWidthMeters: Number,
    usableWidthMeters: Number,
    areaSqMeters: Number,
    parkingCode: String,
    maxDurationMinutes: Number,
    reverifyAt: Date,
    specialSchedules: [{ date: String, start: String, end: String, vehicleTypes: [String], permission: String }],
    temporaryRestrictions: [{ kind: String, startAt: Date, endAt: Date, vehicleTypes: [String], reason: String, createdBy: ref('User'), ownerRequested: Boolean }],
    ownerClosure: {
        active: { type: Boolean, default: false },
        reason: String,
        startAt: Date,
        expectedReopenAt: Date,
        reviewStatus: { type: String, enum: ['NONE', 'PENDING_REVIEW', 'ACKNOWLEDGED'], default: 'NONE' }
    },
    roadAccessConfirmed: { type: Boolean, default: false },
    authorizationDeclaration: { type: Boolean, default: false },
    authorizationEvidenceKeys: [String],
    approvedRevisionId: ref('ParkingRevision'),
    pendingRevisionId: ref('ParkingRevision'),
    lastOwnerUpdateAt: Date,
    status: { type: String, enum: statuses, default: 'DRAFT' },
    version: { type: Number, default: 0 },
    approvedVersion: Number,
    safetyFlag: { active: { type: Boolean, default: false }, reason: String, flaggedBy: ref('User'), flaggedAt: Date },
    createdBy: ref('User', true),
    updatedBy: ref('User', true),
    submittedAt: Date,
    approvedAt: Date,
    publishedAt: Date,
    deactivatedAt: Date,
    approvedBy: ref('User'),
    publishedBy: ref('User'),
    isDemo: { type: Boolean, default: false }
}, stamp);
parking.index({ entrance: '2dsphere' });
parking.index({ boundary: '2dsphere' });
parking.index({ restrictedZoneIds: 1 });
parking.index({ parkingCode: 1 }, { unique: true, sparse: true });
parking.index({ status: 1, ward: 1, locality: 1 });
parking.index({ status: 1, district: 1, taluka: 1, ownershipType: 1 });
parking.index({ ownerId: 1, status: 1 });
parking.index({ businessId: 1 });
parking.index({ status: 1, reverifyAt: 1 });
parking.index({ status: 1, areaId: 1, updatedAt: -1 });
parking.index({ status: 1, vehicleTypes: 1 });
parking.index({ name: 1, landmark: 1, locality: 1 });

const parkingRevision = new Schema({
    parkingId: ref('Parking', true),
    requestedBy: ref('User', true),
    revisionNumber: { type: Number, required: true },
    proposedChanges: { type: Schema.Types.Mixed, required: true },
    previousValues: { type: Schema.Types.Mixed },
    isMaterial: { type: Boolean, default: true },
    unsafeCurrentInfo: { type: Boolean, default: false },
    status: { type: String, enum: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'RETURNED', 'REJECTED'], default: 'SUBMITTED' },
    reviewComments: String,
    reviewedBy: ref('User'),
    approvedBy: ref('User'),
    publishedBy: ref('User'),
    approvedAt: Date,
    publishedAt: Date,
    auditRefs: [ref('Audit')]
}, stamp);
parkingRevision.index({ parkingId: 1, revisionNumber: -1 });
parkingRevision.index({ status: 1, createdAt: -1 });
parkingRevision.index({ requestedBy: 1 });

const surveyAssignment = new Schema({
    officerId: ref('User', true),
    assignedBy: ref('User', true),
    targetType: { type: String, enum: ['DISTRICT', 'TALUKA', 'CITY', 'WARD', 'SURVEY_AREA', 'PARKING_INSPECTION'], required: true },
    division: String,
    district: String,
    taluka: String,
    city: String,
    ward: String,
    areaId: ref('Area'),
    parkingId: ref('Parking'),
    startDate: Date,
    deadline: Date,
    priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' },
    objectives: String,
    requiredEvidence: String,
    status: { type: String, enum: surveyAssignmentStatuses, default: 'ASSIGNED' },
    completionRemarks: String,
    history: [{
        status: String,
        remarks: String,
        actorId: ref('User'),
        at: { type: Date, default: Date.now }
    }]
}, stamp);
surveyAssignment.index({ officerId: 1, status: 1 });
surveyAssignment.index({ district: 1, taluka: 1, status: 1 });
surveyAssignment.index({ areaId: 1 });
surveyAssignment.index({ parkingId: 1 });

const media = new Schema({
    parkingId: ref('Parking', true),
    uploadedBy: ref('User', true),
    capturedAt: Date,
    uploadedAt: Date,
    kind: { type: String, enum: ['PHOTO', 'PANORAMA_360'], required: true },
    category: { type: String, enum: ['GENERAL', 'ENTRANCE', 'BOUNDARY', 'SIGNBOARD'], default: 'GENERAL' },
    description: { type: String, maxlength: 250 },
    objectKey: { type: String, required: true, unique: true },
    storageProvider: { type: String, enum: ['cloudinary'] },
    mimeType: String,
    sizeBytes: Number,
    hotspots: [{ kind: { type: String, enum: ['ENTRANCE', 'EXIT', 'LANDMARK'] }, label: String, pitch: Number, yaw: Number, _id: false }],
    status: { type: String, enum: ['PENDING', 'READY', 'FAILED', 'DELETED'], default: 'PENDING' }
}, stamp);
media.index({ parkingId: 1, status: 1 });

const review = new Schema({
    parkingId: ref('Parking', true),
    actorId: ref('User', true),
    action: { type: String, enum: ['SUBMIT', 'APPROVE', 'RETURN', 'PUBLISH', 'FLAG', 'DEACTIVATE', 'REOPEN', 'REVIEW', 'REJECT', 'SUSPEND', 'RESTRICTION', 'REVISION_APPROVED', 'REVISION_PUBLISHED', 'OWNER_CLOSURE'] },
    fromStatus: String,
    toStatus: String,
    reason: String,
    recordVersion: Number,
    createdAt: { type: Date, default: Date.now }
}, { versionKey: false });
review.index({ parkingId: 1, createdAt: -1 });

const audit = new Schema({
    actorId: ref('User', true),
    actorRole: String,
    entityType: String,
    entityId: O,
    areaId: O,
    district: String,
    action: String,
    requestId: String,
    changes: Schema.Types.Mixed,
    createdAt: { type: Date, default: Date.now }
}, { versionKey: false });
audit.index({ entityType: 1, entityId: 1, createdAt: -1 });
audit.index({ actorId: 1, createdAt: -1 });
audit.index({ areaId: 1, createdAt: -1 });
audit.index({ district: 1, createdAt: -1 });

const report = new Schema({
    reference: { type: String, unique: true, required: true },
    parkingId: ref('Parking'),
    restrictedZoneId: ref('RestrictedZone'),
    areaId: ref('Area'),
    division: String,
    district: String,
    taluka: String,
    ownershipType: { type: String, enum: ownershipTypes },
    category: String,
    description: String,
    coordinates: { type: point, default: undefined },
    contact: { type: String, select: false },
    contactConsent: Boolean,
    evidenceStatus: { type: String, enum: ['NONE', 'UPLOADING', 'READY', 'FAILED'], default: 'NONE' },
    evidenceKey: { type: String, select: false },
    evidenceLeaseAt: Date,
    priority: { type: String, default: 'NORMAL' },
    status: { type: String, default: 'SUBMITTED' },
    assignedTo: ref('User'),
    history: [{ status: String, note: String, actor: ref('User'), at: Date }],
    resolvedAt: Date
}, stamp);
report.index({ status: 1, createdAt: -1 });
report.index({ district: 1, status: 1, createdAt: -1 });
report.index({ parkingId: 1, createdAt: -1 });
report.index({ coordinates: '2dsphere' });

const restrictedZone = new Schema({
    name: { type: String, trim: true, required: true, maxlength: 150 },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    boundary: { type: polygon, required: true, validate: validBoundary },
    division: { type: String, required: true },
    district: { type: String, required: true },
    taluka: String,
    areaId: ref('Area'),
    active: { type: Boolean, default: true },
    sourceReportId: ref('Report'),
    createdBy: ref('User', true),
    updatedBy: ref('User', true),
    version: { type: Number, default: 1, min: 1 }
}, stamp);
restrictedZone.index({ boundary: '2dsphere' });
restrictedZone.index({ district: 1, active: 1 });
restrictedZone.index({ sourceReportId: 1 }, { unique: true, sparse: true });

const event = new Schema({
    type: String,
    parkingId: ref('Parking'),
    district: String,
    locality: String,
    ownershipType: String,
    destinationCell: String,
    vehicle: String,
    createdAt: { type: Date, default: Date.now }
}, { versionKey: false });
event.index({ type: 1, createdAt: -1 });
event.index({ type: 1, district: 1, createdAt: -1 });
event.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 86400 });

export const User = mongoose.model('User', user, 'users');
export const Area = mongoose.model('Area', area, 'areas');
export const Session = mongoose.model('Session', session, 'sessions');
export const AdminGeography = mongoose.model('AdminGeography', adminGeography, 'adminGeographies');
export const Business = mongoose.model('Business', business, 'businesses');
export const Parking = mongoose.model('Parking', parking, 'parkingAreas');
export const ParkingRevision = mongoose.model('ParkingRevision', parkingRevision, 'parkingRevisions');
export const SurveyAssignment = mongoose.model('SurveyAssignment', surveyAssignment, 'surveyAssignments');
export const Media = mongoose.model('Media', media, 'parkingMedia');
export const Review = mongoose.model('Review', review, 'reviewEvents');
export const Audit = mongoose.model('Audit', audit, 'auditLogs');
export const Report = mongoose.model('Report', report, 'citizenReports');
export const RestrictedZone = mongoose.model('RestrictedZone', restrictedZone, 'restrictedZones');
export const Event = mongoose.model('Event', event, 'analyticsEvents');

export const models = [User, Area, Session, AdminGeography, Business, Parking, ParkingRevision, SurveyAssignment, Media, Review, Audit, Report, RestrictedZone, Event];
