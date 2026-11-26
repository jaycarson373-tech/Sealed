// Explicit local wallet testing only. This never enables a hosted production build.
import {address} from '@solana/kit';
import {raw} from './amounts.mjs';
export function localAcceptance(env=process.env){
  if(env.NODE_ENV!=='development'||env.ENIGMA_LOCAL_ACCEPTANCE!=='true')return null;
  const wallets=[...new Set(String(env.ENIGMA_ACCEPTANCE_WALLETS||'').split(',').map(s=>s.trim()).filter(Boolean).map(s=>String(address(s))))];
  if(wallets.length<2)throw Error('Local acceptance requires at least two reviewed public wallet addresses.');
  const maxContribution=String(env.ENIGMA_ACCEPTANCE_MAX_CONTRIBUTION_LAMPORTS||'');
  if(!/^[1-9][0-9]*$/.test(maxContribution)||BigInt(maxContribution)>10000000n)throw Error('Local acceptance requires an explicit per-contribution limit of at most 0.01 SOL.');
  const offering=env.ENIGMA_ACCEPTANCE_OFFERING?String(address(env.ENIGMA_ACCEPTANCE_OFFERING)):null;
  return {wallets,offering,maxContribution};
}
export function assertAcceptanceInput(input,scope){
  if(!scope)return;
  if(!scope.wallets.includes(input.wallet))throw Error('The wallet is outside this local acceptance review.');
  if(input.action==='create'){
    if(scope.offering||String(input.minutes)!=='1'||Number(input.capBps)!==100)throw Error('The selected acceptance test requires one minute and a 1% cap.');
  }else if(!scope.offering||input.offering!==scope.offering||!['deposit','launch','claim','deliver'].includes(input.action))throw Error('The selected offering is outside this local acceptance review.');
  if(input.action==='deliver'&&!scope.wallets.includes(input.beneficiary))throw Error('The selected beneficiary is outside this local acceptance review.');
  const contribution=input.action==='create'?raw(input.initialDeposit||'0'):input.action==='deposit'?raw(input.amount):0n;
  if(contribution>BigInt(scope.maxContribution))throw Error('The selected contribution exceeds the local acceptance limit.');
}
