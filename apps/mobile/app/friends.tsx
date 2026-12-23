import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, Platform, ScrollView, TextInput, View } from "react-native";
import { useAuth } from "../src/auth/AuthProvider";
import { Body, Button, Card, H2, inputStyle, Muted, styles } from "../src/components/ui";
import {
  blockUser, friendlyError, myFriends, removeFriend, reportUser, respondFriendRequest, searchProfiles, sendFriendRequest, unblockUser,
  type PersonRow,
} from "../src/lib/api";
import { useAsync } from "../src/lib/useAsync";
import { colors } from "../src/theme";

export default function Friends() {
  const { status } = useAuth();
  if (status === "demo") {
    return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><Body>Friends need accounts. Add Supabase keys to turn them on.</Body></ScrollView>;
  }
  return <FriendsList />;
}

function FriendsList() {
  const friends = useAsync(myFriends);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PersonRow[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => searchProfiles(q.trim()).then(setResults).catch(() => setResults([])), 300);
    return () => clearTimeout(t);
  }, [q]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await friends.reload();
      if (q.trim().length >= 2) setResults(await searchProfiles(q.trim()));
    } catch (e) {
      Alert.alert("Something went wrong", friendlyError(e));
    }
  };

  const more = (p: PersonRow) => {
    const options = [p.state === "friends" ? "Remove friend" : "Cancel request", "Block", "Report", "Cancel"];
    const handle = (i: number) => {
      if (i === 0) act(() => removeFriend(p.id));
      if (i === 1) Alert.alert(`Block ${p.display_name}?`, "They won't be able to find you or send you requests. They aren't told.", [
        { text: "Cancel", style: "cancel" },
        { text: "Block", style: "destructive", onPress: () => act(() => blockUser(p.id)) },
      ]);
      if (i === 2) act(async () => { await reportUser(p.id, "Reported from friends list"); Alert.alert("Thanks", "We'll review this report."); });
    };
    if (Platform.OS === "ios") ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: 3, destructiveButtonIndex: 1 }, handle);
    else Alert.alert(p.display_name, undefined, [
      { text: options[0]!, onPress: () => handle(0) },
      { text: "Block", style: "destructive", onPress: () => handle(1) },
      { text: "Report", onPress: () => handle(2) },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const row = (p: PersonRow) => (
    <View key={p.id} style={[styles.row, { justifyContent: "space-between", paddingVertical: 6 }]}>
      <View style={{ flex: 1 }}>
        <Body>{p.display_name}</Body>
        <Muted>@{p.username}</Muted>
      </View>
      {p.state === "none" && <Button label="Add" onPress={() => act(() => sendFriendRequest(p.username))} />}
      {p.state === "request_received" && (
        <View style={styles.row}>
          <Button label="Accept" onPress={() => act(() => respondFriendRequest(p.id, true))} />
          <Button kind="secondary" label="Decline" onPress={() => act(() => respondFriendRequest(p.id, false))} />
        </View>
      )}
      {(p.state === "friends" || p.state === "request_sent") && (
        <Button kind="secondary" label={p.state === "friends" ? "•••" : "Requested"} accessibilityHint="More options" onPress={() => more(p)} />
      )}
      {p.state === "blocked" && <Button kind="secondary" label="Unblock" onPress={() => act(() => unblockUser(p.id))} />}
    </View>
  );

  const list = friends.data ?? [];
  const section = (title: string, items: PersonRow[]) =>
    items.length > 0 && <Card key={title}><H2>{title}</H2>{items.map(row)}</Card>;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextInput value={q} onChangeText={setQ} placeholder="Search by username or name" placeholderTextColor={colors.muted}
        autoCapitalize="none" autoCorrect={false} style={inputStyle} accessibilityLabel="Search people" />
      {q.trim().length >= 2 && (
        <Card>
          <H2>Search results</H2>
          {results.length ? results.map(row) : <Muted>No one found. Share your invite link instead.</Muted>}
        </Card>
      )}
      <Button kind="secondary" label="Invite with link or QR code" onPress={() => router.push("/invite")} />
      {friends.error && <Body style={{ color: colors.red }}>{friends.error}</Body>}
      {section("Requests", list.filter((p) => p.state === "request_received"))}
      {section("Friends", list.filter((p) => p.state === "friends"))}
      {section("Sent", list.filter((p) => p.state === "request_sent"))}
      {section("Blocked", list.filter((p) => p.state === "blocked"))}
      {!friends.loading && list.length === 0 && <Muted style={{ textAlign: "center" }}>No friends yet. Search above or share your invite link.</Muted>}
    </ScrollView>
  );
}
