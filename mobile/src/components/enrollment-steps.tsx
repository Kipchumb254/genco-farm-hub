import { Montserrat_500Medium } from "@expo-google-fonts/montserrat/500Medium";
import { Montserrat_600SemiBold } from "@expo-google-fonts/montserrat/600SemiBold";
import { useFonts } from "expo-font";
import { VaccineChoices } from "./vaccine-choices";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  Image,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  useWindowDimensions,
  View,
} from "react-native";

import { censusMismatch, goatCounts } from "../lib/enrollment-livestock";
import { ownershipFields } from "../lib/enrollment-validation";
import { formatNairobiTime } from "../lib/nairobi-time";
import { today } from "../lib/local-date";
import { logo } from "./brand";
import { EntryInput } from "./entry-input";
import type { FieldSettings } from "./field-settings";
import { OptionPicker } from "./option-picker";
import { themedStyles, useTheme } from "./theme";

const formFonts = { Montserrat_500Medium, Montserrat_600SemiBold };
const enrollmentPages = ["Farmer", "Livestock", "Ownership"] as const;
const yesNo = ["Yes", "No"] as const;

type Picker = { key: string; label: string; options: readonly string[] };
type Props = {
  context: FieldSettings;
  step: number;
  form: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onSubmit: () => void;
  saving: boolean;
  feedback: ReactNode;
};

function RegistrationClock({
  county,
  regular,
  strong,
}: {
  county: string;
  regular: StyleProp<TextStyle>;
  strong: StyleProp<TextStyle>;
}) {
  const { mode } = useTheme();
  const ui = uiThemes[mode];
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={ui.registrationDate}>
      <Text style={[ui.label, strong]}>Date of registration</Text>
      <Text style={[ui.dateText, regular]}>
        {formatNairobiTime(now, county)}
      </Text>
    </View>
  );
}

export function EnrollmentSteps({
  context,
  step,
  form,
  onChange,
  onPrevious,
  onNext,
  onSubmit,
  saving,
  feedback,
}: Props) {
  const { colors, styles, ui, regular, strong } = useEnrollmentStyle();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 350;
  const [picker, setPicker] = useState<Picker | null>(null);
  const [showDate, setShowDate] = useState<string | null>(null);
  const counts = goatCounts(form);
  const incompleteCensus =
    step === 1 && (!counts || counts.census !== counts.distributed);

  function dateField(key: string, label: string) {
    const value = form[key];
    const dates = {
      value: value ? new Date(value + "T12:00:00") : new Date(),
      maximumDate: new Date(),
      onValueChange: (_event: unknown, date: Date) =>
        onChange(key, today(date)),
    };
    return (
      <View style={ui.field}>
        <Text style={[ui.label, strong]}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          style={[ui.control, ui.dropdown]}
          onPress={() => {
            Keyboard.dismiss();
            if (Platform.OS === "android")
              DateTimePickerAndroid.open({ ...dates, mode: "date" });
            else setShowDate(showDate === key ? null : key);
          }}
        >
          <Text style={[ui.value, regular, !value && ui.placeholder]}>
            {value || "Select date"}
          </Text>
          <MaterialCommunityIcons
            name="calendar-blank-outline"
            size={19}
            color={colors.muted}
          />
        </Pressable>
        {Platform.OS === "ios" && showDate === key && (
          <DateTimePicker {...dates} mode="date" display="spinner" />
        )}
      </View>
    );
  }

  const input = (
    key: string,
    label: string,
    placeholder: string,
    kind: "text" | "number" | "phone" | "date" = "text",
  ) => (
    <View key={key} style={ui.field}>
      <EntryInput
        label={label}
        labelStyle={[ui.label, strong]}
        labelAccessory={
          key === "name" && !!form.name?.trim() ? (
            <MaterialCommunityIcons
              name="check-circle"
              size={19}
              color={colors.accent}
              accessibilityLabel="Name entered"
            />
          ) : undefined
        }
        style={[ui.control, regular]}
        placeholder={placeholder}
        value={form[key] ?? ""}
        onChange={(value) => onChange(key, value)}
        keyboardType={
          kind === "number"
            ? "number-pad"
            : kind === "phone"
              ? "phone-pad"
              : "default"
        }
        maxLength={
          kind === "number" || kind === "date"
            ? 10
            : kind === "phone"
              ? 20
              : 200
        }
      />
    </View>
  );
  const dropdown = (
    key: string,
    label: string,
    placeholder: string,
    options: readonly string[],
  ) => (
    <View key={key} style={ui.field}>
      <Text style={[ui.label, strong]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={form[key] ? `${label}: ${form[key]}` : label}
        style={[ui.control, ui.dropdown]}
        onPress={() => {
          Keyboard.dismiss();
          setPicker({ key, label, options });
        }}
      >
        <Text style={[ui.value, regular, !form[key] && ui.placeholder]}>
          {form[key] || placeholder}
        </Text>
        <MaterialCommunityIcons
          name="chevron-down"
          size={19}
          color={colors.muted}
        />
      </Pressable>
    </View>
  );
  const row = (...children: ReactNode[]) =>
    compact ? <>{children}</> : <View style={ui.row}>{children}</View>;

  return (
    <EnrollmentFrame
      title="Livestock Farmer Registration"
      context={context}
      pages={enrollmentPages}
      step={step}
    >
      {step === 0 && (
        <>
          <View style={ui.sectionHeading}>
            <MaterialCommunityIcons
              name="account-outline"
              size={20}
              color={colors.accent}
            />
            <Text accessibilityRole="header" style={[ui.sectionTitle, strong]}>
              Farmer details
            </Text>
          </View>
          <RegistrationClock
            county={context.county}
            regular={regular}
            strong={strong}
          />
          {input("name", "Full name", "Enter full name")}
          {row(
            dropdown("gender", "Gender", "Select gender", ["Female", "Male"]),
            input("age", "Age", "Enter age", "number"),
          )}
          {dropdown(
            "householdRole",
            "Household role",
            "Select household role",
            ["Household Head", "Spouse", "Adult", "Other"],
          )}
          {dropdown(
            "registeringAs",
            "Registering as",
            "Select registering as",
            ["New", "Mixed gender group", "Women-only group"],
          )}
          {form.registeringAs?.endsWith("group") &&
            input(
              "groupName",
              "Group name",
              form.registeringAs === "Women-only group"
                ? "Enter women-only group name"
                : "Enter group name",
            )}
          {row(
            input("nationalId", "ID number", "Enter ID number or 0", "number"),
            input("phone", "Phone number", "Enter phone number or 0", "number"),
          )}
        </>
      )}

      {step === 1 && (
        <>
          <View style={ui.sectionHeading}>
            <MaterialCommunityIcons
              name="heart-pulse"
              size={20}
              color={colors.accent}
            />
            <Text accessibilityRole="header" style={[ui.sectionTitle, strong]}>
              Livestock &amp; Health
            </Text>
          </View>
          <Text style={[ui.subheading, strong]}>Animal census</Text>
          {row(
            input("maleGoats", "Male goats", "0", "number"),
            input("femaleGoats", "Female goats", "0", "number"),
          )}
          <Text style={[ui.subheading, strong]}>Goat age distribution</Text>
          {row(
            input("age1to4", "1–4 months", "0", "number"),
            input("age5to8", "5–8 months", "0", "number"),
            input("age8plus", "8+ months", "0", "number"),
          )}
          {counts && (
            <View style={ui.censusStatus}>
              <Text style={[ui.counter, regular]}>
                {counts.distributed} of {counts.census} goats assigned
              </Text>
              {counts.distributed !== counts.census && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[ui.countError, regular]}
                >
                  {censusMismatch}
                </Text>
              )}
            </View>
          )}
          {row(
            input("sheep", "Total sheep", "0", "number"),
            input("cattle", "Total cattle", "0", "number"),
          )}
          {dropdown("vaccinated", "Vaccinated", "Yes or No", yesNo)}
          {form.vaccinated === "Yes" && (
            <>
              <View style={ui.censusStatus}>
                <Text style={[ui.label, strong]}>Vaccines administered</Text>
                <VaccineChoices
                  value={form.vaccines ?? ""}
                  onChange={(value) => onChange("vaccines", value)}
                />
              </View>
              {dateField("vaccinationDate", "Last vaccination date")}
            </>
          )}
          {dropdown("dewormed", "Dewormed", "Yes or No", yesNo)}
          {form.dewormed === "Yes" &&
            dateField("dewormingDate", "Deworming date")}
        </>
      )}

      {step === 2 && (
        <>
          <Text accessibilityRole="header" style={[ui.sectionTitle, strong]}>
            Livestock ownership
          </Text>
          {ownershipFields.map(([key, label, placeholder, options]) =>
            dropdown(key, label, placeholder, options),
          )}
        </>
      )}

      {feedback}
      <View style={ui.actions}>
        {step > 0 && (
          <Pressable
            accessibilityRole="button"
            style={[styles.button, ui.previous]}
            disabled={saving}
            onPress={onPrevious}
          >
            <Text style={[ui.previousText, strong]}>Previous</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          style={[styles.button, ui.primary, incompleteCensus && ui.disabled]}
          disabled={saving || incompleteCensus}
          onPress={step === 2 ? onSubmit : onNext}
        >
          <Text style={[ui.primaryText, strong]}>
            {saving ? "Submitting" : step === 2 ? "Submit" : "Next page"}
          </Text>
        </Pressable>
      </View>

      {picker && (
        <OptionPicker
          compact
          label={picker.label}
          options={[...picker.options]}
          value={form[picker.key] ?? ""}
          onSelect={(value) => {
            onChange(picker.key, value);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </EnrollmentFrame>
  );
}

export function EnrollmentLocations({ context }: { context: FieldSettings }) {
  const { ui, regular, strong } = useEnrollmentStyle();
  const places = [
    ["County", context.county, ui.orangeDot],
    ["Subcounty", context.subcounty, ui.blueDot],
    ["Ward", context.ward, ui.greenDot],
    ["Location", context.location, ui.violetDot],
  ] as const;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={ui.places}
    >
      {places.map(([label, value, tint]) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label + ": " + value}
          style={ui.place}
          onPress={() => Alert.alert(label, value)}
          hitSlop={{ top: 6, bottom: 6 }}
        >
          <Text style={[ui.placeLabel, strong]}>{label}</Text>
          <View style={ui.placeValue}>
            <View style={[ui.placeDot, tint]} />
            <Text numberOfLines={1} style={[ui.placeText, regular]}>
              {value}
            </Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function EnrollmentWatermark() {
  const { mode } = useTheme();
  const ui = uiThemes[mode];
  return (
    <View pointerEvents="none" style={ui.watermark}>
      <Image source={logo} style={ui.watermarkLogo} resizeMode="contain" />
    </View>
  );
}

export function EnrollmentFrame({
  title,
  context,
  pages,
  step,
  children,
}: {
  title: string;
  context: FieldSettings;
  pages: readonly string[];
  step: number;
  children: ReactNode;
}) {
  const { ui, regular, strong } = useEnrollmentStyle();
  return (
    <View style={ui.form}>
      <EnrollmentWatermark />
      <Text accessibilityRole="header" style={[ui.formTitle, strong]}>
        {title}
      </Text>
      <EnrollmentLocations context={context} />
      <View
        style={ui.progress}
        accessibilityLabel={`Step ${step + 1} of ${pages.length}, ${pages[step]}`}
      >
        {pages.map((page, index) => (
          <View key={page} style={ui.progressItem}>
            {index > 0 && (
              <View style={[ui.connector, index <= step && ui.connectorDone]} />
            )}
            <View style={[ui.stepNumber, index <= step && ui.stepDone]}>
              {index < step ? (
                <MaterialCommunityIcons
                  name="check"
                  size={17}
                  color="#FFFFFF"
                />
              ) : (
                <Text
                  style={[
                    ui.numberText,
                    strong,
                    index === step && ui.numberDone,
                  ]}
                >
                  {index + 1}
                </Text>
              )}
            </View>
            <Text
              style={[ui.stepLabel, index === step && ui.stepCurrent, regular]}
            >
              {page}
            </Text>
          </View>
        ))}
      </View>

      {children}
    </View>
  );
}

export function useEnrollmentStyle() {
  const theme = useTheme();
  const ui = uiThemes[theme.mode];
  const [fontsLoaded] = useFonts(formFonts);
  return {
    ...theme,
    ui,
    regular: fontsLoaded && ui.regular,
    strong: fontsLoaded && ui.strong,
  };
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    form: {
      alignSelf: "center",
      width: "100%",
      maxWidth: 680,
      gap: 14,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      backgroundColor: colors.surface,
    },
    watermark: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
    },
    watermarkLogo: { width: "100%", maxWidth: 420, height: 260, opacity: 0.14 },
    formTitle: {
      fontSize: 18,
      fontWeight: "600",
      color: colors.ink,
      lineHeight: 25,
      textAlign: "center",
    },
    regular: { fontFamily: "Montserrat_500Medium", fontWeight: "normal" },
    strong: { fontFamily: "Montserrat_600SemiBold", fontWeight: "normal" },
    places: {
      flexGrow: 1,
      flexDirection: "row",
      justifyContent: "center",
      gap: 9,
    },
    place: { gap: 3, minHeight: 30 },
    placeLabel: { fontSize: 9, color: colors.muted, paddingStart: 9 },
    placeValue: { flexDirection: "row", alignItems: "center", gap: 4 },
    placeDot: { width: 5, height: 5, borderRadius: 3 },
    placeText: { fontSize: 11, color: colors.muted },
    orangeDot: { backgroundColor: "#C76622" },
    blueDot: { backgroundColor: "#367FB0" },
    greenDot: { backgroundColor: "#329558" },
    violetDot: { backgroundColor: "#8A62B6" },
    registrationDate: {
      gap: 4,
      paddingBottom: 5,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    dateText: { fontSize: 15, color: colors.muted },
    censusStatus: { gap: 5 },
    counter: { fontSize: 13, color: colors.muted },
    countError: { fontSize: 13, color: colors.error },
    progress: {
      flexDirection: "row",
      marginBottom: 2,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    progressItem: { flex: 1, alignItems: "center", gap: 5 },
    connector: {
      position: "absolute",
      top: 15,
      left: "-32%",
      width: "65%",
      height: 2,
      backgroundColor: colors.border,
    },
    connectorDone: { backgroundColor: colors.accent },
    stepNumber: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
      justifyContent: "center",
      alignItems: "center",
    },
    stepDone: { borderColor: colors.accent, backgroundColor: colors.accent },
    numberText: { fontSize: 12, fontWeight: "700", color: colors.muted },
    numberDone: { color: colors.onAccent },
    stepLabel: { fontSize: 12, color: colors.muted },
    stepCurrent: { color: colors.accent, fontWeight: "800" },
    sectionHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
    sectionTitle: { fontSize: 16, fontWeight: "600", color: colors.ink },
    subheading: { fontSize: 14, fontWeight: "600", color: colors.ink },
    row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    field: { flex: 1, minWidth: 0, gap: 6 },
    label: { fontSize: 14, fontWeight: "600", color: colors.ink },
    control: {
      minHeight: 49,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      backgroundColor: colors.surface,
      paddingHorizontal: 10,
      paddingVertical: 10,
      color: colors.ink,
      fontSize: 16,
    },
    dropdown: { flexDirection: "row", alignItems: "center", gap: 4 },
    value: { fontSize: 16, color: colors.ink, flex: 1 },
    placeholder: { color: colors.muted },
    actions: { flexDirection: "row", gap: 10, paddingTop: 4 },
    previous: { flex: 1, backgroundColor: colors.tint },
    primary: { flex: 1 },
    disabled: { opacity: 0.5 },
    primaryText: { fontSize: 15, color: colors.onAccent, fontWeight: "700" },
    previousText: { fontSize: 15, color: colors.ink, fontWeight: "700" },
  }),
);
