/**
 * Game ledger. Rows are append-only: an edit is a NEW row that points at the
 * original (`correctsEntryId`). The latest correction wins. Nothing is ever
 * overwritten, so the audit trail can always be rebuilt from the rows.
 */
import { assertCents, splitEvenly, sumCents, type Cents } from "./money";

export type EntryKind = "buy_in" | "rebuy" | "cash_out" | "adjustment";

export interface LedgerEntry {
  id: string;
  playerId: string;
  kind: EntryKind;
  /** buy_in / rebuy / cash_out: >= 0. adjustment: signed, added to the player's net. */
  amountCents: Cents;
  createdAt: string; // ISO timestamp
  createdBy: string; // user who logged it
  /** If set, this row replaces the root entry with this id (amount 0 = removed). */
  correctsEntryId?: string;
  note?: string;
}

export interface PlayerTotals {
  playerId: string;
  boughtInCents: Cents;
  cashedOutCents: Cents;
  adjustmentCents: Cents;
  rebuys: number;
  hasCashOut: boolean;
  /** cash-out - buy-ins + adjustments */
  netCents: Cents;
}

export interface AuditEvent {
  entryId: string;
  playerId: string;
  kind: EntryKind;
  oldAmountCents: Cents;
  newAmountCents: Cents;
  by: string;
  at: string;
}

export class LedgerError extends Error {
  override name = "LedgerError";
}

function byTime(a: LedgerEntry, b: LedgerEntry): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

export function validateEntry(entry: LedgerEntry, all: readonly LedgerEntry[]): void {
  assertCents(entry.amountCents);
  if (entry.kind !== "adjustment" && entry.amountCents < 0) {
    throw new LedgerError(`${entry.kind} cannot be negative`);
  }
  if (entry.correctsEntryId) {
    const root = all.find((e) => e.id === entry.correctsEntryId);
    if (!root) throw new LedgerError(`Correction points to unknown entry ${entry.correctsEntryId}`);
    if (root.correctsEntryId) throw new LedgerError("Corrections must point at the original entry, not another correction");
    if (root.kind !== entry.kind || root.playerId !== entry.playerId) {
      throw new LedgerError("A correction must keep the same player and entry type");
    }
  }
}

/** The ledger as it stands now: one row per original entry, with the latest amount. */
export function effectiveEntries(entries: readonly LedgerEntry[]): LedgerEntry[] {
  const sorted = [...entries].sort(byTime);
  const latest = new Map<string, LedgerEntry>();
  for (const e of sorted) {
    const rootId = e.correctsEntryId ?? e.id;
    if (!e.correctsEntryId && latest.has(rootId)) continue;
    latest.set(rootId, e.correctsEntryId ? { ...e, id: rootId, correctsEntryId: undefined } : e);
  }
  return [...latest.values()].filter((e) => e.amountCents !== 0 || e.kind === "cash_out");
}

/** Who changed what, when (old -> new). */
export function auditTrail(entries: readonly LedgerEntry[]): AuditEvent[] {
  const sorted = [...entries].sort(byTime);
  const current = new Map<string, Cents>();
  const events: AuditEvent[] = [];
  for (const e of sorted) {
    if (!e.correctsEntryId) {
      current.set(e.id, e.amountCents);
      continue;
    }
    const old = current.get(e.correctsEntryId) ?? 0;
    events.push({
      entryId: e.correctsEntryId,
      playerId: e.playerId,
      kind: e.kind,
      oldAmountCents: old,
      newAmountCents: e.amountCents,
      by: e.createdBy,
      at: e.createdAt,
    });
    current.set(e.correctsEntryId, e.amountCents);
  }
  return events;
}

export function playerTotals(entries: readonly LedgerEntry[], playerIds: readonly string[]): PlayerTotals[] {
  const live = effectiveEntries(entries);
  return playerIds.map((playerId) => {
    const mine = live.filter((e) => e.playerId === playerId);
    const ins = mine.filter((e) => e.kind === "buy_in" || e.kind === "rebuy");
    const outs = mine.filter((e) => e.kind === "cash_out");
    const adj = mine.filter((e) => e.kind === "adjustment");
    const boughtInCents = sumCents(ins.map((e) => e.amountCents));
    const cashedOutCents = sumCents(outs.map((e) => e.amountCents));
    const adjustmentCents = sumCents(adj.map((e) => e.amountCents));
    return {
      playerId,
      boughtInCents,
      cashedOutCents,
      adjustmentCents,
      rebuys: Math.max(0, ins.length - 1),
      hasCashOut: outs.length > 0,
      netCents: cashedOutCents - boughtInCents + adjustmentCents,
    };
  });
}

export interface BalanceCheck {
  potCents: Cents;
  cashedOutCents: Cents;
  /** cash-outs + adjustments - buy-ins. Must be 0 to finalize. Positive = more paid out than went in. */
  gapCents: Cents;
  balanced: boolean;
  missingCashOuts: string[];
  canFinalize: boolean;
}

export function checkBalance(totals: readonly PlayerTotals[]): BalanceCheck {
  const potCents = sumCents(totals.map((t) => t.boughtInCents));
  const cashedOutCents = sumCents(totals.map((t) => t.cashedOutCents));
  const gapCents = sumCents(totals.map((t) => t.netCents));
  const missingCashOuts = totals.filter((t) => !t.hasCashOut).map((t) => t.playerId);
  return {
    potCents,
    cashedOutCents,
    gapCents,
    balanced: gapCents === 0,
    missingCashOuts,
    canFinalize: gapCents === 0 && missingCashOuts.length === 0,
  };
}

export type GapResolution = { type: "split_evenly"; playerIds: string[] } | { type: "assign"; playerId: string };

/**
 * Build the adjustment rows that close a gap. The user must pick this explicitly:
 * we never fudge a discrepancy silently.
 */
export function resolveGap(
  gapCents: Cents,
  resolution: GapResolution,
  meta: { createdAt: string; createdBy: string; newId: () => string },
): LedgerEntry[] {
  if (gapCents === 0) return [];
  const ids = resolution.type === "assign" ? [resolution.playerId] : resolution.playerIds;
  if (ids.length === 0) throw new LedgerError("Pick at least one player to absorb the difference");
  const shares = splitEvenly(-gapCents, ids.length);
  return ids.map((playerId, i) => ({
    id: meta.newId(),
    playerId,
    kind: "adjustment" as const,
    amountCents: shares[i] ?? 0,
    createdAt: meta.createdAt,
    createdBy: meta.createdBy,
    note: resolution.type === "assign" ? "Discrepancy assigned" : "Discrepancy split evenly",
  }));
}
