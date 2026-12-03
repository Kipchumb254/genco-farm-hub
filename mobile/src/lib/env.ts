import { z } from "zod";

export const apiUrl = z
  .url({ protocol: /^https?$/ })
  .parse(process.env.EXPO_PUBLIC_API_URL)
  .replace(/\/$/, "");
