import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { z } from "zod";

import { api, ApiError, jsonPost } from "../../src/api/client";
import { styles } from "../../src/components/theme";
import { setTokens, type Tokens } from "../../src/store/auth";
import { setSetting } from "../../src/sync/storage";

const credentials = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

export default function Login() {
  const { control, handleSubmit, formState } = useForm<
    z.input<typeof credentials>
  >({
    defaultValues: { username: "", password: "" },
  });
  const [error, setError] = useState("");
  const submit = handleSubmit(async (fields) => {
    const input = credentials.safeParse(fields);
    if (!input.success) {
      setError("Enter your username and password.");
      return;
    }
    setError("");
    try {
      const tokens = await api<Tokens>(
        "/api/auth/token/",
        jsonPost(input.data),
        false,
      );
      await setSetting("profile", null);
      await setTokens(tokens);
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 401
          ? "Check your username and password."
          : "Could not sign in. Check your connection and try again.",
      );
    }
  });
  return (
    <SafeAreaView
      style={[styles.screen, { flex: 1, justifyContent: "center" }]}
    >
      <Text style={styles.title}>Genco Farm Hub</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Username</Text>
        <Controller
          control={control}
          name="username"
          render={({ field }) => (
            <TextInput
              accessibilityLabel="Username"
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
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
              style={styles.input}
              secureTextEntry
              autoComplete="current-password"
              value={field.value}
              onBlur={field.onBlur}
              onChangeText={field.onChange}
              onSubmitEditing={() => void submit()}
            />
          )}
        />
        {error ? (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          disabled={formState.isSubmitting}
          onPress={() => void submit()}
        >
          {formState.isSubmitting ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text style={styles.buttonLabel}>Sign in</Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
