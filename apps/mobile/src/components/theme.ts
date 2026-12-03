import { StyleSheet } from "react-native";
import { create } from "zustand";
import { getSetting, setSetting } from "../sync/storage";

const light = {
  surface: "#FFFFFF",
  tint: "#EAF4EC",
  soft: "#F3F7F3",
  onAccent: "#FFFFFF",
  background: "#F5F6F0",
  ink: "#14261D",
  muted: "#40584B",
  accent: "#236045",
  border: "#CCD7CC",
  error: "#9B2525",
};

const dark: typeof light = {
  background: "#101915",
  surface: "#192720",
  soft: "#16221C",
  tint: "#263F32",
  onAccent: "#101B15",
  ink: "#F0F7F1",
  muted: "#B7CFC0",
  accent: "#8ED9AD",
  border: "#365042",
  error: "#FFA6A6",
};
export type Palette = typeof light;
type ThemeMode = "light" | "dark";
const modeStore = create<{ mode: ThemeMode }>(() => ({ mode: "light" }));

export async function loadTheme() {
  if ((await getSetting("app-theme")) === "dark")
    modeStore.setState({ mode: "dark" });
}

export async function changeTheme(mode: ThemeMode) {
  await setSetting("app-theme", mode);
  modeStore.setState({ mode });
}

export function themedStyles<T>(build: (colors: Palette) => T) {
  return { light: build(light), dark: build(dark) };
}

export function useTheme() {
  const mode = modeStore((state) => state.mode);
  return { mode, colors: mode === "dark" ? dark : light, styles: shared[mode] };
}

const shared = themedStyles((colors) =>
  StyleSheet.create({
    screen: {
      flexGrow: 1,
      backgroundColor: colors.background,
      padding: 24,
      gap: 16,
    },
    title: { fontSize: 34, fontWeight: "700", color: colors.ink },
    body: { fontSize: 16, color: colors.muted },
    label: { fontSize: 15, fontWeight: "600", color: colors.ink },
    input: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      padding: 14,
      borderRadius: 10,
      color: colors.ink,
    },
    settingsSection: {
      backgroundColor: colors.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingVertical: 16,
      gap: 10,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 18,
      gap: 10,
    },
    button: {
      backgroundColor: colors.accent,
      padding: 15,
      borderRadius: 10,
      alignItems: "center",
    },
    buttonLabel: { color: colors.onAccent, fontSize: 16, fontWeight: "600" },
    error: { color: colors.error, fontSize: 15 },
    choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    selectedChip: { backgroundColor: colors.tint, borderColor: colors.accent },
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
  }),
);
