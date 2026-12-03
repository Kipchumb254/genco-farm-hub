import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "Genco Farm Hub",
  icon: "../../images/logo.png",
  slug: "genco-farm-hub",
  scheme: "genco",
  platforms: ["android", "ios"],
  android: { package: "ke.co.genco.farmhub" },
  ios: { bundleIdentifier: "ke.co.genco.farmhub" },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-image-picker",
      {
        cameraPermission: "Allow Genco Farm Hub to take an animal photo for offtake.",
        photosPermission: false,
        microphonePermission: false,
      },
    ],
    [
      "expo-local-authentication",
      {
        faceIDPermission:
          "Allow Genco Farm Hub to unlock your workspace with Face ID.",
      },
    ],
  ],
};

export default config;
