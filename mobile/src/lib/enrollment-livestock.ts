import { z } from "zod";

export const vaccineOptions = [
  "PPR",
  "CCPP",
  "Sheep and Goat Pox",
  "Enterotoxemia",
  "Anthrax",
  "Rift Valley Fever",
  "Brucellosis",
  "Foot and Mouth Disease",
] as const;

export const censusMismatch =
  "Age distribution must match the total animal census.";

export function goatCounts(form: Record<string, string>) {
  const keys = ["maleGoats", "femaleGoats", "age1to4", "age5to8", "age8plus"];
  const values = keys.map((key) => form[key]?.trim() || "0");
  if (values.some((value) => !/^\d{1,7}$/.test(value))) return null;
  const [male, female, young, middle, older] = values.map(Number);
  return { census: male + female, distributed: young + middle + older };
}

export function livestockError(
  form: Record<string, string>,
  dateLimit: string,
) {
  const counts = goatCounts(form);
  if (!counts)
    return "Enter whole numbers for the goat census and age distribution.";
  if (counts.distributed !== counts.census) return censusMismatch;
  if (form.vaccinated === "Yes") {
    const selected = form.vaccines?.split(",").filter(Boolean) ?? [];
    if (
      !selected.length ||
      !selected.every((value) =>
        vaccineOptions.some((option) => option === value),
      )
    ) {
      return "Select the vaccines that were administered.";
    }
    const date = form.vaccinationDate ?? "";
    if (!z.iso.date().safeParse(date).success || date > dateLimit) {
      return "Select the last vaccination date. It must be today or earlier.";
    }
  }
  return "";
}
