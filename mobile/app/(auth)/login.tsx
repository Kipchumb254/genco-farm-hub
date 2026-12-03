import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import { useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  ActivityIndicator,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { z } from "zod";

import { api, ApiError, jsonPost } from "../../src/api/client";
import { portrait } from "../../src/components/brand";
import { themedStyles, useTheme } from "../../src/components/theme";
import {
  auth,
  startPasswordSession,
  type Profile,
  unlockSession,
  unlockWithPin,
  type Tokens,
} from "../../src/store/auth";
import { getSetting } from "../../src/sync/storage";

const credentials = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export default function Login() {
  const { colors, styles, mode: themeMode } = useTheme();
  const page = pageThemes[themeMode];
  const locked = auth((state) => state.locked);
  const pinEnabled = auth((state) => state.pinEnabled);
  const biometricsEnabled = auth((state) => state.biometricsEnabled);
  const [chosenMode, setChosenMode] = useState<
    "pin" | "device" | "password" | null
  >(null);
  const mode = !locked
    ? "password"
    : (chosenMode ?? (pinEnabled ? "pin" : "device"));
  const [pin, setPin] = useState("");
  const checkingPin = useRef(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const { height } = useWindowDimensions();
  const [showPassword, setShowPassword] = useState(false);
  const { control, handleSubmit, formState } = useForm<
    z.input<typeof credentials>
  >({
    defaultValues: { email: "", password: "" },
  });
  const submit = handleSubmit(async (fields) => {
    const input = credentials.safeParse(fields);
    if (!input.success) {
      setError("Enter your email and password.");
      return;
    }
    setError("");
    try {
      const tokens = await api<Tokens>(
        "/api/auth/token/",
        jsonPost({ ...input.data, email: input.data.email.toLowerCase() }),
        false,
      );
      const profile = await api<Profile>(
        "/api/auth/me/",
        {
          headers: { Authorization: "Bearer " + tokens.access },
        },
        false,
      );
      const cached = locked ? await getSetting("profile") : null;
      const keepDeviceUnlock =
        !!cached && (JSON.parse(cached) as Profile).id === profile.id;
      await startPasswordSession(tokens, profile, keepDeviceUnlock);
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 401
          ? "Check your email and password."
          : "Could not sign in. Check your connection and try again.",
      );
    }
  });

  async function unlock() {
    setError("");
    setChecking(true);
    try {
      if (!(await unlockSession()))
        setError(
          "Biometric unlock was unsuccessful. Try again or use your password.",
        );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Use your password to sign in.",
      );
    } finally {
      setChecking(false);
    }
  }

  async function submitPin() {
    if (pin.length !== 4 || checkingPin.current) return;
    checkingPin.current = true;
    setChecking(true);
    setError("");
    try {
      if (!(await unlockWithPin(pin))) {
        setPin("");
        setError("Incorrect PIN. Try again.");
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not unlock with your PIN.",
      );
    } finally {
      checkingPin.current = false;
      setChecking(false);
    }
  }

  const methods = [
    ...(pinEnabled
      ? [{ key: "pin", label: "Use PIN", icon: "dialpad" } as const]
      : []),
    ...(biometricsEnabled
      ? [
          {
            key: "device",
            label: "Use biometrics",
            icon: "fingerprint",
          } as const,
        ]
      : []),
    { key: "password", label: "Use password", icon: "lock-outline" } as const,
  ];

  return (
    <KeyboardAvoidingView
      style={page.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={page.content}
        keyboardShouldPersistTaps="handled"
      >
        <ImageBackground
          source={portrait}
          style={[page.photo, { height: Math.max(240, height * 0.43) }]}
          resizeMode="cover"
        >
          <LinearGradient
            colors={["#09281D88", "#09281D00", "#09281D9C"]}
            style={StyleSheet.absoluteFill}
          />
        </ImageBackground>
        <SafeAreaView edges={["bottom"]} style={page.sheet}>
          <Text accessibilityRole="header" style={page.title}>
            {mode === "pin"
              ? "Unlock with PIN"
              : mode === "device"
                ? "Unlock your workspace"
                : "Sign in to Genco"}
          </Text>
          <Text style={page.subtitle}>
            {mode === "pin"
              ? "Enter your four-digit PIN to continue."
              : mode === "device"
                ? "Use your fingerprint or face to continue."
                : "Enter your email and password to continue."}
          </Text>
          {locked && (
            <View style={page.tabs}>
              {methods.map(({ key, label, icon }) => (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === key }}
                  disabled={checking}
                  style={[page.tab, mode === key && page.activeTab]}
                  onPress={() => {
                    setError("");
                    setPin("");
                    setChosenMode(key);
                  }}
                >
                  <MaterialCommunityIcons
                    name={icon}
                    size={19}
                    color={colors.accent}
                  />
                  <Text style={page.tabText}>{label}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {mode === "pin" ? (
            <>
              <TextInput
                accessibilityLabel="Four-digit PIN"
                style={[styles.input, page.input, page.pin]}
                keyboardType="number-pad"
                secureTextEntry
                value={pin}
                maxLength={4}
                placeholder="0000"
                placeholderTextColor={colors.muted}
                keyboardAppearance={themeMode}
                editable={!checking}
                onChangeText={(value) => {
                  setError("");
                  setPin(value.replace(/[^0-9]/g, ""));
                }}
                onSubmitEditing={() => void submitPin()}
              />
              <Pressable
                accessibilityRole="button"
                style={[
                  styles.button,
                  page.continue,
                  (pin.length !== 4 || checking) && { opacity: 0.55 },
                ]}
                disabled={pin.length !== 4 || checking}
                onPress={() => void submitPin()}
              >
                <Text style={styles.buttonLabel}>
                  {checking ? "Unlocking..." : "Continue"}
                </Text>
              </Pressable>
            </>
          ) : mode === "device" ? (
            <Pressable
              accessibilityRole="button"
              disabled={checking}
              onPress={unlock}
              style={page.biometric}
            >
              <MaterialCommunityIcons
                name="fingerprint"
                size={24}
                color={colors.accent}
              />
              <Text style={page.tabText}>
                {checking ? "Checking biometrics" : "Use device unlock"}
              </Text>
            </Pressable>
          ) : (
            <>
              <Text style={styles.label}>Email</Text>
              <Controller
                control={control}
                name="email"
                render={({ field }) => (
                  <TextInput
                    accessibilityLabel="Email"
                    style={[styles.input, page.input]}
                    placeholder="Enter email"
                    placeholderTextColor={colors.muted}
                    keyboardAppearance={themeMode}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    keyboardType="email-address"
                    value={field.value}
                    onBlur={field.onBlur}
                    onChangeText={field.onChange}
                  />
                )}
              />
              <Text style={styles.label}>Password</Text>
              <Controller
                control={control}
                name="password"
                render={({ field }) => (
                  <TextInput
                    accessibilityLabel="Password"
                    style={[styles.input, page.input]}
                    placeholder="Enter password"
                    placeholderTextColor={colors.muted}
                    keyboardAppearance={themeMode}
                    secureTextEntry={!showPassword}
                    autoComplete="current-password"
                    value={field.value}
                    onBlur={field.onBlur}
                    onChangeText={field.onChange}
                    onSubmitEditing={() => void submit()}
                  />
                )}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowPassword((visible) => !visible)}
                style={page.visibility}
              >
                <MaterialCommunityIcons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={19}
                  color={colors.muted}
                />
                <Text style={page.visibilityText}>
                  {showPassword ? "Hide password" : "Show password"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={[styles.button, page.continue]}
                disabled={formState.isSubmitting}
                onPress={() => void submit()}
              >
                {formState.isSubmitting ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Text style={styles.buttonLabel}>Continue</Text>
                )}
              </Pressable>
            </>
          )}
          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          ) : null}
        </SafeAreaView>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const pageThemes = themedStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.soft },
    content: { flexGrow: 1 },
    photo: { backgroundColor: "#143D2D" },
    sheet: {
      flex: 1,
      gap: 12,
      marginTop: -25,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      backgroundColor: colors.soft,
      paddingHorizontal: 24,
      paddingTop: 20,
      paddingBottom: 18,
    },
    title: {
      fontSize: 26,
      fontWeight: "800",
      color: colors.ink,
      textAlign: "center",
    },
    subtitle: {
      fontSize: 14,
      color: colors.muted,
      textAlign: "center",
      marginBottom: 10,
    },
    tabs: {
      flexDirection: "row",
      padding: 4,
      gap: 4,
      backgroundColor: colors.tint,
      borderRadius: 14,
    },
    tab: {
      flex: 1,
      minHeight: 48,
      flexDirection: "row",
      gap: 6,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 6,
      borderRadius: 11,
    },
    activeTab: { backgroundColor: colors.surface, elevation: 2 },
    tabText: { color: colors.accent, fontWeight: "700", textAlign: "center" },
    biometric: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 9,
      backgroundColor: colors.tint,
      borderWidth: 1,
      borderColor: "#B8E0C3",
      borderRadius: 14,
      marginTop: 6,
    },
    input: { minHeight: 52, borderRadius: 14 },
    continue: { minHeight: 52, borderRadius: 14, justifyContent: "center" },
    pin: { textAlign: "center", fontSize: 24, letterSpacing: 12 },
    visibility: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    visibilityText: { color: colors.muted, fontWeight: "600" },
  }),
);
