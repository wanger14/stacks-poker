-- =============================================================================
-- Phase 2: accounts, onboarding, privacy, friends, blocks, guest claims, data export.
-- All friend/claim changes go through security-definer RPCs so the rules can't be
-- bypassed by writing to tables directly.
-- =============================================================================

-- ---------- Age gate (mirror of packages/core/src/accounts.ts AGE_RULES) ------
create function minimum_age(region text) returns int
language sql immutable as $$
  select case
    when region ~ '^CA-(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$' then 19
    when region ~ '^US-[A-Z]{2}$' then 21
    else null
  end;
$$;

create function age_on(birth date, today date) returns int
language sql immutable as $$
  -- Feb 29 birthdays are reached on Mar 1 in non-leap years (same as core).
  select extract(year from age(today, birth))::int;
$$;

-- ---------- Blocks -------------------------------------------------------------
create table blocks (
  blocker_id uuid not null references profiles (id) on delete cascade,
  blocked_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table blocks enable row level security;
create policy own_blocks on blocks for select to authenticated using (blocker_id = auth.uid());

create function is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

-- Friendships: reads stay as before; all writes now go through RPCs.
drop policy friends_request on friendships;
drop policy friends_update on friendships;
drop policy friends_delete on friendships;
-- 'blocked' status is replaced by the blocks table.
alter table friendships add constraint friendships_no_blocked_status check (status <> 'blocked');

-- Hide blocked users' profiles from each other.
drop policy profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated
  using (deleted_at is null and not is_blocked_between(id, auth.uid()));

-- Profiles are created by complete_onboarding() only (server-side age check).
drop policy profiles_write on profiles;
-- Users may edit display name, avatar and home currency; username/region via RPC later.
revoke update on profiles from authenticated;
grant update (display_name, avatar_url, home_currency) on profiles to authenticated;

-- ---------- Onboarding --------------------------------------------------------
create function username_available(name text) returns boolean
language sql stable security definer set search_path = public as $$
  select name ~ '^[a-zA-Z0-9_]{3,20}$'
     and lower(name) not in ('admin','administrator','support','help','stacks','official','moderator','mod','system','guest','root','me','null','undefined')
     and not exists (select 1 from profiles where username = name::citext);
$$;

create function complete_onboarding(
  p_username text, p_display_name text, p_birth_date date, p_region text, p_home_currency text default 'CAD'
) returns profiles
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  min_age int := minimum_age(p_region);
  result profiles;
begin
  if me is null then raise exception 'not signed in'; end if;
  if exists (select 1 from profiles where id = me) then raise exception 'already onboarded'; end if;
  if min_age is null then raise exception 'unknown region'; end if;
  if age_on(p_birth_date, current_date) < min_age then
    raise exception 'too young' using hint = format('Minimum age in %s is %s', p_region, min_age);
  end if;
  if not username_available(p_username) then raise exception 'username unavailable'; end if;
  if p_home_currency not in ('CAD', 'USD') then raise exception 'unsupported currency'; end if;

  insert into profiles (id, username, display_name, region, home_currency)
  values (me, p_username, btrim(p_display_name), p_region, p_home_currency)
  returning * into result;
  insert into profile_private (user_id, birth_date) values (me, p_birth_date);
  return result;
end $$;

-- ---------- Friends -----------------------------------------------------------
create type friend_state as enum ('none', 'friends', 'request_sent', 'request_received', 'blocked');

create function friend_state_with(other uuid) returns friend_state
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from blocks where blocker_id = auth.uid() and blocked_id = other) then 'blocked'::friend_state
    when are_friends(auth.uid(), other) then 'friends'
    when exists (select 1 from friendships where requester_id = auth.uid() and addressee_id = other and status = 'pending') then 'request_sent'
    when exists (select 1 from friendships where requester_id = other and addressee_id = auth.uid() and status = 'pending') then 'request_received'
    else 'none'
  end;
$$;

create function search_profiles(q text)
returns table (id uuid, username citext, display_name text, avatar_url text, state friend_state)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url, friend_state_with(p.id)
  from profiles p
  where length(q) >= 2
    and p.id <> auth.uid()
    and p.deleted_at is null
    and not is_blocked_between(p.id, auth.uid())
    and (p.username ilike replace(replace(q, '%', ''), '_', '\_') || '%' or p.display_name ilike '%' || replace(q, '%', '') || '%')
  order by (p.username = q::citext) desc, p.username
  limit 20;
$$;

-- Send a request. If they already asked you, this accepts it.
create function send_friend_request(target_username text) returns friend_state
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  select id into other from profiles where username = target_username::citext and deleted_at is null;
  if other is null or other = me or is_blocked_between(me, other) then raise exception 'user not found'; end if;
  if are_friends(me, other) then return 'friends'; end if;
  if exists (select 1 from friendships where requester_id = other and addressee_id = me) then
    update friendships set status = 'accepted' where requester_id = other and addressee_id = me;
    return 'friends';
  end if;
  insert into friendships (requester_id, addressee_id) values (me, other) on conflict do nothing;
  if found then -- only notify for a new request, not a repeat tap
    insert into notifications (user_id, kind, payload) values (other, 'friend_request', jsonb_build_object('from', me));
  end if;
  return 'request_sent';
end $$;

create function respond_friend_request(requester uuid, accept boolean) returns friend_state
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from friendships where requester_id = requester and addressee_id = auth.uid() and status = 'pending') then
    raise exception 'no pending request';
  end if;
  if accept then
    update friendships set status = 'accepted' where requester_id = requester and addressee_id = auth.uid();
    insert into notifications (user_id, kind, payload) values (requester, 'friend_accepted', jsonb_build_object('by', auth.uid()));
    return 'friends';
  end if;
  delete from friendships where requester_id = requester and addressee_id = auth.uid();
  return 'none';
end $$;

-- Unfriend, or cancel a request you sent.
create function remove_friend(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from friendships
  where (requester_id = auth.uid() and addressee_id = other) or (requester_id = other and addressee_id = auth.uid());
$$;

create function block_user(other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if other = auth.uid() then raise exception 'cannot block yourself'; end if;
  perform remove_friend(other);
  insert into blocks (blocker_id, blocked_id) values (auth.uid(), other) on conflict do nothing;
end $$;

create function unblock_user(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from blocks where blocker_id = auth.uid() and blocked_id = other;
$$;

create function report_user(other uuid, reason text, message uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into reports (reporter_id, reported_user_id, message_id, reason) values (auth.uid(), other, message, left(reason, 1000));
$$;

-- My friends list with a single call (the app shows names, not raw ids).
create function my_friends()
returns table (id uuid, username citext, display_name text, avatar_url text, state friend_state)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url,
         case when f.status = 'accepted' then 'friends'::friend_state
              when f.requester_id = auth.uid() then 'request_sent'
              else 'request_received' end
  from friendships f
  join profiles p on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where auth.uid() in (f.requester_id, f.addressee_id) and p.deleted_at is null
  union all
  select p.id, p.username, p.display_name, p.avatar_url, 'blocked'::friend_state
  from blocks b join profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by 5, 3;
$$;

-- ---------- Guest claims ------------------------------------------------------
-- A guest's history merges into a real account only when BOTH the claimant and a
-- room admin / the game's host confirm. All games in that room where the same
-- guest name appears (and the claimant wasn't also playing) are merged.

create function is_game_host(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from games where id = g and auth.uid() in (created_by, banker_id))
      or is_room_admin(game_room(g));
$$;

alter table guest_claims add constraint guest_claims_unique unique (game_player_id, claimant_id);
alter table guest_claims add column merged_at timestamptz;
drop policy claims_write on guest_claims;

create function merge_guest_claim(claim_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c guest_claims;
  gp game_players;
  r uuid;
begin
  select * into c from guest_claims where id = claim_id;
  if c.claimant_confirmed_at is null or c.host_confirmed_at is null or c.merged_at is not null then return; end if;
  select * into gp from game_players where id = c.game_player_id;
  r := game_room(gp.game_id);
  update game_players p set user_id = c.claimant_id
  where p.user_id is null
    and lower(p.guest_name) = lower(gp.guest_name)
    and game_room(p.game_id) = r
    and not exists (select 1 from game_players q where q.game_id = p.game_id and q.user_id = c.claimant_id);
  insert into room_members (room_id, user_id) values (r, c.claimant_id) on conflict do nothing;
  update guest_claims set merged_at = now() where id = claim_id;
  insert into audit_log (game_id, actor_id, action, new_value)
  values (gp.game_id, auth.uid(), 'guest_claim_merged', jsonb_build_object('guest_name', gp.guest_name, 'user_id', c.claimant_id));
end $$;

-- Start a claim. As the guest's real person: claim it yourself (you must be in the room).
-- As host/admin: offer the guest record to a user by username.
create function start_guest_claim(p_game_player_id uuid, claimant_username text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  gp game_players;
  claimant uuid;
  host boolean;
  new_id uuid;
begin
  select * into gp from game_players where id = p_game_player_id;
  if gp.id is null or gp.user_id is not null then raise exception 'not a guest'; end if;
  host := is_game_host(gp.game_id);
  if claimant_username is null then
    if not is_room_member(game_room(gp.game_id)) then raise exception 'not allowed'; end if;
    claimant := auth.uid();
  else
    if not host then raise exception 'only the host can offer a guest record'; end if;
    select id into claimant from profiles where username = claimant_username::citext and deleted_at is null;
    if claimant is null then raise exception 'user not found'; end if;
  end if;
  insert into guest_claims (game_player_id, claimant_id, claimant_confirmed_at, host_confirmed_at)
  values (p_game_player_id, claimant,
          case when claimant = auth.uid() then now() end,
          case when host then now() end)
  on conflict (game_player_id, claimant_id) do update set
    claimant_confirmed_at = coalesce(guest_claims.claimant_confirmed_at, excluded.claimant_confirmed_at),
    host_confirmed_at = coalesce(guest_claims.host_confirmed_at, excluded.host_confirmed_at)
  returning id into new_id;
  perform merge_guest_claim(new_id);
  return new_id;
end $$;

create function confirm_guest_claim(claim_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  c guest_claims;
  g uuid;
begin
  select * into c from guest_claims where id = claim_id;
  if c.id is null then raise exception 'claim not found'; end if;
  select game_id into g from game_players where id = c.game_player_id;
  if c.claimant_id = auth.uid() then
    update guest_claims set claimant_confirmed_at = coalesce(claimant_confirmed_at, now()) where id = claim_id;
  elsif is_game_host(g) then
    update guest_claims set host_confirmed_at = coalesce(host_confirmed_at, now()) where id = claim_id;
  else
    raise exception 'not allowed';
  end if;
  perform merge_guest_claim(claim_id);
  return (select merged_at is not null from guest_claims where id = claim_id);
end $$;

-- Claims waiting on me (as claimant or as host).
create function my_pending_guest_claims()
returns table (claim_id uuid, guest_name text, room_name text, claimant_username citext, waiting_on text)
language sql stable security definer set search_path = public as $$
  select c.id, gp.guest_name, r.name, p.username,
         case when c.claimant_confirmed_at is null then 'claimant' else 'host' end
  from guest_claims c
  join game_players gp on gp.id = c.game_player_id
  join games g on g.id = gp.game_id
  join rooms r on r.id = g.room_id
  join profiles p on p.id = c.claimant_id
  where c.merged_at is null
    and ((c.claimant_id = auth.uid() and c.claimant_confirmed_at is null)
      or (c.host_confirmed_at is null and is_game_host(g.id)));
$$;

-- ---------- PIPEDA / GDPR: export my data -------------------------------------
create function export_my_data() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'private', (select to_jsonb(x) from profile_private x where user_id = auth.uid()),
    'privacy_settings', (select to_jsonb(x) from privacy_settings x where user_id = auth.uid()),
    'limits', (select to_jsonb(x) from limits x where user_id = auth.uid()),
    'notification_prefs', (select to_jsonb(x) from notification_prefs x where user_id = auth.uid()),
    'friendships', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from friendships f where auth.uid() in (requester_id, addressee_id)),
    'blocks', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from blocks b where blocker_id = auth.uid()),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from room_members m where user_id = auth.uid()),
    'messages', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from messages m where author_id = auth.uid()),
    'game_players', (select coalesce(jsonb_agg(to_jsonb(g)), '[]') from game_players g where user_id = auth.uid()),
    'ledger_entries', (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from ledger_entries l
                       join game_players g on g.id = l.game_player_id where g.user_id = auth.uid()),
    'payment_handles', (select coalesce(jsonb_agg(to_jsonb(h)), '[]') from payment_handles h where user_id = auth.uid()),
    'manual_sessions', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from manual_sessions s where user_id = auth.uid()),
    'journal_entries', (select coalesce(jsonb_agg(to_jsonb(j)), '[]') from journal_entries j where user_id = auth.uid()),
    'score_snapshots', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from score_snapshots s where user_id = auth.uid()),
    'badges', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from user_badges b where user_id = auth.uid())
  );
$$;

-- Lock down RPCs that only make sense when signed in.
revoke execute on function complete_onboarding, send_friend_request, respond_friend_request, remove_friend, block_user,
  unblock_user, report_user, my_friends, search_profiles, start_guest_claim, confirm_guest_claim, my_pending_guest_claims,
  export_my_data, delete_my_account, merge_guest_claim, username_available from public, anon;
grant execute on function complete_onboarding, send_friend_request, respond_friend_request, remove_friend, block_user,
  unblock_user, report_user, my_friends, search_profiles, start_guest_claim, confirm_guest_claim, my_pending_guest_claims,
  export_my_data, delete_my_account, username_available to authenticated;
-- merge_guest_claim is internal only.
