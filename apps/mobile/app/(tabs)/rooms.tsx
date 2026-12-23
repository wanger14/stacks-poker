import { formatMoney } from "@poker/core";
import { ScrollView, View } from "react-native";
import { Body, Card, H2, Muted, StatePill, styles } from "../../src/components/ui";
import { demo, playerName } from "../../src/demo";

const REASON = { unconfirmed: "Waiting on confirmations", discrepancy: "Ledger discrepancy", too_few_registered: "Fewer than 3 players with accounts" };

export default function Rooms() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {demo.rooms.map((room) => {
        const games = demo.games.filter((g) => g.roomId === room.id).slice(-4).reverse();
        return (
          <Card key={room.id}>
            <H2>{room.name}</H2>
            <Muted>
              {room.memberIds.length} members · {formatMoney(room.smallBlindCents)}/{formatMoney(room.bigBlindCents)} · buy-in {formatMoney(room.defaultBuyInCents)}
            </Muted>
            <Muted>Recent games</Muted>
            {games.map((g) => {
              const top = [...g.players].sort((a, b) => b.cashedOutCents - b.boughtInCents - (a.cashedOutCents - a.boughtInCents))[0]!;
              return (
                <View key={g.id} style={{ gap: 2 }}>
                  <Body>{new Date(g.startedAt).toLocaleDateString([], { month: "short", day: "numeric" })} · {g.players.length} players · top: {playerName(top.playerId)}</Body>
                  {g.verified ? <StatePill state="green" label="Verified" /> : <StatePill state="yellow" label={REASON[g.unverifiedReason!]} />}
                </View>
              );
            })}
          </Card>
        );
      })}
      <Muted style={{ textAlign: "center" }}>Chat, scheduling, RSVPs and the room feed arrive in Phase 3.</Muted>
    </ScrollView>
  );
}
