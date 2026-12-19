import { z } from 'zod';
import {
    R, statuses, ownerStatuses, ownershipTypes, parkingEligibility,
    businessCategories, surveyAssignmentStatuses, jurisdictionLevels,
    coord, validBoundary, fail
} from './domain.js';

export const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID');
export const version = z.number().int().nonnegative();
export const text = z.string().trim().max(1000);
export const password = z.string().min(12).max(128);
export const role = z.enum(Object.values(R));
export const boundary = z.object({
    type: z.literal('MultiPolygon'),
    coordinates: z.array(z.array(z.array(z.array(z.number()))))
}).strict().refine(validBoundary, 'Invalid polygon: use closed non-overlapping exterior rings');
export const entrance = z.object({ type: z.literal('Point'), coordinates: z.array(z.number()).refine(coord) }).strict();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const jurisdictionSchema = z.object({
    level: z.enum(jurisdictionLevels),
    divisions: z.array(text.max(80)).max(5).optional(),
    districts: z.array(text.max(80)).max(20).optional(),
    talukas: z.array(text.max(80)).max(150).optional()
}).strict();

export const survey = z.object({
    areaId: id.nullable().optional(),
    ownershipType: z.enum(ownershipTypes).optional(),
    businessId: id.nullable().optional(),
    eligibility: z.enum(parkingEligibility).optional(),
    category: text.max(80).optional(),
    description: text.max(1500).optional(),
    contactPhone: z.string().trim().max(20).optional(),
    customerConditions: text.max(500).optional(),
    maxVehicleDimensions: z.object({
        lengthMeters: z.number().positive().max(25).nullable().optional(),
        widthMeters: z.number().positive().max(10).nullable().optional(),
        heightMeters: z.number().positive().max(10).nullable().optional()
    }).strict().nullable().optional(),
    name: text.max(150),
    lane: text.max(150),
    landmark: text.max(150),
    address: text,
    division: text.max(80),
    district: text.max(80),
    taluka: text.max(80),
    city: text.max(120),
    ward: text.max(80),
    locality: text.max(120),
    vehicleTypes: z.array(z.enum(['CAR', 'BIKE'])).max(2).refine(a => new Set(a).size === a.length),
    capacity: z.object({
        total: z.number().int().positive(),
        car: z.number().int().nonnegative().optional(),
        bike: z.number().int().nonnegative().optional(),
        accessible: z.number().int().nonnegative().optional()
    }).strict().nullable(),
    fee: z.object({
        type: z.enum(['FREE', 'PAID']),
        amount: z.number().nonnegative().optional(),
        unit: z.enum(['HOUR', 'DAY', 'ENTRY']).optional(),
        hourlyRate: z.number().nonnegative().optional(),
        dailyRate: z.number().nonnegative().optional(),
        minimumCharge: z.number().nonnegative().optional()
    }).strict(),
    timing: z.object({
        mode: z.enum(['ALL_DAY', 'SCHEDULED']),
        windows: z.array(z.object({
            days: z.array(z.number().int().min(0).max(6)).min(1),
            start: time,
            end: time,
            vehicleTypes: z.array(z.enum(['CAR', 'BIKE'])).max(2).optional(),
            permission: z.enum(['PERMITTED', 'PROHIBITED']).optional()
        }).strict()).max(30).optional()
    }).strict(),
    restrictions: text,
    surveyDate: z.string().datetime().refine(s => new Date(s) <= new Date(), 'Future date').nullable(),
    entrance: entrance.nullable(),
    boundary: boundary.nullable(),
    exit: entrance.nullable(),
    roadWidthMeters: z.number().positive().max(100).nullable(),
    usableWidthMeters: z.number().positive().max(100).nullable(),
    maxDurationMinutes: z.number().int().positive().max(10080).nullable(),
    specialSchedules: z.array(z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => {
            const x = new Date(d + 'T00:00:00Z');
            return Number.isFinite(+x) && x.toISOString().slice(0, 10) === d;
        }, 'Invalid date'),
        start: time,
        end: time,
        vehicleTypes: z.array(z.enum(['CAR', 'BIKE'])).max(2).optional(),
        permission: z.enum(['PERMITTED', 'PROHIBITED'])
    }).strict().refine(w => w.start !== w.end)).max(100),
    roadAccessConfirmed: z.boolean(),
    authorizationDeclaration: z.boolean()
}).strict().partial();

export const account = z.object({
    name: text.min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().trim().max(20).optional(),
    role,
    areaIds: z.array(id).max(100),
    jurisdiction: jurisdictionSchema.optional(),
    temporaryPassword: password
}).strict();

export const areaInput = z.object({
    name: text.min(2).max(100),
    code: z.string().trim().regex(/^[A-Z0-9_-]{2,40}$/i).transform(s => s.toUpperCase()),
    parentAreaId: id.nullable().optional(),
    adminGeoId: id.nullable().optional(),
    level: z.enum(['DIVISION', 'DISTRICT', 'TALUKA', 'CITY', 'WARD', 'LOCALITY', 'SURVEY_AREA']).optional(),
    division: text.max(80).optional(),
    district: text.max(80).optional(),
    taluka: text.max(80).optional(),
    city: text.max(120).optional(),
    ward: text.max(80).optional(),
    locality: text.max(120).optional(),
    boundary: boundary.nullable().optional(),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
    assignedOfficers: z.array(id).max(50).optional(),
    surveyStatus: z.enum(surveyAssignmentStatuses).optional(),
    expectedCompletionDate: z.string().datetime().nullable().optional(),
    nextVerificationDate: z.string().datetime().nullable().optional()
}).strict();

export const action = z.object({
    version,
    reason: text.optional(),
    note: text.optional(),
    overlapAcknowledged: z.boolean().optional()
}).strict();

export const parse = (schema, data) => {
    const r = schema.safeParse(data);
    if (!r.success) fail(422, 'VALIDATION_ERROR', 'Check the supplied fields', r.error.flatten().fieldErrors);
    return r.data;
};

export const pagination = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const vehicle = z.enum(['CAR', 'BIKE', 'BOTH']);

export const queryParking = pagination.extend({
    areaId: id.optional(),
    district: text.max(80).optional(),
    taluka: text.max(80).optional(),
    ownershipType: z.enum(ownershipTypes).optional(),
    status: z.enum(statuses).optional(),
    vehicle: vehicle.optional(),
    q: text.optional(),
    bbox: text.optional()
}).strict();

export const ownerRegistrationSchema = z.object({
    name: text.min(2).max(100),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().trim().min(8).max(20),
    password,
    businessName: text.min(2).max(150),
    businessCategory: z.enum(businessCategories),
    businessAddress: text.min(5).max(500),
    division: text.min(2).max(80),
    district: text.min(2).max(80),
    taluka: text.max(80).optional(),
    city: text.max(120).optional(),
    locality: text.max(120).optional(),
    ward: text.max(80).optional(),
    location: entrance.optional(),
    website: z.string().trim().max(300).optional(),
    declarationAccepted: z.literal(true, { errorMap: () => ({ message: 'Confirm ownership or operating authorization declaration' }) })
}).strict();

// An administrator provisions the account; the owner can confirm their own declaration later.
export const adminOwnerInput = ownerRegistrationSchema.omit({ password: true, division: true, declarationAccepted: true }).extend({
    temporaryPassword: password,
    authorizationConfirmed: z.literal(true)
}).strict();

export const businessInputSchema = z.object({
    name: text.min(2).max(150),
    category: z.enum(businessCategories),
    address: text.min(5).max(500),
    division: text.min(2).max(80),
    district: text.min(2).max(80),
    taluka: text.max(80).optional(),
    city: text.max(120).optional(),
    locality: text.max(120).optional(),
    ward: text.max(80).optional(),
    location: entrance.optional(),
    phone: z.string().trim().max(20).optional(),
    email: z.string().trim().email().toLowerCase().optional(),
    website: z.string().trim().max(300).optional(),
    declarationAccepted: z.boolean().optional()
}).strict();

export const ownerStatusSchema = z.enum(ownerStatuses);
