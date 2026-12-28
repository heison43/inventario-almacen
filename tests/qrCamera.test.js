import test from 'node:test';
import assert from 'node:assert/strict';
import {QR_PREVIEW_ZOOM,qrFrameCrop,preferContinuousFocus} from '../src/lib/qrCamera.js';
test('recorte centrado coincide en cámara horizontal y vertical',()=>{
 for(const [w,h] of [[1920,1080],[1080,1920],[720,720]]){
  const r=qrFrameCrop(w,h);assert.equal(r.side,Math.min(w,h)/QR_PREVIEW_ZOOM);assert.equal(r.x+r.side/2,w/2);assert.equal(r.y+r.side/2,h/2);assert.ok(r.size<=1080);
 }
 assert.equal(qrFrameCrop(0,1080),null);assert.equal(qrFrameCrop(NaN,1080),null);
});
test('autofocus continuo solo cuando el dispositivo lo permite',async()=>{
 let settings;assert.equal(await preferContinuousFocus({getCapabilities:()=>({focusMode:['manual','continuous']}),applyConstraints:async c=>{settings=c;}}),true);
 assert.deepEqual(settings,{advanced:[{focusMode:'continuous'}]});
 assert.equal(await preferContinuousFocus({getCapabilities:()=>({})}),false);
 assert.equal(await preferContinuousFocus({getCapabilities:()=>({focusMode:['continuous']}),applyConstraints:async()=>{throw Error('unsupported');}}),false);
 assert.equal(await preferContinuousFocus(undefined),false);
});
