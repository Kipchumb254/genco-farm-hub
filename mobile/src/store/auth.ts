import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { setSetting } from "../sync/storage";

export type Tokens = { access: string; refresh: string };
export type Profile = {
  id: number;
  name: string;
  role: string;
  phone?: string;
  email?: string;
  can_manage_orders?: boolean;
  programmes: { id: number; name: string }[];
};

type Auth = {
  ready: boolean;
  tokens: Tokens | null;
  profile: Profile | null;
  profileLoaded: boolean;
  biometricsEnabled: boolean;
  pinEnabled: boolean;
  locked: boolean;
};

export const auth = create<Auth>(() => ({
  ready: false,
  tokens: null,
  profile: null,
  profileLoaded: false,
  biometricsEnabled: false,
  pinEnabled: false,
  locked: false,
}));
const tokenKey = "genco.tokens";
const biometricKey = "genco.biometric-lock";
const pinKey = "genco.offline-pin";
const pinPattern = /^\d{4}$/;
type PinRecord = {
  salt: string;
  verifier: string;
  failures: number;
  retryAfter: number;
};

async function readPin(): Promise<PinRecord | null> {
  const raw = await SecureStore.getItemAsync(pinKey);
  return raw ? JSON.parse(raw) : null;
}

function pinVerifier(pin: string, salt: string) {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    salt + ":" + pin,
  );
}

async function verifyPin(pin: string, record: PinRecord) {
  if (record.retryAfter > Date.now()) {
    throw new Error(
      "Too many incorrect attempts. Wait up to five minutes or sign in with your password.",
    );
  }
  if (
    pinPattern.test(pin) &&
    (await pinVerifier(pin, record.salt)) === record.verifier
  ) {
    if (record.failures || record.retryAfter) {
      await SecureStore.setItemAsync(
        pinKey,
        JSON.stringify({ ...record, failures: 0, retryAfter: 0 }),
      );
    }
    return true;
  }
  const failures = (record.retryAfter ? 0 : record.failures) + 1;
  const retryAfter = failures >= 5 ? Date.now() + 5 * 60_000 : 0;
  await SecureStore.setItemAsync(
    pinKey,
    JSON.stringify({ ...record, failures, retryAfter }),
  );
  return false;
}

export async function setOfflinePin(pin: string, currentPin: string) {
  const profileId = auth.getState().profile?.id;
  if (!auth.getState().tokens || !profileId)
    throw new Error("Sign in to set your offline PIN.");
  if (!pinPattern.test(pin)) throw new Error("Enter a four-digit PIN.");
  const current = await readPin();
  if (current && !(await verifyPin(currentPin, current))) {
    throw new Error("The current PIN is incorrect.");
  }
  const salt = Crypto.randomUUID();
  const verifier = await pinVerifier(pin, salt);
  if (!auth.getState().tokens || auth.getState().profile?.id !== profileId)
    throw new Error("Sign in to set your offline PIN.");
  await SecureStore.setItemAsync(
    pinKey,
    JSON.stringify({ salt, verifier, failures: 0, retryAfter: 0 }),
  );
  auth.setState({ pinEnabled: true });
}

export async function unlockWithPin(pin: string) {
  if (!auth.getState().locked || !auth.getState().pinEnabled) return false;
  const record = await readPin();
  if (!record || !(await verifyPin(pin, record))) return false;
  return restoreLockedTokens();
}

export async function loadSession() {
  try {
    const [raw, biometric, pin] = await Promise.all([
      SecureStore.getItemAsync(tokenKey),
      SecureStore.getItemAsync(biometricKey),
      readPin(),
    ]);
    const locked = !!raw && (biometric === "1" || !!pin);
    auth.setState({
      locked,
      biometricsEnabled: !!raw && biometric === "1",
      pinEnabled: !!raw && !!pin,
      tokens: raw && !locked ? JSON.parse(raw) : null,
    });
  } finally {
    auth.setState({ ready: true });
  }
}

export async function setTokens(tokens: Tokens | null) {
  if (tokens) {
    await SecureStore.setItemAsync(tokenKey, JSON.stringify(tokens));
    if (!auth.getState().locked) auth.setState({ tokens });
  } else {
    await SecureStore.deleteItemAsync(tokenKey);
    await SecureStore.deleteItemAsync(biometricKey);
    await SecureStore.deleteItemAsync(pinKey);
    auth.setState({
      tokens,
      profile: null,
      profileLoaded: false,
      locked: false,
      biometricsEnabled: false,
      pinEnabled: false,
    });
  }
}

export async function startPasswordSession(
  tokens: Tokens,
  profile: Profile,
  keepDeviceUnlock: boolean,
) {
  if (!keepDeviceUnlock) {
    await setSetting("profile", null);
    await setTokens(null);
  }
  await SecureStore.setItemAsync(tokenKey, JSON.stringify(tokens));
  await setSetting("profile", JSON.stringify(profile));
  auth.setState({ tokens, profile, locked: false, profileLoaded: true });
}

async function confirmBiometrics() {
  if (
    !(await LocalAuthentication.hasHardwareAsync()) ||
    !(await LocalAuthentication.isEnrolledAsync())
  ) {
    throw new Error(
      "Set up a fingerprint or face unlock in your device settings first.",
    );
  }
  return (
    await LocalAuthentication.authenticateAsync({
      promptMessage: "Unlock Genco Farm Hub",
      cancelLabel: "Use password",
      disableDeviceFallback: true,
      biometricsSecurityLevel: "strong",
    })
  ).success;
}

export async function setBiometrics(enabled: boolean) {
  if (enabled && !(await confirmBiometrics())) return;
  if (enabled) await SecureStore.setItemAsync(biometricKey, "1");
  else await SecureStore.deleteItemAsync(biometricKey);
  auth.setState({ biometricsEnabled: enabled });
}

export function lockSession() {
  if (auth.getState().biometricsEnabled || auth.getState().pinEnabled) {
    auth.setState({
      tokens: null,
      profile: null,
      profileLoaded: false,
      locked: true,
    });
  }
}

export async function unlockSession() {
  if (
    !auth.getState().locked ||
    !auth.getState().biometricsEnabled ||
    !(await confirmBiometrics())
  )
    return false;
  return restoreLockedTokens();
}

async function restoreLockedTokens() {
  const raw = await SecureStore.getItemAsync(tokenKey);
  if (!raw)
    throw new Error("Sign in with your password to start a new session.");
  auth.setState({ tokens: JSON.parse(raw), locked: false });
  return true;
}
