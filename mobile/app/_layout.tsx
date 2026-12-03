import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, Pressable, StatusBar, Text } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { api } from "../src/api/client";
import { loadTheme, useTheme } from "../src/components/theme";
import { useEvents, useSessionRuntime } from "../src/hooks/session";
import { auth, loadSession, setTokens, type Profile } from "../src/store/auth";
import { status } from "../src/sync/runner";
import { profileScope, setSetting, storage } from "../src/sync/storage";

function Routes() {
  const { styles } = useTheme();
  const { foreground, online, retryProfile } = useSessionRuntime();
  const { ready, tokens, profile, profileLoaded } = auth();
  const saveData = status((state) => state.saveData);
  useEvents(!!profile && !!tokens && foreground && online && !saveData);
  useQuery({
    queryKey: ["reference"],
    queryFn: () => api("/api/v1/reference/"),
    enabled: !!profile && online && foreground && !saveData,
    staleTime: 24 * 60 * 60 * 1000,
  });
  if (!ready || (tokens && !profile && !profileLoaded))
    return <ActivityIndicator accessibilityLabel="Loading session" />;
  if (tokens && !profile)
    return (
      <SafeAreaView style={styles.screen}>
        <Text accessibilityRole="header" style={styles.label}>
          Could not load your account
        </Text>
        <Text style={styles.body}>
          The app could not reach the Genco account server. Check that Django is
          running and your device can reach it, then try again.
        </Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            auth.setState({ profileLoaded: false });
            retryProfile();
          }}
        >
          <Text style={styles.buttonLabel}>Try again</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void setTokens(null)}
        >
          <Text style={styles.label}>Back to sign in</Text>
        </Pressable>
      </SafeAreaView>
    );
  return (
    <Stack>
      <Stack.Protected guard={!tokens}>
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!tokens && !!profile}>
        <Stack.Screen
          name="(tabs)/index"
          options={{ title: "Genco Farm Hub" }}
        />
      </Stack.Protected>
    </Stack>
  );
}

function queryStorage(profile: Profile | null) {
  return profile
    ? {
        async getItem(key: string) {
          return (
            (
              await (
                await storage(profile)
              ).getFirstAsync<{ value: string }>(
                "SELECT value FROM settings WHERE key=?",
                key,
              )
            )?.value ?? null
          );
        },
        async setItem(key: string, value: string) {
          await (
            await storage(profile)
          ).runAsync(
            "INSERT OR REPLACE INTO settings VALUES (?,?)",
            key,
            value,
          );
        },
        async removeItem(key: string) {
          await (
            await storage(profile)
          ).runAsync("DELETE FROM settings WHERE key=?", key);
        },
      }
    : undefined;
}

export default function RootLayout() {
  const { mode } = useTheme();
  const profile = auth((state) => state.profile);
  const scope = profile ? profileScope(profile) : "signed-out";
  const client = useMemo(() => {
    void scope;
    return new QueryClient({
      defaultOptions: { queries: { gcTime: 86_400_000 } },
    });
  }, [scope]);
  const persister = useMemo(
    () =>
      createAsyncStoragePersister({
        storage: queryStorage(profile),
        key: "query-cache",
      }),
    [profile],
  );
  useEffect(() => {
    void loadTheme().catch(() => undefined);
    void loadSession().catch(() => setSetting("profile", null));
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar
        barStyle={mode === "dark" ? "light-content" : "dark-content"}
      />
      <PersistQueryClientProvider
        key={scope}
        client={client}
        persistOptions={{ persister }}
      >
        <Routes />
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}
