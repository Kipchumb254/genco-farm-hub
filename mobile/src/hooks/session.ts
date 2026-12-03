import NetInfo from "@react-native-community/netinfo";
import {
  focusManager,
  onlineManager,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { api } from "../api/client";
import { connectEvents } from "../realtime/connection";
import { auth, type Profile } from "../store/auth";
import { requestSync, setAvailability, status } from "../sync/runner";
import { getSetting, setSetting } from "../sync/storage";

export function useSessionRuntime() {
  const tokens = auth((state) => state.tokens);
  const profile = auth((state) => state.profile);
  const online = status((state) => state.online);
  const [networkConnected, setNetworkConnected] = useState<boolean | null>(
    null,
  );
  const [profileAttempt, setProfileAttempt] = useState(0);
  const retryProfile = () => setProfileAttempt((attempt) => attempt + 1);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const connected = state.isConnected === true;
      onlineManager.setOnline(connected);
      setNetworkConnected(connected);
    });
    const subscription = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    void getSetting("save_data").then((value) => {
      status.setState({ saveData: value === "1" });
      if (value !== "1") requestSync();
    });
    return () => {
      unsub();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    focusManager.setFocused(foreground);
    if (networkConnected === false) status.setState({ online: false });
    setAvailability(foreground);
  }, [networkConnected, foreground]);

  const hasTokens = !!tokens;
  useEffect(() => {
    if (!hasTokens) return;
    let cancelled = false;
    const controller = new AbortController();
    async function restore() {
      try {
        const cached = await getSetting("profile");
        if (
          !cancelled &&
          cached &&
          !auth.getState().profile &&
          auth.getState().tokens
        )
          auth.setState({ profile: JSON.parse(cached) });
      } catch {
        // The server can restore the account even if the local cache cannot be read.
      }

      if (cancelled || !auth.getState().tokens) return;
      const deadline = setTimeout(() => controller.abort(), 10_000);
      try {
        if (foreground) {
          const current = await api<Profile>("/api/auth/me/", {
            signal: controller.signal,
          });
          if (!cancelled && auth.getState().tokens) {
            status.setState({ online: true });
            auth.setState({ profile: current });
            await setSetting("profile", JSON.stringify(current));
          }
        }
      } catch {
        // Retain cached account information when the API is unavailable.
      } finally {
        clearTimeout(deadline);
        if (!cancelled && auth.getState().tokens)
          auth.setState({ profileLoaded: true });
      }
    }
    void restore();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [hasTokens, networkConnected, foreground, profileAttempt]);

  useEffect(() => {
    if (profile) requestSync();
  }, [profile]);
  return { foreground, online, retryProfile };
}

export function useEvents(enabled: boolean) {
  const query = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return connectEvents((event) => {
      if (status.getState().saveData) return;
      if (event.startsWith("farmer.")) requestSync();
      if (event === "reference.updated")
        void query.invalidateQueries({ queryKey: ["reference"] });
    });
  }, [enabled, query]);
}
