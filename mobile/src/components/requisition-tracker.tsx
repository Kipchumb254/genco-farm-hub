import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api } from "../api/client";
import { themedStyles, useTheme } from "./theme";

const steps = ["Submitted", "Approved", "Authorized", "Completed"] as const;
const stages = {
  submitted: { index: 0, text: "Waiting for Project Officer approval" },
  approved: {
    index: 1,
    text: "Approved by the Project Officer. Waiting for HR authorization.",
  },
  authorized: { index: 2, text: "Authorized by HR. Waiting for payment." },
  completed: { index: 3, text: "Payment marked as completed" },
};

type RecordRow = {
  id: number;
  date: string;
  purpose: string;
  request_amount: string;
  request_kind: "per_diem" | "fuel";
  status: keyof typeof stages;
};
type Page = { next: string | null; results: RecordRow[] };

const currency = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
});
const dateFormat = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function RequisitionTracker() {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (offset: number, signal?: AbortSignal) => {
    setBusy(true);
    setError("");
    try {
      const page = await api<Page>("/api/v1/requisitions/?offset=" + offset, {
        signal,
      });
      if (signal?.aborted) return;
      setRecords((previous) =>
        offset ? [...previous, ...page.results] : page.results,
      );
      setMore(Boolean(page.next));
    } catch {
      if (!signal?.aborted)
        setError(
          "Could not load your requisitions. Check your connection and try again.",
        );
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={ui.refresh}
        onPress={() => void load(0)}
      >
        <MaterialCommunityIcons
          name="refresh"
          size={21}
          color={colors.accent}
        />
        <Text style={ui.refreshText}>Refresh status</Text>
      </Pressable>
      {records.map((record) => {
        const stage = stages[record.status];
        return (
          <View key={record.request_kind + record.id} style={styles.card}>
            <View style={ui.summary}>
              <View style={ui.titleArea}>
                <Text style={ui.title}>
                  {record.request_kind === "per_diem"
                    ? "Per Diem"
                    : "Fuel and Services"}
                </Text>
                <Text style={ui.date}>
                  {dateFormat.format(new Date(record.date))}
                </Text>
              </View>
              <Text style={ui.amount}>
                {currency.format(Number(record.request_amount))}
              </Text>
            </View>
            <Text style={styles.body}>{record.purpose}</Text>
            <View style={ui.timeline}>
              {steps.map((label, index) => {
                const reached = index <= stage.index;
                return (
                  <View key={label} style={ui.step}>
                    <View style={[ui.dot, reached && ui.reached]}>
                      <MaterialCommunityIcons
                        name={
                          index < stage.index || stage.index === 3
                            ? "check"
                            : "circle-small"
                        }
                        color={reached ? colors.onAccent : colors.muted}
                        size={15}
                      />
                    </View>
                    <Text
                      style={[
                        ui.stepLabel,
                        stage.index === index && ui.currentLabel,
                      ]}
                    >
                      {label}
                    </Text>
                  </View>
                );
              })}
            </View>
            <Text style={ui.explanation}>{stage.text}</Text>
          </View>
        );
      })}
      {busy && (
        <ActivityIndicator
          accessibilityLabel="Loading requisitions"
          color={colors.accent}
        />
      )}
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      {!busy && !error && records.length === 0 && (
        <View style={styles.card}>
          <Text style={styles.label}>No submitted requisitions yet</Text>
        </View>
      )}
      {!busy && !error && more && (
        <Pressable
          accessibilityRole="button"
          style={ui.refresh}
          onPress={() => void load(records.length)}
        >
          <Text style={ui.refreshText}>Load more</Text>
        </Pressable>
      )}
    </>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    refresh: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: 46,
      borderRadius: 12,
      backgroundColor: colors.tint,
      padding: 8,
    },
    refreshText: { fontWeight: "700", color: colors.accent },
    summary: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    titleArea: { flex: 1, gap: 3 },
    title: { fontSize: 17, color: colors.ink, fontWeight: "800" },
    date: { fontSize: 13, color: colors.muted },
    amount: { fontSize: 15, fontWeight: "800", color: colors.accent },
    timeline: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 3,
      paddingTop: 8,
    },
    step: { flex: 1, alignItems: "center", gap: 5 },
    dot: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.tint,
    },
    reached: { backgroundColor: colors.accent },
    stepLabel: { fontSize: 10, color: colors.muted, textAlign: "center" },
    currentLabel: { color: colors.accent, fontWeight: "800" },
    explanation: { marginTop: 4, fontSize: 13, color: colors.muted },
  }),
);
