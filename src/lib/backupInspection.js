import { sameCountPayload } from './countConflict.js';

export function inspectBackup(backup) {
  if (!backup || backup.format !== 'inventario-almacen-operational-backup' || backup.version !== 1 || !backup.stores || typeof backup.stores !== 'object') throw new Error('Formato de respaldo no reconocido.');
  const names = ['campaigns','locations','snapshot','counts','group_counts','found_items','deleted_records','review_batches','review_items','review_wms_stock','review_recounts','review_recount_lines'];
  if(backup.stores.count_resolution_history!==undefined)names.push('count_resolution_history');
  const result = {};
  for (const name of names) {
    const rows = backup.stores[name];
    if (!Array.isArray(rows)) throw new Error('Falta el almacén de datos: '+name);
    const ids = new Set();
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id)) throw new Error('Registro inválido o duplicado en '+name);
      ids.add(row.id);
    }
    result[name] = {total:rows.length,pending:rows.filter(row=>row.sync_status==='pending').length};
  }
  return {exportedAt:backup.exportedAt,byStore:result,totalPending:Object.values(result).reduce((sum,row)=>sum+row.pending,0)};
}

export function compareBackupCounts(backup, currentCounts) {
  const indexed=new Map(currentCounts.map(row=>[row.id,row]));
  const report={missing:0,equivalent:0,different:0,rows:[]};
  for (const row of backup.stores.group_counts.filter(row=>row.sync_status==='pending')) {
    const current=indexed.get(row.id);
    const state=!current?'missing':sameCountPayload(row,current)?'equivalent':'different';
    report[state]++;
    report.rows.push({id:row.id,code:row.material_code,location:row.location,backupQty:row.physical_qty??null,currentQty:current?.physical_qty??null,state});
  }
  return report;
}
