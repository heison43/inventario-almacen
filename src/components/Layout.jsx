import { BarChart3, Camera, Database, ClipboardCheck, ClipboardList, History, LogOut, Menu, PackageSearch, RefreshCw, Search, ShieldCheck, UploadCloud, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';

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

  const nav = offlineResumed ? [{id:'counter',label:'Conteo',icon:ClipboardList},{id:'sync-center',label:'Centro de sincronización',icon:RefreshCw}] : user.role === 'admin'
    ? [
        { id: 'admin', label: 'Campañas', icon: UploadCloud },
        { id: 'inventory-control', label: 'Control de inventario', icon: BarChart3 },
        { id: 'reconciliation', label: 'Conciliación', icon: BarChart3 },
        ...(onlineMode?[{id:'count-history',label:'Historial de conteos',icon:History}]:[]),
        ...(import.meta.env.VITE_ENABLE_PHOTO_REMOTE==='true'&&onlineMode ? [{id:'photo-gallery',label:'Evidencias fotográficas',icon:Camera}] : []),
        { id: 'quick-lookup', label: 'Consulta rápida', icon: Search },
        { id: 'reference-inventory', label: 'Consulta SAP / WMS', icon: Database },
        { id: 'picking', label: 'Picking de ventana', icon: PackageSearch },
        { id: 'difference-review', label: 'Revisión diferencias', icon: ClipboardCheck },
        { id: 'counter', label: 'Conteo', icon: ClipboardList },
        { id: 'sync-center', label: 'Centro de sincronización', icon: RefreshCw },
        { id: 'users', label: 'Usuarios', icon: Users }
      ]
    : [
        { id: 'counter', label: 'Conteo', icon: ClipboardList },
        { id: 'quick-lookup', label: 'Consulta rápida', icon: Search },
        { id: 'reference-inventory', label: 'Consulta SAP / WMS', icon: Database },
        { id: 'picking', label: 'Picking de ventana', icon: PackageSearch },
        { id: 'difference-review', label: 'Revisión diferencias', icon: ClipboardCheck },
        { id: 'sync-center', label: 'Centro de sincronización', icon: RefreshCw }
      ];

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
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={`nav-item ${view === item.id ? 'active' : ''}`}
                onClick={() => {
                  setView(item.id);
                  setOpen(false);
                }}
              >
                <Icon size={18} />
                {item.label}
              </button>
            );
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
