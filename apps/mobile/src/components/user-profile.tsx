import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Profile } from "../store/auth";
import type { FieldSettings } from "./field-settings";
import { themedStyles, useTheme } from "./theme";

type Detail = {
  label: string;
  value?: string;
  icon: ComponentProps<typeof Ionicons>["name"];
};

const copper = "#B45224";

export function UserProfile({
  profile,
  field,
  loading,
  fontsLoaded,
  onBack,
}: {
  profile: Profile;
  field: FieldSettings | null;
  loading: boolean;
  fontsLoaded: boolean;
  onBack: () => void;
}) {
  const { colors, mode } = useTheme();
  const ui = uiThemes[mode];
  const programmes = profile.programmes.map(({ name }) => name).join(", ");
  const groups: { title: string; items: Detail[] }[] = [
    {
      title: "Personal details",
      items: [
        { label: "Full name", value: profile.name, icon: "person-outline" },
        { label: "Official phone", value: profile.phone, icon: "call-outline" },
        { label: "Email", value: profile.email, icon: "mail-outline" },
      ],
    },
    {
      title: "Field assignment",
      items: [
        {
          label: "Programmes",
          value: programmes,
          icon: "briefcase-outline",
        },
        { label: "County", value: field?.county, icon: "map-outline" },
        {
          label: "Subcounty",
          value: field?.subcounty,
          icon: "navigate-outline",
        },
        { label: "Latest Ward", value: field?.ward, icon: "compass-outline" },
        {
          label: "Latest Location",
          value: field?.location,
          icon: "location-outline",
        },
      ],
    },
  ];
  const regular = fontsLoaded && ui.font;
  const strong = fontsLoaded && ui.strongFont;
  const role = profile.role.replaceAll("_", " ");

  return (
    <SafeAreaView style={ui.screen} edges={["top", "bottom"]}>
      <View style={ui.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          style={ui.back}
        >
          <Ionicons name="arrow-back-outline" size={23} color={colors.ink} />
        </Pressable>
        <Text accessibilityRole="header" style={[ui.title, strong]}>
          My Profile
        </Text>
        <View style={ui.back} />
      </View>
      <ScrollView style={ui.scroll}>
        <View style={ui.identity}>
          <View style={ui.avatar}>
            <Ionicons name="person-outline" size={47} color={copper} />
          </View>
          <Text style={[ui.name, strong]}>{profile.name}</Text>
          <Text style={[ui.role, regular]}>
            {role.charAt(0).toUpperCase() + role.slice(1)}
          </Text>
        </View>
        <View style={ui.details}>
          {loading ? (
            <ActivityIndicator
              accessibilityLabel="Loading account details"
              color={colors.accent}
            />
          ) : (
            groups.map(({ title, items }) => (
              <View key={title} style={ui.group}>
                <Text accessibilityRole="header" style={[ui.heading, strong]}>
                  {title}
                </Text>
                <View style={ui.card}>
                  {items.map(({ label, value, icon }, index) => (
                    <View
                      key={label}
                      style={[ui.detail, index > 0 && ui.divider]}
                    >
                      <View style={ui.detailIcon}>
                        <Ionicons name={icon} size={20} color={colors.accent} />
                      </View>
                      <View style={ui.detailText}>
                        <Text style={[ui.label, regular]}>{label}</Text>
                        <Text style={[ui.value, strong, !value && ui.empty]}>
                          {value || "Not set"}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.surface },
    scroll: { flex: 1, backgroundColor: colors.tint },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      minHeight: 55,
    },
    back: {
      width: 44,
      minHeight: 44,
      justifyContent: "center",
      alignItems: "center",
    },
    title: {
      flex: 1,
      textAlign: "center",
      color: colors.ink,
      fontSize: 23,
      fontWeight: "700",
      letterSpacing: -0.7,
    },
    identity: {
      alignItems: "center",
      backgroundColor: colors.surface,
      paddingHorizontal: 24,
      paddingTop: 26,
      paddingBottom: 38,
      gap: 6,
    },
    avatar: {
      width: 98,
      height: 98,
      borderRadius: 49,
      backgroundColor: colors.tint,
      borderWidth: 1,
      borderColor: "#CC7850",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 10,
    },
    name: {
      fontSize: 23,
      fontWeight: "700",
      color: colors.ink,
      textAlign: "center",
      letterSpacing: -0.4,
    },
    role: { fontSize: 14, color: colors.muted },
    details: {
      paddingHorizontal: 20,
      paddingTop: 22,
      paddingBottom: 26,
      gap: 20,
    },
    group: { gap: 9 },
    heading: { fontSize: 17, fontWeight: "700", color: colors.ink },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: "#DCE8DD",
      borderRadius: 16,
      paddingHorizontal: 14,
    },
    detail: {
      paddingVertical: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
    },
    divider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: "#DCE8DD",
    },
    detailIcon: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.tint,
      alignItems: "center",
      justifyContent: "center",
    },
    detailText: { flex: 1, gap: 3 },
    label: { fontSize: 12, color: colors.muted },
    value: { fontSize: 15, fontWeight: "600", color: colors.ink },
    empty: { color: colors.muted },
    font: { fontFamily: "Manrope_500Medium", fontWeight: "normal" },
    strongFont: { fontFamily: "Inter_600SemiBold", fontWeight: "normal" },
  }),
);
