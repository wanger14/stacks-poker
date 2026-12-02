import { formatSigned, seasonFor, type RankMetric } from "@poker/core";
import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Card, H2, Muted, styles } from "../../src/components/ui";
import { demo, leaderboard, NOW } from "../../src/demo";
import { colors, space } from "../../src/theme";

const METRICS: { key: RankMetric; label: string; fmt: (v: number) => string }[] = [
  { key: "edge", label: "Edge Score", fmt: (v) => String(v) },
  { key: "form", label: "Form", fmt: (v) => `${v}%` },
  { key: "bbPerHour", label: "bb/hr", fmt: (v) => v.toFixed(1) },
  { key: "winRate", label: "Win rate", fmt: (v) => `${v}%` },
  { key: "longestStreak", label: "Best streak", fmt: (v) => `${v}` },
];

export default function Leaderboards() {
  const [scope, setScope] = useState<string>("friends");
  const [metric, setMetric] = useState<RankMetric>("edge");
  const roomId = scope === "friends" ? undefined : scope;
  const dollarsAllowed = roomId === "room-tuesday";
  const metrics = dollarsAllowed ? [...METRICS, { key: "net" as const, label: "Net $", fmt: (v: number) => formatSigned(v) }] : METRICS;
  const active = metrics.find((m) => m.key === metric) ?? METRICS[0]!;
  const rows = useMemo(() => leaderboard(active.key, roomId), [active.key, roomId]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Muted>Season {seasonFor(NOW).id} · verified games only · players who opted in and finished calibrating</Muted>
      <Row>
        <Pill label="All friends" on={scope === "friends"} onPress={() => setScope("friends")} />
        {demo.rooms.map((r) => <Pill key={r.id} label={r.name} on={scope === r.id} onPress={() => setScope(r.id)} />)}
      </Row>
      <Row>
        {metrics.map((m) => <Pill key={m.key} label={m.label} on={active.key === m.key} onPress={() => setMetric(m.key)} />)}
      </Row>
      <Card>
        {rows.length === 0 && <Muted>No eligible players yet.</Muted>}
        {rows.map((r) => (
          <View key={r.userId} style={[styles.row, { justifyContent: "space-between", paddingVertical: 6 }]}
            accessible accessibilityLabel={`Rank ${r.rank}, ${r.displayName}, ${active.fmt(r.value)}${r.tier ? `, ${r.tier} tier` : ""}`}>
            <View style={styles.row}>
              <Text style={{ color: colors.muted, width: 28, fontWeight: "700" }}>{r.rank}</Text>
              <Text style={{ color: r.userId === "me" ? colors.accent : colors.text, fontSize: 16, fontWeight: "600" }}>{r.displayName}</Text>
              {r.tier && <Muted>{r.tier}</Muted>}
            </View>
            <H2>{active.fmt(r.value)}</H2>
          </View>
        ))}
      </Card>
      {dollarsAllowed ? (
        <Muted>This room turned on dollar rankings. They're never shown outside the room.</Muted>
      ) : (
        <Muted>Rankings use normalized metrics, not dollars.</Muted>
      )}
    </ScrollView>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{children}</View>;
}
function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Text onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ color: on ? "#0B0D10" : colors.text, backgroundColor: on ? colors.accent : colors.cardAlt, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, overflow: "hidden", fontWeight: "600" }}>
      {label}
    </Text>
  );
}
