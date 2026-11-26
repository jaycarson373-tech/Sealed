// Linux flock survives service restarts and prevents two workers sharing one journal.
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
const directory=resolve(process.env.ENIGMA_AIRDROP_DATA_DIR||'/data');
mkdirSync(directory,{recursive:true,mode:0o700});
const child=spawn('flock',['--no-fork','--nonblock',resolve(directory,'delivery.lock'),process.execPath,'scripts/airdrop-worker.mjs','--run'],{stdio:'inherit',env:{...process.env,ENIGMA_AIRDROP_LOCKED:'1'}});
child.on('error',()=>{console.error('Linux flock is required. Use the supplied delivery-worker container.');process.exitCode=1;});
child.on('exit',(code)=>{process.exitCode=code??1;});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
