// CONOTA policy text follows the original !whois! line-break and signature pattern.
export type PolicyCommand = "!privacy!" | "!terms!" | "!transparancy!";
export function policyRouteCommand(path: string): PolicyCommand | undefined {
  switch(path.replace(/\/$/,"")) {
    case "/privacy": case "/privacy-preview.html": return "!privacy!";
    case "/terms": return "!terms!";
    case "/transparency": case "/transparancy": return "!transparancy!";
    default: return undefined;
  }
}
export const isTransparencyCommand = (text:string):boolean =>
  ["!transparancy!","!transparency!"].includes(text.trim().toLowerCase().split(" ")[0]);
const signature = '<a class="terminal-link" href="https://deeplink.endhonesa.com/" title="List of our deep links." target="_blank" rel="noreferrer">Prof. NOTA</a>';
function policyText(command:PolicyCommand,title:string,description:string,intro:string,sections:{heading:string;paragraphs:string[]}[]):string {
  return `
  <span class="terminal-title">==== ${title} =======</span><br />
  <br />
  &nbsp;Hi, we are ${signature}!<br />
  <br />
  ${intro}<br />
  ${sections.map(s=>`<br /><br />
  &nbsp;${s.heading}...<br />
  <br />
  ${s.paragraphs.join("<br />\n  <br />\n  ")}<br />`).join("\n  ")}
  <br />
  &nbsp;Regards,<br>
  &nbsp;${signature}<br />
  <br /><br />
  <span class="terminal-title">==== 47 - <span class="terminal-bold" title="${description}">${command}</span> =======</span>
  `;
}
export const privacyText=()=>policyText("!privacy!","Our Privacy Notice !!!!","Here we will share how we handle your information.","Here we will share how we handle your information whenever you interact with us. IMPROMPTU v1.0 is a four-user internal pilot for Prof. NOTA Inc. (Version p55-internal-pilot-v1). Our command prompts are public; AI conversations require an authorized Google account. Public-launch Privacy Policy and Terms drafts remain NOT EFFECTIVE.",[
 {heading:"Identity and access",paragraphs:["Google and Supabase process sign-in. IMPROMPTU records your account UUID, verified email, role, access status, session identifiers and timestamps, usage metadata and versioned acknowledgement receipts. OAuth intent hashes expire after 10 minutes. Application sessions have a maximum validity of 30 days, subject to revocation and provider session validity. Internal authorization is not age verification; no identity document, biometric or date of birth is requested."]},
 {heading:"Our conversation",paragraphs:["Prompts, relevant conversation history and approved Prof. NOTA context are sent to BytePlus ModelArk. Use public or dummy data only. Do not enter credentials, recovery phrases, private information or confidential work. The app does not intentionally persist chat transcripts; New Chat, logout and reload clear conversation memory.","BytePlus and hosting/authentication providers have separate processing, safety logs, retention and backup practices; zero retention and Indonesia-only processing are not promised. AI output and references can be wrong and are not live verification."]},
 {heading:"Resource limits",paragraphs:["Dola-Seed-2.0-mini is the only model. Free Tokens Only Mode, the shared cumulative token ledger, existing daily/rate/concurrency limits and the Owner pause control remain in place. There is no paid fallback, automatic retry or autonomous action.","Daily limits reset at 00:00 UTC: 74 requests for the Owner, 3 per Member, 121 shared; availability also depends on remaining provider quota and safety reservations. Nominal USD accounting is not an invoice."]},
 {heading:"Acknowledgements and retained records",paragraphs:["Connect your identity after reading the notices. Separately accept AI processing before sending a prompt. You may withdraw that acknowledgement; subsequent AI requests will be denied. Historical receipts, identity/session records and usage accounting remain retained for access control, security and reconciliation.","Signing out does not delete them. Automated deletion and retention jobs remain disabled; no unverified deletion promise is made. Contact us through our <a class=\"terminal-link\" href=\"https://nota.endhonesa.com/\" title=\"Our existing contact entry point.\" target=\"_blank\" rel=\"noreferrer\">existing contact entry point</a> for access, correction or deletion requests."]},
 {heading:"Our service providers",paragraphs:["Vercel hosts the app, Google Fonts supplies the terminal font, and the existing Vercel Analytics integration remains. Individual usage is visible only to its user and authorized Owner management. Public aggregate counts are suppressed."]}
]);
export const termsText=()=>policyText("!terms!","Our Terms of Use !!!!","Here we will share our internal pilot terms of use.","Before we play, learn, and work together, there are a few things we would like you to understand. IMPROMPTU v1.0 is an internal pilot; public Terms of Service drafts remain NOT EFFECTIVE.",[
 {heading:"Access and use",paragraphs:["AI access is limited to four authorized internal users. Use public or dummy data only; do not enter credentials, private information or confidential work. Do not abuse the service."]},
 {heading:"Our conversation",paragraphs:["AI can make mistakes. No paid fallback, automatic retries or autonomous actions. Use the '<span class=\"terminal-bold\" title=\"Here we will share how we handle your information.\">!privacy!</span>' command to read our data notice. Reading these commands does not replace the required identity and AI processing acknowledgements."]}
]);
export type Receipt = {snapshot_day:string;model:string;canonical_version:string;policy_version:string};
export function readTransparencyReceipt(value:unknown):Receipt|null {
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(v.policy_effective!==false||v.counts_suppressed!==true||typeof v.snapshot_day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v.snapshot_day))return null;
  const safe=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9. _-]{1,100}$/.test(x);
  if(!safe(v.model)||!safe(v.canonical_version)||!safe(v.policy_version))return null;
  return {snapshot_day:v.snapshot_day,model:v.model,canonical_version:v.canonical_version,policy_version:v.policy_version};
}
export function transparencyText(state:"loading"|"unavailable"|"available"="loading",receipt?:Receipt):string {
  const paragraphs=state==="available"&&receipt?[
    "Daily receipt available. Aggregate metrics suppressed.",
    "Snapshot day (UTC): "+receipt.snapshot_day+"<br />\n  Model: "+receipt.model+"<br />\n  Canonical version: "+receipt.canonical_version+"<br />\n  Policy version: "+receipt.policy_version+"<br />\n  Resource mode: Free only; internal authorization, consent and budget limits apply.",
    "Aggregate requests and tokens: Suppressed — privacy threshold pending. No individual activity disclosed."
  ]:[state==="loading"?"Checking daily receipt…":"Daily receipt unavailable. No data assumed."];
  return policyText("!transparancy!","Our Transparency !!!!","Here we will share our service information.","Here we will share what we can about our current service. IMPROMPTU v1.0 is an internal pilot; public policy drafts remain NOT EFFECTIVE.",[{heading:"Our daily receipt",paragraphs}]);
}
