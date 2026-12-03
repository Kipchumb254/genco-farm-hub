import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { useState } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { today } from "../lib/local-date";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { EntryInput } from "./entry-input";
import { registrationContext, type FieldSettings } from "./field-settings";
import { themedStyles, useTheme } from "./theme";

const attendance = [
  ["male_farmers", "Male farmers"],
  ["female_farmers", "Female farmers"],
  ["youth_farmers", "Youth farmers"],
  ["adult_farmers", "Adult farmers"],
] as const;

function emptyTraining() {
  const date = today();
  return {
    topic: "",
    start: date,
    end: date,
    male_farmers: "",
    female_farmers: "",
    youth_farmers: "",
    adult_farmers: "",
  };
}

export function TrainingForm({
  profile,
  context,
  onSaved,
}: {
  profile: Profile;
  context: FieldSettings;
  onSaved: () => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [form, setForm] = useState(emptyTraining);
  const [calendar, setCalendar] = useState<"start" | "end" | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<"synced" | "queued" | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const total = Number(form.male_farmers) + Number(form.female_farmers);
  const ageTotal = Number(form.youth_farmers) + Number(form.adult_farmers);

  function change(field: keyof typeof form, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }));
    setError("");
  }

  function dateField(key: "start" | "end", label: string) {
    const options = {
      mode: "date" as const,
      value: new Date(form[key] + "T12:00:00"),
      onValueChange: (_event: unknown, value: Date) =>
        change(key, today(value)),
    };
    return (
      <View style={ui.field}>
        <Text style={styles.label}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label + ", " + form[key]}
          style={[styles.input, ui.date]}
          onPress={() => {
            Keyboard.dismiss();
            if (Platform.OS === "android") DateTimePickerAndroid.open(options);
            else setCalendar((previous) => (previous === key ? null : key));
          }}
        >
          <Text style={styles.label}>{form[key]}</Text>
          <MaterialCommunityIcons
            name="calendar-blank-outline"
            size={20}
            color={colors.accent}
          />
        </Pressable>
        {Platform.OS === "ios" && calendar === key && (
          <DateTimePicker {...options} display="spinner" />
        )}
      </View>
    );
  }

  function countField([key, label]: (typeof attendance)[number]) {
    return (
      <View key={key} style={ui.field}>
        <EntryInput
          label={label}
          placeholder="0"
          keyboardType="number-pad"
          maxLength={6}
          value={form[key]}
          onChange={(value) => change(key, value.replace(/[^0-9]/g, ""))}
        />
      </View>
    );
  }

  async function save() {
    if (saving) return;
    if (!form.topic.trim()) return setError("Enter the topic discussed.");
    if (form.end < form.start)
      return setError("Select an end date on or after the start date.");
    if (attendance.some(([key]) => form[key] === ""))
      return setError("Enter each attendance count. Use 0 where applicable.");
    if (!total || total !== ageTotal)
      return setError(
        "Gender and age breakdowns must add up to the same positive total.",
      );
    setSaving(true);
    setError("");
    Keyboard.dismiss();
    try {
      const synced = await saveOperation(profile, "training.create", {
        field_context: { ...registrationContext(context), date: form.start },
        end_date: form.end,
        topic: form.topic.trim(),
        male_farmers: Number(form.male_farmers),
        female_farmers: Number(form.female_farmers),
        youth_farmers: Number(form.youth_farmers),
        adult_farmers: Number(form.adult_farmers),
      });
      setConfirmation(synced ? "synced" : "queued");
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the training.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (confirmation)
    return (
      <View style={[styles.card, ui.confirmation]}>
        <MaterialCommunityIcons
          name="check-circle"
          color={colors.accent}
          size={50}
        />
        <Text accessibilityRole="header" style={ui.cardTitle}>
          Training saved
        </Text>
        <Text style={styles.body}>
          {confirmation === "synced" ? "Synced" : "Queued for sync"}
        </Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            setForm(emptyTraining());
            setCalendar(null);
            setConfirmation(null);
            onSaved();
          }}
        >
          <Text style={styles.buttonLabel}>Record another training</Text>
        </Pressable>
      </View>
    );

  return (
    <>
      <View style={styles.card}>
        <View style={ui.heading}>
          <MaterialCommunityIcons
            name="school-outline"
            size={23}
            color={colors.accent}
          />
          <Text accessibilityRole="header" style={ui.cardTitle}>
            Training details
          </Text>
        </View>
        <EntryInput
          label="Topic discussed"
          placeholder="Enter the training topic"
          value={form.topic}
          onChange={(value) => change("topic", value)}
          maxLength={250}
          multiline
          style={[styles.input, ui.topic]}
        />
        <View style={ui.row}>
          {dateField("start", "Start date")}
          {dateField("end", "End date")}
        </View>
      </View>
      <View style={styles.card}>
        <View style={ui.heading}>
          <MaterialCommunityIcons
            name="account-group-outline"
            size={23}
            color={colors.accent}
          />
          <Text accessibilityRole="header" style={ui.cardTitle}>
            Farmer attendance
          </Text>
        </View>
        <Text style={styles.body}>
          Count the same attendees by gender and by age.
        </Text>
        <View style={ui.row}>{attendance.slice(0, 2).map(countField)}</View>
        <View style={ui.row}>{attendance.slice(2).map(countField)}</View>
        <View style={ui.total}>
          <Text style={styles.label}>Total farmers</Text>
          <Text style={ui.count}>{total}</Text>
        </View>
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={saving}
        onPress={() => void save()}
        style={styles.button}
      >
        <Text style={styles.buttonLabel}>
          {saving ? "Saving training" : "Save training"}
        </Text>
      </Pressable>
    </>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    heading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      marginBottom: 4,
    },
    cardTitle: { color: colors.ink, fontSize: 17, fontWeight: "800" },
    field: { flex: 1, minWidth: 0, gap: 6 },
    row: { flexDirection: "row", gap: 10 },
    date: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 4,
      paddingHorizontal: 10,
    },
    topic: { minHeight: 70, textAlignVertical: "top" },
    total: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      backgroundColor: colors.tint,
      borderRadius: 12,
      padding: 12,
    },
    count: { fontSize: 22, color: colors.accent, fontWeight: "800" },
    confirmation: { alignItems: "center", padding: 24, gap: 14 },
  }),
);
