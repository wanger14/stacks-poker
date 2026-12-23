import { formatMoney, settleFewestPayments, settlementMemo, settleWithBanker, nextPaymentStatus, type PaymentStatus } from "@poker/core";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Alert, Linking, Platform, ScrollView, Share, View } from "react-native";
import { Body, Button, Card, H1, H2, Muted, StatePill, styles } from "../src/components/ui";
import { APP_NAME } from "../src/config";
import { useLiveGame } from "../src/live/LiveGame";

// Demo e-Transfer handles. Real ones come from payment_handles (visible only to people you settle with).
const handleFor = (name: string) => ({ email: `${name.toLowerCase().replace(/\W/g, "")}@example.com`, autodeposit: name.length % 2 === 0 });

export default function Settle() {
  const { state, totals } = useLiveGame();
  const [mode, setMode] = useState<"fewest" | "banker">("fewest");
  const [status, setStatus] = useState<Record<number, PaymentStatus>>({});
  const nets = totals.map((t) => ({ playerId: t.playerId, netCents: t.netCents }));
  if (!nets.length) return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>No game to settle yet.</Body></ScrollView>;
  const payments = mode === "fewest" ? settleFewestPayments(nets) : settleWithBanker(nets, state.players[0]!.id);
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? id;
  const memo = settlementMemo(APP_NAME, new Date(state.startedAt ?? Date.now()));

  const copy = async (text: string, what: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert("Copied", `${what} copied to clipboard`);
  };

  // We don't hardcode bank URL schemes we haven't verified. Open the app store search instead.
  const openBank = () => {
    const url = Platform.OS === "ios" ? "itms-apps://search.itunes.apple.com/?term=bank" : "market://search?q=bank";
    Linking.openURL(url).catch(() => Alert.alert("Open your bank app", "Switch to your bank app and paste the details into Interac e-Transfer."));
  };

  const shareSummary = () =>
    Share.share({ message: [`${APP_NAME} settle-up (${memo}):`, ...payments.map((p) => `${name(p.fromPlayerId)} → ${name(p.toPlayerId)}: ${formatMoney(p.amountCents)}`)].join("\n") });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <H1>{payments.length} payment{payments.length === 1 ? "" : "s"}</H1>
      <View style={styles.row}>
        <View style={{ flex: 1 }}><Button kind={mode === "fewest" ? "primary" : "secondary"} label="Fewest payments" onPress={() => setMode("fewest")} /></View>
        <View style={{ flex: 1 }}><Button kind={mode === "banker" ? "primary" : "secondary"} label={`Via ${state.players[0]?.name}`} onPress={() => setMode("banker")} /></View>
      </View>
      {payments.map((p, i) => {
        const h = handleFor(name(p.toPlayerId));
        const st = status[i] ?? "unpaid";
        const pill = st === "unpaid" ? { s: "red" as const, l: "Unpaid" } : st === "marked_sent" ? { s: "yellow" as const, l: "Marked sent" } : { s: "green" as const, l: "Received" };
        return (
          <Card key={i}>
            <H2>{name(p.fromPlayerId)} pays {name(p.toPlayerId)} {formatMoney(p.amountCents)}</H2>
            <StatePill state={pill.s} label={pill.l} />
            <Muted>Interac e-Transfer to {h.email}{h.autodeposit ? " · Autodeposit on (no security question)" : ""}</Muted>
            <View style={styles.row}>
              <View style={{ flex: 1 }}><Button kind="secondary" label="Copy email" onPress={() => copy(h.email, "Email")} /></View>
              <View style={{ flex: 1 }}><Button kind="secondary" label="Copy amount" onPress={() => copy((p.amountCents / 100).toFixed(2), "Amount")} /></View>
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}><Button kind="secondary" label="Copy memo" onPress={() => copy(memo, "Memo")} /></View>
              <View style={{ flex: 1 }}><Button kind="secondary" label="Open my bank" onPress={openBank} /></View>
            </View>
            {st === "unpaid" && <Button label="Mark as sent" onPress={() => setStatus((s) => ({ ...s, [i]: nextPaymentStatus(st, "mark_sent", "payer") }))} />}
            {st === "marked_sent" && <Button label={`${name(p.toPlayerId)}: confirm received`} onPress={() => setStatus((s) => ({ ...s, [i]: nextPaymentStatus(st, "confirm_received", "receiver") }))} />}
          </Card>
        );
      })}
      <Button kind="secondary" label="Share summary to group chat" onPress={shareSummary} />
      <Muted>{APP_NAME} never moves money. Payments happen in your own bank or payment app. Cash, PayPal.me, Wise (and Venmo/Cash App/Zelle in the US) come in Phase 5.</Muted>
    </ScrollView>
  );
}
