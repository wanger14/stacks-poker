import { ScrollView, View } from "react-native";
import { Body, Card, H1, H2, Muted, styles } from "../src/components/ui";
import { myEdge } from "../src/demo";
import { colors } from "../src/theme";

export default function WhyThisScore() {
  if (myEdge.status === "calibrating") {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <H1>Calibrating</H1>
        <Body>{myEdge.message}</Body>
        <Muted>Like a fitness tracker's first weeks, we need a few games before the score means anything.</Muted>
      </ScrollView>
    );
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <H1>Your Edge Score is {myEdge.score}</H1>
      <Muted>
        It blends five things from your verified games in the last 90 days. Each bar shows how you did (0-100) and how much that part counts.
      </Muted>
      {myEdge.components.map((c) => (
        <Card key={c.key}>
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <H2>{c.label}</H2>
            <Muted>{Math.round(c.weight * 100)}% of score · +{c.points.toFixed(1)} pts</Muted>
          </View>
          <View
            style={{ height: 10, backgroundColor: colors.border, borderRadius: 5, overflow: "hidden" }}
            accessible
            accessibilityLabel={`${c.label}: ${c.value} out of 100`}
          >
            <View style={{ width: `${c.value}%`, height: "100%", backgroundColor: colors.accent }} />
          </View>
          <Body>{c.reason}</Body>
        </Card>
      ))}
      <Muted>
        Luck matters a lot in poker over a few nights. That's why small samples are pulled toward average, and why most of the score is about
        how you play your plan, not just what you won.
      </Muted>
    </ScrollView>
  );
}
