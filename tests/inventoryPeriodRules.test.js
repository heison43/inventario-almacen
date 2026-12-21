import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCycleDraft,validateGeneralDraft,activeInventoryPeriods,requireActiveInventoryPeriod,campaignsForPeriod,campaignInActivePeriod,makeActiveWriteScope,partitionPendingQueue,backupCampaignMatches,visibleLookupCampaigns,selectableReportPeriods,reportPeriod,scopeHistoricalRows} from '../src/lib/inventoryPeriodRules.js';
test('valid cycle draft uses only accepted input fields; identity and state belong to server',()=>{
 const value=validateCycleDraft({name:'  Alto valor  ',category:'high_value',cut_date:'2026-12-21',notes:'  Piloto  ',id:'2026',kind:'general',status:'archived'});
 assert.deepEqual(value,{name:'Alto valor',category:'high_value',cut_date:'2026-12-21',notes:'Piloto'});
 for(const x of ['','2026-02-30','2026-13-01'])assert.throws(()=>validateCycleDraft({...value,cut_date:x}),/fecha/);
 assert.throws(()=>validateCycleDraft({...value,category:'invalid'}),/clasificación/);
});
test('multiple active cycles are independently selectable; planned and archived are not writable',()=>{
 const periods=[{id:'2026',kind:'general',status:'archived'},{id:'2027',kind:'general',status:'active'},{id:'C1',kind:'cyclic',status:'active'},{id:'C2',kind:'cyclic',status:'active'},{id:'C3',kind:'cyclic',status:'planned'}];
 assert.deepEqual(activeInventoryPeriods(periods).map(p=>p.id),['2027','C1','C2']);
 assert.equal(requireActiveInventoryPeriod(periods,'C2').id,'C2');
 for(const id of ['2026','C3','missing',''])assert.throws(()=>requireActiveInventoryPeriod(periods,id),/activo y verificado/);
});

test('operational scope never interprets empty selection as all, and never mixes exercises',()=>{
 const rows=[{id:'a',inventory_period:'C1'},{id:'b',inventory_period:'C2'},{id:'historical',inventory_period:'2026'},{id:'legacy'}];
 const periods=[{id:'C1',kind:'cyclic',status:'active'},{id:'C2',kind:'cyclic',status:'active'},{id:'2026',kind:'general',status:'archived'}];
 assert.deepEqual(campaignsForPeriod(rows,'C1'),[rows[0]]);assert.deepEqual(campaignsForPeriod(rows,''),[]);assert.equal(campaignsForPeriod(rows,undefined).length,4);
 assert.equal(campaignInActivePeriod(rows[0],'C1',periods),true);
 for(const row of rows.slice(1))assert.equal(campaignInActivePeriod(row,'C1',periods),false);
 assert.equal(campaignInActivePeriod(rows[2],'2026',periods),false);
});
test('cola protege históricos, huérfanos y desajustes de período; permite otros inventarios activos',()=>{
 const periods=[{id:'2026',kind:'general',status:'archived'},{id:'A',kind:'cyclic',status:'active'},{id:'B',kind:'cyclic',status:'active'}];
 const local=[{id:'a',inventory_period:'A'},{id:'b',inventory_period:'B'},{id:'old',inventory_period:'2026'},{id:'legacy'},{id:'wrong',inventory_period:'B'},{id:'new',inventory_period:'A'}];
 const remote=[...local.filter(c=>c.id!=='new'&&c.id!=='wrong'),{id:'wrong',inventory_period:'A'}];
 const scope=makeActiveWriteScope(periods,local,remote);
 const rows=local.map(c=>({id:c.id+'-row',campaign_id:c.id}));
 const queue={groups:rows,found:[],locations:[rows[2]],deletes:[rows[3]]};
 const result=partitionPendingQueue(queue,scope);
 assert.deepEqual(result.ready.groups.map(r=>r.campaign_id),['a','b']);
 assert.equal(result.totalHeld,6);assert.equal(queue.groups.length,6);
 assert.equal(scope.permits('new',{newImport:true}),true);assert.equal(scope.permits('new'),false);
 scope.confirmImport(local[5]);assert.equal(scope.permits('new'),true);
 assert.equal(scope.permits('wrong',{newImport:true}),false);assert.equal(scope.permits('legacy',{newImport:true}),false);
});
test('ABC is unavailable for new cycle creation',()=>{assert.throws(()=>validateCycleDraft({name:'ABC fixture',category:'abc',cut_date:'2026-12-19'}),/clasificación/);});
test('backup recovery requires exact original active period',()=>{
 const local={id:'c',inventory_period:'C1'},scope={permits:id=>id==='c'};
 assert.equal(backupCampaignMatches(local,local,scope),true);
 assert.equal(backupCampaignMatches({...local,inventory_period:'C2'},local,scope),false);
 assert.equal(backupCampaignMatches({id:'c'},local,scope),false);
 assert.equal(backupCampaignMatches(local,local,{permits:()=>false}),false);
});
test('normal counter lookup hides active blind campaigns, not archived ones',()=>{
 const periods=[{id:'C1',status:'active',kind:'cyclic'},{id:'2026',status:'archived',kind:'general'}];
 const campaigns=[{id:'a',inventory_period:'C1',blind_count:true},{id:'b',inventory_period:'2026',blind_count:true},{id:'c',inventory_period:'C1',blind_count:false}];
 assert.deepEqual(visibleLookupCampaigns(campaigns,periods,'contador').map(c=>c.id),['b','c']);
 assert.deepEqual(visibleLookupCampaigns(campaigns,periods,'admin'),campaigns);
});

test('general inventories allow personalized names and dates, not client identities or status',()=>{
 assert.deepEqual(validateGeneralDraft({name:' General enero 2027 ',cut_date:'2027-01-10',notes:' alcance ',id:'2026',status:'active'}),{name:'General enero 2027',cut_date:'2027-01-10',notes:'alcance'});
 assert.throws(()=>validateGeneralDraft({name:'General',cut_date:'2027-02-30'}),/fecha/);
});

test('archived exercises are consultable but never writable',()=>{const p=[{id:'old',kind:'general',status:'archived'},{id:'new',kind:'general',status:'active'},{id:'future',kind:'general',status:'planned'},{id:'cancel',kind:'cyclic',status:'cancelled'}];assert.deepEqual(selectableReportPeriods(p).map(x=>x.id),['old','new']);assert.equal(reportPeriod(p,'old').status,'archived');assert.equal(reportPeriod(p,'future'),null);assert.throws(()=>requireActiveInventoryPeriod(p,'old'));assert.equal(makeActiveWriteScope(p,[{id:'a',inventory_period:'old'}],[{id:'a',inventory_period:'old'}]).permits('a'),false);});
test('historical response is restricted to requested campaigns and never mutates source',()=>{const row={campaign_id:'a',physical_qty:0};assert.deepEqual(scopeHistoricalRows([row],['a']),[{...row,sync_status:'synced'}]);assert.equal(row.sync_status,undefined);assert.throws(()=>scopeHistoricalRows([{campaign_id:'b'}],['a']),/fuera/);});
