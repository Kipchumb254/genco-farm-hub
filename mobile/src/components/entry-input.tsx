import type { ReactNode } from "react";
import {
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
} from "react-native";

import { useTheme } from "./theme";

export function EntryInput({
  label,
  labelStyle,
  labelAccessory,
  onChange,
  ...props
}: Omit<TextInputProps, "onChange"> & {
  label: string;
  labelStyle?: StyleProp<TextStyle>;
  labelAccessory?: ReactNode;
  onChange: (value: string) => void;
}) {
  const { styles, colors, mode } = useTheme();
  const caption = <Text style={[styles.label, labelStyle]}>{label}</Text>;
  return (
    <View style={{ gap: 6 }}>
      {labelAccessory ? (
        <View style={styles.row}>
          {caption}
          {labelAccessory}
        </View>
      ) : (
        caption
      )}
      <TextInput
        accessibilityLabel={label}
        style={styles.input}
        onChangeText={onChange}
        keyboardAppearance={mode}
        placeholderTextColor={colors.muted}
        {...props}
      />
    </View>
  );
}
