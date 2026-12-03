import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { themedStyles, useTheme } from "./theme";

export function OptionPicker({
  label,
  compact = false,
  options,
  value,
  onSelect,
  onClose,
}: {
  label: string;
  compact?: boolean;
  options: string[];
  value: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={ui.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Dismiss list"
          onPress={onClose}
        />
        <SafeAreaView
          edges={["bottom"]}
          accessibilityViewIsModal
          style={ui.sheet}
        >
          <View style={[styles.row, ui.header]}>
            <Text accessibilityRole="header" style={styles.label}>
              Select {label.toLowerCase()}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close list"
              hitSlop={10}
              onPress={onClose}
            >
              <MaterialCommunityIcons
                name="close"
                size={23}
                color={colors.ink}
              />
            </Pressable>
          </View>
          <FlatList
            data={options}
            keyExtractor={(item) => item}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: item === value }}
                accessibilityLabel={item}
                onPress={() => onSelect(item)}
                style={[
                  styles.row,
                  ui.option,
                  compact ? ui.compactOption : item === value && ui.selected,
                ]}
              >
                <Text
                  style={[
                    styles.body,
                    ui.optionText,
                    compact && ui.compactText,
                  ]}
                >
                  {item}
                </Text>
                {item === value && (
                  <MaterialCommunityIcons
                    name="check"
                    size={20}
                    color={colors.accent}
                  />
                )}
              </Pressable>
            )}
            ListEmptyComponent={
              <Text style={[styles.body, ui.option]}>
                No named locations are available in the published schedule for
                this ward.
              </Text>
            }
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "#0A241C80",
    },
    sheet: {
      maxHeight: "77%",
      minHeight: 150,
      backgroundColor: colors.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
    },
    header: { padding: 18, borderBottomWidth: 1, borderColor: colors.border },
    option: {
      minHeight: 49,
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    selected: { backgroundColor: colors.tint },
    optionText: { flexShrink: 1 },
    compactOption: { borderBottomWidth: 0, minHeight: 44, paddingVertical: 9 },
    compactText: { fontSize: 13 },
  }),
);
