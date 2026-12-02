import { CardError, HAND_RANKINGS, showdown } from "@poker/core";
import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { PlayingCard } from "../../src/components/PlayingCard";
import { Body, Button, Card, H1, H2, Muted, styles } from "../../src/components/ui";
import { colors, radius, space } from "../../src/theme";

export default function Learn() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <H1>Hand rankings</H1>
      <Muted>Best to worst. Odds are for being dealt the hand in 5 random cards.</Muted>
      {HAND_RANKINGS.map((h, i) => (
        <Card key={h.name}>
          <H2>{i + 1}. {h.name}</H2>
          <View style={{ flexDirection: "row", gap: 6 }}>{h.example.map((c) => <PlayingCard key={c} card={c} />)}</View>
          <Body>{h.description}</Body>
          <Muted>About 1 in {h.oneIn.toLocaleString()} ({h.fiveCardOddsPercent}%)</Muted>
        </Card>
      ))}
      <WhichHandWins />
      <Muted style={{ textAlign: "center" }}>Full rules, side pots, etiquette, glossary and quizzes arrive in Phase 10.</Muted>
    </ScrollView>
  );
}

function WhichHandWins() {
  const [board, setBoard] = useState("Ah 9d 7c 7s 2h");
  const [a, setA] = useState("Ac Qd");
  const [b, setB] = useState("9h 9c");
  const [result, setResult] = useState<string | null>(null);
  const cards = (s: string) => s.trim().split(/[\s,]+/).filter(Boolean);
  const run = () => {
    try {
      const r = showdown(cards(board), [cards(a), cards(b)]);
      const names = ["Player 1", "Player 2"];
      setResult(
        r.winners.length > 1
          ? `Split pot: both have ${r.hands[0]!.name}.`
          : `${names[r.winners[0]!]} wins with ${r.hands[r.winners[0]!]!.name} (vs ${r.hands[1 - r.winners[0]!]!.name}).`,
      );
    } catch (e) {
      setResult(e instanceof CardError ? `Check the cards: ${e.message}` : String(e));
    }
  };
  return (
    <Card>
      <H2>Which hand wins?</H2>
      <Muted>Type cards like "As" (ace of spades), "Td" (ten of diamonds), "7h", "2c".</Muted>
      <Field label="Board (5 cards)" value={board} onChange={setBoard} />
      <Field label="Player 1 (2 cards)" value={a} onChange={setA} />
      <Field label="Player 2 (2 cards)" value={b} onChange={setB} />
      <Button label="Compare" onPress={run} />
      {result && <Body>{result}</Body>}
    </Card>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) {
  return (
    <View style={{ gap: 4 }}>
      <Muted>{label}</Muted>
      <TextInput value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} accessibilityLabel={label}
        style={{ backgroundColor: colors.cardAlt, color: colors.text, borderRadius: radius.sm, padding: space.md, fontSize: 16 }} />
    </View>
  );
}
