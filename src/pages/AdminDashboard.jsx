import MaterialCatalogPanel from '../components/MaterialCatalogPanel.jsx';
import InventoryPeriodsPanel from '../components/InventoryPeriodsPanel.jsx';
import {periodLookupEnabled,listInventoryPeriods} from '../lib/periodLookup.js';
import {activeInventoryPeriods,requireActiveInventoryPeriod} from '../lib/inventoryPeriodRules.js';
import { FileSpreadsheet, RefreshCw, Trash2, UsersRound } from 'lucide-react';
import { useEffect, useMemo, useState, useRef } from 'react';
import { listAppUsers, listCampaigns, listLocations, getLocation, readPendingCountQueue, saveLocations, updateLocation, updateLocationsBulk } from '../lib/db.js';
import { autoDetectMapping, createCampaignFromRows, parseInventoryFile, REQUIRED_FIELDS, downloadInventoryTemplate } from '../lib/importInventory.js';
import { deriveZoneFromLocation, formatNumber, statusLabel } from '../lib/utils.js';
import { parseCutDate } from '../lib/zonePreparation.js';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import ReopenHistoryPanel from '../components/ReopenHistoryPanel.jsx';
import { deleteCampaignEverywhere, pullFromSupabase, pushCampaignBundle, syncPendingChanges } from '../lib/remoteSync.js';

function CampaignCutDate({value,onChange,disabled}){
 const dialog=useRef(null);const [draft,setDraft]=useState('');
 return <div className="campaign-cut-date"><span>Fecha y hora del archivo de inventario (opcional, hora Colombia)</span><button type="button" className="secondary-button" disabled={disabled} onClick={()=>{setDraft(value);dialog.current.showModal();}}>{value?value.replace('T',' '):'Seleccionar fecha y hora'}</button><small>Si se deja en blanco, se registra la fecha de creación de la campaña.</small><dialog ref={dialog} className="inventory-dialog" aria-label="Fecha y hora del archivo"><h3>Fecha y hora del archivo (Colombia)</h3><label>Fecha y hora<input type="datetime-local" value={draft} onChange={e=>setDraft(e.target.value)}/></label><div className="button-row"><button type="button" className="primary-button" onClick={()=>{onChange(draft);dialog.current.close();}}>Confirmar fecha y hora</button><button type="button" className="secondary-button" onClick={()=>dialog.current.close()}>Cancelar</button><button type="button" className="secondary-button" onClick={()=>setDraft('')}>Dejar en blanco</button></div></dialog></div>;
}

const GROUPS = Array.from({ length: 20 }, (_, index) => `grupo${index + 1}`);
const visibleMappingFields = ['material_code', 'material_name', 'material_name_cn', 'unit', 'system_qty', 'location', 'department', 'warehouse', 'batch'];
const technicalMappingFields = ['purchase_order', 'unit_price', 'total_value'];

function FieldSelector({ field, mapping, setMapping, columns }) {
  return (
    <label>
      {field.label} {field.required && <span className="required">*</span>}
      {field.help && <small>{field.help}</small>}
      <select
        value={mapping[field.key] || ''}
        onChange={(e) => setMapping((current) => ({ ...current, [field.key]: e.target.value }))}
      >
        <option value="">No usar / valor por defecto</option>
        {columns.map((column) => <option key={column} value={column}>{column}</option>)}
      </select>
    </label>
  );
}

export default function AdminDashboard({ user, onOpenReconciliation,onOpenLookup }) {
  const [campaigns, setCampaigns] = useState([]);
  const [periods,setPeriods]=useState([]);
  const [periodId,setPeriodId]=useState('');
  const [periodsVerified,setPeriodsVerified]=useState(false);
  const availablePeriods=useMemo(()=>activeInventoryPeriods(periods),[periods]);
  const visibleCampaigns=useMemo(()=>periodLookupEnabled?campaigns.filter(c=>periodsVerified&&availablePeriods.some(p=>p.id===periodId)&&c.inventory_period===periodId):campaigns,[campaigns,periodId,availablePeriods,periodsVerified]);
  async function refreshPeriods(){
    if(!periodLookupEnabled)return;
    setPeriodsVerified(false);
    try{const rows=await listInventoryPeriods(user);setPeriods(rows);setPeriodId(old=>activeInventoryPeriods(rows).some(p=>p.id===old)?old:'');setPeriodsVerified(true);}
    catch(error){setMessage('No se verificaron los inventarios activos: '+error.message);}
  }
  useEffect(()=>{if(periodLookupEnabled)refreshPeriods();},[user?.id]);
  const [counters, setCounters] = useState([]);
  const [fileInfo, setFileInfo] = useState(null);
  const [mapping, setMapping] = useState({});
  const [campaignName, setCampaignName] = useState('Inventario zona');
  const [warehouse, setWarehouse] = useState('Higabra');
  const [zone, setZone] = useState('');
  const [filterByZone, setFilterByZone] = useState(false);
  const [cutDate,setCutDate]=useState('');
  const [blindCount,setBlindCount]=useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [syncingRemote, setSyncingRemote] = useState(false);
  const [bulkAssignments, setBulkAssignments] = useState({});
  const [savingBulkId, setSavingBulkId] = useState('');
  const [reopenTarget,setReopenTarget]=useState(null);
  const [reopenReason,setReopenReason]=useState('');
  const [reopenBusy,setReopenBusy]=useState(false);
  const [reopenError,setReopenError]=useState('');
  const [reopenRevision,setReopenRevision]=useState({});

  useEffect(() => {
    // Mostrar campañas ya guardadas de inmediato; App actualiza Supabase al fondo.
    refresh({ remote: false });
    const onSyncCompleted = () => refresh({ remote: false });
    window.addEventListener('inventario-sync-completed', onSyncCompleted);
    return () => window.removeEventListener('inventario-sync-completed', onSyncCompleted);
  }, []);

  async function refresh({ remote = true } = {}) {
    if (remote && isSupabaseConfigured) {
      setSyncingRemote(true);
      try {
        const pulled = await pullFromSupabase(user);
        if (!pulled.ok) setMessage(`Aviso Supabase: ${pulled.message}`);
      } finally {
        setSyncingRemote(false);
      }
    }
    const [rows, userRows] = await Promise.all([listCampaigns(), listAppUsers('contador', { seedDefaults: !isSupabaseConfigured })]);
    const withLocations = await Promise.all(rows.map(async (campaign) => ({
      ...campaign,
      locations: await listLocations(campaign.id)
    })));
    setCampaigns(withLocations);
    setCounters(userRows);
  }

  async function handleFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setMessage('Leyendo archivo...');
    try {
      const parsed = await parseInventoryFile(file);
      setFileInfo({ ...parsed, fileName: file.name });
      setMapping(autoDetectMapping(parsed.columns));
      setMessage(`Archivo cargado: ${formatNumber(parsed.rows.length)} líneas leídas. Revisa el mapeo antes de crear la campaña.`);
    } catch (error) {
      setMessage(`Error leyendo archivo: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }

  const requiredMissing = useMemo(() => {
    return REQUIRED_FIELDS.filter((field) => field.required && !mapping[field.key]);
  }, [mapping]);

  const normalizedZone = useMemo(() => deriveZoneFromLocation(zone, zone), [zone]);

  async function importCampaign() {
    if (!fileInfo?.rows?.length) {
      setMessage('Primero selecciona un archivo.');
      return;
    }
    if (requiredMissing.length) {
      setMessage(`Faltan columnas obligatorias: ${requiredMissing.map((field) => field.label).join(', ')}. Revisa la sección técnica del mapeo.`);
      return;
    }
    if (filterByZone && !normalizedZone) {
      setMessage('Ingresa la zona a contar antes de crear la campaña. Esto evita crear campañas vacías por error.');
      return;
    }
    let cutDateISO=null;
    const selectedPeriod=periodId;
    if(periodLookupEnabled&&(!periodsVerified||!selectedPeriod)){setMessage('Selecciona un inventario activo y verificado.');return;}
    try { cutDateISO = parseCutDate(cutDate); }
    catch(error) { setMessage(error.message); return; }
    setLoading(true);
    setMessage('Creando campaña y consolidando información...');
    try {
      if(periodLookupEnabled){const verified=await listInventoryPeriods(user);requireActiveInventoryPeriod(verified,selectedPeriod);}
      const result = await createCampaignFromRows({
        campaignName,
        inventoryPeriod:periodLookupEnabled?selectedPeriod:null,
        requireInventoryPeriod:periodLookupEnabled,
        defaultWarehouse: warehouse,
        defaultZone: zone,
        filterByDefaultZone: filterByZone,
        cutDate: cutDateISO,
        blindCount: import.meta.env.VITE_ENABLE_BLIND_COUNT === 'true' && blindCount,
        rows: fileInfo.rows,
        mapping,
        createdBy: user
      });
      let remoteMessage = '';
      if (isSupabaseConfigured) {
        const pushed = await pushCampaignBundle(result);
        remoteMessage = pushed.ok ? ` ${pushed.message}` : ` No se pudo subir a Supabase: ${pushed.message}. Conserva esta campaña y usa Sincronizar con una cuenta administrativa; no vuelvas a importarla.`;
      }
      setMessage(`Campaña creada: ${formatNumber(result.locations.length)} ubicaciones y ${formatNumber(result.snapshotItems.length)} líneas consolidadas. Registros incluidos: ${formatNumber(result.includedRows)}; fuera del filtro de zona: ${formatNumber(result.excludedRows)}.${remoteMessage}`);
      setFileInfo(null);
      setCutDate('');setBlindCount(false);setFilterByZone(false);
      await refresh();
    } catch (error) {
      setMessage(`Error importando campaña: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }

  function updateCampaignLocationState(locationId, updatedRow) {
    setCampaigns((current) => current.map((campaign) => ({
      ...campaign,
      locations: campaign.locations.map((location) => (location.id === locationId ? { ...location, ...updatedRow } : location))
    })));
  }

  function updateCampaignLocationsState(campaignId, updatedRows) {
    const updatedById = new Map(updatedRows.map((row) => [row.id, row]));
    setCampaigns((current) => current.map((campaign) => {
      if (campaign.id !== campaignId) return campaign;
      return {
        ...campaign,
        locations: campaign.locations.map((location) => updatedById.has(location.id) ? { ...location, ...updatedById.get(location.id) } : location)
      };
    }));
  }

  function beginReopen(location) {
    setReopenTarget(location); setReopenReason(''); setReopenError('');
  }

  async function confirmReopen(event) {
    event.preventDefault();
    if (reopenBusy || !reopenTarget) return;
    const target = reopenTarget;
    const reason = reopenReason.trim();
    if (reason.length < 5 || reason.length > 500) { setReopenError('Escribe un motivo de 5 a 500 caracteres.'); return; }
    if (!supabase || !navigator.onLine || user?.role !== 'admin') { setReopenError('La reapertura requiere conexión y una cuenta administrativa activa.'); return; }
    setReopenBusy(true); setReopenError('');
    let confirmed = false;
    try {
      const current = await getLocation(target.id);
      const queue = await readPendingCountQueue();
      if (!current || current.status !== 'finalizada' || !current.finished_at || current.finished_at !== target.finished_at ||
          current.sync_status === 'pending' || queue.locations.some(row => row.id === target.id) ||
          [...queue.groups,...queue.found,...queue.deletes].some(row => row.location_id === target.id))
        throw Error('Sincroniza primero los cambios pendientes de esta ubicación y vuelve a intentarlo.');
      const {data,error} = await supabase.rpc('inventory_reopen_location',{
        p_location_id:target.id,p_expected_finished_at:current.finished_at,p_reason:reason
      });
      if (error) throw error;
      const updated = Array.isArray(data) ? data[0] : data;
      if (updated?.id !== target.id || updated.status !== 'en_conteo') throw Error('El servidor no confirmó la reapertura. Actualiza antes de reintentar.');
      confirmed = true;
      setReopenRevision(old=>({...old,[target.campaign_id]:(old[target.campaign_id]||0)+1}));
      await saveLocations([{...updated,sync_status:'synced'}],{preservePending:true});
      const local = await getLocation(target.id);
      if(local?.status==='en_conteo' && local.sync_status!=='pending') {
        updateCampaignLocationState(target.id,local);
        setMessage('Reapertura confirmada y registrada en el servidor. El contador debe sincronizar antes de corregir.');
      } else {
        setMessage('Reapertura registrada en el servidor. Hay cambios locales; revisa y sincroniza antes de continuar.');
      }
      setReopenTarget(null); setReopenReason('');
    } catch (error) {
      if (confirmed) {
        setReopenTarget(null); setReopenReason('');
        setMessage('Reapertura registrada en el servidor, pero no se actualizó la copia local. Pulsa Actualizar. '+error.message);
      } else setReopenError(error.message || 'No se pudo confirmar la reapertura.');
    } finally { setReopenBusy(false); }
  }

  async function assignLocation(locationId, changes) {
    const next = { ...changes };
    if ('assigned_to' in next) next.status = next.assigned_to ? 'asignada' : 'pendiente';
    const updated = await updateLocation(locationId, next);
    if (updated) updateCampaignLocationState(locationId, updated);
    if (isSupabaseConfigured) {
      const synced = await syncPendingChanges(user);
      if (!synced.ok) setMessage(`Aviso Supabase: ${synced.message}`);
    }
  }

  function getBulkAssignment(campaignId) {
    return bulkAssignments[campaignId] || { from: '', to: '', assigned_group: '', assigned_to: '' };
  }

  function setBulkAssignmentField(campaignId, field, value) {
    setBulkAssignments((current) => ({
      ...current,
      [campaignId]: {
        ...(current[campaignId] || { from: '', to: '', assigned_group: '', assigned_to: '' }),
        [field]: value
      }
    }));
  }

  function locationsInRange(locations, from, to) {
    const start = String(from || '').trim().toUpperCase();
    const end = String(to || '').trim().toUpperCase();
    if (!start || !end) return [];
    const min = start.localeCompare(end) <= 0 ? start : end;
    const max = start.localeCompare(end) <= 0 ? end : start;
    return (locations || []).filter((location) => {
      const value = String(location.location || '').trim().toUpperCase();
      return value.localeCompare(min) >= 0 && value.localeCompare(max) <= 0;
    });
  }

  async function applyBulkAssignment(campaign) {
    const bulk = getBulkAssignment(campaign.id);
    const targetLocations = locationsInRange(campaign.locations, bulk.from, bulk.to);

    if (!bulk.from || !bulk.to) {
      setMessage('Selecciona ubicación inicial y ubicación final para aplicar la asignación masiva.');
      return;
    }
    if (!targetLocations.length) {
      setMessage('No se encontraron ubicaciones dentro del rango indicado.');
      return;
    }
    if (!bulk.assigned_group && !bulk.assigned_to) {
      setMessage('Selecciona al menos un grupo o un contador para aplicar al rango.');
      return;
    }

    const changes = {};
    if (bulk.assigned_group) changes.assigned_group = bulk.assigned_group === '__clear__' ? null : bulk.assigned_group;
    if (bulk.assigned_to) {
      changes.assigned_to = bulk.assigned_to === '__clear__' ? null : bulk.assigned_to;
      changes.status = changes.assigned_to ? 'asignada' : 'pendiente';
    }

    const confirmation = window.confirm(
      `Se actualizarán ${targetLocations.length} ubicaciones de la campaña "${campaign.name}".\n\n` +
      `Desde: ${bulk.from}\nHasta: ${bulk.to}\n\n¿Deseas continuar?`
    );
    if (!confirmation) return;

    setSavingBulkId(campaign.id);
    setMessage(`Aplicando asignación masiva a ${targetLocations.length} ubicaciones...`);
    try {
      const updatedRows = await updateLocationsBulk(targetLocations.map((location) => ({ id: location.id, changes })));
      updateCampaignLocationsState(campaign.id, updatedRows);

      if (isSupabaseConfigured) {
        const synced = await syncPendingChanges(user);
        setMessage(synced.ok
          ? `Asignación masiva aplicada a ${updatedRows.length} ubicaciones. ${synced.message}`
          : `Asignación masiva guardada localmente, pero falta sincronizar con Supabase: ${synced.message}`
        );
      } else {
        setMessage(`Asignación masiva aplicada localmente a ${updatedRows.length} ubicaciones.`);
      }
    } catch (error) {
      setMessage(`Error aplicando asignación masiva: ${error.message}`);
    } finally {
      setSavingBulkId('');
    }
  }

  async function handleDeleteCampaign(campaign) {
    const confirmation = window.confirm(
      `Vas a eliminar la campaña "${campaign.name}".\n\n` +
      'Esta acción borra la campaña, sus ubicaciones y la base importada asociada. ' +
      'Por seguridad, la app no la eliminará si ya tiene conteos o códigos nuevos sincronizados.\n\n' +
      '¿Deseas continuar?'
    );
    if (!confirmation) return;

    setLoading(true);
    setMessage(`Eliminando campaña ${campaign.name}...`);
    const result = await deleteCampaignEverywhere(campaign.id);
    setMessage(result.ok ? result.message : `No se pudo eliminar: ${result.message}`);
    setLoading(false);
    await refresh();
  }

  const mappingFields = REQUIRED_FIELDS.filter((field) => visibleMappingFields.includes(field.key));
  const technicalFields = REQUIRED_FIELDS.filter((field) => technicalMappingFields.includes(field.key));

  return (
    <div className="page-grid admin-campaign-page">
      {periodLookupEnabled&&user?.role==='admin'&&<InventoryPeriodsPanel user={user} onChange={refreshPeriods} onOpenLookup={onOpenLookup} campaigns={campaigns}/>}
      {isSupabaseConfigured&&<section className="panel-card"><MaterialCatalogPanel admin/></section>}
      <section className="panel-card wide-card">
        <div className="section-title">
          <div>
            <h2>Cargar inventario de zona</h2>
            <p>Sube la plantilla oficial de inventario. El sistema agrupa las cantidades por almacén, zona, ubicación, código, UM y lote (si se informa). No es necesario sumar las líneas previamente.</p>
          </div>
          <button type="button" className="secondary-button" onClick={()=>{try{downloadInventoryTemplate();}catch(error){setMessage("No se pudo descargar la plantilla: "+error.message);}}}>
            Descargar plantilla
          </button>
        </div>

        {periodLookupEnabled&&<label>Inventario de destino<select value={periodId} onChange={e=>setPeriodId(e.target.value)} disabled={loading||!periodsVerified}><option value="">Selecciona un inventario activo</option>{availablePeriods.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select><small>Las nuevas campañas se asocian exclusivamente al inventario seleccionado. No se modifica el histórico.</small></label>}
        <div className="form-grid three-cols">
          <label>
            Nombre de campaña
            <input value={campaignName} onChange={(e) => setCampaignName(e.target.value)} />
          </label>
          <label>
            Almacén lógico por defecto
            <input value={warehouse} onChange={(e) => setWarehouse(e.target.value)} placeholder="Ejemplo: Higabra" />
          </label>
          <label>
            Zona a contar
            <input value={zone} onChange={(e) => {setZone(e.target.value);setFilterByZone(false);}} placeholder="Obligatorio. Ejemplo: 2H01H02" />
            <small>Zona normalizada: {normalizedZone || '—'}</small>
          </label>
        </div>

        <label className="inline-check">
          <input type="checkbox" checked={filterByZone} disabled={loading} onChange={(e) => {if(!e.target.checked){setFilterByZone(false);return;}if(!normalizedZone){setMessage("Ingresa primero la zona que deseas filtrar.");return;}setFilterByZone(window.confirm(`¿Deseas habilitar el filtro de zona ${normalizedZone}?\n\nSolo se importarán las filas de esa zona. Las demás quedarán excluidas. Verifica que la zona corresponda al archivo seleccionado.`));}} />
          <span>Importar solo ubicaciones cuya zona calculada sea <strong>{normalizedZone || 'la zona indicada'}</strong></span>
        </label>

        <div className="info-box soft">
          La zona se calcula automáticamente desde la ubicación. Ejemplo: <strong>2H01H0203</strong> pertenece a la zona <strong>2H01H02</strong>. El mapeo principal sigue la plantilla oficial: código, descripción, descripción en chino, UM, inventario total, ubicación, solicitante, almacén y lote (opcional).
        </div>

        <CampaignCutDate value={cutDate} onChange={setCutDate} disabled={loading}/>

        {import.meta.env.VITE_ENABLE_BLIND_COUNT === 'true' && <label className="inline-check campaign-blind-option">
          <input type="checkbox" checked={blindCount} onChange={e=>setBlindCount(e.target.checked&&window.confirm("¿Deseas activar el conteo ciego para esta campaña?\n\nLos contadores no verán las cantidades del sistema ni las diferencias durante el conteo. Podrán registrar las cantidades físicas observadas. Los administradores conservarán su vista normal."))} disabled={loading}/>
          <span>Conteo ciego (opcional)<small className="admin-check-help">Oculta cantidades y diferencias en la pantalla de conteo para los contadores. No restringe el acceso a otros módulos ni a la base local.</small></span>
        </label>}

        <label className="upload-box">
          <FileSpreadsheet size={28} />
          <strong>Seleccionar archivo Excel/CSV</strong>
          <span>Formatos soportados: .xlsx, .xls, .csv</span>
          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} />
        </label>

        {fileInfo && (
          <div className="mapping-card">
            <div className="section-title compact">
              <div>
                <h3>Mapeo de columnas</h3>
                <p>{fileInfo.fileName} · {formatNumber(fileInfo.rows.length)} líneas · Hoja: {fileInfo.sheetName}</p>
              </div>
            </div>
            <div className="mapping-grid four-cols">
              {mappingFields.map((field) => (
                <FieldSelector key={field.key} field={field} mapping={mapping} setMapping={setMapping} columns={fileInfo.columns} />
              ))}
            </div>
            <details className="assignment-panel technical-mapping">
              <summary>Ajustes técnicos de importación</summary>
              <p className="muted-text">Normalmente no tienes que modificar estos campos.</p>
              <div className="mapping-grid three-cols">
                {technicalFields.map((field) => (
                  <FieldSelector key={field.key} field={field} mapping={mapping} setMapping={setMapping} columns={fileInfo.columns} />
                ))}
              </div>
            </details>
            <button className="primary-button" disabled={loading||(periodLookupEnabled&&(!periodsVerified||!periodId))} onClick={importCampaign}>
              Crear campaña con este archivo
            </button>
          </div>
        )}

        {message && <div className="info-box">{message}</div>}
      </section>

      <section className="panel-card wide-card">
        <div className="section-title">
          <div>
            <h2>Campañas creadas</h2>
            <p>Desde aquí puedes revisar conciliación y asignar ubicaciones a cada contador y grupo.</p>
          </div>
          <div className="button-row">
            <button className="secondary-button" onClick={refresh} disabled={syncingRemote}><RefreshCw size={16} /> {syncingRemote ? 'Actualizando...' : 'Actualizar'}</button>
          </div>
        </div>

        <div className="campaign-admin-list">
          {visibleCampaigns.map((campaign) => (
            <article key={campaign.id} className="campaign-card admin-campaign-card">
              <div className="campaign-card-head">
                <div>
                  <span className="status-pill active">{campaign.status}</span>
                  <h3>{campaign.name}</h3>
                  <p>{campaign.warehouse} · Zona {campaign.zone}</p>
                </div>
                <div className="button-row compact-actions">
                  <button className="secondary-button" onClick={() => onOpenReconciliation(campaign.id)}>
                    Ver conciliación
                  </button>
                  <button className="danger-button subtle-danger" onClick={() => handleDeleteCampaign(campaign)} disabled={loading}>
                    <Trash2 size={16} /> Eliminar
                  </button>
                </div>
              </div>
              <div className="metrics-row">
                <span><strong>{campaign.locations.length}</strong> ubicaciones</span>
                <span><strong>{campaign.locations.filter((location) => location.assigned_to).length}</strong> asignadas</span>
                <span><strong>{new Date(campaign.cut_date || campaign.created_at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</strong> fecha de corte</span>
              </div>

              <ReopenHistoryPanel campaignId={campaign.id} revision={reopenRevision[campaign.id]||0}/>
              <details className="assignment-panel">
                <summary><UsersRound size={16} aria-hidden="true" /> <span>Asignación de ubicaciones por contador y grupo</span></summary>

                {reopenTarget?.campaign_id===campaign.id && <form className="bulk-assignment-card" onSubmit={confirmReopen}>
                  <h4>Autorizar reapertura de ubicación</h4>
                  <p><strong>{reopenTarget.location}</strong> · {reopenTarget.warehouse} · {reopenTarget.assigned_group||'Sin grupo'}</p>
                  <p className="muted-text">Los conteos existentes se conservarán. El servidor registrará tu identidad, la fecha, la hora y el motivo. Coordina con el grupo y confirma que sus dispositivos no tengan envíos pendientes.</p>
                  <label>Motivo de reapertura (obligatorio)
                    <textarea autoFocus required minLength={5} maxLength={500} rows={3} value={reopenReason} disabled={reopenBusy} onChange={e=>setReopenReason(e.target.value)} placeholder="Ej.: Error de digitación en la cantidad física"/>
                  </label>
                  {reopenError && <div className="info-box" role="alert">{reopenError}</div>}
                  <div className="button-row">
                    <button type="submit" className="primary-button" disabled={reopenBusy||reopenReason.trim().length<5}>{reopenBusy?'Autorizando...':'Confirmar reapertura'}</button>
                    <button type="button" className="secondary-button" disabled={reopenBusy} onClick={()=>{setReopenTarget(null);setReopenReason('');setReopenError('');}}>Cancelar</button>
                  </div>
                </form>}

                <div className="bulk-assignment-card">
                  <div>
                    <h4>Asignación masiva por rango</h4>
                    <p className="muted-text">Selecciona desde qué ubicación hasta qué ubicación quieres aplicar el mismo grupo y/o contador. La app guarda todo el rango de una sola vez.</p>
                  </div>
                  <div className="bulk-assignment-grid">
                    <label>
                      Desde ubicación
                      <select
                        value={getBulkAssignment(campaign.id).from}
                        onChange={(e) => setBulkAssignmentField(campaign.id, 'from', e.target.value)}
                      >
                        <option value="">Seleccionar inicio</option>
                        {campaign.locations.map((location) => <option key={`from-${location.id}`} value={location.location}>{location.location}</option>)}
                      </select>
                    </label>
                    <label>
                      Hasta ubicación
                      <select
                        value={getBulkAssignment(campaign.id).to}
                        onChange={(e) => setBulkAssignmentField(campaign.id, 'to', e.target.value)}
                      >
                        <option value="">Seleccionar final</option>
                        {campaign.locations.map((location) => <option key={`to-${location.id}`} value={location.location}>{location.location}</option>)}
                      </select>
                    </label>
                    <label>
                      Grupo
                      <select
                        value={getBulkAssignment(campaign.id).assigned_group}
                        onChange={(e) => setBulkAssignmentField(campaign.id, 'assigned_group', e.target.value)}
                      >
                        <option value="">No cambiar grupo</option>
                        <option value="__clear__">Quitar grupo</option>
                        {GROUPS.map((group) => <option key={group} value={group}>{group.replace('grupo','Grupo ')}</option>)}
                      </select>
                    </label>
                    <label>
                      Contador
                      <select
                        value={getBulkAssignment(campaign.id).assigned_to}
                        onChange={(e) => setBulkAssignmentField(campaign.id, 'assigned_to', e.target.value)}
                      >
                        <option value="">No cambiar contador</option>
                        <option value="__clear__">Quitar contador</option>
                        {counters.map((counter) => (
                          <option key={counter.id} value={counter.email}>{counter.name} · {counter.email}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="primary-button bulk-apply-button"
                      onClick={() => applyBulkAssignment(campaign)}
                      disabled={savingBulkId === campaign.id}
                    >
                      {savingBulkId === campaign.id ? 'Aplicando...' : 'Aplicar rango'}
                    </button>
                  </div>
                  <small className="muted-text">
                    Ubicaciones afectadas con el rango actual: {locationsInRange(campaign.locations, getBulkAssignment(campaign.id).from, getBulkAssignment(campaign.id).to).length}
                  </small>
                </div>

                <div className="responsive-table compact-table admin-assignment-table">
                  <table role="table" aria-label={`Asignación de ubicaciones: ${campaign.name}`}>
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader" scope="col">Ubicación</th>
                        <th role="columnheader" scope="col">Estado</th>
                        <th role="columnheader" scope="col">Grupo</th>
                        <th role="columnheader" scope="col">Contador asignado</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {campaign.locations.map((location) => (
                        <tr role="row" key={location.id}>
                          <td role="cell" className="assignment-location"><strong>{location.location}</strong></td>
                          <td role="cell" className="assignment-status"><div className="assignment-status-actions"><span className={`status-pill ${location.status}`}>{statusLabel(location.status)}</span>{location.status === "finalizada" && <button type="button" className="secondary-button" aria-label={`Reabrir ${location.location}`} disabled={reopenBusy} onClick={() => beginReopen(location)}>Reabrir</button>}</div></td>
                          <td role="cell" className="assignment-group">
                            <label><span className="assignment-field-caption">Grupo</span><select aria-label={`Grupo de ${location.location}`} value={location.assigned_group || ''} onChange={(e) => assignLocation(location.id, { assigned_group: e.target.value || null })}>
                              <option value="">Sin grupo</option>
                              {GROUPS.map((group) => <option key={group} value={group}>{group.replace('grupo','Grupo ')}</option>)}
                            </select></label>
                          </td>
                          <td role="cell" className="assignment-counter">
                            <label><span className="assignment-field-caption">Contador asignado</span><select aria-label={`Contador de ${location.location}`} value={location.assigned_to || ''} onChange={(e) => assignLocation(location.id, { assigned_to: e.target.value || null })}>
                              <option value="">Sin asignar</option>
                              {counters.map((counter) => (
                                <option key={counter.id} value={counter.email}>{counter.name} · {counter.email}</option>
                              ))}
                            </select></label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </article>
          ))}
          {!visibleCampaigns.length && <div className="empty-state">{periodLookupEnabled&&!periodId?'Selecciona un inventario activo para consultar sus campañas.':'Aún no hay campañas cargadas en este inventario.'}</div>}
        </div>
      </section>
    </div>
  );
}
