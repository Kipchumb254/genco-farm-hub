import { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { useTheme } from "./theme";

function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function FieldSetupPrompt({
  name,
  onOpenSettings,
}: {
  name: string;
  onOpenSettings?: () => void;
}) {
  const { styles } = useTheme();
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const tick = setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => clearInterval(tick);
  }, []);

  return (
    <>
      <Text accessibilityRole="header" style={styles.label}>
        {greeting(hour)}, {name}
      </Text>
      <Text style={styles.body}>
        Kindly complete your field settings first.
      </Text>
      {onOpenSettings && (
        <>
          <Text style={styles.body}>County, subcounty, and ward</Text>
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            onPress={onOpenSettings}
          >
            <Text style={styles.buttonLabel}>Open Settings</Text>
          </Pressable>
        </>
      )}
    </>
  );
}
