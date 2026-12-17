// Run only against a disposable Atlas development database with seeded admin. Optional Cloudinary checks upload real test assets.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
if (process.env.ALLOW_DISPOSABLE_DB_TEST !== 'yes')
    throw Error('Set ALLOW_DISPOSABLE_DB_TEST=yes only for a disposable development database. The test creates records.');
const base = process.env.TEST_API_URL || 'http://localhost:5006/api/v1', origin = process.env.TEST_WEB_ORIGIN || 'http://localhost:3006', key = randomBytes(5).toString('hex'), pw = 'Local-test-' + key + '-123';
async function request(path, { method = 'GET', body, client, status = 200 } = {}) { const res = await fetch(base + path, { method, headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(client?.access ? { Authorization: 'Bearer ' + client.access } : {}), ...(client?.cookie ? { Cookie: client.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); const json = await res.json(); assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(json)}`); if (client && res.headers.get('set-cookie'))
    client.cookie = res.headers.get('set-cookie').split(';')[0]; return json.data; }
async function login(email, password) { const client = {}; const d = await request('/auth/login', { method: 'POST', body: { email, password }, client }); client.access = d.accessToken; client.user = d.user; return client; }
const admin = await login(process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD);
assert(!admin.user.mustChangePassword, 'Change seeded admin password before test');
const area = await request('/staff/areas', { method: 'POST', body: { name: 'Integration test ' + key, code: 'DEMO_TEST_' + key.toUpperCase() }, client: admin, status: 201 }), other = await request('/staff/areas', { method: 'POST', body: { name: 'Other test area ' + key, code: 'DEMO_OTHER_' + key.toUpperCase() }, client: admin, status: 201 });
async function createStaff(role, areaIds) { const email = `${role.toLowerCase()}.${key}@example.test`; await request('/staff/users', { method: 'POST', body: { name: role, email, role, areaIds, temporaryPassword: pw }, client: admin, status: 201 }); let c = await login(email, pw); assert(c.user.mustChangePassword); await request('/staff/dashboard', { client: c, status: 403 }); await request('/auth/password', { method: 'PATCH', body: { currentPassword: pw, newPassword: pw + '-changed' }, client: c }); c = await login(email, pw + '-changed'); return c; }
const survey = await createStaff('SURVEY_OFFICER', [area._id]), police = await createStaff('TRAFFIC_POLICE', []), x = 79.105 + Math.random() * .005, y = 21.14 + Math.random() * .005;
const fields = { areaId: area._id, name: 'INTEGRATION TEST ' + key, lane: 'Test lane', address: 'Test only', vehicleTypes: ['CAR', 'BIKE'], capacity: { total: 8 }, fee: { type: 'FREE' }, timing: { mode: 'ALL_DAY' }, surveyDate: new Date().toISOString(), entrance: { type: 'Point', coordinates: [x, y] }, boundary: { type: 'MultiPolygon', coordinates: [[[[x, y], [x + .0001, y], [x + .0001, y + .0001], [x, y + .0001], [x, y]]]] }, roadAccessConfirmed: true };
await request('/staff/parking', { method: 'POST', client: survey, body: { ...fields, areaId: other._id }, status: 403 });
await request('/staff/parking', { method: 'POST', body: fields, status: 401 });
let p = await request('/staff/parking', { method: 'POST', body: fields, client: survey, status: 201 });
const path = '/staff/parking/' + p._id;
const testCloud = process.env.TEST_CLOUDINARY_MEDIA === 'yes';
const imageFetch = async (url, expected) => {
    const r = await fetch(new URL(url,base).href,{headers:{Origin:origin}});
    assert.equal(r.status,expected,'Media delivery status');
    if(expected===200){assert(r.headers.get('content-type')?.startsWith('image/jpeg'));const b=new Uint8Array(await r.arrayBuffer());assert.equal(b[0],255);assert.equal(b[1],216);}
};
let publicMediaUrl;
if(testCloud){
    const {default:sharp}=await import('sharp');
    // Synthetic colored rectangles; no real faces or vehicle plates.
    const bytes=await sharp({create:{width:2000,height:1000,channels:3,background:'#007b7b'}}).jpeg().toBuffer();
    for(const kind of ['PHOTO','PANORAMA_360']){
        const init=await request(path+'/media',{method:'POST',body:{version:p.version,kind,mimeType:'image/jpeg',sizeBytes:bytes.length},client:survey,status:201});
        const r=await fetch(base+path+'/media/'+init.media._id+'/complete',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+survey.access,'Content-Type':'image/jpeg','If-Match':String(init.version)},body:bytes});
        assert.equal(r.status,200,'Cloudinary upload must succeed');
        const result=(await r.json()).data;
        assert.equal(result.media.status,'READY');assert.equal(result.media.storageProvider,'cloudinary');
        const detail=await request(path+'/media/'+result.media._id,{client:survey});
        await imageFetch(detail.url,200);
        await imageFetch(detail.url.replace(/ticket=.*/,'ticket=invalid'),401);
        await request(path+'/media/'+result.media._id,{client:police,status:404});
        p=await request(path,{client:survey});
        if(kind==='PHOTO'){
            const del=await fetch(base+path+'/media/'+result.media._id,{method:'DELETE',headers:{Origin:origin,Authorization:'Bearer '+survey.access,'If-Match':String(p.version)}});
            assert.equal(del.status,200);assert.equal((await del.json()).data.cleanupPending,false);
            await imageFetch(detail.url,404);p=await request(path,{client:survey});
        }
    }
}

await request('/public/parking/' + p._id, { status: 404 });
await request(path, { client: police, status: 404 });
await request(path + '/submit', { method: 'POST', client: survey, body: { version: p.version + 1 }, status: 409 });
p = await request(path + '/submit', { method: 'POST', client: survey, body: { version: p.version, overlapAcknowledged: true } });
await request(path + '/approve', { method: 'POST', client: admin, body: { version: p.version }, status: 403 });
await request(path + '/return', { method: 'POST', client: police, body: { version: p.version }, status: 422 });
p = await request(path + '/review', {method:'POST',client:police,body:{version:p.version}});
p = await request(path + '/approve', { method: 'POST', client: police, body: { version: p.version } });
await request(path + '/publish', { method: 'POST', client: police, body: { version: p.version }, status: 403 });
p = await request(path + '/publish', { method: 'POST', client: admin, body: { version: p.version } });
const pub = await request('/public/parking/' + p._id);
assert.equal(pub.name, fields.name);
assert(!('createdBy' in pub));
assert(pub.isDemo);
if(testCloud){assert.equal(pub.media.length,1);publicMediaUrl=pub.media[0].url;await imageFetch(publicMediaUrl,200);}
const near = await request(`/public/parking/nearby?lat=${y}&lng=${x}&radius=100&vehicle=BOTH`);
assert(near.some(r => r._id === p._id));
p = await request(path + '/flag', { method: 'POST', client: police, body: { version: p.version, reason: 'Test safety flag' } });
assert(p.safetyFlag.active);
p = await request(path + '/deactivate', { method: 'POST', client: admin, body: { version: p.version, reason: 'End integration test' } });
await request('/public/parking/' + p._id, { status: 404 });
if(testCloud)await imageFetch(publicMediaUrl,404);
const history = await request(path + '/history', { client: admin });
assert.equal(history.reviews.length, 6);
const renewed = await request('/auth/refresh', { method: 'POST', client: survey });
survey.access = renewed.accessToken;
await request('/auth/logout', { method: 'POST', client: survey });
await request('/staff/dashboard', { client: survey, status: 401 });
console.log('Integration lifecycle and role checks passed. Test records remain in the disposable database.');
