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
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const connected =
        state.isConnected === true && state.isInternetReachable !== false;
      onlineManager.setOnline(connected);
      status.setState({ online: connected });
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
    setAvailability(online, foreground);
  }, [online, foreground]);

  const hasTokens = !!tokens;
  useEffect(() => {
    if (!hasTokens) return;
    let cancelled = false;
    async function restore() {
      try {
        const cached = await getSetting("profile");
        if (!cancelled && cached && !auth.getState().profile)
          auth.setState({ profile: JSON.parse(cached) });
        if (online && foreground) {
          const current = await api<Profile>("/api/auth/me/");
          if (!cancelled && auth.getState().tokens) {
            await setSetting("profile", JSON.stringify(current));
            auth.setState({ profile: current });
          }
        }
      } catch {
        // Retain the locally cached profile until connectivity returns.
      } finally {
        if (!cancelled && auth.getState().tokens)
          auth.setState({ profileLoaded: true });
      }
    }
    void restore();
    return () => {
      cancelled = true;
    };
  }, [hasTokens, online, foreground]);

  useEffect(() => {
    if (profile) requestSync();
  }, [profile]);
  return { foreground, online };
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
