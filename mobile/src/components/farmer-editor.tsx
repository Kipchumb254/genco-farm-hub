import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useEffect, useRef, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { ApiError, api, jsonPost } from "../api/client";
import { nairobiGreeting } from "../lib/nairobi-time";
import type { Profile } from "../store/auth";
import type { EditableFarmer, EditableFodderFarmer } from "../sync/types";
import { EntryInput } from "./entry-input";
import { FarmerRegistration } from "./farmer-registration";
import type { FieldSettings } from "./field-settings";
import { FodderFarmerUpdate } from "./fodder-farmer-update";
import { themedStyles, useTheme } from "./theme";

const farmerTypes = {
  livestock: { label: "Livestock farmer", icon: "cow" },
  fodder: { label: "Fodder farmer", icon: "sprout-outline" },
} as const;
type FarmerType = keyof typeof farmerTypes;
type FarmerUpdateTarget = EditableFarmer | EditableFodderFarmer;
type FodderSearchMatch = Pick<
  EditableFodderFarmer,
  "fodder" | "can_update" | "update_status"
> & {
  farmer: Omit<EditableFodderFarmer, "fodder" | "can_update" | "update_status">;
};

const updateNotes = [
  [
    "account-check-outline",
    "Confirm with the farmer that their registration details are correct.",
  ],
  ["file-check-outline", "Double-check the details before submitting."],
  [
    "clock-outline",
    "Wait for administrator approval after submitting changes.",
  ],
] as const;

export function FarmerEditor({
  profile,
  context,
  onBack,
  onEditOpen,
}: {
  profile: Profile;
  context: FieldSettings;
  onBack: () => void;
  onEditOpen: () => void;
}) {
  const { styles, mode, colors } = useTheme();
  const ui = landingStyles[mode];
  const [farmerType, setFarmerType] = useState<FarmerType | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FarmerUpdateTarget[]>([]);
  const [preview, setPreview] = useState<FarmerUpdateTarget | null>(null);
  const [bannerTitleWidth, setBannerTitleWidth] = useState<number>();
  const [selected, setSelected] = useState<FarmerUpdateTarget | null>(null);
  const [submissionSynced, setSubmissionSynced] = useState<boolean | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [greeting, setGreeting] = useState(() => nairobiGreeting(new Date()));
  const [greetingWidth, setGreetingWidth] = useState<number>();
  const request = useRef(0);
  const firstName = profile.name.trim().split(/\s+/)[0];

  useEffect(() => {
    const timer = setInterval(
      () => setGreeting(nairobiGreeting(new Date())),
      1000,
    );
    return () => clearInterval(timer);
  }, []);

  function resetSearch(text = "") {
    request.current++;
    setQuery(text);
    setResults([]);
    setPreview(null);
    setBusy(false);
    setMessage("");
    setNotice("");
  }

  async function search() {
    if (!farmerType || busy) return;
    const term = query.trim();
    setNotice("");
    if (term.length < 2) {
      setMessage("Enter at least two characters of the farmer's name or ID.");
      return;
    }
    const searchId = ++request.current;
    setBusy(true);
    setMessage("");
    setResults([]);
    setPreview(null);
    try {
      const body = jsonPost({
        programme: context.programmeId,
        q: term,
        farmer_type: farmerType,
      });
      const rows =
        farmerType === "fodder"
          ? (
              await api<FodderSearchMatch[]>(
                "/api/v1/farmers/fodder-search/",
                body,
              )
            ).map(({ farmer, ...membership }) => ({ ...farmer, ...membership }))
          : await api<EditableFarmer[]>("/api/v1/farmers/search/", body);
      if (request.current !== searchId) return;
      setResults(rows);
      if (rows.length === 1) setPreview(rows[0]);
      if (!rows.length) setMessage("No registered farmers match that search.");
    } catch (cause) {
      if (request.current !== searchId) return;
      if (!(cause instanceof ApiError)) {
        setMessage("Could not reach the server. Check your connection and try again.");
      } else if (cause.status === 404 || cause.status === 405) {
        setMessage("Farmer search is unavailable on this server. Contact the administration.");
      } else if (cause.status === 401 || cause.status === 403) {
        setMessage("Sign in again or ask the administration to check your access.");
      } else {
        setMessage(`Farmer search failed (HTTP ${cause.status}). Try again or contact the administration.`);
      }
    } finally {
      if (request.current === searchId) setBusy(false);
    }
  }

  if (!farmerType)
    return (
      <View style={[styles.card, ui.landing]}>
        <View style={ui.options}>
          <View style={ui.greeting}>
            <Text
              style={ui.greetingTitle}
              onLayout={({ nativeEvent }) =>
                setGreetingWidth(nativeEvent.layout.width)
              }
            >
              {firstName ? `${greeting} ${firstName} 👋` : `${greeting} 👋`}
            </Text>
            <Text
              style={[ui.greetingBody, { width: greetingWidth }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              You are updating farmer details from {context.county}.
            </Text>
          </View>
          <View style={ui.headingRow}>
            <MaterialCommunityIcons
              name="cursor-default-click-outline"
              size={22}
              color={colors.ink}
            />
            <Text accessibilityRole="header" style={ui.heading}>
              Select the farmer to update
            </Text>
          </View>
          {(["livestock", "fodder"] as const).map((type) => (
            <Pressable
              key={type}
              accessibilityRole="button"
              accessibilityLabel={`Search for a ${farmerTypes[type].label.toLowerCase()}`}
              style={({ pressed }) => [ui.option, pressed && ui.pressed]}
              onPress={() => setFarmerType(type)}
            >
              <View style={ui.iconTile}>
                <MaterialCommunityIcons
                  name={farmerTypes[type].icon}
                  size={36}
                  color="#FFFFFF"
                />
              </View>
              <View style={ui.optionCopy}>
                <Text style={ui.optionAction}>Update</Text>
                <Text style={ui.optionLabel}>{farmerTypes[type].label}</Text>
              </View>
              <MaterialCommunityIcons
                name="chevron-right"
                size={24}
                color="#101843"
                style={ui.arrow}
              />
            </Pressable>
          ))}
        </View>
        <View style={ui.footer}>
          <Text accessibilityRole="header" style={ui.footerTitle}>
            Note
          </Text>
          {updateNotes.map(([icon, note]) => (
            <View key={note} style={ui.footerCopy}>
              <MaterialCommunityIcons name={icon} size={23} color="#211507" />
              <Text style={ui.footerBody}>{note}</Text>
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={({ pressed }) => [ui.backButton, pressed && ui.pressed]}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={19}
              color="#FFFFFF"
            />
            <Text style={ui.backLabel}>Go Back</Text>
          </Pressable>
        </View>
      </View>
    );

  if (selected) {
    const onUpdated = (synced: boolean) => {
      setSelected(null);
      setSubmissionSynced(synced);
      if (synced) setPreview({ ...selected, update_status: "pending" });
      setNotice(
        synced
          ? "Changes submitted for administrator approval."
          : "Changes queued for sync. They will be sent for administrator approval.",
      );
    };
    return (
      <>
        <View style={[ui.option, ui.selectedBanner]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to farmer details"
            style={[ui.iconTile, ui.selectedIcon]}
            onPress={() => setSelected(null)}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={26}
              color="#FFFFFF"
            />
          </Pressable>
          <View style={ui.selectedCopy}>
            <Text accessibilityRole="header" style={ui.selectedTitle}>
              {selected.name.toLocaleUpperCase()}
            </Text>
            <Text style={ui.selectedTitle}>ID {selected.national_id}</Text>
          </View>
        </View>
        {"fodder" in selected ? (
          <FodderFarmerUpdate
            farmer={selected}
            profile={profile}
            context={context}
            onUpdated={onUpdated}
          />
        ) : (
          <FarmerRegistration
            existing={selected}
            profile={profile}
            context={context}
            onUpdated={onUpdated}
          />
        )}
      </>
    );
  }

  if (preview) {
    const gender = preview.gender.trim();
    const genderLabel =
      ({ M: "Male", F: "Female" } as Record<string, string>)[
        gender.toUpperCase()
      ] ?? gender;
    return (
      <View style={ui.summaryCard}>
        <Modal
          transparent
          animationType="fade"
          visible={submissionSynced !== null}
          onRequestClose={() => setSubmissionSynced(null)}
        >
          <View style={ui.submissionBackdrop}>
            <View
              accessibilityViewIsModal
              style={[styles.card, ui.submissionCard]}
            >
              <MaterialCommunityIcons
                name="check-circle-outline"
                size={42}
                color={colors.accent}
              />
              <Text accessibilityRole="header" style={ui.submissionName}>
                {preview.name.toLocaleUpperCase()}
              </Text>
              <Text style={ui.submissionMessage}>
                {submissionSynced
                  ? "Update submitted successfully"
                  : "Update saved for sync"}
              </Text>
              <Text style={ui.submissionNote}>
                {submissionSynced
                  ? "Waiting for administration approval"
                  : "Waiting to sync before administration approval"}
              </Text>
              <Pressable
                accessibilityRole="button"
                style={styles.button}
                onPress={() => setSubmissionSynced(null)}
              >
                <Text style={styles.buttonLabel}>Done</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
        <View style={[ui.option, ui.selectedBanner]}>
          <View style={[ui.iconTile, ui.selectedIcon]}>
            <MaterialCommunityIcons
              name="account-circle-outline"
              size={30}
              color="#FFFFFF"
            />
          </View>
          <View style={ui.selectedCopy}>
            <Text
              accessibilityRole="header"
              style={ui.selectedTitle}
              numberOfLines={1}
              adjustsFontSizeToFit
              onLayout={({ nativeEvent }) =>
                setBannerTitleWidth(nativeEvent.layout.width)
              }
            >
              {preview.name.toLocaleUpperCase()}
              {genderLabel ? ` - ${genderLabel.toLocaleUpperCase()}` : ""}
            </Text>
            <View style={[ui.selectedContactRow, { width: bannerTitleWidth }]}>
              <Text
                style={ui.selectedContact}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {preview.id_is_generated ? "GENCO ID: " : "ID NUMBER: "}
                <Text style={ui.selectedId}>
                  {preview.national_id.toLocaleUpperCase()}
                </Text>
              </Text>
              <Text
                style={[ui.selectedContact, ui.selectedPhone]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                PHONE:{" "}
                {preview.phone.trim().toLocaleUpperCase() || "DOESN’T EXIST"}
              </Text>
            </View>
          </View>
        </View>
        <FarmerSummary
          farmer={preview}
          notice={notice}
          onEdit={() => {
            if (!preview.can_update) {
              Alert.alert(
                "Update unavailable",
                "You cannot update a farmer from a region you are not assigned to. Contact the administration.",
              );
              return;
            }
            setSelected(preview);
            onEditOpen();
          }}
        />
        <Pressable
          accessibilityRole="button"
          style={ui.searchBack}
          onPress={() => {
            setPreview(null);
            setNotice("");
          }}
        >
          <Text style={ui.searchLink}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <>
      <View style={[styles.card, ui.searchCard]}>
        <View style={ui.searchHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to farmer types"
            style={ui.searchBack}
            onPress={() => {
              resetSearch();
              setFarmerType(null);
            }}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={22}
              color={colors.accent}
            />
          </Pressable>
          <View style={ui.searchHeading}>
            <MaterialCommunityIcons
              name={farmerTypes[farmerType].icon}
              size={21}
              color={colors.accent}
            />
            <Text accessibilityRole="header" style={ui.searchTitle}>
              Update {farmerTypes[farmerType].label.toLowerCase()}
            </Text>
          </View>
        </View>
        <EntryInput
          label="Farmer ID or full name"
          labelStyle={ui.searchText}
          style={[styles.input, ui.searchText]}
          placeholder="Enter ID or full name"
          value={query}
          maxLength={100}
          returnKeyType="search"
          onSubmitEditing={() => void search()}
          onChange={resetSearch}
        />
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          disabled={busy}
          onPress={() => void search()}
        >
          <Text style={[styles.buttonLabel, ui.searchButtonText]}>
            {busy ? "Searching" : "Search"}
          </Text>
        </Pressable>
        {message ? (
          <Text accessibilityLiveRegion="polite" style={ui.searchText}>
            {message}
          </Text>
        ) : null}
        {results.map((farmer) => (
          <Pressable
            key={
              "fodder" in farmer
                ? `${farmer.id}:${farmer.fodder.id}`
                : farmer.id
            }
            accessibilityRole="button"
            accessibilityLabel={`View ${farmer.name}, ID ${farmer.national_id}`}
            style={[styles.row, ui.resultRow]}
            onPress={() => setPreview(farmer)}
          >
            <View style={ui.resultName}>
              <Text style={ui.resultTitle}>{farmer.name}</Text>
              <Text style={ui.searchLink}>
                {farmer.national_id} ·{" "}
                {("fodder" in farmer
                  ? farmer.fodder.county
                  : farmer.registration.county) || "County not recorded"}
              </Text>
              {"fodder" in farmer && (
                <Text style={ui.searchLink}>
                  {farmer.fodder.name || `Fodder group #${farmer.fodder.id}`}
                </Text>
              )}
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={20}
              color={colors.accent}
            />
          </Pressable>
        ))}
      </View>
    </>
  );
}

function detailText(value: unknown, fallback = "Not recorded"): string {
  if (typeof value === "number") return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const entries = value.map((item) => detailText(item, "")).filter(Boolean);
    if (entries.length) return entries.join(", ");
  }
  return fallback;
}

function tagNumbers(value: unknown) {
  const tags = detailText(value, "");
  return tags && !/^(?:0+|n\/?a|none|not tagged)$/i.test(tags)
    ? tags
    : "Not tagged";
}

function recordDetails(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function recordedCount(value: unknown) {
  const text = detailText(value, "");
  return /^\d+$/.test(text) && Number.isSafeInteger(Number(text))
    ? Number(text)
    : null;
}

function FarmerSummary({
  farmer,
  notice,
  onEdit,
}: {
  farmer: FarmerUpdateTarget;
  notice: string;
  onEdit: () => void;
}) {
  const { styles, mode, colors } = useTheme();
  const ui = landingStyles[mode];
  const fodder = "fodder" in farmer ? farmer.fodder : null;
  const registration = "registration" in farmer ? farmer.registration : null;
  const details = registration?.details ?? {};
  const goats = recordDetails(details.goats);
  const ages = recordDetails(details.ageDistribution);
  const maleGoats = recordedCount(goats.male);
  const femaleGoats = recordedCount(goats.female);
  const totalGoats =
    recordedCount(goats.total ?? details.goats) ??
    (maleGoats !== null && femaleGoats !== null
      ? maleGoats + femaleGoats
      : null);
  const sheep = recordedCount(details.sheep);
  const cattle = recordedCount(details.cattle);
  const totalAnimals =
    totalGoats !== null && sheep !== null && cattle !== null
      ? totalGoats + sheep + cattle
      : null;
  const reviewStatus =
    farmer.update_status &&
    {
      pending: "Your latest update is awaiting approval.",
      approved: "Your latest update was approved.",
      rejected: "Your latest update was declined.",
    }[farmer.update_status];
  const address = [
    ["County", fodder?.county ?? registration?.county],
    ["Subcounty", fodder?.subcounty ?? details.subcounty],
    ["Location", fodder?.location ?? registration?.location],
  ] as const;
  const sections = fodder
    ? ([
        {
          title: "Fodder farmer details",
          icon: "sprout-outline",
          color: "#21543D",
          columns: 2,
          rows: [
            ["Fodder group", fodder.name || `Group #${fodder.id}`],
            ["Age", fodder.age],
            ["Ward", fodder.ward],
          ],
        },
      ] as const)
    : ([
        {
          title: "Animal census",
          icon: "clipboard-list-outline",
          color: "#084877",
          columns: 3,
          rows: [
            ["Total animals", totalAnimals],
            ["Male goats", goats.male],
            ["Female goats", goats.female],
            ["Total goats", totalGoats],
            ["Total sheep", details.sheep],
            ["Cattle", details.cattle],
            ["Goats aged 1–4", ages["1-4"]],
            ["Goats aged 5–8", ages["5-8"]],
            ["Goats in age band 8+", ages["8+"]],
          ],
        },
        {
          title: "Animal health",
          icon: "medical-bag",
          color: "#276B60",
          columns: 2,
          rows: [
            ["Vaccinated", details.vaccinated],
            ["Last vaccination date", details.vaccinationDate],
            ["Dewormed", details.dewormed],
            ["Last deworming date", details.dewormingDate],
            ["Vaccines", details.vaccines],
          ],
        },
        {
          title: "Breeding",
          icon: "gender-male-female",
          color: "#775022",
          columns: 2,
          rows: [
            ["Male breeds received", detailText(details.maleBreeds, "0")],
            ["Female breeds received", detailText(details.femaleBreeds, "0")],
            ["Male breed tags", tagNumbers(details.tugNumberMale)],
            ["Female breed tags", tagNumbers(details.tugNumberFemale)],
            ["Male young ones", detailText(details.newBreedsMale, "0")],
            ["Female young ones", detailText(details.newBreedsFemale, "0")],
            ["Bucks served", detailText(details.bucksServed, "0")],
          ],
        },
        {
          title: "Animal tagging",
          icon: "tag-outline",
          color: "#604B76",
          columns: 2,
          rows: [["Tag numbers", tagNumbers(details.tugNumber)]],
        },
      ] as const);

  return (
    <>
      <View style={ui.addressRow}>
        <View style={ui.addressIcon} accessible={false}>
          <MaterialCommunityIcons
            name="map-search-outline"
            size={21}
            color={colors.accent}
          />
        </View>
        {address.map(([label, value]) => (
          <View key={label} style={ui.addressCell}>
            <Text style={ui.detailLabel}>{label}</Text>
            <Text style={ui.detailValue}>{detailText(value)}</Text>
          </View>
        ))}
      </View>
      {sections.map(({ title, icon, color, columns, rows }) => (
        <View key={title}>
          <View style={[ui.sectionHeading, { backgroundColor: color }]}>
            <MaterialCommunityIcons name={icon} size={17} color="#FFFFFF" />
            <Text accessibilityRole="header" style={ui.sectionTitle}>
              {title}
            </Text>
          </View>
          {rows
            .filter((_, index) => index % columns === 0)
            .map(([label], rowIndex) => (
              <View
                key={label}
                style={[ui.detailRow, rowIndex % 2 === 1 && ui.alternateRow]}
              >
                {rows
                  .slice(rowIndex * columns, (rowIndex + 1) * columns)
                  .map(([label, value]) => (
                    <View
                      key={label}
                      style={[ui.detailCell, columns === 3 && ui.censusCell]}
                    >
                      <Text
                        style={[
                          ui.detailLabel,
                          columns === 3 && ui.censusLabel,
                        ]}
                      >
                        {label}
                      </Text>
                      <Text
                        style={[
                          ui.detailValue,
                          columns === 3 && ui.censusValue,
                        ]}
                      >
                        {detailText(
                          value,
                          columns === 3 ? "—" : "Not recorded",
                        )}
                      </Text>
                    </View>
                  ))}
              </View>
            ))}
        </View>
      ))}
      <View style={ui.summaryActions}>
        {reviewStatus && <Text style={ui.searchLink}>{reviewStatus}</Text>}
        {notice ? (
          <Text accessibilityLiveRegion="polite" style={ui.searchText}>
            {notice}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={onEdit}
        >
          <Text style={[styles.buttonLabel, ui.searchButtonText]}>
            Update this farmer’s details
          </Text>
        </Pressable>
      </View>
    </>
  );
}

const landingStyles = themedStyles((colors) =>
  StyleSheet.create({
    landing: {
      flexGrow: 1,
      marginTop: 12,
      marginBottom: -24,
      padding: 0,
      gap: 0,
      overflow: "hidden",
    },
    options: { gap: 14, padding: 18 },
    greeting: { alignItems: "center", gap: 4 },
    greetingTitle: {
      color: colors.ink,
      fontSize: 21,
      fontWeight: "600",
      textAlign: "center",
    },
    greetingBody: {
      color: colors.muted,
      fontSize: 14,
      textAlign: "center",
    },
    headingRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    heading: {
      flexShrink: 1,
      color: colors.ink,
      fontSize: 16,
      fontWeight: "400",
      textAlign: "center",
    },
    option: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 70,
      backgroundColor: "#DF8609",
      borderRadius: 14,
      overflow: "hidden",
    },
    pressed: { opacity: 0.82 },
    iconTile: {
      alignSelf: "stretch",
      width: "28%",
      borderTopRightRadius: 34,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 6,
      paddingVertical: 8,
      gap: 4,
      backgroundColor: "#080F49",
    },
    optionCopy: {
      flex: 1,
      paddingHorizontal: 6,
      paddingVertical: 6,
      alignItems: "center",
      gap: 2,
    },
    optionAction: { color: "#211507", fontSize: 11 },
    optionLabel: {
      color: "#211507",
      fontSize: 22,
      fontWeight: "400",
      textAlign: "center",
    },
    arrow: { marginRight: 12 },
    footer: {
      flexGrow: 1,
      gap: 8,
      paddingHorizontal: 24,
      paddingVertical: 16,
      borderTopLeftRadius: 42,
      borderTopRightRadius: 42,
      backgroundColor: "#DF8609",
    },
    footerCopy: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    footerTitle: {
      color: "#211507",
      fontSize: 20,
      fontWeight: "700",
      textAlign: "center",
      textDecorationLine: "underline",
    },
    footerBody: { flex: 1, color: "#211507", fontSize: 17, lineHeight: 23 },
    backButton: {
      marginTop: 8,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 44,
      paddingHorizontal: 20,
      backgroundColor: "#080F49",
      borderRadius: 12,
    },
    backLabel: { color: "#FFFFFF", fontSize: 15 },
    searchCard: { gap: 12 },
    submissionBackdrop: {
      flex: 1,
      justifyContent: "center",
      padding: 24,
      backgroundColor: "#101B15A6",
    },
    submissionCard: {
      width: "100%",
      maxWidth: 420,
      alignSelf: "center",
      alignItems: "center",
    },
    submissionName: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 22,
      textAlign: "center",
    },
    submissionMessage: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 15,
      textAlign: "center",
    },
    submissionNote: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 11,
      textAlign: "center",
    },
    searchHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
    selectedBanner: { minHeight: 62, borderRadius: 0 },
    selectedIcon: { paddingVertical: 6, borderTopRightRadius: 0 },
    selectedCopy: {
      flex: 1,
      minWidth: 0,
      alignItems: "flex-start",
      paddingHorizontal: 10,
      paddingVertical: 8,
      gap: 2,
    },
    selectedTitle: {
      maxWidth: "100%",
      color: "#211507",
      fontFamily: "Montserrat_700Bold",
      fontSize: 22,
      textAlign: "left",
    },
    selectedContactRow: {
      maxWidth: "100%",
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 4,
    },
    selectedContact: {
      flexShrink: 1,
      minWidth: 0,
      color: "#211507",
      fontFamily: "Manrope_500Medium",
      fontSize: 13,
      textAlign: "left",
    },
    selectedPhone: { textAlign: "right" },
    selectedId: { fontFamily: "Manrope_700Bold" },
    searchBack: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    searchHeading: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    searchTitle: {
      flexShrink: 1,
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 20,
    },
    searchText: {
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 16,
      fontWeight: "normal",
    },
    searchLink: {
      color: colors.accent,
      fontFamily: "Manrope_500Medium",
      fontSize: 15,
    },
    searchButtonText: {
      fontFamily: "Inter_600SemiBold",
      fontSize: 16,
      fontWeight: "normal",
    },
    resultName: { flex: 1, gap: 3 },
    resultTitle: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 18,
    },
    resultRow: {
      minHeight: 60,
      paddingVertical: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    summaryCard: {
      overflow: "hidden",
      borderBottomLeftRadius: 12,
      borderBottomRightRadius: 12,
      backgroundColor: colors.surface,
    },
    addressRow: {
      flexDirection: "row",
      paddingHorizontal: 6,
      paddingVertical: 12,
    },
    addressIcon: {
      alignSelf: "center",
      alignItems: "center",
      justifyContent: "center",
      width: 34,
      height: 34,
      marginHorizontal: 4,
      borderRadius: 9,
      backgroundColor: colors.tint,
    },
    addressCell: { flex: 1, minWidth: 0, gap: 4, paddingHorizontal: 4 },
    sectionHeading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    sectionTitle: {
      color: "#FFFFFF",
      fontSize: 14,
      fontFamily: "Inter_600SemiBold",
      textTransform: "uppercase",
    },
    detailRow: { flexDirection: "row" },
    alternateRow: { backgroundColor: colors.soft },
    detailCell: {
      flex: 1,
      minWidth: 0,
      gap: 3,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    censusCell: {
      alignItems: "center",
      paddingHorizontal: 4,
      paddingVertical: 7,
    },
    censusLabel: { textAlign: "center" },
    censusValue: {
      fontFamily: "Manrope_700Bold",
      fontSize: 19,
      textAlign: "center",
      fontVariant: ["tabular-nums"],
    },
    detailLabel: {
      color: colors.muted,
      fontSize: 11,
      fontFamily: "Inter_600SemiBold",
      textTransform: "uppercase",
    },
    detailValue: {
      color: colors.ink,
      fontSize: 13,
      fontFamily: "Inter_600SemiBold",
    },
    summaryActions: { gap: 12, padding: 14 },
  }),
);
