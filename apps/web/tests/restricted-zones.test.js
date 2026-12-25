import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { staffNavigation } from '../src/staff-navigation.js';
import { signInAsDemoTraffic } from '../src/demo-admin-login.js';

const file = path => readFileSync(new URL(path,import.meta.url),'utf8');
test('Traffic Police and NMC see both new authority screens; survey and owners do not',()=>{
    for (const role of ['NMC_ADMIN','TRAFFIC_POLICE']) {
        const paths=staffNavigation({role}).map(x=>x[1]);
        assert.ok(paths.includes('/staff/restricted-zones')); assert.ok(paths.includes('/staff/reports'));
    }
    for (const role of ['SURVEY_OFFICER','SHOP_OWNER']) {
        assert.ok(staffNavigation({role}).every(x=>!['/staff/restricted-zones','/staff/reports'].includes(x[1])));
    }
});
test('Traffic Police quick sign-in uses normal login and matches the explicit seed account',async()=>{
    const result = await signInAsDemoTraffic((email,password)=>{
        const seed = file('../../api/src/scripts/seed-traffic-demo.js');
        assert.ok(seed.includes(email)); assert.ok(seed.includes(password)); assert.ok(seed.includes('--confirm-demo'));
        return {role:'TRAFFIC_POLICE'};
    });
    assert.equal(result.role,'TRAFFIC_POLICE');
    assert.match(file('../src/Auth.jsx'), /Traffic Police — Quick sign in/);
});
test('public report sends only blocked entrance with selected GPS and photo',()=>{
    const source=file('../src/Extensions.jsx');
    assert.match(source,/category:'BLOCKED_ENTRANCE'/);
    assert.match(source,/coordinates:gps/);
    assert.match(source,/PointPicker enableArcgis/);
    assert.match(source,/prepareImage\(file, 'PHOTO', true, 2 \* 1024 \* 1024\)/);
    assert.doesNotMatch(source,/setCategory/);
});
test('API authorization and public map suppression remain server-side',()=>{
    const routes=file('../../api/src/routes/restricted-zones.js');
    const reports=file('../../api/src/routes/extensions.js');
    assert.match(routes,/const police = roles\(R.A, R.T\)/);
    assert.match(routes,/assertReportNearZone\(report.coordinates,b.boundary\)/);
    assert.match(routes,/jurisdictionFilter\(req.user\)/);
    assert.match(reports,/staffExtensions.patch\('\/reports\/:id', policeAdmin/);
    assert.match(file('../../api/src/routes/public.js'), /'restrictedZoneIds.0': \{ \$exists: false \}/);
    assert.match(file('../src/Public.jsx'),/showRestrictedZones/);
});
