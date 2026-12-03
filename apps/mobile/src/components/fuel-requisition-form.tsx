import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { today } from "../lib/local-date";
import { costInCents, validOfficialPhone } from "../lib/per-diem";
import type { Profile } from "../store/auth";
import { saveOperation } from "../sync/runner";
import { EntryInput } from "./entry-input";
import { registrationContext, type FieldSettings } from "./field-settings";
import { themedStyles, useTheme } from "./theme";

const maxReceiptSize = 1024 * 1024;
const blank = { last: "", current: "", amount: "", purpose: "" };

export function FuelRequisitionForm({
  profile,
  context,
  onSaved,
}: {
  profile: Profile;
  context: FieldSettings;
  onSaved: () => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [form, setForm] = useState(blank);
  const [receipt, setReceipt] = useState<{
    name: string;
    base64: string;
  } | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<
    "submitted" | "queued" | null
  >(null);
  const phone = profile.phone?.trim() ?? "";
  const phoneReady = validOfficialPhone(phone);

  function update(key: keyof typeof form, value: string) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setError("");
  }

  async function chooseReceipt() {
    setPicking(true);
    setError("");
    try {
      const result = await getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const file = new File(asset.uri);
      const size = asset.size ?? file.size;
      if (!size || size > maxReceiptSize) {
        setError("Choose a PDF, JPEG, or PNG receipt up to 1 MB.");
        return;
      }
      const base64 = await file.base64();
      if (!base64 || base64.length > 4 * Math.ceil(maxReceiptSize / 3)) {
        setError("Choose a PDF, JPEG, or PNG receipt up to 1 MB.");
        return;
      }
      setReceipt({ name: asset.name, base64 });
    } catch {
      setError("Could not read that receipt. Choose the file again.");
    } finally {
      setPicking(false);
    }
  }

  async function submit() {
    if (saving.current || picking) return;
    if (!/^\d{1,9}$/.test(form.last) || !/^\d{1,9}$/.test(form.current)) {
      return setError("Enter both speedometer readings as whole numbers.");
    }
    if (Number(form.current) < Number(form.last)) {
      return setError("The current reading must be at least the last reading.");
    }
    if (!costInCents(form.amount))
      return setError("Enter a valid amount above zero in KES.");
    if (!form.purpose.trim())
      return setError("Enter the purpose of the request.");
    if (!phoneReady)
      return setError(
        "Ask your administrator to set your official transaction phone number in your user account.",
      );
    if (!receipt) return setError("Attach the receipt before submitting.");
    saving.current = true;
    setBusy(true);
    setError("");
    Keyboard.dismiss();
    try {
      const synced = await saveOperation(profile, "fuel.create", {
        field_context: { ...registrationContext(context), date: today() },
        last_reading: Number(form.last),
        current_reading: Number(form.current),
        amount: form.amount.trim(),
        purpose: form.purpose.trim(),
        receipt: receipt.base64,
      });
      setConfirmation(synced ? "submitted" : "queued");
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save your requisition.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (confirmation)
    return (
      <View style={[styles.card, ui.confirmation]}>
        <MaterialCommunityIcons
          name="check-circle"
          size={48}
          color={colors.accent}
        />
        <Text accessibilityRole="header" style={ui.heading}>
          Fuel requisition saved
        </Text>
        <Text style={styles.body}>
          {confirmation === "submitted" ? "Submitted" : "Queued for sync"}
        </Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => {
            setForm(blank);
            setReceipt(null);
            setConfirmation(null);
          }}
        >
          <Text style={styles.buttonLabel}>Record another requisition</Text>
        </Pressable>
      </View>
    );

  return (
    <>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={ui.heading}>
          Fuel Requisition
        </Text>
        <EntryInput
          label="Last speedometer reading"
          placeholder="Enter last reading"
          keyboardType="number-pad"
          maxLength={9}
          value={form.last}
          onChange={(value) => update("last", value)}
        />
        <EntryInput
          label="Current speedometer reading"
          placeholder="Enter current reading"
          keyboardType="number-pad"
          maxLength={9}
          value={form.current}
          onChange={(value) => update("current", value)}
        />
        <EntryInput
          label="Amount requested (KES)"
          placeholder="Enter amount"
          keyboardType="decimal-pad"
          maxLength={12}
          value={form.amount}
          onChange={(value) => update("amount", value)}
        />
        <EntryInput
          label="Purpose"
          placeholder="Enter the purpose of the request"
          maxLength={1000}
          multiline
          style={[styles.input, ui.purpose]}
          value={form.purpose}
          onChange={(value) => update("purpose", value)}
        />
        <Text style={styles.label}>Official M-Pesa transaction number</Text>
        <Text style={[styles.input, ui.readOnly]}>
          {phone || "No phone set"}
        </Text>
        {!phoneReady && (
          <Text style={styles.body}>
            Ask your administrator to update your official phone in your user
            account.
          </Text>
        )}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.label}>
          Receipt required
        </Text>
        <Text style={styles.body}>PDF, JPEG, or PNG up to 1 MB.</Text>
        {receipt && <Text style={styles.label}>{receipt.name}</Text>}
        <Pressable
          accessibilityRole="button"
          style={ui.attachment}
          disabled={picking || busy}
          onPress={() => void chooseReceipt()}
        >
          <MaterialCommunityIcons
            name="paperclip"
            size={22}
            color={colors.accent}
          />
          <Text style={ui.attachmentText}>
            {receipt ? "Replace receipt" : "Attach receipt"}
          </Text>
        </Pressable>
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        disabled={picking || busy}
        onPress={() => void submit()}
      >
        <Text style={styles.buttonLabel}>
          {busy ? "Saving requisition" : "Submit Fuel Requisition"}
        </Text>
      </Pressable>
    </>
  );
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    heading: { fontSize: 20, color: colors.ink, fontWeight: "800" },
    purpose: { minHeight: 68, textAlignVertical: "top" },
    readOnly: { backgroundColor: colors.soft },
    attachment: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: 8,
      minHeight: 46,
      padding: 10,
      borderRadius: 12,
      backgroundColor: colors.tint,
    },
    attachmentText: { color: colors.accent, fontWeight: "700", fontSize: 15 },
    confirmation: { alignItems: "center", padding: 22, gap: 12 },
  }),
);
