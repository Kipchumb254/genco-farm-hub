import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Manrope_500Medium } from "@expo-google-fonts/manrope/500Medium";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { Montserrat_700Bold } from "@expo-google-fonts/montserrat/700Bold";
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFonts } from "expo-font";
import { LinearGradient } from "expo-linear-gradient";
import { Stack } from "expo-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { logo } from "../../src/components/brand";
import { FieldSetupPrompt } from "../../src/components/field-setup-prompt";
import { FarmerEditor } from "../../src/components/farmer-editor";
import { OfftakeForm } from "../../src/components/offtake-form";
import { MonthlyProgress } from "../../src/components/monthly-progress";
import { FodderEnrollment } from "../../src/components/fodder-enrollment";
import { FarmerRegistration } from "../../src/components/farmer-registration";
import {
  fieldSettingsSchema,
  FieldSettingsPanel,
  officialFieldSettings,
  type FieldSettings,
} from "../../src/components/field-settings";
import { FuelRequisitionForm } from "../../src/components/fuel-requisition-form";
import { orderActions, Orders } from "../../src/components/orders";
import { PerDiemForm } from "../../src/components/per-diem-form";
import { RequisitionTracker } from "../../src/components/requisition-tracker";
import { UserProfile } from "../../src/components/user-profile";
import { TrainingForm } from "../../src/components/training-form";
import { themedStyles, useTheme } from "../../src/components/theme";
import { endSession } from "../../src/api/client";
import { auth } from "../../src/store/auth";
import { status } from "../../src/sync/runner";
import { getSetting, setSetting } from "../../src/sync/storage";

const drawerProfileOrange = "#BE5215";
const drawerFonts = {
  Manrope_500Medium,
  Manrope_700Bold,
  Inter_600SemiBold,
  Montserrat_700Bold,
};

const navigation = {
  dashboard: { name: "Dashboard Overview", icon: "grid-outline" },
  trainings: { name: "Trainings", icon: "school-outline" },
  offtake: { name: "Offtake", icon: "scale-outline" },
  settings: { name: "Settings", icon: "settings-outline" },
  reports: { name: "Reports", icon: "bar-chart-outline" },
} as const;
type NavigationItem = (typeof navigation)[keyof typeof navigation];

const farmerActions = [
  "Enroll Livestock Farmers",
  "Enroll fodder farmers",
  "Update farmer details",
] as const;

const requisitionActions = [
  "Per Diem",
  "Fuel and Services",
  "Track Requisitions",
] as const;

type Section =
  | NavigationItem["name"]
  | (typeof farmerActions)[number]
  | (typeof requisitionActions)[number]
  | (typeof orderActions)[number]
  | "Profile";

export default function Home() {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const profile = auth((state) => state.profile);
  const [fontsLoaded] = useFonts(drawerFonts);
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeight] = useState(0);
  const drawerRegular = fontsLoaded && ui.drawerFontRegular;
  const drawerStrong = fontsLoaded && ui.drawerFontStrong;
  const online = status((state) => state.online);
  const [menuOpen, setMenuOpen] = useState(false);
  const [farmersExpanded, setFarmersExpanded] = useState(false);
  const [requisitionsExpanded, setRequisitionsExpanded] = useState(false);
  const [ordersExpanded, setOrdersExpanded] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [fodderConfirmation, setFodderConfirmation] = useState(false);
  const [section, setSection] = useState<Section>("Dashboard Overview");
  const keepFieldInputVisible = useCallback(() => {
    requestAnimationFrame(() => {
      const input = TextInput.State.currentlyFocusedInput();
      if (input && Keyboard.isVisible()) {
        scroll.current?.scrollResponderScrollNativeHandleToKeyboard(
          input,
          24,
          true,
        );
      }
    });
  }, []);

  useEffect(() => {
    if (section !== "Enroll fodder farmers" && section !== "Offtake") return;
    const subscription = Keyboard.addListener(
      "keyboardDidShow",
      keepFieldInputVisible,
    );
    return () => subscription.remove();
  }, [section, keepFieldInputVisible]);

  const profileReturn = useRef<Section>("Dashboard Overview");
  const farmerEditorReturn = useRef<Section>("Dashboard Overview");
  useEffect(() => {
    if (section !== "Profile") return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setSection(profileReturn.current);
        return true;
      },
    );
    return () => subscription.remove();
  }, [section]);
  const [savedContext, setSavedContext] = useState<{
    key: string;
    value: FieldSettings | null;
  } | null>(null);
  const contextKey = profile ? `field-settings:${profile.id}` : null;

  useEffect(() => {
    if (!contextKey) return;
    let current = true;
    async function load(key: string) {
      let context: FieldSettings | null = null;
      try {
        const raw = await getSetting(key);
        const result = fieldSettingsSchema.safeParse(
          raw ? JSON.parse(raw) : null,
        );
        if (result.success) context = result.data;
      } catch {
        // An unavailable field profile requires setup before entry.
      }
      if (current) setSavedContext({ key, value: context });
    }
    void load(contextKey);
    return () => {
      current = false;
    };
  }, [contextKey]);

  if (!profile || !contextKey) return null;
  const loaded = savedContext?.key === contextKey;
  const context = loaded ? savedContext.value : null;
  const assignedContext =
    context && profile.programmes.some(({ id }) => id === context.programmeId)
      ? context
      : null;

  const fieldContext = officialFieldSettings(assignedContext);
  const orderSection = orderActions.find((name) => name === section);
  const farmerSection = farmerActions.some((action) => action === section);
  const livestockEnrollment = section === "Enroll Livestock Farmers";

  const perDiemSection = section === "Per Diem";
  const fuelSection = section === "Fuel and Services";
  const fieldEntry =
    farmerSection || section === "Trainings" || section === "Offtake" || perDiemSection || fuelSection;

  function navigate(target: Section) {
    if (target === "Update farmer details" && section !== target)
      farmerEditorReturn.current = section;
    if (target === "Profile" && section !== "Profile")
      profileReturn.current = section;
    setFodderConfirmation(false);
    setSection(target);
    setMenuOpen(false);
  }

  async function signOut() {
    setMenuOpen(false);
    await setSetting("profile", null);
    await endSession();
  }

  const drawerItem = ({ name, icon }: NavigationItem) => (
    <Pressable
      key={name}
      accessibilityRole="button"
      accessibilityState={{ selected: section === name }}
      style={[ui.drawerRow, section === name && ui.activeRow]}
      onPress={() => navigate(name)}
    >
      <Ionicons
        name={icon}
        size={22}
        color={section === name ? colors.accent : colors.ink}
      />
      <Text
        style={[
          ui.drawerLabel,
          drawerRegular,
          section === name && ui.selectedLabel,
          section === name && drawerStrong,
        ]}
      >
        {name}
      </Text>
    </Pressable>
  );

  function drawerGroup(
    name: string,
    icon: ComponentProps<typeof Ionicons>["name"],
    expanded: boolean,
    toggle: (value: boolean) => void,
    actions: readonly Section[],
  ) {
    return (
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={ui.drawerRow}
          onPress={() => toggle(!expanded)}
        >
          <Ionicons name={icon} size={22} color={colors.ink} />
          <Text style={[ui.drawerLabel, ui.groupLabel, drawerRegular]}>
            {name}
          </Text>
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={17}
            color={colors.muted}
          />
        </Pressable>
        {expanded &&
          actions.map((action) => (
            <Pressable
              key={action}
              accessibilityRole="button"
              accessibilityState={{ selected: section === action }}
              style={[
                ui.drawerRow,
                ui.drawerChild,
                section === action && ui.activeRow,
              ]}
              onPress={() => navigate(action)}
            >
              <Text
                style={[
                  ui.drawerChildLabel,
                  drawerRegular,
                  section === action && ui.selectedLabel,
                  section === action && drawerStrong,
                ]}
              >
                {action}
              </Text>
            </Pressable>
          ))}
      </View>
    );
  }

  if (section === "Profile") {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <UserProfile
          profile={profile}
          field={assignedContext}
          loading={!loaded}
          fontsLoaded={fontsLoaded}
          onBack={() => navigate(profileReturn.current)}
        />
      </>
    );
  }

  return (
    <View style={ui.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <LinearGradient
        colors={["#123A31", "#187557", "#28966B"]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={ui.hero}
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
      >
        <SafeAreaView edges={["top"]}>
          <View style={ui.topRow}>
            <View style={ui.menuSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open navigation menu"
                style={ui.menuButton}
                onPress={() => setMenuOpen(true)}
              >
                <MaterialCommunityIcons name="menu" size={24} color="white" />
              </Pressable>
            </View>
            <View style={ui.logoFrame}>
              <Image
                source={logo}
                style={ui.headerLogo}
                accessibilityLabel="Genco Livestock logo"
              />
            </View>
            <View style={ui.statusSlot}>
              <View style={ui.connection}>
                <View style={[ui.dot, !online && ui.offlineDot]} />
                <Text style={ui.connectionText}>
                  {online ? "Online" : "Offline"}
                </Text>
              </View>
            </View>
          </View>
          <Text style={ui.livestockBrand}>Genco Livestock</Text>
        </SafeAreaView>
      </LinearGradient>
      {section === "Reports" && (
        <Text
          accessibilityRole="header"
          style={[ui.formTitle, ui.blankPageTitle]}
        >
          {section}
        </Text>
      )}
      {section !== "Reports" && (
        <ScrollView
          key={section}
          ref={scroll}
          bounces={section !== "Update farmer details"}
          overScrollMode={section === "Update farmer details" ? "never" : "auto"}
          automaticallyAdjustKeyboardInsets={
            section === "Enroll fodder farmers" || section === "Offtake"
          }
          style={ui.content}
          contentContainerStyle={[
            styles.screen,
            section === "Settings" && {
              backgroundColor: colors.surface,
              paddingBottom: insets.bottom + 44,
            },
            livestockEnrollment && { paddingBottom: insets.bottom + 30 },
            section === "Enroll fodder farmers" &&
              fodderConfirmation && {
                backgroundColor: "#FFFFFF",
                padding: 0,
              },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {!farmerSection &&
            section !== "Dashboard Overview" &&
            section !== "Offtake" &&
            section !== "Per Diem" &&
            section !== "Fuel and Services" && (
              <Text accessibilityRole="header" style={ui.formTitle}>
                {section}
              </Text>
            )}
          {section === "Dashboard Overview" && (
            <MonthlyProgress
              key={profile.id}
              profile={profile}
              activeLocation={fieldContext}
              onEnroll={() => navigate("Enroll Livestock Farmers")}
              onOfftake={() => navigate("Offtake")}
              onReports={() => navigate("Reports")}
            />
          )}
          {!loaded && section !== "Dashboard Overview" && (
            <ActivityIndicator
              accessibilityLabel="Loading field settings"
              color={colors.accent}
            />
          )}
          {section === "Settings" && loaded && (
            <>
              <FieldSettingsPanel
                profile={profile}
                initial={assignedContext}
                onSave={async (value) => {
                  await setSetting(contextKey, JSON.stringify(value));
                  setSavedContext({ key: contextKey, value });
                }}
              />
            </>
          )}
          {section === "Track Requisitions" && (
            <RequisitionTracker key={profile.id} />
          )}
          {orderSection && loaded && (
            <Orders
              section={orderSection}
              profile={profile}
              context={fieldContext}
              openSettings={() => navigate("Settings")}
            />
          )}
          {fieldEntry &&
            loaded &&
            (fieldContext ? (
              <>
                {farmerSection &&
                  !livestockEnrollment &&
                  section !== "Enroll fodder farmers" &&
                  section !== "Update farmer details" && (
                    <Text accessibilityRole="header" style={ui.formTitle}>
                      {section}
                    </Text>
                  )}
                {livestockEnrollment && (
                  <FarmerRegistration
                    profile={profile}
                    context={fieldContext}
                    onPageChange={() =>
                      scroll.current?.scrollTo({ y: 0, animated: false })
                    }
                  />
                )}
                {section === "Enroll fodder farmers" && (
                  <FodderEnrollment
                    onConfirmationChange={setFodderConfirmation}
                    onInputFocus={keepFieldInputVisible}
                    profile={profile}
                    context={fieldContext}
                    onPageChange={() =>
                      scroll.current?.scrollTo({ y: 0, animated: false })
                    }
                  />
                )}
                {perDiemSection && (
                  <PerDiemForm
                    profile={profile}
                    context={fieldContext}
                    onPageChange={() =>
                      scroll.current?.scrollTo({ y: 0, animated: false })
                    }
                  />
                )}
                {fuelSection && (
                  <FuelRequisitionForm
                    profile={profile}
                    context={fieldContext}
                    onSaved={() =>
                      scroll.current?.scrollTo({ y: 0, animated: false })
                    }
                  />
                )}
                {section === "Trainings" && (
                  <TrainingForm
                    profile={profile}
                    context={fieldContext}
                    onSaved={() =>
                      scroll.current?.scrollTo({ y: 0, animated: false })
                    }
                  />
                )}
                {section === "Update farmer details" && (
                  <FarmerEditor
                    profile={profile}
                    context={fieldContext}
                    onBack={() => navigate(farmerEditorReturn.current)}
                    onEditOpen={() => scroll.current?.scrollTo({ y: 0, animated: false })}
                  />
                )}
                {section === "Offtake" && (
                  <OfftakeForm
                    profile={profile}
                    context={fieldContext}
                    onInputFocus={keepFieldInputVisible}
                    onPageChange={() => scroll.current?.scrollTo({ y: 0, animated: false })}
                  />
                )}
              </>
            ) : (
              <View style={styles.card}>
                <FieldSetupPrompt
                  name={profile.name}
                  onOpenSettings={() => navigate("Settings")}
                />
              </View>
            ))}
        </ScrollView>
      )}
      <Modal
        transparent
        animationType="fade"
        visible={menuOpen}
        onRequestClose={() => setMenuOpen(false)}
      >
        <View style={ui.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Dismiss navigation menu"
            onPress={() => setMenuOpen(false)}
          />
          <SafeAreaView style={ui.drawer} accessibilityViewIsModal>
            <View
              style={[
                ui.account,
                { minHeight: Math.max(120, headerHeight - insets.top - 34) },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Account Profile"
                style={ui.profileLink}
                onPress={() => navigate("Profile")}
              >
                <View style={ui.accountAvatar}>
                  <Ionicons
                    name="person-outline"
                    size={38}
                    color={drawerProfileOrange}
                  />
                </View>
                <View style={ui.accountName}>
                  <Text
                    numberOfLines={1}
                    style={[ui.profileName, fontsLoaded && ui.profileNameFont]}
                  >
                    {profile.name.trim().split(/\s+/)[0]?.toLocaleUpperCase()}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[ui.profileSubtitle, drawerRegular]}
                  >
                    Account Profile
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.accent}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close navigation menu"
                style={ui.closeDrawer}
                onPress={() => setMenuOpen(false)}
              >
                <Ionicons name="close-outline" size={28} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView
              style={ui.drawerLinks}
              keyboardShouldPersistTaps="handled"
            >
              {drawerItem(navigation.dashboard)}
              {drawerGroup(
                "Farmers",
                "people-outline",
                farmersExpanded,
                setFarmersExpanded,
                farmerActions,
              )}
              {drawerItem(navigation.trainings)}
              {drawerItem(navigation.offtake)}
              {drawerGroup(
                "Requisitions",
                "clipboard-outline",
                requisitionsExpanded,
                setRequisitionsExpanded,
                requisitionActions,
              )}
              {drawerGroup(
                "Orders",
                "list-outline",
                ordersExpanded,
                setOrdersExpanded,
                orderActions,
              )}
              {drawerItem(navigation.reports)}
            </ScrollView>
            <View style={ui.drawerFooter}>
              <Pressable
                accessibilityRole="button"
                style={ui.drawerRow}
                onPress={() => void signOut()}
              >
                <Ionicons name="log-out-outline" size={22} color={colors.ink} />
                <Text style={[ui.drawerLabel, drawerRegular]}>Sign out</Text>
              </Pressable>
              {drawerItem(navigation.settings)}
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    hero: {
      borderBottomLeftRadius: 30,
      borderBottomRightRadius: 30,
      paddingBottom: 44,
    },
    menuSlot: { flex: 1, alignItems: "flex-start" },
    statusSlot: { flex: 1, alignItems: "flex-end" },
    logoFrame: {
      width: 108,
      height: 108,
      borderRadius: 54,
      borderWidth: 4,
      borderColor: "#9AC6A4",
      backgroundColor: "white",
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    headerLogo: {
      width: 88,
      height: 88,
      borderRadius: 44,
      resizeMode: "contain",
      transform: [{ translateY: 5 }],
    },
    livestockBrand: {
      color: "white",
      fontSize: 21,
      fontWeight: "800",
      textAlign: "center",
      marginTop: 12,
      marginHorizontal: 16,
    },
    blankPageTitle: { marginHorizontal: 24, marginTop: 24 },
    formTitle: { fontSize: 21, fontWeight: "700", color: colors.ink },

    topRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 22,
    },
    menuButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 13,
      backgroundColor: "#FFFFFF20",
    },
    connection: {
      flexDirection: "row",
      gap: 5,
      alignItems: "center",
      borderRadius: 12,
      backgroundColor: "#082C2254",
      padding: 8,
    },
    dot: { width: 7, height: 7, borderRadius: 5, backgroundColor: "#A9F1A5" },
    offlineDot: { backgroundColor: "#FFD089" },
    connectionText: { color: "white", fontSize: 11, fontWeight: "700" },
    content: { flex: 1 },
    overlay: { flex: 1, flexDirection: "row", backgroundColor: "#0A241CB0" },
    drawer: {
      width: "78%",
      maxWidth: 352,
      backgroundColor: colors.soft,
      paddingHorizontal: 16,
      paddingVertical: 15,
    },
    account: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingBottom: 16,
      paddingTop: 26,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    profileLink: {
      flex: 1,
      alignSelf: "flex-end",
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 52,
    },
    accountAvatar: {
      width: 72,
      height: 72,
      borderRadius: 36,
      borderWidth: 1,
      borderColor: drawerProfileOrange,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: colors.tint,
    },
    accountName: { flex: 1, gap: 3 },
    profileName: {
      fontSize: 18,
      fontWeight: "600",
      color: colors.ink,
    },
    profileNameFont: { fontFamily: "Inter_600SemiBold", fontWeight: "normal" },
    profileSubtitle: { fontSize: 16, color: colors.ink },
    closeDrawer: {
      width: 38,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    drawerLinks: { flex: 1, paddingTop: 10 },
    drawerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 11,
      minHeight: 49,
      paddingHorizontal: 6,
      paddingVertical: 8,
      borderRadius: 8,
    },
    drawerLabel: {
      fontSize: 18,
      flexShrink: 1,
      fontWeight: "400",
      color: colors.ink,
    },
    groupLabel: { flex: 1 },
    drawerChild: { marginLeft: 30, minHeight: 44 },
    drawerChildLabel: {
      fontSize: 16,
      flexShrink: 1,
      color: colors.ink,
    },
    drawerFontRegular: {
      fontFamily: "Manrope_500Medium",
      fontWeight: "normal",
    },
    drawerFontStrong: { fontFamily: "Manrope_700Bold", fontWeight: "normal" },
    selectedLabel: { color: colors.accent, fontWeight: "700" },
    activeRow: { backgroundColor: colors.tint },
    drawerFooter: {
      borderTopWidth: 1,
      borderColor: colors.border,
      paddingTop: 8,
    },
  }),
);
