-- RLS + ledger rule tests. Run with: supabase/tests/run-local.sh
\set ON_ERROR_STOP on
grant usage on schema public to authenticated;
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Users: maya, leo, sam share a room. zed is an outsider.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
insert into profiles (id, username, display_name, region) values
  ('00000000-0000-0000-0000-00000000000a', 'maya', 'Maya', 'CA-BC'),
  ('00000000-0000-0000-0000-00000000000b', 'leo', 'Leo', 'CA-ON'),
  ('00000000-0000-0000-0000-00000000000c', 'sam', 'Sam', 'CA-ON'),
  ('00000000-0000-0000-0000-00000000000d', 'zed', 'Zed', 'CA-QC');
insert into profile_private (user_id, birth_date) values ('00000000-0000-0000-0000-00000000000a', '2000-01-01');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into rooms (id, name, created_by, big_blind_cents) values ('11111111-1111-1111-1111-111111111111', 'Tuesday Game', auth.uid(), 50);
reset role;
insert into room_members (room_id, user_id) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000b'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000c');
set role authenticated;

do $$ begin assert (select role from room_members where user_id = auth.uid()) = 'owner', 'creator should be owner'; end $$;

insert into games (id, room_id, currency, default_buy_in_cents, created_by)
  values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'CAD', 2000, auth.uid());
insert into game_players (id, game_id, user_id) values
  ('33333333-3333-3333-3333-33333333333a', '22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-00000000000a');
insert into game_players (id, game_id, guest_name) values
  ('33333333-3333-3333-3333-3333333333ff', '22222222-2222-2222-2222-222222222222', 'Guest Gary');
insert into ledger_entries (id, game_id, game_player_id, kind, amount_cents, created_by) values
  ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-33333333333a', 'buy_in', 2000, auth.uid());

-- Ledger is append-only. App users can't even target rows for update (no policy), and
-- even the service role / superuser is stopped by the trigger:
do $$ begin assert (select count(*) from ledger_entries) = 1; end $$;
update ledger_entries set amount_cents = 1 where true; -- RLS: 0 rows affected
reset role;
do $$ begin
  begin update ledger_entries set amount_cents = 1 where true; raise exception 'update allowed';
  exception when raise_exception then if sqlerrm = 'update allowed' then raise; end if; end;
  begin delete from ledger_entries where true; raise exception 'delete allowed';
  exception when raise_exception then if sqlerrm = 'delete allowed' then raise; end if; end;
  assert (select amount_cents from ledger_entries) = 2000, 'ledger row changed';
end $$;
set role authenticated;

-- Correction rows write an audit entry
insert into ledger_entries (game_id, game_player_id, kind, amount_cents, created_by, corrects_entry_id) values
  ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-33333333333a', 'buy_in', 2500, auth.uid(), '44444444-4444-4444-4444-444444444444');
do $$ begin assert (select count(*) from audit_log) = 1, 'audit row expected'; end $$;

-- Corrections must keep same kind
do $$ begin
  begin
    insert into ledger_entries (game_id, game_player_id, kind, amount_cents, created_by, corrects_entry_id) values
      ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-33333333333a', 'cash_out', 1, auth.uid(), '44444444-4444-4444-4444-444444444444');
    raise exception 'bad correction allowed';
  exception when raise_exception then if sqlerrm = 'bad correction allowed' then raise; end if; end;
end $$;

-- Negative buy-ins rejected by check constraint
do $$ begin
  begin
    insert into ledger_entries (game_id, game_player_id, kind, amount_cents, created_by) values
      ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-33333333333a', 'rebuy', -5, auth.uid());
    raise exception 'negative allowed';
  exception when check_violation then null; end;
end $$;

-- Users can't write their own scores; only Edge Functions (service role) can.
do $$ begin
  begin insert into score_snapshots (user_id, edge_score, calibrating, breakdown) values (auth.uid(), 99, false, '{}');
    raise exception 'user wrote own score';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into score_snapshots (user_id, edge_score, calibrating, breakdown) values ('00000000-0000-0000-0000-00000000000a', 72, false, '{}');
set role authenticated;

-- ---- Outsider zed sees nothing --------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
do $$ begin
  assert (select count(*) from rooms) = 0, 'outsider sees rooms';
  assert (select count(*) from games) = 0, 'outsider sees games';
  assert (select count(*) from ledger_entries) = 0, 'outsider sees ledger';
  assert (select count(*) from profile_private) = 0, 'outsider sees private profile';
  assert (select count(*) from score_snapshots) = 0, 'outsider sees scores (not a friend)';
  assert (select count(*) from profiles) = 4, 'profiles searchable for friend requests';
end $$;
do $$ begin
  begin
    insert into ledger_entries (game_id, game_player_id, kind, amount_cents, created_by) values
      ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-33333333333a', 'rebuy', 2000, auth.uid());
    raise exception 'outsider wrote ledger';
  exception when insufficient_privilege then null; end;
end $$;

-- ---- Room member leo sees room data; scores hidden until friends ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  assert (select count(*) from rooms) = 1, 'member should see room';
  assert (select count(*) from ledger_entries) = 2, 'member should see ledger rows';
  assert (select count(*) from score_snapshots) = 0, 'scores default to friends only';
  assert (select count(*) from privacy_settings) = 1, 'only own privacy row';
end $$;

insert into friendships (requester_id, addressee_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000a');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
update friendships set status = 'accepted' where addressee_id = auth.uid();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin assert (select count(*) from score_snapshots) = 1, 'friend should see scores'; end $$;

-- Take a break blocks starting games
reset role;
update limits set break_until = now() + interval '7 days' where user_id = '00000000-0000-0000-0000-00000000000b';
set role authenticated;
do $$ begin
  begin
    insert into games (room_id, currency, default_buy_in_cents, created_by) values ('11111111-1111-1111-1111-111111111111', 'CAD', 2000, auth.uid());
    raise exception 'break not enforced';
  exception when insufficient_privilege then null; end;
end $$;

-- Account deletion anonymizes history
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select delete_my_account();
reset role;
do $$ begin
  assert (select guest_name from game_players where id = '33333333-3333-3333-3333-33333333333a') = 'Former player', 'not anonymized';
  assert (select count(*) from ledger_entries) = 2, 'ledger history kept';
end $$;

-- Rooms with history can't be deleted
do $$ begin
  begin delete from rooms where true; raise exception 'room with games deleted';
  exception when foreign_key_violation then null; end;
end $$;

\echo 'ALL RLS TESTS PASSED'
