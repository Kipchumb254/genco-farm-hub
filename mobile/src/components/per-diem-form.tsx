import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import counties from "../data/kenya-geography.json";
import { api } from "../api/client";
import { today } from "../lib/local-date";
import { costInCents, tripDays, validOfficialPhone } from "../lib/per-diem";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { EntryInput } from "./entry-input";
import { registrationContext, type FieldSettings } from "./field-settings";
import { OptionPicker } from "./option-picker";
import { themedStyles, useTheme } from "./theme";

const blankTrip = {
  destination: "",
  start: "",
  end: "",
  purpose: "",
};
const blankCost = { id: 0, date: "", item: "", price: "" };
const countyOptions = Object.keys(counties).sort();
const money = new Intl.NumberFormat("en-KE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
type SubmittedRow = {
  id: number;
  date: string;
  end_date: string;
  origin: string;
  destination: string;
  purpose: string;
  total: string;
};
type SubmittedPage = { next: string | null; results: SubmittedRow[] };

const readableDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const displayDate = (value: string) => readableDate.format(new Date(value));

export function PerDiemForm({
  profile,
  context,
  onPageChange,
}: {
  profile: Profile;
  context: FieldSettings;
  onPageChange: () => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [trip, setTrip] = useState(blankTrip);
  const [costs, setCosts] = useState([blankCost]);
  const nextCostId = useRef(1);
  const [preview, setPreview] = useState(false);
  const [viewCurrent, setViewCurrent] = useState(false);
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [costDateId, setCostDateId] = useState<number | null>(null);
  const [calendar, setCalendar] = useState<"start" | "end" | null>(null);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<"synced" | "queued" | null>(
    null,
  );
  const [history, setHistory] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedRow[]>([]);
  const [more, setMore] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const days = useMemo(
    () => tripDays(trip.start, trip.end),
    [trip.start, trip.end],
  );
  const total = costs.reduce((sum, row) => sum + costInCents(row.price), 0);
  const origin = [context.county, context.subcounty, context.location].join(
    " | ",
  );
  const phone = profile.phone?.trim() ?? "";
  const phoneReady = validOfficialPhone(phone);

  function change(key: keyof typeof trip, value: string) {
    setTrip((current) => ({ ...current, [key]: value }));
    setError("");
  }

  function changeCost(
    id: number,
    key: "date" | "item" | "price",
    value: string,
  ) {
    setCosts((current) =>
      current.map((row) => (row.id === id ? { ...row, [key]: value } : row)),
    );
    setError("");
  }

  async function loadHistory(offset = 0) {
    setLoadingHistory(true);
    setHistoryError("");
    try {
      const page = await api<SubmittedPage>(
        "/api/v1/per-diem/?offset=" + offset,
      );
      setSubmitted((current) =>
        offset ? [...current, ...page.results] : page.results,
      );
      setMore(Boolean(page.next));
    } catch {
      setHistoryError(
        "Could not load submitted requisitions. Check your connection and try again.",
      );
    } finally {
      setLoadingHistory(false);
    }
  }

  function openHistory() {
    setHistory(true);
    setSubmitted([]);
    setMore(false);
    void loadHistory();
    onPageChange();
  }

  function dateField(key: "start" | "end", label: string) {
    const value = trip[key];
    const options = {
      minimumDate:
        key === "end" && trip.start
          ? new Date(trip.start + "T12:00:00")
          : undefined,
      maximumDate:
        key === "start" && trip.end
          ? new Date(trip.end + "T12:00:00")
          : undefined,
      mode: "date" as const,
      value: new Date(
        (value || (key === "end" && trip.start) || today()) + "T12:00:00",
      ),
      onValueChange: (_event: unknown, selected: Date) =>
        change(key, today(selected)),
    };
    return (
      <View style={ui.field}>
        <Text style={ui.small}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          style={[styles.input, ui.dateField]}
          onPress={() => {
            Keyboard.dismiss();
            if (Platform.OS === "android") DateTimePickerAndroid.open(options);
            else setCalendar((current) => (current === key ? null : key));
          }}
        >
          <Text style={[ui.small, !value && ui.placeholder]}>
            {value ? displayDate(value) : "Select date"}
          </Text>
          <MaterialCommunityIcons
            name="calendar-blank-outline"
            size={19}
            color={colors.accent}
          />
        </Pressable>
      </View>
    );
  }

  function validate() {
    if (!phoneReady)
      return "Ask your administrator to set your official transaction phone number.";
    if (!trip.destination) return "Select a destination county.";
    if (!days.length) return "Select a valid travel date range.";
    if (!trip.purpose.trim()) return "Enter the purpose of the trip.";
    for (const [index, row] of costs.entries()) {
      if (
        !days.includes(row.date || trip.start) ||
        !row.item.trim() ||
        !costInCents(row.price)
      )
        return `Enter a trip date, description, and price above zero for cost ${index + 1}.`;
    }
    return "";
  }

  function openPreview() {
    const issue = validate();
    setError(issue);
    if (issue) return;
    Keyboard.dismiss();
    setPreview(true);
    onPageChange();
  }

  async function save() {
    if (!preview || saving.current) return;
    const issue = validate();
    if (issue) return setError(issue);
    const { destination, purpose, start, end } = trip;
    const items = costs
      .map((row) => ({
        date: row.date || start,
        item: row.item.trim(),
        price: row.price.trim(),
      }))
      .sort((left, right) => left.date.localeCompare(right.date));
    saving.current = true;
    setBusy(true);
    setError("");
    Keyboard.dismiss();
    try {
      const synced = await saveOperation(profile, "per_diem.create", {
        field_context: { ...registrationContext(context), date: start },
        end_date: end,
        origin,
        destination: destination.trim(),
        purpose: purpose.trim(),
        items,
      });
      setConfirmation(synced ? "synced" : "queued");
      onPageChange();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save your requisition.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (history)
    return (
      <>
        <Pressable
          accessibilityRole="button"
          style={ui.secondary}
          onPress={() => {
            setHistory(false);
            onPageChange();
          }}
        >
          <Text style={ui.secondaryText}>
            {viewCurrent ? "Back to your requisition" : "Back to Per Diem"}
          </Text>
        </Pressable>
        <Text accessibilityRole="header" style={ui.heading}>
          Submitted Requisitions
        </Text>
        {submitted.map((row) => (
          <View key={row.id} style={styles.card}>
            <Text style={styles.label}>
              {row.origin} to {row.destination}
            </Text>
            <Text style={styles.body}>
              {displayDate(row.date)} to {displayDate(row.end_date)}
            </Text>
            <Text style={styles.body}>{row.purpose}</Text>
            <Text style={ui.secondaryText}>
              KES {money.format(Number(row.total))}
            </Text>
          </View>
        ))}
        {loadingHistory && (
          <Text accessibilityLiveRegion="polite" style={styles.body}>
            Loading requisitions...
          </Text>
        )}
        {!!historyError && <Text style={styles.error}>{historyError}</Text>}
        {!loadingHistory && !historyError && !submitted.length && (
          <Text style={styles.body}>You have no submitted requisitions.</Text>
        )}
        {!loadingHistory && (more || historyError) ? (
          <Pressable
            accessibilityRole="button"
            style={ui.secondary}
            onPress={() => void loadHistory(submitted.length)}
          >
            <Text style={ui.secondaryText}>
              {historyError ? "Try again" : "Load more"}
            </Text>
          </Pressable>
        ) : null}
      </>
    );

  if (confirmation && !viewCurrent)
    return (
      <View style={[styles.card, ui.confirmation]}>
        <MaterialCommunityIcons
          name="check-circle"
          size={48}
          color={colors.accent}
        />
        <Text accessibilityRole="header" style={ui.heading}>
          Per Diem requisition saved
        </Text>
        <Text style={styles.body}>
          {confirmation === "synced" ? "Submitted" : "Queued for sync"}
        </Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            setViewCurrent(true);
            onPageChange();
          }}
        >
          <Text style={styles.buttonLabel}>View your requisition</Text>
        </Pressable>
      </View>
    );

  if (preview || viewCurrent)
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={ui.heading}>
          {viewCurrent ? "Your requisition" : "Requisition preview"}
        </Text>
        {viewCurrent && (
          <Text style={ui.secondaryText}>
            {confirmation === "synced" ? "Submitted" : "Queued for sync"}
          </Text>
        )}
        <View style={[ui.summary, ui.row]}>
          <View style={ui.field}>
            <Text style={ui.small}>Applicant name</Text>
            <Text style={ui.secondaryText}>{profile.name}</Text>
          </View>
          <View style={ui.field}>
            <Text style={ui.small}>Phone number</Text>
            <Text style={ui.secondaryText}>{phone}</Text>
          </View>
        </View>
        <View style={ui.summary}>
          <Text style={ui.small}>Travelling from</Text>
          <Text style={ui.secondaryText}>{origin}</Text>
          <Text style={ui.small}>Travelling to</Text>
          <Text style={ui.secondaryText}>{trip.destination}</Text>
          <Text style={ui.small}>
            {displayDate(trip.start)} to {displayDate(trip.end)} | {days.length}{" "}
            {days.length === 1 ? "day" : "days"}
          </Text>
        </View>
        <Text style={ui.secondaryText}>Purpose</Text>
        <Text style={ui.small}>{trip.purpose.trim()}</Text>
        <Text style={ui.secondaryText}>Cost breakdown</Text>
        {[...costs]
          .sort((left, right) =>
            (left.date || trip.start).localeCompare(right.date || trip.start),
          )
          .map((row) => (
            <View key={row.id} style={[ui.row, ui.costRow]}>
              <View style={ui.field}>
                <Text style={ui.small}>
                  {displayDate(row.date || trip.start)}
                </Text>
                <Text style={ui.secondaryText}>{row.item.trim()}</Text>
              </View>
              <Text style={ui.small}>
                KES {money.format(costInCents(row.price) / 100)}
              </Text>
            </View>
          ))}
        <View style={ui.total}>
          <Text style={ui.small}>Total amount</Text>
          <Text style={ui.secondaryText}>KES {money.format(total / 100)}</Text>
        </View>
        {!!error && (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        )}
        {viewCurrent ? (
          <>
            <Pressable
              accessibilityRole="button"
              style={styles.button}
              onPress={() => {
                setCosts([blankCost]);
                setTrip(blankTrip);
                setCalendar(null);
                setPreview(false);
                setViewCurrent(false);
                setConfirmation(null);
                setError("");
                onPageChange();
              }}
            >
              <Text style={styles.buttonLabel}>Start another requisition</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={ui.secondary}
              onPress={openHistory}
            >
              <Text style={ui.secondaryText}>View submitted requisitions</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              accessibilityRole="button"
              style={styles.button}
              disabled={busy}
              onPress={() => void save()}
            >
              <Text style={styles.buttonLabel}>
                {busy ? "Submitting..." : "Submit requisition"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={ui.secondary}
              disabled={busy}
              onPress={() => {
                setError("");
                setPreview(false);
                onPageChange();
              }}
            >
              <Text style={ui.secondaryText}>Back to edit</Text>
            </Pressable>
          </>
        )}
      </View>
    );

  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={ui.secondary}
        onPress={openHistory}
        disabled={busy}
      >
        <MaterialCommunityIcons
          name="clipboard-text-outline"
          size={21}
          color={colors.accent}
        />
        <Text style={ui.secondaryText}>View Submitted Requisitions</Text>
      </Pressable>
      <Text accessibilityRole="header" style={ui.heading}>
        Per Diem Requisition
      </Text>
      <View style={styles.card}>
        <View style={ui.summary}>
          <Text style={ui.small}>Travelling from</Text>
          <Text style={ui.secondaryText}>{origin}</Text>
        </View>
        <Text style={ui.small}>Travelling to</Text>
        <Pressable
          accessibilityRole="button"
          style={[styles.input, ui.dateField]}
          onPress={() => setDestinationOpen(true)}
        >
          <Text style={ui.small}>{trip.destination || "Select county"}</Text>
          <MaterialCommunityIcons
            name="chevron-down"
            size={19}
            color={colors.accent}
          />
        </Pressable>
        <View style={ui.row}>
          {dateField("start", "From date")}
          {dateField("end", "To date")}
        </View>
        {Platform.OS === "ios" && calendar && (
          <DateTimePicker
            mode="date"
            display="spinner"
            minimumDate={
              calendar === "end" && trip.start
                ? new Date(trip.start + "T12:00:00")
                : undefined
            }
            maximumDate={
              calendar === "start" && trip.end
                ? new Date(trip.end + "T12:00:00")
                : undefined
            }
            value={new Date((trip[calendar] || today()) + "T12:00:00")}
            onValueChange={(_event, date) => change(calendar, today(date))}
          />
        )}
        {days.length > 0 && (
          <Text style={styles.body}>
            {days.length} {days.length === 1 ? "day" : "days"}
          </Text>
        )}
        <View style={ui.row}>
          <View style={ui.field}>
            <EntryInput
              label="Trip purpose"
              labelStyle={ui.small}
              placeholder="Describe the purpose"
              maxLength={1000}
              value={trip.purpose}
              multiline
              scrollEnabled
              style={[styles.input, ui.purpose]}
              onChange={(value) => change("purpose", value)}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View full trip purpose"
            style={ui.iconButton}
            disabled={!trip.purpose.trim()}
            onPress={() => {
              Keyboard.dismiss();
              Alert.alert("Trip purpose", trip.purpose.trim());
            }}
          >
            <MaterialCommunityIcons
              name="eye-outline"
              size={19}
              color={trip.purpose.trim() ? colors.accent : colors.muted}
            />
          </Pressable>
        </View>
        <View style={ui.costRow}>
          <Text accessibilityRole="header" style={ui.heading}>
            Cost breakdown
          </Text>
          <View style={[ui.row, ui.actionRow]}>
            <Pressable
              accessibilityRole="button"
              onPress={openPreview}
              style={[styles.button, ui.previewButton]}
            >
              <MaterialCommunityIcons
                name="clipboard-check-outline"
                size={17}
                color="#FFFFFF"
              />
              <Text style={[styles.buttonLabel, ui.previewLabel]}>
                Preview your requisition
              </Text>
            </Pressable>
            <Text style={ui.secondaryText}>
              KES {money.format(total / 100)}
            </Text>
          </View>
          {!!error && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
        {days.length > 0 &&
          costs.map((row) => (
            <View key={row.id} style={ui.costRow}>
              <View style={ui.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cost date"
                  style={[styles.input, ui.dateField, ui.field]}
                  onPress={() => setCostDateId(row.id)}
                >
                  <Text style={ui.small}>
                    {days.includes(row.date || trip.start)
                      ? displayDate(row.date || trip.start)
                      : "Select a new cost date"}
                  </Text>
                  <MaterialCommunityIcons
                    name="calendar-blank-outline"
                    size={17}
                    color={colors.accent}
                  />
                </Pressable>
              </View>
              <View style={ui.row}>
                <View style={ui.item}>
                  <EntryInput
                    label="Description"
                    labelStyle={ui.small}
                    placeholder="e.g. Transport"
                    maxLength={200}
                    value={row.item}
                    onChange={(value) => changeCost(row.id, "item", value)}
                  />
                </View>
                <View style={ui.field}>
                  <EntryInput
                    label="Price (KES)"
                    labelStyle={ui.small}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    maxLength={12}
                    value={row.price}
                    onChange={(value) => changeCost(row.id, "price", value)}
                  />
                </View>
              </View>
              {costs.length > 1 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Remove cost"
                  style={ui.removeCost}
                  onPress={() =>
                    setCosts((current) =>
                      current.filter((cost) => cost.id !== row.id),
                    )
                  }
                >
                  <Text style={ui.secondaryText}>Remove cost</Text>
                </Pressable>
              )}
            </View>
          ))}
        <Pressable
          accessibilityRole="button"
          style={ui.secondary}
          onPress={() => {
            if (!days.length)
              return setError("Select your travel dates first.");
            const id = nextCostId.current++;
            setCosts((current) => [
              ...current,
              {
                ...blankCost,
                id,
                date:
                  days.find(
                    (day) =>
                      !current.some((row) => (row.date || trip.start) === day),
                  ) || trip.start,
              },
            ]);
            setError("");
          }}
        >
          <MaterialCommunityIcons name="plus" size={18} color={colors.accent} />
          <Text style={ui.secondaryText}>Add cost</Text>
        </Pressable>
      </View>
      {destinationOpen && (
        <OptionPicker
          label="Destination county"
          options={countyOptions}
          value={trip.destination}
          onClose={() => setDestinationOpen(false)}
          onSelect={(value) => {
            change("destination", value);
            setDestinationOpen(false);
          }}
        />
      )}
      {costDateId !== null && (
        <OptionPicker
          label="Cost date"
          options={days}
          value={costs.find((row) => row.id === costDateId)?.date || trip.start}
          onClose={() => setCostDateId(null)}
          onSelect={(value) => {
            if (days.includes(value)) changeCost(costDateId, "date", value);
            setCostDateId(null);
          }}
        />
      )}
    </>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    heading: {
      fontSize: 18,
      fontFamily: "Montserrat_700Bold",
      color: colors.ink,
    },
    field: { flex: 1, minWidth: 0, gap: 6 },
    item: { flex: 1.5, minWidth: 0 },
    row: { flexDirection: "row", gap: 10 },
    dateField: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      justifyContent: "space-between",
      gap: 5,
      paddingHorizontal: 10,
    },
    placeholder: { color: colors.muted },
    small: { color: colors.ink, fontSize: 14, fontFamily: "Inter_400Regular" },
    summary: {
      backgroundColor: colors.tint,
      borderRadius: 10,
      padding: 12,
      gap: 5,
    },
    iconButton: {
      minWidth: 34,
      minHeight: 44,
      alignSelf: "flex-end",
      justifyContent: "center",
      alignItems: "center",
    },
    purpose: {
      height: 48,
      minHeight: 0,
      paddingVertical: 6,
      textAlignVertical: "top",
      fontSize: 14,
    },
    removeCost: {
      alignSelf: "flex-end",
      paddingVertical: 8,
      paddingHorizontal: 6,
    },
    actionRow: {
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
    },
    previewButton: {
      flexDirection: "row",
      gap: 6,
      minHeight: 40,
      paddingVertical: 7,
      paddingHorizontal: 12,
    },
    previewLabel: { fontSize: 14 },
    secondary: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 8,
      minHeight: 46,
      padding: 10,
      borderRadius: 12,
      backgroundColor: colors.tint,
      borderColor: "#CAE5D1",
      borderWidth: 1,
    },
    secondaryText: {
      fontSize: 14,
      fontFamily: "Inter_600SemiBold",
      color: colors.accent,
    },
    costRow: {
      gap: 8,
      borderTopWidth: 1,
      borderColor: colors.border,
      paddingVertical: 10,
    },
    total: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      backgroundColor: colors.tint,
      borderRadius: 10,
      padding: 12,
      gap: 8,
    },
    confirmation: { alignItems: "center", padding: 22, gap: 12 },
  }),
);
