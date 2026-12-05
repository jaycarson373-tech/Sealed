// Isolated delivery service. Default is a read-only plan; no investor key is accepted.
import {readFile,writeFile,rename,stat,mkdir,open} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {Keypair} from '@solana/web3.js';
import {getBase58Decoder} from '@solana/kit';
import {readiness,rpc} from '../lib/server.mjs';
import {deployment as release} from '../lib/enigma-deployment.mjs';
import {PROGRAM} from '../lib/constants.mjs';
import {discriminator,decodeOffering} from '../lib/protocol.mjs';
import {outstandingDeliveries,deliveryInstructions} from '../lib/distribution.mjs';
import {distributionLimits,prepareDelivery,reserveDelivery,reconcileDelivery} from '../lib/airdrop-runner.mjs';
const run=process.argv.includes('--run');
if(process.argv.some(a=>a==='--execute'))throw Error('Use the documented service launcher; direct execution is disabled.');
if((await rpc('getGenesisHash'))!=='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d')throw Error('Wrong chain.');
let state=await readiness();
if(!run){
  const result={scope:'READ_ONLY_DELIVERY_PLAN',releaseStatus:release.status,program:PROGRAM,realFundsSpent:false,signingKeyRead:false,maximumWalletCap:'1%',poolAsset:'SOL',pending:[]};
  if(state.verified&&!state.stale){
    const rows=await rpc('getProgramAccounts',[PROGRAM,{encoding:'base64',commitment:'finalized',filters:[{dataSize:560},{memcmp:{offset:0,bytes:getBase58Decoder().decode(await discriminator('account:Offering'))}}]}]);
    const rent=BigInt(await rpc('getMinimumBalanceForRentExemption',[170,{commitment:'finalized'}]));
    for(const row of rows){const book=await decodeOffering(row.account,row.pubkey);if(book.status!=='launched')continue;const q=await outstandingDeliveries(rpc,book);result.pending.push({offering:book.address,mint:book.mint,recipients:q.length,estimatedAtaRentLamports:String(rent*BigInt(q.length)),note:'Network fees are additional. Actual simulation and explicit service caps are required.'});}
  }else result.next='Deploy the program (npm run program:deploy) and set NEXT_PUBLIC_ENIGMA_PROGRAM_ID and NEXT_PUBLIC_ENIGMA_LOOKUP_TABLE.';
  console.log(JSON.stringify(result,null,2));process.exit(0);
}
if(process.env.ENIGMA_AIRDROP_ENABLED!=='true'||process.env.ENIGMA_AIRDROP_LOCKED!=='1')throw Error('Delivery is disabled. Use npm run airdrop:worker with explicit reviewed service settings.');
if(release.status!=='deployed'||!state.verified||state.stale||!state.writesEnabled)throw Error('The deployed program must verify against this release and the site must be live. No transaction sent.');
const limits=distributionLimits(process.env.ENIGMA_AIRDROP_DAILY_CAP_LAMPORTS,process.env.ENIGMA_AIRDROP_LAUNCH_CAP_LAMPORTS,process.env.ENIGMA_AIRDROP_MAX_FEE_LAMPORTS||'10000',process.env.ENIGMA_AIRDROP_MIN_BALANCE_LAMPORTS);
const keyPath=process.env.ENIGMA_AIRDROP_KEYPAIR_PATH;
const secretJson=process.env.ENIGMA_AIRDROP_KEYPAIR_JSON;
if((!keyPath&&!secretJson)||(keyPath&&secretJson))throw Error('Configure exactly one reviewed delivery signer source.');
if(keyPath&&((await stat(keyPath)).mode&0o077))throw Error('The dedicated signer file must be private (chmod 600).');
let key;try{key=JSON.parse(keyPath?await readFile(keyPath,'utf8'):secretJson);}catch{throw Error('Invalid dedicated delivery signer encoding. Its contents are never logged.');}
delete process.env.ENIGMA_AIRDROP_KEYPAIR_JSON;
if(!Array.isArray(key)||key.length!==64||key.some(n=>!Number.isInteger(n)||n<0||n>255))throw Error('Invalid dedicated delivery signer file.');
const signer=Keypair.fromSecretKey(Uint8Array.from(key)),payer=signer.publicKey.toBase58();
if(payer!==process.env.ENIGMA_AIRDROP_PAYER)throw Error('The signer must match the reviewed delivery payer.');
const directory=resolve(process.env.ENIGMA_AIRDROP_DATA_DIR||'/data'),file=resolve(directory,'delivery-journal.json');
await mkdir(directory,{recursive:true,mode:0o700});
const scope=PROGRAM+':'+release.codeHash+':'+payer;
let journal;
try{journal=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw Error('Delivery journal is unreadable. Preserve it for recovery.');journal={scope,days:{},launches:{}};}
if(journal.scope!==scope)throw Error('Delivery journal belongs to a different program, release or payer.');
const save=async(value)=>{const temp=file+'.next';await writeFile(temp,JSON.stringify(value,null,2),{mode:0o600,flush:true});await rename(temp,file);const handle=await open(directory,'r');try{await handle.sync();}finally{await handle.close();}};
await save(journal);
const seconds=Number(process.env.ENIGMA_AIRDROP_INTERVAL_SECONDS||15);
if(!Number.isInteger(seconds)||seconds<5||seconds>300)throw Error('Delivery interval must be 5–300 seconds.');
console.log(JSON.stringify({scope:'AUTOMATIC_BENEFICIARY_DELIVERY',program:PROGRAM,payer,dailyDebitCap:String(limits.daily),perLaunchDebitCap:String(limits.perLaunch),minimumBalance:String(limits.minBalance)}));
while(true){
  state=await readiness();
  if(!state.verified||state.stale||!state.writesEnabled)throw Error('Release verification paused delivery. The original journal is retained.');
  if(journal.pending){const outcome=await reconcileDelivery({read:rpc,journal,save,limits});console.log(JSON.stringify({outcome,signature:journal.pending?.signature||journal.last?.signature}));}
  else{
    const rows=await rpc('getProgramAccounts',[PROGRAM,{encoding:'base64',commitment:'finalized',filters:[{dataSize:560},{memcmp:{offset:0,bytes:getBase58Decoder().decode(await discriminator('account:Offering'))}}]}]);
    for(const row of rows){
      const book=await decodeOffering(row.account,row.pubkey);if(book.status!=='launched')continue;
      const queue=await outstandingDeliveries(rpc,book);if(!queue.length)continue;
      const [item]=await deliveryInstructions(payer,book,queue.slice(0,1));
      const pending=await prepareDelivery({read:rpc,signer,book,item,lookupTable:state.lookupTable,limits});
      reserveDelivery(journal,pending,limits);await save(journal);
      const outcome=await reconcileDelivery({read:rpc,journal,save,limits});console.log(JSON.stringify({outcome,signature:pending.signature,beneficiary:pending.beneficiary}));break;
    }
  }
  await pause(seconds*1000);
}
