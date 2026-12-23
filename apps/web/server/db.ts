/**
 * SQLite storage (Node's built-in node:sqlite, no extra dependency).
 * Money columns are INTEGER cents. Buy-ins and chip counts are append-only, enforced by triggers.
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

CREATE TABLE IF NOT EXISTS friendships (
  user_low TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  PRIMARY KEY (user_low, user_high),
  CHECK (user_low < user_high)
);
CREATE INDEX IF NOT EXISTS friendships_high ON friendships(user_high);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('CAD','USD')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

-- A game room: settings are fixed when it's created.
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  host_id TEXT NOT NULL REFERENCES users(id),
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  currency TEXT NOT NULL CHECK (currency IN ('CAD','USD')),
  buy_in_cents INTEGER NOT NULL CHECK (buy_in_cents > 0),
  chips_per_buy_in INTEGER NOT NULL CHECK (chips_per_buy_in > 0),
  max_rebuys INTEGER CHECK (max_rebuys IS NULL OR max_rebuys >= 0),
  small_blind INTEGER NOT NULL DEFAULT 0,
  big_blind INTEGER NOT NULL DEFAULT 0,
  settle_mode TEXT NOT NULL CHECK (settle_mode IN ('smart','host')),
  status TEXT NOT NULL CHECK (status IN ('open','counting','settled')),
  chip_note TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT,
  settled_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS rooms_group ON rooms(group_id);

CREATE TABLE IF NOT EXISTS room_players (
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  guest_name TEXT,
  joined_at TEXT NOT NULL,
  -- written once when the room settles
  buy_ins INTEGER, chips INTEGER, in_cents INTEGER, out_cents INTEGER, net_cents INTEGER,
  PRIMARY KEY (room_id, pid),
  CHECK ((user_id IS NULL) <> (guest_name IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS room_players_user ON room_players(room_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS room_players_by_user ON room_players(user_id);

-- Buy-ins and chip counts are append-only logs: undo is a new row, never an edit.
CREATE TABLE IF NOT EXISTS room_buyins (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  delta INTEGER NOT NULL CHECK (delta IN (1, -1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_buyins_room ON room_buyins(room_id);
CREATE TRIGGER IF NOT EXISTS room_buyins_no_update BEFORE UPDATE ON room_buyins
BEGIN SELECT RAISE(ABORT, 'Buy-ins are append-only. Add an undo instead.'); END;
CREATE TRIGGER IF NOT EXISTS room_buyins_no_delete BEFORE DELETE ON room_buyins
WHEN (SELECT status FROM rooms WHERE id = OLD.room_id) = 'settled'
BEGIN SELECT RAISE(ABORT, 'A settled game cannot be changed.'); END;
CREATE TRIGGER IF NOT EXISTS room_buyins_only_open BEFORE INSERT ON room_buyins
WHEN (SELECT status FROM rooms WHERE id = NEW.room_id) IS NOT 'open'
BEGIN SELECT RAISE(ABORT, 'Buy-ins are closed for this game.'); END;

CREATE TABLE IF NOT EXISTS chip_counts (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  pid TEXT NOT NULL,
  chips INTEGER NOT NULL CHECK (chips >= 0),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chip_counts_room ON chip_counts(room_id);
CREATE TRIGGER IF NOT EXISTS chip_counts_no_update BEFORE UPDATE ON chip_counts
BEGIN SELECT RAISE(ABORT, 'Chip counts are append-only. Submit a new count instead.'); END;
CREATE TRIGGER IF NOT EXISTS chip_counts_no_delete BEFORE DELETE ON chip_counts
WHEN (SELECT status FROM rooms WHERE id = OLD.room_id) = 'settled'
BEGIN SELECT RAISE(ABORT, 'A settled game cannot be changed.'); END;
CREATE TRIGGER IF NOT EXISTS chip_counts_only_counting BEFORE INSERT ON chip_counts
WHEN (SELECT status FROM rooms WHERE id = NEW.room_id) IS NOT 'counting'
BEGIN SELECT RAISE(ABORT, 'Chip counts open when the host ends the game.'); END;

CREATE TABLE IF NOT EXISTS transfers (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  from_pid TEXT NOT NULL,
  to_pid TEXT NOT NULL,
  from_user TEXT REFERENCES users(id),
  to_user TEXT REFERENCES users(id),
  from_name TEXT NOT NULL,
  to_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('unpaid','sent','received')),
  sent_at TEXT,
  received_at TEXT
);
CREATE INDEX IF NOT EXISTS transfers_room ON transfers(room_id);
CREATE INDEX IF NOT EXISTS transfers_from ON transfers(from_user);
CREATE INDEX IF NOT EXISTS transfers_to ON transfers(to_user);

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

/** Tables from the first web version (groups with invite codes, ledger games). Dropped once on upgrade. */
const V1_TABLES = ["reminders", "payments", "confirmations", "entries", "game_players", "games", "notifications", "group_members", "groups"];
const SCHEMA_VERSION = 2;

export function openDb(file: string): DB {
  const db = new DatabaseSync(file);
  const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (version < SCHEMA_VERSION) {
    const hasV1 = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'games'").get();
    if (hasV1) {
      db.exec("PRAGMA foreign_keys = OFF");
      for (const t of V1_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`);
    }
  }
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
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
