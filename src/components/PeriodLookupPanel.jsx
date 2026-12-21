import {useEffect,useRef,useState} from 'react';
import {listInventoryPeriods,queryInventoryPeriods,exportPeriodLookup} from '../lib/periodLookup.js';
import {formatNumber} from '../lib/utils.js';

export default function PeriodLookupPanel({user,initialPeriod='all'}){
 const [periods,setPeriods]=useState([]),[period,setPeriod]=useState(initialPeriod),[code,setCode]=useState(''),[result,setResult]=useState(null),[searched,setSearched]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef(0);
 useEffect(()=>{
  let active=true;
  listInventoryPeriods(user).then(p=>{if(active)setPeriods(p);}).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;request.current++;};
 },[user.id,user.role]);
 async function search(e){
  e.preventDefault();const token=++request.current;const material=code.trim();setBusy(true);setResult(null);setError('');
  try{const data=await queryInventoryPeriods(user,material,period);if(token===request.current){setResult(data);setSearched(material);}}
  catch(e){if(token===request.current)setError(e.message);}
  finally{if(token===request.current)setBusy(false);}
 }
 const show=n=>n==null||n===''?'—':formatNumber(n);
 const label=id=>periods.find(p=>p.id===id)?.name||id;
 return <section className="panel-card wide-card">
  <h2>Consulta por períodos de inventario</h2>
  <p>Consulta en línea, solo lectura. Los resultados corresponden al servidor y a tus permisos; no se mezclan con los conteos pendientes del dispositivo.</p>
  {period!=='all'&&periods.find(p=>p.id===period)?.status==='archived'&&<p className="info-box">Inventario histórico: consulta y exportación de solo lectura. Si no hay registros para el código, no se mostrarán cantidades.</p>}
  <form className="quick-search-box" onSubmit={search}>
   <label>Código exacto<input value={code} onChange={e=>{setCode(e.target.value);setResult(null);}} disabled={busy}/></label>
   <label>Período<select value={period} onChange={e=>{setPeriod(e.target.value);setResult(null);}} disabled={busy}><option value="all">Todos los períodos</option>{periods.map(p=><option key={p.id} value={p.id}>{p.name} · {p.kind==='cyclic'?'Cíclico':'General'}{p.cut_date?' · '+p.cut_date:''}{p.status==='archived'?' · Histórico':p.status==='planned'?' · Programado':''}</option>)}</select></label>
   <button type="submit" className="primary-button" disabled={busy||!code.trim()||!periods.length}>{busy?'Consultando...':'Buscar código'}</button>
   <button type="button" className="secondary-button" disabled={!result?.rows.length||busy} onClick={()=>{try{exportPeriodLookup(result,searched);}catch(e){setError(e.message);}}}>Exportar consulta</button>
  </form>
  {error&&<div className="info-box warning-box" role="alert">{error}</div>}
  {result&&<><h3>Resultado: {searched}</h3>{result.blindExcluded>0&&<p className="info-box">Se omitieron resultados de campañas activas con conteo ciego. Solicita la consulta al supervisor.</p>}<p>Físico y diferencia corresponden únicamente a registros contados. Los pendientes no se interpretan como cero. Si el mismo material y ubicación aparecen en varias campañas del período, se omiten los totales de esa unidad para evitar duplicar existencias.</p>
   {!result.rows.length?<p>No se encontraron registros visibles para el código y período seleccionados.</p>:<>
   <div className="responsive-table horizontal-scroll-area"><table><thead><tr><th>Período</th><th>UM</th><th>Registros</th><th>Pendientes</th><th>Sistema total</th><th>Sistema contado</th><th>Físico contado</th><th>Diferencia contada</th><th>Validación</th></tr></thead><tbody>
   {result.summary.map(x=><tr key={x.period+'::'+x.unit}><td>{x.name}</td><td>{x.unit}</td><td>{x.rows}</td><td>{x.pending}</td><td>{show(x.system)}</td><td>{show(x.countedSystem)}</td><td>{show(x.physical)}</td><td>{show(x.difference)}</td><td>{x.overlaps?x.overlaps+' ubicación(es) repetida(s) entre campañas; revisa el detalle':'Sin solapamientos detectados'}</td></tr>)}</tbody></table></div>
   <h3>Detalle por ubicación</h3><div className="responsive-table horizontal-scroll-area"><table><thead><tr><th>Período</th><th>Campaña</th><th>Almacén</th><th>Ubicación</th><th>Descripción</th><th>UM</th><th>Sistema</th><th>Físico</th><th>Diferencia</th><th>Estado</th></tr></thead><tbody>{result.rows.map((r,i)=><tr key={r.campaign_id+'::'+r.location+'::'+r.unit+'::'+i}><td>{label(r.inventory_period)}</td><td>{r.campaign_name}</td><td>{r.warehouse}</td><td>{r.location}</td><td>{r.material_name}</td><td>{r.unit}</td><td>{show(r.system_qty)}</td><td>{show(r.physical_qty)}</td><td>{show(r.difference)}</td><td>{r.status}</td></tr>)}</tbody></table></div>
   </>}</>}
 </section>;
}
