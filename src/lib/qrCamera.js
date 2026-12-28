// No digital enlargement: keep the preview and decoded central crop aligned.
export const QR_PREVIEW_ZOOM=1;
export function qrFrameCrop(width,height){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null;
 const side=Math.min(width,height)/QR_PREVIEW_ZOOM;
 return {x:(width-side)/2,y:(height-side)/2,side,size:Math.max(1,Math.min(1080,Math.round(side)))};
}
export function cameraConstraints(deviceId=''){
 return {audio:false,video:{...(deviceId?{deviceId:{exact:deviceId}}:{facingMode:{ideal:'environment'}}),width:{ideal:1920},height:{ideal:1080},focusMode:{ideal:'continuous'}}};
}
export function focusModes(track){
 try{return track?.getCapabilities?.().focusMode||[];}catch{return [];}
}
export function cameraChoices(devices){
 return devices.filter(d=>d.kind==='videoinput'&&d.deviceId).map((d,i)=>({id:d.deviceId,label:d.label||'Cámara '+(i+1)}));
}
export async function requestFocus(track,mode){
 if(!focusModes(track).includes(mode)||track.readyState==='ended')return false;
 try{
  const current=track.getConstraints?.()||{};
  const {focusMode:old,advanced=[],...base}=current;
  const remaining=advanced.map(({focusMode:ignored,...rest})=>rest).filter(x=>Object.keys(x).length);
  // Preserve stream constraints; request the mode explicitly instead of a silently skipped advanced constraint.
  try{
   await track.applyConstraints({...base,focusMode:{exact:mode},...(remaining.length?{advanced:remaining}:{})});
   if(track.getSettings?.().focusMode===mode)return true;
  }catch{/* Older implementations may only accept advanced image constraints. */}
  if(track.readyState==='ended')return false;
  await track.applyConstraints({...base,advanced:[...remaining,{focusMode:mode}]});
  return track.getSettings?.().focusMode===mode;
 }catch{return false;}
}
export async function configureFocus(track){
 if(await requestFocus(track,'continuous'))return 'continuous';
 if(await requestFocus(track,'single-shot'))return 'single-shot';
 return 'unverified';
}
