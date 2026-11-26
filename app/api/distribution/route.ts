import {address} from '@solana/kit';
import {readiness,offering,rpc} from '@/lib/server.mjs';
import {outstandingDeliveries} from '@/lib/distribution.mjs';
export const runtime='nodejs';
export const maxDuration=30;
export async function GET(req:Request){
  try{
    const state=await readiness();
    if(!state.verified||state.stale)return Response.json({available:false,reason:'Token delivery becomes available after reviewed program deployment.'},{headers:{'Cache-Control':'no-store'}});
    const key=String(address(new URL(req.url).searchParams.get('offering')||''));
    const book=await offering(key);
    const queue=await outstandingDeliveries(rpc,book);
    return Response.json({available:true,offering:book.address,mint:book.mint,remaining:queue.length,next:queue[0]||null,mode:'permissionless-beneficiary-delivery',checkedAt:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});
  }catch{return Response.json({error:'The delivery record could not refresh. No transaction was prepared.'},{status:503});}
}
