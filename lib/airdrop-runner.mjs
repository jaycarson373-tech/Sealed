// Dedicated service only. No user deposits, mint creation, swaps or arbitrary instructions.
import {PublicKey,TransactionInstruction,TransactionMessage,VersionedTransaction,AddressLookupTableAccount,ComputeBudgetProgram} from '@solana/web3.js';
import {getBase58Decoder} from '@solana/kit';
import {createProtocol} from './protocol.mjs';
import {PROGRAM} from './constants.mjs';
const positive=(n,label)=>{if(!/^[1-9][0-9]*$/.test(String(n)))throw Error(label+' must be an explicit positive lamport limit.');return BigInt(n);};
const lamports=(n)=>{if(typeof n==='number'&&!Number.isSafeInteger(n))throw Error('Unsafe RPC balance.');if(!/^[0-9]+$/.test(String(n)))throw Error('Missing RPC balance.');return BigInt(n);};
export function distributionLimits(daily,perLaunch,maxFee='10000',minBalance) {
  return {daily:positive(daily,'Daily delivery cap'),perLaunch:positive(perLaunch,'Per-launch delivery cap'),maxFee:positive(maxFee,'Network fee cap'),minBalance:positive(minBalance,'Delivery balance floor')};
}
function requireDeliveryBalance(balance,reserve,limits) {
  const floor=positive(limits?.minBalance,'Delivery balance floor');
  if(lamports(balance)<lamports(reserve)+floor)throw Error('Delivery would cross the approved balance floor. Add no new payment.');
}
function totals(journal,day,offering){return {daily:lamports(journal.days?.[day]||'0'),launch:lamports(journal.launches?.[offering]||'0')};}
export function reserveDelivery(journal,pending,limits) {
  if(journal.pending)throw Error('Reconcile the original delivery before preparing another.');
  const amount=positive(pending.reserve,'Delivery reservation'),t=totals(journal,pending.day,pending.offering);
  if(t.daily+amount>limits.daily||t.launch+amount>limits.perLaunch)throw Error('Delivery budget reached. Add no new payment.');
  journal.pending={...pending};return journal;
}
function finish(journal,amount,outcome,now){
  const p=journal.pending,t=totals(journal,p.day,p.offering),spent=lamports(amount);
  if(spent>BigInt(p.reserve))throw Error('Finalized delivery debit exceeded its reservation. Stop for review.');
  journal.days||={};journal.launches||={};
  journal.days[p.day]=String(t.daily+spent);journal.launches[p.offering]=String(t.launch+spent);
  // A pending send can settle after UTC midnight. Charge the settlement day
  // too so yesterday's reservation cannot create extra spending room today.
  const settledDay=new Date(now).toISOString().slice(0,10);
  if(settledDay!==p.day)journal.days[settledDay]=String(lamports(journal.days[settledDay]||'0')+spent);
  journal.last={signature:p.signature,position:p.position,beneficiary:p.beneficiary,outcome,debited:String(spent)};
  delete journal.pending;return journal;
}
const key=(a)=>typeof a==='string'?a:a.pubkey;
export async function reconcileDelivery({read,journal,save,limits,now=Date.now()}) {
  const p=journal.pending;if(!p)return 'idle';
  const status=(await read('getSignatureStatuses',[[p.signature],{searchTransactionHistory:true}])).value?.[0];
  if(status?.confirmationStatus==='finalized'){
    const tx=await read('getTransaction',[p.signature,{encoding:'json',commitment:'finalized',maxSupportedTransactionVersion:0}]);
    if(!tx?.meta)return 'waiting-receipt';
    const before=lamports(tx.meta.preBalances?.[0]),after=lamports(tx.meta.postBalances?.[0]),debit=before>after?before-after:0n;
    const keys=[...(tx.transaction?.message?.accountKeys||[]).map(key),...(tx.meta.loadedAddresses?.writable||[]),...(tx.meta.loadedAddresses?.readonly||[])];
    if(keys[0]!==p.payer||tx.transaction?.signatures?.[0]!==p.signature)throw Error('Receipt payer or signature mismatch.');
    if(status.err||tx.meta.err){
      finish(journal,debit,'failed',now);await save(journal);
      // Another deliverer (the site's settlement or a self-claim) closed this position first;
      // the program rejected the duplicate. Only the network fee was spent.
      if(!(await read('getAccountInfo',[p.position,{encoding:'base64',commitment:'finalized'}])).value)return 'superseded';
      throw Error('Delivery failed on chain. Stop and review its finalized receipt.');
    }
    const index=keys.indexOf(p.destination),post=tx.meta.postTokenBalances?.find(t=>t.accountIndex===index&&t.mint===p.mint&&t.owner===p.beneficiary),pre=tx.meta.preTokenBalances?.find(t=>t.accountIndex===index&&t.mint===p.mint);
    if(!post||BigInt(post.uiTokenAmount.amount)-BigInt(pre?.uiTokenAmount?.amount||'0')!==BigInt(p.tokens))throw Error('Recorded beneficiary token receipt could not be verified.');
    if((await read('getAccountInfo',[p.position,{encoding:'base64',commitment:'finalized'}])).value)throw Error('Delivered position is not finalized closed.');
    finish(journal,debit,'delivered',now);await save(journal);return 'delivered';
  }
  if(status)return 'confirming';
  const height=BigInt(await read('getBlockHeight',[{commitment:'finalized'}]));
  if(height>BigInt(p.lastValid)){
    const position=(await read('getAccountInfo',[p.position,{encoding:'base64',commitment:'finalized'}])).value;
    if(!position){finish(journal,p.reserve,'effect-verified',now);await save(journal);return 'effect-verified';}
    throw Error('Original delivery needs historical reconciliation. No replacement transaction is allowed.');
  }
  const balance=(await read('getBalance',[p.payer,{commitment:'confirmed'}])).value;
  requireDeliveryBalance(balance,p.reserve,limits);
  // Re-broadcast precisely the saved signed wire, never re-sign an unknown payment.
  const sent=await read('sendTransaction',[p.wire,{encoding:'base64',skipPreflight:false,maxRetries:2}]);
  if(sent!==p.signature)throw Error('RPC returned an unexpected signature. Preserve the original journal.');
  return 'submitted';
}
export async function prepareDelivery({read,signer,book,item,lookupTable,limits,now=Date.now()}) {
  const payer=signer.publicKey.toBase58(),client=createProtocol(PROGRAM);
  if(item.offering!==book.address||item.mint!==book.mint||item.position!==await client.positionAddress(book.address,item.beneficiary))throw Error('Delivery identity mismatch.');
  const instruction=await client.claimIx(payer,item.beneficiary,book);
  const block=(await read('getLatestBlockhash',[{commitment:'confirmed'}])).value;
  const table=new AddressLookupTableAccount({key:new PublicKey(lookupTable.address),state:{deactivationSlot:18446744073709551615n,lastExtendedSlot:0,lastExtendedSlotStartIndex:0,authority:undefined,addresses:lookupTable.addresses.map(a=>new PublicKey(a))}});
  const tx=new VersionedTransaction(new TransactionMessage({payerKey:signer.publicKey,recentBlockhash:block.blockhash,instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:400000}),new TransactionInstruction({programId:new PublicKey(instruction.programAddress),keys:instruction.accounts.map(a=>({pubkey:new PublicKey(a.address),isSigner:!!(a.role&2),isWritable:!!(a.role&1)})),data:Buffer.from(instruction.data)})]}).compileToV0Message([table]));
  const fee=lamports((await read('getFeeForMessage',[Buffer.from(tx.message.serialize()).toString('base64'),{commitment:'confirmed'}])).value);
  if(fee<=0n||fee>limits.maxFee)throw Error('Delivery network fee is outside the approved limit.');
  const rent=lamports(await read('getMinimumBalanceForRentExemption',[170,{commitment:'finalized'}])),reserve=rent+fee;
  const before=lamports((await read('getBalance',[payer,{commitment:'confirmed'}])).value);
  requireDeliveryBalance(before,reserve,limits);
  const wire=Buffer.from(tx.serialize()).toString('base64');
  const simulation=await read('simulateTransaction',[wire,{encoding:'base64',sigVerify:false,commitment:'confirmed',accounts:{encoding:'base64',addresses:[payer]}}]);
  if(simulation?.value?.err!==null||!Number.isSafeInteger(simulation?.value?.unitsConsumed)||!Array.isArray(simulation?.value?.logs))throw Error('Delivery simulation did not produce complete success evidence.');
  const after=lamports(simulation.value.accounts?.[0]?.lamports);
  if(before>after&&before-after>reserve)throw Error('Unexpected delivery wallet debit.');
  const current=(await read('getBalance',[payer,{commitment:'confirmed'}])).value;
  requireDeliveryBalance(current,reserve,limits);
  // Sign only a canonical simulated claim; the caller must save before any broadcast.
  tx.sign([signer]);const signed=Buffer.from(tx.serialize());
  if(signed.length>1232)throw Error('Delivery packet exceeds the Solana limit.');
  return {payer,offering:book.address,position:item.position,beneficiary:item.beneficiary,destination:await client.tokenAddress(book.mint,item.beneficiary),mint:book.mint,tokens:item.tokens,reserve:String(reserve),day:new Date(now).toISOString().slice(0,10),wire:signed.toString('base64'),signature:getBase58Decoder().decode(tx.signatures[0]),lastValid:String(block.lastValidBlockHeight)};
}
