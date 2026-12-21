export const CYCLE_CATEGORIES=[
 {value:'high_value',label:'Materiales de alto valor'},
 {value:'high_rotation',label:'Materiales de alta rotación'},
 {value:'random',label:'Muestreo aleatorio'},
 {value:'category',label:'Categoría de materiales'},
 {value:'zone',label:'Zona o almacén'},
 {value:'custom',label:'Personalizado'}
];
export function validateCycleDraft(input){
 const name=String(input?.name??'').trim(),category=String(input?.category??''),notes=String(input?.notes??'').trim(),cut_date=String(input?.cut_date??'');
 if(name.length<3||name.length>160)throw Error('Ingresa un nombre entre 3 y 160 caracteres.');
 if(!CYCLE_CATEGORIES.some(c=>c.value===category))throw Error('Selecciona una clasificación válida.');
 if(notes.length>1000)throw Error('Las observaciones no deben exceder 1000 caracteres.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(cut_date))throw Error('Selecciona una fecha de corte.');
 const date=new Date(cut_date+'T00:00:00Z');
 if(!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==cut_date)throw Error('La fecha de corte no es válida.');
 return {name,category,notes,cut_date};
}
export function periodLabel(period){
 return period?.name||period?.id||'Inventario no identificado';
}
export function activeInventoryPeriods(periods){
 return periods.filter(p=>p.status==='active'&&['cyclic','general'].includes(p.kind));
}
export function requireActiveInventoryPeriod(periods,id){
 const period=activeInventoryPeriods(periods).find(p=>p.id===id);
 if(!period)throw Error('Selecciona un inventario activo y verificado. No se reasignarán conteos anteriores.');
 return period;
}

// Undefined is the legacy mode. An empty selection in period mode must never mean all.
export function campaignsForPeriod(campaigns,periodId){
 if(periodId===undefined)return campaigns;
 if(!periodId)return [];
 return campaigns.filter(c=>c.inventory_period===periodId);
}
export function campaignInActivePeriod(campaign,periodId,periods){
 return !!campaign&&!!periodId&&campaign.inventory_period===periodId&&activeInventoryPeriods(periods).some(p=>p.id===periodId);
}

// Remote authority plus the original local association. No implicit reassignment.
export function makeActiveWriteScope(periods,localCampaigns,remoteCampaigns){
 const active=new Set(activeInventoryPeriods(periods).map(p=>p.id));
 const local=new Map(localCampaigns.map(c=>[c.id,c.inventory_period]));
 const remote=new Map(remoteCampaigns.map(c=>[c.id,c.inventory_period]));
 function permits(id,{newImport=false}={}){
  const period=local.get(id);
  return Boolean(period&&active.has(period)&&(remote.has(id)?remote.get(id)===period:newImport));
 }
 return {permits,confirmImport(campaign){if(!permits(campaign.id,{newImport:true})||local.get(campaign.id)!==campaign.inventory_period)throw Error('No se confirmó el inventario de la campaña.');remote.set(campaign.id,campaign.inventory_period);}};
}
export function partitionPendingQueue(queue,scope){
 const ready={},held={};
 for(const key of ['groups','found','locations','deletes']){
  ready[key]=[];held[key]=[];
  for(const row of queue[key]||[])(scope.permits(row.campaign_id)?ready:held)[key].push(row);
 }
 return {ready,held,totalHeld:Object.values(held).reduce((sum,rows)=>sum+rows.length,0)};
}

// A backup may only recover a campaign that still belongs to its original
// active exercise in both local and remotely verified data.
export function backupCampaignMatches(source,local,scope){
 return Boolean(source?.id&&source.id===local?.id&&source.inventory_period&&source.inventory_period===local.inventory_period&&scope?.permits(local.id));
}
export function visibleLookupCampaigns(campaigns,periods,role){
 const active=new Set(activeInventoryPeriods(periods).map(p=>p.id));
 // Never expose system quantities through the normal quick lookup to a
 // counter participating in a blind active campaign.
 return campaigns.filter(c=>role==='admin'||!(c.blind_count&&active.has(c.inventory_period)));
}

export function validateGeneralDraft(input){
 const name=String(input?.name??'').trim(),notes=String(input?.notes??'').trim(),cut_date=String(input?.cut_date??'');
 if(name.length<3||name.length>160)throw Error('Ingresa un nombre entre 3 y 160 caracteres.');
 if(notes.length>1000)throw Error('Las observaciones no deben exceder 1000 caracteres.');
 const date=new Date(cut_date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(cut_date)||!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==cut_date)throw Error('Selecciona una fecha de corte válida.');
 return {name,notes,cut_date};
}

// Historical selection is separate from the active write scope.
export function selectableReportPeriods(periods){return periods.filter(p=>['active','archived'].includes(p.status));}
export function reportPeriod(periods,id){return selectableReportPeriods(periods).find(p=>p.id===id)||null;}
export function scopeHistoricalRows(rows,ids){const allowed=new Set(ids);if(rows.some(r=>!allowed.has(r.campaign_id)))throw Error('Respuesta histórica fuera del inventario seleccionado.');return rows.map(r=>({...r,sync_status:'synced'}));}
