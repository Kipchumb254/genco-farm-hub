import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Crypto from "expo-crypto";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api, ApiError, jsonPost } from "../api/client";
import { today } from "../lib/local-date";
import type { Profile } from "../store/auth";
import { EntryInput } from "./entry-input";
import { registrationContext, type FieldSettings } from "./field-settings";
import { FieldSetupPrompt } from "./field-setup-prompt";
import { OptionPicker } from "./option-picker";
import { themedStyles, useTheme } from "./theme";

export const orderActions = [
  "View Available Orders",
  "Place Orders",
  "Track Submitted Orders",
] as const;
const animals = { goat: "Goats", sheep: "Sheep", cattle: "Cattle" } as const;
type Animal = keyof typeof animals;
type Programme = { id: number; name: string };
type Order = {
  id: number;
  programme: number;
  programme_name: string;
  animal: Animal;
  quantity: number;
  remaining: number;
  created_at: string;
};
type Submission = {
  id: number;
  order: number | null;
  animal: Animal;
  quantity: number;
  officer_name: string;
  programme_name: string;
  date: string;
  county: string;
  subcounty: string;
  ward: string;
  location: string;
  feedback: string;
  created_at: string;
};
type Page<T> = { results: T[]; next: string | null };
const number = new Intl.NumberFormat("en-KE");
const date = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const displayDay = (value: string) => date.format(new Date(value));

function errorText(cause: unknown, fallback: string) {
  if (
    cause instanceof ApiError &&
    cause.data &&
    typeof cause.data === "object"
  ) {
    const data = cause.data as Record<string, unknown>;
    if (typeof data.detail === "string") return data.detail;
    const first = Object.values(data).find(Array.isArray);
    if (typeof first?.[0] === "string") return first[0];
  }
  return fallback;
}

function useOrderPage<T extends { id: number }>(path: string) {
  const [records, setRecords] = useState<T[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  const load = useCallback(
    async (offset = 0) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setBusy(true);
      setError("");
      try {
        const separator = path.includes("?") ? "&" : "?";
        const page = await api<Page<T>>(path + separator + "offset=" + offset, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setRecords((current) =>
          offset
            ? [
                ...current,
                ...page.results.filter(
                  (row) => !current.some(({ id }) => id === row.id),
                ),
              ]
            : page.results,
        );
        setNextOffset(page.next ? offset + page.results.length : null);
      } catch {
        if (!controller.signal.aborted)
          setError(
            "Could not load orders. Check the connection to the server and try again.",
          );
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [path],
  );

  useEffect(() => {
    const initial = new AbortController();
    void Promise.resolve().then(() => {
      if (!initial.signal.aborted) void load();
    });
    return () => {
      initial.abort();
      request.current?.abort();
    };
  }, [load]);
  return { records, nextOffset, busy, error, load };
}

function PageActions<T extends { id: number }>({
  page,
  empty,
}: {
  page: ReturnType<typeof useOrderPage<T>>;
  empty: string;
}) {
  const { colors, styles } = useTheme();
  return (
    <>
      {page.busy && (
        <ActivityIndicator
          accessibilityLabel="Loading orders"
          color={colors.accent}
        />
      )}
      {!!page.error && <Text style={styles.error}>{page.error}</Text>}
      {!page.busy && !page.error && page.records.length === 0 && (
        <Text style={styles.body}>{empty}</Text>
      )}
      {!page.busy && page.nextOffset !== null && (
        <Action
          label="Load more"
          onPress={() => void page.load(page.nextOffset ?? 0)}
        />
      )}
    </>
  );
}

function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { mode } = useTheme();
  const ui = uiThemes[mode];
  return (
    <Pressable
      accessibilityRole="button"
      style={ui.secondary}
      onPress={onPress}
      disabled={disabled}
    >
      <Text style={ui.accent}>{label}</Text>
    </Pressable>
  );
}

function Select({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: string[];
  value: string;
  onSelect: (value: string) => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [open, setOpen] = useState(false);
  return (
    <View style={ui.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + (value ? ", " + value : "")}
        style={[styles.input, ui.selector]}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
      >
        <Text style={value ? styles.label : styles.body}>
          {value || "Select " + label.toLowerCase()}
        </Text>
        <MaterialCommunityIcons
          name="chevron-down"
          size={20}
          color={colors.accent}
        />
      </Pressable>
      {open && (
        <OptionPicker
          label={label}
          options={options}
          value={value}
          onSelect={(choice) => {
            onSelect(choice);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </View>
  );
}

function AvailabilityDate({
  value,
  onChange,
}: {
  value: string;
  onChange: (date: string) => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [open, setOpen] = useState(false);
  const picker = {
    mode: "date" as const,
    value: new Date(value + "T12:00:00"),
    onValueChange: (_event: unknown, selected: Date) =>
      onChange(today(selected)),
  };
  return (
    <View style={ui.field}>
      <Text style={styles.label}>Available date</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Available date, " + displayDay(value)}
        style={[styles.input, ui.selector]}
        onPress={() => {
          Keyboard.dismiss();
          if (Platform.OS === "android") DateTimePickerAndroid.open(picker);
          else setOpen(!open);
        }}
      >
        <Text style={styles.label}>{displayDay(value)}</Text>
        <MaterialCommunityIcons
          name="calendar-blank-outline"
          size={20}
          color={colors.accent}
        />
      </Pressable>
      {Platform.OS === "ios" && open && (
        <DateTimePicker {...picker} display="spinner" />
      )}
    </View>
  );
}

function OrderForm({
  context,
  programmeList,
  order,
  onSaved,
}: {
  context: FieldSettings | null;
  programmeList?: Programme[];
  order?: Order;
  onSaved: () => void;
}) {
  const { styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const admin = !!programmeList;
  const [animal, setAnimal] = useState<Animal | null>(null);
  const [programme, setProgramme] = useState<Programme | null>(
    () => programmeList?.find(({ id }) => id === context?.programmeId) ?? null,
  );
  const animalType = order?.animal ?? animal;
  const [quantity, setQuantity] = useState("");
  const [location, setLocation] = useState(context?.location ?? "");
  const [available, setAvailable] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const attempt = useRef<{ fingerprint: string; client_id: string } | null>(
    null,
  );

  async function submit() {
    if (sending.current) return;
    if (!animalType) return setError("Select an animal type.");
    const count = Number(quantity);
    if (!/^\d+$/.test(quantity) || count < 1 || count > 2147483647)
      return setError("Enter a positive whole number of animals.");
    if (admin && !programme)
      return setError("Select the programme for the order.");
    if (!admin && (!context || !location.trim()))
      return setError("Enter the location where the livestock are available.");
    const body = admin
      ? { programme: programme?.id, animal: animalType, quantity: count }
      : {
          field_context: {
            ...registrationContext(context!),
            location: location.trim(),
            date: available,
          },
          ...(order ? { order: order.id } : { animal: animalType }),
          quantity: count,
        };
    const fingerprint = JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint)
      attempt.current = { fingerprint, client_id: Crypto.randomUUID() };
    sending.current = true;
    setBusy(true);
    setError("");
    Keyboard.dismiss();
    try {
      await api(
        admin ? "/api/v1/orders/" : "/api/v1/orders/submissions/",
        jsonPost({ ...body, client_id: attempt.current.client_id }),
      );
      attempt.current = null;
      setQuantity("");
      onSaved();
    } catch (cause) {
      setError(
        errorText(
          cause,
          "Could not send the order. Check your connection and try again.",
        ),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={ui.title}>
        {admin
          ? "Create an order"
          : order
            ? "Submit livestock for order #" + order.id
            : "Report livestock available for offtake"}
      </Text>
      {admin && (
        <Select
          label="Programme"
          options={programmeList.map(({ name }) => name)}
          value={programme?.name ?? ""}
          onSelect={(value) => {
            setProgramme(
              programmeList.find(({ name }) => name === value) ?? null,
            );
          }}
        />
      )}
      {!order && (
        <Select
          label="Animal type"
          options={Object.values(animals)}
          value={animal ? animals[animal] : ""}
          onSelect={(value) => {
            const chosen = (Object.keys(animals) as Animal[]).find(
              (key) => animals[key] === value,
            );
            if (chosen) setAnimal(chosen);
          }}
        />
      )}
      {!admin && (
        <>
          <AvailabilityDate value={available} onChange={setAvailable} />
          <EntryInput
            label="Location name"
            value={location}
            onChange={setLocation}
            maxLength={150}
            placeholder="Enter location"
          />
        </>
      )}
      <EntryInput
        label={
          animalType
            ? "Number of " + animals[animalType].toLowerCase()
            : "Number of animals"
        }
        placeholder="Enter quantity"
        keyboardType="number-pad"
        maxLength={10}
        value={quantity}
        onChange={setQuantity}
      />
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        style={styles.button}
        disabled={busy}
        onPress={() => void submit()}
      >
        <Text style={styles.buttonLabel}>
          {busy ? "Sending..." : admin ? "Place order" : "Submit availability"}
        </Text>
      </Pressable>
    </View>
  );
}

function ActiveOrders({
  name,
  context,
  openSettings,
}: {
  name: string;
  context: FieldSettings | null;
  openSettings: () => void;
}) {
  const { styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const page = useOrderPage<Order>("/api/v1/orders/");
  const [selected, setSelected] = useState<Order | null>(null);
  const [notice, setNotice] = useState("");
  return (
    <>
      <Text style={ui.title}>Active orders</Text>
      <Action
        label="Refresh orders"
        disabled={page.busy}
        onPress={() => void page.load()}
      />
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={ui.accent}>
          {notice}
        </Text>
      )}
      {selected ? (
        context?.programmeId === selected.programme ? (
          <>
            <OrderForm
              key={selected.id}
              context={context}
              order={selected}
              onSaved={() => {
                setNotice("Livestock availability received.");
                setSelected(null);
                void page.load();
              }}
            />
            <Action
              label="Back to active orders"
              onPress={() => setSelected(null)}
            />
          </>
        ) : (
          <>
            {context && (
              <Text style={styles.body}>
                Select the programme for this order in Settings to contribute.
              </Text>
            )}
            <View style={styles.card}>
              {context ? (
                <Action label="Open Settings" onPress={openSettings} />
              ) : (
                <FieldSetupPrompt name={name} onOpenSettings={openSettings} />
              )}
            </View>
            <Action label="Cancel" onPress={() => setSelected(null)} />
          </>
        )
      ) : (
        <>
          {page.records.map((order) => (
            <View key={order.id} style={styles.card}>
              <View style={ui.summary}>
                <Text style={ui.title}>{animals[order.animal]}</Text>
                <Text style={ui.accent}>Order #{order.id}</Text>
              </View>
              <Text style={styles.body}>
                {order.programme_name} · {displayDay(order.created_at)}
              </Text>
              <View style={ui.balance}>
                <Text style={ui.accent}>
                  {number.format(order.remaining)} remaining
                </Text>
                <Text style={styles.body}>
                  of {number.format(order.quantity)}
                </Text>
              </View>
              <Action
                label="Submit availability"
                onPress={() => {
                  setSelected(order);
                  setNotice("");
                }}
              />
            </View>
          ))}
          <PageActions
            page={page}
            empty="No active orders for your programmes."
          />
        </>
      )}
    </>
  );
}

function PlaceOrders({
  name,
  admin,
  context,
  openSettings,
}: {
  admin: boolean;
  name: string;
  context: FieldSettings | null;
  openSettings: () => void;
}) {
  const { colors, styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const [programmes, setProgrammes] = useState<Programme[] | null>(null);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  async function load() {
    setFailed(false);
    try {
      setProgrammes(await api<Programme[]>("/api/v1/orders/programmes/"));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    void api<Programme[]>("/api/v1/orders/programmes/", {
      signal: controller.signal,
    }).then(
      (rows) => {
        if (!controller.signal.aborted) setProgrammes(rows);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
  }, [admin]);
  if (admin && failed)
    return (
      <View style={styles.card}>
        <Text style={styles.error}>Could not load programmes.</Text>
        <Action label="Try again" onPress={() => void load()} />
      </View>
    );
  if (admin && !programmes)
    return (
      <ActivityIndicator
        accessibilityLabel="Loading programmes"
        color={colors.accent}
      />
    );
  if (!admin && !context)
    return (
      <View style={styles.card}>
        <FieldSetupPrompt name={name} onOpenSettings={openSettings} />
      </View>
    );
  if (programmes?.length === 0)
    return (
      <Text style={styles.body}>
        Create a programme before placing an order.
      </Text>
    );
  return (
    <>
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={ui.accent}>
          {notice}
        </Text>
      )}
      <OrderForm
        context={context}
        programmeList={programmes ?? undefined}
        onSaved={() =>
          setNotice(
            admin ? "Order placed." : "Livestock availability received.",
          )
        }
      />
    </>
  );
}

function Feedback({ row, onSaved }: { row: Submission; onSaved: () => void }) {
  const { styles } = useTheme();
  const [feedback, setFeedback] = useState(row.feedback);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    setError("");
    try {
      await api("/api/v1/orders/submissions/" + row.id + "/feedback/", {
        ...jsonPost({ feedback }),
        method: "PATCH",
      });
      onSaved();
    } catch (cause) {
      setError(errorText(cause, "Could not save feedback."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <EntryInput
        label="Feedback"
        placeholder="Write feedback for the field officer"
        maxLength={2000}
        value={feedback}
        onChange={setFeedback}
        multiline
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
      <Action
        label={busy ? "Saving feedback..." : "Save feedback"}
        disabled={busy}
        onPress={() => void save()}
      />
    </>
  );
}

function SubmittedOrders({ all }: { all: boolean }) {
  const { styles, mode } = useTheme();
  const ui = uiThemes[mode];
  const page = useOrderPage<Submission>(
    "/api/v1/orders/submissions/" + (all ? "?all=1" : ""),
  );
  return (
    <>
      <Action
        label="Refresh submissions"
        disabled={page.busy}
        onPress={() => void page.load()}
      />
      {page.records.map((row) => (
        <View key={row.id} style={styles.card}>
          <View style={ui.summary}>
            <Text style={ui.title}>
              {number.format(row.quantity)} {animals[row.animal].toLowerCase()}
            </Text>
            <Text style={ui.accent}>Received</Text>
          </View>
          <Text style={styles.label}>
            {row.order ? "Order #" + row.order : "Available for offtake"}
          </Text>
          {all && (
            <Text style={styles.body}>
              {row.officer_name} · {row.programme_name}
            </Text>
          )}
          <Text style={styles.body}>
            Submitted {displayDay(row.created_at)}. Available{" "}
            {displayDay(row.date)}.
          </Text>
          <Text style={styles.body}>
            {[row.location, row.ward, row.subcounty, row.county].join(" · ")}
          </Text>
          {all ? (
            <Feedback
              key={row.feedback}
              row={row}
              onSaved={() => void page.load()}
            />
          ) : (
            <View style={ui.balance}>
              <Text style={styles.label}>Feedback</Text>
              <Text style={styles.body}>
                {row.feedback || "No feedback yet"}
              </Text>
            </View>
          )}
        </View>
      ))}
      <PageActions page={page} empty="No order submissions yet." />
    </>
  );
}

export function Orders({
  section,
  profile,
  context,
  openSettings,
}: {
  section: (typeof orderActions)[number];
  profile: Profile;
  context: FieldSettings | null;
  openSettings: () => void;
}) {
  const admin = profile.can_manage_orders ?? profile.role === "admin";
  const [all, setAll] = useState(false);
  let content: ReactNode;
  if (section === "View Available Orders")
    content = (
      <ActiveOrders
        name={profile.name}
        context={context}
        openSettings={openSettings}
      />
    );
  else if (section === "Place Orders")
    content = (
      <PlaceOrders
        name={profile.name}
        admin={admin}
        context={context}
        openSettings={openSettings}
      />
    );
  else
    content = (
      <>
        {admin && (
          <Action
            label={all ? "View my submissions" : "View officer submissions"}
            onPress={() => setAll(!all)}
          />
        )}
        <SubmittedOrders key={String(all)} all={all} />
      </>
    );
  return content;
}

const uiThemes = themedStyles((colors) =>
  StyleSheet.create({
    title: {
      color: colors.ink,
      fontWeight: "800",
      fontSize: 18,
      flexShrink: 1,
    },
    field: { gap: 6 },
    summary: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 6,
    },
    selector: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      gap: 8,
    },
    secondary: {
      minHeight: 44,
      backgroundColor: colors.tint,
      borderRadius: 11,
      alignItems: "center",
      justifyContent: "center",
      padding: 10,
    },
    accent: { fontWeight: "800", color: colors.accent },
    balance: {
      gap: 4,
      backgroundColor: colors.tint,
      padding: 10,
      borderRadius: 10,
    },
  }),
);
