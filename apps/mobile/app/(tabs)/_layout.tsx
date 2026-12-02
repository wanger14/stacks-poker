import { Ionicons } from "@expo/vector-icons";
import { Link, Tabs } from "expo-router";
import { Pressable, type ColorValue } from "react-native";
import { colors } from "../../src/theme";

const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
        headerRight: () => (
          <Link href="/profile" asChild>
            <Pressable accessibilityRole="button" accessibilityLabel="Profile and settings" hitSlop={12} style={{ marginRight: 16 }}>
              <Ionicons name="person-circle-outline" size={28} color={colors.text} />
            </Pressable>
          </Link>
        ),
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("pulse") }} />
      <Tabs.Screen name="rooms" options={{ title: "Rooms", tabBarIcon: icon("people") }} />
      <Tabs.Screen name="live" options={{ title: "Live", tabBarIcon: icon("radio-button-on") }} />
      <Tabs.Screen name="leaderboards" options={{ title: "Leaderboards", tabBarIcon: icon("trophy") }} />
      <Tabs.Screen name="learn" options={{ title: "Learn", tabBarIcon: icon("school") }} />
    </Tabs>
  );
}
