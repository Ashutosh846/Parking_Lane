import test from 'node:test';
import assert from 'node:assert/strict';
import { checkInput, checkMetadata, maxBytes, MAX_STORED_BYTES, MAX_PIXELS } from '../src/services/image-policy.js';
const photo = {kind:'PHOTO', mimeType:'image/jpeg', sizeBytes:1234};
const pano = {...photo,kind:'PANORAMA_360'};
test('cloud image limits preserve photo and panorama upload allowances',()=>{
    assert.equal(maxBytes('PHOTO'),10*1024*1024);
    assert.equal(maxBytes('PANORAMA_360'),25*1024*1024);
    assert(MAX_STORED_BYTES<10_000_000);
    assert(6400*3200<MAX_PIXELS);
});
test('file validation rejects type mismatch, empty and mismatched sizes',()=>{
    assert.doesNotThrow(()=>checkInput(1234,photo,'image/jpeg'));
    assert.throws(()=>checkInput(1234,photo,'image/png'),{status:415});
    assert.throws(()=>checkInput(0,photo,'image/jpeg'),{status:413});
    assert.throws(()=>checkInput(1235,photo,'image/jpeg'),{status:413});
    assert.throws(()=>checkInput(maxBytes('PHOTO')+1,{...photo,sizeBytes:maxBytes('PHOTO')+1},'image/jpeg'),{status:413});
});
test('metadata validation rejects disguised or animated images',()=>{
    assert.doesNotThrow(()=>checkMetadata({width:4000,height:3000,format:'jpeg',pages:1},photo));
    assert.throws(()=>checkMetadata({width:100,height:100,format:'png'},photo),{status:415});
    assert.throws(()=>checkMetadata({width:100,height:100,format:'jpeg',pages:2},photo),{status:415});
    assert.throws(()=>checkMetadata({width:20000,height:10000,format:'jpeg'},photo),{status:415});
});
test('panorama geometry respects orientation and 2:1 projection',()=>{
    assert.doesNotThrow(()=>checkMetadata({width:6000,height:3000,format:'jpeg'},pano));
    assert.doesNotThrow(()=>checkMetadata({width:3000,height:6000,format:'jpeg',orientation:6},pano));
    assert.throws(()=>checkMetadata({width:6000,height:4000,format:'jpeg'},pano),{status:422});
    assert.throws(()=>checkMetadata({width:800,height:400,format:'jpeg'},pano),{status:422});
});
