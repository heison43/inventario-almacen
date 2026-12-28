export function validatePeriodTransition(action,input){
 const reason=String(input.reason||'').trim();
 const min=action==='activate'?1:10;
 if(reason.length<min||reason.length>500)throw Error('Ingresa un motivo de '+min+' a 500 caracteres.');
 if(action==='activate'){
  const cut_date=String(input.cut_date||'');
  const d=new Date(cut_date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(cut_date)||!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==cut_date)throw Error('Fecha de corte inválida.');
  return {reason,cut_date,devices_checked:null,attestation:{}};
 }
 if(action!=='archive')throw Error('Acción no válida.');
 const devices_checked=Number(input.devices_checked);
 if(!Number.isInteger(devices_checked)||devices_checked<1||devices_checked>10000)throw Error('Indica cuántos dispositivos fueron verificados.');
 const attestation={work_stopped:input.work_stopped===true,devices_verified:input.devices_verified===true,backups_verified:input.backups_verified===true};
 if(!Object.values(attestation).every(Boolean))throw Error('Confirma los tres controles de cierre.');
 return {reason,cut_date:null,devices_checked,attestation};
}
export function assertLocalCloseReady({pending,conflicts,photos}){
 if(![pending,conflicts,photos].every(n=>Number.isInteger(n)&&n===0))throw Error('Existen pendientes, conflictos o fotografías sin confirmar en este dispositivo. Sincroniza y respalda antes de cerrar.');
}
