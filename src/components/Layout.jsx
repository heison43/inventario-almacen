import { BarChart3, Camera, ChevronDown, Database, ClipboardCheck, ClipboardList, History, LogOut, Menu, PackageSearch, RefreshCw, Search, Settings, ShieldCheck, UploadCloud, Users, Warehouse, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {getNavigationGroups,activeNavigationGroup,navigationView} from '../lib/navigationGroups.js';

const groupIcons={inventory:ClipboardList,operations:Warehouse,support:Settings};
const navIcons={admin:UploadCloud,'inventory-control':BarChart3,counter:ClipboardList,reconciliation:BarChart3,'count-history':History,'photo-gallery':Camera,'quick-lookup':Search,'reference-inventory':Database,picking:PackageSearch,'difference-review':ClipboardCheck,'sync-center':RefreshCw,users:Users};

export default function Layout({ user, view, setView, onLogout, onSync, syncBusy, syncMessage, onlineMode, offlineResumed=false, children }) {
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [networkAvailable, setNetworkAvailable] = useState(() => navigator.onLine);
  useEffect(() => {
    const refresh = () => setNetworkAvailable(navigator.onLine);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => { window.removeEventListener('online', refresh); window.removeEventListener('offline', refresh); };
  }, []);

  useEffect(()=>{
    if(!open)return;
    const close=e=>{if(e.key==='Escape')setOpen(false);};
    const resize=()=>{if(window.innerWidth>980)setOpen(false);};
    window.addEventListener('keydown',close);window.addEventListener('resize',resize);
    return()=>{window.removeEventListener('keydown',close);window.removeEventListener('resize',resize);};
  },[open]);

  const groups=getNavigationGroups({role:user.role,onlineMode,photos:import.meta.env.VITE_ENABLE_PHOTO_REMOTE==='true',offlineResumed});
  const activeGroup=activeNavigationGroup(groups,view);
  const [expanded,setExpanded]=useState(()=>({inventory:true,...(activeGroup?{[activeGroup]:true}:{})}));
  // Open the current section when navigating between modules (including links
  // inside pages), while allowing the user to collapse it manually.
  useEffect(()=>{
    if(activeGroup)setExpanded(previous=>previous[activeGroup]?previous:{...previous,[activeGroup]:true});
  },[view,activeGroup]);

  async function handleSync() {
    if (!onSync) return;
    setSyncing(true);
    try {
      await onSync();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="app-shell">
      {open&&<button type="button" className="sidebar-backdrop" aria-label="Cerrar menú" onClick={()=>setOpen(false)}/>}
      <aside id="app-sidebar" className={`sidebar ${open ? 'show' : ''}`}>
        <div className="brand">
          <div className="brand-icon"><img src="/app-icon.png" alt="Inventario Almacén" /></div>
          <div>
            <strong>Inventario Almacén</strong>
            <span>Sistema de conteo físico de inventario</span>
          </div>
        </div>

        <button className="sidebar-close mobile-only" type="button" aria-label="Cerrar menú" onClick={()=>setOpen(false)}><X size={20}/></button>
        <nav className="nav-list" aria-label="Módulos de la aplicación">
          {groups.map(group=>{
            const GroupIcon=groupIcons[group.id],isExpanded=Boolean(expanded[group.id]),isCurrent=activeGroup===group.id;
            return <section className="nav-group" key={group.id}>
              <button type="button" className={`nav-group-toggle ${isCurrent?'current':''}`} aria-expanded={isExpanded} aria-controls={`nav-group-${group.id}`} onClick={()=>setExpanded(previous=>({...previous,[group.id]:!previous[group.id]}))}>
                <GroupIcon size={19} aria-hidden="true"/>
                <span>{group.label}</span>
                <ChevronDown size={17} className="nav-group-chevron" aria-hidden="true"/>
              </button>
              <div id={`nav-group-${group.id}`} className="nav-group-items" hidden={!isExpanded}>
                {group.items.map(item=>{
                  const Icon=navIcons[item.id],selected=navigationView(view)===item.id;
                  return <button type="button" key={item.id} className={`nav-item ${selected?'active':''}`} aria-current={selected?'page':undefined} onClick={()=>{setView(item.id);setOpen(false);}}>
                    <Icon size={18} aria-hidden="true"/><span>{item.label}</span>
                  </button>;
                })}
              </div>
            </section>;
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <ShieldCheck size={18} />
            <div>
              <strong>{user.name}</strong>
              <span>{user.role === 'admin' ? 'Administrador' : 'Contador'}</span>
            </div>
          </div>
          <button className="ghost-button" onClick={onLogout}>
            <LogOut size={16} /> Salir
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-only" aria-label="Abrir menú" aria-expanded={open} aria-controls="app-sidebar" onClick={() => setOpen(true)}>
            <Menu size={22} />
          </button>
          <div>
            <h1>{titleByView(view)}</h1>
            {view === 'reference-inventory' ? <p>Consulta temporal por código, lote, almacén y ubicación.</p> : view === 'picking' ? <p>Preparación de solicitudes múltiples.</p> : <p>Conteo por zona, ubicación, código y lote.</p>}
          </div>
          <div className="topbar-actions">
            <button className="secondary-button" onClick={handleSync} disabled={syncing || syncBusy || !onlineMode || !networkAvailable} title={onlineMode ? 'Sincronizar con Supabase' : 'Configura Supabase para sincronizar'}>
              <RefreshCw size={16} /> {syncing || syncBusy ? 'Sincronizando...' : 'Sincronizar'}
            </button>
            <span className={`connection-pill ${onlineMode && networkAvailable ? 'online' : ''}`}>
              {offlineResumed?'Sesión local · requiere validación en línea':onlineMode ? (networkAvailable ? 'Red disponible · sincronización manual' : 'Sin conexión · trabajo local') : 'Modo local / offline listo'}
            </span>
          </div>
        </header>
        {syncMessage && <div className="sync-message">{syncMessage}</div>}
        {children}
      </main>
    </div>
  );
}

function titleByView(view) {
  const titles = {
    admin: 'Panel administrativo',
    'inventory-control': 'Control de inventario general',
    counter: 'Conteo físico',
    reconciliation: 'Conciliación',
    'count-history': 'Historial de conteos',
    'photo-gallery': 'Evidencias fotográficas',
    'quick-lookup': 'Consulta rápida',
    'reference-inventory': 'Consulta SAP / WMS',
    picking: 'Picking de ventana',
    'difference-review': 'Revisión de diferencias',
    'sync-center': 'Centro de sincronización',
    users: 'Usuarios'
  };
  return titles[view] || 'Inventario Almacén';
}
