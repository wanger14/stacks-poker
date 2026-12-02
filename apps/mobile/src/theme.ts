export const colors = {
  bg: "#0B0D10",
  card: "#15191F",
  cardAlt: "#1C222A",
  border: "#262E38",
  text: "#F2F4F7",
  muted: "#8B95A3",
  accent: "#3DDC97",
  green: "#3DDC97",
  yellow: "#F5C451",
  red: "#FF6B6B",
  blue: "#5AB0FF",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 14, lg: 22 };

export type StateColor = "green" | "yellow" | "red";
/** Colour is always paired with an icon + text for colour-blind users. */
export const stateStyle: Record<StateColor, { color: string; icon: "arrow-up-circle" | "remove-circle" | "arrow-down-circle" }> = {
  green: { color: colors.green, icon: "arrow-up-circle" },
  yellow: { color: colors.yellow, icon: "remove-circle" },
  red: { color: colors.red, icon: "arrow-down-circle" },
};
