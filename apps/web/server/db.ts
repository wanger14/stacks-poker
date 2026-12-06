/**
 * SQLite storage (Node's built-in node:sqlite, no extra dependency).
 * Money columns are INTEGER cents. The ledger is append-only, enforced by triggers.
 */
import { DatabaseSync } from "node:sqlite";

export type DB = DatabaseSync;

const SCHEMA = /* sql */ `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS payment_methods (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('interac','paypal','wise','cashapp','venmo','zelle','cash')),
  handle TEXT NOT NULL,
  autodeposit INTEGER NOT NULL DEFAULT 0,
  preferred INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('CAD','USD')),
  invite_code TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  joined_at TEXT NOT NULL,
  on_board INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('live','ended')),
  default_buy_in INTEGER NOT NULL CHECK (default_buy_in > 0),
  big_blind INTEGER NOT NULL DEFAULT 0,
  cents_per_chip INTEGER NOT NULL DEFAULT 0,
  settle_mode TEXT CHECK (settle_mode IN ('fewest','banker','tab')),
  banker_pid TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS games_group ON games(group_id);

CREATE TABLE IF NOT EXISTS game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  guest_name TEXT,
  joined_at TEXT NOT NULL,
  -- results written once when the game ends
  in_cents INTEGER, out_cents INTEGER, adj_cents INTEGER, buy_ins INTEGER, left_at TEXT,
  PRIMARY KEY (game_id, pid),
  CHECK ((user_id IS NULL) <> (guest_name IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS game_players_user ON game_players(game_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('buy_in','rebuy','cash_out','adjustment')),
  amount_cents INTEGER NOT NULL,
  corrects_entry_id TEXT REFERENCES entries(id),
  note TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entries_game ON entries(game_id);

CREATE TRIGGER IF NOT EXISTS entries_no_update BEFORE UPDATE ON entries
BEGIN SELECT RAISE(ABORT, 'Ledger entries are append-only. Add a correction instead.'); END;

CREATE TRIGGER IF NOT EXISTS entries_no_delete BEFORE DELETE ON entries
WHEN (SELECT status FROM games WHERE id = OLD.game_id) IS NOT 'live'
BEGIN SELECT RAISE(ABORT, 'Ledger entries of a finished game cannot be deleted.'); END;

CREATE TRIGGER IF NOT EXISTS entries_only_live BEFORE INSERT ON entries
WHEN (SELECT status FROM games WHERE id = NEW.game_id) IS NOT 'live'
BEGIN SELECT RAISE(ABORT, 'This game has ended.'); END;

CREATE TABLE IF NOT EXISTS confirmations (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (game_id, pid)
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  game_id TEXT REFERENCES games(id) ON DELETE CASCADE,
  from_pid TEXT NOT NULL,
  to_pid TEXT NOT NULL,
  from_user TEXT REFERENCES users(id),
  to_user TEXT REFERENCES users(id),
  from_name TEXT,
  to_name TEXT,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('unpaid','marked_sent','confirmed_received','cancelled')),
  method TEXT,
  idx INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  received_at TEXT
);
CREATE INDEX IF NOT EXISTS payments_group ON payments(group_id);
CREATE INDEX IF NOT EXISTS payments_from ON payments(from_user);
CREATE INDEX IF NOT EXISTS payments_to ON payments(to_user);

CREATE TABLE IF NOT EXISTS reminders (
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  sent_at TEXT NOT NULL,
  sent_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  link TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);

CREATE TABLE IF NOT EXISTS lesson_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  best_score INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS trainer_stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, kind)
);
`;

export function openDb(file: string): DB {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

/** Run `fn` in a transaction; roll back if it throws. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
