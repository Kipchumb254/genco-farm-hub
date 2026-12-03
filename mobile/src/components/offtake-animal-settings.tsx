import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { getSetting, setSetting } from "../sync/storage";
import { OptionPicker } from "./option-picker";
import { useTheme } from "./theme";

export const offtakeAnimalTypes = ["Goats", "Sheep", "Cattle"] as const;
export type OfftakeAnimalType = (typeof offtakeAnimalTypes)[number];
export const offtakeAnimalTypeKey = (profileId: number) =>
  `offtake-animal-type:${profileId}`;

export function isOfftakeAnimalType(
  value: string | null,
): value is OfftakeAnimalType {
  return offtakeAnimalTypes.some((type) => type === value);
}

export function OfftakeAnimalSettings({ profileId }: { profileId: number }) {
  const { styles } = useTheme();
  const [animal, setAnimal] = useState<OfftakeAnimalType>("Goats");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const key = offtakeAnimalTypeKey(profileId);

  useEffect(() => {
    let active = true;
    void getSetting(key)
      .then((value) => {
        if (active) setAnimal(isOfftakeAnimalType(value) ? value : "Goats");
      })
      .catch(() => {
        if (active) setError("Could not load the saved animal type.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [key]);

  async function select(value: string) {
    setOpen(false);
    if (!isOfftakeAnimalType(value)) return;
    setError("");
    setBusy(true);
    try {
      await setSetting(key, value);
      setAnimal(value);
    } catch {
      setError("Could not save the animal type.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.settingsSection}>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => setOpen(true)}
      >
        <Text style={styles.label}>Offtake animal type</Text>
        <Text style={styles.body}>{animal}</Text>
      </Pressable>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {open && (
        <OptionPicker
          label="Offtake animal type"
          compact
          options={[...offtakeAnimalTypes]}
          value={animal}
          onClose={() => setOpen(false)}
          onSelect={(value) => void select(value)}
        />
      )}
    </View>
  );
}
