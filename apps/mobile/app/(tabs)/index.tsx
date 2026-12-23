import { formatSigned } from "@poker/core";
import { Link } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";
import { ScoreRing } from "../../src/components/ScoreRing";
import { Body, Card, H2, Muted, StatePill, styles } from "../../src/components/ui";
import { lastGrade, myEdge, myForm, myStats, myTilt } from "../../src/demo";

export default function Home() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Link href="/why" asChild>
        <Pressable accessibilityRole="button" accessibilityHint="Shows how your Edge Score is calculated">
          <Card style={{ alignItems: "center" }}>
            {myEdge.status === "ready" ? (
              <>
                <ScoreRing value={myEdge.score} label="Edge Score" />
                <Muted>{myEdge.sessions} verified sessions · last 90 days · tap for why</Muted>
              </>
            ) : (
              <>
                <ScoreRing progress={myEdge.sessions / myEdge.needSessions} label="Edge Score" />
                <Muted>{myEdge.message}</Muted>
              </>
            )}
          </Card>
        </Pressable>
      </Link>

      <View style={[styles.row, { alignItems: "stretch" }]}>
        <Card style={{ flex: 1 }}>
          <Muted>Form</Muted>
          {myForm.status === "ready" ? (
            <>
              <H2>{myForm.percent}%</H2>
              <StatePill state={myForm.state} label={myForm.label} />
            </>
          ) : (
            <Muted>{myForm.message}</Muted>
          )}
        </Card>
        <Card style={{ flex: 1 }}>
          <Muted>Last session</Muted>
          <H2>Grade {lastGrade?.grade ?? "–"}</H2>
          {lastGrade?.reasons.slice(0, 2).map((r) => <Muted key={r}>• {r}</Muted>)}
        </Card>
      </View>

      <Card>
        <Muted>Tilt risk</Muted>
        <StatePill state={myTilt.level === "low" ? "green" : myTilt.level === "medium" ? "yellow" : "red"} label={myTilt.level.toUpperCase()} />
        <Body>{myTilt.message}</Body>
        {myTilt.level !== "low" && (
          <Link href="/responsible"><Body style={{ color: "#5AB0FF" }}>Responsible play options →</Body></Link>
        )}
      </Card>

      <Card>
        <H2>Your numbers (verified)</H2>
        <Body>{myStats.sessions} sessions · {Math.round(myStats.hours)} h · win rate {Math.round(myStats.winRate * 100)}%</Body>
        <Body>{myStats.bbPerHour?.toFixed(1)} bb/hr · net {formatSigned(myStats.netCents)}</Body>
        <Muted>Dollar amounts are only visible to you unless you change your privacy settings.</Muted>
      </Card>

      <Muted style={{ textAlign: "center" }}>
        Demo mode: showing generated sample data. This app is a ledger and stats tool. It never holds or moves money.
      </Muted>
    </ScrollView>
  );
}
