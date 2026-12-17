// No credentials or database writes needed. For use AFTER deployment.
const input=process.argv[2];
if(!input){console.error('Usage: npm run smoke:vercel -- https://your-project.vercel.app');process.exit(1);}
const origin=new URL(input).origin;
let failures=0;
async function check(label,path,options,validate){
 try{
  const response=await fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(90000),...options});
  const type=response.headers.get('content-type')||'',body=await response.text();
  if(!validate(response,type,body))throw Error(`HTTP ${response.status}; ${type}; ${body.slice(0,180)}`);
  console.log('PASS',label);
 }catch(error){failures++;console.error('FAIL',label,error.message);}
}
const html=(r,t,b)=>r.ok&&t.includes('text/html')&&b.includes('id="root"');
const json=(r,t,b,status,success)=>r.status===status&&t.includes('application/json')&&JSON.parse(b).success===success;
await check('Frontend /','/',{},html);
await check('Staff SPA deep link','/staff/login',{},html);
await check('QR SPA deep link','/p/PKL-NGP-EXAMPLE',{},html);
await check('API health','/api/v1/health',{},(r,t,b)=>json(r,t,b,200,true)&&JSON.parse(b).data.status==='ok');
await check('Public parking map API','/api/v1/public/parking?bbox=78.93%2C21.00%2C79.25%2C21.30&limit=5&page=1',{},(r,t,b)=>json(r,t,b,200,true));
await check('API 404 is JSON, not SPA','/api/v1/this-route-does-not-exist',{},(r,t,b)=>json(r,t,b,404,false));
await check('Unauthenticated refresh rejected, origin accepted','/api/v1/auth/refresh',{method:'POST',headers:{Origin:origin}},(r,t,b)=>json(r,t,b,401,false));
await check('Cross-origin write rejected','/api/v1/auth/refresh',{method:'POST',headers:{Origin:'https://invalid.example'}},(r,t,b)=>json(r,t,b,403,false));
await check('Protected staff API requires authentication','/api/v1/staff/dashboard',{},(r,t,b)=>json(r,t,b,401,false));
process.exitCode=failures?1:0;
