import { auditTrail, chipsToCents, effectiveEntries, formatMoney, formatSigned, MoneyError, parseMoney } from "@poker/core";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";
import { Body, Button, Card, H1, H2, Muted, styles } from "../../src/components/ui";
import { demo, playerName } from "../../src/demo";
import { useLiveGame } from "../../src/live/LiveGame";
import { colors, radius, space } from "../../src/theme";

const CENTS_PER_CHIP = 25;

export default function Live() {
  const { state } = useLiveGame();
  if (state.status === "idle") return <StartGame />;
  return <LiveTable />;
}

function StartGame() {
  const { dispatch } = useLiveGame();
  const [roomId, setRoomId] = useState(demo.rooms[0]!.id);
  const room = demo.rooms.find((r) => r.id === roomId)!;
  const [picked, setPicked] = useState<string[]>(room.memberIds.slice(0, 5));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const now = new Date().toISOString();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <H1>Start a game</H1>
      <Card>
        <H2>Room</H2>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {demo.rooms.map((r) => (
            <Chip key={r.id} label={r.name} on={r.id === roomId} onPress={() => { setRoomId(r.id); setPicked(r.memberIds.slice(0, 5)); }} />
          ))}
        </View>
        <Muted>
          Stakes {formatMoney(room.smallBlindCents)}/{formatMoney(room.bigBlindCents)} · default buy-in {formatMoney(room.defaultBuyInCents)}
        </Muted>
      </Card>
      <Card>
        <H2>Who's playing? ({picked.length})</H2>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {room.memberIds.map((id) => <Chip key={id} label={playerName(id)} on={picked.includes(id)} onPress={() => toggle(id)} />)}
        </View>
        <Muted>Everyone starts with one default buy-in. You can add guests and late arrivals once the game is running.</Muted>
      </Card>
      <Button
        big
        label="Start game"
        disabled={picked.length < 2}
        onPress={() =>
          dispatch({
            type: "start",
            defaultBuyInCents: room.defaultBuyInCents,
            bigBlindCents: room.bigBlindCents,
            players: picked.map((id) => ({ id, name: playerName(id), isGuest: false, joinedAt: now })),
          })
        }
      />
    </ScrollView>
  );
}

function LiveTable() {
  const { state, dispatch, totals, balance } = useLiveGame();
  const [cashingOut, setCashingOut] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [chipMode, setChipMode] = useState(false);
  const [guest, setGuest] = useState("");
  const live = effectiveEntries(state.entries);
  const edits = auditTrail(state.entries);

  const submitCashOut = (playerId: string) => {
    try {
      const cents = chipMode ? chipsToCents(Number(amount), CENTS_PER_CHIP) : parseMoney(amount);
      const existing = live.find((e) => e.playerId === playerId && e.kind === "cash_out");
      dispatch({ type: "entry", playerId, kind: "cash_out", amountCents: cents, correctsEntryId: existing?.id });
      setCashingOut(null);
      setAmount("");
    } catch (e) {
      Alert.alert("Check the amount", e instanceof MoneyError ? e.message : String(e));
    }
  };

  const undoLastBuyIn = (playerId: string) => {
    const last = [...live].reverse().find((e) => e.playerId === playerId && (e.kind === "rebuy" || e.kind === "buy_in"));
    if (last) dispatch({ type: "entry", playerId, kind: last.kind, amountCents: 0, correctsEntryId: last.id });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card style={{ alignItems: "center" }}>
        <Muted>Pot</Muted>
        <Text style={{ color: colors.text, fontSize: 44, fontWeight: "800" }} accessibilityLabel={`Pot total ${formatMoney(balance.potCents)}`}>
          {formatMoney(balance.potCents)}
        </Text>
        <Muted>{state.players.length} players · started {new Date(state.startedAt!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</Muted>
      </Card>

      {state.players.map((p) => {
        const t = totals.find((x) => x.playerId === p.id)!;
        const isOpen = cashingOut === p.id;
        return (
          <Card key={p.id}>
            <View style={[styles.row, { justifyContent: "space-between" }]}>
              <View>
                <H2>{p.name}{p.isGuest ? " (guest)" : ""}</H2>
                <Muted>
                  In {formatMoney(t.boughtInCents)} · {t.rebuys} rebuy{t.rebuys === 1 ? "" : "s"}
                  {t.hasCashOut ? ` · out ${formatMoney(t.cashedOutCents)} (${formatSigned(t.netCents)})` : ""}
                </Muted>
              </View>
            </View>
            {state.status === "live" && (
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Button big label={`+ ${formatMoney(state.defaultBuyInCents)}`} accessibilityHint={`Rebuy for ${p.name}`}
                    onPress={() => dispatch({ type: "entry", playerId: p.id, kind: "rebuy", amountCents: state.defaultBuyInCents })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button big kind="secondary" label={t.hasCashOut ? "Edit out" : "Cash out"} onPress={() => { setCashingOut(isOpen ? null : p.id); setAmount(""); }} />
                </View>
              </View>
            )}
            {isOpen && (
              <View style={{ gap: space.sm }}>
                <View style={styles.row}>
                  <Chip label="Dollars" on={!chipMode} onPress={() => setChipMode(false)} />
                  <Chip label={`Chips (${formatMoney(CENTS_PER_CHIP)} each)`} on={chipMode} onPress={() => setChipMode(true)} />
                </View>
                <TextInput
                  autoFocus value={amount} onChangeText={setAmount} keyboardType="decimal-pad"
                  placeholder={chipMode ? "Chip count" : "Amount, e.g. 72.50"} placeholderTextColor={colors.muted}
                  style={inputStyle} accessibilityLabel={`Cash-out for ${p.name}`}
                />
                <Button label="Save cash-out" onPress={() => submitCashOut(p.id)} disabled={!amount} />
              </View>
            )}
            {state.status === "live" && t.boughtInCents > 0 && (
              <Muted style={{ color: colors.blue }} onPress={() => undoLastBuyIn(p.id)}>Undo last buy-in</Muted>
            )}
          </Card>
        );
      })}

      {state.status === "live" && (
        <Card>
          <H2>Add a late player or guest</H2>
          <TextInput value={guest} onChangeText={setGuest} placeholder="Guest name" placeholderTextColor={colors.muted} style={inputStyle} />
          <Button kind="secondary" label="Add guest" disabled={!guest.trim()} onPress={() => {
            dispatch({ type: "add_player", player: { id: `guest-${Date.now()}`, name: guest.trim(), isGuest: true, joinedAt: new Date().toISOString() } });
            setGuest("");
          }} />
          <Muted>Guests can claim their history later if they join the app (both sides confirm).</Muted>
        </Card>
      )}

      <EndGamePanel />

      {edits.length > 0 && (
        <Card>
          <H2>Edit history</H2>
          {edits.map((e, i) => (
            <Muted key={i}>
              {new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {playerName(e.playerId)} {e.kind.replace("_", "-")}: {formatMoney(e.oldAmountCents)} → {formatMoney(e.newAmountCents)}
            </Muted>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

function EndGamePanel() {
  const { state, dispatch, balance } = useLiveGame();
  if (balance.missingCashOuts.length) {
    return <Muted style={{ textAlign: "center" }}>Waiting on cash-outs from {balance.missingCashOuts.map(playerName).join(", ")}.</Muted>;
  }
  if (!balance.balanced) {
    const over = balance.gapCents > 0;
    return (
      <Card style={{ borderColor: colors.red }}>
        <H2>Ledger is off by {formatMoney(Math.abs(balance.gapCents))}</H2>
        <Body>
          {over ? "More was cashed out than bought in." : "Less was cashed out than bought in."} Fix an entry above, or choose how to handle the
          difference. We never adjust it silently.
        </Body>
        <Button kind="secondary" label="Split it evenly across players" onPress={() => dispatch({ type: "resolve_gap", resolution: { type: "split_evenly", playerIds: state.players.map((p) => p.id) } })} />
        <Button kind="secondary" label={`Assign it to ${state.players[0]?.name}`} onPress={() => dispatch({ type: "resolve_gap", resolution: { type: "assign", playerId: state.players[0]!.id } })} />
      </Card>
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      <Muted style={{ textAlign: "center" }}>✓ Balanced to the cent.</Muted>
      {state.status === "live" && <Button big label="End game" onPress={() => dispatch({ type: "end" })} />}
      {state.status === "ended" && (
        <>
          <Button big label="Settle up" onPress={() => router.push("/settle")} />
          <Muted style={{ textAlign: "center" }}>
            Next: each player confirms their own numbers. With 3+ confirmed players with accounts, the game becomes Verified and counts toward scores.
          </Muted>
          <Button kind="secondary" label="Start a new game" onPress={() => dispatch({ type: "reset" })} />
        </>
      )}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Text
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={{ color: on ? "#0B0D10" : colors.text, backgroundColor: on ? colors.accent : colors.cardAlt, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 999, overflow: "hidden", fontWeight: "600" }}
    >
      {label}
    </Text>
  );
}

const inputStyle = { backgroundColor: colors.cardAlt, color: colors.text, borderRadius: radius.sm, padding: space.md, fontSize: 18, borderWidth: 1, borderColor: colors.border };
