import { Alert, ScrollView, Switch, View } from "react-native";
import { useAuth } from "../src/auth/AuthProvider";
import { Body, Card, Chip, H2, Muted, styles } from "../src/components/ui";
import { friendlyError, getPrivacy, updatePrivacy, type PrivacySettings, type Visibility } from "../src/lib/api";
import { useAsync } from "../src/lib/useAsync";
import { colors, space } from "../src/theme";

const OPTIONS: { value: Visibility; label: string }[] = [
  { value: "only_me", label: "Only me" },
  { value: "my_rooms", label: "My rooms" },
  { value: "friends", label: "Friends" },
  { value: "everyone", label: "Everyone" },
];

const SETTINGS: { key: "scores_visibility" | "amounts_visibility" | "lifetime_stats_visibility"; title: string; help: string }[] = [
  { key: "scores_visibility", title: "Who sees my scores", help: "Edge Score, Form, grades and badges." },
  { key: "amounts_visibility", title: "Who sees my dollar amounts", help: "Buy-ins, cash-outs and net results. People in the same game always see that game's ledger." },
  { key: "lifetime_stats_visibility", title: "Who sees my lifetime stats", help: "Shown normalized (bb/hr, win rate), never total dollars." },
];

export default function Privacy() {
  const { profile } = useAuth();
  const { data, error, setData } = useAsync(getPrivacy);

  const change = async (patch: Partial<PrivacySettings>) => {
    if (!data || !profile) return;
    const before = data;
    setData({ ...data, ...patch }); // optimistic
    try {
      await updatePrivacy(profile.id, patch);
    } catch (e) {
      setData(before);
      Alert.alert("Couldn't save", friendlyError(e));
    }
  };

  if (error) return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>{error}</Body></ScrollView>;
  if (!data) return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Muted>Loading…</Muted></ScrollView>;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Muted>These are enforced by the server, not just hidden in the app.</Muted>
      {SETTINGS.map((s) => (
        <Card key={s.key}>
          <H2>{s.title}</H2>
          <Muted>{s.help}</Muted>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={s.title}>
            {OPTIONS.map((o) => <Chip key={o.value} label={o.label} on={data[s.key] === o.value} onPress={() => change({ [s.key]: o.value })} />)}
          </View>
        </Card>
      ))}
      <Card>
        <View style={[styles.row, { justifyContent: "space-between" }]}>
          <View style={{ flex: 1 }}>
            <H2>Appear on leaderboards</H2>
            <Muted>Friends' and room leaderboards. Only verified games ever count.</Muted>
          </View>
          <Switch
            value={data.appear_on_leaderboards}
            onValueChange={(v) => change({ appear_on_leaderboards: v })}
            trackColor={{ true: colors.accent, false: colors.border }}
            accessibilityLabel="Appear on leaderboards"
          />
        </View>
      </Card>
    </ScrollView>
  );
}
