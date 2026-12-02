import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { colors } from "../theme";

/** Big fitness-style score dial. value 0-100, or undefined while calibrating. */
export function ScoreRing({ value, label, size = 180, progress }: { value?: number; label: string; size?: number; progress?: number }) {
  const stroke = 14;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = value !== undefined ? value / 100 : progress ?? 0;
  const color = value === undefined ? colors.blue : value >= 67 ? colors.green : value >= 34 ? colors.yellow : colors.red;
  return (
    <View
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
      accessible
      accessibilityLabel={value !== undefined ? `${label}: ${value} out of 100` : `${label}: calibrating`}
    >
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.border} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeDasharray={`${c * pct} ${c}`} strokeLinecap="round" rotation={-90} origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <Text style={{ color: colors.text, fontSize: size / 3.4, fontWeight: "800" }}>{value ?? "…"}</Text>
      <Text style={{ color: colors.muted, fontSize: 13 }}>{value !== undefined ? label : "Calibrating"}</Text>
    </View>
  );
}
