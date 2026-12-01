-- Protected Preview only. Preserve all token, cost, global, rate and concurrency guards.
BEGIN;
alter table pilot_private.p55_oauth_intents
 add column version text not null default 'p55-protected-test-v1',
 add column privacy_sha256 text not null default encode(sha256(convert_to(pilot_private.p55_test_text('preview_privacy'),'UTF8')),'hex'),
 add column terms_sha256 text not null default encode(sha256(convert_to(pilot_private.p55_test_text('preview_terms'),'UTF8')),'hex');
alter table pilot_private.p55_agreements add column event_seq bigint generated always as identity unique;
grant usage on sequence pilot_private.p55_agreements_event_seq_seq to service_role;
create or replace function pilot_private.p55_accepted(p_uid uuid,p_purpose text) returns boolean language sql stable set search_path='' as $$
 select coalesce((select a.decision='accepted' and a.text_sha256=encode(sha256(convert_to(pilot_private.p55_test_text(p_purpose),'UTF8')),'hex')
 from pilot_private.p55_agreements a where a.user_id=p_uid and a.purpose=p_purpose and a.version='p55-protected-test-v1'
 order by a.event_seq desc limit 1),false)
$$;

create or replace function pilot_private.p55_ready(p_uid uuid) returns boolean language sql stable set search_path='' as $$
 select coalesce((select verified from pilot_private.p55_gate where singleton),false)
 and exists(select 1 from pilot_private.p55_eligibility where user_id=p_uid and verified_at<=now() and expires_at>now())
 and pilot_private.p55_accepted(p_uid,'preview_privacy')
 and pilot_private.p55_accepted(p_uid,'preview_terms')
 and pilot_private.p55_accepted(p_uid,'preview_ai')
$$;

create or replace function public.p53_policy_register(p_uid uuid,p_sid uuid,p_email text,p_role text,p_nonce text) returns jsonb language plpgsql set search_path='' as $$
declare p jsonb;
begin
 -- Atomic one-time binding to the verified PKCE callback, never a browser-supplied UID.
 delete from pilot_private.p55_oauth_intents where nonce_hash=p_nonce and expires_at>clock_timestamp() and version='p55-protected-test-v1' and privacy_sha256=encode(sha256(convert_to(pilot_private.p55_test_text('preview_privacy'),'UTF8')),'hex') and terms_sha256=encode(sha256(convert_to(pilot_private.p55_test_text('preview_terms'),'UTF8')),'hex');
 if not found then return null; end if;
 perform 1 from pilot_private.budget where name='p51r' for update;
 p:=public.p53_register(p_uid,p_sid,p_email,p_role);
 if p is null then return null; end if;
 insert into pilot_private.p55_agreements(user_id,purpose,version,text_sha256,decision)
 select p_uid,k,'p55-protected-test-v1',encode(sha256(convert_to(pilot_private.p55_test_text(k),'UTF8')),'hex'),'accepted'
 from unnest(array['preview_privacy','preview_terms']) k;
 return p;
end $$;

create or replace function public.p53_policy_state(p_uid uuid,p_sid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('version','p55-protected-test-v1','effective',false,
 'eligibility_verified',exists(select 1 from pilot_private.p55_eligibility where user_id=p_uid and verified_at<=now() and expires_at>now()),
 'identity_agreements',pilot_private.p55_accepted(p_uid,'preview_privacy') and pilot_private.p55_accepted(p_uid,'preview_terms'),
 'ai_consent',pilot_private.p55_accepted(p_uid,'preview_ai'),
 'policy_ready',pilot_private.p55_ready(p_uid),
 'receipts',coalesce((select jsonb_agg(to_jsonb(t)) from
 (select receipt_id,purpose,version,text_sha256,decision,recorded_at from pilot_private.p55_agreements where user_id=p_uid order by event_seq desc limit 100)t),'[]'::jsonb))
 where public.p53_session(p_uid,p_sid) is not null
$$;

create function pilot_private.p55_ark_reserve(p_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare b pilot_private.budget%rowtype; used bigint;
begin
 if p_id is null then return false; end if;
 select * into b from pilot_private.budget where name='p51r' for update;
 if not found or not b.admission_enabled then return false; end if;
 select coalesce(sum(case when input_tokens is null then reserved_tokens else input_tokens+output_tokens end),0)
 into used from pilot_private.ark_usage;
 -- Local 490K cap leaves headroom; provider remains authoritative for shared quota.
 if used+8192>490000 then return false; end if;
 if not pilot_private.reserve_p51r(p_id,3000) then return false; end if;
 insert into pilot_private.ark_usage(id,model,reserved_tokens) values(p_id,'seed-2-0-mini-260428',8192);
 return true;
end $$;

revoke execute on function pilot_private.p55_ark_reserve(uuid) from public,anon,authenticated;
grant execute on function pilot_private.p55_ark_reserve(uuid) to service_role;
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
 if not pilot_private.p55_ark_reserve(p_id) then return false; end if;
 update pilot_private.ark_usage set user_id=p_uid where id=p_id;
 return true;
end $$;

-- Old direct reservation endpoint must not bypass P5.5 identity/eligibility/consent.
create or replace function public.p51r_ark_reserve(p_id uuid) returns boolean language sql security invoker set search_path='' as $$ select false $$;
COMMIT;
