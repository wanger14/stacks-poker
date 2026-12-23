/**
 * Live game state, kept on the device (works offline). In Phase 4 every action
 * is also written to an expo-sqlite sync queue and pushed to Supabase with an
 * idempotency key (ledger_entries.client_id).
 */
import { checkBalance, playerTotals, resolveGap, validateEntry, type EntryKind, type GapResolution, type LedgerEntry } from "@poker/core";
import { createContext, useContext, useMemo, useReducer, type ReactNode } from "react";

export interface LivePlayer { id: string; name: string; isGuest: boolean; joinedAt: string; leftAt?: string }
export interface LiveGameState {
  status: "idle" | "live" | "ended";
  startedAt?: string;
  endedAt?: string;
  defaultBuyInCents: number;
  bigBlindCents: number;
  players: LivePlayer[];
  entries: LedgerEntry[];
}

type Action =
  | { type: "start"; players: LivePlayer[]; defaultBuyInCents: number; bigBlindCents: number }
  | { type: "add_player"; player: LivePlayer }
  | { type: "entry"; playerId: string; kind: EntryKind; amountCents: number; correctsEntryId?: string }
  | { type: "resolve_gap"; resolution: GapResolution }
  | { type: "end" }
  | { type: "reset" };

let seq = 0;
const newId = () => `local-${Date.now().toString(36)}-${(seq++).toString(36)}`;
const ME = "me";

const initial: LiveGameState = { status: "idle", defaultBuyInCents: 4000, bigBlindCents: 50, players: [], entries: [] };

function reducer(state: LiveGameState, a: Action): LiveGameState {
  const now = new Date().toISOString();
  switch (a.type) {
    case "start":
      return { ...initial, status: "live", startedAt: now, players: a.players, defaultBuyInCents: a.defaultBuyInCents, bigBlindCents: a.bigBlindCents,
        entries: a.players.map((p) => ({ id: newId(), playerId: p.id, kind: "buy_in", amountCents: a.defaultBuyInCents, createdAt: now, createdBy: ME })) };
    case "add_player":
      return { ...state, players: [...state.players, a.player],
        entries: [...state.entries, { id: newId(), playerId: a.player.id, kind: "buy_in", amountCents: state.defaultBuyInCents, createdAt: now, createdBy: ME }] };
    case "entry": {
      const e: LedgerEntry = { id: newId(), playerId: a.playerId, kind: a.kind, amountCents: a.amountCents, createdAt: now, createdBy: ME, correctsEntryId: a.correctsEntryId };
      validateEntry(e, state.entries); // throws on bad input; the UI validates first
      const players = a.kind === "cash_out" ? state.players.map((p) => (p.id === a.playerId && !p.leftAt ? { ...p, leftAt: now } : p)) : state.players;
      return { ...state, players, entries: [...state.entries, e] };
    }
    case "resolve_gap": {
      const totals = playerTotals(state.entries, state.players.map((p) => p.id));
      const rows = resolveGap(checkBalance(totals).gapCents, a.resolution, { createdAt: now, createdBy: ME, newId });
      return { ...state, entries: [...state.entries, ...rows] };
    }
    case "end":
      return { ...state, status: "ended", endedAt: now };
    case "reset":
      return initial;
  }
}

const Ctx = createContext<{ state: LiveGameState; dispatch: (a: Action) => void } | null>(null);

export function LiveGameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLiveGame() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLiveGame must be inside LiveGameProvider");
  const totals = playerTotals(ctx.state.entries, ctx.state.players.map((p) => p.id));
  return { ...ctx, totals, balance: checkBalance(totals) };
}
