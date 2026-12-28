// The square sampled by jsQR is the same central crop displayed to the counter.
export const QR_PREVIEW_ZOOM=1.2;
export function qrFrameCrop(width,height){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null;
 const side=Math.min(width,height)/QR_PREVIEW_ZOOM;
 return {x:(width-side)/2,y:(height-side)/2,side,size:Math.max(1,Math.min(1080,Math.round(side)))};
}
export async function preferContinuousFocus(track){
 try{
  if(track?.getCapabilities?.().focusMode?.includes('continuous')){
   await track.applyConstraints({advanced:[{focusMode:'continuous'}]});
   return true;
  }
 }catch{/* Some cameras do not allow changing focus; keep the default. */}
 return false;
}
