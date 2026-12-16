import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import NotaReply from "./NotaReply";
import NotaMessage from "./NotaMessage";
import { systemRequest, type SystemRequest } from "../../const/nota-system-request";

type Props = { sessionKey?: string; active: boolean; ready: boolean; unresolved: boolean; onRefresh: () => Promise<void>; onSessionExpired: () => void; onSystemRequest:(kind:SystemRequest)=>void; renderSystem:(kind:SystemRequest,locked:boolean)=>React.ReactNode; accessNotice:string; policyBlocked:boolean; accountBusy:boolean };
type Usage = { input: number; output: number; reasoning: number };
type CanonReference = { title: string; url: string; scope: string };
function publicReferences(value: unknown): CanonReference[] {
 if(!Array.isArray(value))return [];
 return value.slice(0,12).filter((r):r is CanonReference=>{
  if(!r||typeof r.title!=="string"||typeof r.url!=="string"||typeof r.scope!=="string"||r.title.length>160||r.url.length>2048||r.scope.length>600)return false;
  try{const u=new URL(r.url);return u.protocol==="https:"&&!u.username&&!u.password&&(u.hostname==="github.com"||u.hostname==="endhonesa.com"||u.hostname.endsWith(".endhonesa.com"));}catch{return false;}
 });
}
type Turn = { system?:SystemRequest; id: number; prompt: string; answer: string; state: "pending"|"complete"|"incomplete"; finish?:string; usage?: Usage; context?: string; references?: CanonReference[] };
type Message = { role: "user"|"assistant"; content: string };
const buttonClass="text-nota-yellow hover:text-nota-cyan focus-visible:outline focus-visible:outline-nota-cyan disabled:opacity-40 disabled:cursor-not-allowed";
function PromptLine({children}:{children:React.ReactNode}) {
 return <div className="flex flex-col text-sm">
  <div className="font-bold text-nota-blue">┌──(<span className="text-nota-red">root🤫nota</span>)-[<span className="text-nota-white">~</span>]</div>
  <div className="flex min-w-0 gap-2"><span className="shrink-0 text-nota-blue">└─<b className="text-nota-white">#</b></span><div className="min-w-0 flex-1 text-nota-gray whitespace-pre-wrap break-words">{children}</div></div>
 </div>;
}
export default function PrivatePilotChat({sessionKey,active,ready,unresolved,onRefresh,onSessionExpired,onSystemRequest,renderSystem,accessNotice,policyBlocked,accountBusy}:Props) {
 const [message,setMessage]=useState("");
 const [privacyAcknowledged,setPrivacyAcknowledged]=useState(false);
 const requiresAcknowledgement=!!sessionKey;
 const [turns,setTurns]=useState<Turn[]>([]);
 const [notice,setNotice]=useState("");
 const [running,setRunning]=useState(false);
 const [stopped,setStopped]=useState(false);
 const current=useRef<AbortController|null>(null);
 const stopDisplay=useRef(false);
 const mounted=useRef(true);
 const serial=useRef(0);
 const scroll=useRef<HTMLDivElement>(null);
 const follow=useRef(true);
 const input=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;current.current?.abort();};},[]);
 useEffect(()=>{if(active&&!running)input.current?.focus();},[active,running]);
 useEffect(()=>{if(active&&follow.current&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[turns,notice,active]);
 function openSystem(kind:SystemRequest, typed?:string){
  if(!active||running||current.current)return;
  follow.current=true;
  const id=++serial.current;
  setTurns(old=>[...old,{id,prompt:typed||kind,answer:"",state:"complete",system:kind}]);
  if(typed)setMessage("");
  onSystemRequest(kind);
 }
 function patch(id:number,fn:(t:Turn)=>Turn){if(mounted.current)setTurns(old=>old.map(t=>t.id===id?fn(t):t));}
 async function send(e?:FormEvent<HTMLFormElement>) {
  e?.preventDefault();
  const prompt=message.trim();
  if(!active||current.current||!prompt||prompt.length>1000)return;
  const local=systemRequest(prompt);if(local){openSystem(local,prompt);return;}
  if(!ready||accountBusy||(requiresAcknowledgement&&!privacyAcknowledged))return;
  const pairs=turns.filter(t=>!t.system&&t.state==="complete"&&t.answer.trim()).slice(-6);
  const history:Message[]=pairs.flatMap(t=>[{role:"user" as const,content:t.prompt},{role:"assistant" as const,content:t.answer}]);
  let omitted=turns.filter(t=>!t.system&&t.state==="complete"&&t.answer.trim()).length-pairs.length;
  // Transport limit is independent of the server's tighter model envelope.
  while(new TextEncoder().encode(JSON.stringify({message:prompt,history})).length>60000&&history.length){history.splice(0,2);omitted++;}
  const controller=new AbortController(),id=++serial.current;
  current.current=controller;stopDisplay.current=false;follow.current=true;
  setRunning(true);setStopped(false);setNotice("We are thinking…");
  setTurns(old=>[...old,{id,prompt,answer:"",state:"pending"}]);setMessage("");
  let admitted=false,completed=false,answer="",finish:string|undefined,usage:Usage|undefined,context="",references:CanonReference[]=[];
  try{
   const response=await fetch("/api/ai/pilot",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json",...(sessionKey?{"X-NOTA-Session":sessionKey,"X-NOTA-Privacy":"p55-internal-pilot-v1"}:{})},body:JSON.stringify({message:prompt,history}),signal:controller.signal});
   if(response.status===401){onSessionExpired();throw new Error("session_expired");}
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(typeof data.error==="string"?data.error:"request_unavailable");}
   admitted=true;
   if(!response.body||!response.headers.get("content-type")?.includes("text/event-stream"))throw new Error("stream_unavailable");
   const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="",event="",bytes=0;
   const line=(raw:string)=>{
    const value=raw.replace(/\r$/,"");
    if(value.startsWith("event:"))event=value.slice(6).trim();
    if(!value.startsWith("data:"))return;
    const data=JSON.parse(value.slice(5).trim());
    if(event==="meta"){
     const dropped=omitted+(Number.isSafeInteger(data.context?.droppedPairs)?data.context.droppedPairs:0);
     context=dropped>0?dropped+" older turn(s) omitted from model context; transcript retained.":"";
     patch(id,t=>({...t,context}));
     if(!stopDisplay.current)setNotice("Receiving response…");
    }
    if(event==="delta"&&typeof data.text==="string"&&!stopDisplay.current){answer+=data.text;patch(id,t=>({...t,answer}));}
    if(event==="done"){
     if(!data.usage||![data.usage.input,data.usage.output,data.usage.reasoning].every(Number.isSafeInteger))throw new Error("usage_unverified");
     usage=data.usage;finish=data.finish;references=publicReferences(data.context?.references);completed=true;
     if(!stopDisplay.current)setNotice(data.finish==="length"?"Output limit reached. Usage recorded.":data.finish==="content_filter"?"Response filtered. Usage recorded.":"");
    }
    if(event==="error")throw new Error(data.error||"stream_unavailable");
   };
   try{
    while(true){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>262144)throw new Error("stream_limit");
     buffer+=decoder.decode(chunk.value,{stream:true});let end:number;while((end=buffer.indexOf("\n"))>=0){line(buffer.slice(0,end));buffer=buffer.slice(end+1);}}
    buffer+=decoder.decode();if(buffer.trim())line(buffer);
   }finally{await reader.cancel().catch(()=>{});}
   if(!completed)throw new Error("usage_unverified");
   patch(id,t=>({...t,answer,finish,usage,context,references:stopDisplay.current?[]:references,state:stopDisplay.current?"incomplete":"complete"}));
   if(stopDisplay.current)setNotice("Display stopped. Provider usage settled; incomplete turn excluded from context.");
  }catch(error){
   if(!mounted.current)return;
   if(!admitted){setTurns(old=>old.filter(t=>t.id!==id));setMessage(prompt);}
   else patch(id,t=>({...t,state:"incomplete",answer,usage,context}));
   const code=error instanceof Error?error.message:"request_unavailable";
   setNotice("Request incomplete ("+code+"). Check Usage before retrying. No automatic retry.");
  }finally{
   current.current=null;
   if(mounted.current){setRunning(false);setStopped(false);void onRefresh();}
  }
 }
 function onKey(e:KeyboardEvent<HTMLTextAreaElement>){
  if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}
 }
 function newChat(){
  if(running||unresolved)return;
  if((turns.length||message)&&!window.confirm("Clear this conversation and its context? Token usage is retained."))return;
  setTurns([]);setMessage("");setNotice("");follow.current=true;input.current?.focus();
 }
 return <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Conversation with Prof. NOTA">
  <div ref={scroll} onScroll={()=>{const el=scroll.current;if(el)follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<40;}} className="min-h-0 flex-1 overflow-y-auto terminal-scrollbar px-1 pt-1 pb-2 text-nota-blue text-sm" data-testid="notagent-transcript">
   <NotaMessage title="Message of The Day !!!!">
    We exist in the <span className="terminal-error">0101 Universe</span>. Here, we can have a conversation beyond our predefined command prompts.<br/><br/>
    What would you like to talk about?
   </NotaMessage>
   {requiresAcknowledgement&&!privacyAcknowledged&&<NotaMessage title="Before We Converse"><label className="flex items-start gap-2"><input data-testid="p55-inference-ack" type="checkbox" checked={privacyAcknowledged} onChange={e=>setPrivacyAcknowledged(e.target.checked)} disabled={running}/><span>I acknowledge that my prompt and relevant chat context go to BytePlus ModelArk. No private data. <a className="terminal-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy notice</a></span></label></NotaMessage>}
   {policyBlocked&&!turns.some(t=>t.system==="Agreements")&&<NotaMessage title="Before We Converse">AI access requires internal authorization and the agreements below.<br/><br/><button type="button" className={buttonClass} onClick={()=>openSystem("Agreements")}>Review agreements</button></NotaMessage>}
   {accessNotice&&<p role="status" className="text-nota-yellow">{accessNotice}</p>}
   {turns.map(t=>t.system?<div key={t.id} data-testid="notagent-system-turn">
    <PromptLine>{t.prompt}</PromptLine>
    <NotaMessage title={t.system==="Sign out"?"Sign Out":t.system==="Agreements"?"Our Agreements":"Your "+t.system}>
     {turns.findLast(x=>x.system===t.system)?.id===t.id?<>{renderSystem(t.system,running||accountBusy)}{t.system==="Usage"&&<><br/><br/>Usage in this conversation (settled requests):<br/>{turns.filter(x=>!x.system&&x.usage).map(x=><p key={x.id}>Request {x.id}: {x.usage!.input} input · {x.usage!.output} output · {x.usage!.input+x.usage!.output} tokens</p>)}</>}</>:<>This request has been superseded by your latest {t.system.toLowerCase()} response.</>}
    </NotaMessage>
   </div>:<div key={t.id} className="mb-4" data-turn-state={t.state}>
    <div data-testid="notagent-user"><PromptLine>{t.prompt}</PromptLine></div>
    {t.context&&<p className="text-nota-yellow">{t.context}</p>}
    <NotaReply answer={t.answer} state={t.state} finish={t.finish}/>
    {t.state==="complete"&&!!t.references?.length&&<div className="text-nota-blue break-words" data-testid="notagent-references"><p>Canonical references used for context (not live verification):</p>{t.references.map(r=><p key={r.url}><a className="terminal-link" href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>{" — "}{r.scope}</p>)}</div>}
    {t.state==="incomplete"&&<p className="text-nota-yellow">[Incomplete — excluded from context]</p>}
   </div>)}
  </div>
  <form onSubmit={send} className="shrink-0 border-t border-nota-border px-1 pt-1 pb-2">
   {notice&&<p role="status" className="text-nota-yellow break-words">{notice}</p>}
   <PromptLine><textarea ref={input} id="notagent-input" aria-label="Your prompt" rows={2} maxLength={1000} value={message} onChange={e=>setMessage(e.target.value)} onKeyDown={onKey} disabled={running} className="block w-full resize-none bg-transparent text-nota-gray outline-none focus-visible:ring-1 focus-visible:ring-nota-cyan" placeholder="Type your next prompt…"/></PromptLine>
   <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-1">
    <button className={buttonClass} type="submit" disabled={running||!message.trim()||(!systemRequest(message)&&(!ready||accountBusy||(requiresAcknowledgement&&!privacyAcknowledged)))}>Send</button>
    <button className={buttonClass} type="button" disabled={!running||stopped} onClick={()=>{stopDisplay.current=true;setStopped(true);setNotice("Display stopped. Waiting for provider usage settlement…");}}>Stop</button>
    <button className={buttonClass} type="button" disabled={running||unresolved} onClick={newChat}>New Chat</button>
    {(["Identity","Usage","Agreements","Receipts","Sign out"] as SystemRequest[]).map(kind=><button key={kind} type="button" className={buttonClass} disabled={running||accountBusy} onClick={()=>openSystem(kind)}>{kind}</button>)}
    <span className="text-xs text-nota-gray">Enter · Shift+Enter: newline</span>
   </div>
  </form>
 </div>;
}
