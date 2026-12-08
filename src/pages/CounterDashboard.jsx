import { ChevronDown, ChevronRight, ClipboardList, Plus, RefreshCw, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createDiscoveredLocation, listAppUsers, readCounterDashboardLocal } from '../lib/db.js';
import { isSupabaseConfigured } from '../lib/supabaseClient.js';
import { pullFromSupabase } from '../lib/remoteSync.js';
import { statusLabel } from '../lib/utils.js';
import { canCountLocation, validCountingGroup } from '../lib/groupScope.js';

const GROUPS = Array.from({ length: 20 }, (_, index) => `grupo${index + 1}`);
const FILTER_STORAGE_KEY = 'inventario-almacen-counter-filters';

function groupClass(group) {
  const match = String(group || '').match(/grupo(\d+)/i);
  return match ? `group-${match[1]}` : 'group-none';
}

export default function CounterDashboard({ user, onOpenCount, offlineResumed=false }) {
  const [campaigns, setCampaigns] = useState([]);
  const refreshRequest=useRef(0);
  const [counters, setCounters] = useState([]);
  const filterKey=FILTER_STORAGE_KEY+':'+String(user.id||user.email||'local');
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
  const [collapsedCampaigns, setCollapsedCampaigns] = useState({});
  const [manualFormCampaignId, setManualFormCampaignId] = useState('');
  const [manualLocationValue, setManualLocationValue] = useState('');
  const [manualGroupValue, setManualGroupValue] = useState(savedFilters.selectedGroup && savedFilters.selectedGroup !== 'todos' ? savedFilters.selectedGroup : '');

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    try { localStorage.setItem(filterKey, JSON.stringify({ selectedGroup, selectedUser })); } catch {}
  }, [filterKey,selectedGroup,selectedUser]);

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
        readCounterDashboardLocal(),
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

  function toggleCampaign(campaignId) {
    setCollapsedCampaigns((current) => ({ ...current, [campaignId]: !current[campaignId] }));
  }


  async function addDiscoveredLocation(campaign) {
    const selectedManualGroup = isAdmin?(manualGroupValue || (selectedGroup !== 'todos' ? selectedGroup : '')):selectedGroup;
    if(!isAdmin&&(!validCountingGroup(selectedGroup)||!campaign.locations.some(row=>canCountLocation(row,user,selectedGroup)))){setMessage('Selecciona una campaña asignada a tu grupo.');return;}
    const assignedEmail = isAdmin && selectedUser !== 'todos' ? selectedUser : (user?.email || '');
    const result = await createDiscoveredLocation({
      campaign,
      location: manualLocationValue,
      assignedGroup: selectedManualGroup,
      userEmail: assignedEmail
    });

    setMessage(result.message || (result.ok ? 'Ubicación encontrada agregada.' : 'No se pudo agregar la ubicación.'));
    if (!result.ok) return;

    setManualLocationValue('');
    setManualFormCampaignId('');
    if (selectedManualGroup && selectedManualGroup !== selectedGroup) {
      setSelectedGroup(selectedManualGroup);
    }
    await refresh({ remote: false });
  }

  const groupOptions = useMemo(() => GROUPS, []);

  return (
    <section className="panel-card wide-card">
      <div className="section-title">
        <div>
          <h2>Ubicaciones disponibles para conteo</h2>
          <p>Selecciona la ubicación asignada. La información queda disponible en el navegador para trabajar offline.</p>
        </div>
        <div className="button-row counter-filter-row">
          {isAdmin ? (
            <label className="compact-select-label">
              Usuario
              <select value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)}>
                <option value="todos">Todos</option>
                {counters.map((counter) => (
                  <option key={counter.id} value={counter.email}>{counter.name} · {counter.email}</option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="compact-select-label">
            Grupo
            <select value={selectedGroup} onChange={(e) => setSelectedGroup(e.target.value)}>
              {isAdmin?<option value="todos">Todos</option>:<option value="">Selecciona tu grupo</option>}
              {groupOptions.map((group) => <option key={group} value={group}>{group}</option>)}
            </select>
          </label>

          {isAdmin && selectedGroup !== 'todos' && (
            <button className="ghost-light-button" type="button" onClick={() => setSelectedGroup('todos')}>Ver todos los grupos</button>
          )}
          <button className="secondary-button" onClick={() => refresh({ remote: true })} disabled={loading}><RefreshCw size={16} /> {loading ? 'Actualizando...' : 'Actualizar'}</button>
        </div>
      </div>

      {!isAdmin&&<div className="info-box">{validCountingGroup(selectedGroup)?`Grupo de trabajo: ${selectedGroup}. Solo se muestran sus ubicaciones asignadas.`:"Selecciona tu grupo de trabajo para ver las ubicaciones asignadas."} La selección se conserva en este navegador.</div>}
      {message && <div className="info-box">{message}</div>}

      <div className="location-list">
        {visibleCampaigns.map((campaign) => {
          const collapsed = Boolean(collapsedCampaigns[campaign.id]);
          return (
            <div key={campaign.id} className="campaign-location-block collapsible-zone">
              <button className="zone-toggle" type="button" onClick={() => toggleCampaign(campaign.id)}>
                <span>{collapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}</span>
                <span>
                  <h3>{campaign.name}</h3>
                  <p>{campaign.warehouse} · Zona {campaign.zone} · {campaign.locations.length} ubicaciones visibles</p>
                </span>
              </button>
              {!collapsed && (
                <>
                  <div className="button-row manual-location-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => {
                        setManualFormCampaignId((current) => current === campaign.id ? '' : campaign.id);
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
                        Grupo
                        <select value={isAdmin?manualGroupValue:selectedGroup} disabled={!isAdmin} onChange={(e) => setManualGroupValue(e.target.value)}>
                          <option value="">Sin grupo</option>
                          {groupOptions.map((group) => <option key={group} value={group}>{group}</option>)}
                        </select>
                      </label>
                      <div className="button-row">
                        <button className="primary-button" type="button" onClick={() => addDiscoveredLocation(campaign)}><Plus size={16} /> Crear ubicación</button>
                        <button className="secondary-button" type="button" onClick={() => setManualFormCampaignId('')}><X size={16} /> Cancelar</button>
                      </div>
                    </div>
                  )}

                  <div className="location-grid">
                  {campaign.locations.map((location) => (
                    <button
                      key={location.id}
                      className={`location-card ${groupClass(location.assigned_group)} status-${location.status} ${location.syncState?.synced ? 'sync-synced' : 'sync-pending'}`}
                      onClick={() => onOpenCount(campaign.id, location.id, selectedGroup)}
                      title={location.syncState?.synced ? 'Estado sincronizado en esta copia local' : `Sin confirmación local: ${location.syncState?.pending || 0} cambio(s) pendientes`}
                    >
                      <ClipboardList size={20} />
                      <strong>{location.location}</strong>
                      <span className={`status-pill ${location.status}`}>{statusLabel(location.status)}</span>
                      <small>{location.assigned_group || 'Sin grupo'}</small>
                      <span className={`sync-pill ${location.syncState?.synced ? 'synced' : 'pending'}`}>
                        {location.syncState?.synced ? 'Sincronizada' : 'Sin sincronizar'}
                      </span>
                    </button>
                  ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
        {!visibleCampaigns.length && <div className="empty-state">No hay ubicaciones para mostrar con los filtros seleccionados.</div>}
      </div>
    </section>
  );
}
