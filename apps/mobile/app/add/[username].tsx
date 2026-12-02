import { validateUsername } from "@poker/core";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import { useAuth } from "../../src/auth/AuthProvider";
import { Body, Button, Card, H1, Muted, styles } from "../../src/components/ui";
import { friendlyError, searchProfiles, sendFriendRequest } from "../../src/lib/api";
import { useAsync } from "../../src/lib/useAsync";
import { colors } from "../../src/theme";

/** Opened from an invite link or QR code: <scheme>://add/<username> */
export default function AddFriendFromLink() {
  const { username = "" } = useLocalSearchParams<{ username: string }>();
  const { status, profile } = useAuth();
  const valid = validateUsername(username).ok;
  const person = useAsync(async () => (valid && status === "ready" ? (await searchProfiles(username)).find((p) => p.username.toLowerCase() === username.toLowerCase()) ?? null : null), [username, status]);
  const [msg, setMsg] = useState<string | null>(null);

  if (status === "demo") return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>Friend invites need accounts (demo mode).</Body></ScrollView>;
  if (!valid) return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>That invite link isn't valid.</Body></ScrollView>;
  if (profile?.username.toLowerCase() === username.toLowerCase()) {
    return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>That's your own invite link. Share it with friends!</Body></ScrollView>;
  }
  const p = person.data;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {person.loading && <Muted>Looking up @{username}…</Muted>}
      {!person.loading && !p && <Body>We couldn't find @{username}.</Body>}
      {p && (
        <Card>
          <H1>{p.display_name}</H1>
          <Muted>@{p.username}</Muted>
          {p.state === "friends" ? (
            <Body>You're already friends.</Body>
          ) : p.state === "request_sent" ? (
            <Body>Request sent. Waiting for them to accept.</Body>
          ) : (
            <Button big label={p.state === "request_received" ? "Accept friend request" : "Add friend"} onPress={async () => {
              try {
                const s = await sendFriendRequest(p.username);
                setMsg(s === "friends" ? "You're now friends!" : "Request sent.");
                person.reload();
              } catch (e) {
                setMsg(friendlyError(e));
              }
            }} />
          )}
        </Card>
      )}
      {msg && <Body style={{ color: colors.accent }}>{msg}</Body>}
      <Button kind="secondary" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
    </ScrollView>
  );
}
