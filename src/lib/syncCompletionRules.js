// A completed request is not necessarily a fully confirmed synchronization.
export function syncFullyConfirmed({pushed,pulled,pending,conflicts,photosConfirmed,sessionValid}){
 return pushed?.ok===true&&pushed?.allConfirmed===true&&pulled?.ok===true&&pending===0&&conflicts===0&&photosConfirmed===true&&sessionValid===true;
}
