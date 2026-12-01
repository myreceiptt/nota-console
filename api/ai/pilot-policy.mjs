import {p53Enabled,p53Principal,p53Rpc,sessionKey,ORIGIN} from "../../lib/ai/p53-auth.mjs";
import {sameOrigin} from "../../lib/ai/pilot-auth.mjs";
function reply(res,status,data){
 res.statusCode=status;
 for(const [k,v] of Object.entries({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex","Referrer-Policy":"no-referrer"}))res.setHeader(k,v);
 res.end(JSON.stringify(data));
}
export default async function handler(req,res){
 if(!p53Enabled())return reply(res,503,{error:"policy_unavailable"});
 if(String(req.headers.host||"").toLowerCase()!==new URL(ORIGIN).host)return reply(res,403,{error:"preview_origin_required"});
 if(!["GET","POST"].includes(req.method))return reply(res,405,{error:"method_not_allowed"});
 try{
 const p=await p53Principal(req);
 if(!p||req.headers["x-nota-session"]!==sessionKey(p))return reply(res,401,{error:"session_required"});
 if(req.method==="GET"){
 const state=await p53Rpc("p53_policy_state",{p_uid:p.uid,p_sid:p.sid});
 return reply(res,state?200:401,state||{error:"session_required"});
 }
 if(!sameOrigin(req))return reply(res,403,{error:"same_origin_required"});
 if(!/^application\/json(?:\s*;|\s*$)/i.test(req.headers["content-type"]||""))return reply(res,415,{error:"json_required"});
 if(Number(req.headers["content-length"]||0)>1024)return reply(res,413,{error:"payload_too_large"});
 let raw=req.body;
 if(raw===undefined){const parts=[];let n=0;for await(const c of req){const b=Buffer.from(c);n+=b.length;if(n>1024)return reply(res,413,{error:"payload_too_large"});parts.push(b);}raw=Buffer.concat(parts).toString("utf8");}
 const value=typeof raw==="string"?raw:JSON.stringify(raw);
 if(!value||Buffer.byteLength(value)>1024)return reply(res,400,{error:"invalid_action"});
 let b;try{b=JSON.parse(value);}catch{return reply(res,400,{error:"invalid_action"});}
 if(!b||Array.isArray(b)||Object.keys(b).length!==1||!["accept_ai","withdraw_ai"].includes(b.action))return reply(res,400,{error:"invalid_action"});
 const state=await p53Rpc("p53_policy_action",{p_uid:p.uid,p_sid:p.sid,p_action:b.action,p_version:"p55-internal-pilot-v1"});
 return reply(res,state?200:409,state||{error:"preview_identity_agreements_required"});
 }catch{return reply(res,503,{error:"policy_unavailable"});}
}
