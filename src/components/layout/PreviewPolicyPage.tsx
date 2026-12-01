import {useEffect,useState} from "react";
type Snapshot={snapshot_day:string;canonical_version:string;policy_version:string;policy_effective:false;model:string;service_status:string;resource_mode:string;counts_suppressed:true};
export default function PreviewPolicyPage({route}:{route:"/privacy"|"/terms"|"/transparency"}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [status,setStatus]=useState("Checking daily receipt…");
 useEffect(()=>{
  if(route!=="/transparency")return;
  const ctrl=new AbortController();
  void fetch("/api/ai/pilot-transparency",{cache:"no-store",signal:ctrl.signal}).then(async r=>{
   const s=await r.json();
   if(!r.ok||s.policy_effective!==false||s.counts_suppressed!==true)throw Error("unavailable");
   setSnapshot(s);setStatus("Daily receipt available. Aggregate metrics suppressed.");
  }).catch(()=>{if(!ctrl.signal.aborted)setStatus("Daily receipt unavailable. No data assumed.");});
  return()=>ctrl.abort();
 },[route]);
 return <main className="w-screen min-h-screen bg-nota-black text-nota-gray font-nota p-4 sm:p-8 overflow-y-auto" data-testid="p55-review-page">
  <div className="max-w-2xl mx-auto space-y-4">
   <nav className="flex flex-wrap gap-4 text-nota-cyan text-sm"><a href="/">IMPROMPTU</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/transparency">Transparency</a></nav>
   <h1 className="text-nota-green text-xl">{route==="/privacy"?"Internal pilot privacy notice":route==="/terms"?"Internal pilot use":"Pilot service information"}</h1>
   <p className="text-nota-yellow">INTERNAL PILOT · v1.0</p>
   {route==="/privacy"?<><p>This internal pilot uses Google and Supabase for sign-in and BytePlus ModelArk for conversations. Read the data notice before connecting your identity or sending prompts. Public-launch Privacy Policy and Terms drafts remain NOT EFFECTIVE.</p><a className="underline text-nota-cyan" href="/privacy-preview.html">Read the internal pilot data notice</a></>:route==="/terms"?<p>Access is limited to four authorized internal users. Use public or dummy data only; do not enter credentials, private information or confidential work. AI can make mistakes. No paid fallback, automatic retries or autonomous actions. Public Terms of Service drafts remain NOT EFFECTIVE.</p>:<>
    <p role="status">{status}</p>
    {snapshot&&<dl className="space-y-2"><dt>Snapshot day (UTC)</dt><dd>{snapshot.snapshot_day}</dd><dt>Model</dt><dd>{snapshot.model}</dd><dt>Canonical version</dt><dd>{snapshot.canonical_version}</dd><dt>Resource mode</dt><dd>Free only; internal authorization, consent and budget limits apply.</dd><dt>Aggregate requests and tokens</dt><dd>Suppressed — privacy threshold pending. No individual activity disclosed.</dd></dl>}
   </>}
   <p><a className="text-nota-cyan underline" href="/">Return to CONOTA / NOTAGENT</a></p>
  </div>
 </main>;
}
