import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, HardDrive, ShieldCheck } from 'lucide-react';
import { createOperationalBackup, getPendingInventorySummary, listGroupConflicts } from '../lib/db.js';

const LABELS = {
  campaigns: 'Campañas', locations: 'Ubicaciones', snapshot: 'Base de inventario',
  counts: 'Conteos anteriores', group_counts: 'Conteos físicos', found_items: 'Materiales encontrados',
  deleted_records: 'Eliminaciones pendientes', review_batches: 'Grupos de revisión',
  review_items: 'Materiales en revisión', review_wms_stock: 'Base WMS de revisión',
  review_recounts: 'Reconteos', review_recount_lines: 'Detalle de reconteos'
};

export default function SyncCenterPage({ onSync, syncBusy, lastSync, onlineMode }) {
  const [summary, setSummary] = useState(null);
  const [conflicts, setConflicts] = useState([]);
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
      setMessage('Respaldo generado. Verifica que el archivo se haya descargado. La restauración automática aún no está habilitada.');
    } catch (error) { setMessage('No se pudo generar el respaldo: ' + error.message); }
    finally { setExporting(false); }
  }

  return <section className="panel-card wide-card">
    <div className="section-title">
      <div><h2>Centro de sincronización</h2><p>Información guardada en este dispositivo, no en todos los equipos.</p></div>
      <button className="secondary-button" type="button" onClick={refresh}><RefreshCw size={16}/> Actualizar</button>
    </div>
    <div className="stats-grid">
      <div className="stat-card"><span>Registros pendientes locales</span><strong>{summary?.total ?? '—'}</strong></div>
      <div className="stat-card"><span>Conectividad</span><strong>{network ? 'Red disponible' : 'Sin red'}</strong></div>
      <div className="stat-card"><span>Última confirmación en esta sesión</span><strong>{lastSync ? new Date(lastSync).toLocaleString('es-CO') : 'Sin confirmar'}</strong></div>
    </div>
    <p>Un total de cero solo confirma que no hay cambios pendientes identificados en este navegador. No certifica que todos los equipos hayan terminado.</p>
    <div className="button-row" style={{flexWrap:'wrap'}}>
      <button className="primary-button" type="button" onClick={onSync} disabled={syncBusy || !network || !onlineMode}><RefreshCw size={16}/> {syncBusy ? 'Sincronizando...' : 'Sincronizar ahora'}</button>
      <button className="secondary-button" type="button" onClick={backup} disabled={exporting}><Download size={16}/> {exporting ? 'Generando...' : 'Respaldo de emergencia JSON'}</button>
      <button className="secondary-button" type="button" onClick={persist}><HardDrive size={16}/> Proteger almacenamiento local</button>
    </div>
    <p><ShieldCheck size={16}/> Almacenamiento persistente: {storage}. No sustituye el respaldo.</p>
    {message && <div className="info-box" role="status">{message}</div>}
    {conflicts.length > 0 && <section className="found-form" aria-label="Conflictos de conteo">
      <h3>Conflictos de conteo ({conflicts.length})</h3>
      <p>El registro local sigue pendiente. No liberes estas ubicaciones en WMS. Compara con el supervisor y conserva el respaldo. Esta pantalla no fuerza cambios en el servidor.</p>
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
      </details>)}
    </section>}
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
