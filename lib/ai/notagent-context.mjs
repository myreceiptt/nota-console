import { VERSION,CORE,SOURCES,ENTRIES,PUBLIC_SOURCE_IDS,FREEZE_RECEIPT } from "./canon/public-v1.mjs";
export const IDENTITY_VERSION=VERSION;
export const SYSTEM=CORE;
// Bounded, deterministic matching; question takes precedence over prior dialogue.
export function selectEntries(message,history=[]) {
 const normalize=s=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
 const stems=new Set(["identit","versi","philosoph","manifest","partisip","particip","decentral","desentral","etimolog","paraphr","reproduc","valid","donat","merch"]);
 const rank=s=>{const q=normalize(s),words=q.split(" "),padded=" "+q+" ";return ENTRIES.map((entry,i)=>({entry,i,score:entry.aliases.reduce((n,a)=>{const term=normalize(a);if(!term)return n;const hit=stems.has(term)?words.some(w=>w.startsWith(term)):padded.includes(" "+term+" ")||(!term.includes(" ")&&words.includes(term+"s"));return n+(hit?1:0);},0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.i-b.i).map(x=>x.entry);};
 const direct=rank(message);
// Prioritize explicit combined intents over generic identity words; keep the same three-entry cap.
 const q=normalize(message),w=q.split(" "),priority=[];
 const repeatDate=w.some(x=>["tanggal","tahun","date","dates","year","years"].includes(x))&&w.some(x=>["berulang","ulang","repeat","repeated","recurring","recur"].includes(x));
 if(repeatDate&&direct.some(x=>x.entry_id==="lore"))priority.push("lore");
 if(direct.some(x=>x.entry_id==="realization")&&(w.includes("2148")||q.includes("future ai")))priority.push("realization");
 if(direct.some(x=>x.entry_id==="manifestation")&&(w.includes("menghadirkan")||w.includes("designate")||w.includes("manifestation")||w.includes("manifestasi")))priority.push("manifestation");
 direct.sort((a,b)=>(priority.includes(a.entry_id)?priority.indexOf(a.entry_id):99)-(priority.includes(b.entry_id)?priority.indexOf(b.entry_id):99));
 const followup=/^(explain further|tell me more|elaborate|can you elaborate|please elaborate|why|how|jelaskan lebih lanjut|jelaskan lagi|ceritakan lebih lanjut|mengapa|kenapa|bagaimana|lalu)[?.! ]*$/i.test(message.trim());return (direct.length?direct:followup&&history.length?rank(history[history.length-2].content):[]).slice(0,3);
}
function entryText(e){const refs=e.source_ids.filter(id=>PUBLIC_SOURCE_IDS.includes(id)).map(id=>id+" "+SOURCES[id].title+": "+SOURCES[id].url);if(e.source_ids.includes("S14"))refs.push("S14 public decision receipt (not underlying private source): "+FREEZE_RECEIPT);return "\n["+e.entry_id+"; "+e.kind+"] "+e.statement+"\nReference scope: "+e.reference_scope+(refs.length?"\nReferences: "+refs.join("; "):"");}

// Server-selected context references, not a live lookup or proof of generated claims.
const DISPLAY_REFS=Object.freeze({
 identity:[["S01","Identity foundation"],["S02","Documented creator and Genesis attribution"],["S14","MyReceipt and identity clarification"]],
 hfp:[["S14","Human for Profile and privacy boundaries"]],
 lore:[["S05","Original narrative"],["S14","Agreed chronology and corrections"]],
 realization:[["S05","Story of 2148"],["S14","Identity continuity and present realization"],["S12","Application implementation"]],
 manifestation:[["S14","Independent manifestation and authority"],["S13","Receipt card application example only"]],
 philosophy:[["S06","Play, Learn, Work"],["S14","Approved NOTA method and boundaries"],["S01","Core values"]],
 provenance:[["S14","Source and canonical authority"]],
 genesis:[["S03","Documented Genesis history and historical benefits"],["S02","Documented character statements"]],
 collections:[["S10","Historical Tezos artefacts"]],
 ecosystem:[["S11","ENDHONESA lore"],["S07","Artefact catalogue"]],
 links:[["S02","Documented link inventory"],["S07","Artefact catalogue"]]
});
export function buildReferences(selected) {
 const result=new Map();
 for(const entryId of selected)for(const [id,scope] of Object.hasOwn(DISPLAY_REFS,entryId)?DISPLAY_REFS[entryId]:[]){
  if(id!=="S14"&&!PUBLIC_SOURCE_IDS.includes(id))continue;
  const url=id==="S14"?FREEZE_RECEIPT:id==="S02"?SOURCES[id].locator:SOURCES[id].url;
  const title=id==="S14"?"Canonical Specification — public decision receipt":SOURCES[id].title;
  if(!url)continue;
  const prior=result.get(url);
  if(prior){if(!prior.scope.split("; ").includes(scope))prior.scope+="; "+scope;}
  else result.set(url,{title,url,scope});
 }
 return [...result.values()];
}

export const MAX_PAIRS=6;
export const INPUT_LIMIT=7392;
// Conservative byte envelope: UTF-8 bytes of serialized messages plus 512
// tokens of headroom for model framing. Not an exact provider tokenizer.
export const envelope=messages=>Buffer.byteLength(JSON.stringify(messages),"utf8")+512;
export function validPrompt(value) {
 return typeof value==="string" && value.trim().length>0 && value.length<=1000 && Buffer.byteLength(value,"utf8")<=4000;
}
export function buildContext(message,history=[]) {
 if(!validPrompt(message)||!Array.isArray(history)||history.length>MAX_PAIRS*2||history.length%2!==0)return null;
 for(let i=0;i<history.length;i++){
  const item=history[i];
  if(!item||typeof item!=="object"||Array.isArray(item)||Object.keys(item).length!==2||
    item.role!==(i%2===0?"user":"assistant")||typeof item.content!=="string"||!item.content.trim()||
    (i%2===0&&!validPrompt(item.content))||Buffer.byteLength(item.content,"utf8")>32768)return null;
 }
 const head={role:"system",content:SYSTEM},tail={role:"user",content:message.trim()};
 const selected=[];
 for(const e of selectEntries(message,history)){
  const addition=entryText(e);if(envelope([{role:"system",content:head.content+addition},tail])<=INPUT_LIMIT){head.content+=addition;selected.push(e.entry_id);}
 }
 const kept=history.map(x=>({role:x.role,content:x.content}));
 if(envelope([head,tail])>INPUT_LIMIT)return null;
 let dropped=0;
 while(envelope([head,...kept,tail])>INPUT_LIMIT){kept.splice(0,2);dropped++;}
 const messages=[head,...kept,tail];
 return {messages,context:{keptPairs:kept.length/2,droppedPairs:dropped,inputEnvelope:envelope(messages),identityVersion:IDENTITY_VERSION,canonEntries:selected,references:buildReferences(selected)}};
}
