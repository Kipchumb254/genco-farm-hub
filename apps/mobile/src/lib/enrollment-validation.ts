import { z } from "zod";
import { livestockError } from "./enrollment-livestock.ts";

const yesNo = ["Yes", "No"] as const;
const sharedDecision = ["Woman", "Man", "Jointly"] as const;
export const ownershipFields = [
  [
    "livestockOwnership",
    "Livestock ownership",
    "Select ownership",
    ["Individually", "Jointly with spouse", "As part of group"],
  ],
  [
    "animalManager",
    "Who manages these animals?",
    "Select who manages",
    ["Man", "Woman", "Jointly", "Other"],
  ],
  [
    "saleDecision",
    "Who decides when animals are sold?",
    "Select who decides",
    sharedDecision,
  ],
  [
    "offtakerNegotiator",
    "Who will negotiate directly with offtakers or buyers?",
    "Select who negotiates",
    sharedDecision,
  ],
  [
    "incomeControl",
    "Who will control the income?",
    "Select who controls income",
    sharedDecision,
  ],
  [
    "livestockInsurance",
    "Do you have livestock insurance?",
    "Yes or No",
    yesNo,
  ],
  [
    "marketInformation",
    "How do you want to receive market information?",
    "Select how to receive information",
    ["Phone", "Radio", "Field Agent"],
  ],
  [
    "trainingInterest",
    "Are you interested in financial training and other training by GENCO?",
    "Yes or No",
    yesNo,
  ],
] as const;

const requiredFields = [
  [
    ["date", "date of registration"],
    ["name", "full name"],
    ["gender", "gender"],
    ["age", "age"],
    ["householdRole", "household role"],
    ["registeringAs", "registering as"],
    ["nationalId", "ID number (enter 0 if the farmer has no ID)"],
    ["phone", "phone number (enter 0 if the farmer has no phone)"],
  ],
  [
    ["maleGoats", "male goat count"],
    ["femaleGoats", "female goat count"],
    ["age1to4", "goats aged 1 to 4 months"],
    ["age5to8", "goats aged 5 to 8 months"],
    ["age8plus", "goats in the 8+ month group"],
    ["sheep", "total sheep"],
    ["cattle", "total cattle"],
    ["vaccinated", "vaccinated"],
    ["dewormed", "dewormed"],
  ],
  ownershipFields.map(([key, label]) => [key, label]),
] as const;

export function enrollmentStepError(
  step: number,
  form: Record<string, string>,
  today: string,
) {
  const missing = requiredFields[step]?.find(([key]) => !form[key]?.trim());
  if (missing) return `Fill in or select the ${missing[1]}.`;

  if (
    step === 0 &&
    form.registeringAs?.endsWith("group") &&
    !form.groupName?.trim()
  ) {
    return "Enter the group name.";
  }

  if (step === 1) {
    const invalid = livestockError(form, today);
    if (invalid) return invalid;
    if (form.dewormed === "Yes") {
      const date = form.dewormingDate ?? "";
      if (!z.iso.date().safeParse(date).success || date > today) {
        return "Select the deworming date. It must be today or earlier.";
      }
    }
  }

  return "";
}
