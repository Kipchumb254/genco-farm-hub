import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import { useEffect, useMemo } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { api } from "../src/api/client";
import { styles } from "../src/components/theme";
import { useEvents, useSessionRuntime } from "../src/hooks/session";
import { auth, loadSession, setTokens, type Profile } from "../src/store/auth";
import { status } from "../src/sync/runner";
import { profileScope, setSetting, storage } from "../src/sync/storage";

function Routes() {
  const { foreground, online } = useSessionRuntime();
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
      <View style={styles.screen}>
        <Text style={styles.body}>
          Connect to the internet to load your account.
        </Text>
        <Pressable style={styles.button} onPress={() => void setTokens(null)}>
          <Text style={styles.buttonLabel}>Back to sign in</Text>
        </Pressable>
      </View>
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
    void loadSession().catch(() => setSetting("profile", null));
  }, []);
  return (
    <SafeAreaProvider>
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
