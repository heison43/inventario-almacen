import test from 'node:test';
import assert from 'node:assert/strict';
import {QR_PREVIEW_ZOOM,qrFrameCrop,cameraConstraints,cameraChoices,configureFocus,requestFocus} from '../src/lib/qrCamera.js';
test('recorte centrado sin aumento digital coincide con visor',()=>{
 assert.equal(QR_PREVIEW_ZOOM,1);
 for(const [w,h] of [[1920,1080],[1080,1920],[720,720]]){
  const r=qrFrameCrop(w,h);assert.equal(r.side,Math.min(w,h));assert.equal(r.x+r.side/2,w/2);assert.equal(r.y+r.side/2,h/2);assert.ok(r.size<=1080);
 }
 assert.equal(qrFrameCrop(0,1080),null);assert.equal(qrFrameCrop(NaN,1080),null);
});
test('cámara trasera por defecto, elección explícita y permisos sin micrófono',()=>{
 assert.deepEqual(cameraConstraints().video.facingMode,{ideal:'environment'});
 assert.deepEqual(cameraConstraints('rear2').video.deviceId,{exact:'rear2'});
 assert.equal(cameraConstraints().audio,false);
 assert.deepEqual(cameraChoices([{kind:'audioinput',deviceId:'a'},{kind:'videoinput',deviceId:'b',label:'Back'},{kind:'videoinput',deviceId:'c',label:''}]),[{id:'b',label:'Back'},{id:'c',label:'Cámara 2'}]);
});
function mockTrack(modes,apply){
 let setting='manual';const calls=[];
 return {calls,getCapabilities:()=>({focusMode:modes}),getConstraints:()=>({width:{ideal:1920},deviceId:{exact:'rear'},advanced:[{exposureMode:'continuous'},{focusMode:'manual'}]}),getSettings:()=>({focusMode:setting}),applyConstraints:async c=>{calls.push(c);setting=await apply(c,setting);}};
}
test('confirma enfoque continuo y conserva las restricciones de cámara',async()=>{
 const track=mockTrack(['continuous'],c=>c.focusMode.exact);
 assert.equal(await configureFocus(track),'continuous');
 assert.deepEqual(track.calls[0],{width:{ideal:1920},deviceId:{exact:'rear'},focusMode:{exact:'continuous'},advanced:[{exposureMode:'continuous'}]});
});
test('reintenta advanced si se ignora el modo explícito',async()=>{
 const track=mockTrack(['continuous'],(c,old)=>c.focusMode?old:c.advanced.at(-1).focusMode);
 assert.equal(await configureFocus(track),'continuous');assert.equal(track.calls.length,2);
});
test('usa enfoque puntual cuando continuo no se confirma',async()=>{
 const track=mockTrack(['continuous','single-shot'],(c,old)=>{
 const mode=c.focusMode?.exact||c.advanced.at(-1).focusMode;return mode==='single-shot'?mode:old;
 });
 assert.equal(await configureFocus(track),'single-shot');
});
test('no afirma enfoque activo si no hay confirmación o soporte',async()=>{
 const track=mockTrack(['continuous'],(c,old)=>old);
 assert.equal(await configureFocus(track),'unverified');
 assert.equal(await configureFocus(undefined),'unverified');
 assert.equal(await requestFocus(mockTrack(['continuous'],()=>{throw Error('unsupported');}),'continuous'),false);
});
