import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localAcceptance,assertAcceptanceInput} from '../lib/local-acceptance.mjs';
const a='11111111111111111111111111111111',b='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',pool='So11111111111111111111111111111111111111112';
const env={NODE_ENV:'development',ENIGMA_LOCAL_ACCEPTANCE:'true',ENIGMA_ACCEPTANCE_WALLETS:a+','+b,ENIGMA_ACCEPTANCE_MAX_CONTRIBUTION_LAMPORTS:'1000000'};
test('funded acceptance cannot activate production or run without explicit wallets and limits',()=>{
 assert.equal(localAcceptance({...env,NODE_ENV:'production'}),null);
 assert.equal(localAcceptance({...env,ENIGMA_LOCAL_ACCEPTANCE:'false'}),null);
 for(const override of [{ENIGMA_ACCEPTANCE_WALLETS:a},{ENIGMA_ACCEPTANCE_MAX_CONTRIBUTION_LAMPORTS:''},{ENIGMA_ACCEPTANCE_MAX_CONTRIBUTION_LAMPORTS:'10000001'}])assert.throws(()=>localAcceptance({...env,...override}));
});
test('local acceptance binds prepared actions to reviewed wallets, one-minute terms and selected offering',()=>{
 const scope=localAcceptance(env),create={wallet:a,action:'create',minutes:'1',capBps:100,initialDeposit:'0.001'};
 assert.doesNotThrow(()=>assertAcceptanceInput(create,scope));
 for(const override of [{wallet:pool},{minutes:'60'},{capBps:101},{initialDeposit:'0.002'}])assert.throws(()=>assertAcceptanceInput({...create,...override},scope));
 assert.throws(()=>assertAcceptanceInput({wallet:b,action:'deposit',offering:pool,amount:'0.001'},scope));
 const locked=localAcceptance({...env,ENIGMA_ACCEPTANCE_OFFERING:pool});
 assert.throws(()=>assertAcceptanceInput(create,locked));
 assert.doesNotThrow(()=>assertAcceptanceInput({wallet:b,action:'deposit',offering:pool,amount:'0.001'},locked));
 assert.throws(()=>assertAcceptanceInput({wallet:b,action:'deliver',offering:pool,beneficiary:pool},locked));
 assert.throws(()=>assertAcceptanceInput({wallet:b,action:'buy',offering:pool},locked));
});
