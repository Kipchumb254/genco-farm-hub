import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { auth, lockSession } from "../store/auth";
import { EntryInput } from "./entry-input";
import { useTheme } from "./theme";

export const emptyPin = { current: "", next: "", confirm: "" };
export type PinDraft = typeof emptyPin;

export function AccountSecuritySettings({
  value,
  onChange,
  busy,
}: {
  value: PinDraft;
  onChange: (value: PinDraft) => void;
  busy: boolean;
}) {
  const { colors, styles } = useTheme();
  const pinEnabled = auth((state) => state.pinEnabled);
  const biometricEnabled = auth((state) => state.biometricsEnabled);
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState<
    Partial<Record<keyof PinDraft, boolean>>
  >({});

  function field(key: keyof PinDraft, label: string) {
    const shown = !!visible[key];
    return (
      <View style={ui.row}>
        <View style={ui.field}>
          <EntryInput
            label={label}
            value={value[key]}
            keyboardType="number-pad"
            maxLength={4}
            onChange={(input) =>
              onChange({ ...value, [key]: input.replace(/[^0-9]/g, "") })
            }
            secureTextEntry={!shown}
            editable={!busy}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={(shown ? "Hide " : "Show ") + label.toLowerCase()}
          style={ui.eye}
          disabled={busy}
          onPress={() => setVisible({ ...visible, [key]: !shown })}
        >
          <Ionicons
            name={shown ? "eye-off-outline" : "eye-outline"}
            size={22}
            color={colors.accent}
          />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.settingsSection}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        disabled={busy}
        style={styles.row}
        onPress={() => {
          if (open) onChange(emptyPin);
          setVisible({});
          setOpen(!open);
        }}
      >
        <View style={ui.field}>
          <Text style={styles.label}>
            {pinEnabled ? "Change your PIN" : "Set your PIN"}
          </Text>
          <Text style={styles.body}>
            Unlock the app offline with a four-digit PIN.
          </Text>
        </View>
        <Ionicons name="key-outline" size={22} color={colors.accent} />
      </Pressable>
      {open && (
        <>
          {pinEnabled && field("current", "Current PIN")}
          {field("next", "New PIN")}
          {field("confirm", "Confirm PIN")}
        </>
      )}
      {(pinEnabled || biometricEnabled) && !open && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={ui.lock}
          onPress={lockSession}
        >
          <Text style={styles.label}>Lock app</Text>
        </Pressable>
      )}
    </View>
  );
}

const ui = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  field: { flex: 1, gap: 4 },
  eye: {
    width: 44,
    height: 49,
    justifyContent: "center",
    alignItems: "center",
  },
  lock: { minHeight: 44, justifyContent: "center" },
});
