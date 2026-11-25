import { StyleSheet } from "react-native";

export const colors = {
  background: "#F5F6F0",
  ink: "#14261D",
  muted: "#40584B",
  accent: "#236045",
  border: "#CCD7CC",
  error: "#9B2525",
};

export const styles = StyleSheet.create({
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
    backgroundColor: "white",
    borderColor: colors.border,
    borderWidth: 1,
    padding: 14,
    borderRadius: 10,
    color: colors.ink,
  },
  card: {
    backgroundColor: "white",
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
  buttonLabel: { color: "white", fontSize: 16, fontWeight: "600" },
  error: { color: colors.error, fontSize: 15 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
});
