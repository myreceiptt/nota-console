import {p53Enabled,p53Rpc,ORIGIN} from "../../lib/ai/p53-auth.mjs";
function answer(res,status,data){
 res.statusCode=status;
 for(const [k,v] of Object.entries({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex","Referrer-Policy":"no-referrer"}))res.setHeader(k,v);
 res.end(JSON.stringify(data));
}
export default async function handler(req,res){
 if(!p53Enabled())return answer(res,503,{error:"transparency_unavailable"});
 if(String(req.headers.host||"").toLowerCase()!==new URL(ORIGIN).host)return answer(res,403,{error:"preview_origin_required"});
 if(req.method!=="GET")return answer(res,405,{error:"method_not_allowed"});
 try{
 const s=await p53Rpc("p53_transparency");
 if(!s||typeof s.snapshot_day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s.snapshot_day)||s.counts_suppressed!==true||s.policy_effective!==false)return answer(res,503,{error:"transparency_unavailable"});
 // Explicit allowlist. Never forward unknown or identity-level fields.
 return answer(res,200,{snapshot_day:s.snapshot_day,canonical_version:"v1.0",policy_version:"v1.0",policy_effective:false,model:"Dola-Seed-2.0-mini 260428",service_status:"verification_pending",resource_mode:"free_only",counts_suppressed:true,suppression_reason:"privacy_threshold_pending",completed_requests:null,tokens:null});
 }catch{return answer(res,503,{error:"transparency_unavailable"});}
}
