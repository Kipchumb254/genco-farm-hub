import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { z } from "zod";

import { enrollmentStepError } from "../lib/enrollment-validation";
import { formatFarmerName } from "../lib/farmer-name";
import { today } from "../lib/local-date";
import { nairobiDate } from "../lib/nairobi-time";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { findEnrollmentDuplicate, storage } from "../sync/storage";
import type { EditableFarmer } from "../sync/types";
import { EnrollmentSteps } from "./enrollment-steps";
import { EntryInput } from "./entry-input";
import {
  GeographyFields,
  fieldSettingsDraft,
  officialFieldSettings,
  registrationContext,
  type FieldSettings,
} from "./field-settings";
import { OptionPicker } from "./option-picker";
import { themedStyles, useTheme } from "./theme";
import { VaccineChoices } from "./vaccine-choices";

const sections = [
  {
    name: "Herd and breeding",
    fields: [
      ["maleGoats", "Male goats", "number"],
      ["femaleGoats", "Female goats", "number"],
      ["sheep", "Sheep", "number"],
      ["cattle", "Cattle", "number"],
      ["age1to4", "Goats aged 1–4", "number"],
      ["age5to8", "Goats aged 5–8", "number"],
      ["age8plus", "Goats in age band 8+", "number"],
      ["bucksServed", "Bucks served", "number"],
      ["maleBreeds", "Total male breeds given", "number"],
      ["tugNumberMale", "Male breed tag numbers (comma-separated)", "text"],
      ["femaleBreeds", "Female breeds received", "number"],
      ["tugNumberFemale", "Female breed tag numbers (comma-separated)", "text"],
      ["newBreedsMale", "Male offspring", "number"],
      ["newBreedsFemale", "Female offspring", "number"],
    ],
  },
  {
    name: "Animal health",
    fields: [
      ["vaccinated", "Vaccinated", "yesno"],
      ["vaccinationDate", "Vaccination date", "date"],
      ["vaccines", "Vaccines administered", "vaccines"],
      ["dewormed", "Dewormed", "yesno"],
      ["dewormingDate", "Deworming date", "date"],
      ["tugNumber", "Tag number", "text"],
    ],
  },
  {
    name: "Household and participation",
    fields: [
      ["age", "Farmer age", "number"],
      ["registeringAs", "Registering as", "text"],
      ["groupName", "Group name", "text"],
      ["householdRole", "Household role", "text"],
      ["animalManager", "Animal manager", "text"],
      ["livestockOwnership", "Livestock ownership", "text"],
      ["saleDecision", "Who decides when to sell?", "text"],
      ["offtakerNegotiator", "Who negotiates with offtakers?", "text"],
      ["incomeControl", "Who controls livestock income?", "text"],
      ["livestockInsurance", "Livestock insurance", "text"],
      ["marketInformation", "Market information", "text"],
      ["trainingInterest", "Training interest", "text"],
    ],
  },
] as const;

const updateSections = [
  {
    key: "farmer",
    title: "Farmer details",
    icon: "account-outline",
    fields: [],
  },
  {
    key: "census",
    title: "Animal census",
    icon: "clipboard-list-outline",
    fields: sections[0].fields.slice(0, 4),
  },
  {
    key: "health",
    title: "Animal Health",
    icon: "medical-bag",
    fields: sections[1].fields.slice(0, -1),
  },
  {
    key: "breeding",
    title: "Breeding",
    icon: "gender-male-female",
    fields: sections[0].fields.filter(([key]) =>
      [
        "maleBreeds",
        "bucksServed",
        "newBreedsMale",
        "newBreedsFemale",
      ].includes(key),
    ),
  },
  {
    key: "tagging",
    title: "Animal tagging",
    icon: "tag-outline",
    fields: sections[1].fields.slice(-1),
  },
] as const;
type UpdateSection = (typeof updateSections)[number]["key"];
const tagsPerPage = 12;
type HealthDate = "vaccinationDate" | "dewormingDate";

const datePattern = z.iso.date();
const identity = z.object({
  name: z.string().trim().min(1).max(200),
  nationalId: z.string().regex(/^(?:0|[0-9]{4,10})?$/),
  phone: z.string().regex(/^(?:0|0[17][0-9]{8})?$/),
  gender: z.enum(["Female", "Male", "Other"]),
  date: datePattern,
});

const identityError =
  "Enter a name, gender, and valid registration date. If supplied, use 4 to 10 digits for the ID and a 07XXXXXXXX or 01XXXXXXXX phone number. Use 0 when unavailable.";

const updateIdentity = identity.omit({ date: true }).partial();

function normalizedIdentity(form: Record<string, string>) {
  const nationalId = (form.nationalId ?? "").replace(/\s/g, "");
  const phone = (form.phone ?? "")
    .trim()
    .replace(/[\s-]/g, "")
    .replace(/^\+?254/, "0");
  return {
    name: formatFarmerName(form.name ?? ""),
    gender: form.gender,
    nationalId: nationalId === "0" ? "" : nationalId,
    phone: phone === "0" ? "" : phone,
  };
}

function readIdentity(form: Record<string, string>) {
  return identity.safeParse({ ...normalizedIdentity(form), date: form.date });
}

function fieldError(label: string, type: string, value: string, key: string) {
  if (
    type === "number" &&
    (!/^\d{1,7}$/.test(value) || (key === "age" && Number(value) > 130))
  ) {
    return `${label} must be a valid whole number.`;
  }
  if (type === "date" && !datePattern.safeParse(value).success)
    return `${label} must use YYYY-MM-DD.`;
  return "";
}

function initialForm(existing?: EditableFarmer): Record<string, string> {
  if (!existing) return {};
  const { registration } = existing;
  const details = registration.details;
  const form: Record<string, string> = {
    name: existing.name,
    nationalId: existing.national_id,
    phone: existing.phone,
    gender:
      (
        {
          male: "Male",
          m: "Male",
          female: "Female",
          f: "Female",
          other: "Other",
        } as Record<string, string>
      )[existing.gender.trim().toLowerCase()] ?? existing.gender.trim(),
  };

  for (const { fields } of sections) {
    for (const [key, , type] of fields) {
      const value = details[key];
      if (type === "yesno" && typeof value === "boolean")
        form[key] = value ? "Yes" : "No";
      if (type === "number" && /^\d{1,7}$/.test(String(value)))
        form[key] = String(value);
      if (type === "text" && typeof value === "string") form[key] = value;
      if (type === "text" && typeof value === "number")
        form[key] = String(value);
      if (type === "text" && Array.isArray(value))
        form[key] = value
          .filter((tag) => typeof tag === "string" || typeof tag === "number")
          .join(", ");
      if (type === "date" && datePattern.safeParse(value).success)
        form[key] = String(value);
    }
  }
  if (Array.isArray(details.vaccines))
    form.vaccines = details.vaccines
      .filter((value) => typeof value === "string")
      .join(", ");
  else if (typeof details.vaccines === "string")
    form.vaccines = details.vaccines;
  const goats = details.goats as
    | { male?: unknown; female?: unknown }
    | undefined;
  const ages = details.ageDistribution as Record<string, unknown> | undefined;
  for (const [key, value] of [
    ["maleGoats", goats?.male],
    ["femaleGoats", goats?.female],
    ["age1to4", ages?.["1-4"]],
    ["age5to8", ages?.["5-8"]],
    ["age8plus", ages?.["8+"]],
  ] as const) {
    if (/^\d{1,7}$/.test(String(value))) form[key] = String(value);
  }
  form.tugNumberMale?.split(",").forEach((tag, index) => {
    const value = tag.trim();
    form[`maleTag:${index}`] = value === "0" ? "" : value;
  });
  return form;
}

export function FarmerRegistration({
  profile,
  context,
  existing,
  onUpdated,
  onPageChange,
}: {
  profile: Profile;
  context: FieldSettings;
  existing?: EditableFarmer;
  onUpdated?: (synced: boolean) => void;
  onPageChange?: () => void;
}) {
  const { styles, mode, colors } = useTheme();
  const confirmation = confirmationThemes[mode];
  const editor = updateThemes[mode];
  const [original] = useState(() => initialForm(existing));
  const [form, setForm] = useState(original);
  const [address, setAddress] = useState<FieldSettings | null>(null);
  const [genderPickerOpen, setGenderPickerOpen] = useState(false);
  const [openHealthDate, setOpenHealthDate] = useState<HealthDate | null>(null);
  const [updateSection, setUpdateSection] = useState<UpdateSection | null>(
    null,
  );
  const [error, setError] = useState("");
  const [enrollment, setEnrollment] = useState<{
    name: string;
    synced: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  const [tagPage, setTagPage] = useState(0);
  const maleCount = /^\d{1,7}$/.test(form.maleBreeds ?? "")
    ? Number(form.maleBreeds)
    : 0;
  const firstTag = tagPage * tagsPerPage;

  const stepToUpdate = updateSections.find(({ key }) => key === updateSection);
  const registration = existing?.registration;
  const originalAddress = registration
    ? fieldSettingsDraft(
        {
          programmeId: context.programmeId,
          county: registration.county,
          subcounty: String(registration.details.subcounty ?? ""),
          ward: String(registration.details.ward ?? ""),
          location: registration.location,
        },
        true,
      )
    : null;

  function update(key: string, value: string) {
    if (key === "maleBreeds") setTagPage(0);
    if (
      value === "No" &&
      ((key === "vaccinated" && openHealthDate === "vaccinationDate") ||
        (key === "dewormed" && openHealthDate === "dewormingDate"))
    ) {
      setOpenHealthDate(null);
    }
    setForm((prior) => ({
      ...prior,
      [key]: key === "name" ? formatFarmerName(value) : value,
      ...(!existing && key === "vaccinated" && value !== "Yes"
        ? { vaccines: "", vaccinationDate: "" }
        : {}),
      ...(!existing && key === "dewormed" && value !== "Yes"
        ? { dewormingDate: "" }
        : {}),
      ...(!existing && key === "registeringAs" && value === "New"
        ? { groupName: "" }
        : {}),
    }));
    setError("");
  }

  function changePage(next: number) {
    setError("");
    setStep(next);
    onPageChange?.();
  }

  function nextPage() {
    const today = nairobiDate(new Date());
    const enrollment = { ...form, date: today };
    const incomplete = enrollmentStepError(step, enrollment, today);
    if (incomplete) {
      Alert.alert("Complete this step", incomplete);
      return;
    }
    if (step === 0 && !readIdentity(enrollment).success) {
      Alert.alert("Check farmer details", identityError);
      return;
    }
    const fields =
      step === 0
        ? sections[2].fields.filter(([key]) => key === "age")
        : [...sections[0].fields, ...sections[1].fields];
    for (const [key, label, type] of fields) {
      const value = form[key]?.trim();
      const error = value && fieldError(label, type, value, key);
      if (error) {
        Alert.alert("Check this field", error);
        return;
      }
    }
    changePage(step + 1);
  }

  async function save() {
    if (saving) return;
    setError("");
    const submittedAt = new Date();
    const today = nairobiDate(submittedAt);
    const submittedForm = existing ? form : { ...form, date: today };
    if (!existing) {
      for (const page of [0, 1, 2]) {
        const invalid = enrollmentStepError(page, submittedForm, today);
        if (invalid) {
          if (step !== page) changePage(page);
          setError(invalid);
          return;
        }
      }
    }
    const parsed = existing ? null : readIdentity(submittedForm);
    if (parsed && !parsed.success) {
      changePage(0);
      setError(identityError);
      return;
    }
    const changed = (key: string) =>
      (original[key] ?? "") !== (form[key] ?? "");
    const addressChanged =
      updateSection === "farmer" &&
      address &&
      originalAddress &&
      (["county", "subcounty", "ward", "location"] as const).some(
        (key) => address[key] !== originalAddress[key],
      );
    const validAddress = addressChanged && officialFieldSettings(address);
    if (addressChanged && !validAddress) {
      setError(
        "Select a county, subcounty, ward, and location for this farmer, or cancel the location change.",
      );
      return;
    }
    const details: Record<string, unknown> = {};
    const fields = existing
      ? (stepToUpdate?.fields ?? [])
      : sections.flatMap(({ fields }) => [...fields]);
    for (const [key, label, type] of fields) {
      const value = form[key]?.trim();
      if (!value || (existing && !changed(key))) {
        if (existing && !value && changed(key)) details[key] = null;
        continue;
      }
      const invalid = fieldError(label, type, value, key);
      if (invalid) {
        if (!existing) changePage(key === "age" ? 0 : 1);
        setError(invalid);
        return;
      }
      details[key] =
        type === "number"
          ? Number(value)
          : type === "yesno"
            ? value === "Yes"
            : value;
    }

    if (typeof details.vaccines === "string")
      details.vaccines = details.vaccines
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    if (
      updateSection === "breeding" &&
      (changed("maleBreeds") ||
        Object.keys(form).some(
          (key) => key.startsWith("maleTag:") && changed(key),
        ))
    ) {
      const tags = Object.entries(form)
        .filter(
          ([key, value]) =>
            key.startsWith("maleTag:") &&
            Number(key.slice(8)) < maleCount &&
            value.trim(),
        )
        .sort(
          ([left], [right]) => Number(left.slice(8)) - Number(right.slice(8)),
        )
        .map(([, value]) => value.trim());
      if (
        tags.length !== maleCount ||
        tags.some((tag) => tag === "0" || tag.includes(",")) ||
        new Set(tags.map((tag) => tag.toLowerCase())).size !== tags.length
      ) {
        setError("Enter one distinct tag number for each male breed given.");
        return;
      }
      details.tugNumberMale = tags.length ? tags.join(", ") : null;
    }
    if (details.maleGoats !== undefined || details.femaleGoats !== undefined) {
      const male = Number(form.maleGoats || 0);
      const female = Number(form.femaleGoats || 0);
      details.goats =
        existing && !form.maleGoats && !form.femaleGoats
          ? null
          : { male, female, total: male + female };
      delete details.maleGoats;
      delete details.femaleGoats;
    }
    if (
      ["age1to4", "age5to8", "age8plus"].some(
        (key) => details[key] !== undefined,
      )
    ) {
      const ages = Object.fromEntries(
        [
          ["1-4", form.age1to4],
          ["5-8", form.age5to8],
          ["8+", form.age8plus],
        ]
          .filter(([, value]) => value)
          .map(([key, value]) => [key, Number(value)]),
      );
      details.ageDistribution = Object.keys(ages).length ? ages : null;
    }
    delete details.age1to4;
    delete details.age5to8;
    delete details.age8plus;

    setSaving(true);
    try {
      if (existing) {
        if (!stepToUpdate) return;
        const identityFields = normalizedIdentity(form);
        const identityChanges = updateIdentity.safeParse(
          updateSection === "farmer"
            ? Object.fromEntries(
                Object.entries(identityFields).filter(([key]) => changed(key)),
              )
            : {},
        );
        if (!identityChanges.success) {
          setError(
            "Check the farmer’s name, gender, national ID, or phone number.",
          );
          return;
        }
        const { nationalId, ...person } = identityChanges.data;
        if (nationalId === "") {
          setError("Enter a replacement national ID number.");
          return;
        }
        if (
          !validAddress &&
          !Object.keys(details).length &&
          !Object.keys(identityChanges.data).length
        ) {
          setError("Make a change in this section before submitting.");
          return;
        }
        const synced = await saveOperation(profile, "farmer.update", {
          farmer_id: existing.id,
          registration_id: existing.registration.id,
          farmer_updated_at: existing.updated_at,
          registration_updated_at: existing.registration.updated_at,
          ...person,
          ...(nationalId ? { national_id: nationalId } : {}),
          field_context: registrationContext(context),
          registration: {
            details,
            ...(validAddress
              ? { geography: registrationContext(validAddress) }
              : {}),
          },
        });
        onUpdated?.(synced);
        return;
      }
      if (!parsed?.success) return;
      const { nationalId: id, phone, name, gender, date } = parsed.data;
      if (await findEnrollmentDuplicate(await storage(profile), id, phone)) {
        setError("A farmer with these details has already been enrolled.");
        return;
      }
      const synced = await saveOperation(profile, "farmer.upsert", {
        name,
        gender,
        phone,
        national_id: id || null,
        updated_at: submittedAt.toISOString(),
        registration: {
          ...registrationContext(context),
          date,
          details: { ...details, registeredAt: submittedAt.toISOString() },
        },
      });
      setEnrollment({ name, synced });
      onPageChange?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the farmer details. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  const renderInput = (key: string, label: string, type = "text") => (
    <EntryInput
      key={key}
      label={label}
      labelStyle={editor.fieldLabel}
      style={[styles.input, editor.fieldValue]}
      value={form[key] ?? ""}
      editable={!saving}
      onChange={(value) => update(key, value)}
      maxLength={type === "date" ? 10 : type === "number" ? 10 : 200}
      placeholder={type === "date" ? "YYYY-MM-DD" : undefined}
      keyboardType={
        type === "number"
          ? "numeric"
          : key === "phone"
            ? "phone-pad"
            : "default"
      }
    />
  );
  const choices = (key: string, options: readonly string[]) => (
    <View style={styles.choices}>
      {options.map((option) => (
        <Pressable
          key={option}
          accessibilityRole="button"
          accessibilityState={{ selected: form[key] === option }}
          style={[styles.chip, form[key] === option && styles.selectedChip]}
          onPress={() => update(key, option)}
        >
          <Text style={editor.healthLabel}>{option}</Text>
        </Pressable>
      ))}
    </View>
  );

  function healthDateOptions(key: HealthDate) {
    return {
      value: form[key] ? new Date(`${form[key]}T12:00:00`) : new Date(),
      maximumDate: new Date(),
      onValueChange: (_event: unknown, date: Date) => update(key, today(date)),
    };
  }

  function healthDateField(key: HealthDate, label: string) {
    return (
      <View style={editor.columnContent}>
        <Text style={editor.healthLabel}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={form[key] ? `${label}, ${form[key]}` : label}
          disabled={saving}
          style={[styles.input, editor.select, editor.healthDate]}
          onPress={() => {
            if (Platform.OS === "android") {
              DateTimePickerAndroid.open({
                ...healthDateOptions(key),
                mode: "date",
              });
            } else {
              setOpenHealthDate(openHealthDate === key ? null : key);
            }
          }}
        >
          <Text style={[editor.healthLabel, editor.selectText]}>
            {form[key] || "Select date"}
          </Text>
          <MaterialCommunityIcons
            name="calendar-blank-outline"
            size={15}
            color={colors.accent}
          />
        </Pressable>
      </View>
    );
  }

  const feedback = error ? (
    <Text accessibilityLiveRegion="polite" style={styles.error}>
      {error}
    </Text>
  ) : null;

  if (enrollment) {
    function enrollAnother() {
      setEnrollment(null);
      setForm({});
      changePage(0);
    }

    return (
      <Modal animationType="fade" onRequestClose={enrollAnother}>
        <ScrollView contentContainerStyle={confirmation.screen}>
          <View style={[styles.card, confirmation.card]}>
            <View style={confirmation.iconRing}>
              <View style={confirmation.icon}>
                <MaterialCommunityIcons name="check" size={32} color="white" />
              </View>
            </View>
            <Text
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={confirmation.title}
            >
              {enrollment.synced
                ? `${enrollment.name} enrolled successfully`
                : `${enrollment.name}’s registration saved on this device`}
            </Text>
            <Text style={confirmation.caption}>
              {enrollment.synced
                ? "Confirmed by the server"
                : "Will sync automatically when the server is reachable."}
            </Text>
            <Pressable
              accessibilityRole="button"
              style={confirmation.action}
              onPress={enrollAnother}
            >
              <Text style={confirmation.actionText}>
                Proceed to enroll another farmer
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </Modal>
    );
  }

  if (!existing) {
    return (
      <EnrollmentSteps
        context={context}
        step={step}
        form={form}
        onChange={update}
        onPrevious={() => changePage(step - 1)}
        onNext={nextPage}
        onSubmit={() => void save()}
        saving={saving}
        feedback={feedback}
      />
    );
  }

  return (
    <>
      <View style={[styles.card, editor.card]}>
        <Text accessibilityRole="header" style={editor.chooserTitle}>
          Choose farmer details to update
        </Text>
        {updateSections.map(({ key, title, icon }) => {
          const active = updateSection === key;
          const unchanged = updateSection !== null && !active;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: saving }}
              accessibilityLabel={unchanged ? title + ", unchanged" : title}
              disabled={saving}
              onPress={() => {
                if (active) return;
                setForm(original);
                setAddress(originalAddress);
                setTagPage(0);
                setOpenHealthDate(null);
                setUpdateSection(key);
                setError("");
              }}
              style={[editor.step, active && editor.activeStep]}
            >
              <View style={editor.stepIcon}>
                <MaterialCommunityIcons
                  name={icon}
                  size={21}
                  color={colors.accent}
                />
              </View>
              <Text style={editor.stepTitle}>{title}</Text>
              <MaterialCommunityIcons
                name={
                  unchanged
                    ? "check-circle-outline"
                    : active
                      ? "pencil-outline"
                      : "chevron-right"
                }
                size={22}
                color={colors.accent}
              />
            </Pressable>
          );
        })}
      </View>

      {stepToUpdate && (
        <View key={stepToUpdate.key} style={[styles.card, editor.card]}>
          <View style={editor.sectionTitle}>
            {updateSection === "health" && (
              <MaterialCommunityIcons
                name="medical-bag"
                size={18}
                color={colors.accent}
              />
            )}
            <Text
              accessibilityRole="header"
              style={
                updateSection === "health" ? editor.healthTitle : editor.title
              }
            >
              {stepToUpdate.title}
            </Text>
          </View>
          {updateSection === "farmer" && (
            <>
              <View style={editor.grid}>
                <View style={editor.column}>
                  {renderInput("name", "Full name")}
                </View>
                <View style={editor.column}>
                  <Text style={editor.fieldLabel}>Gender</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Gender, ${form.gender || "select gender"}`}
                    accessibilityState={{
                      expanded: genderPickerOpen,
                      disabled: saving,
                    }}
                    style={[styles.input, editor.select]}
                    disabled={saving}
                    onPress={() => setGenderPickerOpen(true)}
                  >
                    <Text style={[editor.fieldValue, editor.selectText]}>
                      {form.gender || "Select gender"}
                    </Text>
                    <MaterialCommunityIcons
                      name="chevron-down"
                      size={19}
                      color={colors.accent}
                    />
                  </Pressable>
                  {genderPickerOpen && (
                    <OptionPicker
                      compact
                      label="Gender"
                      options={["Female", "Male", "Other"]}
                      value={form.gender}
                      onClose={() => setGenderPickerOpen(false)}
                      onSelect={(value) => {
                        update("gender", value);
                        setGenderPickerOpen(false);
                      }}
                    />
                  )}
                </View>
                <View style={editor.column}>
                  {renderInput(
                    "nationalId",
                    existing.id_is_generated &&
                      form.nationalId === existing.national_id
                      ? "Genco ID"
                      : "National ID",
                    "number",
                  )}
                </View>
                <View style={editor.column}>
                  {renderInput("phone", "Phone number")}
                </View>
              </View>
              {address && (
                <GeographyFields
                  value={address}
                  onChange={setAddress}
                  cards
                  showSavedValues
                  locked={saving}
                />
              )}
            </>
          )}
          {updateSection === "health" && (
            <>
              <View style={editor.grid}>
                <View style={editor.column}>
                  <Text style={editor.healthLabel}>Vaccination status</Text>
                  {choices("vaccinated", ["Yes", "No"])}
                  {form.vaccinated === "Yes" &&
                    healthDateField(
                      "vaccinationDate",
                      "Update latest vaccination date",
                    )}
                </View>
                <View style={editor.column}>
                  <Text style={editor.healthLabel}>Deworming status</Text>
                  {choices("dewormed", ["Yes", "No"])}
                  {form.dewormed === "Yes" &&
                    healthDateField(
                      "dewormingDate",
                      "Update latest deworming date",
                    )}
                </View>
              </View>
              {Platform.OS === "ios" && openHealthDate && (
                <DateTimePicker
                  {...healthDateOptions(openHealthDate)}
                  mode="date"
                  display="spinner"
                />
              )}
              {form.vaccinated === "Yes" && (
                <View style={editor.column}>
                  <Text style={editor.healthLabel}>
                    Update latest vaccines administered
                  </Text>
                  <VaccineChoices
                    compact
                    value={form.vaccines ?? ""}
                    onChange={(value) => update("vaccines", value)}
                  />
                </View>
              )}
            </>
          )}
          {(updateSection === "census" || updateSection === "breeding") && (
            <View style={editor.grid}>
              {stepToUpdate.fields.map(([key, label, type]) => (
                <View key={key} style={editor.column}>
                  {renderInput(key, label, type)}
                </View>
              ))}
            </View>
          )}
          {updateSection === "breeding" && maleCount > 0 && (
            <>
              <Text style={editor.fieldLabel}>Male breed tag numbers</Text>
              <View style={editor.grid}>
                {Array.from(
                  { length: Math.min(tagsPerPage, maleCount - firstTag) },
                  (_, index) => {
                    const tagIndex = firstTag + index;
                    return (
                      <View key={tagIndex} style={editor.column}>
                        {renderInput(
                          `maleTag:${tagIndex}`,
                          `Tag number ${tagIndex + 1}`,
                        )}
                      </View>
                    );
                  },
                )}
              </View>
              {maleCount > tagsPerPage && (
                <View style={styles.row}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={tagPage === 0 || saving}
                    onPress={() => setTagPage(tagPage - 1)}
                  >
                    <Text style={editor.fieldLabel}>Previous tags</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={firstTag + tagsPerPage >= maleCount || saving}
                    onPress={() => setTagPage(tagPage + 1)}
                  >
                    <Text style={editor.fieldLabel}>Next tags</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
          {updateSection === "tagging" && (
            <>
              {renderInput("tugNumber", "Tag numbers (comma-separated)")}
              <Pressable
                accessibilityRole="button"
                style={editor.step}
                onPress={() => Alert.alert("This page is under maintenance")}
              >
                <MaterialCommunityIcons
                  name="camera-outline"
                  size={21}
                  color={colors.accent}
                />
                <Text style={editor.stepTitle}>Use AI to tag animals</Text>
              </Pressable>
            </>
          )}
          {feedback}
          <Text style={editor.caption}>
            Changes require administrator approval.
          </Text>
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            disabled={saving}
            onPress={() => void save()}
          >
            <Text style={styles.buttonLabel}>
              {saving ? "Submitting changes" : "Submit for admin approval"}
            </Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

const updateThemes = themedStyles((colors) =>
  StyleSheet.create({
    card: { gap: 12 },
    chooserTitle: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 12,
      textAlign: "center",
    },
    title: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 17,
    },
    fieldLabel: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontWeight: "normal",
      fontSize: 13,
    },
    fieldValue: {
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 15,
    },
    select: { flexDirection: "row", alignItems: "center", gap: 4 },
    selectText: { flex: 1 },
    sectionTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
    healthTitle: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 13,
    },
    healthLabel: {
      color: colors.ink,
      fontFamily: "Manrope_500Medium",
      fontSize: 11,
    },
    healthDate: { minHeight: 44, paddingHorizontal: 8, paddingVertical: 6 },
    columnContent: { gap: 5 },
    step: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 8,
      borderRadius: 9,
      backgroundColor: colors.soft,
    },
    activeStep: { backgroundColor: colors.tint },
    stepIcon: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 8,
      backgroundColor: colors.surface,
    },
    stepTitle: {
      flex: 1,
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
    },
    caption: { color: colors.muted, fontSize: 12 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    column: { flexBasis: "46%", flexGrow: 1, minWidth: 0, gap: 6 },
  }),
);

const confirmationThemes = themedStyles((colors) =>
  StyleSheet.create({
    screen: {
      flexGrow: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 22,
      backgroundColor: colors.tint,
    },
    card: {
      width: "100%",
      maxWidth: 460,
      alignItems: "center",
      paddingHorizontal: 24,
      paddingVertical: 32,
      borderRadius: 28,
      gap: 16,
      elevation: 3,
    },
    iconRing: { padding: 8, borderRadius: 40, backgroundColor: colors.tint },
    icon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#19864D",
    },
    title: {
      fontSize: 18,
      fontWeight: "500",
      lineHeight: 25,
      color: colors.ink,
      textAlign: "center",
    },
    caption: { fontSize: 13, color: colors.muted, textAlign: "center" },
    action: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 16,
      marginTop: 4,
      borderRadius: 12,
      backgroundColor: colors.accent,
    },
    actionText: {
      fontSize: 11,
      color: "white",
      fontWeight: "500",
      textAlign: "center",
    },
  }),
);
