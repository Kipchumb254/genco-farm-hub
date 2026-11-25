import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export type Tokens = { access: string; refresh: string };
export type Profile = {
  id: number;
  name: string;
  role: string;
  programmes: { id: number; name: string }[];
};

type Auth = {
  ready: boolean;
  tokens: Tokens | null;
  profile: Profile | null;
  profileLoaded: boolean;
};

export const auth = create<Auth>(() => ({
  ready: false,
  tokens: null,
  profile: null,
  profileLoaded: false,
}));
const tokenKey = "genco.tokens";

export async function loadSession() {
  try {
    const raw = await SecureStore.getItemAsync(tokenKey);
    auth.setState({ tokens: raw ? JSON.parse(raw) : null });
  } finally {
    auth.setState({ ready: true });
  }
}

export async function setTokens(tokens: Tokens | null) {
  if (tokens) await SecureStore.setItemAsync(tokenKey, JSON.stringify(tokens));
  else await SecureStore.deleteItemAsync(tokenKey);
  auth.setState(
    tokens ? { tokens } : { tokens, profile: null, profileLoaded: false },
  );
}
