import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { formatFarmerName } from "../lib/farmer-name";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import type { EditableFodderFarmer } from "../sync/types";
import { EntryInput } from "./entry-input";
import {
  fieldSettingsDraft,
  GeographyFields,
  officialFieldSettings,
  registrationContext,
  type FieldSettings,
} from "./field-settings";
import { OptionPicker } from "./option-picker";
import { themedStyles, useTheme } from "./theme";

export function FodderFarmerUpdate({
  farmer,
  profile,
  context,
  onUpdated,
}: {
  farmer: EditableFodderFarmer;
  profile: Profile;
  context: FieldSettings;
  onUpdated: (synced: boolean) => void;
}) {
  const { styles, colors, mode } = useTheme();
  const ui = editStyles[mode];
  const gender = farmer.gender.trim();
  const initial = {
    name: farmer.name,
    gender:
      (
        {
          m: "Male",
          male: "Male",
          f: "Female",
          female: "Female",
          other: "Other",
        } as Record<string, string>
      )[gender.toLowerCase()] ?? gender,
    national_id: farmer.national_id,
    phone: farmer.phone,
    age: farmer.fodder.age ?? "",
  };
  const [form, setForm] = useState(initial);
  const savedAddress = fieldSettingsDraft({ ...context, ...farmer.fodder }, true);
  const [address, setAddress] = useState(savedAddress);
  const [genderOpen, setGenderOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function change(key: keyof typeof initial, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  }

  async function submit() {
    if (saving) return;
    const updates: Record<string, unknown> = {};
    for (const key of ["name", "gender", "national_id", "phone"] as const) {
      const text = form[key].trim();
      if (text === initial[key].trim()) continue;
      if (key === "national_id" && !/^\d{4,10}$/.test(text)) {
        setError("Enter a valid replacement national ID.");
        return;
      }
      updates[key] = key === "name" ? formatFarmerName(text) : text;
    }
    if (form.age.trim() !== initial.age.trim()) {
      const age = form.age.trim();
      if (!/^\d{1,3}$/.test(age) || Number(age) > 130) {
        setError("Enter a valid age.");
        return;
      }
      updates.age = Number(age);
    }
    if ((["subcounty", "ward", "location"] as const).some(
      (key) => address[key] !== savedAddress[key],
    )) {
      const valid = officialFieldSettings(address);
      if (!valid) {
        setError("Select a valid subcounty, ward, and location.");
        return;
      }
      const { subcounty, ward, location } = valid;
      updates.geography = { subcounty, ward, location };
    }
    if (!Object.keys(updates).length) {
      setError("Change a farmer detail before submitting.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const synced = await saveOperation(profile, "fodder.update", {
        farmer_id: farmer.id,
        fodder_group_id: farmer.fodder.id,
        farmer_updated_at: farmer.updated_at,
        fodder_updated_at: farmer.fodder.updated_at,
        field_context: registrationContext(context),
        ...updates,
      });
      onUpdated(synced);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not submit the update.",
      );
    } finally {
      setSaving(false);
    }
  }

  function field(
    key: Exclude<keyof typeof initial, "gender">,
    label: string,
    keyboardType:
      | "default"
      | "numeric"
      | "decimal-pad"
      | "phone-pad" = "default",
  ) {
    return (
      <View style={ui.column}>
        <EntryInput
          label={label}
          labelStyle={ui.label}
          value={form[key]}
          editable={!saving}
          keyboardType={keyboardType}
          style={[styles.input, ui.value]}
          onChange={(value) => change(key, value)}
        />
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={ui.heading}>
        <MaterialCommunityIcons
          name="sprout-outline"
          size={22}
          color={colors.accent}
        />
        <Text accessibilityRole="header" style={ui.title}>
          Update fodder farmer
        </Text>
      </View>
      <View style={ui.grid}>
        {field("name", "Full name")}
        <View style={ui.column}>
          <Text style={ui.label}>Gender</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Gender, ${form.gender || "select gender"}`}
            disabled={saving}
            style={[styles.input, ui.heading]}
            onPress={() => setGenderOpen(true)}
          >
            <Text style={[ui.value, ui.genderValue]}>
              {form.gender || "Select gender"}
            </Text>
            <MaterialCommunityIcons
              name="chevron-down"
              size={18}
              color={colors.accent}
            />
          </Pressable>
        </View>
        {field(
          "national_id",
          farmer.id_is_generated && form.national_id === farmer.national_id
            ? "Genco ID"
            : "National ID",
          "numeric",
        )}
        {field("phone", "Phone number", "phone-pad")}
        {field("age", "Age", "numeric")}
      </View>
      <GeographyFields
        value={address}
        onChange={(next) => {
          setAddress(next);
          setError("");
        }}
        cards
        fixedCounty
        locked={saving}
        showSavedValues
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={saving}
        style={styles.button}
        onPress={() => void submit()}
      >
        <Text style={styles.buttonLabel}>
          {saving ? "Submitting changes" : "Submit for admin approval"}
        </Text>
      </Pressable>
      {genderOpen && (
        <OptionPicker
          compact
          label="Gender"
          options={["Female", "Male", "Other"]}
          value={form.gender}
          onClose={() => setGenderOpen(false)}
          onSelect={(value) => {
            change("gender", value);
            setGenderOpen(false);
          }}
        />
      )}
    </View>
  );
}

const editStyles = themedStyles((colors) =>
  StyleSheet.create({
    heading: { flexDirection: "row", alignItems: "center", gap: 7 },
    title: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 17,
    },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    column: { flexBasis: "46%", flexGrow: 1, minWidth: 0, gap: 6 },
    label: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontWeight: "normal",
      fontSize: 13,
    },
    value: { color: colors.ink, fontFamily: "Manrope_500Medium", fontSize: 15 },
    genderValue: { flex: 1 },
  }),
);
