import { buildInvitePath } from "@poker/core";
import * as Linking from "expo-linking";
import { ScrollView, Share, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useAuth } from "../src/auth/AuthProvider";
import { Body, Button, Card, H2, Muted, styles } from "../src/components/ui";
import { APP_NAME } from "../src/config";

export default function Invite() {
  const { profile } = useAuth();
  if (!profile) return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>Sign in to get your invite link.</Body></ScrollView>;
  // In Expo Go this is an exp:// link; in the store build it's stacks://add/<username>.
  const url = Linking.createURL(buildInvitePath({ type: "friend", username: profile.username }));
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Card style={{ alignItems: "center" }}>
        <H2>Scan to add @{profile.username}</H2>
        <View style={{ backgroundColor: "#fff", padding: 16, borderRadius: 12 }} accessible accessibilityLabel={`QR code for adding ${profile.username}`}>
          <QRCode value={url} size={220} />
        </View>
        <Muted>Your friend scans this with their phone camera.</Muted>
      </Card>
      <Button label="Share invite link" onPress={() => Share.share({ message: `Add me on ${APP_NAME}: ${url}` })} />
      <Muted>Anyone with the link can send you a request. You still choose whether to accept.</Muted>
    </ScrollView>
  );
}
