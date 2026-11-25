import { Pressable, ScrollView, Switch, Text, View } from "react-native";

import { styles } from "../../src/components/theme";
import { auth, setTokens } from "../../src/store/auth";
import { requestSync, status } from "../../src/sync/runner";
import { setSetting } from "../../src/sync/storage";

export default function Home() {
  const profile = auth((state) => state.profile);
  const { online, pending, failed, errors, socket, saveData } = status();
  if (!profile) return null;
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.title}>{profile.name}</Text>
      <Text style={styles.body}>{profile.role.replaceAll("_", " ")}</Text>
      <View style={styles.card}>
        <Text style={styles.label}>Programmes</Text>
        <Text style={styles.body}>
          {profile.programmes.map(({ name }) => name).join(", ") ||
            "No programmes assigned"}
        </Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.body}>
          Network · {online ? "Online" : "Offline"}
        </Text>
        <Text style={styles.body}>
          Outbox · {pending} pending, {failed} failed
        </Text>
        <Text style={styles.body}>Realtime · {socket}</Text>
        {errors.map((error, index) => (
          <Text key={index} style={styles.error}>
            {error}
          </Text>
        ))}
      </View>
      <View style={[styles.card, styles.row]}>
        <Text style={styles.label}>Save data</Text>
        <Switch
          accessibilityLabel="Save data"
          value={saveData}
          onValueChange={(enabled) => {
            status.setState({ saveData: enabled });
            void setSetting("save_data", enabled ? "1" : "0");
            if (!enabled) requestSync();
          }}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        onPress={async () => {
          await setSetting("profile", null);
          await setTokens(null);
        }}
      >
        <Text style={styles.buttonLabel}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}
