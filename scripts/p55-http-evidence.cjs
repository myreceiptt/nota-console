// Read-only public HTTP evidence; never sends prompts or credentials.
// Print only allowlisted response metadata, not cookies or body.
const root="https://prompt.endhonesa.com";
const preview="https://prompt-endhonesa-com-git-feature-impromptu-p51-8a1c22-prof-nota.vercel.app";
const keys=["content-type","content-security-policy","content-security-policy-report-only","x-content-type-options","x-frame-options","referrer-policy","strict-transport-security","cache-control"];
async function check(url){try{const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(10000)});console.log(JSON.stringify({url,status:r.status,headers:Object.fromEntries(keys.map(k=>[k,r.headers.get(k)]))}));return r;}catch(e){console.log(JSON.stringify({url,unavailable:true,error:e.name}));return null;}}
(async()=>{const home=await check(root+"/");if(home?.status===200&&home.headers.get("content-type")?.includes("text/html")){const html=await home.text();const asset=html.match(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/g)||[];for(const v of [...new Set(asset)].slice(0,4)){const path=v.match(/"([^"]+)"/)?.[1];if(path)await check(root+path);}}for(const path of ["/api/ai/chat","/api/ai/pilot","/api/ai/pilot-session","/api/ai/pilot-budget","/prof-nota-v.1.47.png"])await check(root+path);await check(preview+"/");})().catch(e=>{console.log("HTTP evidence incomplete: "+e.name);});
