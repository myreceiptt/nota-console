-- P5.5 protected Preview only. No final legal acceptance or real account deletion.
-- Existing cumulative ledger, reservation, rate, global and monetary guards unchanged.
BEGIN;
create table pilot_private.p55_gate (
 singleton boolean primary key default true check(singleton),
 verified boolean not null default false
);
insert into pilot_private.p55_gate(singleton,verified) values(true,false);
create table pilot_private.p55_eligibility (
 user_id uuid primary key references pilot_private.user_profiles(user_id) on delete cascade,
 verified_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>verified_at),
 evidence_reference text not null check(length(evidence_reference) between 1 and 128)
);
create table pilot_private.p55_oauth_intents (
 nonce_hash text primary key check(nonce_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null default (clock_timestamp()+interval '10 minutes')
);
create table pilot_private.p55_agreements (
 receipt_id uuid primary key default gen_random_uuid(),
 user_id uuid references pilot_private.user_profiles(user_id) on delete set null,
 purpose text not null check(purpose in ('preview_privacy','preview_terms','preview_ai')),
 version text not null check(version='p55-protected-test-v1'),
 text_sha256 text not null check(text_sha256 ~ '^[0-9a-f]{64}$'),
 decision text not null check(decision in ('accepted','withdrawn')),
 recorded_at timestamptz not null default clock_timestamp()
);
create index p55_agreement_user_purpose_time on pilot_private.p55_agreements(user_id,purpose,recorded_at desc);
alter table pilot_private.p55_gate enable row level security;
alter table pilot_private.p55_eligibility enable row level security;
alter table pilot_private.p55_oauth_intents enable row level security;
alter table pilot_private.p55_agreements enable row level security;
revoke all on pilot_private.p55_gate,pilot_private.p55_eligibility,pilot_private.p55_oauth_intents,pilot_private.p55_agreements from public,anon,authenticated,service_role;
grant select on pilot_private.p55_gate,pilot_private.p55_eligibility to service_role;
grant select,insert,delete on pilot_private.p55_oauth_intents to service_role;
grant select,insert on pilot_private.p55_agreements to service_role;
-- These are TEST notices only, not the frozen public legal documents.
create function pilot_private.p55_test_text(p_purpose text) returns text language sql immutable set search_path='' as $$
 select case p_purpose
 when 'preview_privacy' then 'I acknowledge the protected Preview identity notice. Google and Supabase process sign-in; IMPROMPTU records account, session and usage metadata.'
 when 'preview_terms' then 'I agree to protected Preview testing only. Use dummy or public data, no abuse or paid services. Public Terms of Service v1.0 are not effective.'
 when 'preview_ai' then 'I agree to send my prompts and relevant context to BytePlus ModelArk for protected Preview testing only. Provider safety logs and international processing may apply; no private data. I can withdraw this agreement.'
 end
$$;
create function pilot_private.p55_accepted(p_uid uuid,p_purpose text) returns boolean language sql stable set search_path='' as $$
 select coalesce((select a.decision='accepted' and a.text_sha256=encode(sha256(convert_to(pilot_private.p55_test_text(p_purpose),'UTF8')),'hex')
 from pilot_private.p55_agreements a where a.user_id=p_uid and a.purpose=p_purpose and a.version='p55-protected-test-v1'
 order by a.recorded_at desc,a.receipt_id desc limit 1),false)
$$;
create function pilot_private.p55_ready(p_uid uuid) returns boolean language sql stable set search_path='' as $$
 select coalesce((select verified from pilot_private.p55_gate where singleton),false)
 and exists(select 1 from pilot_private.p55_eligibility where user_id=p_uid and expires_at>now())
 and pilot_private.p55_accepted(p_uid,'preview_privacy')
 and pilot_private.p55_accepted(p_uid,'preview_terms')
 and pilot_private.p55_accepted(p_uid,'preview_ai')
$$;
create function public.p53_policy_start(p_nonce text) returns boolean language plpgsql set search_path='' as $$
begin
 if p_nonce is null or p_nonce !~ '^[0-9a-f]{64}$' then return false; end if;
 delete from pilot_private.p55_oauth_intents where expires_at<=clock_timestamp();
 insert into pilot_private.p55_oauth_intents(nonce_hash) values(p_nonce) on conflict do nothing;
 return found;
end $$;
create function public.p53_policy_register(p_uid uuid,p_sid uuid,p_email text,p_role text,p_nonce text) returns jsonb language plpgsql set search_path='' as $$
declare p jsonb;
begin
 -- Atomic one-time binding to the verified PKCE callback, never a browser-supplied UID.
 delete from pilot_private.p55_oauth_intents where nonce_hash=p_nonce and expires_at>clock_timestamp();
 if not found then return null; end if;
 perform 1 from pilot_private.budget where name='p51r' for update;
 p:=public.p53_register(p_uid,p_sid,p_email,p_role);
 if p is null then return null; end if;
 insert into pilot_private.p55_agreements(user_id,purpose,version,text_sha256,decision)
 select p_uid,k,'p55-protected-test-v1',encode(sha256(convert_to(pilot_private.p55_test_text(k),'UTF8')),'hex'),'accepted'
 from unnest(array['preview_privacy','preview_terms']) k;
 return p;
end $$;
create function public.p53_policy_state(p_uid uuid,p_sid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('version','p55-protected-test-v1','effective',false,
 'eligibility_verified',exists(select 1 from pilot_private.p55_eligibility where user_id=p_uid and expires_at>now()),
 'identity_agreements',pilot_private.p55_accepted(p_uid,'preview_privacy') and pilot_private.p55_accepted(p_uid,'preview_terms'),
 'ai_consent',pilot_private.p55_accepted(p_uid,'preview_ai'),
 'policy_ready',pilot_private.p55_ready(p_uid),
 'receipts',coalesce((select jsonb_agg(to_jsonb(t)) from
 (select receipt_id,purpose,version,text_sha256,decision,recorded_at from pilot_private.p55_agreements where user_id=p_uid order by recorded_at desc,receipt_id desc limit 100)t),'[]'::jsonb))
 where public.p53_session(p_uid,p_sid) is not null
$$;
create function public.p53_policy_action(p_uid uuid,p_sid uuid,p_action text) returns jsonb language plpgsql set search_path='' as $$
begin
 if p_action not in ('accept_ai','withdraw_ai') or p_action is null then return null; end if;
 -- Same lock order as reserve; no new request can be admitted after withdrawal commits.
 perform 1 from pilot_private.budget where name='p51r' for update;
 if public.p53_session(p_uid,p_sid) is null then return null; end if;
 if p_action='accept_ai' and not (pilot_private.p55_accepted(p_uid,'preview_privacy') and pilot_private.p55_accepted(p_uid,'preview_terms')) then return null; end if;
 if pilot_private.p55_accepted(p_uid,'preview_ai') is distinct from (p_action='accept_ai') then
 insert into pilot_private.p55_agreements(user_id,purpose,version,text_sha256,decision)
 values(p_uid,'preview_ai','p55-protected-test-v1',encode(sha256(convert_to(pilot_private.p55_test_text('preview_ai'),'UTF8')),'hex'),case p_action when 'accept_ai' then 'accepted' else 'withdrawn' end);
 end if;
 return public.p53_policy_state(p_uid,p_sid);
end $$;
revoke execute on function pilot_private.p55_test_text(text),pilot_private.p55_accepted(uuid,text),pilot_private.p55_ready(uuid),public.p53_policy_start(text),public.p53_policy_register(uuid,uuid,text,text,text),public.p53_policy_state(uuid,uuid),public.p53_policy_action(uuid,uuid,text) from public,anon,authenticated;
grant execute on function pilot_private.p55_test_text(text),pilot_private.p55_accepted(uuid,text),pilot_private.p55_ready(uuid),public.p53_policy_start(text),public.p53_policy_register(uuid,uuid,text,text,text),public.p53_policy_state(uuid,uuid),public.p53_policy_action(uuid,uuid,text) to service_role;
create or replace function public.p53_reserve(p_id uuid,p_uid uuid,p_sid uuid) returns boolean
language plpgsql set search_path='' as $$
declare v_role text; v_count bigint;
begin
 -- Same global lock as P5.1R; atomically apply both user and global limits.
 perform 1 from pilot_private.budget where name='p51r' for update;
 select p.role into v_role from pilot_private.user_profiles p join pilot_private.user_sessions s using(user_id)
 where p.user_id=p_uid and s.session_id=p_sid and p.status='active' and s.revoked_at is null and s.expires_at>now()
 for update of p,s;
 if not found or not pilot_private.p55_ready(p_uid) then return false; end if;
 select count(*) into v_count from pilot_private.ark_usage where user_id=p_uid and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
 if v_role not in ('owner','member') or v_count >= (case when v_role='owner' then 74 else 3 end) then return false; end if;
 if not public.p51r_ark_reserve(p_id) then return false; end if;
 update pilot_private.ark_usage set user_id=p_uid where id=p_id;
 return true;
end $$;
create or replace function public.p53_usage(p_uid uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('input_tokens',coalesce(sum(input_tokens),0),'output_tokens',coalesce(sum(output_tokens),0),
 'reasoning_tokens',coalesce(sum(reasoning_tokens),0),'reserved_tokens',coalesce(sum(reserved_tokens) filter(where input_tokens is null),0),
 'completed_requests',count(*) filter(where input_tokens is not null),
 'daily_requests',count(*) filter(where created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),
 'daily_limit',(select case role when 'owner' then 74 when 'member' then 3 else 0 end from pilot_private.user_profiles where user_id=p_uid),
 'policy_ready',pilot_private.p55_ready(p_uid),
 'global_daily_available',coalesce((select requests<121 from pilot_private.daily_budget where spend_day=(now() at time zone 'UTC')::date),true))
 from pilot_private.ark_usage where user_id=p_uid
$$;

-- A legacy P5.1R direct reservation cannot be called from the new branch without P5.3 identity;
-- no change to the underlying accounting RPC (used atomically by p53_reserve).
COMMIT;
