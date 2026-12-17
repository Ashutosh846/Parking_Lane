import test from 'node:test';import assert from 'node:assert/strict';
import {apiRequestUrl} from '../src/config/vercel-path.js';
test('original API paths and query filters survive Vercel routing',()=>{assert.equal(apiRequestUrl('/api/v1/public/parking?bbox=1%2C2%2C3%2C4&page=2'),'/api/v1/public/parking?bbox=1%2C2%2C3%2C4&page=2');assert.equal(apiRequestUrl('/api/v1/public/media/abc/content?ticket=hello&__pl_route=ignored'),'/api/v1/public/media/abc/content?ticket=hello');});
test('rewritten request path is reconstructed and internal parameter removed',()=>{assert.equal(apiRequestUrl('/api/handler?__pl_route=staff%2Fparking%2Fabc%2Fmedia&limit=10'),'/api/v1/staff/parking/abc/media?limit=10');});
test('invalid internal paths and duplicate route arguments rejected',()=>{for(const url of ['/staff/login','/api/handler','/api/handler?__pl_route=../health','/api/handler?__pl_route=auth/login&__pl_route=auth/logout'])assert.equal(apiRequestUrl(url),null);});
