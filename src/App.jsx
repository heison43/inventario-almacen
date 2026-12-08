import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Layout from './components/Layout.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import CountPage from './pages/CountPage.jsx';
import CounterDashboard from './pages/CounterDashboard.jsx';
import LoginPage from './pages/LoginPage.jsx';
import ReconciliationPage from './pages/ReconciliationPage.jsx';
import QuickLookupPage from './pages/QuickLookupPage.jsx';
import ReferenceInventoryPage from './pages/ReferenceInventoryPage.jsx';
import DifferenceReviewPage from './pages/DifferenceReviewPage.jsx';
import UsersPage from './pages/UsersPage.jsx';
import { getCurrentProfile, signOut } from './lib/authService.js';
import { getPendingInventorySummary,bindOperationalDatabase,accountCacheEnabled } from './lib/db.js';
import SyncCenterPage from './pages/SyncCenterPage.jsx';
import InventoryControlPage from './pages/InventoryControlPage.jsx';
import { isSupabaseConfigured } from './lib/supabaseClient.js';
import { pullFromSupabase, syncPendingChanges } from './lib/remoteSync.js';

const USER_KEY = 'inventario-almacen-user';
const PickingPage = lazy(() => import('./pages/PickingPage.jsx'));

export default function App() {
  const [user, setUser] = useState(null);
  const [view, setView] = useState('admin');
  const [countTarget, setCountTarget] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [booting, setBooting] = useState(true);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const syncLock = useRef(false);
  const countNavigationGuard = useRef(null);
  const backgroundPull=useRef(null);

  // La validación de la sesión es lo único que bloquea la pantalla inicial.
  // La descarga de campañas puede tardar mucho; se ejecuta después de abrir.
  function refreshInBackground(profile, isCurrent = () => true) {
    if (!isSupabaseConfigured || !profile) return;

    // No esperamos aquí: la interfaz ya puede utilizar la copia en IndexedDB.
    const operation=Promise.resolve()
      .then(() => pullFromSupabase(profile))
      .then((result) => {
        if (!isCurrent()) return;
        if (!result.ok) setSyncMessage(`Aviso de sincronización: ${result.message}`);
        window.dispatchEvent(new CustomEvent('inventario-sync-completed', { detail: { ok: result.ok } }));
      })
      .catch((error) => {
        if (isCurrent()) setSyncMessage(`No se pudo actualizar Supabase: ${error.message}`);
      });
    backgroundPull.current=operation;
    operation.finally(()=>{if(backgroundPull.current===operation)backgroundPull.current=null;});
  }

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        if (isSupabaseConfigured) {
          const profile = await getCurrentProfile();
          if (!active) return;
          if (profile) {
            await bindOperationalDatabase(profile);
            if(!active)return;
            setUser(profile);
            setView(profile.role === 'admin' ? 'admin' : 'counter');
            setBooting(false); // Abrir antes de descargar el inventario remoto.
            refreshInBackground(profile, () => active);
            return;
          }
        } else {
          const stored = localStorage.getItem(USER_KEY);
          if (stored && active) {
            const parsed = JSON.parse(stored);
            setUser(parsed);
            setView(parsed.role === 'admin' ? 'admin' : 'counter');
          }
        }
      } catch (error) {
        if (active) setSyncMessage(error.message);
      } finally {
        if (active) setBooting(false);
      }
    }

    init();
    return () => { active = false; };
  }, []);

  async function handleLogin(data) {
    if(isSupabaseConfigured)await bindOperationalDatabase(data);
    if (!isSupabaseConfigured) {
      localStorage.setItem(USER_KEY, JSON.stringify(data));
    }
    setUser(data);
    setView(data.role === 'admin' ? 'admin' : 'counter');
    // También actualizar tras iniciar sesión manualmente, sin bloquear la vista.
    if (isSupabaseConfigured) refreshInBackground(data);
  }

  async function handleLogout() {
    if (syncLock.current||backgroundPull.current) { setSyncMessage('Hay una actualización de datos en curso. Intenta cerrar sesión cuando finalice.'); return; }
    if (countNavigationGuard.current && !countNavigationGuard.current.allowNavigation()) return;
    try {
      const pending = await getPendingInventorySummary();
      if (isSupabaseConfigured && pending.total > 0) {
        setSyncMessage(`No se cerró la sesión: hay ${pending.total} registros pendientes en este dispositivo. Revisa el Centro de sincronización.`);
        setView('sync-center');
        setCountTarget(null);
        return;
      }
      if (isSupabaseConfigured && !navigator.onLine) { setSyncMessage('Conecta el dispositivo para cerrar sesión de forma segura.'); return; }
      if (isSupabaseConfigured) {
        const warning = await signOut();
        if (warning) setSyncMessage('La sesión local se cerró, pero el servidor no confirmó la revocación: ' + warning.message);
      }
    } catch (error) { setSyncMessage('No se pudo cerrar sesión: ' + error.message); return; }
    localStorage.removeItem(USER_KEY);
    if(accountCacheEnabled){window.location.reload();return;}
    setUser(null);
    setCountTarget(null);
    setLastSync(null);
  }

  async function handleSync() {
    if (!user || syncLock.current || !isSupabaseConfigured) return;
    if (countNavigationGuard.current?.hasDraft()) { setSyncMessage('Guarda o descarta el borrador de conteo rápido antes de sincronizar.'); return; }
    if (!navigator.onLine) { setSyncMessage('Sin red. Los cambios permanecen en el dispositivo.'); return; }
    syncLock.current = true;
    setSyncBusy(true);
    setSyncMessage('Sincronizando...');
    try {
      // Revalidar la cuenta antes de enviar; no confiar en un perfil local antiguo.
      const profile = await getCurrentProfile();
      if (!profile || profile.id !== user.id || profile.role !== user.role) {
        throw new Error('La sesión ya no es válida para este usuario. No se enviaron registros.');
      }
      const pushed = await syncPendingChanges(profile);
      const pulled = pushed.ok ? await pullFromSupabase(profile) : null;
      const pending = await getPendingInventorySummary();
      const ok = pushed.ok && pulled?.ok !== false && pending.total === 0;
      setSyncMessage([pushed.message, pulled?.message, 'Pendientes locales: ' + pending.total].filter(Boolean).join(' '));
      if (ok) setLastSync(new Date().toISOString());
      window.dispatchEvent(new CustomEvent('inventario-sync-completed', { detail: { ok } }));
    } catch (error) {
      setSyncMessage('No se completó la sincronización: ' + error.message);
      window.dispatchEvent(new CustomEvent('inventario-sync-completed', { detail: { ok: false } }));
    } finally {
      syncLock.current = false;
      setSyncBusy(false);
    }
  }

  function openCount(campaignId, locationId, group) {
    setCountTarget({ campaignId, locationId, group });
    setView('count');
  }

  function openReconciliation(campaignId) {
    setSelectedCampaignId(campaignId);
    setView('reconciliation');
  }

  if (booting) return <div className="loading-screen">Cargando Inventario Almacén...</div>;
  if (!user) return <LoginPage onLogin={handleLogin} initialError={syncMessage} />;

  return (
    <Layout
      user={user}
      view={view}
      setView={(next) => { if (countNavigationGuard.current && !countNavigationGuard.current.allowNavigation()) return; setView(next); setCountTarget(null); }}
      onLogout={handleLogout}
      onSync={handleSync}
      syncBusy={syncBusy}
      syncMessage={syncMessage}
      onlineMode={isSupabaseConfigured}
    >
      {view === 'sync-center' && <SyncCenterPage user={user} onSync={handleSync} syncBusy={syncBusy} lastSync={lastSync} onlineMode={isSupabaseConfigured} />}
      {view === 'inventory-control' && user.role === 'admin' && <InventoryControlPage onOpenReconciliation={openReconciliation} />}
      {view === 'admin' && <AdminDashboard user={user} onOpenReconciliation={openReconciliation} />}
      {view === 'counter' && <CounterDashboard user={user} onOpenCount={openCount} />}
      {view === 'count' && countTarget && (
        <CountPage
          key={countTarget.campaignId+':'+countTarget.locationId}
          user={user}
          navigationGuard={countNavigationGuard}
          campaignId={countTarget.campaignId}
          locationId={countTarget.locationId}
          selectedGroup={countTarget.group}
          onBack={() => setView('counter')}
        />
      )}
      {view === 'reconciliation' && <ReconciliationPage selectedCampaignId={selectedCampaignId} />}
      {view === 'quick-lookup' && <QuickLookupPage user={user} />}
      {view === 'reference-inventory' && <ReferenceInventoryPage user={user} />}
      {view === 'picking' && <Suspense fallback={<div className="panel-card">Cargando módulo de picking...</div>}><PickingPage user={user} onGoToInventory={() => setView('reference-inventory')} /></Suspense>}
      {view === 'difference-review' && <DifferenceReviewPage user={user} />}
      {view === 'users' && <UsersPage />}
    </Layout>
  );
}
