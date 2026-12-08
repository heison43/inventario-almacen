// Separación de caché por proyecto, cuenta y rol. No es cifrado ni autorización remota.
export function operationalDatabaseName(profile,projectUrl){
 const id=String(profile?.id||'').trim();
 const role=profile?.role;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!['admin','contador'].includes(role)||profile?.active!==true)throw Error('Se requiere una cuenta activa verificada.');
 let url;
 try{url=new URL(projectUrl);}catch{throw Error('Proyecto de Supabase no identificado.');}
 if(url.protocol!=='https:'&&url.hostname!=='localhost'&&url.hostname!=='127.0.0.1')throw Error('Proyecto sin conexión segura.');
 return 'inventario-almacen-account-v1:'+encodeURIComponent(url.origin+url.pathname.replace(/\/$/,''))+':'+id.toLowerCase()+':'+role;
}
export function assertSameCacheBinding(bound,next){
 if(bound&&bound!==next)throw Error('La base local está vinculada a otra sesión. Cierra y vuelve a abrir la aplicación antes de cambiar de cuenta.');
 return next;
}

export function createAccountCacheBinding({projectUrl,legacyName,stores,openDatabase}){
 let name=null;
 let bindingAttempt=null;
 return {
  get name(){return name;},
  async bind(profile){
   const next=operationalDatabaseName(profile,projectUrl);
   assertSameCacheBinding(name,next);
   if(name)return name;
   if(bindingAttempt){
    await bindingAttempt;
    assertSameCacheBinding(name,next);
    return name;
   }
   const attempt=(async()=>{
    const legacy=await openDatabase(legacyName);
    try{
     const tx=legacy.transaction(stores,'readonly');
     const pending=await Promise.all(stores.map(store=>tx.objectStore(store).index('sync_status').count('pending')));
     await tx.done;
     if(pending.some(n=>n>0))throw Error('Hay trabajo pendiente en la base local anterior. No se migró ni eliminó. Utiliza la versión anterior autorizada para respaldar y sincronizar antes de habilitar el piloto.');
    }finally{legacy.close();}
    const isolated=await openDatabase(next);
    isolated.close();
    name=next;
    return name;
   })();
   bindingAttempt=attempt;
   try{return await attempt;}finally{if(bindingAttempt===attempt)bindingAttempt=null;}
  }
 };
}
