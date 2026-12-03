import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import {
  launchCameraAsync,
  requestCameraPermissionsAsync,
} from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ApiError, api, jsonPost } from "../api/client";
import {
  formatNairobiTime,
  nairobiDate,
  nairobiGreeting,
} from "../lib/nairobi-time";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { getSetting, setSetting } from "../sync/storage";
import type { EditableFarmer } from "../sync/types";
import { EntryInput } from "./entry-input";
import { EnrollmentWatermark } from "./enrollment-steps";
import { registrationContext, type FieldSettings } from "./field-settings";
import {
  isOfftakeAnimalType,
  offtakeAnimalTypeKey,
  type OfftakeAnimalType,
} from "./offtake-animal-settings";
import { OfftakeHistory } from "./offtake-history";
import { pricingPath, settingsKey, type Pricing } from "./offtake-prices";
import { themedStyles, useTheme } from "./theme";

const money = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  minimumFractionDigits: 2,
});
const priceAmount = new Intl.NumberFormat("en-KE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function hundredths(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}

function calculate(weight: string, pricing: Pricing | null) {
  const live = weight.trim().replace(",", ".");
  if (!pricing || !/^\d{1,6}(\.\d{1,2})?$/.test(live) || Number(live) <= 0)
    return null;
  const carcass =
    (hundredths(live) * hundredths(pricing.carcass_ratio) + BigInt(5000)) /
    BigInt(10000);
  const price =
    (carcass * hundredths(pricing.price_per_kg) + BigInt(50)) / BigInt(100);
  return { live, carcass: (Number(carcass) / 100).toFixed(2), price };
}

function validPricing(value: Pricing | null): value is Pricing {
  return (
    !!value &&
    /^\d{1,8}(\.\d{1,2})?$/.test(value.price_per_kg) &&
    Number(value.price_per_kg) > 0 &&
    /^\d{1,3}(\.\d{1,2})?$/.test(value.carcass_ratio) &&
    Number(value.carcass_ratio) > 0 &&
    Number(value.carcass_ratio) <= 100 &&
    typeof value.updated_at === "string"
  );
}

export function OfftakeForm({
  profile,
  context,
  onPageChange,
  onInputFocus,
}: {
  profile: Profile;
  context: FieldSettings;
  onPageChange: () => void;
  onInputFocus: () => void;
}) {
  const { styles, colors, mode } = useTheme();
  const ui = themes[mode];
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [loading, setLoading] = useState(true);
  const [priceRefresh, setPriceRefresh] = useState(0);
  const [identifier, setIdentifier] = useState("");
  const [farmer, setFarmer] = useState<EditableFarmer | null>(null);
  const nextAnimal = useRef(1);
  const [weights, setWeights] = useState([{ key: 0, weight: "" }]);
  const [focusAnimal, setFocusAnimal] = useState<number | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const cameraOpen = useRef(false);
  const [now, setNow] = useState(() => new Date());
  const firstName = profile.name.trim().split(/\s+/)[0];
  const [preview, setPreview] = useState(false);
  const [animalType, setAnimalType] = useState<OfftakeAnimalType>("Goats");
  const [looking, setLooking] = useState(false);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{
    name: string;
    count: number;
    total: string;
    synced: boolean;
  } | null>(null);
  const gender = farmer?.gender?.trim().toLocaleUpperCase();
  const genderLabel =
    gender === "M" ? "MALE" : gender === "F" ? "FEMALE" : gender;
  const rows = weights.map((row) => ({
    ...row,
    calculation: calculate(row.weight, pricing),
  }));
  const animals = rows.flatMap(({ calculation }) =>
    calculation ? [calculation] : [],
  );
  const total = animals.reduce((sum, row) => sum + row.price, BigInt(0));
  const formattedTotal = money.format(Number(total) / 100);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void getSetting(offtakeAnimalTypeKey(profile.id))
      .then((value) => {
        if (active && isOfftakeAnimalType(value)) setAnimalType(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [profile.id]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadPricing() {
      setLoading(true);
      try {
        const current = await api<Pricing | null>(pricingPath, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setPricing(validPricing(current) ? current : null);
        void setSetting(
          settingsKey,
          current ? JSON.stringify(current) : null,
        ).catch(() => {});
      } catch {
        try {
          const raw = await getSetting(settingsKey);
          const cached = raw ? (JSON.parse(raw) as Pricing) : null;
          if (!controller.signal.aborted)
            setPricing(validPricing(cached) ? cached : null);
        } catch {
          if (!controller.signal.aborted) setPricing(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadPricing();
    return () => controller.abort();
  }, [priceRefresh]);

  async function findFarmer() {
    if (looking) return;
    const term = identifier.replace(/\s/g, "");
    if (term.length < 2) {
      setError("Enter the farmer’s national ID or Genco ID.");
      return;
    }
    setLooking(true);
    setError("");
    try {
      const [match] = await api<EditableFarmer[]>(
        "/api/v1/farmers/search/",
        jsonPost({
          programme: context.programmeId,
          q: term,
          exact_id: true,
        }),
      );
      if (!match) {
        setError("No farmer with that ID is registered in this programme.");
        return;
      }
      setFarmer(match);
      setFocusAnimal(weights[0].key);
    } catch (cause) {
      if (cause instanceof ApiError) {
        if (cause.status === 404 || cause.status === 405) {
          setError("Farmer lookup is unavailable on this server. Contact the administration.");
        } else if (cause.status === 401 || cause.status === 403) {
          setError("Sign in again or ask the administration to check your access.");
        } else {
          setError(`Farmer lookup failed (HTTP ${cause.status}). Try again or contact the administration.`);
        }
      } else {
        setError("Could not reach the server. Check your connection and try again.");
      }
    } finally {
      setLooking(false);
    }
  }

  function validate() {
    if (!farmer || loading || !pricing) {
      return false;
    }
    const incomplete = rows.findIndex(
      (row, index) =>
        !row.calculation && (row.weight.trim() || index < rows.length - 1),
    );
    if (incomplete !== -1 || !animals.length) {
      setError(
        incomplete === -1
          ? "Enter at least one live weight."
          : `Enter a positive live weight with up to two decimal places for animal ${incomplete + 1}.`,
      );
      return false;
    }
    setError("");
    return true;
  }

  function changePage(next: boolean) {
    Keyboard.dismiss();
    setError("");
    setPreview(next);
    onPageChange();
  }

  async function openCamera() {
    if (cameraOpen.current) return;
    cameraOpen.current = true;
    Keyboard.dismiss();
    try {
      const permission = await requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Camera permission needed",
          "Allow camera access in your phone’s settings to take an animal photo.",
        );
        return;
      }
      const result = await launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: 0.8,
      });
      if (!result.canceled) setPhotoUri(result.assets[0]?.uri ?? null);
    } catch {
      Alert.alert(
        "Camera unavailable",
        "Could not open the camera. Please try again.",
      );
    } finally {
      cameraOpen.current = false;
    }
  }

  function removeAnimal(key: number) {
    Alert.alert(
      "Remove animal",
      "Are you sure you want to remove this animal record?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            setWeights((current) =>
              current.length === 1
                ? current.map((row) =>
                    row.key === key ? { ...row, weight: "" } : row,
                  )
                : current.filter((row) => row.key !== key),
            );
            setError("");
          },
        },
      ],
    );
  }

  function changeFarmer() {
    function clearPurchase() {
      Keyboard.dismiss();
      setFarmer(null);
      setIdentifier("");
      setFocusAnimal(null);
      setWeights([{ key: nextAnimal.current++, weight: "" }]);
      setError("");
      onPageChange();
    }

    if (weights.some(({ weight }) => weight.trim())) {
      Alert.alert(
        "Change farmer",
        "Are you sure you want to change this farmer? You have unsaved records.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Change farmer",
            style: "destructive",
            onPress: clearPurchase,
          },
        ],
      );
    } else {
      clearPurchase();
    }
  }

  function purchaseForNextFarmer() {
    setReceipt(null);
    setFarmer(null);
    setIdentifier("");
    setFocusAnimal(null);
    setWeights([{ key: nextAnimal.current++, weight: "" }]);
    setPriceRefresh((value) => value + 1);
    changePage(false);
  }

  async function submit() {
    if (submitting.current || !farmer || !pricing || !validate()) return;
    submitting.current = true;
    setSaving(true);
    try {
      const synced = await saveOperation(profile, "offtake.create", {
        ...registrationContext(context),
        animal_type: animalType,
        date: nairobiDate(new Date()),
        farmer_ref: { national_id: farmer.national_id },
        farmer_name: farmer.name,
        pricing_updated_at: pricing.updated_at,
        goats: animals.map(({ live }) => ({ live })),
      });
      setReceipt({
        name: farmer.name,
        count: animals.length,
        total: formattedTotal,
        synced,
      });
      onPageChange();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the offtake.",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (receipt) {
    return (
      <View style={[styles.card, ui.form, ui.receipt]}>
        <EnrollmentWatermark />
        <MaterialCommunityIcons
          name="check-circle-outline"
          size={46}
          color={colors.accent}
        />
        <Text accessibilityRole="header" style={ui.greetingTitle}>
          Offtake saved
        </Text>
        <Text style={ui.receiptName}>{receipt.name.toLocaleUpperCase()}</Text>
        <Text style={ui.value}>
          {receipt.count} {receipt.count === 1 ? "animal" : "animals"} ·{" "}
          {receipt.total}
        </Text>
        {!receipt.synced && (
          <Text style={ui.caption}>
            Saved on this device and queued for sync.
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          style={[styles.button, ui.nextPurchase]}
          onPress={purchaseForNextFarmer}
        >
          <Text style={styles.buttonLabel}>Purchase for the next farmer</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.card, ui.form]}>
      {photoUri && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => setPhotoUri(null)}
        >
          <View style={ui.photoBackdrop}>
            <View accessibilityViewIsModal style={[styles.card, ui.photoCard]}>
              <Text accessibilityRole="header" style={ui.heading}>
                Animal photo
              </Text>
              <Image
                source={{ uri: photoUri }}
                style={ui.photo}
                resizeMode="contain"
                accessibilityLabel="Cropped animal photo"
              />
              <Pressable
                accessibilityRole="button"
                style={styles.button}
                onPress={() =>
                  Alert.alert(
                    "Load image",
                    "This page is still under development.",
                  )
                }
              >
                <Text style={styles.buttonLabel}>Load image</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={ui.link}
                onPress={() => setPhotoUri(null)}
              >
                <Text style={ui.linkText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      )}
      <EnrollmentWatermark />
      <View style={ui.greeting}>
        <Text accessibilityRole="header" style={ui.greetingTitle}>
          {nairobiGreeting(now)}
          {firstName ? ` ${firstName} 👋` : ""}
        </Text>
        <Text style={ui.greetingLocation}>
          You are purchasing {animalType.toLowerCase()} in {context.county} |{" "}
          {context.location}
        </Text>
        <Text style={ui.clock}>{formatNairobiTime(now)}</Text>
      </View>
      {(farmer || preview) && (
        <View style={ui.tabs}>
          {(["New Offtake", "Offtake Previews"] as const).map(
            (label, index) => (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{
                  selected: preview === !!index,
                  disabled: saving,
                }}
                style={[ui.tab, preview === !!index && ui.activeTab]}
                disabled={saving}
                onPress={() => changePage(!!index)}
              >
                <Text style={ui.tabText}>{label}</Text>
              </Pressable>
            ),
          )}
        </View>
      )}
      {preview ? (
        <OfftakeHistory programmeId={context.programmeId} />
      ) : farmer ? (
        <View style={ui.section}>
          <View style={styles.row}>
            <MaterialCommunityIcons
              name="account-circle-outline"
              size={25}
              color={colors.accent}
            />
            <Text accessibilityRole="header" style={[ui.heading, ui.fill]}>
              {farmer.name.toLocaleUpperCase()}
              {genderLabel ? ` - ${genderLabel}` : ""}
            </Text>
          </View>
          <View style={ui.farmerGrid}>
            {[
              ["ID NUMBER", farmer.national_id],
              ["PHONE", farmer.phone],
              ["LOCATION", farmer.registration.location],
              ["COUNTY", farmer.registration.county],
            ].map(([label, value]) => (
              <View key={label} style={ui.farmerCell}>
                <Text style={ui.farmerLabel}>{label}</Text>
                <Text style={ui.farmerValue}>{value || "Not recorded"}</Text>
              </View>
            ))}
          </View>
          {!preview && (
            <Pressable
              accessibilityRole="button"
              style={ui.link}
              onPress={changeFarmer}
            >
              <Text style={ui.linkText}>Change farmer</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={ui.section}>
          <EntryInput
            label="Farmer national ID or Genco ID"
            placeholder="Enter farmer ID"
            value={identifier}
            editable={!looking}
            maxLength={30}
            autoCapitalize="characters"
            onChange={(text) => {
              setIdentifier(text);
              setError("");
            }}
            returnKeyType="search"
            onSubmitEditing={() => void findFarmer()}
          />
          <Pressable
            accessibilityRole="button"
            disabled={looking}
            style={styles.button}
            onPress={() => void findFarmer()}
          >
            <Text style={styles.buttonLabel}>
              {looking ? "Searching…" : "Find farmer"}
            </Text>
          </Pressable>
          <View style={ui.note}>
            <Text accessibilityRole="header" style={ui.heading}>
              Note
            </Text>
            {(
              [
                [
                  "cash-check",
                  "Update prices in Settings before purchasing animals.",
                ],
                [
                  "card-account-details-outline",
                  "Search by the farmer’s national ID or unique Genco ID.",
                ],
                [
                  "account-plus-outline",
                  "If the farmer is unregistered, ask a field agent to enroll them in Livestock Farmer Registration first.",
                ],
              ] as const
            ).map(([icon, text]) => (
              <View key={icon} style={ui.noteRow}>
                <MaterialCommunityIcons
                  name={icon}
                  size={17}
                  color={colors.accent}
                />
                <Text style={[ui.caption, ui.fill]}>{text}</Text>
              </View>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            style={ui.link}
            onPress={() => changePage(true)}
          >
            <Text style={ui.linkText}>View submitted offtakes</Text>
          </Pressable>
        </View>
      )}
      {farmer && !preview && (
        <View style={ui.section}>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={[ui.heading, ui.fill]}>
              Animal weights
            </Text>
            {!preview && (
              <Pressable
                accessibilityRole="button"
                style={ui.aiButton}
                onPress={() => void openCamera()}
              >
                <MaterialCommunityIcons
                  name="camera-outline"
                  size={19}
                  color={colors.accent}
                />
                <Text style={ui.linkText}>Use AI</Text>
              </Pressable>
            )}
          </View>
          {!preview && (
            <Text style={ui.caption}>Enter live weights only (Kgs)</Text>
          )}
          {(loading || !pricing) && (
            <Text style={ui.caption}>
              {loading
                ? "Loading prices…"
                : "Offtake prices are unavailable. Check Offtake Prices in Settings before purchasing."}
            </Text>
          )}
          <View style={ui.weightRow}>
            <Text style={[ui.column, ui.caption]}>Live weight (kg)</Text>
            <Text style={[ui.column, ui.caption]}>Carcass (kg)</Text>
            <Text style={[ui.column, ui.caption]}>Price (KES)</Text>
          </View>
          {rows.map((row, index) => (
            <View key={row.key} style={ui.animal}>
              <View style={styles.row}>
                <Text style={ui.caption}>Animal {index + 1}</Text>
                {(rows.length > 1 || !!row.weight) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove animal ${index + 1}`}
                    style={ui.remove}
                    onPress={() => removeAnimal(row.key)}
                  >
                    <MaterialCommunityIcons
                      name="close"
                      size={17}
                      color={colors.muted}
                    />
                  </Pressable>
                )}
              </View>
              <View style={ui.weightRow}>
                <TextInput
                  accessibilityLabel={`Animal ${index + 1} live weight in kilograms`}
                  keyboardType="decimal-pad"
                  keyboardAppearance={mode}
                  placeholder="Live weight (kg)"
                  placeholderTextColor={colors.muted}
                  maxLength={9}
                  style={[styles.input, ui.column, ui.weightInput]}
                  value={row.weight}
                  autoFocus={focusAnimal === row.key}
                  onFocus={() => {
                    setFocusAnimal(null);
                    onInputFocus();
                  }}
                  onChangeText={(weight) => {
                    setWeights((current) =>
                      current.map((entry) =>
                        entry.key === row.key ? { ...entry, weight } : entry,
                      ),
                    );
                    setError("");
                  }}
                />
                <Text style={[ui.column, ui.amount]}>
                  {row.calculation?.carcass ?? "—"}
                </Text>
                <Text style={[ui.column, ui.amount]}>
                  {row.calculation
                    ? priceAmount.format(Number(row.calculation.price) / 100)
                    : "—"}
                </Text>
              </View>
            </View>
          ))}
          {!preview && (
            <Pressable
              accessibilityRole="button"
              style={ui.add}
              onPress={() => {
                if (!validate()) return;
                if (!rows.at(-1)?.calculation) {
                  setError("Enter a live weight for the current animal first.");
                  return;
                }
                const next = { key: nextAnimal.current++, weight: "" };
                setFocusAnimal(next.key);
                setWeights((current) => [...current, next]);
              }}
            >
              <MaterialCommunityIcons
                name="plus"
                size={19}
                color={colors.accent}
              />
              <Text style={ui.linkText}>Add animal</Text>
            </Pressable>
          )}
          <View style={ui.totals}>
            <Text style={ui.caption}>Animal type</Text>
            <Text style={ui.value}>{animalType}</Text>
            <Text style={ui.value}>Total animals · {animals.length}</Text>
            <Text style={ui.caption}>Total price</Text>
            <Text style={ui.totalPrice}>{formattedTotal}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={saving || loading}
            style={styles.button}
            onPress={() => void submit()}
          >
            <Text style={styles.buttonLabel}>
              {saving ? "Saving…" : "Submit offtake"}
            </Text>
          </Pressable>
        </View>
      )}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const themes = themedStyles((colors) =>
  StyleSheet.create({
    photoBackdrop: {
      flex: 1,
      justifyContent: "center",
      padding: 24,
      backgroundColor: "#101B15A6",
    },
    photoCard: { width: "100%", maxWidth: 420, alignSelf: "center" },
    photo: {
      width: "100%",
      height: 240,
      backgroundColor: colors.soft,
      borderRadius: 8,
    },
    form: {
      alignSelf: "center",
      width: "100%",
      maxWidth: 680,
      padding: 16,
      gap: 14,
      borderRadius: 16,
      overflow: "hidden",
    },
    greeting: {
      backgroundColor: colors.tint,
      borderRadius: 12,
      padding: 12,
      alignItems: "center",
      gap: 6,
    },
    greetingTitle: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 19,
      textAlign: "center",
    },
    greetingLocation: {
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 13,
      textAlign: "center",
    },
    clock: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 14,
      textAlign: "center",
    },
    section: {
      gap: 11,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: 13,
    },
    note: {
      padding: 12,
      borderRadius: 10,
      gap: 8,
      backgroundColor: colors.soft,
    },
    noteRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    aiButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: colors.tint,
    },
    receipt: { alignItems: "center", paddingVertical: 24 },
    receiptName: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 16,
      textAlign: "center",
    },
    nextPurchase: { alignSelf: "stretch" },
    tabs: {
      flexDirection: "row",
      gap: 4,
      padding: 4,
      borderRadius: 30,
      backgroundColor: colors.tint,
    },
    tab: {
      flex: 1,
      minHeight: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 24,
    },
    activeTab: { backgroundColor: colors.surface },
    tabText: {
      color: colors.accent,
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
    },
    heading: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 17,
    },
    fill: { flex: 1 },
    farmerGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    farmerCell: { flexBasis: "46%", flexGrow: 1, gap: 3 },
    farmerLabel: {
      color: colors.muted,
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
    },
    farmerValue: {
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 17,
      lineHeight: 23,
    },
    value: { color: colors.ink, fontFamily: "Manrope_500Medium", fontSize: 14 },
    caption: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 12,
    },
    link: { alignSelf: "flex-start", paddingVertical: 8 },
    linkText: {
      color: colors.accent,
      fontFamily: "Inter_600SemiBold",
      fontSize: 13,
    },
    weightRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    column: { flex: 1, minWidth: 0 },
    animal: { gap: 4 },
    weightInput: {
      minHeight: 44,
      paddingHorizontal: 8,
      paddingVertical: 8,
      fontSize: 14,
    },
    amount: {
      backgroundColor: colors.soft,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 12,
      color: colors.ink,
      fontSize: 13,
    },
    remove: {
      minWidth: 36,
      minHeight: 32,
      alignItems: "center",
      justifyContent: "center",
    },
    add: {
      minHeight: 44,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 9,
      flexDirection: "row",
      gap: 6,
      alignItems: "center",
      justifyContent: "center",
    },
    totals: {
      backgroundColor: colors.tint,
      borderRadius: 9,
      padding: 10,
      gap: 3,
    },
    totalPrice: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 19,
    },
  }),
);
