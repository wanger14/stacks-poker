import { REGIONS } from "@poker/core";
import { router } from "expo-router";
import { Alert, ScrollView, Share, View } from "react-native";
import { useAuth } from "../src/auth/AuthProvider";
import { Body, Button, Card, H1, H2, Muted, styles } from "../src/components/ui";
import { APP_NAME } from "../src/config";
import { confirmGuestClaim, deleteMyAccount, exportMyData, friendlyError, myPendingGuestClaims, signOut } from "../src/lib/api";
import { useAsync } from "../src/lib/useAsync";
import { colors } from "../src/theme";

export default function ProfileScreen() {
  const { status, profile } = useAuth();
  if (status === "demo" || !profile) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <H1>Demo mode</H1>
        <Body>Accounts, friends and privacy settings turn on once Supabase keys are added to apps/mobile/.env. See README.md, "Set up accounts".</Body>
      </ScrollView>
    );
  }
  return <SignedInProfile />;
}

function SignedInProfile() {
  const { profile } = useAuth();
  const claims = useAsync(myPendingGuestClaims);
  const region = REGIONS.find((r) => r.code === profile!.region)?.name ?? profile!.region;

  const doExport = async () => {
    try {
      const data = await exportMyData();
      await Share.share({ title: `${APP_NAME} data export`, message: JSON.stringify(data, null, 2) });
    } catch (e) {
      Alert.alert("Export failed", friendlyError(e));
    }
  };

  const doDelete = () =>
    Alert.alert(
      "Delete your account?",
      "This permanently deletes your profile, friends, journal and settings. Games you played stay in your friends' history, shown as \"Former player\". This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete forever",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteMyAccount();
              await signOut();
            } catch (e) {
              Alert.alert("Couldn't delete", friendlyError(e));
            }
          },
        },
      ],
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View>
        <H1>{profile!.display_name}</H1>
        <Muted>@{profile!.username} · {region} · {profile!.home_currency}</Muted>
      </View>

      <Button kind="secondary" label="Friends" onPress={() => router.push("/friends")} />
      <Button kind="secondary" label="Privacy" onPress={() => router.push("/privacy")} />
      <Button kind="secondary" label="Invite friends (link / QR)" onPress={() => router.push("/invite")} />

      {(claims.data?.length ?? 0) > 0 && (
        <Card>
          <H2>Guest history to confirm</H2>
          {claims.data!.map((c) => (
            <View key={c.claim_id} style={{ gap: 6 }}>
              <Body>
                {c.waiting_on === "claimant"
                  ? `Were you "${c.guest_name}" in ${c.room_name}? Confirm to move those games to your profile.`
                  : `@${c.claimant_username} says they were the guest "${c.guest_name}" in ${c.room_name}.`}
              </Body>
              <Button label="Confirm" onPress={async () => {
                try {
                  await confirmGuestClaim(c.claim_id);
                  claims.reload();
                } catch (e) {
                  Alert.alert("Couldn't confirm", friendlyError(e));
                }
              }} />
            </View>
          ))}
          <Muted>History merges only after both you and the host confirm.</Muted>
        </Card>
      )}

      <Card>
        <H2>Your data</H2>
        <Button kind="secondary" label="Export my data" onPress={doExport} />
        <Button kind="secondary" label="Sign out" onPress={async () => { await signOut(); router.replace("/"); }} />
        <Body style={{ color: colors.red }} onPress={doDelete}>Delete my account</Body>
      </Card>
    </ScrollView>
  );
}
