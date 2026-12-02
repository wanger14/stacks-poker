import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LiveGameProvider } from "../src/live/LiveGame";
import { colors } from "../src/theme";

export default function RootLayout() {
  return (
    <LiveGameProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="why" options={{ title: "Why this score?", presentation: "modal" }} />
        <Stack.Screen name="settle" options={{ title: "Settle up" }} />
        <Stack.Screen name="responsible" options={{ title: "Responsible play" }} />
      </Stack>
    </LiveGameProvider>
  );
}
