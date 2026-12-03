import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { z } from "zod";

import { formatFarmerName } from "../lib/farmer-name";
import { nairobiDate } from "../lib/nairobi-time";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { EnrollmentFrame, useEnrollmentStyle } from "./enrollment-steps";
import { EntryInput } from "./entry-input";
import { registrationContext, type FieldSettings } from "./field-settings";
import { OptionPicker } from "./option-picker";

const pages = ["Farmer Details", "Fodder & Farm Info"];
const genders = ["Female", "Male"] as const;
const models = ["Leased land", "Sharing model", "Community owned"];
const memberSchema = z.object({
  name: z.string().trim().min(1, "Enter the farmer's name.").max(200),
  gender: z.enum(genders, { error: "Select a gender." }),
  age: z
    .string()
    .regex(/^\d{1,3}$/, "Enter a valid age.")
    .transform(Number)
    .refine((age) => age <= 130, "Enter a valid age."),
  national_id: z
    .string()
    .regex(
      /^(?:0|[0-9]{4,10}|GENC[0-9]{4,}|GEN-[A-Z0-9]{6}|GEN-FARM-[A-Z0-9]{1,11})?$/,
      "Enter a valid ID.",
    )
    .transform((id) => (id && id !== "0" ? id : null)),
  phone: z
    .string()
    .regex(/^(?:0|0[17][0-9]{8})$/, "Enter a valid phone number or 0.")
    .transform((phone) => (phone === "0" ? "" : phone)),
});
const blankMember = {
  name: "",
  phone: "",
  national_id: "",
  age: "",
  gender: "",
};
type Member = z.output<typeof memberSchema> & { key: number };

export function FodderEnrollment({
  profile,
  context,
  onPageChange,
  onConfirmationChange,
  onInputFocus,
}: {
  profile: Profile;
  context: FieldSettings;
  onPageChange: () => void;
  onConfirmationChange: (visible: boolean) => void;
  onInputFocus: () => void;
}) {
  const { colors, styles, ui, regular, strong } = useEnrollmentStyle();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(blankMember);
  const nextMemberKey = useRef(0);
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [acres, setAcres] = useState("");
  const [model, setModel] = useState("");
  const [picker, setPicker] = useState<"gender" | "model" | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<{
    farmers: number;
    county: string;
    location: string;
    synced: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  function goTo(next: number) {
    Keyboard.dismiss();
    setError("");
    setStep(next);
    onPageChange();
  }

  function changeMember(field: keyof typeof blankMember, value: string) {
    setDraft((current) => ({
      ...current,
      [field]: field === "name" ? formatFarmerName(value) : value,
    }));
    setError("");
  }

  function addFarmer() {
    const result = memberSchema.safeParse({
      ...draft,
      national_id: draft.national_id.replace(/\s/g, "").toUpperCase(),
      phone: draft.phone.replace(/[\s-]/g, "").replace(/^\+?254/, "0"),
    });
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    const farmer = result.data;
    if (
      members.some(
        (member) =>
          (farmer.phone && member.phone === farmer.phone) ||
          (farmer.national_id && member.national_id === farmer.national_id),
      )
    ) {
      setError(
        "A farmer with these details has already been added to this group.",
      );
      return;
    }
    const key = nextMemberKey.current++;
    setMembers((current) => [...current, { ...farmer, key }]);
    setDraft(blankMember);
    setError("");
    Keyboard.dismiss();
  }

  function next() {
    if (Object.values(draft).some((value) => value.trim())) {
      setError("Add the farmer you entered before continuing.");
      return;
    }
    if (!members.length) {
      setError("Add at least one farmer before continuing.");
      return;
    }
    goTo(1);
  }

  async function submit() {
    if (saving) return;
    if (!model) {
      setError("Select a model.");
      return;
    }
    if (
      !/^\d{1,7}(?:\.\d{1,2})?$/.test(acres.trim()) ||
      Number(acres) <= 0 ||
      Number(acres) > 1_000_000
    ) {
      setError("Enter a positive land size with up to two decimal places.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const synced = await saveOperation(profile, "fodder.enroll", {
        field_context: {
          ...registrationContext(context),
          date: nairobiDate(new Date()),
        },
        name: name.trim(),
        model,
        total_acres: acres.trim(),
        members: members.map(({ key, ...member }) => member),
      });
      setDraft(blankMember);
      setMembers([]);
      setName("");
      setModel("");
      setAcres("");
      setConfirmation({
        farmers: members.length,
        county: context.county,
        location: context.location,
        synced,
      });
      onConfirmationChange(true);
      goTo(0);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the fodder group.",
      );
    } finally {
      setSaving(false);
    }
  }

  function input(
    label: string,
    placeholder: string,
    value: string,
    onChange: (value: string) => void,
    maxLength: number,
    keyboardType?: TextInputProps["keyboardType"],
  ) {
    return (
      <EntryInput
        label={label}
        labelStyle={[ui.label, strong]}
        style={[ui.control, regular]}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        maxLength={maxLength}
        keyboardType={keyboardType}
        onFocus={onInputFocus}
        editable={!saving}
      />
    );
  }

  function dropdown(key: "gender" | "model", label: string, value: string) {
    return (
      <View style={ui.field}>
        <Text style={[ui.label, strong]}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={value ? label + ": " + value : label}
          disabled={saving}
          style={[ui.control, ui.dropdown]}
          onPress={() => {
            Keyboard.dismiss();
            setPicker(key);
          }}
        >
          <Text style={[ui.value, regular, !value && ui.placeholder]}>
            {value || label}
          </Text>
          <MaterialCommunityIcons
            name="chevron-down"
            size={19}
            color={colors.muted}
          />
        </Pressable>
      </View>
    );
  }

  if (confirmation) {
    const centered = { textAlign: "center", color: "#163528" } as const;
    return (
      <View style={confirmationStyles.screen}>
        <View style={confirmationStyles.summary}>
          <MaterialCommunityIcons
            name="check-circle"
            size={80}
            color="#19864D"
          />
          <Text
            accessibilityRole="header"
            style={[ui.formTitle, strong, centered]}
          >
            {confirmation.farmers}{" "}
            {confirmation.farmers === 1 ? "farmer" : "farmers"}
            {"\n"}
            {confirmation.synced ? (
              <Text style={confirmationStyles.successText}>
                Successfully enrolled!
              </Text>
            ) : (
              "Saved and queued for sync"
            )}
          </Text>
          <Text
            style={[
              styles.body,
              regular,
              centered,
              { width: "100%", fontSize: 14 },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
          >
            {`County: ${confirmation.county}  |  Location: ${confirmation.location}`}
          </Text>
        </View>
        <View
          style={[
            confirmationStyles.footer,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <View style={confirmationStyles.nextSteps}>
            <Text
              accessibilityRole="header"
              style={[ui.label, strong, confirmationStyles.stepsText]}
            >
              Next steps
            </Text>
            <View style={confirmationStyles.stepList}>
              {(
                [
                  ["shovel", "Land preparation"],
                  ["sprout-outline", "Planting"],
                  ["watering-can-outline", "Fodder nurturing"],
                  ["basket-outline", "Harvesting"],
                ] as const
              ).map(([icon, label]) => (
                <View key={label} style={confirmationStyles.step}>
                  <MaterialCommunityIcons
                    name={icon}
                    size={19}
                    color="#FFFFFF"
                  />
                  <Text
                    style={[styles.body, regular, confirmationStyles.stepsText]}
                  >
                    {label}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            style={confirmationStyles.enrollButton}
            hitSlop={10}
            onPress={() => {
              setConfirmation(null);
              onConfirmationChange(false);
              onPageChange();
            }}
          >
            <Text style={[regular, confirmationStyles.enrollText]}>
              Enroll other fodder farmers
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <EnrollmentFrame
      title="Fodder Farmers"
      context={context}
      pages={pages}
      step={step}
    >
      <View style={ui.sectionHeading}>
        <MaterialCommunityIcons
          name={step === 0 ? "account-outline" : "sprout-outline"}
          size={20}
          color={colors.accent}
        />
        <Text accessibilityRole="header" style={[ui.sectionTitle, strong]}>
          {pages[step]}
        </Text>
      </View>
      {step === 0 ? (
        <>
          {members.length < 100 && (
            <>
              {input(
                "Farmer name",
                "Enter farmer name",
                draft.name,
                (value) => changeMember("name", value),
                200,
              )}
              {dropdown("gender", "Select gender", draft.gender)}
              {input(
                "Age",
                "Enter age",
                draft.age,
                (value) => changeMember("age", value),
                3,
                "number-pad",
              )}
              {input(
                "ID number",
                "Enter national ID, Genco ID or 0",
                draft.national_id,
                (value) => changeMember("national_id", value),
                20,
              )}
              {input(
                "Phone number",
                "Enter phone number or 0",
                draft.phone,
                (value) => changeMember("phone", value),
                20,
                "phone-pad",
              )}
              <Pressable
                accessibilityRole="button"
                style={styles.button}
                onPress={addFarmer}
              >
                <Text style={[ui.primaryText, strong]}>Add Farmer</Text>
              </Pressable>
            </>
          )}
          {members.map((member, index) => (
            <View key={member.key} style={styles.row}>
              <View style={ui.primary}>
                <Text style={[ui.label, strong]}>{member.name}</Text>
                <Text style={[styles.body, regular]}>
                  {[
                    member.phone,
                    member.national_id,
                    member.gender,
                    `Age ${member.age}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${member.name}`}
                hitSlop={8}
                onPress={() => {
                  setMembers((items) =>
                    items.filter((_, position) => position !== index),
                  );
                  setError("");
                }}
              >
                <Text style={[styles.error, strong]}>Remove</Text>
              </Pressable>
            </View>
          ))}
        </>
      ) : (
        <>
          {input(
            "Fodder group name (optional)",
            "Enter group name",
            name,
            setName,
            200,
          )}
          {dropdown("model", "Select model", model)}
          {input(
            "Land size (acres)",
            "Enter total land size",
            acres,
            setAcres,
            10,
            "decimal-pad",
          )}
        </>
      )}
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      {step === 0 ? (
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={next}
        >
          <Text style={[ui.primaryText, strong]}>Next</Text>
        </Pressable>
      ) : (
        <View style={ui.actions}>
          <Pressable
            accessibilityRole="button"
            style={[styles.button, ui.previous]}
            disabled={saving}
            onPress={() => goTo(0)}
          >
            <Text style={[ui.previousText, strong]}>Previous</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={[styles.button, ui.primary, saving && ui.disabled]}
            disabled={saving}
            onPress={() => void submit()}
          >
            <Text style={[ui.primaryText, strong]}>
              {saving ? "Submitting" : "Submit"}
            </Text>
          </Pressable>
        </View>
      )}
      {picker && (
        <OptionPicker
          compact
          label={picker === "gender" ? "Select gender" : "Select model"}
          options={picker === "gender" ? [...genders] : models}
          value={picker === "gender" ? draft.gender : model}
          onSelect={(value) => {
            if (picker === "gender") changeMember("gender", value);
            else setModel(value);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </EnrollmentFrame>
  );
}

const confirmationOrange = "#AF730B";
const confirmationStyles = StyleSheet.create({
  screen: { flexGrow: 1 },
  summary: {
    flexGrow: 1,
    minHeight: 190,
    paddingBottom: 36,
    paddingTop: 24,
    paddingHorizontal: 24,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  footer: {
    width: "100%",
    minHeight: 340,
    borderTopLeftRadius: 64,
    borderTopRightRadius: 64,
    backgroundColor: confirmationOrange,
    paddingTop: 26,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 16,
  },
  successText: {
    fontFamily: "System",
    fontWeight: "800",
    fontSize: 28,
    lineHeight: 36,
  },
  nextSteps: { width: "100%", maxWidth: 320, alignItems: "center", gap: 8 },
  stepList: { gap: 8 },
  stepsText: { color: "#FFFFFF" },
  step: { flexDirection: "row", alignItems: "center", gap: 8 },
  enrollButton: {
    alignSelf: "center",
    backgroundColor: "#643600",
    borderRadius: 22,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  enrollText: { color: "#FFFFFF", textAlign: "center", fontSize: 11 },
});
