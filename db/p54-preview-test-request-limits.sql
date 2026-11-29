-- TEMPORARY Owner-approved P5.4 Preview test limits only (2026-11-29 WIB).
-- One Owner + one Member: 74 + 47 = 121 global UTC requests/day.
-- No reset or changes to token/monetary/rate/concurrency guards. Restore before public release.
BEGIN;
create or replace function pilot_private.reserve_p51r(
  p_id uuid, p_worst_case_microusd bigint
) returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  b pilot_private.budget%rowtype;
  d pilot_private.daily_budget%rowtype;
  today_utc date;
begin
  if p_id is null or p_worst_case_microusd is null or p_worst_case_microusd <= 0 or p_worst_case_microusd > 1000000 then return false; end if;
  select * into b from pilot_private.budget where name='p51r' for update;
  if not found or not b.admission_enabled then return false; end if;
  -- The global budget row serializes admissions; unresolved reservations block new work.
  if exists (select 1 from pilot_private.reservations where id=p_id or state='reserved') then return false; end if;
  if (select count(*) from pilot_private.reservations where created_at >= clock_timestamp() - interval '1 minute') >= 3 then return false; end if;
  today_utc := (clock_timestamp() at time zone 'UTC')::date;
  insert into pilot_private.daily_budget(spend_day) values(today_utc)
    on conflict(spend_day) do nothing;
  select * into d from pilot_private.daily_budget where spend_day=today_utc for update;
  if (b.spent_total_microusd + b.reserved_total_microusd + p_worst_case_microusd > b.total_cap_microusd)
     or (d.spent_microusd + d.reserved_microusd + p_worst_case_microusd > b.daily_cap_microusd)
     or d.requests >= 121
  then return false; end if;
  insert into pilot_private.reservations(id,reserved_day,reserved_microusd,state,created_at)
    values(p_id,today_utc,p_worst_case_microusd,'reserved',clock_timestamp());
  update pilot_private.budget set reserved_total_microusd=reserved_total_microusd+p_worst_case_microusd
    where name='p51r';
  update pilot_private.daily_budget set reserved_microusd=reserved_microusd+p_worst_case_microusd,
    requests=requests+1 where spend_day=today_utc;
  return true;
end $$;
create or replace function public.p53_reserve(p_id uuid,p_uid uuid,p_sid uuid) returns boolean
language plpgsql set search_path='' as $$
declare v_role text; v_count bigint;
begin
 -- Same global lock as P5.1R; atomically apply both user and global limits.
 perform 1 from pilot_private.budget where name='p51r' for update;
 select p.role into v_role from pilot_private.user_profiles p join pilot_private.user_sessions s using(user_id)
 where p.user_id=p_uid and s.session_id=p_sid and p.status='active' and s.revoked_at is null and s.expires_at>now()
 for update of p,s;
 if not found then return false; end if;
 select count(*) into v_count from pilot_private.ark_usage where user_id=p_uid and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
 if v_role not in ('owner','member') or v_count >= (case when v_role='owner' then 74 else 47 end) then return false; end if;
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
 'daily_limit',(select case role when 'owner' then 74 when 'member' then 47 else 0 end from pilot_private.user_profiles where user_id=p_uid),
 'global_daily_available',coalesce((select requests<121 from pilot_private.daily_budget where spend_day=(now() at time zone 'UTC')::date),true))
 from pilot_private.ark_usage where user_id=p_uid
$$;
COMMIT;
