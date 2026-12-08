// Una ayuda de presentación: la base de inventario permanece disponible offline.
export function shouldHideSystemQuantities(campaign,user){
 return campaign?.blind_count===true && user?.role!=='admin';
}
export function visibleCountStatus(item){
 if(item.is_found)return 'encontrado';
 return item.count?.physical_qty==null||item.count.physical_qty===''?'pendiente':'contado';
}
