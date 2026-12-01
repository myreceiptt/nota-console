-- Run through the authorized database connector. Everything rolls back; no provider calls.
BEGIN;
DO $$
DECLARE
 u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 r uuid; nonce text:=repeat('a',64); n integer; denied boolean:=false; p jsonb;
BEGIN
 insert into auth.users(id,email) values(u,'internal-fixture@example.invalid'),(outsider,'outsider-fixture@example.invalid');
 insert into pilot_private.internal_pilot_access(slot,email,user_id,role) values(1,'internal-fixture@example.invalid',u,'member');
 begin insert into pilot_private.internal_pilot_access(slot,email,role) values(5,'fifth-fixture@example.invalid','member');
 exception when check_violation then denied:=true; end;
 assert denied,'More than four access slots must be impossible';
 assert not has_table_privilege('anon','pilot_private.internal_pilot_access','select');
 assert not has_function_privilege('authenticated','public.p53_policy_start(text,text)','execute');
 assert not public.p53_policy_start(nonce),'Legacy deployment must not create new-version receipts';
 assert not public.p53_policy_start(nonce,'p55-protected-test-v1');
 assert public.p53_policy_start(nonce,'p55-internal-pilot-v1');
 assert public.p53_policy_register(outsider,gen_random_uuid(),'outsider-fixture@example.invalid','member',nonce) is null;
 p:=public.p53_policy_register(u,s,'internal-fixture@example.invalid','member',nonce);
 assert p is not null,'Listed account should register';
 assert public.p53_policy_register(u,s,'internal-fixture@example.invalid','member',nonce) is null,'PKCE intent cannot replay';
 assert not pilot_private.p55_ready(u),'AI consent required independently';
 assert public.p53_policy_action(u,s,'accept_ai') is null,'Old displayed text cannot create new consent';
 assert public.p53_policy_action(u,s,'accept_ai','p55-protected-test-v1') is null;
 p:=public.p53_policy_action(u,s,'accept_ai','p55-internal-pilot-v1');
 assert (p->>'policy_ready')::boolean and (p->>'internal_access')::boolean;
 assert not (p->>'eligibility_verified')::boolean,'Internal authorization is not age verification';
 perform public.p53_policy_action(u,s,'withdraw_ai','p55-internal-pilot-v1');
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Withdrawal blocks admission';
 perform public.p53_policy_action(u,s,'accept_ai','p55-internal-pilot-v1');
 update pilot_private.budget set admission_enabled=false where name='p51r';
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Pause blocks admission';
 update pilot_private.budget set admission_enabled=true where name='p51r';
 assert not public.p51r_ark_reserve(gen_random_uuid()),'Legacy direct reserve denied';
 r:=gen_random_uuid(); assert public.p53_reserve(r,u,s),'Listed, consenting Member should reserve';
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Only one outstanding request across environments';
 assert public.p51r_ark_settle(r,10,2,0,'synthetic-rollback');
 assert not public.p51r_ark_settle(r,10,2,0,'synthetic-replay'),'Settlement cannot replay';
 for n in 1..2 loop
  r:=gen_random_uuid();assert public.p53_reserve(r,u,s);assert public.p51r_ark_settle(r,10,2,0,'synthetic-rollback');
 end loop;
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Member daily three-request cap';
 update pilot_private.internal_pilot_access set role='owner' where user_id=u;
 update pilot_private.user_profiles set role='owner' where user_id=u;
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Global three-per-minute limit persists';
 update pilot_private.reservations set created_at=clock_timestamp()-interval '2 minutes'
 where id in(select id from pilot_private.ark_usage where user_id=u);
 update pilot_private.daily_budget set requests=121 where spend_day=(now() at time zone 'UTC')::date;
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Shared UTC daily cap persists';
 update pilot_private.daily_budget set requests=3 where spend_day=(now() at time zone 'UTC')::date;
 update pilot_private.budget set daily_cap_microusd=1 where name='p51r';
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Daily nominal cap persists';
 update pilot_private.budget set daily_cap_microusd=1000000,total_cap_microusd=1 where name='p51r';
 assert not public.p53_reserve(gen_random_uuid(),u,s),'Total nominal cap persists';
 update pilot_private.budget set total_cap_microusd=5000000 where name='p51r';
 update pilot_private.internal_pilot_access set role='member' where user_id=u;
 update pilot_private.user_profiles set role='member' where user_id=u;
 assert public.p53_member_status(u,'blocked');
 assert public.p53_session(u,s) is null;
 assert public.p53_member_status(u,'active');
 assert public.p53_session(u,s) is null,'Unblocking does not revive revoked sessions';
END $$;
ROLLBACK;
select jsonb_build_object('rollback_assertions','PASS','usage',public.p51r_ark_status(),'roster_count',(select count(*) from pilot_private.internal_pilot_access),'fixture_users',(select count(*) from auth.users where email like '%fixture@example.invalid'));
