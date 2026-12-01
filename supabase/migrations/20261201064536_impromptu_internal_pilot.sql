-- Authorized four-user internal pilot; public-launch gates remain false.
-- No usage reset, token/monetary limit changes, public signup or deletion activation.
BEGIN;
create table pilot_private.internal_pilot_access (
 slot smallint primary key check(slot between 1 and 4),
 email text not null unique check(email=lower(trim(email)) and length(email) between 3 and 254),
 user_id uuid unique references auth.users(id) on delete cascade,
 role text not null check(role in ('owner','member')),
 authorized_at timestamptz not null default now()
);
alter table pilot_private.internal_pilot_access enable row level security;
revoke all on pilot_private.internal_pilot_access from public,anon,authenticated,service_role;
grant select on pilot_private.internal_pilot_access to service_role;
create function pilot_private.internal_pilot_member(p_uid uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from pilot_private.internal_pilot_access a join pilot_private.user_profiles p
 on lower(p.email)=a.email and p.role=a.role
 where p.user_id=p_uid and p.status='active' and (a.user_id is null or a.user_id=p_uid))
$$;
revoke execute on function pilot_private.internal_pilot_member(uuid) from public,anon,authenticated;
grant execute on function pilot_private.internal_pilot_member(uuid) to service_role;
alter table pilot_private.p55_agreements drop constraint p55_agreements_version_check;
alter table pilot_private.p55_agreements add constraint p55_agreements_version_check
 check(version in ('p55-protected-test-v1','p55-internal-pilot-v1'));
alter table pilot_private.p55_oauth_intents alter column version set default 'p55-internal-pilot-v1';


create or replace function pilot_private.p55_test_text(p_purpose text) returns text language sql immutable set search_path='' as $$
 select case p_purpose
 when 'preview_privacy' then 'I acknowledge the internal pilot identity notice. Google and Supabase process sign-in; IMPROMPTU records account, session and usage metadata.'
 when 'preview_terms' then 'I agree to internal pilot testing only. Use dummy or public data, no abuse or paid services. Public Terms of Service v1.0 are not effective.'
 when 'preview_ai' then 'I agree to send my prompts and relevant context to BytePlus ModelArk for internal pilot testing only. Provider safety logs and international processing may apply; no private data. I can withdraw this agreement.'
 end
$$;

create or replace function pilot_private.p55_accepted(p_uid uuid,p_purpose text) returns boolean language sql stable set search_path='' as $$
 select coalesce((select a.decision='accepted' and a.text_sha256=encode(sha256(convert_to(pilot_private.p55_test_text(p_purpose),'UTF8')),'hex')
 from pilot_private.p55_agreements a where a.user_id=p_uid and a.purpose=p_purpose and a.version='p55-internal-pilot-v1'
 order by a.event_seq desc limit 1),false)
$$;

create or replace function pilot_private.p55_ready(p_uid uuid) returns boolean language sql stable set search_path='' as $$
 -- Internal membership is authorization, NOT a claim of age or public-release verification.
 select pilot_private.internal_pilot_member(p_uid)
 and pilot_private.p55_accepted(p_uid,'preview_privacy')
 and pilot_private.p55_accepted(p_uid,'preview_terms')
 and pilot_private.p55_accepted(p_uid,'preview_ai')
$$;

create or replace function public.p53_policy_register(p_uid uuid,p_sid uuid,p_email text,p_role text,p_nonce text) returns jsonb language plpgsql set search_path='' as $$
declare p jsonb;
begin
 if not exists(select 1 from pilot_private.internal_pilot_access a where a.email=lower(p_email)
 and a.role=p_role and (a.user_id is null or a.user_id=p_uid)) then return null; end if;
 -- Atomic one-time binding to the verified PKCE callback, never a browser-supplied UID.
 delete from pilot_private.p55_oauth_intents where nonce_hash=p_nonce and expires_at>clock_timestamp() and version='p55-internal-pilot-v1' and privacy_sha256=encode(sha256(convert_to(pilot_private.p55_test_text('preview_privacy'),'UTF8')),'hex') and terms_sha256=encode(sha256(convert_to(pilot_private.p55_test_text('preview_terms'),'UTF8')),'hex');
 if not found then return null; end if;
 perform 1 from pilot_private.budget where name='p51r' for update;
 p:=public.p53_register(p_uid,p_sid,p_email,p_role);
 if p is null then return null; end if;
 insert into pilot_private.p55_agreements(user_id,purpose,version,text_sha256,decision)
 select p_uid,k,'p55-internal-pilot-v1',encode(sha256(convert_to(pilot_private.p55_test_text(k),'UTF8')),'hex'),'accepted'
 from unnest(array['preview_privacy','preview_terms']) k;
 return p;
end $$;

create or replace function public.p53_policy_state(p_uid uuid,p_sid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('version','p55-internal-pilot-v1','effective',false,
 'internal_access',pilot_private.internal_pilot_member(p_uid),
 'eligibility_verified',exists(select 1 from pilot_private.p55_eligibility where user_id=p_uid and verified_at<=now() and expires_at>now()),
 'identity_agreements',pilot_private.p55_accepted(p_uid,'preview_privacy') and pilot_private.p55_accepted(p_uid,'preview_terms'),
 'ai_consent',pilot_private.p55_accepted(p_uid,'preview_ai'),
 'policy_ready',pilot_private.p55_ready(p_uid),
 'receipts',coalesce((select jsonb_agg(to_jsonb(t)) from
 (select receipt_id,purpose,version,text_sha256,decision,recorded_at from pilot_private.p55_agreements where user_id=p_uid order by event_seq desc limit 100)t),'[]'::jsonb))
 where public.p53_session(p_uid,p_sid) is not null
$$;

create or replace function public.p53_policy_action(p_uid uuid,p_sid uuid,p_action text,p_version text) returns jsonb language plpgsql set search_path='' as $$
begin
 if p_version is distinct from 'p55-internal-pilot-v1' then return null; end if;
 if p_action not in ('accept_ai','withdraw_ai') or p_action is null then return null; end if;
 -- Same lock order as reserve; no new request can be admitted after withdrawal commits.
 perform 1 from pilot_private.budget where name='p51r' for update;
 if public.p53_session(p_uid,p_sid) is null then return null; end if;
 if p_action='accept_ai' and not (pilot_private.p55_accepted(p_uid,'preview_privacy') and pilot_private.p55_accepted(p_uid,'preview_terms')) then return null; end if;
 if pilot_private.p55_accepted(p_uid,'preview_ai') is distinct from (p_action='accept_ai') then
 insert into pilot_private.p55_agreements(user_id,purpose,version,text_sha256,decision)
 values(p_uid,'preview_ai','p55-internal-pilot-v1',encode(sha256(convert_to(pilot_private.p55_test_text('preview_ai'),'UTF8')),'hex'),case p_action when 'accept_ai' then 'accepted' else 'withdrawn' end);
 end if;
 return public.p53_policy_state(p_uid,p_sid);
end $$;


-- Old deployments cannot create receipts for text they never displayed.
create or replace function public.p53_policy_start(p_nonce text) returns boolean
language sql set search_path='' as $$ select false $$;
create function public.p53_policy_start(p_nonce text,p_version text) returns boolean
language plpgsql set search_path='' as $$
begin
 if p_version is distinct from 'p55-internal-pilot-v1' or p_nonce is null or p_nonce !~ '^[0-9a-f]{64}$' then return false; end if;
 delete from pilot_private.p55_oauth_intents where expires_at<=clock_timestamp();
 insert into pilot_private.p55_oauth_intents(nonce_hash,version) values(p_nonce,p_version) on conflict do nothing;
 return found;
end $$;
create or replace function public.p53_policy_action(p_uid uuid,p_sid uuid,p_action text) returns jsonb
language sql set search_path='' as $$ select null::jsonb $$;
revoke execute on function public.p53_policy_start(text,text),public.p53_policy_action(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.p53_policy_start(text,text),public.p53_policy_action(uuid,uuid,text,text) to service_role;

-- Existing public gate, eligibility, lifecycle gates and cumulative ledger are untouched.
COMMIT;
