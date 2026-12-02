import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import { AuthProvider, useAuth } from "../src/auth/AuthProvider";
import { Body, Button, Muted } from "../src/components/ui";
import { LiveGameProvider } from "../src/live/LiveGame";
import { colors } from "../src/theme";

export default function RootLayout() {
  return (
    <AuthProvider>
      <LiveGameProvider>
        <StatusBar style="light" />
        <RootStack />
      </LiveGameProvider>
    </AuthProvider>
  );
}

function RootStack() {
  const { status, refreshProfile } = useAuth();
  if (status === "loading") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (status === "error") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
        <Body>Couldn't load your profile.</Body>
        <Muted>Check your connection.</Muted>
        <Button label="Try again" onPress={refreshProfile} />
      </View>
    );
  }
  const inApp = status === "ready" || status === "demo";
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={status === "signed_out"}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={status === "needs_onboarding"}>
        <Stack.Screen name="onboarding" options={{ title: "Set up your profile", headerBackVisible: false }} />
      </Stack.Protected>
      <Stack.Protected guard={inApp}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="why" options={{ title: "Why this score?", presentation: "modal" }} />
        <Stack.Screen name="settle" options={{ title: "Settle up" }} />
        <Stack.Screen name="responsible" options={{ title: "Responsible play" }} />
        <Stack.Screen name="profile" options={{ title: "Profile" }} />
        <Stack.Screen name="privacy" options={{ title: "Privacy" }} />
        <Stack.Screen name="friends" options={{ title: "Friends" }} />
        <Stack.Screen name="invite" options={{ title: "Invite friends", presentation: "modal" }} />
        <Stack.Screen name="add/[username]" options={{ title: "Add friend" }} />
      </Stack.Protected>
    </Stack>
  );
}
