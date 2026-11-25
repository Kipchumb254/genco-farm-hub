import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "Genco Farm Hub",
  slug: "genco-farm-hub",
  scheme: "genco",
  platforms: ["android", "ios"],
  android: { package: "ke.co.genco.farmhub" },
  ios: { bundleIdentifier: "ke.co.genco.farmhub" },
  plugins: ["expo-router", "expo-secure-store", "expo-sqlite"],
};

export default config;
