import { Text, View } from "react-native";
import { colors } from "../theme";

const SUIT: Record<string, { sym: string; red: boolean; name: string }> = {
  s: { sym: "♠", red: false, name: "spades" },
  h: { sym: "♥", red: true, name: "hearts" },
  d: { sym: "♦", red: true, name: "diamonds" },
  c: { sym: "♣", red: false, name: "clubs" },
};
const RANK_NAME: Record<string, string> = { A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "Ten" };

/** Vector-drawn card (text + shapes, no images). "Ts" = ten of spades. */
export function PlayingCard({ card, size = 40 }: { card: string; size?: number }) {
  const rank = card[0]!.toUpperCase();
  const suit = SUIT[card[1]!.toLowerCase()]!;
  return (
    <View
      accessible
      accessibilityLabel={`${RANK_NAME[rank] ?? rank} of ${suit.name}`}
      style={{ width: size, height: size * 1.4, borderRadius: size / 8, backgroundColor: "#FAFAFA", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border }}
    >
      <Text style={{ fontWeight: "800", fontSize: size * 0.42, color: suit.red ? "#D62839" : "#111" }}>{rank === "T" ? "10" : rank}</Text>
      <Text style={{ fontSize: size * 0.38, color: suit.red ? "#D62839" : "#111", marginTop: -4 }}>{suit.sym}</Text>
    </View>
  );
}
