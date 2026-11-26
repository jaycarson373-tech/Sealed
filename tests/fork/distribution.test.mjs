import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair,VersionedTransaction} from '@solana/web3.js';
import {address,getTransactionDecoder} from '@solana/kit';
import {FailedTransactionMetadata} from 'litesvm';
import {independentFork,pub} from './independent-harness.mjs';
import {distributionQueue,deliveryInstructions} from '../../lib/distribution.mjs';
import {prepareDelivery,distributionLimits,reserveDelivery,reconcileDelivery} from '../../lib/airdrop-runner.mjs';

test('every 1–60 minute window is enforced on chain; 1% maximum cannot be bypassed by custom instructions',async()=>{
 const s=await independentFork(),c=s.client;
 assert.equal(s.config.maxCapBps,100);
 for(const capBps of [101,1000]){
  const p=await c.fileIx(pub(s.bank),s.config,{...s.terms,capBps});s.execute([p.ix],[s.bank],'reject cap above 1%',true);
 }
 for(let minutes=1;minutes<=60;minutes++){
  const cfg=await c.decodeConfig(s.readAccount(await c.configAddress()));
  const p=await c.fileIx(pub(s.bank),cfg,{...s.terms,duration:minutes*60});
  s.execute([p.ix],[s.bank],`file ${minutes} minutes`);
  const book=await c.decodeOffering(s.readAccount(p.offering),p.offering);
  assert.equal(book.closesAt-book.createdAt,minutes*60);assert.equal(book.capBps,100);assert.equal(BigInt(book.walletCap),BigInt(book.tokenSupply)/100n);
 }
 const cfg=await c.decodeConfig(s.readAccount(await c.configAddress()));
 for(const duration of [59,61,3599,3660]){const p=await c.fileIx(pub(s.bank),cfg,{...s.terms,duration});s.execute([p.ix],[s.bank],'reject invalid window',true);}
});

test('delivery worker executes real beneficiary drops after atomic Pump launch and recovers a lost RPC response without a second payment',async()=>{
 const s=await independentFork(),c=s.client;
 s.execute([s.ix],[s.bank],'file');let book=await s.read();
 for(const who of [s.a,s.b])s.execute([await c.commitIx(pub(who),book,50_000_000n)],[who],'virtual curve deposit');
 book=await s.read();
 const first=await s.position(s.a);
 assert.ok(BigInt(first.weight)<=BigInt(book.walletCap));
 s.execute([await c.commitIx(pub(s.a),book,300_000_000n)],[s.a],'cumulative 1% cap',true);
 const mint=Keypair.generate(),ix=await c.launchIx(pub(s.bank),pub(mint),book,s.config,s.pumpGlobal);
 await s.load(ix.accounts.map(a=>a.address));let clock=s.svm.getClock();clock.unixTimestamp=BigInt(book.closesAt);s.svm.setClock(clock);
 s.execute([ix],[s.bank,mint],'atomic Pump launch');book=await s.read();
 const rows=await Promise.all([s.a,s.b].map(async who=>{const key=await c.positionAddress(book.address,pub(who));return {pubkey:key,account:s.readAccount(key)};}));
 const queue=await distributionQueue(book,rows,c);assert.equal(queue.length,2);
 await assert.rejects(()=>distributionQueue(book,[rows[0],rows[0]],c),/identity/);
 await assert.rejects(()=>distributionQueue(book,[{...rows[0],pubkey:pub(s.bank)}],c),/identity/);
 const items=await deliveryInstructions(pub(s.bank),book,queue,c),limits=distributionLimits('20000000','10000000','10000','50000000');
 let journal={days:{},launches:{}},sent=0,maxWire=0,receipt=null,saved=null;
 const token=(key)=>{const a=s.readAccount(key);return a?Buffer.from(a.data[0],'base64').readBigUInt64LE(64):0n;};
 for(const item of items){
  const destination=await c.tokenAddress(book.mint,item.beneficiary);
  const read=async(method,params)=>{
   if(method==='getLatestBlockhash')return {value:{blockhash:s.svm.latestBlockhash(),lastValidBlockHeight:1000}};
   if(method==='getFeeForMessage')return {value:5000};
   if(method==='getMinimumBalanceForRentExemption')return Number(s.svm.minimumBalanceForRentExemption(BigInt(params[0])));
   if(method==='getBalance')return {value:Number(s.svm.getBalance(address(params[0])))};
   if(method==='simulateTransaction'){
    s.svm.withSigverify(false);const sim=s.svm.simulateTransaction(getTransactionDecoder().decode(Buffer.from(params[0],'base64')));s.svm.withSigverify(true);
    if(sim instanceof FailedTransactionMetadata)throw Error(sim.err()+'\n'+sim.meta().logs().join('\n'));
    const payer=sim.postAccounts().find(a=>a.address===pub(s.bank));
    return {value:{err:null,logs:sim.meta().logs(),unitsConsumed:Number(sim.meta().computeUnitsConsumed()),accounts:[{lamports:Number(payer.lamports)}]}};
   }
   if(method==='getSignatureStatuses')return {value:[receipt?{confirmationStatus:'finalized',err:null}:null]};
   if(method==='getBlockHeight')return 5;
   if(method==='getAccountInfo')return {value:s.readAccount(params[0])};
   if(method==='getTransaction')return receipt;
   if(method==='sendTransaction'){
    sent++;const wire=Buffer.from(params[0],'base64');maxWire=Math.max(maxWire,wire.length);const decoded=VersionedTransaction.deserialize(wire),keys=decoded.message.staticAccountKeys.map(k=>k.toBase58());
    const before=s.svm.getBalance(address(pub(s.bank))),beforeTokens=token(destination);
    const result=s.svm.sendTransaction(getTransactionDecoder().decode(wire));if(result instanceof FailedTransactionMetadata)throw Error(result.err()+'\n'+result.meta().logs().join('\n'));
    receipt={transaction:{signatures:[journal.pending.signature],message:{accountKeys:keys}},meta:{err:null,preBalances:[Number(before)],postBalances:[Number(s.svm.getBalance(address(pub(s.bank))))],preTokenBalances:beforeTokens?[{accountIndex:keys.indexOf(destination),mint:book.mint,owner:item.beneficiary,uiTokenAmount:{amount:String(beforeTokens)}}]:[],postTokenBalances:[{accountIndex:keys.indexOf(destination),mint:book.mint,owner:item.beneficiary,uiTokenAmount:{amount:String(token(destination))}}]}};
    throw Error('Lost RPC response after successful synthetic delivery');
   }
   throw Error(method);
  };
  receipt=null;
  const balanceBefore=s.svm.getBalance(address(pub(s.bank)));
  const blockedLimits={...limits,minBalance:balanceBefore};
  await assert.rejects(()=>prepareDelivery({read,signer:s.bank,book,item,lookupTable:{address:pub(s.bank),addresses:[]},limits:blockedLimits}),/balance floor/);
  assert.equal(s.svm.getBalance(address(pub(s.bank))),balanceBefore);
  const pending=await prepareDelivery({read,signer:s.bank,book,item,lookupTable:{address:pub(s.bank),addresses:[]},limits});
  reserveDelivery(journal,pending,limits);const save=async j=>{saved=JSON.stringify(j);};await save(journal);
  await assert.rejects(()=>reconcileDelivery({limits,read,journal,save}),/Lost RPC response/);
  journal=JSON.parse(saved);assert.equal(await reconcileDelivery({limits,read,journal,save}),'delivered');assert.equal(token(destination),BigInt(item.tokens));assert.equal(s.readAccount(item.position),null);
  const payerDebit=balanceBefore-s.svm.getBalance(address(pub(s.bank)));
  assert.ok(payerDebit<=BigInt(pending.reserve));assert.ok(s.svm.getBalance(address(pub(s.bank)))>=limits.minBalance);
 }
 assert.equal(sent,2);assert.ok(maxWire<=1232);assert.equal(journal.pending,undefined);
 console.log(JSON.stringify({scope:'ISOLATED_AUTOMATIC_DISTRIBUTION',publicTransactions:false,recipients:2,transactions:sent,maxWire,payerDebits:journal.days}));
});
