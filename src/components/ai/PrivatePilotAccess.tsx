import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

// Never put Supabase access tokens, OTP values, or service keys into localStorage.
// The session is held only by the server's Secure HttpOnly same-site cookie.
import PrivatePilotChat from "./PrivatePilotChat";
import TerminalTitle from "../terminal/TerminalTitle";
import NotaMessage from "./NotaMessage";
import type { AccountAction } from "../../const/notagent-actions";

type Phase = "checking" | "email" | "signed-in";
type Payload = { authenticated?: boolean; status?: string; error?: string; google?: boolean; role?: "owner"|"member"; session_key?: string; url?: string };
type Ledger = { admission_enabled: boolean; total_cap_microusd: number; daily_cap_microusd: number; spent_total_microusd: number; reserved_total_microusd: number };
type TokenLedger = { token_cap: number; input_tokens: number; output_tokens: number; reasoning_tokens: number; reserved_tokens: number; completed_requests: number };
type MemberUsage = { input_tokens: number; output_tokens: number; reasoning_tokens: number; reserved_tokens: number; completed_requests: number; daily_requests: number; daily_limit?: number; global_daily_available?: boolean };
type Member = { user_id: string; email: string; status: "active"|"blocked"; created_at: string; usage: MemberUsage };
const usd = (micros: number) => (micros / 1000000).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");

async function session(body?: Record<string, string>): Promise<Payload> {
  const response = await fetch("/api/ai/pilot-session", {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
    cache: "no-store"
  });
  const data = await response.json() as Payload;
  if (!response.ok) throw new Error(data.error || "auth_unavailable");
  return data;
}

// Serialize refresh/logout across tabs where Web Locks is available.
let localAuthQueue: Promise<unknown> = Promise.resolve();
function authLock<T>(fn:()=>Promise<T>):Promise<T>{
 if(navigator.locks)return navigator.locks.request("impromptu-auth",fn);
 const next=localAuthQueue.then(fn,fn);localAuthQueue=next.catch(()=>{});return next;
}
async function resumeSession():Promise<Payload>{
 const data=await session();
 if(data.authenticated||!data.google)return data;
 return authLock(async()=>{const check=await session();return check.authenticated?check:session({action:"refresh"});});
}
async function ownerAction(body:Record<string,string|boolean>){
 const response=await fetch("/api/ai/pilot-budget",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw Error("management_unavailable");
 return data;
}
export default function PrivatePilotAccess({ active }: { active: boolean }) {
  const [closed,setClosed]=useState(false);
  const [phase, setPhase] = useState<Phase>("checking");
  const [email, setEmail] = useState("");
  const [identityAcknowledged,setIdentityAcknowledged]=useState(false);
  const [termsAcknowledged,setTermsAcknowledged]=useState(false);
  const [policyReady,setPolicyReady]=useState<boolean|undefined>(undefined);
  const [policy,setPolicy]=useState<{version:string;identity_agreements:boolean;ai_consent:boolean;eligibility_verified:boolean;internal_access?:boolean;policy_ready:boolean;receipts:{receipt_id:string;purpose:string;version:string;decision:string;recorded_at:string;text_sha256:string}[]}|null>(null);
  const [policyIdentity,setPolicyIdentity]=useState("");
  const [policyBusy,setPolicyBusy]=useState(false);
  const [policyNotice,setPolicyNotice]=useState("");
  const [google,setGoogle]=useState(false);
  const [role,setRole]=useState<"owner"|"member">("owner");
  const [identity,setIdentity]=useState("");
  const currentIdentity=useRef("");currentIdentity.current=identity;
  const policySequence=useRef(0);
  const [memberUsage,setMemberUsage]=useState<MemberUsage|null>(null);
  const [unresolved,setUnresolved]=useState(true);
  const [members,setMembers]=useState<Member[]|null>(null);
  const [adminNotice,setAdminNotice]=useState("");
  const [adminBusy,setAdminBusy]=useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [tokens, setTokens] = useState<TokenLedger | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [ledgerNotice, setLedgerNotice] = useState("");
  const [ledgerBusy, setLedgerBusy] = useState(false);
  const probe = useRef<AbortController | null>(null);

  const checkLedger = useCallback(async () => {
    probe.current?.abort();
    const controller = new AbortController();
    probe.current = controller;
    setLedgerBusy(true);
    setLedgerNotice("Checking budget ledger…");
    try {
      let response = await fetch("/api/ai/pilot-budget", {
        credentials: "same-origin", cache: "no-store", signal: controller.signal
      });
      if(response.status===401){
        const recovered=await resumeSession();
        if(controller.signal.aborted)return;
        if(recovered.google&&recovered.authenticated){
          response=await fetch("/api/ai/pilot-budget",{credentials:"same-origin",cache:"no-store",signal:controller.signal});
        }
      }
      const data = await response.json() as { ledger?: Ledger; tokens?: TokenLedger; error?: string; model_enabled?: boolean; role?: "owner"|"member"; session_key?:string; member_usage?:MemberUsage; unresolved?:boolean;policy_ready?:boolean };
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        setLedger(null);setTokens(null);setModelReady(false);
        setPhase("email");setIdentity("");setMemberUsage(null);setMembers(null);setUnresolved(true);
        setNotice("Session expired or missing. Please connect your identity again.");
        return;
      }
      if (!response.ok || (!data.ledger&&!(data.role==="member"&&data.member_usage)) || typeof data.model_enabled !== "boolean") {
        setLedger(null);setTokens(null);setModelReady(false);
        setLedgerNotice("Budget ledger unavailable (" + (data.error || "invalid_response") + "). AI remains disabled.");
        return;
      }
      setRole(data.role||"owner");setIdentity(data.session_key||"");
      setMemberUsage(data.member_usage||null);setUnresolved(data.unresolved??(!data.tokens||data.tokens.reserved_tokens>0));
      if(data.role==="member")setMembers(null);
      setLedger(data.ledger||null);
      setTokens(data.tokens||null);
      setModelReady(data.model_enabled===true);setPolicyReady(data.policy_ready);
      setLedgerNotice("Budget ledger verified.");
    } catch {
      if (!controller.signal.aborted) {setLedger(null);setTokens(null);setMemberUsage(null);setModelReady(false);setLedgerNotice("Budget check unavailable. AI remains disabled.");}
    } finally {
      if (!controller.signal.aborted) setLedgerBusy(false);
    }
  }, []);

  useEffect(() => {
    if (phase !== "signed-in") return;
    void checkLedger();
    const recheck = () => { if (document.visibilityState === "visible") void checkLedger(); };
    window.addEventListener("focus", recheck);
    const timer=window.setInterval(recheck,30000);
    return () => {
      window.removeEventListener("focus", recheck);
      window.clearInterval(timer);
      probe.current?.abort();
    };
  }, [phase, checkLedger]);

  useEffect(() => {
    if (!active) return;
    setClosed(false);
    let cancelled = false;
    // Supabase default Magic Link returns an access token as a URL fragment.
    // Clear it synchronously, then verify it server-side against Owner UID.
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = fragment.get("access_token");
    if (accessToken || fragment.has("error")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    const validToken = !!accessToken && /^[A-Za-z0-9_.-]{20,4096}$/.test(accessToken);
    const flow = validToken
      ? session({ action: "accept_magic_link", access_token: accessToken })
      : resumeSession();
    void flow.then((data) => {
      if (!cancelled) {setGoogle(data.google===true);setRole(data.role||"owner");setIdentity(data.session_key||"");setPhase(data.authenticated ? "signed-in" : "email");if(!data.authenticated){setLedger(null);setTokens(null);setMemberUsage(null);setMembers(null);setPolicy(null);setPolicyIdentity("");setModelReady(false);setPolicyReady(undefined);}if(!data.authenticated&&new URLSearchParams(window.location.search).get("auth")==="failed")setNotice("Google connection failed. Please try again.");}
    }).catch(() => {
      if (!cancelled) {
        setPhase("email");
        setNotice(accessToken ? "Magic Link expired or Owner authorization failed. Request a new link." : "Authentication temporarily unavailable. Try again.");
      }
    });
    return () => { cancelled = true; };
  }, [active]);

  async function handle(action: "request_otp" | "logout" | "google_start") {
    if (busy || (action==="google_start"&&(!identityAcknowledged||!termsAcknowledged))) return;
    setBusy(true);
    setNotice("");
    try {
      const data = await (action==="logout"?authLock(()=>session({action})):session(action==="google_start"?{action,preview_privacy:"accepted",preview_terms:"accepted"}:{action,email:email.trim()}));
      if(action==="google_start"&&data.url){window.location.assign(data.url);return;}
      if (action === "request_otp" && data.status === "otp_requested") {
        setNotice("Check your Owner email and open the newest Magic Link on this protected Preview.");
      } else if (action === "logout") {
        probe.current?.abort();
        setLedger(null);setTokens(null);setModelReady(false);
        setLedgerNotice("");setIdentity("");setMemberUsage(null);setMembers(null);setUnresolved(true);
        setLedgerBusy(false);
        setPhase("email");setIdentityAcknowledged(false);setTermsAcknowledged(false);setPolicy(null);setPolicyIdentity("");setPolicyReady(undefined);
      }
    } catch (error) {
      if (error instanceof Error && error.message === "email_rate_limited") {
        setNotice("Supabase email sending limit reached. Do not retry repeatedly. Try again after the quota resets.");
      } else {
        setNotice(action==="request_otp"?"Magic Link request unavailable. Check Supabase Auth email delivery and Preview configuration.":"Identity request unavailable. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const loadPolicy=useCallback(async(action?: "accept_ai"|"withdraw_ai")=>{
    if(!identity||!google)return;
    const sequence=++policySequence.current;
    const current=()=>policySequence.current===sequence&&currentIdentity.current===identity;
    setPolicyBusy(true);setPolicyNotice("");
    if(action)setModelReady(false);
    try{
      const response=await fetch("/api/ai/pilot-policy",{method:action?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:{"X-NOTA-Session":identity,...(action?{"Content-Type":"application/json"}:{})},...(action?{body:JSON.stringify({action})}:{})});
      const data=await response.json();
      if(!response.ok||data.version!=="p55-internal-pilot-v1"||!Array.isArray(data.receipts))throw Error("policy_unavailable");
      if(!current())return;
      setPolicy(data);setPolicyIdentity(identity);
      if(action){setPolicyNotice("Pilot agreement recorded. No public legal policy is effective.");await checkLedger();}
    }catch{if(current()){setPolicy(null);setPolicyNotice("Pilot agreement unavailable. No new access granted.");}}
    finally{if(current())setPolicyBusy(false);}
  },[identity,google,checkLedger]);
  useEffect(()=>{if(phase==="signed-in"&&identity&&google)void loadPolicy();else setPolicy(null);return()=>{policySequence.current++;};},[phase,identity,google,loadPolicy]);
  async function manage(body:Record<string,string|boolean>){
    if(adminBusy||role!=="owner"||!google)return;
    setAdminBusy(true);setAdminNotice("");
    try{
      const result=await ownerAction(body);
      if(body.action==="list_members")setMembers(Array.isArray(result.members)?result.members:[]);
      else {if(members!==null)setMembers((await ownerAction({action:"list_members"})).members);await checkLedger();}
      setAdminNotice("Updated.");
    }catch{setAdminNotice("Management request unavailable.");}
    finally{setAdminBusy(false);}
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handle("request_otp");
  }

  function showAccount(action:AccountAction){
    if(action==="Identity"||action==="Usage")void checkLedger();
    if((action==="Identity"||action==="Agreements"||action==="Receipts")&&google&&!policyBusy)void loadPolicy();
  }
  function accountResponse(action:AccountAction){
    if(action==="Identity")return <NotaMessage title="Your Identity">
      Here is what we can share about your connected identity. This is the current account state.<br/><br/>
      Identity: <span className="text-nota-green">Connected</span><br/>
      Role: {role==="owner"?"Owner":"Member"}<br/>
      AI access: <span className={modelReady&&!ledgerBusy?"text-nota-green":"text-nota-yellow"}>{ledgerBusy?"Checking":modelReady?"Available":"Not available"}</span><br/>
      Internal access: {policy&&policyIdentity===identity?(policy.internal_access?"Authorized":"Not authorized"):"Not verified here"}<br/><br/>
      AI-mediated · Public or dummy data only. Prompts go to BytePlus. Session-only history.<br/>
      <a className="terminal-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Notice</a>
    </NotaMessage>;
    if(action==="Usage")return <NotaMessage title="Your Usage">
      Here is the current record of resources used while conversing with us. This is a system record, not an AI estimate.<br/><br/>
      <div data-testid="pilot-budget-status">
      {memberUsage&&<p>Personal usage: <span className="text-nota-green">{(memberUsage.input_tokens+memberUsage.output_tokens).toLocaleString("en-US")} tokens</span></p>}
          <p role="status" className="text-nota-yellow">{ledgerNotice}</p>
          {ledger&&<div>
            <p>Ledger: CONNECTED · Admission: {ledger.admission_enabled?"ON":"OFF"}</p>
            <p>Nominal USD cap: {usd(ledger.total_cap_microusd)} total / {usd(ledger.daily_cap_microusd)} daily</p>
            <p>Nominal USD used: {usd(ledger.spent_total_microusd)} · Reserved: {usd(ledger.reserved_total_microusd)}</p>
          </div>}
          {tokens&&<div>
            <p>Input / output: {tokens.input_tokens} / {tokens.output_tokens} · Reserved: {tokens.reserved_tokens}</p>
            <p>Completed requests: {tokens.completed_requests}</p>
          </div>}
          {memberUsage&&<div><p>Your input / output: {memberUsage.input_tokens} / {memberUsage.output_tokens}</p><p>Your requests today: {memberUsage.daily_requests}{memberUsage.daily_limit!==undefined?" / "+memberUsage.daily_limit:""} (UTC)</p>{memberUsage.global_daily_available===false&&<p className="text-nota-yellow">Global daily request limit reached (UTC).</p>}<p>Completed: {memberUsage.completed_requests} · Reserved: {memberUsage.reserved_tokens}</p></div>}
          {google&&role==="owner"&&<details className="mt-1 border-t border-nota-border"><summary className="terminal-bold">Owner access management</summary>
            <button type="button" disabled={adminBusy} onClick={()=>void manage({action:"list_members"})} className="text-nota-yellow mr-3">Load Members</button>
            {ledger&&<button type="button" disabled={adminBusy} onClick={()=>{if(window.confirm(ledger.admission_enabled?"Pause all AI access?":"Resume budget admission within free-only caps? Internal authorization and data agreements remain required."))void manage({action:"set_admission",enabled:!ledger.admission_enabled});}} className="text-nota-yellow">{ledger.admission_enabled?"Pause AI":"Resume AI"}</button>}
            {adminNotice&&<p role="status">{adminNotice}</p>}
            {members?.map(m=><div key={m.user_id} className="flex flex-wrap gap-2"><span className="break-all">{m.email} · {m.status} · {m.usage.daily_requests} today</span><button type="button" disabled={adminBusy} onClick={()=>void manage({action:"set_member",user_id:m.user_id,status:m.status==="active"?"blocked":"active"})} className="text-nota-yellow">{m.status==="active"?"Block":"Unblock"}</button></div>)}
            {members?.length===0&&<p>No Members.</p>}
          </details>}
          <p>BytePlus ModelArk · Dola-Seed-2.0-mini 260428 · Free-only, no paid fallback.</p>
          <p>Local usage is not the provider invoice or remaining account quota.</p>
          <button type="button" disabled={ledgerBusy||busy} onClick={()=>void checkLedger()} className="text-nota-yellow hover:text-nota-cyan disabled:opacity-40">Check budget ledger</button>

      </div>
    </NotaMessage>;
    if(action==="Agreements")return <NotaMessage title="Our Agreements">
      Here are the current agreements for conversing with us using artificial intelligence.<br/><br/>
      <div data-testid="p55-policy-panel">
      {google?<>
          <p>Public Privacy Policy and Terms of Service v1.0 are NOT EFFECTIVE. These are internal pilot acknowledgements only.</p><p>For account access, correction or deletion requests, contact Prof. NOTA. Signing out does not delete your account or usage records. Automatic deletion is disabled.</p>
          {policy&&policyIdentity===identity&&<><p>Internal access: {policy.internal_access?"Authorized":"Not authorized"} · Identity agreements: {policy.identity_agreements?"Recorded":"Sign out and reconnect"} · AI test consent: {policy.ai_consent?"Accepted":"Not accepted"}</p>
          <p>I agree to send my prompts and relevant context to BytePlus ModelArk for internal pilot testing only. Provider safety logs and international processing may apply; no private data. I can withdraw this agreement.</p>
          <button type="button" disabled={policyBusy||!policy.identity_agreements||policy.ai_consent} className="text-nota-yellow mr-3" onClick={()=>void loadPolicy("accept_ai")}>Accept AI consent</button>
          <button type="button" disabled={policyBusy||!policy.ai_consent} className="text-nota-yellow" onClick={()=>void loadPolicy("withdraw_ai")}>Withdraw AI consent</button>
          </>}
          <button type="button" disabled={policyBusy} className="text-nota-yellow" onClick={()=>void loadPolicy()}>Refresh agreements</button>
          {policyNotice&&<p role="status">{policyNotice}</p>}

</>:<p>Agreement management is unavailable for this legacy session.</p>}
      </div>
      <a className="terminal-link" href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Notice</a>{" · "}<a className="terminal-link" href="/terms" target="_blank" rel="noopener noreferrer">Terms of Use</a>
    </NotaMessage>;
    if(action==="Receipts")return <NotaMessage title="Your Agreement Receipts">
      Here is the current record of your agreements with us.<br/><br/>
      {policyBusy?<p>Checking receipts…</p>:policy&&policyIdentity===identity?<div data-testid="nota-receipts">
       {policy.receipts.length===0?<p>No recorded agreements.</p>:policy.receipts.map(r=><div key={r.receipt_id} className="mb-3 break-words">
        <p>{r.purpose==="preview_ai"?"AI consent":r.purpose==="preview_privacy"?"Privacy":r.purpose==="preview_terms"?"Terms":r.purpose} · {r.decision} · {r.recorded_at}</p>
        <details><summary className="terminal-bold">Receipt details</summary><p className="break-all">{r.version} · {r.receipt_id} · SHA-256 {r.text_sha256}</p></details>
       </div>)}
      </div>:<p>Receipts unavailable. No record assumed.</p>}
      <button type="button" disabled={policyBusy} className="terminal-bold" onClick={()=>void loadPolicy()}>Refresh receipts</button>
    </NotaMessage>;
    return <NotaMessage title="Disconnect Your Identity">
      Signing out ends your session and clears the local transcript. Your usage and agreement records remain.<br/><br/>
      <button type="button" disabled={busy} className="terminal-bold" onClick={()=>void handle("logout")}>Confirm sign out</button>
      {notice&&<p role="status" className="text-nota-yellow">{notice}</p>}
    </NotaMessage>;
  }

  return <section aria-label="Prof. NOTA conversation terminal" data-testid="notagent-terminal" className={`rounded-md w-full h-full bg-nota-gray-dark/[.96] border border-solid border-nota-border font-nota text-sm shadow-terminal flex flex-col overflow-hidden cursor-default resize transition-all duration-100 ${closed?"scale-0 opacity-0":"scale-100 opacity-100"}`}>
    <TerminalTitle closeTerminal={()=>setClosed(true)} />
    {phase === "signed-in" ? <>
      <PrivatePilotChat key={identity||"legacy"} sessionKey={identity||undefined} active={active&&!closed} ready={modelReady&&!ledgerBusy&&!busy} unresolved={unresolved} policyRequired={google&&policyReady===false} accountBusy={busy||policyBusy||adminBusy} onAccountAction={showAccount} accountResponse={accountResponse} accessNotice={notice||(!modelReady&&!ledgerBusy?ledgerNotice==="Budget ledger verified."?(policyReady===false?"AI access requires internal authorization and your agreements. Open Agreements.":memberUsage?.daily_limit!==undefined&&memberUsage.daily_requests>=memberUsage.daily_limit?"Your daily request limit has been reached (UTC). Open Usage.":"AI access is currently unavailable. Open Usage."):(ledgerNotice||"Checking access…"):"")} onRefresh={checkLedger} onSessionExpired={()=>{setModelReady(false);void checkLedger();}}/>
    </> : <div className="min-h-0 flex-1 overflow-y-auto terminal-scrollbar px-1 pt-1 pb-2 text-nota-blue">
      <NotaMessage title={phase==="checking"?"Connect Your Identity":google?"Connect Your Identity":"Owner Access"}>
        Here, we can play, learn, and work together through conversations using artificial intelligence. Access is limited to authorized Prof. NOTA Inc. internal users.<br/><br/><br/>
        {"\u00a0"}So, how can we get to know you...<br/><br/>
        {phase==="checking"?<>Checking session…</>:google?<>
          Connect your verified Google identity to converse with us. Google and Supabase process sign-in; IMPROMPTU records your account UUID, email, role, status, session identifiers and usage metadata for access, security and accounting. Sign out ends this session; it does not delete your account or usage records.<br/><br/>
          Before connecting your identity, please read our <a className="terminal-link" href="/privacy" title="Read data use and retention information." target="_blank" rel="noopener noreferrer">Privacy Notice</a> and <a className="terminal-link" href="/terms" title="Read internal pilot terms." target="_blank" rel="noopener noreferrer">Terms of Use</a>.<br/><br/>
          <div data-testid="nota-identity-agreements" className="w-full min-w-0">
            <label className="flex items-start gap-2"><input className="shrink-0" data-testid="p55-identity-ack" type="checkbox" checked={identityAcknowledged} onChange={e=>setIdentityAcknowledged(e.target.checked)} disabled={busy}/><span className="min-w-0">I acknowledge the internal pilot identity notice. Google and Supabase process sign-in; IMPROMPTU records account, session and usage metadata.</span></label>
            <br/>
            <label className="flex items-start gap-2"><input className="shrink-0" data-testid="p55-terms-ack" type="checkbox" checked={termsAcknowledged} onChange={e=>setTermsAcknowledged(e.target.checked)} disabled={busy}/><span className="min-w-0">I agree to internal pilot testing only. Use dummy or public data, no abuse or paid services. Public Terms of Service v1.0 are not effective.</span></label>
          </div><br/>
          <button type="button" disabled={busy||!identityAcknowledged||!termsAcknowledged} onClick={()=>void handle("google_start")} className="terminal-bold disabled:opacity-40 disabled:cursor-not-allowed">Continue with Google</button>
        </>:<form onSubmit={submit} className="flex flex-col gap-2 w-full">
          <label htmlFor="pilot-owner-email" className="text-nota-yellow">Owner email</label>
          <input id="pilot-owner-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} className="w-full max-w-md rounded border border-nota-border bg-nota-black px-2 py-1 text-nota-gray"/>
          <button type="submit" disabled={busy} className="w-fit terminal-bold disabled:opacity-40 disabled:cursor-not-allowed">Send Magic Link</button>
        </form>}
        {notice&&<><br/><br/><span role="status" className="text-nota-yellow">{notice}</span></>}
        <br/><br/>
        Always remember, never enter <span className="terminal-error" title="Keep your private information safe.">seed phrases, credentials or private information</span>. Authentication does not enable paid AI.
      </NotaMessage>
    </div>}
  </section>;
}
