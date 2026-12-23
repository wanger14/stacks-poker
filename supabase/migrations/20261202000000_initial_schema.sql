-- =============================================================================
-- Initial schema. Rules:
--  * Money = BIGINT cents + ISO currency code. Never floats.
--  * ledger_entries is append-only (edits are correction rows); enforced by trigger.
--  * Row Level Security on EVERY table. Users only see rooms they belong to.
--  * Privacy settings are enforced here, not just in the UI.
--  * Designed so tournaments (game_type) and a web client can be added later.
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

-- ---------- Enums ------------------------------------------------------------
create type visibility as enum ('only_me', 'my_rooms', 'friends', 'everyone');
create type friendship_status as enum ('pending', 'accepted', 'blocked');
create type room_role as enum ('owner', 'admin', 'member');
create type rsvp_status as enum ('in', 'out', 'maybe', 'waitlist');
create type game_status as enum ('scheduled', 'live', 'ended', 'finalized', 'verified', 'cancelled');
create type game_type as enum ('cash'); -- 'tournament' later
create type entry_kind as enum ('buy_in', 'rebuy', 'cash_out', 'adjustment');
create type settlement_mode as enum ('fewest_payments', 'banker');
create type payment_status as enum ('unpaid', 'marked_sent', 'confirmed_received');
create type payment_method as enum ('interac', 'cash', 'paypal', 'wise', 'venmo', 'cashapp', 'zelle', 'other');
create type flag_reason as enum ('one_way_flow', 'impossible_duration', 'edited_after_verification', 'user_report');
create type flag_status as enum ('open', 'cleared', 'upheld');

-- ---------- Users / profiles -------------------------------------------------
-- auth.users is managed by Supabase Auth. profiles holds the public-ish bits.
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username citext unique not null check (username ~ '^[a-zA-Z0-9_]{3,20}$'),
  display_name text not null check (length(display_name) between 1 and 40),
  avatar_url text,
  home_currency char(3) not null default 'CAD',
  region text not null, -- e.g. 'CA-BC', 'US-NY'
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Private profile fields, readable only by the owner.
create table profile_private (
  user_id uuid primary key references profiles (id) on delete cascade,
  birth_date date not null, -- age gate (19+ in most of Canada); never shown to others
  bank_choice text -- e.g. 'rbc', 'td' (for "Open my bank app")
);

create table privacy_settings (
  user_id uuid primary key references profiles (id) on delete cascade,
  scores_visibility visibility not null default 'friends',
  amounts_visibility visibility not null default 'my_rooms',
  lifetime_stats_visibility visibility not null default 'friends', -- normalized only
  appear_on_leaderboards boolean not null default true,
  allow_contact_match boolean not null default false
);

create table friendships (
  requester_id uuid not null references profiles (id) on delete cascade,
  addressee_id uuid not null references profiles (id) on delete cascade,
  status friendship_status not null default 'pending',
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles (id) on delete cascade,
  reported_user_id uuid references profiles (id) on delete set null,
  message_id uuid,
  reason text not null,
  created_at timestamptz not null default now()
);

-- ---------- Rooms -------------------------------------------------------------
create table rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  photo_url text,
  currency char(3) not null default 'CAD',
  small_blind_cents bigint check (small_blind_cents >= 0),
  big_blind_cents bigint check (big_blind_cents >= 0),
  default_buy_in_cents bigint not null default 2000 check (default_buy_in_cents > 0),
  cents_per_chip bigint not null default 1 check (cents_per_chip > 0),
  house_rules text,
  dollar_rankings_enabled boolean not null default false,
  carry_over_enabled boolean not null default false,
  invite_code text unique not null default encode(gen_random_bytes(6), 'hex'),
  archived_at timestamptz,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table room_members (
  room_id uuid not null references rooms (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  role room_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  author_id uuid references profiles (id) on delete set null, -- null = system message
  body text check (length(body) <= 4000),
  image_url text,
  reply_to_id uuid references messages (id) on delete set null,
  mentions uuid[] not null default '{}',
  reactions jsonb not null default '{}', -- { "🔥": [user_id, ...] }
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);
create index on messages (room_id, created_at desc);

create table scheduled_games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  starts_at timestamptz not null,
  location text,
  max_players int check (max_players between 2 and 20),
  notes text,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table rsvps (
  scheduled_game_id uuid not null references scheduled_games (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  status rsvp_status not null,
  updated_at timestamptz not null default now(),
  primary key (scheduled_game_id, user_id)
);

-- ---------- Games & ledger ----------------------------------------------------
create table games (
  id uuid primary key default gen_random_uuid(),
  -- restrict: a room with game history can't be deleted (it holds other people's stats); archive it instead.
  room_id uuid not null references rooms (id) on delete restrict,
  scheduled_game_id uuid references scheduled_games (id) on delete set null,
  type game_type not null default 'cash',
  status game_status not null default 'live',
  currency char(3) not null, -- one currency per game, never mixed
  small_blind_cents bigint,
  big_blind_cents bigint,
  default_buy_in_cents bigint not null check (default_buy_in_cents > 0),
  cents_per_chip bigint not null default 1,
  location text,
  banker_id uuid references profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  verified_at timestamptz,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on games (room_id, started_at desc);

create table game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games (id) on delete cascade,
  user_id uuid references profiles (id) on delete set null, -- null = guest or deleted account
  guest_name text,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  unique (game_id, user_id),
  check (user_id is not null or guest_name is not null)
);

-- Guest -> real account merge: both sides must confirm.
create table guest_claims (
  id uuid primary key default gen_random_uuid(),
  game_player_id uuid not null references game_players (id) on delete cascade,
  claimant_id uuid not null references profiles (id) on delete cascade,
  claimant_confirmed_at timestamptz,
  host_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games (id) on delete cascade,
  game_player_id uuid not null references game_players (id) on delete cascade,
  kind entry_kind not null,
  amount_cents bigint not null,
  corrects_entry_id uuid references ledger_entries (id),
  note text,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  client_id text unique, -- idempotency key from the offline sync queue
  check (kind = 'adjustment' or amount_cents >= 0)
);
create index on ledger_entries (game_id, created_at);

create table confirmations (
  game_id uuid not null references games (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

create table audit_log (
  id bigint generated always as identity primary key,
  game_id uuid references games (id) on delete cascade,
  actor_id uuid references profiles (id) on delete set null,
  action text not null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Settlement --------------------------------------------------------
create table settlements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null unique references games (id) on delete cascade,
  mode settlement_mode not null default 'fewest_payments',
  created_at timestamptz not null default now()
);

create table settlement_payments (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements (id) on delete cascade,
  from_user_id uuid references profiles (id) on delete set null,
  to_user_id uuid references profiles (id) on delete set null,
  from_game_player_id uuid not null references game_players (id),
  to_game_player_id uuid not null references game_players (id),
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null,
  status payment_status not null default 'unpaid',
  method payment_method,
  marked_sent_at timestamptz,
  confirmed_at timestamptz,
  reminders_sent_at timestamptz[] not null default '{}'
);

-- e-Transfer email/phone etc. Visible only to people you're settling with (see policy).
create table payment_handles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  method payment_method not null,
  handle text not null, -- email, phone, @username or link
  autodeposit boolean, -- Interac only
  is_default boolean not null default false,
  unique (user_id, method)
);

-- ---------- Stats, journal, scores -------------------------------------------
create table manual_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  venue text, -- casino / online, private and excluded from rankings
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at > started_at),
  currency char(3) not null,
  bought_in_cents bigint not null check (bought_in_cents >= 0),
  cashed_out_cents bigint not null check (cashed_out_cents >= 0),
  big_blind_cents bigint,
  note text
);

create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  game_id uuid references games (id) on delete set null,
  manual_session_id uuid references manual_sessions (id) on delete set null,
  sleep_hours numeric(3, 1) check (sleep_hours between 0 and 24),
  drinks_planned int check (drinks_planned >= 0),
  mood smallint check (mood between 1 and 5),
  focus smallint check (focus between 1 and 5),
  planned_max_buy_ins int check (planned_max_buy_ins > 0),
  planned_end_at timestamptz,
  post_tilt smallint check (post_tilt between 1 and 5),
  post_note text,
  memorable_hands text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table seasons (
  id text primary key, -- '2026-Q4'
  starts_at timestamptz not null,
  ends_at timestamptz not null
);

-- Snapshots are a cache for history; the ledger stays the source of truth.
create table score_snapshots (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles (id) on delete cascade,
  computed_at timestamptz not null default now(),
  edge_score smallint,
  form_percent smallint,
  calibrating boolean not null,
  breakdown jsonb not null -- components + reasons for "Why this score?"
);
create index on score_snapshots (user_id, computed_at desc);

create table leaderboard_snapshots (
  id bigint generated always as identity primary key,
  scope text not null, -- 'room:<id>' | 'season:<id>'
  metric text not null,
  season_id text references seasons (id),
  computed_at timestamptz not null default now(),
  rows jsonb not null -- [{rank,user_id,value,tier}]
);

create table badges (
  id text primary key, -- 'first_verified_game'
  name text not null,
  description text not null
);

create table user_badges (
  user_id uuid not null references profiles (id) on delete cascade,
  badge_id text not null references badges (id),
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_id)
);

-- ---------- Responsible play, notifications, flags ---------------------------
create table limits (
  user_id uuid primary key references profiles (id) on delete cascade,
  weekly_loss_limit_cents bigint check (weekly_loss_limit_cents > 0),
  max_session_minutes int check (max_session_minutes > 0),
  max_rebuys int check (max_rebuys >= 0),
  break_until timestamptz, -- "Take a break": no starting/joining new games until then
  bankroll_cents bigint check (bankroll_cents >= 0)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table notification_prefs (
  user_id uuid primary key references profiles (id) on delete cascade,
  payment_reminders boolean not null default true,
  weekly_recap boolean not null default true,
  game_reminders boolean not null default true
);

create table flags (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games (id) on delete cascade,
  room_id uuid not null references rooms (id) on delete cascade,
  reason flag_reason not null,
  detail text,
  status flag_status not null default 'open',
  created_at timestamptz not null default now(),
  resolved_by uuid references profiles (id) on delete set null
);

-- =============================================================================
-- Helper functions (security definer so policies don't recurse)
-- =============================================================================
create function is_room_member(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_members where room_id = r and user_id = auth.uid());
$$;

create function is_room_admin(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_members where room_id = r and user_id = auth.uid() and role in ('owner', 'admin'));
$$;

create function are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted'
      and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a))
  );
$$;

create function share_a_room(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from room_members m1 join room_members m2 on m1.room_id = m2.room_id
    where m1.user_id = a and m2.user_id = b
  );
$$;

-- Can the current user see `owner`'s data under visibility `v`?
create function can_view(owner uuid, v visibility) returns boolean
language sql stable security definer set search_path = public as $$
  select owner = auth.uid()
    or v = 'everyone'
    or (v = 'friends' and are_friends(owner, auth.uid()))
    or (v = 'my_rooms' and share_a_room(owner, auth.uid()));
$$;

-- Privacy lookups must bypass privacy_settings' own owner-only RLS.
create function scores_visible(owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_view(owner, coalesce((select scores_visibility from privacy_settings where user_id = owner), 'only_me'));
$$;

create function game_room(g uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select room_id from games where id = g;
$$;

-- Payment handles are visible only to people you have a payment with.
create function settles_with(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from settlement_payments
    where status <> 'confirmed_received'
      and ((from_user_id = a and to_user_id = b) or (from_user_id = b and to_user_id = a))
  );
$$;

-- =============================================================================
-- Append-only ledger + audit
-- =============================================================================
create function forbid_ledger_mutation() returns trigger language plpgsql as $$
begin
  -- Allowed exception 1: account deletion anonymizes created_by and nothing else.
  if tg_op = 'UPDATE' and new.created_by is null
     and (new.id, new.game_id, new.game_player_id, new.kind, new.amount_cents, new.corrects_entry_id, new.note, new.created_at, new.client_id)
         is not distinct from
         (old.id, old.game_id, old.game_player_id, old.kind, old.amount_cents, old.corrects_entry_id, old.note, old.created_at, old.client_id) then
    return new;
  end if;
  -- Allowed exception 2: cascade from deleting a whole game (service role only; there is no delete policy).
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'ledger_entries is append-only: add a correction row instead';
end $$;

create trigger ledger_no_update before update or delete on ledger_entries
for each row execute function forbid_ledger_mutation();

create function check_ledger_insert() returns trigger language plpgsql security definer set search_path = public as $$
declare root ledger_entries;
begin
  if new.corrects_entry_id is not null then
    select * into root from ledger_entries where id = new.corrects_entry_id;
    if root.corrects_entry_id is not null then
      raise exception 'corrections must point at the original entry';
    end if;
    if root.kind <> new.kind or root.game_player_id <> new.game_player_id then
      raise exception 'a correction must keep the same player and entry type';
    end if;
    insert into audit_log (game_id, actor_id, action, old_value, new_value)
    values (new.game_id, auth.uid(), 'ledger_correction',
            jsonb_build_object('entry_id', root.id, 'amount_cents', root.amount_cents),
            jsonb_build_object('entry_id', new.id, 'amount_cents', new.amount_cents));
  end if;
  if exists (select 1 from games where id = new.game_id and status = 'verified') then
    insert into flags (game_id, room_id, reason, detail)
    values (new.game_id, game_room(new.game_id), 'edited_after_verification', 'Ledger changed after verification');
  end if;
  return new;
end $$;

create trigger ledger_insert_checks before insert on ledger_entries
for each row execute function check_ledger_insert();

-- New profiles get default privacy/limits/notification rows.
create function on_profile_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into privacy_settings (user_id) values (new.id);
  insert into limits (user_id) values (new.id);
  insert into notification_prefs (user_id) values (new.id);
  return new;
end $$;
create trigger profile_defaults after insert on profiles for each row execute function on_profile_created();

-- Room creator becomes owner.
create function on_room_created() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    insert into room_members (room_id, user_id, role) values (new.id, auth.uid(), 'owner');
  end if;
  return new;
end $$;
create trigger room_owner after insert on rooms for each row execute function on_room_created();

-- Join a room with its invite code (rooms aren't readable before joining).
create function join_room(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  select id into r from rooms where invite_code = code;
  if r is null then raise exception 'invalid invite code'; end if;
  insert into room_members (room_id, user_id) values (r, auth.uid()) on conflict do nothing;
  return r;
end $$;

-- PIPEDA / GDPR: delete my account, anonymize my rows in other people's history.
create function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  update game_players set guest_name = 'Former player', user_id = null where user_id = me;
  update messages set body = null, image_url = null, author_id = null where author_id = me;
  delete from auth.users where id = me; -- cascades to profiles and personal tables
end $$;

-- =============================================================================
-- Row Level Security
-- =============================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','profile_private','privacy_settings','friendships','reports','rooms','room_members','messages',
    'scheduled_games','rsvps','games','game_players','guest_claims','ledger_entries','confirmations',
    'audit_log','settlements','settlement_payments','payment_handles','manual_sessions','journal_entries',
    'seasons','score_snapshots','leaderboard_snapshots','badges','user_badges','limits','notifications',
    'notification_prefs','flags'
  ] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- profiles: anyone signed in can see username/display name (to add friends). Private fields live in profile_private.
create policy profiles_read on profiles for select to authenticated using (deleted_at is null);
create policy profiles_write on profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_update on profiles for update to authenticated using (id = auth.uid());
create policy own_private on profile_private for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Owner-only tables
create policy own_privacy on privacy_settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_limits on limits for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_notifs on notifications for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_notif_prefs on notification_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_manual on manual_sessions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_journal on journal_entries for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_reports on reports for insert to authenticated with check (reporter_id = auth.uid());

-- friendships
create policy friends_read on friendships for select to authenticated using (auth.uid() in (requester_id, addressee_id));
create policy friends_request on friendships for insert to authenticated with check (requester_id = auth.uid());
create policy friends_update on friendships for update to authenticated using (auth.uid() in (requester_id, addressee_id));
create policy friends_delete on friendships for delete to authenticated using (auth.uid() in (requester_id, addressee_id));

-- rooms: members only
create policy rooms_read on rooms for select to authenticated using (is_room_member(id));
create policy rooms_create on rooms for insert to authenticated with check (created_by = auth.uid());
create policy rooms_update on rooms for update to authenticated using (is_room_admin(id));
create policy rooms_delete on rooms for delete to authenticated using (
  exists (select 1 from room_members m where m.room_id = rooms.id and m.user_id = auth.uid() and m.role = 'owner'));

create policy members_read on room_members for select to authenticated using (is_room_member(room_id));
create policy members_admin on room_members for all to authenticated using (is_room_admin(room_id)) with check (is_room_admin(room_id));
create policy members_leave on room_members for delete to authenticated using (user_id = auth.uid());

create policy messages_read on messages for select to authenticated using (is_room_member(room_id));
create policy messages_post on messages for insert to authenticated with check (is_room_member(room_id) and author_id = auth.uid() and not is_system);
create policy messages_edit on messages for update to authenticated using (author_id = auth.uid() or is_room_member(room_id)); -- reactions

create policy sched_read on scheduled_games for select to authenticated using (is_room_member(room_id));
create policy sched_write on scheduled_games for all to authenticated using (is_room_member(room_id)) with check (is_room_member(room_id));
create policy rsvps_read on rsvps for select to authenticated using (
  is_room_member((select room_id from scheduled_games s where s.id = scheduled_game_id)));
create policy rsvps_write on rsvps for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- games & ledger: room members read; members write while the game is open.
create policy games_read on games for select to authenticated using (is_room_member(room_id));
create policy games_create on games for insert to authenticated with check (
  is_room_member(room_id)
  and not exists (select 1 from limits where user_id = auth.uid() and break_until > now()));
create policy games_update on games for update to authenticated using (
  is_room_member(room_id) and (banker_id = auth.uid() or created_by = auth.uid() or is_room_admin(room_id)));

create policy gp_read on game_players for select to authenticated using (is_room_member(game_room(game_id)));
create policy gp_write on game_players for insert to authenticated with check (is_room_member(game_room(game_id)));
create policy gp_update on game_players for update to authenticated using (is_room_member(game_room(game_id)));

create policy claims_read on guest_claims for select to authenticated using (
  claimant_id = auth.uid() or is_room_member(game_room((select game_id from game_players where id = game_player_id))));
create policy claims_write on guest_claims for insert to authenticated with check (claimant_id = auth.uid());

create policy ledger_read on ledger_entries for select to authenticated using (is_room_member(game_room(game_id)));
create policy ledger_insert on ledger_entries for insert to authenticated with check (
  is_room_member(game_room(game_id)) and created_by = auth.uid()
  and exists (select 1 from games where id = game_id and status in ('live', 'ended', 'finalized', 'verified')));

create policy confirm_read on confirmations for select to authenticated using (is_room_member(game_room(game_id)));
create policy confirm_own on confirmations for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy audit_read on audit_log for select to authenticated using (is_room_member(game_room(game_id)));

create policy settle_read on settlements for select to authenticated using (is_room_member(game_room(game_id)));
create policy pay_read on settlement_payments for select to authenticated using (
  is_room_member(game_room((select game_id from settlements s where s.id = settlement_id))));
-- Status changes go through the update_payment_status RPC (Phase 5), which enforces who can do what.
create policy pay_update on settlement_payments for update to authenticated using (auth.uid() in (from_user_id, to_user_id));

create policy handles_own on payment_handles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy handles_counterparty on payment_handles for select to authenticated using (settles_with(user_id, auth.uid()));

-- Scores: privacy enforced in the database.
create policy scores_read on score_snapshots for select to authenticated using (scores_visible(user_id));

create policy lb_read on leaderboard_snapshots for select to authenticated using (
  scope not like 'room:%' or is_room_member(substring(scope from 6)::uuid));

create policy seasons_read on seasons for select to authenticated using (true);
create policy badges_read on badges for select to authenticated using (true);
create policy ub_read on user_badges for select to authenticated using (scores_visible(user_id));

create policy flags_admin on flags for select to authenticated using (is_room_admin(room_id));
create policy flags_resolve on flags for update to authenticated using (is_room_admin(room_id));

-- Writes to score/leaderboard snapshots, settlements, badges, flags (other than via triggers)
-- happen only from Edge Functions using the service role, which bypasses RLS.
