import test from 'node:test';
import assert from 'node:assert/strict';
import {planCounterLocationWrite} from '../src/lib/locationWriteRules.js';
const user={email:'general@example.com',role:'contador'};
const remote={id:'l',campaign_id:'c',warehouse:'H',zone:'Z',location:'L',assigned_group:'grupo1',assigned_to:user.email,status:'asignada',updated_at:'2026-12-07T00:00:00Z',finished_at:null};
test('el contador solo publica estado y no toca asignaciones',()=>{
 const sent={...remote,status:'en_conteo'};
 assert.deepEqual(Object.keys(planCounterLocationWrite(sent,remote,user).patch).sort(),['finished_at','status','updated_at']);
 assert.throws(()=>planCounterLocationWrite(sent,{...remote,assigned_group:'grupo2'},user),/asignación/);
 assert.throws(()=>planCounterLocationWrite(sent,{...remote,assigned_to:'otro@example.com'},user),/cuenta/);
 assert.throws(()=>planCounterLocationWrite(sent,{...remote,status:'finalizada'},user),/finalizada/);
 assert.throws(()=>planCounterLocationWrite({...sent,status:'pendiente'},remote,user),/Estado/);
});
test('reintento de cierre ya confirmado solo si coincide exactamente',()=>{
 const closed={...remote,status:'finalizada',finished_at:'2026-12-07T01:00:00Z'};
 assert.equal(planCounterLocationWrite(closed,closed,user).confirmed,true);
 assert.throws(()=>planCounterLocationWrite({...closed,finished_at:'2026-12-07T02:00:00Z'},closed,user));
});

test('una ubicación encontrada sin iniciar puede confirmarse sin regresión de estado',()=>{
 const manual={...remote,id:'loc_found_c_L',status:'pendiente'};
 assert.equal(planCounterLocationWrite(manual,manual,user).confirmed,true);
 assert.throws(()=>planCounterLocationWrite(manual,{...manual,status:'en_conteo'},user));
});
