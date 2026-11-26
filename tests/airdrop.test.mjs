import {test} from 'node:test';
import assert from 'node:assert/strict';
import {distributionLimits,reserveDelivery,reconcileDelivery} from '../lib/airdrop-runner.mjs';
const limits=distributionLimits('10000','6000','1000','5000');
const pending={day:'2026-10-31',offering:'pool',position:'position',beneficiary:'backer',signature:'original-signature',wire:'original-signed-wire',lastValid:'100',reserve:'4000',payer:'payer',mint:'mint',destination:'ata',tokens:'7'};
test('delivery requires explicit budgets and reserves across all prior claims and pools',()=>{
 for(const n of [undefined,'',0,-1,'1.5'])assert.throws(()=>distributionLimits(n,'10'));
 const j={days:{'2026-10-31':'5000'},launches:{pool:'1000'}};
 reserveDelivery(j,pending,limits);
 assert.throws(()=>reserveDelivery(j,pending,limits),/Reconcile/);
 assert.throws(()=>reserveDelivery({days:{'2026-10-31':'7000'}},pending,limits),/budget/);
 assert.throws(()=>reserveDelivery({launches:{pool:'3000'}},pending,limits),/budget/);
});
test('an uncertain delivery re-broadcasts only the exact saved signed wire without reserving twice',async()=>{
 const j=reserveDelivery({},pending,limits),sent=[];
 const read=async(method,params)=>{if(method==='getSignatureStatuses')return {value:[null]};if(method==='getBlockHeight')return 50;if(method==='getBalance')return {value:9000};if(method==='sendTransaction'){sent.push(params[0]);return pending.signature;}throw Error(method);};
 for(let i=0;i<2;i++)assert.equal(await reconcileDelivery({limits,read,journal:j,save:async()=>{}}),'submitted');
 assert.deepEqual(sent,['original-signed-wire','original-signed-wire']);assert.equal(j.pending.reserve,'4000');assert.equal(j.days,undefined);
});
test('expired unknown deliveries never create a replacement payment',async()=>{
 const j=reserveDelivery({},pending,limits);
 const read=async method=>method==='getSignatureStatuses'?{value:[null]}:method==='getBlockHeight'?101:method==='getAccountInfo'?{value:{owner:'program'}}:assert.fail('No send allowed');
 await assert.rejects(()=>reconcileDelivery({limits,read,journal:j,save:async()=>{}}),/historical reconciliation/);
 assert.equal(j.pending.signature,pending.signature);
});
test('a closed position with missing historical RPC status consumes the reservation conservatively',async()=>{
 const j=reserveDelivery({},pending,limits);
 const read=async method=>method==='getSignatureStatuses'?{value:[null]}:method==='getBlockHeight'?101:method==='getAccountInfo'?{value:null}:assert.fail('No send allowed');
 assert.equal(await reconcileDelivery({limits,read,journal:j,save:async()=>{}}),'effect-verified');
 assert.equal(j.days[pending.day],'4000');assert.equal(j.pending,undefined);
});
test('a delivery settling after midnight cannot bypass the new day’s shared budget',async()=>{
 const j=reserveDelivery({},pending,limits);
 const read=async method=>method==='getSignatureStatuses'?{value:[null]}:method==='getBlockHeight'?101:method==='getAccountInfo'?{value:null}:assert.fail('No send allowed');
 await reconcileDelivery({limits,read,journal:j,save:async()=>{},now:Date.parse('2026-11-01T00:01:00Z')});
 assert.equal(j.days['2026-10-31'],'4000');assert.equal(j.days['2026-11-01'],'4000');
 assert.throws(()=>reserveDelivery(j,{...pending,day:'2026-11-01',offering:'another',reserve:'7000'},limits),/budget/);
});
test('success requires exact tokens delivered to the original beneficiary and a closed position',async()=>{
 const make=(owner='backer',amount='7')=>async method=>{
  if(method==='getSignatureStatuses')return {value:[{confirmationStatus:'finalized',err:null}]};
  if(method==='getAccountInfo')return {value:null};
  if(method==='getTransaction')return {transaction:{signatures:[pending.signature],message:{accountKeys:['payer','ata']}},meta:{err:null,preBalances:[10000],postBalances:[7000],preTokenBalances:[],postTokenBalances:[{accountIndex:1,mint:'mint',owner,uiTokenAmount:{amount}}]}};
  assert.fail('No replay');
 };
 for(const read of [make('thief'),make('backer','6')]){
  const j=reserveDelivery({},pending,limits);await assert.rejects(()=>reconcileDelivery({limits,read,journal:j,save:async()=>{}}),/beneficiary token receipt/);assert.ok(j.pending);
 }
 const j=reserveDelivery({},pending,limits);assert.equal(await reconcileDelivery({limits,read:make(),journal:j,save:async()=>{}}),'delivered');assert.equal(j.days[pending.day],'3000');assert.equal(j.launches.pool,'3000');assert.equal(j.pending,undefined);
});

test('delivery requires an explicit positive balance floor',()=>{
 for(const floor of [undefined,'',0,-1,'1.5'])assert.throws(()=>distributionLimits('10000','6000','1000',floor),/balance floor/);
 assert.equal(limits.minBalance,5000n);
});
test('saved delivery checks the current balance floor before every broadcast',async()=>{
 const j=reserveDelivery({},pending,limits);let balance=8999,sends=0;
 const read=async method=>{
  if(method==='getSignatureStatuses')return {value:[null]};
  if(method==='getBlockHeight')return 50;
  if(method==='getBalance')return {value:balance};
  if(method==='sendTransaction'){sends++;return pending.signature;}
  assert.fail(method);
 };
 await assert.rejects(()=>reconcileDelivery({limits,read,journal:j,save:async()=>{}}),/balance floor/);
 assert.equal(sends,0);assert.equal(j.pending.signature,pending.signature);
 balance=9000;assert.equal(await reconcileDelivery({limits,read,journal:j,save:async()=>{}}),'submitted');
 balance=8999;await assert.rejects(()=>reconcileDelivery({limits,read,journal:j,save:async()=>{}}),/balance floor/);
 assert.equal(sends,1);
});
