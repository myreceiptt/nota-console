-- P5.5B/C protected Preview foundation. No real deletion, no automatic retention jobs.
BEGIN;
create table pilot_private.p55_lifecycle_gate (
 singleton boolean primary key default true check(singleton),
 request_enabled boolean not null default false,
 cleanup_enabled boolean not null default false
);
insert into pilot_private.p55_lifecycle_gate values(true,false,false);
-- Evidence must be supplied by an approved fresh-auth verification method. No browser self-attestation.
create table pilot_private.p55_reauth_proofs (
 proof_id uuid primary key default gen_random_uuid(),
 user_id uuid not null references pilot_private.user_profiles(user_id) on delete cascade,
 session_id uuid not null references pilot_private.user_sessions(session_id) on delete cascade,
 verified_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>verified_at and expires_at<=verified_at+interval '5 minutes'),
 consumed_at timestamptz
);
create table pilot_private.p55_deletion_requests (
 request_id uuid primary key default gen_random_uuid(),
 user_id uuid references pilot_private.user_profiles(user_id) on delete set null,
 state text not null check(state in ('access_revoked','under_review','deferred','executed','receipt_issued','rejected')),
 requested_at timestamptz not null default clock_timestamp(),
 review_at timestamptz,
 completed_at timestamptz,
 reason_code text check(reason_code is null or reason_code in ('awaiting_lawful_review','awaiting_provider','awaiting_delivery','rejected_verification'))
);
create unique index p55_pending_deletion_user on pilot_private.p55_deletion_requests(user_id) where state in ('access_revoked','under_review','deferred');
create table pilot_private.p55_retention_exceptions (
 category text not null check(category in ('session','usage')),
 record_id uuid not null,
 reason_code text not null check(reason_code in ('legal_hold','accounting','security_review','rights_request')),
 review_at timestamptz not null,
 primary key(category,record_id)
);
create table pilot_private.p55_cleanup_receipts (
 receipt_id uuid primary key default gen_random_uuid(),
 recorded_at timestamptz not null default clock_timestamp(),
 sessions_removed bigint not null check(sessions_removed>=0),
 usage_unlinked bigint not null check(usage_unlinked>=0)
);
create table pilot_private.p55_transparency_days (
 snapshot_day date primary key
);
alter table pilot_private.p55_lifecycle_gate enable row level security;
alter table pilot_private.p55_reauth_proofs enable row level security;
alter table pilot_private.p55_deletion_requests enable row level security;
alter table pilot_private.p55_retention_exceptions enable row level security;
alter table pilot_private.p55_cleanup_receipts enable row level security;
alter table pilot_private.p55_transparency_days enable row level security;
revoke all on pilot_private.p55_lifecycle_gate,pilot_private.p55_reauth_proofs,pilot_private.p55_deletion_requests,pilot_private.p55_retention_exceptions,pilot_private.p55_cleanup_receipts,pilot_private.p55_transparency_days from public,anon,authenticated,service_role;
grant select on pilot_private.p55_deletion_requests to service_role;
grant select,insert on pilot_private.p55_transparency_days to service_role;
-- Operator-only intake foundation. Disabled in real Preview until verified reauth and receipt delivery exist.
-- No service-role execute grant, no application endpoint, no delete of auth.users in this migration.
create function pilot_private.p55_request_deletion(p_uid uuid,p_sid uuid,p_proof uuid) returns jsonb language plpgsql set search_path='' as $$
declare r uuid; at_time timestamptz;
begin
 perform 1 from pilot_private.budget where name='p51r' for update;
 if not coalesce((select request_enabled from pilot_private.p55_lifecycle_gate where singleton),false) then return null; end if;
 if public.p53_session(p_uid,p_sid) is null or not exists(select 1 from pilot_private.user_profiles where user_id=p_uid and role='member') then return null; end if;
 update pilot_private.p55_reauth_proofs set consumed_at=clock_timestamp()
 where proof_id=p_proof and user_id=p_uid and session_id=p_sid and consumed_at is null and expires_at>clock_timestamp() and verified_at<=clock_timestamp();
 if not found then return null; end if;
 insert into pilot_private.p55_deletion_requests(user_id,state) values(p_uid,'access_revoked') returning request_id,requested_at into r,at_time;
 update pilot_private.user_profiles set status='blocked' where user_id=p_uid;
 update pilot_private.user_sessions set revoked_at=clock_timestamp() where user_id=p_uid and revoked_at is null;
 return jsonb_build_object('request_id',r,'state','access_revoked','requested_at',at_time,'completed',false);
end $$;
create function pilot_private.p55_begin_review(p_request uuid) returns boolean language plpgsql set search_path='' as $$
begin
 if not coalesce((select request_enabled from pilot_private.p55_lifecycle_gate where singleton),false) then return false; end if;
 update pilot_private.p55_deletion_requests set state='under_review',review_at=clock_timestamp(),reason_code=null where request_id=p_request and state='access_revoked';
 return found;
end $$;
create or replace function public.p53_member_status(p_uid uuid,p_status text) returns boolean
language plpgsql set search_path='' as $$
begin
 if p_status not in ('active','blocked') then return false; end if;
 perform 1 from pilot_private.budget where name='p51r' for update;
 if p_status='active' and exists(select 1 from pilot_private.p55_deletion_requests where user_id=p_uid and state in ('access_revoked','under_review','deferred')) then return false; end if;
 update pilot_private.user_profiles set status=p_status where user_id=p_uid and role='member';
 if not found then return false; end if;
 if p_status='blocked' then update pilot_private.user_sessions set revoked_at=now() where user_id=p_uid and revoked_at is null; end if;
 return true;
end $$;

-- Dry run includes only counts, not identity or individual timestamps.
create function pilot_private.p55_retention_preview() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'sessions_due',(select count(*) from pilot_private.user_sessions s
 where least(s.expires_at,coalesce(s.revoked_at,s.expires_at))<=now()-interval '30 days'
 and not exists(select 1 from pilot_private.p55_retention_exceptions e where e.category='session' and e.record_id=s.session_id)),
 'usage_due',(select count(*) from pilot_private.ark_usage a join pilot_private.reservations r using(id)
 where a.created_at<=now()-interval '90 days' and a.user_id is not null and a.input_tokens is not null and r.state='settled'
 and not exists(select 1 from pilot_private.p55_retention_exceptions e where e.category='usage' and e.record_id=a.id)),
 'exception_reviews_due',(select count(*) from pilot_private.p55_retention_exceptions where review_at<=now()),
 'cleanup_enabled',coalesce((select cleanup_enabled from pilot_private.p55_lifecycle_gate where singleton),false)
 )
$$;
-- Disabled operator-only cleanup. Does not remove accounting/reservation rows or auth accounts.
-- Excludes every documented hold, including overdue reviews until an operator resolves it.
create function pilot_private.p55_retention_apply() returns jsonb language plpgsql set search_path='' as $$
declare ns bigint; nu bigint; r uuid;
begin
 perform 1 from pilot_private.budget where name='p51r' for update;
 if not coalesce((select cleanup_enabled from pilot_private.p55_lifecycle_gate where singleton),false) then return null; end if;
 delete from pilot_private.user_sessions s
 where least(s.expires_at,coalesce(s.revoked_at,s.expires_at))<=now()-interval '30 days'
 and not exists(select 1 from pilot_private.p55_retention_exceptions e where e.category='session' and e.record_id=s.session_id);
 get diagnostics ns=row_count;
 update pilot_private.ark_usage a set user_id=null,provider_request_id=null
 from pilot_private.reservations b where a.id=b.id and b.state='settled' and a.input_tokens is not null and a.user_id is not null and a.created_at<=now()-interval '90 days'
 and not exists(select 1 from pilot_private.p55_retention_exceptions e where e.category='usage' and e.record_id=a.id);
 get diagnostics nu=row_count;
 insert into pilot_private.p55_cleanup_receipts(sessions_removed,usage_unlinked) values(ns,nu) returning receipt_id into r;
 return jsonb_build_object('receipt_id',r,'sessions_removed',ns,'usage_unlinked',nu,'identity_removed',false);
end $$;
-- Daily, coarse and intentionally suppressed until the privacy threshold and release evidence are approved.
-- Public-facing data is not a live query of owner ledger or individual activity.
create function public.p53_transparency() returns jsonb language plpgsql set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 insert into pilot_private.p55_transparency_days(snapshot_day) values(d) on conflict do nothing;
 return jsonb_build_object('snapshot_day',d,'canonical_version','v1.0','policy_version','v1.0','policy_effective',false,
 'model','Dola-Seed-2.0-mini 260428','service_status','verification_pending','resource_mode','free_only',
 'counts_suppressed',true,'suppression_reason','privacy_threshold_pending','completed_requests',null,'tokens',null);
end $$;
revoke execute on function pilot_private.p55_request_deletion(uuid,uuid,uuid),pilot_private.p55_begin_review(uuid),pilot_private.p55_retention_preview(),pilot_private.p55_retention_apply() from public,anon,authenticated,service_role;
revoke execute on function public.p53_transparency() from public,anon,authenticated;
grant execute on function public.p53_transparency() to service_role;
COMMIT;
