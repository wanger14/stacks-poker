import { Linking, ScrollView } from "react-native";
import { Body, Button, Card, H1, H2, Muted, styles } from "../src/components/ui";

// TODO(Phase 9): verify every link at build time (spec 5.10) and add all provinces/states.
const RESOURCES = [
  { name: "GameSense (BC)", url: "https://www.gamesense.com" },
  { name: "ConnexOntario", url: "https://www.connexontario.ca" },
  { name: "National Problem Gambling Helpline (US) 1-800-GAMBLER", url: "tel:18004262537" },
];

export default function Responsible() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <H1>Responsible play</H1>
      <Card>
        <H2>Personal limits</H2>
        <Body>Set a weekly loss limit, a max session length and max rebuys. You'll get a gentle alert when you reach one.</Body>
        <Muted>Saving limits needs an account (Phase 9).</Muted>
      </Card>
      <Card>
        <H2>Take a break</H2>
        <Body>Hide starting and joining games for 1, 7 or 30 days. Games already in progress still work so ledgers can be finished.</Body>
        <Button kind="secondary" label="Break for 7 days (Phase 9)" disabled onPress={() => {}} />
      </Card>
      <Card>
        <H2>Talk to someone</H2>
        {RESOURCES.map((r) => <Body key={r.url} style={{ color: "#5AB0FF" }} onPress={() => Linking.openURL(r.url)}>{r.name}</Body>)}
      </Card>
    </ScrollView>
  );
}
