// Navigation only: existing authorization and offline rules remain unchanged.
const definitions=[
 {id:'inventory',label:'Inventario físico',items:[
  {id:'admin',label:'Campañas',admin:true},
  {id:'inventory-control',label:'Control de inventario',admin:true},
  {id:'counter',label:'Conteo'},
  {id:'reconciliation',label:'Conciliación',admin:true},
  {id:'count-history',label:'Historial de conteos',admin:true,onlineMode:true},
  {id:'photo-gallery',label:'Evidencias fotográficas',admin:true,onlineMode:true,photos:true}
 ]},
 {id:'operations',label:'Operaciones de almacén',items:[
  {id:'quick-lookup',label:'Consulta rápida'},
  {id:'reference-inventory',label:'Consulta SAP / WMS'},
  {id:'picking',label:'Picking de ventana'},
  {id:'difference-review',label:'Revisión de diferencias'}
 ]},
 {id:'support',label:'Administración y soporte',items:[
  {id:'sync-center',label:'Centro de sincronización'},
  {id:'users',label:'Usuarios',admin:true}
 ]}
];
export function getNavigationGroups({role,onlineMode=false,photos=false,offlineResumed=false}={}){
 return definitions.map(group=>({...group,items:group.items.filter(item=>{
  if(offlineResumed)return ['counter','sync-center'].includes(item.id);
  return (!item.admin||role==='admin')&&(!item.onlineMode||onlineMode)&&(!item.photos||photos);
 })})).filter(group=>group.items.length>0);
}
export function navigationView(view){return view==='count'?'counter':view;}
export function activeNavigationGroup(groups,view){
 return groups.find(g=>g.items.some(item=>item.id===navigationView(view)))?.id??null;
}
