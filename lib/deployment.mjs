import { createHash } from 'node:crypto';
import { getBase58Decoder } from '@solana/kit';
import { PROGRAM, CODE_HASH } from './constants.mjs';
import { bytes64, keyBytes, pda } from './protocol.mjs';
import { ARTIFACT } from './enigma-deployment.mjs';
export const MAINNET_GENESIS='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
export const LOADER='BPFLoaderUpgradeab1e11111111111111111111111';
/** ProgramData is a loader PDA of the program address; never configured separately. */
export const programDataAddress=(program=PROGRAM)=>pda(LOADER,keyBytes(program));
/**
 * Checks the live program against the committed artifact. The code must be the exact artifact
 * bytes followed only by zero padding (loader-v3 zero-fills after an upgrade). Returns the
 * on-chain deployment slot and upgrade authority, which are read, not configured.
 */
export function verifyDeployment(genesis, program, data, programData) {
  if(genesis!==MAINNET_GENESIS) throw Error('The RPC does not match Solana mainnet.');
  if(!program?.executable || program.owner!==LOADER) throw Error('The launch program is unavailable. Wallet actions are paused.');
  const p=bytes64(program.data[0]);
  if(p.length!==36 || new DataView(p.buffer,p.byteOffset,p.byteLength).getUint32(0,true)!==2 || getBase58Decoder().decode(p.slice(4))!==programData) throw Error('The launch program identity changed. A new review is required.');
  if(!data) throw Error('The launch program data is unavailable. Wallet actions are paused.');
  if(data.owner!==LOADER || data.executable) throw Error('The program-data owner could not be verified.');
  const b=bytes64(data.data[0]);
  if(b.length<45+ARTIFACT.codeBytes || new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0,true)!==3) throw Error('Invalid program-data account.');
  const slot=new DataView(b.buffer,b.byteOffset,b.byteLength).getBigUint64(4,true);
  const code=b.slice(45,45+ARTIFACT.codeBytes);
  const hash=createHash('sha256').update(code).digest('hex');
  if(hash!==CODE_HASH || !b.slice(45+ARTIFACT.codeBytes).every((x)=>x===0)) throw Error('The program on chain is not the reviewed build in this release. Wallet actions are paused.');
  const upgradeAuthority=b[12]===1?getBase58Decoder().decode(b.slice(13,45)):null;
  return {deploymentSlot:String(slot),codeHash:hash,upgradeAuthority};
}
export function failClosed(state) {
  return state.stale ? {...state,writesEnabled:false,filingEnabled:false,reason:'Protocol verification is stale. Wallet actions are paused until the recheck passes.'}:state;
}
