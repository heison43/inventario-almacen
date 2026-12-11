import { useCallback, useEffect, useState, useRef } from 'react';
import PhotoEvidenceBackup from '../components/PhotoEvidenceBackup.jsx';
import { Download, RefreshCw, HardDrive, ShieldCheck } from 'lucide-react';
import { createOperationalBackup, getPendingInventorySummary, listGroupConflicts, listLocalGroupCountsForInspection, recoverMissingGroupCounts, listCountResolutionHistory } from '../lib/db.js';

import { inspectBackup, compareBackupCounts } from '../lib/backupInspection.js';
import { getCurrentProfile } from '../lib/authService.js';
import { resolveObservedRemoteConflict } from '../lib/conflictResolutionService.js';

const LABELS = {
  campaigns: 'Campañas', locations: 'Ubicaciones', snapshot: 'Base de inventario',
  counts: 'Conteos anteriores', group_counts: 'Conteos físicos', found_items: 'Materiales encontrados',
  deleted_records: 'Eliminaciones pendientes', review_batches: 'Grupos de revisión',
  count_resolution_history: 'Historial de decisiones (local)',
  review_items: 'Materiales en revisión', review_wms_stock: 'Base WMS de revisión',
  review_recounts: 'Reconteos', review_recount_lines: 'Detalle de reconteos'
};

export default function SyncCenterPage({ user, onSync, syncBusy, lastSync, onlineMode, offlineResumed=false }) {
  const [summary, setSummary] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const [resolving,setResolving]=useState(false);
  const [decision,setDecision]=useState(null);
  const supervisorEmail=useRef(null),supervisorPassword=useRef(null);
  const [history,setHistory]=useState(null);
  const [inspection, setInspection] = useState(null);
  const [inspecting, setInspecting] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [network, setNetwork] = useState(() => navigator.onLine);
  const [storage, setStorage] = useState('No comprobado');
  const [message, setMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const refresh = useCallback(async () => {
    try { const [next, issues] = await Promise.all([getPendingInventorySummary(),listGroupConflicts()]); setSummary(next); setConflicts(issues); }
    catch (error) { setMessage('No se pudieron consultar los pendientes: ' + error.message); }
  }, []);

  useEffect(() => {
    refresh();
    const updateNetwork = () => setNetwork(navigator.onLine);
    const interval = setInterval(refresh, 5000);
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    window.addEventListener('inventario-sync-completed', refresh);
    navigator.storage?.persisted?.().then(granted => setStorage(granted ? 'Concedido' : 'No concedido')).catch(() => {});
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
      window.removeEventListener('inventario-sync-completed', refresh);
    };
  }, [refresh]);

  async function persist() {
    try {
      const granted = await navigator.storage?.persist?.();
      setStorage(granted ? 'Concedido' : 'No concedido');
      setMessage(granted ? 'El navegador concedió almacenamiento persistente. Conserva respaldos igualmente.' : 'El navegador no concedió persistencia. Conserva respaldos y no borres los datos del sitio.');
    } catch (error) { setMessage('No se pudo solicitar persistencia: ' + error.message); }
  }

  async function inspectFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setInspection(null);
    setInspecting(true);
    try {
      if (file.size > 80 * 1024 * 1024) throw new Error('El archivo supera 80 MB. Solicita revisión técnica.');
      const backup = JSON.parse(await file.text());
      const summary = inspectBackup(backup);
      const current = await listLocalGroupCountsForInspection();
      const comparison = compareBackupCounts(backup,current);
      setInspection({name:file.name,summary,comparison,backup});
      setMessage('Inspección de respaldo terminada. No se importaron registros ni se modificó Supabase.');
    } catch (error) { setMessage('No se pudo inspeccionar el respaldo: '+error.message); }
    finally { setInspecting(false); }
  }

  async function recover() {
    if(!inspection || user?.role!=='admin' || !network || !onlineMode || syncBusy || recovering) return;
    if(!window.confirm('Recuperar únicamente los conteos pendientes ausentes de este respaldo. Verifica que el archivo sea autorizado y que las zonas sigan bloqueadas en WMS. Los registros quedarán pendientes con tu cuenta de administrador y no se enviarán automáticamente. Conserva el archivo original. ¿Continuar?')) return;
    setRecovering(true);
    try {
      const profile=await getCurrentProfile();
      if(!profile || profile.role!=='admin' || profile.id!==user.id) throw new Error('No se pudo validar la sesión administrativa.');
      const report=await recoverMissingGroupCounts(inspection.backup,profile);
      const comparison=compareBackupCounts(inspection.backup,await listLocalGroupCountsForInspection());
      setInspection(previous=>previous?{...previous,comparison}:null);
      setMessage('Recuperación local: '+report.recovered+' añadidos, '+report.existing+' existentes sin modificar, '+report.unavailable+' sin base o ubicación abierta, '+report.invalid+' inválidos. Revisa los recuperados antes de sincronizar. No se modificó Supabase.');
      await refresh();
    } catch(error){setMessage('No se completó la recuperación: '+error.message);}
    finally{setRecovering(false);}
  }

  function downloadJson(payload,name){
    const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=name;
    document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }

  function exportConflicts(){
    if(!conflicts.length||!window.confirm('El informe contiene datos internos. Compártelo únicamente con el supervisor autorizado. ¿Continuar?'))return;
    try{
      const rows=conflicts.map(({conflictSignature,localRevision,...data})=>({...data,localRevision}));
      downloadJson({format:'inventario-almacen-conflicts-report',version:1,exportedAt:new Date().toISOString(),account:user.email,conflicts:rows},'conflictos-inventario.json');
      setMessage('Informe generado. No modifica ni autoriza la resolución de los conteos.');
    }catch(error){setMessage(error.message);}
  }
  async function resolve(){
    if(!decision||resolving||syncBusy||recovering||!network||!onlineMode||!['admin','contador'].includes(user?.role))return;
    if(!decision.reason.trim())return;
    if(!window.confirm('Aceptar la versión del servidor solo en este dispositivo. La versión local quedará archivada con el motivo. No se alterará Supabase. ¿Continuar?'))return;
    const authorization=user.role==='contador'?{email:supervisorEmail.current?.value||'',password:supervisorPassword.current?.value||''}:null;
    if(supervisorPassword.current)supervisorPassword.current.value='';
    setResolving(true);
    try{
      await resolveObservedRemoteConflict(user,decision.row,decision.reason,authorization);
      setMessage('Decisión archivada localmente. Se conserva el conteo del servidor en esta copia; no se modificó Supabase.');
      setDecision(null);setHistory(null);await refresh();
    }catch(error){setMessage('No se resolvió el conflicto: '+error.message);}
    finally{if(authorization)authorization.password='';setResolving(false);}
  }
  async function browseHistory(){
    if(history){setHistory(null);return;}
    try{setHistory(await listCountResolutionHistory());}
    catch(error){setMessage(error.message);}
  }

  async function backup() {
    if (!window.confirm('El respaldo contiene información operativa interna de este dispositivo. Guárdalo únicamente en un lugar autorizado. ¿Continuar?')) return;
    setExporting(true);
    try {
      const data = await createOperationalBackup();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'respaldo-inventario-' + data.exportedAt.replace(/[:.]/g, '-') + '.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Respaldo generado. Verifica que el archivo se haya descargado. La recuperación de conteos requiere una inspección y autorización administrativa.');
    } catch (error) { setMessage('No se pudo generar el respaldo: ' + error.message); }
    finally { setExporting(false); }
  }

  return <section className="panel-card wide-card">
    <div className="section-title">
      <div><h2>Centro de sincronización</h2><p>Información guardada en este dispositivo, no en todos los equipos.</p></div>
      <button className="secondary-button" type="button" onClick={refresh}><RefreshCw size={16}/> Actualizar</button>
    </div>
    <PhotoEvidenceBackup user={user} offlineResumed={offlineResumed} syncBusy={syncBusy} network={network}/>
    <div className="stats-grid">
      <div className="stat-card"><span>Registros pendientes locales</span><strong>{summary?.total ?? '—'}</strong></div>
      <div className="stat-card"><span>Conectividad</span><strong>{network ? 'Red disponible' : 'Sin red'}</strong></div>
      <div className="stat-card"><span>Última confirmación en esta sesión</span><strong>{lastSync ? new Date(lastSync).toLocaleString('es-CO') : 'Sin confirmar'}</strong></div>
    </div>
    <p>Un total de cero solo confirma que no hay cambios pendientes identificados en este navegador. No certifica que todos los equipos hayan terminado.</p>
    <div className="button-row sync-center-actions" style={{flexWrap:'wrap'}}>
      <button className="primary-button" type="button" onClick={onSync} disabled={syncBusy || recovering || !network || !onlineMode}><RefreshCw size={16}/> {syncBusy ? 'Sincronizando...' : 'Sincronizar ahora'}</button>
      <button className="secondary-button" type="button" onClick={backup} disabled={exporting}><Download size={16}/> {exporting ? 'Generando...' : 'Respaldo de emergencia JSON'}</button>
      <button className="secondary-button" type="button" onClick={persist}><HardDrive size={16}/> Proteger almacenamiento local</button>
    </div>
    <p><ShieldCheck size={16}/> Almacenamiento persistente: {storage}. No sustituye el respaldo.</p>
    {message && <div className="info-box" role="status">{message}</div>}
    {user?.role==='admin'&&<section className="found-form"><h3>Historial local de resolución</h3><button type="button" className="secondary-button" onClick={browseHistory}>{history?'Ocultar historial':'Consultar decisiones'}</button>{history&&<><p>{history.length} decisiones archivadas. No es una auditoría central.</p><div className="table-wrap"><table><thead><tr><th>Código</th><th>Fecha</th><th>Motivo</th><th>Cuenta</th></tr></thead><tbody>{history.slice(0,100).map(row=><tr key={row.id}><td>{row.material_code}</td><td>{new Date(row.resolved_at).toLocaleString('es-CO')}</td><td>{row.reason}</td><td>{row.resolved_by}</td></tr>)}</tbody></table></div><button type="button" className="secondary-button" disabled={!history.length} onClick={()=>{if(window.confirm('Exportar decisiones con información interna para uso autorizado?'))downloadJson({format:'inventario-almacen-local-resolution-history',version:1,rows:history},'historial-resolucion-local.json');}}>Exportar historial</button></>}</section>}
    {conflicts.length > 0 && <section className="found-form" aria-label="Conflictos de conteo">
      <h3>Conflictos de conteo ({conflicts.length})</h3>
      <p>Los conteos en conflicto permanecen pendientes. Los demás registros válidos pueden sincronizarse. No finalices la ubicación hasta resolver sus conflictos. Conserva el respaldo.</p>
      <button type="button" className="secondary-button" onClick={exportConflicts}>Exportar conflictos para revisión</button>
      {user?.role!=='admin'&&<p>El supervisor puede revisar el informe o autorizar presencialmente la aceptación de la versión del servidor sin cerrar tu sesión. Si se necesita corregir el servidor, el supervisor debe hacerlo primero desde su cuenta y después actualizar el conflicto. No borres los datos pendientes.</p>}
      {conflicts.map(row => <details key={row.id} style={{marginBlock:8}}>
        <summary><strong>{row.material_code}</strong> · {row.location} · {row.material_name}</summary>
        <p>{row.reason}</p>
        <div className="table-wrap"><table><thead><tr><th>Campo</th><th>Local</th><th>Remoto observado</th></tr></thead><tbody>
          <tr><td>Cantidad física</td><td>{row.physical_qty ?? 'Pendiente'}</td><td>{row.remote ? (row.remote.physical_qty ?? 'Pendiente') : 'No disponible'}</td></tr>
          <tr><td>Cantidad afectada</td><td>{row.condition_qty ?? '—'}</td><td>{row.remote?.condition_qty ?? '—'}</td></tr>
          <tr><td>Estado físico</td><td>{row.material_condition || '—'}</td><td>{row.remote?.material_condition || '—'}</td></tr>
          <tr><td>Observación</td><td>{row.comment || '—'}</td><td>{row.remote?.comment || '—'}</td></tr>
          <tr><td>Cuenta</td><td>{row.counted_by || '—'}</td><td>{row.remote?.counted_by || '—'}</td></tr>
          <tr><td>Fecha del conteo</td><td>{row.counted_at ? new Date(row.counted_at).toLocaleString('es-CO') : '—'}</td><td>{row.remote?.counted_at ? new Date(row.remote.counted_at).toLocaleString('es-CO') : '—'}</td></tr>
        </tbody></table></div>
        {['admin','contador'].includes(user?.role)&&row.remote?.updated_at&&<button type="button" className="secondary-button" disabled={resolving||syncBusy||recovering||!network||!onlineMode} onClick={()=>setDecision({row,reason:''})}>{user.role==='admin'?'Evaluar aceptación del conteo remoto':'Resolver con supervisor'}</button>}
      </details>)}
      {decision&&<div className="info-box"><strong>{decision.row.material_code} · {decision.row.location}</strong><p>Local: {decision.row.physical_qty??'Pendiente'} · Remoto observado: {decision.row.remote?.physical_qty??'Pendiente'}. Requiere ubicación abierta y revisión vigente.</p><label>Motivo de la decisión<textarea maxLength={500} value={decision.reason} disabled={resolving} onChange={event=>setDecision(old=>({...old,reason:event.target.value}))}/></label>{user.role==='contador'&&<div className="supervisor-authorization" key={decision.row.id}><strong>Autorización del supervisor</strong><p>El supervisor debe ingresar personalmente sus credenciales en un equipo de confianza. No se sustituye la sesión del contador ni se guarda la contraseña en la aplicación.</p><label>Correo del administrador<input ref={supervisorEmail} type="email" autoComplete="off" disabled={resolving}/></label><label>Contraseña del administrador<input ref={supervisorPassword} type="password" autoComplete="off" disabled={resolving}/></label></div>}<div className="button-row"><button type="button" className="primary-button" disabled={resolving||syncBusy||recovering||!network||!onlineMode||!decision.reason.trim()} onClick={resolve}>{resolving?'Verificando…':'Aceptar versión remota localmente'}</button><button type="button" className="secondary-button" disabled={resolving} onClick={()=>setDecision(null)}>Cancelar</button></div></div>}
    </section>}
    <section className="found-form" aria-label="Inspección de respaldo">
      <h3>Inspeccionar respaldo JSON</h3>
      <p>Comprueba la estructura y compara conteos pendientes con este navegador. El archivo se lee localmente. La inspección no restaura ni envía datos.</p>
      <label>Seleccionar respaldo <input type="file" accept=".json,application/json" onChange={inspectFile} disabled={inspecting||recovering}/></label>
      {inspecting && <p>Analizando archivo...</p>}
      {inspection && <>
        <p><strong>{inspection.name}</strong> · Fecha: {inspection.summary.exportedAt || 'No disponible'}</p>
        <div className="stats-grid">
          <div className="stat-card"><span>Pendientes en respaldo (todos los tipos)</span><strong>{inspection.summary.totalPending}</strong></div>
          <div className="stat-card"><span>Conteos no presentes localmente</span><strong>{inspection.comparison.missing}</strong></div>
          <div className="stat-card"><span>Conteos equivalentes</span><strong>{inspection.comparison.equivalent}</strong></div>
          <div className="stat-card"><span>Conteos distintos</span><strong>{inspection.comparison.different}</strong></div>
        </div>
        <div className="table-wrap"><table><thead><tr><th>Material</th><th>Ubicación</th><th>Respaldo</th><th>Local</th><th>Resultado</th></tr></thead><tbody>
          {inspection.comparison.rows.slice(0,100).map(row=><tr key={row.id}><td>{row.code}</td><td>{row.location}</td><td>{row.backupQty??'—'}</td><td>{row.currentQty??'—'}</td><td>{{missing:'No presente',equivalent:'Equivalente',different:'Diferente'}[row.state]}</td></tr>)}
        </tbody></table></div>
        {inspection.comparison.rows.length>100 && <p>Se muestran los primeros 100 conteos; los totales incluyen todos.</p>}
        <p>La comparación es solo contra la copia local; no confirma si el servidor ya recibió el registro.</p>
        {user?.role==='admin' && <>
          <p>Recuperación limitada a conteos agrupados pendientes ausentes, con base local y campaña activa. No recupera encontrados, eliminaciones, reconteos ni cierres. Requiere revalidar la cuenta en línea.</p>
          <button type="button" className="primary-button" disabled={recovering||syncBusy||!network||!onlineMode||!inspection.comparison.missing} onClick={recover}>{recovering?'Recuperando…':'Recuperar conteos ausentes'}</button>
        </>}
        <button type="button" className="secondary-button" disabled={recovering} onClick={()=>setInspection(null)}>Cerrar inspección</button>
      </>}
    </section>
    <h3>Detalle por tipo</h3>
    <div className="table-wrap"><table><thead><tr><th>Tipo</th><th>Pendientes</th></tr></thead><tbody>
      {Object.entries(summary?.byStore || {}).map(([key,count]) => <tr key={key}><td>{LABELS[key] || key}</td><td>{count}</td></tr>)}
    </tbody></table></div>
    <h3>Ubicaciones con pendientes</h3>
    {summary && !summary.locations.length ? <p>No hay pendientes asociados a ubicaciones.</p> :
      <div className="table-wrap"><table><thead><tr><th>Ubicación</th><th>Pendientes</th></tr></thead><tbody>
        {(summary?.locations || []).map(row => <tr key={row.id}><td>{row.location}</td><td>{row.pending}</td></tr>)}
      </tbody></table></div>}
    <p>No borres los datos del navegador ni desinstales la aplicación antes de comprobar la sincronización de cada equipo.</p>
  </section>;
}
