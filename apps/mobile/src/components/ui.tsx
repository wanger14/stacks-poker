import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type TextProps, type ViewStyle } from "react-native";
import { colors, radius, space, stateStyle, type StateColor } from "../theme";

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function H1({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h1}>{children}</Text>;
}
export function H2({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>;
}
export function Muted({ style, ...rest }: TextProps) {
  return <Text {...rest} accessibilityRole={rest.onPress ? "link" : rest.accessibilityRole} style={[styles.muted, style]} />;
}
export function Body({ style, ...rest }: TextProps) {
  return <Text {...rest} accessibilityRole={rest.onPress ? "link" : rest.accessibilityRole} style={[styles.body, style]} />;
}

/** Colour + icon + text, never colour alone. */
export function StatePill({ state, label }: { state: StateColor; label: string }) {
  const s = stateStyle[state];
  return (
    <View style={[styles.pill, { borderColor: s.color }]} accessibilityLabel={label}>
      <Ionicons name={s.icon} size={14} color={s.color} />
      <Text style={[styles.pillText, { color: s.color }]}>{label}</Text>
    </View>
  );
}

export function Button({ label, onPress, kind = "primary", big, disabled, accessibilityHint }: {
  label: string; onPress: () => void; kind?: "primary" | "secondary" | "danger"; big?: boolean; disabled?: boolean; accessibilityHint?: string;
}) {
  const bg = kind === "primary" ? colors.accent : kind === "danger" ? colors.red : colors.cardAlt;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.8 : 1, minHeight: big ? 64 : 48 }]}
    >
      <Text style={[styles.buttonText, { color: kind === "secondary" ? colors.text : "#0B0D10", fontSize: big ? 20 : 16 }]}>{label}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: space.lg, borderWidth: 1, borderColor: colors.border, gap: space.sm },
  h1: { color: colors.text, fontSize: 28, fontWeight: "800" },
  h2: { color: colors.text, fontSize: 18, fontWeight: "700" },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" },
  pillText: { fontSize: 12, fontWeight: "700" },
  button: { borderRadius: radius.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  buttonText: { fontWeight: "800" },
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: 48 },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
});

/** Selectable pill. Used for pickers (region, visibility, etc.). */
export function Chip({ label, on, onPress, accessibilityLabel }: { label: string; on: boolean; onPress: () => void; accessibilityLabel?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={accessibilityLabel ?? label}
      style={{ backgroundColor: on ? colors.accent : colors.cardAlt, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 999 }}
    >
      <Text style={{ color: on ? "#0B0D10" : colors.text, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export const inputStyle = {
  backgroundColor: colors.cardAlt, color: colors.text, borderRadius: radius.sm, padding: space.md, fontSize: 17, borderWidth: 1, borderColor: colors.border,
} as const;
