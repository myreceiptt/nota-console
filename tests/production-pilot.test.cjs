'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const owner='12345678-1234-4234-8234-123456789abc',member='12345678-1234-4234-8234-999999999999',sid='e7e2fc40-7fd2-4f36-9a8e-112820260052';
const origin='https://prompt.endhonesa.com';
Object.assign(process.env,{VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',P53_PRODUCTION_AUTHORIZED:'true',P53_INTERNAL_PILOT:'true',P53_AUTH_ENABLED:'true',P53_INTERNAL_MEMBER_EMAILS:'member@example.com',PILOT_OWNER_USER_ID:owner,PILOT_OWNER_EMAIL:'owner@example.com',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'dummy-public',SUPABASE_SERVICE_ROLE_KEY:'dummy-service',P51R_ARK_FREE_ONLY:'true',ARK_API_KEY:'dummy-not-a-real-key'});
const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:member,session_id:sid})).toString('base64url')+'.mockSignature';
const cookie='__Host-nota_p53_access='+token;
const user={id:member,email:'member@example.com',email_confirmed_at:'2026-01-01',identities:[{provider:'google'}]};
const profile={user_id:member,role:'member',expires_at:new Date(Date.now()+86400000).toISOString()};
function req(method='GET',body,headers={}){return {method,body,url:'/api/ai/pilot-session',headers:{host:'prompt.endhonesa.com',origin,'content-type':'application/json',...headers}};}
function res(){return {statusCode:200,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(v){this.body=v?JSON.parse(v):undefined;}};}
test('Production uses the exact canonical PKCE callback and fails closed without explicit release flags',async()=>{
 const auth=await import('../lib/ai/p53-auth.mjs'),h=(await import('../api/ai/pilot-session.mjs')).default;
 assert.equal(auth.ORIGIN,origin);let calls=0;
 global.fetch=async(url)=>{calls++;assert.equal(new URL(url).pathname,'/rest/v1/rpc/p53_policy_start');return Response.json(true);};
 const r=res();await h(req('POST',{action:'google_start',preview_privacy:'accepted',preview_terms:'accepted'}),r);
 assert.equal(r.statusCode,200);assert.equal(new URL(r.body.url).searchParams.get('redirect_to'),origin+'/api/ai/pilot-session?oauth=1');
 assert.match(r.headers['set-cookie'],/HttpOnly; Secure; SameSite=Lax/);
 for(const key of ['P53_PRODUCTION_AUTHORIZED','P53_INTERNAL_PILOT','P53_AUTH_ENABLED']){process.env[key]='false';const denied=res();await h(req(),denied);assert.equal(denied.statusCode,503);process.env[key]='true';}
 assert.equal(calls,1);
});
test('Anonymous requests and alternate hostnames cannot reserve or consume AI in Production',async()=>{
 let calls=0;global.fetch=async()=>{calls++;throw Error('unexpected upstream');};
 for(const [path,method,body] of [['pilot','POST',{message:'hello'}],['pilot-budget','GET'],['pilot-policy','GET']]){
  const h=(await import('../api/ai/'+path+'.mjs')).default;const r=res();await h(req(method,body),r);assert.equal(r.statusCode,401);
 }
 const h=(await import('../api/ai/pilot-session.mjs')).default,r=res();await h(req('POST',{action:'google_start',preview_privacy:'accepted',preview_terms:'accepted'},{host:'other.vercel.app',origin:'https://other.vercel.app'}),r);assert.equal(r.statusCode,403);assert.equal(calls,0);
});
test('Production rejects unlisted Google users before registration and rejects revoked sessions',async()=>{
 const h=(await import('../api/ai/pilot-session.mjs')).default;let email='outsider@example.com',registered=0,revoked=false;
 global.fetch=async(url)=>{const p=new URL(url).pathname;if(p.endsWith('/user'))return Response.json({...user,email});if(p.endsWith('/p53_session'))return Response.json(revoked?null:profile);if(p.endsWith('/token'))return Response.json({access_token:token,refresh_token:'dummyRefreshToken123'});if(p.endsWith('/p53_policy_register')){registered++;return Response.json(profile);}throw Error('unexpected');};
 const callback=req('GET',undefined,{cookie:'__Host-nota_p53_pkce='+'v'.repeat(64)});callback.url+='?oauth=1&code=1234567890abcdef';
 let r=res();await h(callback,r);assert.match(r.headers.location,/auth=failed/);assert.equal(registered,0);
 email='member@example.com';r=res();await h(callback,r);assert.equal(r.headers.location,origin+'/?notagent=1');assert.equal(registered,1);
 r=res();await h(req('GET',undefined,{cookie}),r);assert.equal(r.body.authenticated,true);
 revoked=true;r=res();await h(req('GET',undefined,{cookie}),r);assert.equal(r.body.authenticated,false);
});
test('Production shares atomic admission and never calls the model when consent or quota denies',async()=>{
 const h=(await import('../api/ai/pilot.mjs')).default;const calls=[];
 global.fetch=async(url,opt)=>{const p=new URL(url).pathname;calls.push(p);if(p.endsWith('/user'))return Response.json(user);if(p.endsWith('/p53_session'))return Response.json(profile);if(p.endsWith('/p53_reserve')){assert.equal(JSON.parse(opt.body).p_uid,member);return Response.json(false);}throw Error('unexpected provider call');};
 const headers={cookie,'x-nota-session':createHash('sha256').update(member+':'+sid).digest('base64url'),'x-nota-privacy':'p55-internal-pilot-v1'};
 let r=res();await h(req('POST',{message:'hello'},headers),r);assert.equal(r.statusCode,429);assert.ok(calls.some(x=>x.endsWith('/p53_reserve')));assert.ok(!calls.some(x=>x.includes('/chat/completions')));
 process.env.P51R_ARK_FREE_ONLY='false';calls.length=0;r=res();await h(req('POST',{message:'hello'},headers),r);assert.equal(r.statusCode,503);assert.equal(calls.length,0);process.env.P51R_ARK_FREE_ONLY='true';
});
