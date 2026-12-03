import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../api/client";
import { getSetting, setSetting } from "../sync/storage";
import { useTheme } from "./theme";

export type Pricing = {
  price_per_kg: string;
  carcass_ratio: string;
  updated_at: string;
};
export const settingsKey = "offtake-pricing";
export const pricingPath = "/api/v1/offtake-pricing/";
export function OfftakePrices() {
  const { colors, styles } = useTheme();
  const [hasPrices, setHasPrices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = useRef(false);
  const refreshStarted = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const cached = await getSetting(settingsKey);
        if (cached && !controller.signal.aborted && !refreshStarted.current)
          setHasPrices(true);
      } catch {
        // The server can still supply current pricing.
      }
      try {
        const current = await api<Pricing | null>(pricingPath, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted && !refreshStarted.current) {
          setHasPrices(!!current);
          await setSetting(
            settingsKey,
            current ? JSON.stringify(current) : null,
          );
        }
      } catch {
        // Cached prices remain available offline.
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function update() {
    if (action.current) return;
    action.current = true;
    refreshStarted.current = true;
    setBusy(true);
    setError("");
    try {
      const current = await api<Pricing | null>(pricingPath);
      setHasPrices(!!current);
      await setSetting(settingsKey, current ? JSON.stringify(current) : null);
    } catch {
      setError(
        "Could not refresh offtake prices. Check your connection and try again.",
      );
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.settingsSection}>
      <View style={styles.row}>
        <View style={ui.copy}>
          <Text accessibilityRole="header" style={styles.label}>
            Offtake Prices
          </Text>
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            {busy
              ? "Refreshing offtake prices..."
              : hasPrices
                ? "Offtake prices updated"
                : "No prices available."}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh offtake prices"
          style={[styles.button, ui.refresh]}
          disabled={busy}
          onPress={() => void update()}
        >
          <Ionicons name="refresh-outline" size={22} color={colors.onAccent} />
        </Pressable>
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const ui = StyleSheet.create({
  copy: { flex: 1, gap: 5 },
  refresh: {
    minWidth: 48,
    minHeight: 48,
    padding: 10,
    justifyContent: "center",
  },
});
