import MaterialCatalogPanel from '../components/MaterialCatalogPanel.jsx';
import { ArrowLeft, ChevronRight, Plus, RefreshCw, Search, X, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createDiscoveredLocation, listAppUsers, readCounterDashboardLocal } from '../lib/db.js';
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import { pullFromSupabase } from '../lib/remoteSync.js';
import { statusLabel } from '../lib/utils.js';
import {summarizeCampaignLocations} from '../lib/counterProgress.js';
import { canCountLocation, validCountingGroup } from '../lib/groupScope.js';

const GROUPS = Array.from({ length: 20 }, (_, index) => `grupo${index + 1}`);
const FILTER_STORAGE_KEY = 'inventario-almacen-counter-filters';

function groupClass(group) {
  const match = String(group || '').match(/grupo(\d+)/i);
  return match ? `group-${match[1]}` : 'group-none';
}

export default function CounterDashboard({ user, onOpenCount, offlineResumed=false,periodId }) {
  const [campaigns, setCampaigns] = useState([]);
  const refreshRequest=useRef(0);
  const [counters, setCounters] = useState([]);
  const filterKey=FILTER_STORAGE_KEY+':'+String(user.id||user.email||'local')+(periodId?':'+periodId:'');
  const savedFilters = (() => {
    try {
      return JSON.parse(localStorage.getItem(filterKey) || '{}');
    } catch {
      return {};
    }
  })();
  const [selectedGroup, setSelectedGroup] = useState(validCountingGroup(savedFilters.selectedGroup)?savedFilters.selectedGroup:(user.role==='admin'?'todos':''));
  const [selectedUser, setSelectedUser] = useState(savedFilters.selectedUser || 'todos');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeCampaignId,setActiveCampaignId]=useState(savedFilters.campaignId||'');
  const [locationFilter,setLocationFilter]=useState('todos');
  const [locationQuery,setLocationQuery]=useState('');
  const [manualFormCampaignId, setManualFormCampaignId] = useState('');
  const [manualLocationValue, setManualLocationValue] = useState('');
  const [manualWarehouse,setManualWarehouse]=useState('');
  const [customWarehouse,setCustomWarehouse]=useState('');
  const [manualBusy,setManualBusy]=useState(false);
  const [manualGroupValue, setManualGroupValue] = useState(savedFilters.selectedGroup && savedFilters.selectedGroup !== 'todos' ? savedFilters.selectedGroup : '');

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    try { localStorage.setItem(filterKey, JSON.stringify({ selectedGroup, selectedUser,campaignId:activeCampaignId })); } catch {}
  }, [filterKey,selectedGroup,selectedUser,activeCampaignId]);

  useEffect(() => {
    refresh({ remote: false });
    const handleSyncCompleted = () => refresh({ remote: false });
    window.addEventListener('inventario-sync-completed', handleSyncCompleted);
    return () => {
      refreshRequest.current++;
      window.removeEventListener('inventario-sync-completed', handleSyncCompleted);
    };
  }, [user?.id,user?.email,user?.role]);

  async function refresh({ remote = false } = {}) {
    const request=++refreshRequest.current;
    setLoading(true);
    let remoteMessage='';
    try {
      if (remote && !offlineResumed && isSupabaseConfigured && navigator.onLine) {
        const pulled = await pullFromSupabase(user);
        remoteMessage=pulled.ok?pulled.message:'Aviso Supabase: '+pulled.message;
      }
      const [rows,counterRows]=await Promise.all([
        readCounterDashboardLocal({periodId}),
        isAdmin?listAppUsers('contador',{seedDefaults:!isSupabaseConfigured}):Promise.resolve([])
      ]);
      if(request!==refreshRequest.current)return;
      setCounters(counterRows);
      setCampaigns(rows);
      if(remoteMessage)setMessage(remoteMessage);
    } catch(error) {
      if(request===refreshRequest.current)setMessage('No se pudo consultar el tablero: '+error.message);
    } finally {
      if(request===refreshRequest.current)setLoading(false);
    }
  }

  // Cambiar de grupo o contador solo filtra la copia en memoria, sin volver a leer IndexedDB.
  const visibleCampaigns=useMemo(()=>campaigns.map(campaign=>({
    ...campaign,
    locations:campaign.locations.filter(location=>{
      if(!isAdmin)return canCountLocation(location,user,selectedGroup);
      if(selectedGroup!=='todos'&&(location.assigned_group||'')!==selectedGroup)return false;
      return selectedUser==='todos'||(location.assigned_to||'')===selectedUser;
    })
  })).filter(campaign=>campaign.locations.length>0),[campaigns,selectedGroup,selectedUser,isAdmin,user]);

  function openCampaign(id){setActiveCampaignId(id);setLocationFilter('todos');setLocationQuery('');setManualFormCampaignId('');}
  function changeGroup(value){setSelectedGroup(value);openCampaign('');}
  function changeUser(value){setSelectedUser(value);openCampaign('');}


  async function addDiscoveredLocation(campaign) {
    const selectedManualGroup = isAdmin?(manualGroupValue || (selectedGroup !== 'todos' ? selectedGroup : '')):selectedGroup;
    if(!isAdmin&&(!validCountingGroup(selectedGroup)||!campaign.locations.some(row=>canCountLocation(row,user,selectedGroup)))){setMessage('Selecciona una campaña asignada a tu grupo.');return;}
    const assignedEmail = isAdmin && selectedUser !== 'todos' ? selectedUser : (user?.email || '');
    if(manualBusy)return;
    const warehouseName=(manualWarehouse==='__other__'?customWarehouse:manualWarehouse).trim();
    if(!warehouseName){setMessage('Selecciona el almacén lógico de la ubicación encontrada.');return;}
    setManualBusy(true);
    try{
    const result = await createDiscoveredLocation({
      campaign,
      location: manualLocationValue,
      warehouse: warehouseName,
      assignedGroup: selectedManualGroup,
      userEmail: assignedEmail
    });

    setMessage(result.message || (result.ok ? 'Ubicación encontrada agregada.' : 'No se pudo agregar la ubicación.'));
    if (!result.ok) return;

    setManualLocationValue('');setManualWarehouse('');setCustomWarehouse('');
    setManualFormCampaignId('');
    if (selectedManualGroup && selectedManualGroup !== selectedGroup) {
      setSelectedGroup(selectedManualGroup);
    }
    await refresh({ remote: false });
    }catch(error){setMessage('No se creó la ubicación: '+error.message);}finally{setManualBusy(false);}
  }

  const groupOptions = useMemo(() => GROUPS, []);
  const activeCampaign=visibleCampaigns.find(c=>c.id===activeCampaignId);
  const overall=summarizeCampaignLocations(visibleCampaigns.flatMap(c=>c.locations));

  return (
    <section className="panel-card wide-card counter-dashboard">
      {isSupabaseConfigured&&!offlineResumed&&<MaterialCatalogPanel/>}
      <div className="section-title">
        <div>
          <h2>Mis campañas de conteo</h2>
          <p>Selecciona tu grupo y abre una campaña. El avance refleja los registros guardados en este equipo.</p>
        </div>
        <div className="button-row counter-filter-row">
          {isAdmin ? (
            <label className="compact-select-label">
              Usuario
              <select value={selectedUser} onChange={(e) => changeUser(e.target.value)}>
                <option value="todos">Todos</option>
                {counters.map((counter) => (
                  <option key={counter.id} value={counter.email}>{counter.name} · {counter.email}</option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="compact-select-label">
            Grupo
            <select value={selectedGroup} onChange={(e) => changeGroup(e.target.value)}>
              {isAdmin?<option value="todos">Todos</option>:<option value="">Selecciona tu grupo</option>}
              {groupOptions.map((group) => <option key={group} value={group}>{group.replace('grupo','Grupo ')}</option>)}
            </select>
          </label>

          {isAdmin && selectedGroup !== 'todos' && (
            <button className="ghost-light-button" type="button" onClick={() => changeGroup('todos')}>Ver todos los grupos</button>
          )}
          <button className="secondary-button" onClick={() => refresh({ remote: true })} disabled={loading}><RefreshCw size={16} /> {loading ? 'Actualizando...' : 'Actualizar'}</button>
        </div>
      </div>

      {!isAdmin&&<div className="info-box">{validCountingGroup(selectedGroup)?`Grupo de trabajo: ${selectedGroup}. Solo se muestran sus ubicaciones asignadas.`:"Selecciona tu grupo de trabajo para ver las ubicaciones asignadas."} La selección se conserva en este navegador.</div>}
      {message && <div className="info-box">{message}</div>}

      {!activeCampaign&&<>
        <div className="counter-summary"><div><span>Ubicaciones</span><strong>{overall.total}</strong></div><div><span>Finalizadas</span><strong>{overall.done}</strong></div><div><span>Avance de cierre</span><strong>{percent(overall.done,overall.total)}%</strong></div></div>
        <div className="counter-campaign-grid">{visibleCampaigns.map(campaign=>{
          const stats=summarizeCampaignLocations(campaign.locations);
          return <article className="counter-campaign-card" key={campaign.id}>
            <div className="counter-card-head"><div><h3>{campaign.name}</h3><p>{campaign.warehouse} · Zona {campaign.zone}</p></div><div className="counter-campaign-percent"><strong>{percent(stats.done,stats.total)}%</strong><small>Finalizado</small></div></div>
            <Progress value={stats.done} total={stats.total}/>
            <div className="counter-mini-stats"><span>Pendientes <b>{stats.pending}</b></span><span>En conteo <b>{stats.started}</b></span><span>Finalizadas <b>{stats.done}</b></span></div>
            <small>{stats.total} {stats.total===1?'ubicación':'ubicaciones'} · {stats.unsynced?stats.unsynced+' sin confirmar':'Sin pendientes locales de ubicación'}</small>
            <button type="button" className="primary-button" onClick={()=>openCampaign(campaign.id)}>Abrir campaña <ChevronRight size={18}/></button>
          </article>;
        })}</div>
        {!visibleCampaigns.length&&<div className="empty-state">{loading?'Cargando campañas…':'No hay ubicaciones para mostrar con los filtros seleccionados.'}</div>}
      </>}
      {activeCampaign&&(()=>{
        const campaign=activeCampaign,stats=summarizeCampaignLocations(campaign.locations);
        const matching=campaign.locations.filter(l=>(!locationQuery.trim()||String(l.location).toUpperCase().includes(locationQuery.trim().toUpperCase()))&&(locationFilter==='todos'||(locationFilter==='novedades'?l.progress.issues>0:l.progress.displayStatus===locationFilter)));
        return <div className="counter-campaign-detail">
          <button type="button" className="text-button" onClick={()=>openCampaign('')}><ArrowLeft size={18}/> Volver a campañas</button>
          <div className="counter-card-head"><div><h3>{campaign.name}</h3><p>{campaign.warehouse} · {campaign.zone}</p></div><span>{stats.done}/{stats.total} finalizadas</span></div>
          <div className="counter-progress-summary"><strong>{stats.counted}/{stats.expected} materiales de base contados</strong><Progress value={stats.counted} total={stats.expected}/><small>{stats.found} encontrados adicionales · {stats.unsynced} ubicaciones sin confirmar{stats.missingBase?' · '+stats.missingBase+' sin base descargada':''}</small></div>
          <label className="search-box"><Search size={18}/><input aria-label="Buscar ubicación" placeholder="Buscar ubicación..." value={locationQuery} onChange={e=>setLocationQuery(e.target.value)}/></label>
          <div className="counter-status-filters">{[['todos','Todas',stats.total],['pendiente','Pendientes',stats.pending],['en_conteo','En conteo',stats.started],['finalizada','Finalizadas',stats.done],['novedades','Con novedad',campaign.locations.filter(l=>l.progress.issues>0).length]].map(([value,label,count])=><button key={value} type="button" className={locationFilter===value?'primary-button':'secondary-button'} aria-pressed={locationFilter===value} onClick={()=>setLocationFilter(value)}>{label} · {count}</button>)}</div>
                  <div className="button-row manual-location-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => {
                        setManualFormCampaignId((current) => current === campaign.id ? '' : campaign.id);
                         setManualWarehouse('');setCustomWarehouse('');setManualLocationValue('');
                        setManualGroupValue(selectedGroup !== 'todos' ? selectedGroup : (manualGroupValue || ''));
                      }}
                    >
                      <Plus size={16} /> Agregar ubicación encontrada
                    </button>
                  </div>

                  {manualFormCampaignId === campaign.id && (
                    <div className="manual-location-panel">
                      <div>
                        <strong>Crear ubicación vacía en esta campaña</strong>
                        <p>Úsala cuando la ubicación no venía en la data porque el sistema estaba en cero, pero físicamente sí tiene material.</p>
                      </div>
                      <label>
                        Ubicación real encontrada
                        <input
                          value={manualLocationValue}
                          onChange={(e) => setManualLocationValue(e.target.value.toUpperCase())}
                          placeholder={`Ejemplo: ${campaign.zone}020610`}
                        />
                      </label>
                      <label>
                         Almacén lógico *
                         <select value={manualWarehouse} onChange={e=>{setManualWarehouse(e.target.value);setCustomWarehouse('');}}>
                           <option value="">Selecciona almacén</option>
                           {[...new Set([...campaigns.flatMap(c=>[c.warehouse,...c.locations.map(l=>l.warehouse)]),'Higabra','Platanal'].filter(Boolean))].sort().map(name=><option key={name} value={name}>{name}</option>)}
                           <option value="__other__">Otro almacén</option>
                         </select>
                         {manualWarehouse==='__other__'&&<input aria-label="Nombre exacto del almacén" value={customWarehouse} onChange={e=>setCustomWarehouse(e.target.value)} placeholder="Nombre exacto del almacén"/>}
                         <small>Los materiales nuevos de esta ubicación quedarán en este almacén.</small>
                       </label>
                       <label>
                         Grupo
                         <select value={isAdmin?manualGroupValue:selectedGroup} disabled={!isAdmin} onChange={(e) => setManualGroupValue(e.target.value)}>
                          <option value="">Sin grupo</option>
                          {groupOptions.map((group) => <option key={group} value={group}>{group.replace('grupo','Grupo ')}</option>)}
                        </select>
                      </label>
                      <div className="button-row">
                        <button className="primary-button" type="button" disabled={manualBusy||!(manualWarehouse==='__other__'?customWarehouse:manualWarehouse).trim()} onClick={() => addDiscoveredLocation(campaign)}><Plus size={16} /> Crear ubicación</button>
                        <button className="secondary-button" type="button" onClick={() => setManualFormCampaignId('')}><X size={16} /> Cancelar</button>
                      </div>
                    </div>
                  )}


          <div className="counter-location-grid">{matching.map(location=>{
            const p=location.progress,status=p.displayStatus;
            return <article key={location.id} className={'counter-location-card state-'+status}>
              <div className="counter-card-head"><div className="counter-location-name"><MapPin size={18}/><strong>{location.location}</strong></div><span className={'status-pill '+status}>{statusLabel(status)}</span></div>
              <small>{location.warehouse} · {location.assigned_group?.replace('grupo','Grupo ')||'Sin grupo'}</small>
              <div className="counter-card-head"><small>Materiales de base</small><strong>{p.baseAvailable?p.counted+' / '+p.total:'Sin base'}</strong></div><Progress value={p.counted} total={p.total}/>
              <div className="counter-card-head counter-location-notes"><span className={'sync-pill '+(location.syncState.synced?'synced':'pending')}>{location.syncState.synced?'Sincronizada':'Sin confirmar'}</span><small>{p.found?p.found+' nuevos · ':''}{p.issues} novedades</small></div>
              <button type="button" className={status==='finalizada'?'secondary-button':'primary-button'} onClick={()=>onOpenCount(campaign.id,location.id,selectedGroup)}>{status==='finalizada'?'Ver detalle':status==='en_conteo'?'Continuar conteo':'Iniciar conteo'} <ChevronRight size={16}/></button>
            </article>;
          })}</div>
          {!matching.length&&<div className="empty-state">No hay ubicaciones con este filtro.</div>}
        </div>;
      })()}
    </section>
  );
}
function percent(value,total){return total?Math.round(value/total*100):0;}
function Progress({value,total,started=0}){
 const done=percent(value,total),active=Math.min(100-done,percent(started,total));
 return <div className="counter-progress" role="progressbar" aria-label="Avance local" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}><span style={{width:done+'%'}}/><span className="in-progress" style={{width:active+'%'}}/></div>;
}
