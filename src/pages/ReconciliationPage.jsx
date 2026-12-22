import {countTeamDescription} from '../lib/countTeamRules.js';
import { Camera, ChevronLeft, ChevronRight, Download, RefreshCw, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { listCampaigns, listLocations } from '../lib/db.js';
import { buildReconciliation, buildReconciliationFromRows, exportReconciliationXlsx } from '../lib/reconciliation.js';
import {listHistoricalCampaigns,readHistoricalBundle,invalidateHistoricalCache} from '../lib/periodLookup.js';
import {indexHistoricalBundle} from '../lib/historicalReadRules.js';
import { findLocationDifferences } from '../lib/locationDifferences.js';
import { summarizeInventory } from '../lib/inventoryMetrics.js';
import { exportInventoryAnalysisXlsx } from '../lib/analysisExport.js';
import { formatNumber, statusLabel } from '../lib/utils.js';
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import { pullFromSupabase } from '../lib/remoteSync.js';

import {photoRemoteEnabled,listEvidenceForReconciliation} from '../lib/photoRemote.js';
import {evidenceLinkKey} from '../lib/photoRemoteRules.js';
import EvidenceViewer from '../components/EvidenceViewer.jsx';

const DEFAULT_PAGE_SIZE = 50;

export default function ReconciliationPage({ selectedCampaignId,user,periodId,historical=false }) {
  const [campaigns, setCampaigns] = useState([]);
  const [campaignMode, setCampaignMode] = useState(selectedCampaignId||historical ? 'selected' : 'all');
  const [selectedCampaignIds, setSelectedCampaignIds] = useState(selectedCampaignId ? [selectedCampaignId] : []);
  const [rows, setRows] = useState([]);
  const [loadedSelection,setLoadedSelection]=useState(null);
  const reconciliationRequest=useRef(0);
  const [historyProgress,setHistoryProgress]=useState(null),[cacheInfo,setCacheInfo]=useState(null);
  const [summary, setSummary] = useState({});
  const [statusFilter, setStatusFilter] = useState('todos');
  const [locationFilter, setLocationFilter] = useState('todos');
  const [locations, setLocations] = useState([]);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [analysisOpen,setAnalysisOpen]=useState(false);
  const [analysisPage,setAnalysisPage]=useState(1);

  useEffect(() => { loadCampaigns(); }, []);

  useEffect(() => {
    if (selectedCampaignId) {
      setCampaignMode('selected');
      setSelectedCampaignIds([selectedCampaignId]);
    }
  }, [selectedCampaignId]);

  const activeCampaignIds = useMemo(() => {
    if (campaignMode === 'all') return campaigns.map((campaign) => campaign.id);
    return selectedCampaignIds.filter(id=>campaigns.some(c=>c.id===id));
  }, [campaignMode, campaigns, selectedCampaignIds]);

  useEffect(() => {
    const controller=new AbortController();
    const timer=setTimeout(()=>loadReconciliation(activeCampaignIds,campaigns,controller.signal),historical?250:0);
    return ()=>{clearTimeout(timer);controller.abort();reconciliationRequest.current++;};
  }, [campaigns, activeCampaignIds.join('|')]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, locationFilter, deferredQuery, pageSize, activeCampaignIds.join('|')]);

  async function loadCampaigns() {
    setLoading(true);
    try {
      const campaignRows = historical?await listHistoricalCampaigns(user,periodId):await listCampaigns({periodId});
      setCampaigns(campaignRows);
      if (!historical&&!selectedCampaignId && !selectedCampaignIds.length) setCampaignMode('all');
    } catch (error) {
      setMessage(error?.message || 'No fue posible cargar las campañas locales.');
    } finally {
      setLoading(false);
    }
  }

  async function loadReconciliation(ids = activeCampaignIds, sourceCampaigns = campaigns,signal) {
    const request=++reconciliationRequest.current;
    const validIds = (ids || []).filter(Boolean);
    setLoadedSelection(null);setMessage('');setHistoryProgress(null);setCacheInfo(null);
    setRows([]);setSummary(emptySummary());setLocations([]);
    if (!validIds.length) {
      setRows([]);
      setSummary(emptySummary());
      setLocations([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const campaignMap = new Map(sourceCampaigns.map((campaign) => [campaign.id, campaign]));
      const results = [];

      const historicalBundle=historical?await readHistoricalBundle(user,periodId,validIds,{signal,onProgress:p=>{if(request===reconciliationRequest.current)setHistoryProgress(p);}}):null;
      const indexed=historicalBundle?indexHistoricalBundle(historicalBundle):null;
      if(request!==reconciliationRequest.current)return;
      // Se procesa campaña por campaña para evitar picos de memoria en celulares.
      for (const id of validIds) {
        if(request!==reconciliationRequest.current)return;
        const campaignLocations=historical?indexed.get(id).locations:await listLocations(id);
        const result=historical?buildReconciliationFromRows(indexed.get(id)):await buildReconciliation(id);
        const campaign = campaignMap.get(id);
        results.push({
          id,
          rows: result.rows.map((row) => ({
            ...row,
            campaign_id: id,
            campaign_name: campaign?.name || id,
            inventory_period: campaign?.inventory_period
          })),
          locations: campaignLocations
        });
      }

      const allRows = results.flatMap((result) => result.rows);
      const allLocations = results.flatMap((result) => result.locations);
      const uniqueLocations = Array.from(new Set(allLocations.map((location) => location.location))).sort();

      const nextSummary = allRows.reduce(
        (acc, row) => {
          acc.total += 1;
          acc[row.status] = (acc[row.status] || 0) + 1;
          return acc;
        },
        emptySummary()
      );

      if(request!==reconciliationRequest.current)return;
      setCacheInfo(historicalBundle?.cacheInfo||null);
      setRows(allRows);
      setLoadedSelection(validIds.join('|'));
      setSummary(nextSummary);
      setLocations(uniqueLocations);
      setLocationFilter('todos');
      setCurrentPage(1);
    } catch (error) {
      if(request===reconciliationRequest.current)setMessage(error?.message || 'No fue posible construir la conciliación local.');
    } finally {
      if(request===reconciliationRequest.current)setLoading(false);
    }
  }

  async function refreshFromSupabase() {
    if(historical){setRefreshing(true);setMessage('');try{await invalidateHistoricalCache(user,periodId);await loadCampaigns();}catch(error){setMessage('No se pudo actualizar el histórico: '+error.message);}finally{setRefreshing(false);}return;}
    if (!isSupabaseConfigured) {
      setMessage('Supabase no está configurado. Se conserva la información local disponible.');
      return;
    }

    setRefreshing(true);
    setMessage('Actualizando la base local desde Supabase...');
    try {
      const pulled = await pullFromSupabase(user);
      if (!pulled.ok) {
        setMessage(`Aviso Supabase: ${pulled.message}`);
        return;
      }

      const campaignRows = await listCampaigns({periodId});
      setCampaigns(campaignRows);
      // El cambio de campañas dispara una sola reconstrucción local mediante el efecto.
      setMessage('Base local actualizada correctamente.');
    } catch (error) {
      setMessage(error?.message || 'No fue posible actualizar la base local.');
    } finally {
      setRefreshing(false);
    }
  }

  function toggleCampaign(campaignId) {
    setSelectedCampaignIds((current) => {
      if (current.includes(campaignId)) return current.filter((id) => id !== campaignId);
      return [...current, campaignId];
    });
  }

  function selectCurrentCampaigns(ids) {
    setCampaignMode('selected');
    setSelectedCampaignIds(ids);
  }

  const selectionReady=loadedSelection===activeCampaignIds.join('|')&&!loading&&!refreshing;
  const filteredRows = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return rows.filter((row) => {
      const statusOk = statusFilter === 'todos' || row.status === statusFilter;
      const locationOk = locationFilter === 'todos' || row.location === locationFilter;
      const queryOk = !q || [
        row.campaign_name,
        row.material_code,
        row.material_name,
        row.material_name_cn,
        row.location,
        row.warehouse,
        row.zone,
        row.department
      ].join(' ').toLowerCase().includes(q);
      return statusOk && locationOk && queryOk;
    });
  }, [rows, statusFilter, locationFilter, deferredQuery]);

  const [metricsOpen,setMetricsOpen]=useState(false);
  const metrics=useMemo(()=>metricsOpen?summarizeInventory(rows):null,[rows,metricsOpen]);
  const pct=value=>value===null?'Sin conteos':new Intl.NumberFormat('es-CO',{maximumFractionDigits:1}).format(value)+' %';
  const locationDifferences=useMemo(()=>analysisOpen?findLocationDifferences(rows):[],[rows,analysisOpen]);
  const analysisPageCount=Math.max(1,Math.ceil(locationDifferences.length/25));
  const safeAnalysisPage=Math.min(analysisPage,analysisPageCount);
  useEffect(()=>setAnalysisPage(1),[rows]);
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, pageCount);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const evidenceEnabled=photoRemoteEnabled&&user?.role==='admin';
  const [exportingExcel,setExportingExcel]=useState(false);
  const exportLock=useRef(false);

  async function exportExcelWithEvidence(){
    if(exportLock.current||!selectionReady||!filteredRows.length)return;
    exportLock.current=true;setExportingExcel(true);
    const exportRows=filteredRows;
    let index=null,warning='';
    try{
      if(evidenceEnabled){
        setMessage('Consultando evidencias de todos los registros filtrados para exportar Excel...');
        try{index=await listEvidenceForReconciliation(user,exportRows);}
        catch(error){warning='No se pudieron consultar todas las evidencias: '+error.message;}
      }else warning='La consulta de evidencias no está disponible para esta sesión.';
      exportReconciliationXlsx(exportRows,periodId?'conciliacion-'+periodId+'.xlsx':undefined,index);
      setMessage(warning? 'Excel exportado. '+warning+' Se marcaron como No verificada, no como No.':'Excel exportado. La columna Evidencia fotográfica indica si existe un registro asociado en el servidor; no verifica los archivos de imagen ni las fotos aún pendientes de envío.');
    }catch(error){setMessage('No se pudo exportar Excel: '+error.message);}
    finally{exportLock.current=false;setExportingExcel(false);}
  }
  const [evidenceIndex,setEvidenceIndex]=useState(null);
  const [evidenceError,setEvidenceError]=useState('');
  const [evidenceRefresh,setEvidenceRefresh]=useState(0);
  const [evidenceSelection,setEvidenceSelection]=useState(null);
  useEffect(()=>{
    let alive=true;
    setEvidenceIndex(null);setEvidenceError('');setEvidenceSelection(null);
    if(evidenceEnabled&&pageRows.length){
      listEvidenceForReconciliation(user,pageRows).then(map=>{if(alive)setEvidenceIndex(map);}).catch(error=>{if(alive)setEvidenceError(error.message);});
    }
    return()=>{alive=false;};
  },[evidenceEnabled,user?.id,pageRows,evidenceRefresh]);
  useEffect(()=>{
    const refresh=()=>setEvidenceRefresh(v=>v+1);
    window.addEventListener('inventario-sync-completed',refresh);
    window.addEventListener('online',refresh);
    return()=>{window.removeEventListener('inventario-sync-completed',refresh);window.removeEventListener('online',refresh);};
  },[]);

  return (
    <section className="panel-card wide-card">
      <div className="section-title">
        <div>
          <h2>Conciliación de inventario</h2>
          <p>Comparativo por código totalizado en cada ubicación. La tabla se muestra por páginas para evitar que el navegador se sature.</p>
        </div>
        <div className="button-row">
          <button className="secondary-button" onClick={refreshFromSupabase} disabled={refreshing || loading}>
            <RefreshCw size={16} /> {refreshing ? 'Actualizando base...' : historical?'Actualizar histórico':'Actualizar base'}
          </button>
          <button className="primary-button" onClick={exportExcelWithEvidence} disabled={exportingExcel||!selectionReady||!filteredRows.length}>
            <Download size={16} /> {exportingExcel?'Preparando Excel...':'Exportar Excel'}
          </button>
          <button type="button" className="secondary-button" disabled={!selectionReady||!rows.length} onClick={()=>{try{exportInventoryAnalysisXlsx(rows,campaigns.filter(c=>activeCampaignIds.includes(c.id)),periodId?'analisis-'+periodId+'.xlsx':undefined);}catch(error){setMessage('No se pudo exportar el análisis: '+error.message);}}}><Download size={16}/> Exportar análisis</button>
        </div>
      </div>

      {historical&&<p className="info-box">Histórico de solo lectura. Las campañas descargadas se conservan en una caché independiente por cuenta; Actualizar histórico vuelve a descargarlas. Se verifica el acceso al servidor antes de consultar.</p>}
      {message && <div className="info-box">{message}</div>}
      {loading && <div className="info-box">{historical&&historyProgress?<>Preparando histórico: {historyProgress.completed} de {historyProgress.total} campañas verificadas ({historyProgress.cached} en caché). <progress value={historyProgress.completed} max={Math.max(1,historyProgress.total)} style={{width:'100%'}}/></>:'Preparando conciliación del inventario seleccionado...'}</div>}
      {!loading&&cacheInfo&&<p className="info-box">Campañas desde caché: {cacheInfo.cached} · Descargadas: {cacheInfo.downloaded}. {!cacheInfo.persisted?'No se pudo conservar la copia local; la consulta actual sigue disponible.':''}</p>}

      <div className="form-grid three-cols">
        <label>
          Modo de campañas
          <select value={campaignMode} onChange={(e) => setCampaignMode(e.target.value)}>
            <option value="all">Todas las campañas</option>
            <option value="selected">Campañas seleccionadas</option>
          </select>
        </label>
        <label>
          Ubicación
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
            <option value="todos">Todas</option>
            {locations.map((location) => <option key={location} value={location}>{location}</option>)}
          </select>
        </label>
        <label>
          Estado
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="ok">OK</option>
            <option value="faltante">Faltante</option>
            <option value="sobrante">Sobrante</option>
            <option value="pendiente">Pendiente</option>
            <option value="encontrado">Encontrado físico</option>
          </select>
        </label>
        <label>
          Buscar
          <div className="input-with-icon"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Código, material, campaña o ubicación..." /></div>
        </label>
      </div>

      {campaignMode === 'selected' && (
        <div className="campaign-picker">
          <div className="button-row">
            <button className="secondary-button" type="button" onClick={() => selectCurrentCampaigns(campaigns.map((campaign) => campaign.id))}>Seleccionar todas</button>
            <button className="secondary-button" type="button" onClick={() => selectCurrentCampaigns([])}>Quitar selección</button>
          </div>
          <div className="campaign-checkbox-grid">
            {campaigns.map((campaign) => (
              <label key={campaign.id} className="campaign-check-card">
                <input
                  type="checkbox"
                  checked={selectedCampaignIds.includes(campaign.id)}
                  onChange={() => toggleCampaign(campaign.id)}
                />
                <span>
                  <strong>{campaign.name}</strong>
                  <small>{campaign.warehouse} · Zona {campaign.zone}</small>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="stats-grid six-cols">
        <Stat label="Total códigos" value={summary.total || 0} />
        <Stat label="OK" value={summary.ok || 0} />
        <Stat label="Faltantes" value={summary.faltante || 0} />
        <Stat label="Sobrantes" value={summary.sobrante || 0} />
        <Stat label="Pendientes" value={summary.pendiente || 0} />
        <Stat label="Nuevos" value={summary.encontrado || 0} />
      </div>

      <details className="assignment-panel" open={metricsOpen} onToggle={e=>setMetricsOpen(e.currentTarget.open)}>
        <summary>Indicadores de exactitud y novedades</summary>
        <p>Resultados de todas las campañas seleccionadas, sin aplicar los filtros de la tabla. Cada registro esperado corresponde a código + UM + ubicación + campaña. Se usan las cantidades originales, sin compensar faltantes con sobrantes.</p>
        {metricsOpen&&metrics&&selectionReady&&<>
          <div className="stats-grid">
            <div className="stat-card"><span>Exactitud de registros contados</span><strong>{pct(metrics.total.accuracy)}</strong></div>
            <div className="stat-card"><span>Cobertura de conteo</span><strong>{pct(metrics.total.coverage)}</strong></div>
            <Stat label="Conteos confirmados en copia local" value={metrics.total.confirmed}/>
            <Stat label="Registros faltantes" value={metrics.total.shortages}/>
            <Stat label="Registros sobrantes" value={metrics.total.surpluses}/>
            <Stat label="Encontrados fuera de base" value={metrics.total.found}/>
            <Stat label="Registros con novedad física" value={metrics.total.physicalIssues}/>
            <Stat label="Registros con observaciones" value={metrics.total.observations}/>
          </div>
          <p>Exactitud: {metrics.total.exact} coincidencias exactas de {metrics.total.counted} registros esperados contados válidos. Cobertura: {metrics.total.counted} de {metrics.total.expected}. Encontrados y pendientes no entran en exactitud.</p>
          {metrics.total.invalid>0&&<p role="alert">Registros con cantidades inválidas: {metrics.total.invalid}. Requieren revisión y no se incluyen en exactitud.</p>}
          {metrics.total.confirmed<metrics.total.counted&&<p>Hay conteos sin confirmación local. Los indicadores son preliminares.</p>}
          <h3>Resultados por almacén</h3>
          <div className="table-wrap"><table><thead><tr><th>Almacén</th><th>Contados / base</th><th>Exactitud</th><th>Faltantes</th><th>Sobrantes</th><th>Encontrados</th><th>Novedad física</th></tr></thead><tbody>
            {metrics.warehouses.map(item=><tr key={item.warehouse}><td>{item.warehouse}</td><td>{item.counted}/{item.expected}</td><td>{pct(item.accuracy)}</td><td>{item.shortages}</td><td>{item.surpluses}</td><td>{item.found}</td><td>{item.physicalIssues}</td></tr>)}
          </tbody></table></div>
          <h3>Novedades físicas por tipo</h3>
          {metrics.conditions.length?<div className="table-wrap"><table><thead><tr><th>Estado</th><th>Registros</th></tr></thead><tbody>{metrics.conditions.map(item=><tr key={item.condition}><td>{item.condition==='sin_clasificar'?'Cantidad afectada sin clasificar':conditionLabel(item.condition)}</td><td>{item.count}</td></tr>)}</tbody></table></div>:<p>No se observan novedades físicas en los registros contados válidos.</p>}
          <p>Se cuentan registros, no se suman cantidades de distintas UM ni valores de inventarios de fechas diferentes. La cobertura corresponde a las campañas seleccionadas; las ubicaciones no contadas permanecen pendientes.</p>
        </>}
      </details>

      <details className="assignment-panel" open={analysisOpen} onToggle={e=>setAnalysisOpen(e.currentTarget.open)}>
        <summary>Analizar posibles diferencias de ubicación</summary>
        <p>Busca faltantes y sobrantes del mismo código y UM en distintas ubicaciones de una misma campaña y almacén. Usa todos los registros de las campañas seleccionadas, independientemente del filtro de la tabla.</p>
        <p>Es una hipótesis para reconteo, no una confirmación de traslado ni de existencias. Los resultados activos pueden incluir conteos locales sin sincronizar. Los históricos provienen del servidor. No se comparan cortes de campañas diferentes.</p>
        {analysisOpen && selectionReady && <>
          <p><strong>{locationDifferences.length}</strong> códigos/UM con posibles compensaciones · {locationDifferences.filter(r=>r.balanced).length} con saldo neto cero en datos disponibles y sin conteos pendientes observados.</p>
          {locationDifferences.slice((safeAnalysisPage-1)*25,safeAnalysisPage*25).map(item=><div key={item.key} className="info-box">
            <strong>{item.material_code} · {item.unit} · {item.material_name}</strong>
            <p>{item.campaign_name} · {item.warehouse}</p>
            <div className="table-wrap"><table><thead><tr><th>Ubicación</th><th>Diferencia neta</th></tr></thead><tbody>
              {[...item.shortages,...item.surpluses].map(row=><tr key={row.location}><td>{row.location}</td><td>{formatNumber(row.net)}</td></tr>)}
            </tbody></table></div>
            <p>Faltante: {formatNumber(item.missing)} · Sobrante: {formatNumber(item.excess)} · Cantidad potencialmente compensable: {formatNumber(item.potential)} · Diferencia neta: {formatNumber(item.net)}</p>
            {item.incomplete&&<p>Existen conteos pendientes observados para este código. Análisis parcial.</p>}
            <button type="button" className="secondary-button" onClick={()=>{setQuery(item.material_code);setLocationFilter('todos');setStatusFilter('todos');}}>Consultar código en tabla</button>
          </div>)}
          {locationDifferences.length===0&&<p>No se encontraron diferencias opuestas con los criterios indicados.</p>}
          {analysisPageCount>1&&<div className="pagination-controls"><button type="button" className="secondary-button" disabled={safeAnalysisPage===1} onClick={()=>setAnalysisPage(safeAnalysisPage-1)}>Anterior</button><span>{safeAnalysisPage} / {analysisPageCount}</span><button type="button" className="secondary-button" disabled={safeAnalysisPage===analysisPageCount} onClick={()=>setAnalysisPage(safeAnalysisPage+1)}>Siguiente</button></div>}
        </>}
      </details>

      {evidenceEnabled&&<div className="button-row"><button type="button" className="secondary-button" onClick={()=>setEvidenceRefresh(v=>v+1)}><Camera size={16}/> Actualizar evidencias de esta página</button><small>{evidenceError?'No se pudieron consultar las fotos: '+evidenceError:!pageRows.length?'Sin registros para consultar.':evidenceIndex?'Evidencias consultadas en servidor.':'Consultando evidencias…'}</small></div>}
      {evidenceSelection&&<div className="panel-card evidence-review"><div className="section-title"><div><h3>Fotografías · {evidenceSelection.row.material_code}</h3><p>{evidenceSelection.row.campaign_name} · {evidenceSelection.row.location} · {evidenceSelection.row.unit}</p><p>Estado físico actual: {conditionLabel(evidenceSelection.row.material_condition)} · Cantidad afectada: {evidenceSelection.row.condition_qty??0} · {evidenceSelection.row.comment||'Sin comentario'}</p></div><button type="button" className="secondary-button" onClick={()=>setEvidenceSelection(null)}>Cerrar fotografías</button></div><EvidenceViewer user={user} rows={evidenceSelection.photos}/></div>}
      <div className="table-toolbar">
        <span>
          Mostrando <strong>{filteredRows.length ? ((safePage - 1) * pageSize) + 1 : 0}</strong>–<strong>{Math.min(safePage * pageSize, filteredRows.length)}</strong> de <strong>{formatNumber(filteredRows.length)}</strong> registros filtrados
        </span>
        <label>
          Filas por página
          <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="250">250</option>
          </select>
        </label>
      </div>

      <div className="responsive-table reconciliation-table">
        <table>
          <thead>
            <tr>
              <th>Campaña</th>
              <th>Almacén</th>
              <th>Zona</th>
              <th>Ubicación</th>
              <th>Grupo</th>
              <th>Código</th>
              <th>Descripción del Articulo</th>
              <th>Descripcion en Chino</th>
              <th>UM</th>
              <th>Solicitante</th>
              <th>Sistema</th>
              <th>Físico</th>
              <th>Diferencia</th>
              <th>Estado</th>
              <th>Estado físico</th>
              <th>Cant. afectada</th>
              <th>Comentario</th>
              {evidenceEnabled&&<th>Evidencias</th>}
            </tr>
          </thead>
          <tbody>
            {pageRows.length ? pageRows.map((row, index) => (
              <tr key={`${row.campaign_id}-${row.material_code}-${row.batch}-${row.location}-${index}`}>
                <td>{row.campaign_name || ''}</td>
                <td>{row.warehouse}</td>
                <td>{row.zone}</td>
                <td>{row.location}</td>
                <td>{countTeamDescription(row)}</td>
                <td><strong>{row.material_code}</strong></td>
                <td>{row.material_name}</td>
                <td>{row.material_name_cn || ''}</td>
                <td>{row.unit}</td>
                <td>{row.department || ''}</td>
                <td>{formatNumber(row.system_qty)}</td>
                <td>{row.physical_qty === null || row.physical_qty === undefined ? '' : formatNumber(row.physical_qty)}</td>
                <td>{row.difference === null || row.difference === undefined ? '' : formatNumber(row.difference)}</td>
                <td><span className={`status-pill ${row.status}`}>{statusLabel(row.status)}</span></td>
                <td>{conditionLabel(row.material_condition)}</td>
                <td>{row.condition_qty ?? ''}</td>
                <td>{row.comment || ''}</td>
                {evidenceEnabled&&<td>{!evidenceIndex?'—':(evidenceIndex.get(evidenceLinkKey(row))||[]).length?<button type="button" className="secondary-button" onClick={()=>setEvidenceSelection({row,photos:evidenceIndex.get(evidenceLinkKey(row))})}><Camera size={16}/> Ver {(evidenceIndex.get(evidenceLinkKey(row))||[]).length}</button>:'Sin fotos'}</td>}
              </tr>
            )) : (
              <tr><td colSpan={evidenceEnabled?18:17} className="empty-cell">No hay registros para los filtros seleccionados.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination-controls">
        <button className="secondary-button" type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={safePage <= 1}>
          <ChevronLeft size={16} /> Anterior
        </button>
        <span>Página <strong>{safePage}</strong> de <strong>{pageCount}</strong></span>
        <button className="secondary-button" type="button" onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} disabled={safePage >= pageCount}>
          Siguiente <ChevronRight size={16} />
        </button>
      </div>
    </section>
  );
}

function emptySummary() {
  return { total: 0, ok: 0, faltante: 0, sobrante: 0, pendiente: 0, encontrado: 0 };
}

function conditionLabel(value) {
  const labels = {
    buen_estado: 'Buen estado',
    mal_estado: 'Mal estado',
    vencido: 'Vencido',
    averiado: 'Averiado',
    oxidado: 'Oxidado',
    sin_identificar: 'Sin identificar',
    otro: 'Otro'
  };
  return labels[value] || 'Buen estado';
}

function Stat({ label, value }) {
  return <div className="stat-card"><span>{label}</span><strong>{formatNumber(value)}</strong></div>;
}
