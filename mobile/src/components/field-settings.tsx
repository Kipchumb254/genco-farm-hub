import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { z } from "zod";

import kenya from "../data/kenya-geography.json";
import {
  auth,
  setBiometrics,
  setOfflinePin,
  type Profile,
} from "../store/auth";
import { requestSync, status } from "../sync/runner";
import { setSetting } from "../sync/storage";
import { AccountSecuritySettings, emptyPin } from "./account-security-settings";
import { OfftakePrices } from "./offtake-prices";
import { OfftakeAnimalSettings } from "./offtake-animal-settings";
import { OptionPicker } from "./option-picker";
import { FieldSetupPrompt } from "./field-setup-prompt";
import { changeTheme, themedStyles, useTheme } from "./theme";

export const fieldSettingsSchema = z.object({
  programmeId: z.number().int().positive(),
  county: z.string().trim().min(1).max(120),
  subcounty: z.string().trim().min(1).max(120),
  ward: z.string().trim().min(1).max(120),
  location: z.string().trim().min(1).max(150),
});

export type FieldSettings = z.infer<typeof fieldSettingsSchema>;

const geography = [
  ["county", "County"],
  ["subcounty", "Subcounty"],
  ["ward", "Ward"],
  ["location", "Location"],
] as const;
type GeographyKey = (typeof geography)[number][0];
const counties: Record<
  string,
  Record<string, Record<string, string[]>>
> = kenya;
const empty = {
  programmeId: 0,
  county: "",
  subcounty: "",
  ward: "",
  location: "",
};

function sameName(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function matchingName(options: string[], value: string) {
  return options.find((option) => sameName(option, value)) ?? "";
}

function getOptions(draft: FieldSettings): Record<GeographyKey, string[]> {
  const subcounties = counties[draft.county] ?? {};
  const wards = subcounties[draft.subcounty] ?? {};
  return {
    county: Object.keys(counties),
    subcounty: Object.keys(subcounties),
    ward: Object.keys(wards),
    location: wards[draft.ward] ?? [],
  };
}

export function fieldSettingsDraft(saved: FieldSettings | null, showSavedValues = false) {
  if (!saved) return empty;
  const county = matchingName(Object.keys(counties), saved.county);
  const subcounty = matchingName(
    Object.keys(counties[county] ?? {}),
    saved.subcounty,
  );
  const ward = matchingName(
    Object.keys(counties[county]?.[subcounty] ?? {}),
    saved.ward,
  );
  return {
    ...saved,
    county: county || (showSavedValues ? saved.county : ""),
    subcounty: subcounty || (showSavedValues ? saved.subcounty : ""),
    ward: ward || (showSavedValues ? saved.ward : ""),
    location:
      matchingName(counties[county]?.[subcounty]?.[ward] ?? [], saved.location) ||
      (showSavedValues ? saved.location : ""),
  };
}

export function officialFieldSettings(saved: FieldSettings | null) {
  const result = fieldSettingsSchema.safeParse(fieldSettingsDraft(saved));
  return result.success ? result.data : null;
}

const syncLabels = {
  "farmer.upsert": "New farmers",
  "farmer.update": "Farmer updates",
  "offtake.create": "Offtake",
  "fodder.enroll": "Fodder farmers",
  "fodder.update": "Fodder farmer updates",
  "training.create": "Trainings",
  "per_diem.create": "Per Diem",
  "fuel.create": "Fuel and Services",
};

export function FieldSettingsPanel({
  profile,
  initial,
  onSave,
}: {
  profile: Profile;
  initial: FieldSettings | null;
  onSave: (settings: FieldSettings) => Promise<void>;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const saved = officialFieldSettings(initial);
  const [draft, setDraft] = useState(() => fieldSettingsDraft(initial));
  const [picker, setPicker] = useState<"theme" | "programme" | null>(null);
  const [confirmation, setConfirmation] = useState<"saved" | "review" | null>(
    null,
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const { pending, recent } = status();
  const biometric = auth((state) => state.biometricsEnabled);
  const pinEnabled = auth((state) => state.pinEnabled);
  const [nextBiometric, setNextBiometric] = useState(biometric);
  const [pin, setPin] = useState(emptyPin);
  const [pinFormVersion, setPinFormVersion] = useState(0);
  const committing = useRef(false);
  const programme = profile.programmes.find(
    ({ id }) => id === draft.programmeId,
  );
  const previous = saved ?? empty;
  const locationChanged = Object.keys(draft).some(
    (key) =>
      draft[key as keyof FieldSettings] !==
      previous[key as keyof FieldSettings],
  );
  const themeLabel = mode === "dark" ? "Dark theme" : "Light theme";

  function closeConfirmation() {
    if (confirmation === "review") {
      setPin(emptyPin);
      setPinFormVersion((version) => version + 1);
    }
    setConfirmation(null);
  }

  function updateDraft(value: FieldSettings) {
    setDraft(value);
    setError("");
  }

  async function save() {
    if (committing.current) return;
    const next = locationChanged ? officialFieldSettings(draft) : null;
    const wantsPin = !!(pin.current || pin.next || pin.confirm);
    setError("");
    if (locationChanged && (!programme || !next)) {
      setError("Select a programme, county, subcounty, ward, and location.");
      return;
    }
    if (
      wantsPin &&
      (!/^\d{4}$/.test(pin.next) ||
        (pinEnabled && !/^\d{4}$/.test(pin.current)))
    ) {
      setError("Enter a four-digit PIN in each PIN field.");
      return;
    }
    if (wantsPin && pin.confirm !== pin.next) {
      setError("The PIN entries must match.");
      return;
    }
    committing.current = true;
    setSaving(true);
    try {
      if (nextBiometric !== biometric) {
        await setBiometrics(nextBiometric);
        if (auth.getState().biometricsEnabled !== nextBiometric) {
          throw new Error("Phone authentication was cancelled.");
        }
      }
      if (wantsPin) {
        await setSetting("profile", JSON.stringify(profile));
        await setOfflinePin(pin.next, pin.current);
        setPin(emptyPin);
      }
      if (next) {
        await onSave(next);
        setDraft(next);
      }
      setConfirmation("saved");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save changes. Please try again.",
      );
    } finally {
      committing.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={[styles.settingsSection, ui.settingRow]}
        disabled={saving}
        onPress={() => setPicker("theme")}
      >
        <View style={ui.rowText}>
          <Text style={styles.label}>Theme</Text>
          <Text style={styles.body}>{themeLabel}</Text>
        </View>
      </Pressable>

      <View style={styles.settingsSection}>
        {!saved && <FieldSetupPrompt name={profile.name} />}
        <Pressable
          accessibilityRole="button"
          style={ui.settingRow}
          disabled={saving || !profile.programmes.length}
          onPress={() => setPicker("programme")}
        >
          <View style={ui.rowText}>
            <Text style={styles.label}>Programmes</Text>
            <Text style={styles.body}>
              {programme?.name || "Select programme"}
            </Text>
          </View>
        </Pressable>
        {!profile.programmes.length && (
          <Text style={styles.body}>
            Ask your administrator to assign you a programme.
          </Text>
        )}
        <GeographyFields
          value={draft}
          onChange={updateDraft}
          cards
          locked={saving}
        />
      </View>

      <View style={styles.settingsSection}>
        <Text accessibilityRole="header" style={styles.label}>
          Sync Status
        </Text>
        {recent.length === 0 && (
          <Text style={styles.body}>No recent entries to sync.</Text>
        )}
        {recent.map(({ type, pending, failed, hasDuplicate }) => (
          <View key={type} style={[ui.settingRow, ui.syncRow]}>
            <Text style={[styles.label, ui.rowText]}>
              {syncLabels[type] ?? type}
            </Text>
            <Text style={styles.body}>
              {hasDuplicate && "A farmer with these details has already been enrolled.\n"}
              {[
                pending ? `Pending (${pending})` : "",
                failed ? `Failed (${failed})` : "",
              ]
                .filter(Boolean)
                .join(" / ") || "Synced"}
            </Text>
          </View>
        ))}
        {!!pending && (
          <Text style={styles.body}>
            {pending} {pending === 1 ? "entry" : "entries"} pending in total
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={!pending || syncing}
          style={[styles.button, (!pending || syncing) && ui.disabled]}
          onPress={async () => {
            setSyncing(true);
            try {
              await requestSync();
            } finally {
              setSyncing(false);
            }
          }}
        >
          <Text style={styles.buttonLabel}>
            {syncing ? "Syncing..." : "Sync"}
          </Text>
        </Pressable>
      </View>

      <AccountSecuritySettings
        key={pinFormVersion}
        value={pin}
        busy={saving}
        onChange={(value) => {
          setPin(value);
          setError("");
        }}
      />

      <View style={styles.settingsSection}>
        <View style={ui.settingRow}>
          <View style={ui.rowText}>
            <Text style={styles.label}>Phone authentication</Text>
            <Text style={styles.body}>
              Use your fingerprint or face to unlock the app.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Phone authentication"
            value={nextBiometric}
            disabled={saving}
            trackColor={{ true: colors.accent }}
            onValueChange={(enabled) => {
              setNextBiometric(enabled);
              setError("");
            }}
          />
        </View>
      </View>

      <OfftakePrices />
      <OfftakeAnimalSettings profileId={profile.id} />

      <Pressable
        accessibilityRole="button"
        disabled={saving}
        style={styles.button}
        onPress={() => void save()}
      >
        <Text style={styles.buttonLabel}>
          {saving ? "Saving..." : "Save changes"}
        </Text>
      </Pressable>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      <Modal
        visible={confirmation !== null}
        transparent
        animationType="fade"
        onRequestClose={closeConfirmation}
      >
        <View style={ui.confirmationBackdrop}>
          <View
            accessibilityViewIsModal
            style={[
              styles.card,
              ui.confirmationCard,
              confirmation === "review" && ui.reviewCard,
            ]}
          >
            {confirmation === "review" ? (
              <>
                <Text accessibilityRole="header" style={ui.reviewTitle}>
                  Saved settings
                </Text>
                <ScrollView style={ui.reviewDetails}>
                  {[
                    ["Theme", mode === "dark" ? "Dark theme" : "Light theme"],
                    [
                      "Active programme",
                      profile.programmes.find(
                        ({ id }) => id === saved?.programmeId,
                      )?.name,
                    ],
                    ...geography.map(([key, label]) => [label, saved?.[key]]),
                    ["Offline PIN", pinEnabled ? "Set" : "Not set"],
                    ["Phone authentication", biometric ? "On" : "Off"],
                  ].map(([label, value]) => (
                    <View key={label} style={ui.reviewRow}>
                      <Text style={ui.reviewLabel}>{label}</Text>
                      <Text style={ui.reviewValue}>{value ?? "Not set"}</Text>
                    </View>
                  ))}
                </ScrollView>
                <Pressable
                  accessibilityRole="button"
                  style={[ui.reviewLink, ui.reviewDone]}
                  onPress={closeConfirmation}
                >
                  <Text style={ui.reviewLinkText}>Done</Text>
                </Pressable>
              </>
            ) : (
              <>
                <View style={ui.checkCircle}>
                  <MaterialCommunityIcons
                    name="check"
                    size={32}
                    color={colors.accent}
                  />
                </View>
                <Text
                  accessibilityRole="header"
                  accessibilityLiveRegion="polite"
                  style={ui.confirmationTitle}
                >
                  Changes Saved successfully!
                </Text>
                <Pressable
                  accessibilityRole="button"
                  style={ui.reviewLink}
                  onPress={() => setConfirmation("review")}
                >
                  <Text style={ui.reviewLinkText}>Review saved settings</Text>
                  <MaterialCommunityIcons
                    name="arrow-right"
                    size={16}
                    color={colors.accent}
                  />
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      {picker && (
        <OptionPicker
          label={picker === "theme" ? "Theme" : "Active programme"}
          options={
            picker === "theme"
              ? ["Light theme", "Dark theme"]
              : profile.programmes.map(({ name }) => name)
          }
          value={picker === "theme" ? themeLabel : (programme?.name ?? "")}
          onClose={() => setPicker(null)}
          onSelect={async (choice) => {
            setPicker(null);
            if (picker === "theme") {
              setError("");
              try {
                await changeTheme(choice === "Dark theme" ? "dark" : "light");
              } catch {
                setError("Could not save the theme. Please try again.");
              }
            } else {
              const selected = profile.programmes.find(
                ({ name }) => name === choice,
              );
              if (selected) updateDraft({ ...draft, programmeId: selected.id });
            }
          }}
        />
      )}
    </>
  );
}

export function GeographyFields({
  value: draft,
  onChange,
  cards = false,
  locked = false,
  showSavedValues = false,
  fixedCounty = false,
}: {
  value: FieldSettings;
  onChange: (value: FieldSettings) => void;
  cards?: boolean;
  locked?: boolean;
  showSavedValues?: boolean;
  fixedCounty?: boolean;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [picker, setPicker] = useState<GeographyKey | null>(null);
  const options = getOptions(draft);
  const selectedLocation = matchingName(options.location, draft.location);
  function select(key: GeographyKey, value: string) {
    setPicker(null);
    const index = geography.findIndex(([field]) => field === key);
    if (draft[key] === value) return;
    const updated = { ...draft, [key]: value };
    for (const [child] of geography.slice(index + 1)) updated[child] = "";
    onChange(updated);
  }

  return (
    <>
      <View style={cards ? ui.summaryGrid : ui.fieldList}>
        {geography.map(([key, label], index) => {
          if (fixedCounty && key === "county") return null;
          const disabled =
            locked || (index > 0 && !draft[geography[index - 1][0]]);
          const value =
            key === "location" && !showSavedValues ? selectedLocation : draft[key];
          return (
            <View key={key} style={cards ? ui.tileSlot : ui.field}>
              {!cards && <Text style={styles.label}>{label}</Text>}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  value ? `${label}: ${value}` : `Select ${label.toLowerCase()}`
                }
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => setPicker(key)}
                style={[
                  cards ? ui.summaryCell : styles.input,
                  cards && index < 2 && ui.orangeBorder,
                  styles.row,
                  disabled && ui.disabled,
                ]}
              >
                <View style={ui.optionText}>
                  {cards && <Text style={styles.label}>{label}</Text>}
                  <Text style={styles.body}>
                    {value || `Select ${label.toLowerCase()}`}
                  </Text>
                </View>
                {!cards && (
                  <MaterialCommunityIcons
                    name="chevron-down"
                    size={22}
                    color={colors.accent}
                  />
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
      {!!draft.ward && !options.location.length && (
        <Text style={styles.body}>
          No named locations are available in the published schedule for this
          ward.
        </Text>
      )}
      {picker && (
        <OptionPicker
          label={geography.find(([key]) => key === picker)![1]}
          options={options[picker]}
          value={picker === "location" ? selectedLocation : draft[picker]}
          onSelect={(value) => select(picker, value)}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  );
}

export function registrationContext(context: FieldSettings) {
  return {
    programme_id: context.programmeId,
    county: context.county,
    subcounty: context.subcounty,
    ward: context.ward,
    location: context.location,
  };
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    confirmationBackdrop: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: "#0A211AB3",
      padding: 24,
    },
    confirmationCard: {
      width: "100%",
      maxWidth: 380,
      alignItems: "center",
      gap: 15,
      paddingVertical: 27,
      borderRadius: 22,
    },
    checkCircle: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.tint,
      justifyContent: "center",
      alignItems: "center",
    },
    confirmationTitle: {
      color: colors.ink,
      textAlign: "center",
      fontSize: 20,
      fontWeight: "700",
    },
    reviewLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: 44,
      gap: 6,
      paddingHorizontal: 8,
    },
    reviewLinkText: { color: colors.accent, fontWeight: "700", fontSize: 12 },
    reviewCard: {
      maxHeight: "90%",
      alignItems: "stretch",
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 5,
    },
    reviewTitle: {
      color: colors.ink,
      fontSize: 16,
      fontWeight: "700",
      paddingBottom: 5,
    },
    reviewDetails: { maxHeight: 345, flexGrow: 0, flexShrink: 1 },
    reviewRow: {
      gap: 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingVertical: 5,
    },
    reviewLabel: { color: colors.muted, fontSize: 11, fontWeight: "600" },
    reviewValue: { color: colors.ink, fontSize: 13, fontWeight: "600" },
    reviewDone: { alignSelf: "flex-start", paddingHorizontal: 0 },
    field: { gap: 6 },
    fieldList: { gap: 8 },
    optionText: { flex: 1, gap: 5 },
    disabled: { opacity: 0.5 },
    settingRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    rowText: { flex: 1, gap: 4 },
    syncRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingTop: 9,
    },
    summaryGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginTop: 5,
    },
    tileSlot: { flexBasis: "46%", flexGrow: 1, minWidth: 112 },
    orangeBorder: { borderLeftColor: "#D97736" },
    summaryCell: {
      flex: 1,
      minHeight: 84,
      padding: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderLeftWidth: 4,
      borderColor: colors.border,
      borderLeftColor: colors.accent,
      borderRadius: 11,
    },
  }),
);
