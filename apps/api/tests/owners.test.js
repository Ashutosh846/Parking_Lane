import test from 'node:test';
import assert from 'node:assert/strict';
import { R, roleScope, transition, inJurisdiction, assertJurisdiction } from '../src/services/domain.js';
import { ownerRegistrationSchema, parse } from '../src/services/validation.js';
import { classifyParkingChanges } from '../src/routes/owners.js';

test('Shop Owner role permissions prevent self-approval, publishing, and unverified submission', () => {
    const unverifiedOwner = { _id: 'owner1', role: R.O, ownerStatus: 'PENDING_VERIFICATION' };
    const activeOwner = { _id: 'owner1', role: R.O, ownerStatus: 'ACTIVE' };
    const draftParking = { status: 'DRAFT', version: 1, ownerId: 'owner1', ownershipType: 'BUSINESS' };

    assert.throws(() => transition(unverifiedOwner, draftParking, 'submit', 1), { code: 'OWNER_UNVERIFIED' });
    assert.equal(transition(activeOwner, draftParking, 'submit', 1), 'SUBMITTED');

    for (const forbidden of ['review', 'approve', 'publish', 'suspend', 'deactivate', 'reopen', 'flag']) {
        assert.throws(() => transition(activeOwner, { ...draftParking, status: 'UNDER_REVIEW', approvedVersion: 1 }, forbidden, 1, 'reason'), { status: 403 });
    }
});

test('cross-owner scope isolation and role escalation prevention', () => {
    const ownerA = { _id: 'ownerA', role: R.O };
    assert.deepEqual(roleScope(ownerA), { ownershipType: 'BUSINESS', ownerId: 'ownerA' });
    assert.equal(inJurisdiction(ownerA, { ownerId: 'ownerA' }), true);
    assert.equal(inJurisdiction(ownerA, { ownerId: 'ownerB' }), false);

    // Registration strict schema rejects injected role or ownerStatus fields
    assert.throws(() => parse(ownerRegistrationSchema, {
        name: 'Shop Owner',
        email: 'owner@example.com',
        phone: '9876543210',
        password: 'VeryStrongPassword123',
        businessName: 'City Mart',
        businessCategory: 'SHOP',
        businessAddress: 'Main Road, Amravati',
        division: 'Amravati',
        district: 'Amravati',
        declarationAccepted: true,
        role: 'NMC_ADMIN'
    }), { code: 'VALIDATION_ERROR' });
});

test('district-scoped administrator cannot operate outside authorized Vidarbha districts', () => {
    const nagpurAdmin = {
        _id: 'adm1',
        role: R.A,
        jurisdiction: { level: 'DISTRICT', divisions: ['Nagpur'], districts: ['Nagpur'], talukas: [] }
    };
    const regionAdmin = {
        _id: 'adm2',
        role: R.A,
        jurisdiction: { level: 'REGION', divisions: [], districts: [], talukas: [] }
    };

    assert.deepEqual(roleScope(nagpurAdmin), { district: { $in: ['Nagpur'] } });
    assert.deepEqual(roleScope(regionAdmin), {});

    assert.doesNotThrow(() => assertJurisdiction(nagpurAdmin, { district: 'Nagpur' }));
    assert.throws(() => assertJurisdiction(nagpurAdmin, { district: 'Amravati' }), { code: 'JURISDICTION_DENIED' });
    assert.throws(() => assertJurisdiction(nagpurAdmin, { district: 'Chandrapur' }), { code: 'JURISDICTION_DENIED' });
    assert.doesNotThrow(() => assertJurisdiction(regionAdmin, { district: 'Amravati' }));
    assert.doesNotThrow(() => assertJurisdiction(regionAdmin, { district: 'Gadchiroli' }));
});

test('material vs non-material parking update classification', () => {
    assert.equal(classifyParkingChanges({ contactPhone: '9876543210', description: 'Covered ground lot' }), false);
    assert.equal(classifyParkingChanges({ capacity: { total: 25 } }), true);
    assert.equal(classifyParkingChanges({ fee: { type: 'PAID', amount: 20, unit: 'HOUR' } }), true);
    assert.equal(classifyParkingChanges({ eligibility: 'CUSTOMER_ONLY' }), true);
    assert.throws(() => classifyParkingChanges({ status: 'PUBLISHED' }), { code: 'VALIDATION_ERROR' });
});
