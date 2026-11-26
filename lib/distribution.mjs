// Permissionless delivery: the payer pays rent/fees; tokens only reach stored backers.
import {getBase58Decoder} from '@solana/kit';
import {createProtocol, bytes64, discriminator} from './protocol.mjs';
import {PROGRAM, SOL, MAX_WALLET_CAP_BPS} from './constants.mjs';
import {entitlement} from './amounts.mjs';
const base58=getBase58Decoder();
export async function distributionQueue(book, rows, client=createProtocol(PROGRAM)) {
  if(book.status!=='launched'||!book.isNative||book.quoteMint!==SOL||book.capBps>MAX_WALLET_CAP_BPS)throw Error('A reviewed, launched Enigma SOL pool with a maximum 1% cap is required.');
  const seen=new Set(), queue=[];
  for(const row of rows){
    const bytes=bytes64(row.account?.data?.[0]||'');
    if(bytes.length!==105)throw Error('Invalid delivery position size.');
    const beneficiary=base58.decode(bytes.slice(40,72));
    const expected=await client.positionAddress(book.address,beneficiary);
    if(row.pubkey!==expected||seen.has(expected))throw Error('Delivery position identity mismatch.');
    const position=await client.decodePosition(row.account,book.address,beneficiary);
    if(BigInt(position.weight)<=0n||BigInt(position.weight)>BigInt(book.walletCap))throw Error('Invalid delivery weight.');
    const allocation=entitlement(book,position);
    if(allocation.tokens>BigInt(book.walletCap))throw Error('Delivery exceeds the wallet cap.');
    seen.add(expected);
    queue.push({position:expected,beneficiary,tokens:String(allocation.tokens),change:String(allocation.change),mint:book.mint});
  }
  return queue.sort((a,b)=>a.position.localeCompare(b.position));
}
export async function outstandingDeliveries(read,book,client=createProtocol(PROGRAM)) {
  const disc=await discriminator('account:Position');
  const rows=await read('getProgramAccounts',[PROGRAM,{encoding:'base64',commitment:'finalized',filters:[{dataSize:105},{memcmp:{offset:0,bytes:base58.decode(disc)}},{memcmp:{offset:8,bytes:book.address}}]}]);
  return distributionQueue(book,rows,client);
}
export async function deliveryInstructions(payer,book,queue,client=createProtocol(PROGRAM)) {
  // One recipient per transaction keeps rent, recovery and packet limits explicit.
  return Promise.all(queue.map(async item=>({...item,offering:book.address,instruction:await client.claimIx(payer,item.beneficiary,book)})));
}
