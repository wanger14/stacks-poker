-- Phase 2: onboarding, friends, blocks, guest claims, export. Run with supabase/tests/run-local.sh
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.expect_error(sql text, pattern text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm !~* pattern then raise exception 'expected error ~ "%" but got "%" for: %', pattern, sqlerrm, sql; end if;
    return;
  end;
  raise exception 'expected error ~ "%" but statement succeeded: %', pattern, sql;
end $$;

insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000000'), ('b0000000-0000-0000-0000-000000000000'),
  ('c0000000-0000-0000-0000-000000000000'), ('d0000000-0000-0000-0000-000000000000'),
  ('e0000000-0000-0000-0000-000000000000');

set role authenticated;

-- ---- Onboarding ------------------------------------------------------------
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
select pg_temp.expect_error($$select complete_onboarding('alice', 'Alice', (current_date - interval '18 years')::date, 'CA-ON')$$, 'too young');
select pg_temp.expect_error($$select complete_onboarding('alice', 'Alice', '1990-01-01', 'FR-75')$$, 'unknown region');
select pg_temp.expect_error($$select complete_onboarding('admin', 'Alice', '1990-01-01', 'CA-ON')$$, 'username unavailable');
select pg_temp.expect_error($$select complete_onboarding('al', 'Alice', '1990-01-01', 'CA-ON')$$, 'username unavailable');
select pg_temp.expect_error($$select complete_onboarding('alice', 'Alice', '1990-01-01', 'CA-ON', 'EUR')$$, 'currency');
select pg_temp.expect_error($$insert into profiles (id, username, display_name, region) values (auth.uid(), 'sneaky', 'S', 'CA-ON')$$, 'row-level security|permission');
-- Exactly 19 today is allowed in Canada
select complete_onboarding('alice', 'Alice', (current_date - interval '19 years')::date, 'CA-ON');
select pg_temp.expect_error($$select complete_onboarding('alice2', 'Alice', '1990-01-01', 'CA-ON')$$, 'already onboarded');
do $$ begin
  assert (select count(*) from privacy_settings where user_id = auth.uid()) = 1, 'privacy defaults created';
  assert (select scores_visibility from privacy_settings) = 'friends', 'default scores visibility';
  assert (select count(*) from profile_private) = 1, 'own private row visible';
  assert not username_available('ALICE'), 'usernames are case-insensitive';
  assert username_available('bob'), 'bob free';
end $$;
-- Can edit display name, not username
update profiles set display_name = 'Alice W' where id = auth.uid();
select pg_temp.expect_error($$update profiles set username = 'hacker' where id = auth.uid()$$, 'permission denied');
-- US needs 21
select pg_temp.as_user('e0000000-0000-0000-0000-000000000000');
select pg_temp.expect_error($$select complete_onboarding('eve', 'Eve', (current_date - interval '20 years')::date, 'US-NY')$$, 'too young');
select complete_onboarding('eve', 'Eve', (current_date - interval '21 years')::date, 'US-NY', 'USD');

select pg_temp.as_user('b0000000-0000-0000-0000-000000000000');
select complete_onboarding('bob_b', 'Bob', '1995-05-05', 'CA-BC');
select pg_temp.as_user('c0000000-0000-0000-0000-000000000000');
select complete_onboarding('carl', 'Carl', '1995-05-05', 'CA-BC');
select pg_temp.as_user('d0000000-0000-0000-0000-000000000000');
select complete_onboarding('tony', 'Tony', '1995-05-05', 'CA-QC');

-- ---- Friends -----------------------------------------------------------------
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
do $$ begin
  assert (select count(*) from search_profiles('bo')) = 1, 'search by prefix';
  assert (select count(*) from search_profiles('bob_')) = 1, 'underscore matched literally';
  assert (select count(*) from search_profiles('bo_b')) = 0, 'underscore is not a wildcard';
  assert (select count(*) from search_profiles('b')) = 0, 'needs 2+ chars';
  assert (select count(*) from search_profiles('ali')) = 0, 'self excluded';
end $$;
select pg_temp.expect_error($$insert into friendships (requester_id, addressee_id) values (auth.uid(), 'b0000000-0000-0000-0000-000000000000')$$, 'row-level security|permission');
select pg_temp.expect_error($$select send_friend_request('nobody')$$, 'user not found');
do $$ begin assert send_friend_request('bob_b') = 'request_sent'; end $$;
do $$ begin assert send_friend_request('BOB_B') = 'request_sent', 'idempotent'; end $$;
do $$ begin assert (select state from search_profiles('bob')) = 'request_sent'; end $$;

select pg_temp.as_user('b0000000-0000-0000-0000-000000000000');
do $$ begin
  assert (select state from my_friends() where username = 'alice') = 'request_received';
  assert (select count(*) from notifications where kind = 'friend_request') = 1, 'notified';
end $$;
update friendships set status = 'accepted' where true; -- no update policy: silently affects 0 rows
do $$ begin assert (select status from friendships) = 'pending', 'direct update must not accept'; end $$;
-- Asking back accepts
do $$ begin assert send_friend_request('alice') = 'friends'; end $$;
do $$ begin assert are_friends(auth.uid(), 'a0000000-0000-0000-0000-000000000000'); end $$;

-- Carl asks Alice; Alice declines
select pg_temp.as_user('c0000000-0000-0000-0000-000000000000');
select send_friend_request('alice');
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
do $$ begin assert respond_friend_request('c0000000-0000-0000-0000-000000000000', false) = 'none'; end $$;
select pg_temp.expect_error($$select respond_friend_request('c0000000-0000-0000-0000-000000000000', true)$$, 'no pending');
do $$ begin assert (select count(*) from my_friends()) = 1, 'only bob'; end $$;

-- ---- Blocks -----------------------------------------------------------------
select pg_temp.as_user('b0000000-0000-0000-0000-000000000000');
select block_user('a0000000-0000-0000-0000-000000000000');
do $$ begin
  assert not are_friends(auth.uid(), 'a0000000-0000-0000-0000-000000000000'), 'block removes friendship';
  assert (select state from my_friends() where username = 'alice') = 'blocked';
  assert (select count(*) from profiles where username = 'alice') = 0, 'blocked profile hidden';
end $$;
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
do $$ begin
  assert (select count(*) from search_profiles('bob')) = 0, 'blocker hidden from search';
  assert (select count(*) from profiles where username = 'bob_b') = 0, 'blocker profile hidden';
end $$;
select pg_temp.expect_error($$select send_friend_request('bob_b')$$, 'user not found');
delete from blocks where true; -- alice can't see or delete bob's block: 0 rows
select pg_temp.as_user('b0000000-0000-0000-0000-000000000000');
do $$ begin assert (select count(*) from blocks) = 1, 'blocked person cannot remove the block'; end $$;
select unblock_user('a0000000-0000-0000-0000-000000000000');
select report_user('a0000000-0000-0000-0000-000000000000', 'spam');
do $$ begin assert (select count(*) from blocks) = 0; end $$;

-- ---- Guest claims ------------------------------------------------------------
-- Alice hosts a room; guest "Tony" played two games; real Tony also played a third game as himself.
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
insert into rooms (id, name, created_by) values ('11111111-0000-0000-0000-000000000000', 'Home game', auth.uid());
insert into games (id, room_id, currency, default_buy_in_cents, created_by) values
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000000', 'CAD', 2000, auth.uid()),
  ('22222222-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000000', 'CAD', 2000, auth.uid()),
  ('22222222-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000000', 'CAD', 2000, auth.uid());
insert into game_players (id, game_id, guest_name) values
  ('33333333-0000-0000-0000-000000000001', '22222222-0000-0000-0000-000000000001', 'Tony'),
  ('33333333-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'tony'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000003', 'Tony');
reset role;
insert into game_players (game_id, user_id) values ('22222222-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000000');
insert into room_members (room_id, user_id) values ('11111111-0000-0000-0000-000000000000', 'c0000000-0000-0000-0000-000000000000');
set role authenticated;

-- Tony (not in the room) can't self-claim; Carl (member, not host) can't offer.
select pg_temp.as_user('d0000000-0000-0000-0000-000000000000');
select pg_temp.expect_error($$select start_guest_claim('33333333-0000-0000-0000-000000000001')$$, 'not allowed');
select pg_temp.as_user('c0000000-0000-0000-0000-000000000000');
select pg_temp.expect_error($$select start_guest_claim('33333333-0000-0000-0000-000000000001', 'tony')$$, 'only the host');
select pg_temp.expect_error($$insert into guest_claims (game_player_id, claimant_id) values ('33333333-0000-0000-0000-000000000001', auth.uid())$$, 'row-level security|permission');

-- Host offers the guest record to Tony: not merged until Tony confirms.
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
select start_guest_claim('33333333-0000-0000-0000-000000000001', 'tony');
do $$ begin assert (select user_id from game_players where id = '33333333-0000-0000-0000-000000000001') is null, 'not merged yet'; end $$;
select pg_temp.as_user('c0000000-0000-0000-0000-000000000000');
select pg_temp.expect_error($$select confirm_guest_claim((select id from guest_claims limit 1))$$, 'claim not found|not allowed');
select pg_temp.as_user('d0000000-0000-0000-0000-000000000000');
do $$ begin
  assert (select waiting_on from my_pending_guest_claims()) = 'claimant';
  assert confirm_guest_claim((select claim_id from my_pending_guest_claims())), 'merged after both confirm';
end $$;
reset role;
do $$ begin
  assert (select count(*) from game_players where user_id = 'd0000000-0000-0000-0000-000000000000') = 3, 'games 1+2 merged, game 3 already his';
  assert (select count(*) from game_players where guest_name ilike 'tony' and user_id is null) = 1, 'game 3 guest row kept (Tony already played as himself)';
  assert exists (select 1 from room_members where user_id = 'd0000000-0000-0000-0000-000000000000'), 'claimant joined the room';
  assert exists (select 1 from audit_log where action = 'guest_claim_merged'), 'audited';
end $$;
set role authenticated;

-- ---- Export -----------------------------------------------------------------
select pg_temp.as_user('a0000000-0000-0000-0000-000000000000');
do $$ declare d jsonb := export_my_data(); begin
  assert d->'profile'->>'username' = 'alice';
  assert d->'private'->>'birth_date' is not null;
  assert jsonb_array_length(d->'rooms') = 1;
end $$;

-- ---- Anonymous users can't call account RPCs ---------------------------------
reset role;
set role anon;
select pg_temp.expect_error($$select send_friend_request('alice')$$, 'permission denied');
select pg_temp.expect_error($$select export_my_data()$$, 'permission denied');
reset role;
