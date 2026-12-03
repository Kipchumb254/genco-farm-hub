import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { api } from "../api/client";
import { formatNairobiTime } from "../lib/nairobi-time";
import { themedStyles, useTheme } from "./theme";

type HistoryRow = {
  id: number;
  farmer_name: string;
  farmer_gender: string;
  animal_type: string;
  date: string;
  submitted_at: string | null;
  goats: { live?: unknown; carcass?: unknown; price?: unknown }[];
  total_price: string | null;
};

const priceFormat = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
});

function amount(value: unknown, currency = false) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim()))
    return "—";
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? currency
      ? priceFormat.format(parsed)
      : String(parsed)
    : "—";
}

export function OfftakeHistory({ programmeId }: { programmeId: number }) {
  const { mode, styles } = useTheme();
  const ui = themes[mode];
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (cursor: string | null = null, signal?: AbortSignal) => {
      setBusy(true);
      setError("");
      try {
        const page = await api<{ results: HistoryRow[]; next: string | null }>(
          `/api/v1/offtakes/?programme=${programmeId}${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`,
          { signal },
        );
        if (signal?.aborted) return;
        setRows((current) =>
          cursor ? [...current, ...page.results] : page.results,
        );
        setNext(
          page.next ? new URL(page.next).searchParams.get("cursor") : null,
        );
      } catch {
        if (!signal?.aborted) setError("Could not load submitted offtakes.");
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [programmeId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(null, controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <View style={ui.list}>
      <Text accessibilityRole="header" style={ui.heading}>
        Offtake Previews
      </Text>
      <Text style={ui.notice}>
        Offtakes are available here for two days after submission. If you have
        any issues, please contact the administration.
      </Text>
      {rows.map((record) => {
        const animals = Array.isArray(record.goats) ? record.goats : [];
        const submitted = record.submitted_at
          ? new Date(record.submitted_at)
          : null;
        const gender = record.farmer_gender?.trim().toLocaleUpperCase();
        const genderLabel =
          gender === "M" ? "MALE" : gender === "F" ? "FEMALE" : gender;
        return (
          <View key={record.id} style={ui.record}>
            <Text accessibilityRole="header" style={ui.name}>
              {record.farmer_name.toLocaleUpperCase()}
              {genderLabel ? ` - ${genderLabel}` : ""}
            </Text>
            <Text style={ui.meta}>
              {submitted && !Number.isNaN(submitted.getTime())
                ? formatNairobiTime(submitted)
                : record.date}
              {record.animal_type ? ` · ${record.animal_type}` : ""}
            </Text>
            <View style={[ui.row, ui.tableHeader]}>
              {["Animal", "Live (kg)", "Carcass (kg)", "Price"].map((label) => (
                <Text key={label} style={ui.cell}>
                  {label}
                </Text>
              ))}
            </View>
            {animals.map((animal, index) => (
              <View key={index} style={ui.row}>
                <Text style={ui.cell}>{index + 1}</Text>
                <Text style={ui.cell}>{amount(animal?.live)}</Text>
                <Text style={ui.cell}>{amount(animal?.carcass)}</Text>
                <Text style={ui.cell}>{amount(animal?.price, true)}</Text>
              </View>
            ))}
            <Text style={ui.total}>
              Total animals {animals.length} · Total price{" "}
              {amount(record.total_price, true)}
            </Text>
          </View>
        );
      })}
      {busy && <Text style={ui.meta}>Loading submitted offtakes…</Text>}
      {!busy && !rows.length && !error && (
        <Text style={ui.meta}>No submitted offtakes yet.</Text>
      )}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {!busy && (next || error) && (
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => void load(next)}
        >
          <Text style={styles.buttonLabel}>
            {error ? "Try again" : "Load more"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const themes = themedStyles((colors) =>
  StyleSheet.create({
    list: { gap: 10 },
    notice: {
      backgroundColor: colors.tint,
      borderRadius: 8,
      padding: 10,
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 12,
      lineHeight: 17,
    },
    heading: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
    },
    record: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: 10,
      gap: 4,
    },
    name: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 13 },
    meta: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 11,
    },
    row: {
      flexDirection: "row",
      gap: 3,
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    tableHeader: { backgroundColor: colors.tint, borderRadius: 5 },
    cell: {
      flex: 1,
      minWidth: 0,
      textAlign: "center",
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 11,
    },
    total: {
      color: colors.accent,
      fontFamily: "Inter_600SemiBold",
      fontSize: 11,
      paddingVertical: 5,
    },
  }),
);
