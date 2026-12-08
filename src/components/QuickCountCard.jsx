import { useState, useRef } from 'react';
import { validateQuickCount } from '../lib/quickCount.js';
import { formatNumber } from '../lib/utils.js';

function draftFrom(item) {
  return {
    physical_qty: String(item.count?.physical_qty ?? ''),
    condition_qty: String(item.count?.condition_qty ?? 0),
    material_condition: item.count?.material_condition || 'buen_estado',
    comment: item.count?.comment || ''
  };
}

export default function QuickCountCard({ item, index, total, conditions, closed, blind=false, onSave, onAdvance, onPrevious, onNext, onDirty, onBusy }) {
  const [draft,setDraft] = useState(() => draftFrom(item));
  const [message,setMessage] = useState('');
  const [saving,setSaving] = useState(false);
  const lock = useRef(false);

  function change(key,value) {
    setDraft(current => ({...current,[key]:value}));
    onDirty(true);
    setMessage('');
  }
  async function save(event) {
    event.preventDefault();
    if (closed || lock.current) return;
    lock.current = true;
    setSaving(true);
    onBusy(true);
    setMessage('');
    try {
      const patch = validateQuickCount(draft);
      const ok = await onSave(item,patch);
      if (!ok) { setMessage('No se confirmó el guardado local. Revisa el aviso y vuelve a intentar.'); return; }
      onDirty(false);
      setDraft({...patch,physical_qty:String(patch.physical_qty),condition_qty:String(patch.condition_qty)});
      setMessage('Guardado en este dispositivo. Sincroniza cuando haya conexión.');
      onAdvance();
    } catch (error) { setMessage(error.message); }
    finally { lock.current=false;setSaving(false);onBusy(false); }
  }

  return <section className="found-form quick-count-card" aria-label="Conteo rápido">
    <div className="section-title compact">
      <div><p>Material {index+1} de {total}</p><h2>{item.material_code}</h2><p className="quick-material-description">{item.material_name}</p></div>
      <strong>{item.unit || 'Sin UM'}</strong>
    </div>
    <progress value={index+1} max={total} style={{width:'100%'}} aria-label="Posición en la lista"/>
    <p>{!blind&&<>Sistema: <strong>{formatNumber(item.system_qty)}</strong> · </>}{item.count?.physical_qty == null ? 'Pendiente de contar' : 'Conteo registrado: '+formatNumber(item.count.physical_qty)}</p>
    {item.is_found && <p>Material encontrado físicamente. Sistema 0.</p>}
    <details><summary>Lotes registrados ({item.lots.length})</summary>
      {item.lots.map((lot,i)=><p key={i}>{lot.batch}{!blind&&<> · Sistema: {formatNumber(lot.system_qty)}</>}</p>)}
      <p>La cantidad física corresponde al total del código y unidad en esta ubicación.</p>
    </details>
    <form onSubmit={save}>
      <div className="form-grid">
        <label>Cantidad física
          <input type="text" inputMode="decimal" autoComplete="off" value={draft.physical_qty} disabled={closed||saving} onChange={e=>change('physical_qty',e.target.value)} placeholder="Sin contar" style={{fontSize:'1.6rem',minHeight:52}}/>
        </label>
        <button type="button" className="secondary-button" disabled={closed||saving} onClick={()=>change('physical_qty','0')}>No encontrado — ingresar 0</button>
        <label>Estado físico<select value={draft.material_condition} disabled={closed||saving} onChange={e=>change('material_condition',e.target.value)}>
          {conditions.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
        </select></label>
        <label>Cantidad afectada<input type="text" inputMode="decimal" value={draft.condition_qty} disabled={closed||saving} onChange={e=>change('condition_qty',e.target.value)}/></label>
        <label>Observaciones<textarea rows={2} value={draft.comment} disabled={closed||saving} onChange={e=>change('comment',e.target.value)}/></label>
      </div>
      {message && <div className="info-box" role="status">{message}</div>}
      <button type="submit" className="primary-button" style={{width:'100%',minHeight:52,marginBlock:12}} disabled={closed||saving}>{saving?'Guardando…':'Guardar y siguiente'}</button>
    </form>
    <div className="button-row">
      <button type="button" className="secondary-button" disabled={saving||index===0} onClick={onPrevious}>Anterior</button>
      <button type="button" className="secondary-button" disabled={saving||index>=total-1} onClick={onNext}>Siguiente sin guardar</button>
    </div>
    <p>Los cambios de esta tarjeta se guardan al pulsar Guardar y siguiente. Escanear no incrementa cantidades.</p>
  </section>;
}
