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
import { getPendingInventorySummary,listGroupConflicts,bindOperationalDatabase,accountCacheEnabled,blockOperationalDatabase } from './lib/db.js';
import SyncCenterPage from './pages/SyncCenterPage.jsx';
import InventoryControlPage from './pages/InventoryControlPage.jsx';
import EvidenceGalleryPage from './pages/EvidenceGalleryPage.jsx';
import CountConflictDialog from './components/CountConflictDialog.jsx';
import CountHistoryPage from './pages/CountHistoryPage.jsx';
import {photoRemoteEnabled,syncPhotoEvidence} from './lib/photoRemote.js';
import { isSupabaseConfigured,supabase } from './lib/supabaseClient.js';
import {offlineReopenEnabled,rememberVerifiedOfflineAccess,restoreOfflineAccess,clearOfflineGrant} from './lib/offlineAccess.js';
import {sdkSessionIdentity,sessionChanged} from './lib/offlineAccessRules.js';
import { pullFromSupabase, syncPendingChanges } from './lib/remoteSync.js';
import {syncFullyConfirmed} from './lib/syncCompletionRules.js';
import {selectableReportPeriods,reportPeriod} from './lib/inventoryPeriodRules.js';
import {useInventoryScope} from './lib/useInventoryScope.js';
import {getCampaign} from './lib/db.js';

const USER_KEY = 'inventario-almacen-user';
const PickingPage = lazy(() => import('./pages/PickingPage.jsx'));

export default function App() {
  const [user, setUser] = useState(null);
  const inventoryScope=useInventoryScope(user);
  const [view, setView] = useState('admin');
  const [lookupPeriod,setLookupPeriod]=useState('all');
  const [reportId,setReportId]=useState(null);
  const [countTarget, setCountTarget] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [booting, setBooting] = useState(true);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [conflictDialog,setConflictDialog]=useState(null);
  const syncLock = useRef(false);
  const countNavigationGuard = useRef(null);
  const backgroundPull=useRef(null);
  const [offlineResumed,setOfflineResumed]=useState(false);
  const [sessionBlocked,setSessionBlocked]=useState(false);
  const sessionIdentity=useRef(null);
  const sessionBlockedRef=useRef(false);
  function lockSession(){
    sessionBlockedRef.current=true;clearOfflineGrant();blockOperationalDatabase();setSessionBlocked(true);
  }
  useEffect(()=>{
    if(!accountCacheEnabled)return;
    const {data}=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT')clearOfflineGrant();
      if(sessionChanged(sessionIdentity.current,event,sdkSessionIdentity(session)))lockSession();
    });
    return()=>data.subscription.unsubscribe();
  },[]);

  // La validación de la sesión es lo único que bloquea la pantalla inicial.
  // La descarga de campañas puede tardar mucho; se ejecuta después de abrir.
  function refreshInBackground(profile, isCurrent = () => true) {
    if (!isSupabaseConfigured || !profile || sessionBlockedRef.current) return;

    // No esperamos aquí: la interfaz ya puede utilizar la copia en IndexedDB.
    const operation=Promise.resolve()
      .then(() => sessionBlockedRef.current?{ok:false,message:'Sesión modificada'}:pullFromSupabase(profile))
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
          if(offlineReopenEnabled&&navigator.onLine===false){
            const restored=await restoreOfflineAccess();
            if(!active)return;
            if(!restored)throw Error('No hay una sesión local vigente. Conéctate para validar tu cuenta. Tus registros guardados se conservan.');
            await bindOperationalDatabase(restored.profile);
            if(!active||sessionBlockedRef.current)return;
            sessionIdentity.current=restored.identity;
            setOfflineResumed(true);setUser(restored.profile);setView('counter');
            setSyncMessage('Sesión recuperada sin conexión. Solo conteo y respaldo local. Cuando vuelva la red, pulsa Sincronizar para validar tu cuenta.');
            return;
          }
          const profile = await getCurrentProfile();
          if (!active) return;
          if (profile) {
            await bindOperationalDatabase(profile);
            const identity=await rememberVerifiedOfflineAccess(profile);
            if(!active||sessionBlockedRef.current)return;
            sessionIdentity.current=identity||{userId:profile.id};
            setUser(profile);
            setView(profile.role === 'admin' ? 'admin' : 'counter');
            setBooting(false); // Abrir antes de descargar el inventario remoto.
            refreshInBackground(profile, () => active);
            return;
          }
          clearOfflineGrant();
        } else {
          const stored = localStorage.getItem(USER_KEY);
          if (stored && active) {
            const parsed = JSON.parse(stored);
            setUser(parsed);
            setView(parsed.role === 'admin' ? 'admin' : 'counter');
          }
        }
      } catch (error) {
        if (active){if(navigator.onLine)clearOfflineGrant();setSyncMessage(error.message);}
      } finally {
        if (active) setBooting(false);
      }
    }

    init();
    return () => { active = false; };
  }, []);

  async function handleLogin(data) {
    if(isSupabaseConfigured){
      if(!data)throw Error('No se confirmó el perfil de la cuenta.');
      await bindOperationalDatabase(data);
      const identity=await rememberVerifiedOfflineAccess(data);
      if(sessionBlockedRef.current)throw Error('La sesión cambió. Vuelve a abrir la aplicación.');
      sessionIdentity.current=identity||{userId:data.id};
      setOfflineResumed(false);
    }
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
        clearOfflineGrant();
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

  async function handleSync(full = false) {
    if (!user || syncLock.current || !isSupabaseConfigured || sessionBlockedRef.current) return;
    if (countNavigationGuard.current?.hasDraft()) { setSyncMessage('Guarda o descarta el borrador de conteo rápido antes de sincronizar.'); return; }
    if (!navigator.onLine) { setSyncMessage('Sin red. Los cambios permanecen en el dispositivo.'); return; }
    syncLock.current = true;
    const startedAt=Date.now();
    setSyncBusy(true);
    setSyncMessage(full===true?'Sincronización completa en curso...':'Sincronizando cambios...');
    try {
      // Revalidar la cuenta antes de enviar; no confiar en un perfil local antiguo.
      const profile = await getCurrentProfile();
      if (!profile || profile.id !== user.id || profile.role !== user.role) {
        if(accountCacheEnabled)lockSession();
        throw new Error('La sesión ya no es válida para este usuario. No se enviaron registros.');
      }
      if(sessionBlockedRef.current)throw Error('La sesión cambió. No se iniciará el envío.');
      const identity=await rememberVerifiedOfflineAccess(profile);
      if(sessionBlockedRef.current|| (offlineResumed&&!identity))throw Error('No se confirmó la identidad de la sesión. No se enviaron registros.');
      if(identity&&sessionChanged(sessionIdentity.current,'SIGNED_IN',identity)){lockSession();throw Error('La sesión cambió. No se enviaron registros.');}
      if(identity)sessionIdentity.current=identity;
      setOfflineResumed(false);
      const pushed = await syncPendingChanges(profile);
      if(sessionBlockedRef.current)throw Error('La sesión cambió durante el envío. Revisa pendientes después de volver a ingresar.');
      const pulled = pushed.ok ? await pullFromSupabase(profile,{full:full===true}) : null;
      let photoMessage='',photosConfirmed=!photoRemoteEnabled;
      if(pushed.ok&&pushed.conflictCount&&photoRemoteEnabled)photoMessage='Envío automático de fotos diferido hasta resolver los conflictos.';
      if(pushed.ok&&!pushed.conflictCount&&photoRemoteEnabled&&!sessionBlockedRef.current){
        try{
          const photos=await syncPhotoEvidence(profile);
          photosConfirmed=photos.failed.length===0;
          photoMessage='Fotos: '+photos.confirmed+' enviadas y verificadas, '+photos.already+' confirmadas antes, '+photos.failed.length+' pendientes.';
          if(photos.failed.length)photoMessage+=' Revisa Fotografías locales para reintentar. '+photos.failed[0].message;
        }catch(error){photoMessage='Fotografías pendientes de revisión: '+error.message;}
      }
      const [pending,conflicts]=await Promise.all([getPendingInventorySummary(),listGroupConflicts()]);
      if(pushed.conflictCount){const first=conflicts.find(row=>row.remote?.updated_at);if(first)setConflictDialog(first);}
      const ok=syncFullyConfirmed({pushed,pulled,pending:pending.total,conflicts:conflicts.length,photosConfirmed,sessionValid:!sessionBlockedRef.current});
      setSyncMessage([ok?'Sincronización completamente confirmada.':'Sincronización incompleta: revisa los resultados antes de cerrar el inventario.',pushed.message, pulled?.message, photoMessage, 'Pendientes locales: ' + pending.total+'. Duración: '+((Date.now()-startedAt)/1000).toFixed(1)+' s.'].filter(Boolean).join(' '));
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

  async function openReconciliation(campaignId,historicalPeriodId) {
    if(historicalPeriodId&&reportPeriod(inventoryScope.periods,historicalPeriodId)?.status==='archived'&&user.role==='admin'){setReportId(historicalPeriodId);setSelectedCampaignId(campaignId);setView('reconciliation');return;}
    if(inventoryScope.enabled){
      const campaign=await getCampaign(campaignId);
      if(!campaign||!reportPeriod(inventoryScope.periods,campaign.inventory_period)){setSyncMessage('La campaña no pertenece a un inventario consultable verificado.');return;}
      setReportId(campaign.inventory_period);
    }
    setSelectedCampaignId(campaignId);
    setView('reconciliation');
  }

  if(sessionBlocked)return <div className="loading-screen"><div><h2>Sesión modificada</h2><p>Por seguridad se bloqueó el acceso. Los conteos guardados siguen en su base local. Los borradores no guardados podrían perderse.</p><button type="button" className="primary-button" onClick={()=>window.location.reload()}>Volver a abrir la aplicación</button></div></div>;
  if (booting) return <div className="loading-screen">Cargando Inventario Almacén...</div>;
  if (!user) return <LoginPage onLogin={handleLogin} initialError={syncMessage} />;

  const scopedView=['counter','inventory-control','reconciliation','difference-review'].includes(view);
  const isReport=user.role==='admin'&&['inventory-control','reconciliation','difference-review'].includes(view);
  const reportPeriods=selectableReportPeriods(inventoryScope.periods);
  const selectedReport=reportId!==null?reportPeriod(reportPeriods,reportId):reportPeriod(reportPeriods,inventoryScope.id)||(reportPeriods.length===1?reportPeriods[0]:null);
  const historical=isReport&&selectedReport?.status==='archived';
  const periodId=inventoryScope.enabled?(isReport?selectedReport?.id||'':inventoryScope.id):undefined;
  const scopeReady=!inventoryScope.enabled||Boolean(periodId);
  return (
    <Layout
      user={user}
      view={view}
      setView={(next) => { if(offlineResumed&&!['counter','sync-center','count'].includes(next))return; if (countNavigationGuard.current && !countNavigationGuard.current.allowNavigation()) return; setLookupPeriod('all'); setSelectedCampaignId(''); setView(next); setCountTarget(null); }}
      onLogout={handleLogout}
      onSync={handleSync}
      syncBusy={syncBusy}
      syncMessage={syncMessage}
      onlineMode={isSupabaseConfigured}
      offlineResumed={offlineResumed}
    >
      {inventoryScope.enabled&&scopedView&&<section className="panel-card wide-card"><label>{isReport?'Inventario a consultar':'Inventario de trabajo'}<select value={periodId||''} onChange={e=>{if(isReport)setReportId(e.target.value);else inventoryScope.select(e.target.value);setSelectedCampaignId('');}} disabled={!inventoryScope.ready||syncBusy}><option value="">{isReport?'Selecciona un inventario':'Selecciona un inventario activo'}</option>{(isReport?reportPeriods:inventoryScope.active).map(p=><option key={p.id} value={p.id}>{p.name} · {p.status==='archived'?'Histórico':'Activo'}</option>)}</select></label>{historical&&<p className="info-box">Histórico de solo lectura. Se consulta desde el servidor cuando se solicita; no se descarga durante la sincronización de conteos.</p>}<p>{inventoryScope.error||(inventoryScope.offline?'Inventarios de la última verificación en línea. Los conteos pendientes se conservan; el servidor comprobará el estado al sincronizar.':'Los indicadores y conteos de esta pantalla pertenecen únicamente al inventario seleccionado.')}</p></section>}
      {view === 'sync-center' && <SyncCenterPage user={user} onSync={handleSync} onFullSync={()=>handleSync(true)} syncBusy={syncBusy} lastSync={lastSync} onlineMode={isSupabaseConfigured} offlineResumed={offlineResumed} onReviewConflict={row=>setConflictDialog(row)} />}
      {conflictDialog&&<CountConflictDialog key={conflictDialog.id} user={user} row={conflictDialog} onClose={()=>setConflictDialog(null)} onResolved={async()=>{setConflictDialog(null);await handleSync();}} onRefresh={async()=>{const rows=await listGroupConflicts();setConflictDialog(rows.find(r=>r.id===conflictDialog.id)||null);}}/>}
      {view==='count-history'&&user.role==='admin'&&!offlineResumed&&<CountHistoryPage user={user}/>}
      {view === 'inventory-control' && user.role === 'admin' && scopeReady && <InventoryControlPage key={(periodId||'legacy')+':'+Boolean(historical)} periodId={periodId} historical={historical} user={user} onOpenReconciliation={openReconciliation} />}
      {view === 'admin' && <AdminDashboard user={user} onOpenReconciliation={openReconciliation} onOpenLookup={id=>{setLookupPeriod(id);setView('quick-lookup');}} />}
      {view === 'counter' && scopeReady && <CounterDashboard key={periodId||'legacy'} periodId={periodId} user={user} onOpenCount={openCount} offlineResumed={offlineResumed} />}
      {view === 'count' && countTarget && (
        <CountPage
          key={countTarget.campaignId+':'+countTarget.locationId}
          user={user}
          navigationGuard={countNavigationGuard}
          campaignId={countTarget.campaignId}
          locationId={countTarget.locationId}
          selectedGroup={countTarget.group}
          periodId={periodId}
          activePeriods={inventoryScope.active}
          offlineResumed={offlineResumed}
          onBack={() => setView('counter')}
        />
      )}
      {view === 'reconciliation' && scopeReady && <ReconciliationPage key={(periodId||'legacy')+':'+Boolean(historical)} periodId={periodId} historical={historical} user={user} selectedCampaignId={selectedCampaignId} />}
      {view === 'photo-gallery' && user.role==='admin' && photoRemoteEnabled && <EvidenceGalleryPage user={user}/>}
      {view === 'quick-lookup' && <QuickLookupPage key={lookupPeriod} user={user} initialPeriod={lookupPeriod} />}
      {view === 'reference-inventory' && <ReferenceInventoryPage user={user} />}
      {view === 'picking' && <Suspense fallback={<div className="panel-card">Cargando módulo de picking...</div>}><PickingPage user={user} onGoToInventory={() => setView('reference-inventory')} /></Suspense>}
      {view === 'difference-review' && scopeReady && <DifferenceReviewPage key={(periodId||'legacy')+':'+Boolean(historical)} periodId={periodId} historical={historical} user={user} />}
      {view === 'users' && <UsersPage />}
    </Layout>
  );
}
