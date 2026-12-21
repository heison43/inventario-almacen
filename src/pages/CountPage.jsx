import { ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, Download, Plus, Search, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import QuickCountCard from '../components/QuickCountCard.jsx';
import { nextQuickCountId } from '../lib/quickCount.js';
import MaterialQrScanner from '../components/MaterialQrScanner.jsx';
import { matchMaterialQr } from '../lib/materialQr.js';
import PhotoEvidencePanel from '../components/PhotoEvidencePanel.jsx';
import { shouldHideSystemQuantities,visibleCountStatus } from '../lib/blindCount.js';
import { lookupMaterialSuggestions } from '../lib/materialSuggestions.js';
import {
  buildGroupCountId,
  readLocationCountBundle,
  deleteFoundItem,
  saveFoundItem,
  patchFoundItem,
  updateGroupCount,
  finalizeLocationLocally
} from '../lib/db.js';
import { exportLocalBackup } from '../lib/reconciliation.js';
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import { pullLocationFromSupabase } from '../lib/remoteSync.js';
import {campaignInActivePeriod} from '../lib/inventoryPeriodRules.js';
import { formatNumber, getStatusFromDifference, statusLabel } from '../lib/utils.js';
import {useCountTeam,countTeamEnabled} from '../lib/useCountTeam.js';
import {rebindCountTeam,bogotaDate,countTeamLabel} from '../lib/countTeamRules.js';
import { assertCountAssignment } from '../lib/groupScope.js';
import { parsePhysicalQuantity, locationIsClosed } from '../lib/countIntegrity.js';

const MATERIAL_CONDITIONS = [
  { value: 'buen_estado', label: 'Buen estado' },
  { value: 'mal_estado', label: 'Mal estado' },
  { value: 'vencido', label: 'Vencido' },
  { value: 'averiado', label: 'Averiado' },
  { value: 'oxidado', label: 'Oxidado' },
  { value: 'sin_identificar', label: 'Sin identificar' },
  { value: 'otro', label: 'Otro' }
];

function conditionLabel(value) {
  return MATERIAL_CONDITIONS.find((item) => item.value === value)?.label || 'Buen estado';
}

function groupSnapshotRows(snapshots, groupCounts, foundItems) {
  const countMap = new Map(groupCounts.map((count) => [count.id, count]));
  const groupMap = new Map();

  for (const item of snapshots) {
    const key = buildGroupCountId({
      campaign_id: item.campaign_id,
      location_id: item.location_id,
      warehouse: item.warehouse,
      zone: item.zone,
      location: item.location,
      material_code: item.material_code,
      unit: item.unit
    });

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        id: key,
        campaign_id: item.campaign_id,
        location_id: item.location_id,
        warehouse: item.warehouse,
        zone: item.zone,
        location: item.location,
        material_code: item.material_code,
        material_name: item.material_name,
        material_name_cn: item.material_name_cn || '',
        unit: item.unit,
        department: item.department || '',
        system_qty: 0,
        raw_lines: 0,
        lots: [],
        is_found: false,
        count: countMap.get(key) || null
      });
    }

    const group = groupMap.get(key);
    group.system_qty += Number(item.system_qty || 0);
    group.raw_lines += Number(item.raw_lines || 1);
    group.lots.push({ batch: item.batch || 'S/L', system_qty: Number(item.system_qty || 0), raw_lines: item.raw_lines || 1 });
  }

  const groups = Array.from(groupMap.values()).map((group) => ({
    ...group,
    lots: group.lots.sort((a, b) => String(a.batch).localeCompare(String(b.batch)))
  }));

  const foundGroups = foundItems.map((item) => ({
    id: item.id,
    campaign_id: item.campaign_id,
    location_id: item.location_id,
    warehouse: item.warehouse,
    zone: item.zone,
    location: item.location,
    material_code: item.material_code,
    material_name: item.material_name || 'Material no inventariado',
    material_name_cn: item.material_name_cn || '',
    unit: item.unit || '',
    department: '',
    system_qty: 0,
    raw_lines: 0,
    lots: [{ batch: item.batch || 'S/L', system_qty: 0, raw_lines: 0 }],
    is_found: true,
    found_record: item,
    count: {
      physical_qty: item.physical_qty,
      status: 'encontrado',
      counted_by: item.registered_by,
      counted_at: item.created_at,
      material_condition: item.material_condition || 'buen_estado',
      condition_qty: item.condition_qty ?? 0,
      comment: item.comment || ''
    }
  }));

  return [...groups, ...foundGroups].sort((a, b) => `${a.material_code}-${a.material_name}`.localeCompare(`${b.material_code}-${b.material_name}`));
}

export default function CountPage({ user, campaignId, locationId, selectedGroup, onBack, navigationGuard, offlineResumed=false,periodId,activePeriods=[] }) {
  const assignmentScope={user,group:selectedGroup};
  const [campaign, setCampaign] = useState(null);
  const [location, setLocation] = useState(null);
  const [loadingLocation,setLoadingLocation]=useState(true);
  const [loadError,setLoadError]=useState('');
  const loadRequest=useRef(0);
  const [snapshotRows, setSnapshotRows] = useState([]);
  const [groupCounts, setGroupCounts] = useState([]);
  const [foundItems, setFoundItems] = useState([]);
  const [query, setQuery] = useState('');
  const [countMode, setCountMode] = useState('table');
  const [quickDirty, setQuickDirty] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickReset, setQuickReset] = useState(0);
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  function markQuickDirty(value) { dirtyRef.current=value;setQuickDirty(value); }
  function markQuickBusy(value) { busyRef.current=value;setQuickBusy(value); }
  function allowQuickNavigation() {
    if (busyRef.current) return false;
    if (dirtyRef.current && !window.confirm('Hay cambios sin guardar en la tarjeta. ¿Descartarlos y continuar?')) return false;
    if (dirtyRef.current) setQuickReset(value=>value+1);
    markQuickDirty(false);
    return true;
  }
  useEffect(()=>{
    const warn = event => { if (dirtyRef.current || busyRef.current) { event.preventDefault();event.returnValue=''; } };
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  useEffect(()=>{
    if(!navigationGuard)return;
    const guard={allowNavigation:allowQuickNavigation,hasDraft:()=>dirtyRef.current||busyRef.current};
    navigationGuard.current=guard;
    return()=>{if(navigationGuard.current===guard)navigationGuard.current=null;};
  },[navigationGuard]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedLabel, setScannedLabel] = useState(null);
  const [countFilter, setCountFilter] = useState('todos');
  const [message, setMessage] = useState('');
  const [showFoundForm, setShowFoundForm] = useState(false);
  const [catalogResult,setCatalogResult]=useState(null);
  const [catalogBusy,setCatalogBusy]=useState(false);
  const catalogRequest=useRef(0);
  const [expanded, setExpanded] = useState({});
  const [selectedRowId, setSelectedRowId] = useState('');
  const [foundForm, setFoundForm] = useState({
    material_code: '',
    material_name: '',
    material_name_cn: '',
    unit: '',
    batch: '',
    physical_qty: '',
    material_condition: 'buen_estado',
    condition_qty: '',
    comment: ''
  });

  useEffect(() => {
    setScannerOpen(false);setScannedLabel(null);setQuery('');setCountFilter('todos');load();
    return()=>{loadRequest.current++;};
  },[campaignId,locationId]);

  async function load() {
    const request=++loadRequest.current;
    setLoadingLocation(true);setLoadError('');
    try {
      let data=await readLocationCountBundle(campaignId,locationId);
      if(request!==loadRequest.current)return;
      if(periodId!==undefined&&data.campaign.inventory_period!==periodId)throw Error('La ubicación no corresponde al inventario seleccionado.');
      assertCountAssignment(data.location,assignmentScope);
      const discovered=data.location.created_from_physical||String(locationId).startsWith('loc_found_');
      if(!data.snapshot.length&&!discovered&&!offlineResumed&&isSupabaseConfigured&&navigator.onLine){
        const pulled=await pullLocationFromSupabase(locationId);
        if(request!==loadRequest.current)return;
        if(!pulled.ok)throw new Error('No se pudo descargar la base: '+pulled.message);
        data=await readLocationCountBundle(campaignId,locationId);
      }
      if(request!==loadRequest.current)return;
      assertCountAssignment(data.location,assignmentScope);
      if(!data.snapshot.length&&!discovered)throw new Error('La base de esta ubicación no está descargada. Conecta el equipo y sincroniza antes de contar.');
      if(request!==loadRequest.current)return;
      setCampaign(data.campaign);setLocation(data.location);setSnapshotRows(data.snapshot);setGroupCounts(data.counts);setFoundItems(data.found);
    }catch(error){
      if(request===loadRequest.current)setLoadError(error.message);
    }finally{
      if(request===loadRequest.current)setLoadingLocation(false);
    }
  }

  const periodBlocked=periodId!==undefined&&!campaignInActivePeriod(campaign,periodId,activePeriods);
  const closed = locationIsClosed(location)||periodBlocked;
  const team=useCountTeam(user,location,closed);
  const teamBlocked=team.enabled&&!team.ready;
  const blind=shouldHideSystemQuantities(campaign,user);
  const groupedRows = useMemo(() => groupSnapshotRows(snapshotRows, groupCounts, foundItems), [snapshotRows, groupCounts, foundItems]);

  const scanResult = useMemo(() => scannedLabel ? matchMaterialQr(scannedLabel, location?.location, groupedRows) : null, [scannedLabel, location, groupedRows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupedRows.filter((item) => {
      if (scannedLabel) return String(item.material_code).trim() === scannedLabel.materialCode;
      const status = item.is_found ? 'encontrado' : getStatusFromDifference(item.count?.physical_qty, item.system_qty);
      if (countFilter === 'pendientes' && status !== 'pendiente') return false;
      if (countFilter === 'contados' && status === 'pendiente') return false;
      if (!blind && countFilter === 'diferencias' && !['faltante', 'sobrante', 'encontrado'].includes(status)) return false;
      if (countFilter === 'novedades' && (!item.count || ((item.count.material_condition || 'buen_estado') === 'buen_estado' && !item.count.comment))) return false;
      return !q || [item.material_code, item.material_name, item.material_name_cn, item.unit, item.location, item.count?.comment, ...item.lots.map((lot) => lot.batch)]
        .join(' ').toLowerCase().includes(q);
    });
  }, [groupedRows, query, scannedLabel, countFilter, blind]);

  const quickIndex = Math.max(0, filtered.findIndex(row=>row.id===selectedRowId));
  const quickItem = filtered[quickIndex];
  function selectQuick(id) { if (allowQuickNavigation()) setSelectedRowId(id); }
  async function saveQuick(item,patch) {
    const ok = item.is_found ? await updateFoundItem(item,patch) : await saveGroupChange(item,patch);
    if(ok) setMessage('Material '+item.material_code+' guardado localmente.');
    return ok;
  }
  function advanceQuick() {
    // Si el filtro es pendientes, el registro guardado saldrá de la lista.
    // Un QR identifica solo un material: limpiar el escaneo tras guardar para seguir contando.
    const candidates = scannedLabel ? groupedRows : filtered;
    setSelectedRowId(nextQuickCountId(candidates,quickItem?.id));
    if (scannedLabel) { setScannedLabel(null);setQuery(''); }
  }

  function handleQrRead(label) {
    setScannerOpen(false);
    setShowFoundForm(false);
    setScannedLabel(label);
    setQuery(label.materialCode);
    setCountFilter('todos');
    const result = matchMaterialQr(label, location?.location, groupedRows);
    setSelectedRowId(result.matches.length === 1 ? result.matches[0].id : '');
  }

  function prepareFoundFromQr() {
    if (closed || !scannedLabel || scanResult?.matches.length) return;
    setFoundForm({
      material_code: scannedLabel.materialCode,
      material_name: '',
      material_name_cn: '',
      unit: '',
      batch: scannedLabel.batch,
      physical_qty: '',
      material_condition: 'buen_estado',
      condition_qty: '',
      comment: scannedLabel.location && scanResult?.locationMismatch ? 'Ubicación indicada en etiqueta: ' + scannedLabel.location : ''
    });
    setShowFoundForm(true);
  }

  const stats = useMemo(() => {
    return groupedRows.reduce((acc, item) => {
      const qty = item.count?.physical_qty;
      const status = item.is_found ? 'encontrado' : getStatusFromDifference(qty, item.system_qty);
      acc.total += 1;
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, { total: 0, ok: 0, faltante: 0, sobrante: 0, pendiente: 0, encontrado: 0 });
  }, [groupedRows]);

  async function saveGroupChange(item, changes) {
    if (closed || item.is_found || teamBlocked) return false;
    try {
      const now=new Date();
      const patch = { ...changes, counted_by: user.email, counted_at: now.toISOString() };
      if ('physical_qty' in changes) patch.physical_qty = parsePhysicalQuantity(changes.physical_qty);
      if(countTeamEnabled)patch.count_team='physical_qty' in changes?(patch.physical_qty===null?null:team.capture(now)):rebindCountTeam(item.count?.count_team,now);
      if ('condition_qty' in changes) patch.condition_qty = parsePhysicalQuantity(changes.condition_qty) ?? 0;
      const updated = await updateGroupCount(item, patch, assignmentScope);
      setGroupCounts(current => current.some(row => row.id === updated.id)
        ? current.map(row => row.id === updated.id ? updated : row) : [...current, updated]);
      return true;
    } catch (error) { setMessage('No se guardó el conteo: ' + error.message); return false; }
  }

  useEffect(()=>{
    catalogRequest.current++;setCatalogResult(null);setCatalogBusy(false);
    if(!showFoundForm||closed||!foundForm.material_code.trim())return;
    setCatalogBusy(true);
    const timer=setTimeout(()=>suggestFoundMaterial(),650);
    return()=>{clearTimeout(timer);catalogRequest.current++;};
  },[foundForm.material_code,showFoundForm,campaignId,locationId,closed]);

  async function suggestFoundMaterial(){
    const code=foundForm.material_code.trim();
    if(!code||closed)return;
    const request=++catalogRequest.current;
    setCatalogBusy(true);setCatalogResult(null);
    try{
      const result=await lookupMaterialSuggestions(code,user,{online:!offlineResumed});
      if(request===catalogRequest.current){
       setCatalogResult({...result,code});
       if(result.suggestions.length===1){const s=result.suggestions[0];setFoundForm(current=>current.material_code.trim()!==code?current:({...current,material_name:current.material_name||s.name,material_name_cn:current.material_name_cn||s.chinese,unit:current.unit||s.unit,reference_unit_price:(!current.unit||current.unit===s.unit)?s.price??null:null}));}
      }
    }catch(error){
      if(request===catalogRequest.current)setCatalogResult({code,suggestions:[],partial:true});
    }finally{if(request===catalogRequest.current)setCatalogBusy(false);}
  }

  function applyMaterialSuggestion(suggestion){
    if(!catalogResult||catalogResult.code!==foundForm.material_code.trim())return;
    setFoundForm(current=>({...current,
      material_name:suggestion.name,
      material_name_cn:suggestion.chinese,
      unit:suggestion.unit,
      reference_unit_price:suggestion.price??null
    }));
  }

  async function addFoundItem(event) {
    event.preventDefault();
    if (closed || loadingLocation || catalogBusy || teamBlocked) return;
    if (!foundForm.material_code.trim() || foundForm.physical_qty === '') {
      setMessage('Para agregar un código nuevo debes ingresar mínimo código y cantidad física.');
      return;
    }

    let physical, affected;
    try {
      physical = parsePhysicalQuantity(foundForm.physical_qty);
      affected = parsePhysicalQuantity(foundForm.condition_qty) ?? 0;
      if (affected > physical) throw new Error('La cantidad afectada no puede superar la cantidad física.');
    } catch (error) { setMessage(error.message); return; }

    try {
    const saved = await saveFoundItem({
      campaign_id: campaignId,
      location_id: locationId,
      warehouse: location.warehouse,
      zone: location.zone,
      location: location.location,
      material_code: foundForm.material_code.trim(),
      material_name: foundForm.material_name.trim() || 'Material no inventariado',
      material_name_cn: foundForm.material_name_cn.trim(),
      unit: foundForm.unit.trim(),
      reference_unit_price:foundForm.reference_unit_price??null,
      batch: foundForm.batch.trim() || 'S/L',
      physical_qty: physical,
      material_condition: foundForm.material_condition,
      condition_qty: affected,
      comment: foundForm.comment.trim(),
      registered_by: user.email,
      ...(countTeamEnabled?{count_team:team.capture(new Date())}:{})
    },assignmentScope);
    setFoundItems(rows=>rows.some(row=>row.id===saved.id)?rows.map(row=>row.id===saved.id?saved:row):[...rows,saved]);

    } catch (error) { setMessage('No se guardó el material: ' + error.message); return; }
    setFoundForm({ material_code: '', material_name: '', material_name_cn: '', unit: '', batch: '', physical_qty: '', material_condition: 'buen_estado', condition_qty: '', comment: '' });
    setShowFoundForm(false);
    setMessage('Código nuevo agregado con cantidad sistema 0. Quedará como encontrado físico en conciliación.');
  }


  async function updateFoundItem(item, changes) {
    if (closed || !item.is_found || !item.found_record || teamBlocked) return false;
    try {
      const patch = { ...changes };
      if ('physical_qty' in changes) {patch.physical_qty = parsePhysicalQuantity(changes.physical_qty) ?? 0;if(countTeamEnabled)patch.count_team=team.capture(new Date());}
      if ('condition_qty' in changes) patch.condition_qty = parsePhysicalQuantity(changes.condition_qty) ?? 0;
      const updated = await patchFoundItem(item.id, patch, assignmentScope);
      setFoundItems(currentRows => currentRows.map(row => row.id === updated.id ? updated : row));
      return true;
    } catch (error) { setMessage('No se guardó el material: ' + error.message); return false; }
  }

  async function removeFoundItem(item) {
    if (closed || !item.is_found || !item.id) return;
    const ok = window.confirm(`¿Eliminar el código nuevo ${item.material_code}? Esta acción se sincronizará con Supabase.`);
    if (!ok) return;
    try { await deleteFoundItem(item.id,{scope:assignmentScope}); } catch (error) { setMessage(error.message); return; }
    setFoundItems((currentRows) => currentRows.filter((row) => row.id !== item.id));
    setMessage('Código nuevo eliminado. Recuerda sincronizar para aplicar el cambio en Supabase.');
  }

  async function finishLocation() {
    if (closed) return;
    try {
      const updated = await finalizeLocationLocally(locationId,assignmentScope);
      setLocation(updated);
      setShowFoundForm(false);
      setMessage('Ubicación finalizada localmente. Sincroniza para confirmar el cierre en el servidor.');
    } catch (error) { setMessage(error.message); }
  }

  function backup() {
    const rows = groupedRows.map((item) => ({
      Campaña: campaign?.name,
      Almacen: item.warehouse,
      Zona: item.zone,
      Ubicacion: item.location,
      Codigo: item.material_code,
      DescripcionArticulo: item.material_name,
      DescripcionChino: item.material_name_cn || '',
      UM: item.unit,
      Solicitante: item.department || '',
      Lotes: item.lots.map((lot) => `${lot.batch}: ${formatNumber(lot.system_qty)}`).join(' | '),
      CantidadFisica: item.count?.physical_qty ?? '',
      Diferencia: item.count?.physical_qty === null || item.count?.physical_qty === undefined ? '' : Number(item.count.physical_qty) - Number(item.system_qty || 0),
      Estado: item.is_found ? 'encontrado' : (item.count?.status || 'pendiente'),
      UsuarioConteo: item.count?.counted_by || '',
      GrupoConteo: countTeamLabel({count_team:item.is_found?item.found_record?.count_team:item.count?.count_team,assigned_group:location?.assigned_group}),
      EstadoFisico: conditionLabel(item.count?.material_condition || 'buen_estado'),
      CantidadEstadoFisico: item.count?.condition_qty ?? '',
      Comentario: item.count?.comment || ''
    }));
    exportLocalBackup(rows, `respaldo-${location?.location || 'ubicacion'}.xlsx`);
  }

  if (loadingLocation) return <div className="panel-card" role="status">Cargando base local de la ubicación...</div>;
  if (loadError || !campaign || !location) return <div className="panel-card">
    <p role="alert">{loadError||'No se encontró la ubicación.'}</p>
    <div className="button-row"><button type="button" className="secondary-button" onClick={onBack}>Volver</button><button type="button" className="primary-button" onClick={load}>Reintentar</button></div>
  </div>;

  return (
    <section className="panel-card wide-card count-page">
      {periodBlocked&&<div role="alert" className="info-box warning-box">El inventario ya no está activo o no se pudo verificar. No se permiten nuevas modificaciones. Los conteos guardados se conservan en este dispositivo.</div>}
      <div className="section-title">
        <div>
          <button className="text-button" onClick={()=>{if(allowQuickNavigation()) onBack();}}><ArrowLeft size={16} /> Volver</button>
          <h2>{location.location}</h2>
          <p>{campaign.name} · {location.warehouse} · Zona {location.zone}{location.assigned_group ? ` · ${location.assigned_group}` : ''}</p>
        </div>
        <div className="button-row">
          <button className="secondary-button" disabled={closed||quickBusy||teamBlocked} onClick={() => {if(allowQuickNavigation()) setShowFoundForm(true);}}><Plus size={16} /> Agregar código nuevo</button>
          <button className="secondary-button" onClick={backup}><Download size={16} /> Respaldo local</button>
          <button className="primary-button" disabled={closed||quickBusy||quickDirty} onClick={finishLocation}><CheckCircle2 size={16} /> Finalizar ubicación</button>
        </div>
      </div>

      {team.enabled&&<div className="info-box count-team-panel" role="status">
        <strong>Equipo de conteo · {location.assigned_group}</strong>
        {team.busy?<p className="count-team-note">Verificando equipo del turno…</p>:<>
          {team.ready&&<><p className="count-team-note">{team.date} · Turno {team.shift==='dia'?'día':'noche'}</p>{team.snapshot?<p className="count-team-members">{team.snapshot.members.join(' · ')}</p>:<p className="count-team-note">Sin integrantes registrados por decisión expresa.</p>}
            <button type="button" className="secondary-button count-team-toggle" disabled={quickBusy||quickDirty} onClick={team.edit}>{team.editing?'Ocultar ajustes':'Cambiar turno / actualizar equipo'}</button></>}
          {(!team.ready||team.editing)&&<>
            {!team.ready&&<p className="count-team-note">Confirma el turno una vez por grupo. Los conteos conservarán sus integrantes.</p>}
            <div className="count-team-fields">
              <label>Fecha del turno<input type="date" max={bogotaDate()} value={team.date} disabled={quickBusy||quickDirty} onChange={e=>team.choose(e.target.value,team.shift)}/></label>
              <label>Turno<select value={team.shift} disabled={quickBusy||quickDirty} onChange={e=>team.choose(team.date,e.target.value)}><option value="">Seleccionar turno</option><option value="dia">Día</option><option value="noche">Noche</option></select></label>
              <button type="button" className="secondary-button" disabled={!team.shift||quickBusy||quickDirty} onClick={team.refresh}>Actualizar equipo</button>
            </div>
            {!team.ready&&team.shift&&!team.snapshot&&<button type="button" className="secondary-button count-team-toggle" disabled={quickBusy||quickDirty} onClick={team.skip}>Continuar sin integrantes</button>}
          </>}
          {team.message&&<small>{team.message}</small>}
        </>}
        {teamBlocked&&<p className="count-team-note"><strong>Confirma el equipo antes de registrar cantidades.</strong></p>}
      </div>}
      {closed && <div className="info-box" role="status">Ubicación finalizada: consulta en solo lectura. Si necesitas realizar una corrección, solicita al administrador la reapertura de esta ubicación.</div>}
      {blind&&<p className="info-box">Conteo ciego: registra lo observado físicamente. Las diferencias se revisan en conciliación.</p>}
      <div className="stats-grid six-cols">
        <Stat label="Total códigos" value={stats.total} />
        {blind ? <Stat label="Contados" value={stats.ok+stats.faltante+stats.sobrante}/> : <>
          <Stat label="OK" value={stats.ok} />
          <Stat label="Faltantes" value={stats.faltante} />
          <Stat label="Sobrantes" value={stats.sobrante} />
        </>}
        <Stat label="Pendientes" value={stats.pendiente} />
        <Stat label="Nuevos" value={stats.encontrado} />
      </div>

      <div className="search-box">
        <Search size={18} />
        <input placeholder="Buscar por código, nombre, UM, lote o comentario..." value={query} disabled={quickBusy} onChange={(e) => { if(allowQuickNavigation()){setScannedLabel(null); setQuery(e.target.value);} }} />
      </div>

      <div className="button-row count-mode-controls" style={{ flexWrap: 'wrap', marginBlock: 12 }}>
        <button type="button" className="primary-button" disabled={quickBusy} onClick={() => {if(allowQuickNavigation()) setScannerOpen(true);}}>Escanear QR</button>
        <button type="button" className={countMode==='quick'?'primary-button':'secondary-button'} disabled={quickBusy} aria-pressed={countMode==='quick'} onClick={()=>{if(allowQuickNavigation()){setCountMode('quick');setSelectedRowId(filtered.find(row=>row.count?.physical_qty==null)?.id || filtered[0]?.id || '');}}}>Conteo rápido</button>
        <button type="button" className={countMode==='table'?'primary-button':'secondary-button'} disabled={quickBusy} aria-pressed={countMode==='table'} onClick={()=>{if(allowQuickNavigation())setCountMode('table');}}>Tabla tradicional</button>
        <label>Mostrar
          <select value={countFilter} disabled={quickBusy} onChange={e => { if(allowQuickNavigation()){setScannedLabel(null); setQuery(''); setCountFilter(e.target.value);} }}>
            <option value="todos">Todos los materiales</option>
            <option value="pendientes">Pendientes</option>
            <option value="contados">Contados</option>
            {!blind&&<option value="diferencias">Diferencias</option>}
            <option value="novedades">Novedades físicas</option>
          </select>
        </label>
        <span aria-live="polite">{filtered.length} materiales visibles</span>
      </div>

      {scannerOpen && <MaterialQrScanner onRead={handleQrRead} onClose={() => setScannerOpen(false)} />}

      {scannedLabel && scanResult && (
        <div className="info-box" role="status">
          <strong>Material escaneado: {scannedLabel.materialCode}</strong>
          {scannedLabel.batch && <p>Lote de etiqueta: {scannedLabel.batch}</p>}
          {scanResult.locationMismatch && <p>Atención: la etiqueta indica {scannedLabel.location}, pero estás contando {location.location}. Verifica la ubicación física antes de registrar.</p>}
          {scanResult.batchMismatch && <p>El lote de la etiqueta no aparece en las líneas disponibles de este código. Verifica el lote; el conteo actual sigue agrupado por código y UM.</p>}
          {scanResult.matches.length > 1 && <p>Hay varias líneas para este código. Selecciona la correspondiente y verifica unidad o lote.</p>}
          {scanResult.matches.some(item => item.count?.physical_qty != null) && <p>Este código ya tiene cantidad registrada en al menos una línea. Verifica antes de modificarla.</p>}
          {!scanResult.matches.length && <p>El código no aparece en la base local de esta ubicación. Confirma que la base esté descargada antes de registrarlo como encontrado.</p>}
          <div className="button-row">
            {!closed && !teamBlocked && !scanResult.matches.length && (snapshotRows.length > 0 || String(locationId).startsWith('loc_found_')) && <button type="button" className="secondary-button" onClick={prepareFoundFromQr}>Preparar material encontrado</button>}
            <button type="button" className="secondary-button" disabled={quickBusy} onClick={() => { if(allowQuickNavigation()){setScannedLabel(null); setQuery('');} }}>Limpiar escaneo</button>
          </div>
        </div>
      )}

      {!closed && !teamBlocked && showFoundForm && (
        <form className="found-form" onSubmit={addFoundItem}>
          <div className="section-title compact">
            <div>
              <h3>Agregar código encontrado físicamente</h3>
              <p>Quedará con sistema 0 y diferencia igual a la cantidad física. El lote es opcional.</p>
            </div>
            <button className="icon-button" type="button" onClick={() => setShowFoundForm(false)}><X size={16} /></button>
          </div>
          <div className="form-grid four-cols">
            <label>
              Código *
              <input value={foundForm.material_code} onChange={(e) => setFoundForm((current) => ({ ...current, material_code: e.target.value, material_name:'',material_name_cn:'',unit:'',reference_unit_price:null }))} />
            </label>
            <label>
              Nombre material
              <input value={foundForm.material_name} onChange={(e) => setFoundForm((current) => ({ ...current, material_name: e.target.value }))} />
            </label>
            <label>
              Descripción en chino
              <input value={foundForm.material_name_cn} onChange={(e) => setFoundForm((current) => ({ ...current, material_name_cn: e.target.value }))} />
            </label>
            <label>
              UM
              <input value={foundForm.unit} onChange={(e) => setFoundForm((current) => ({ ...current, unit: e.target.value,reference_unit_price:null }))} placeholder="EA, ST, M3..." />
            </label>
            <label>
              Lote opcional
              <input value={foundForm.batch} onChange={(e) => setFoundForm((current) => ({ ...current, batch: e.target.value }))} placeholder="S/L si se deja vacío" />
            </label>
            <label>
              Cantidad física *
              <input type="number" step="0.001" value={foundForm.physical_qty} onChange={(e) => setFoundForm((current) => ({ ...current, physical_qty: e.target.value }))} />
            </label>
            <label>
              Estado físico
              <select value={foundForm.material_condition} onChange={(e) => setFoundForm((current) => ({ ...current, material_condition: e.target.value }))}>
                {MATERIAL_CONDITIONS.map((condition) => <option key={condition.value} value={condition.value}>{condition.label}</option>)}
              </select>
            </label>
            <label>
              Cantidad afectada
              <input type="number" step="0.001" value={foundForm.condition_qty} onChange={(e) => setFoundForm((current) => ({ ...current, condition_qty: e.target.value }))} placeholder="0 si todo está bien" />
            </label>
            <label>
              Comentario
              <input value={foundForm.comment} onChange={(e) => setFoundForm((current) => ({ ...current, comment: e.target.value }))} placeholder="Opcional" />
            </label>
          </div>
          <div className="found-form">
            <button type="button" className="secondary-button" disabled={catalogBusy||!foundForm.material_code.trim()} onClick={suggestFoundMaterial}>{catalogBusy?'Buscando en archivos locales…':'Buscar referencia por código'}</button>
            {catalogResult?.code===foundForm.material_code.trim()&&<>
              {catalogResult.partial&&<p>Alguna fuente no pudo consultarse. Se muestran las referencias disponibles.</p>}
              {!catalogResult.suggestions.length?<p>No hay coincidencias exactas en los archivos disponibles. Puedes completar los datos manualmente.</p>:<>
                <p>Una coincidencia se completa automáticamente. Si hay varias, selecciona la referencia adecuada y verifica descripción y unidad.</p>
                {catalogResult.suggestions.map((item,i)=><div key={i} className="info-box">
                  <strong>{item.name||'Sin descripción'}</strong><p>{item.chinese} · UM: {item.unit||'Sin UM'} · {item.source}{item.price!=null?' · Precio ref.: '+formatNumber(item.price):''}</p>
                  <button type="button" className="secondary-button" onClick={()=>applyMaterialSuggestion(item)}>Usar referencia</button>
                </div>)}
              </>}
              <small>Precio unitario de referencia: {foundForm.reference_unit_price==null?'No disponible':formatNumber(foundForm.reference_unit_price)}. No se copia existencia, lote ni ubicación.</small>
            </>}
          </div>
          <button className="primary-button" type="submit" disabled={catalogBusy}><Plus size={16} /> Guardar código nuevo</button>
        </form>
      )}

      {message && <div className="info-box">{message}</div>}

      {countMode==='quick' && !showFoundForm && !scannerOpen && (
        quickItem ? <>
          <label className="quick-material-selector">Seleccionar material
            <select disabled={quickBusy} value={quickItem.id} onChange={e=>selectQuick(e.target.value)}>
              {filtered.map(row=><option key={row.id} value={row.id}>{row.material_code} · {row.unit} · {row.material_name}</option>)}
            </select>
          </label>
          <QuickCountCard key={quickItem.id+':'+quickReset} item={quickItem} index={quickIndex} total={filtered.length} conditions={MATERIAL_CONDITIONS} closed={closed||teamBlocked} blind={blind}
            onSave={saveQuick} onAdvance={advanceQuick} onPrevious={()=>selectQuick(filtered[quickIndex-1]?.id)} onNext={()=>selectQuick(filtered[quickIndex+1]?.id)} onDirty={markQuickDirty} onBusy={markQuickBusy}/>
          {import.meta.env.VITE_ENABLE_PHOTO_EVIDENCE==='true'&&<PhotoEvidencePanel key={quickItem.id} user={user} item={quickItem} closed={closed} disabled={quickBusy}/>}
        </> : <div className="empty-state inline-empty">No hay materiales que coincidan con el filtro actual. Revisa los demás filtros o escanea un código.</div>
      )}
      {countMode==='table' && <div className="responsive-table">
        <table className="count-table">
          <thead>
            <tr>
              <th></th>
              <th>Código</th>
              <th>Descripción del Articulo</th>
              <th>Descripcion en Chino</th>
              <th>UM</th>
              <th>Solicitante</th>
              <th>Sistema total</th>
              <th>Físico</th>
              <th>Estado físico</th>
              <th>Cant. afectada</th>
              <th>Comentario</th>
              <th>Diferencia</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => {
              const physical = item.count?.physical_qty;
              const diff = physical === null || physical === undefined || physical === '' ? '' : Number(physical) - Number(item.system_qty);
              const status = item.is_found ? 'encontrado' : getStatusFromDifference(physical, item.system_qty);
              const isOpen = Boolean(expanded[item.id]);
              return (
                <Fragment key={item.id}>
                  <tr className={selectedRowId === item.id ? 'selected-row' : ''} onClick={() => setSelectedRowId(item.id)}>
                    <td>
                      <button className="icon-button detail-toggle" onClick={(event) => { event.stopPropagation(); setExpanded((current) => ({ ...current, [item.id]: !current[item.id] })); }} title="Ver detalle de lotes">
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </td>
                    <td><strong>{item.material_code}</strong></td>
                    <td>{item.material_name}</td>
                    <td>{item.material_name_cn || ''}</td>
                    <td>{item.unit}</td>
                    <td>{item.department || ''}</td>
                    <td>{blind?'Oculto':formatNumber(item.system_qty)}</td>
                    <td>
                      <input
                        className="qty-input" disabled={closed||teamBlocked}
                        type="number"
                        step="0.001"
                        value={physical ?? ''}
                        onClick={(event) => event.stopPropagation()}
                        onFocus={() => setSelectedRowId(item.id)}
                        onChange={(e) => item.is_found ? updateFoundItem(item, { physical_qty: e.target.value }) : saveGroupChange(item, { physical_qty: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        className="compact-select" disabled={closed||teamBlocked}
                        value={item.count?.material_condition || 'buen_estado'}
                        onClick={(event) => event.stopPropagation()}
                        onFocus={() => setSelectedRowId(item.id)}
                        onChange={(e) => item.is_found ? updateFoundItem(item, { material_condition: e.target.value }) : saveGroupChange(item, { material_condition: e.target.value })}
                      >
                        {MATERIAL_CONDITIONS.map((condition) => <option key={condition.value} value={condition.value}>{condition.label}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        className="small-number-input" disabled={closed||teamBlocked}
                        type="number"
                        step="0.001"
                        value={item.count?.condition_qty ?? ''}
                        onClick={(event) => event.stopPropagation()}
                        onFocus={() => setSelectedRowId(item.id)}
                        onChange={(e) => item.is_found ? updateFoundItem(item, { condition_qty: e.target.value }) : saveGroupChange(item, { condition_qty: e.target.value === '' ? 0 : Number(e.target.value) })}
                      />
                    </td>
                    <td>
                      <input
                        className="comment-input" disabled={closed||teamBlocked}
                        value={item.count?.comment || ''}
                        onClick={(event) => event.stopPropagation()}
                        onFocus={() => setSelectedRowId(item.id)}
                        onChange={(e) => item.is_found ? updateFoundItem(item, { comment: e.target.value }) : saveGroupChange(item, { comment: e.target.value })}
                        placeholder="Comentario"
                      />
                    </td>
                    <td>{blind?'Oculta':diff === '' ? '' : formatNumber(diff)}</td>
                    <td>{blind?<span>{statusLabel(visibleCountStatus(item))==='contado'?'Contado':statusLabel(visibleCountStatus(item))}</span>:<span className={`status-pill ${status}`}>{statusLabel(status)}</span>}</td>
                    <td>
                      {item.is_found ? (
                        <button className="danger-mini-button" type="button" disabled={closed||teamBlocked} onClick={(event) => { event.stopPropagation(); removeFoundItem(item); }}>
                          <Trash2 size={14} /> Borrar
                        </button>
                      ) : '—'}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="detail-row">
                      <td></td>
                      <td colSpan="13">
                        <div className="lot-detail">
                          <strong>Detalle por lote en esta ubicación</strong>
                          <div className="lot-chip-list">
                            {item.lots.map((lot) => (
                              <span key={`${item.id}-${lot.batch}`} className="lot-chip">
                                Lote: <strong>{lot.batch}</strong>{!blind&&<> · Sistema: <strong>{formatNumber(lot.system_qty)}</strong></>}
                              </span>
                            ))}
                          </div>
                          {import.meta.env.VITE_ENABLE_PHOTO_EVIDENCE==='true'&&<PhotoEvidencePanel user={user} item={item} closed={closed}/>}
                          {item.is_found && (
                            <div className="found-edit-grid" onClick={(event) => event.stopPropagation()}>
                              <label>Código<input disabled={closed||teamBlocked} value={item.found_record?.material_code || ''} onChange={(e) => updateFoundItem(item, { material_code: e.target.value.trim() })} /></label>
                              <label>Descripción<input disabled={closed||teamBlocked} value={item.found_record?.material_name || ''} onChange={(e) => updateFoundItem(item, { material_name: e.target.value })} /></label>
                              <label>Descripción en chino<input disabled={closed||teamBlocked} value={item.found_record?.material_name_cn || ''} onChange={(e) => updateFoundItem(item, { material_name_cn: e.target.value })} /></label>
                              <label>UM<input disabled={closed||teamBlocked} value={item.found_record?.unit || ''} onChange={(e) => updateFoundItem(item, { unit: e.target.value })} /></label>
                              <label>Lote<input disabled={closed||teamBlocked} value={item.found_record?.batch || 'S/L'} onChange={(e) => updateFoundItem(item, { batch: e.target.value || 'S/L' })} /></label>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!filtered.length && (
              <tr>
                <td colSpan="14">
                  <div className="empty-state inline-empty">
                    Esta ubicación no tiene materiales en sistema. Usa <strong>Agregar código nuevo</strong> para registrar los materiales encontrados físicamente.
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>}
    </section>
  );
}

function Stat({ label, value }) {
  return <div className="stat-card"><span>{label}</span><strong>{formatNumber(value)}</strong></div>;
}
