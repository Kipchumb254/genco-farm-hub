import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { vaccineOptions } from "../lib/enrollment-livestock";
import { themedStyles, useTheme } from "./theme";

export function VaccineChoices({
  value,
  onChange,
  compact = false,
}: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
}) {
  const { colors, mode } = useTheme();
  const ui = uiThemes[mode];
  const selectedVaccines = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const options = [...new Set([...vaccineOptions, ...selectedVaccines])];

  function toggleVaccine(vaccine: string) {
    const next = selectedVaccines.includes(vaccine)
      ? selectedVaccines.filter((option) => option !== vaccine)
      : [...selectedVaccines, vaccine];
    onChange(next.join(","));
  }

  return (
    <View style={ui.vaccineChoices}>
      {options.map((vaccine) => {
        const selected = selectedVaccines.includes(vaccine);
        return (
          <Pressable
            key={vaccine}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            style={[ui.vaccine, selected && ui.vaccineSelected]}
            onPress={() => toggleVaccine(vaccine)}
          >
            {selected && (
              <MaterialCommunityIcons
                name="check"
                size={14}
                color={colors.accent}
              />
            )}
            <Text
              style={[
                ui.vaccineText,
                compact && ui.compactText,
                selected && ui.selectedVaccineText,
              ]}
            >
              {vaccine}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    vaccineChoices: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    vaccine: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minHeight: 38,
      paddingHorizontal: 10,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    vaccineSelected: {
      backgroundColor: colors.tint,
      borderColor: colors.accent,
    },
    vaccineText: { fontSize: 12, color: colors.ink },
    compactText: { fontSize: 10 },
    selectedVaccineText: { color: colors.accent, fontWeight: "700" },
  }),
);
