import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { api } from "../api/client";
import { nairobiDate, nairobiGreeting } from "../lib/nairobi-time";
import type { Profile } from "../store/auth";
import { status } from "../sync/runner";
import type { FieldSettings } from "./field-settings";
import { themedStyles, useTheme } from "./theme";

type Place = { county: string; location: string };
type Progress = {
  as_of: string;
  registrations: {
    female: number;
    male: number;
    other: number;
    daily: number[];
    weekly: number[];
  };
  training: { sessions: number; female: number; male: number };
  registration_locations: (Place & { count: number })[];
  recent_locations: (Place & { date: string })[];
};

const monthName = new Intl.DateTimeFormat("en-KE", {
  timeZone: "Africa/Nairobi",
  month: "long",
});
const counts = new Intl.NumberFormat("en-KE");
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function MonthlyProgress({
  profile,
  activeLocation,
  onEnroll,
  onOfftake,
  onReports,
}: {
  profile: Profile;
  activeLocation: FieldSettings | null;
  onEnroll: () => void;
  onOfftake: () => void;
  onReports: () => void;
}) {
  const { colors, mode, styles } = useTheme();
  const ui = themes[mode];
  const [now, setNow] = useState(() => new Date());
  const [data, setData] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [chosenDay, setChosenDay] = useState<number | null>(null);
  const network = status((state) => state.online);
  const pending = status((state) => state.pending);
  const today = nairobiDate(now);
  const month = monthName.format(now);
  const monthKey = today.slice(0, 7);
  const progress = data?.as_of.startsWith(monthKey) ? data : null;
  const day = Number((progress?.as_of ?? today).slice(-2));
  const selectedDay = chosenDay !== null && chosenDay <= day ? chosenDay : day;
  const firstName = profile.name.trim().split(/\s+/)[0];
  const registration = progress?.registrations;
  const training = progress?.training;
  const daily = registration?.daily ?? [];
  const weekly = registration?.weekly ?? [];
  const firstWeekday =
    (new Date(`${monthKey}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const calendarRows = daily.length
    ? Math.ceil((firstWeekday + daily.length) / 7)
    : 0;
  const maxDay = Math.max(1, ...daily);
  const maxWeek = Math.max(1, ...weekly);
  const registrationLocations = progress?.registration_locations ?? [];
  const recentLocations = progress?.recent_locations ?? [];

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError(false);
    void api<Progress>("/api/v1/monthly-progress/", {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [profile.id, today, network, pending, retry]);

  const links = [
    ["account-plus-outline", "Enroll new farmers", onEnroll],
    ["scale-balance", "Offtake", onOfftake],
    ["chart-box-outline", "View all reports", onReports],
  ] as const;

  return (
    <View style={[styles.card, ui.panel]}>
      <View style={ui.intro}>
        <Text accessibilityRole="header" style={ui.greeting}>
          {nairobiGreeting(now)}
          {firstName ? ` ${firstName} 👋` : ""}
        </Text>
        <Text style={ui.caption}>
          Here is your current month’s progress overview.
        </Text>
        <View style={ui.month}>
          <MaterialCommunityIcons
            name="calendar-month-outline"
            size={15}
            color="#FFFFFF"
          />
          <Text style={ui.monthText}>{month} progress overview</Text>
        </View>
      </View>

      <View style={[ui.section, ui.withIcon]}>
        <View style={ui.iconTile}>
          <MaterialCommunityIcons
            name="map-marker-radius-outline"
            size={20}
            color={colors.accent}
          />
        </View>
        <View style={ui.flex}>
          <Text style={ui.caption}>Active county and location</Text>
          <Text style={ui.place}>
            {activeLocation
              ? `${activeLocation.county} · ${activeLocation.location}`
              : "Set your working location in Settings"}
          </Text>
        </View>
      </View>

      {!progress && busy && (
        <Text accessibilityLiveRegion="polite" style={ui.caption}>
          Loading your progress…
        </Text>
      )}
      {error && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh monthly progress"
          style={ui.retry}
          onPress={() => setRetry((value) => value + 1)}
        >
          <Text style={[ui.caption, ui.flex]}>
            {progress
              ? "Could not refresh your progress."
              : "Could not load your progress."}
          </Text>
          <MaterialCommunityIcons
            name="refresh"
            size={21}
            color={colors.accent}
          />
        </Pressable>
      )}

      {registration && training && (
        <>
          <View style={ui.kpis}>
            <SummaryCard
              title="Registered farmers"
              icon="account-group-outline"
              value={
                registration.female + registration.male + registration.other
              }
              breakdown={[
                ["Female", registration.female],
                ["Male", registration.male],
                ["Other / unspecified", registration.other],
              ]}
            />
            <SummaryCard
              title="Trained farmers"
              icon="school-outline"
              value={training.female + training.male}
              caption={`${training.sessions} ${training.sessions === 1 ? "session" : "sessions"} · attendance`}
              breakdown={[
                ["Female", training.female],
                ["Male", training.male],
              ]}
              training
            />
          </View>

          <View style={ui.section}>
            <Text accessibilityRole="header" style={ui.heading}>
              Daily registrations
            </Text>
            <Text accessibilityLiveRegion="polite" style={ui.caption}>
              {selectedDay} {month} ·{" "}
              {counts.format(daily[selectedDay - 1] ?? 0)} registered
            </Text>
            <View style={ui.calendarRow}>
              {weekdays.map((name) => (
                <Text key={name} style={ui.weekday}>
                  {name}
                </Text>
              ))}
            </View>
            {Array.from({ length: calendarRows }, (_, row) => (
              <View key={row} style={ui.calendarRow}>
                {weekdays.map((name, column) => {
                  const number = row * 7 + column - firstWeekday + 1;
                  if (number < 1 || number > daily.length)
                    return <View key={name} style={ui.calendarCell} />;
                  const count = daily[number - 1];
                  const future = number > day;
                  const high = count > 0 && count / maxDay >= 0.5;
                  return (
                    <Pressable
                      key={name}
                      accessibilityRole="button"
                      accessibilityLabel={`${number} ${month}, ${count} registrations`}
                      accessibilityState={{
                        selected: number === selectedDay,
                        disabled: future,
                      }}
                      disabled={future}
                      onPress={() => setChosenDay(number)}
                      style={[
                        ui.calendarCell,
                        future
                          ? ui.futureDay
                          : high
                            ? ui.highDay
                            : count
                              ? ui.mediumDay
                              : ui.emptyDay,
                        number === selectedDay && ui.selectedDay,
                      ]}
                    >
                      <Text style={[ui.dayNumber, high && ui.highText]}>
                        {number}
                      </Text>
                      {!future && (
                        <Text style={[ui.dayCount, high && ui.highText]}>
                          {counts.format(count)}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={ui.section}>
            <Text accessibilityRole="header" style={ui.heading}>
              Weekly registrations
            </Text>
            {weekly.map((count, index) => (
              <View key={index} style={ui.stat}>
                <View style={ui.week}>
                  <Text style={ui.label}>Week {index + 1}</Text>
                  <Text style={ui.caption}>
                    {index * 7 + 1}–
                    {index === 3 ? daily.length : (index + 1) * 7}
                  </Text>
                </View>
                <View style={ui.track}>
                  <View
                    style={[
                      ui.trackFill,
                      { width: `${(count / maxWeek) * 100}%` },
                    ]}
                  />
                </View>
                <Text style={ui.count}>{counts.format(count)}</Text>
              </View>
            ))}
          </View>

          <View style={ui.section}>
            <Text accessibilityRole="header" style={ui.heading}>
              Registrations by location
            </Text>
            {registrationLocations.length ? (
              registrationLocations.map(({ county, location, count }) => (
                <View key={`${county}:${location}`} style={ui.placeRow}>
                  <View style={ui.flex}>
                    <Text style={ui.place}>
                      {location || "Location not recorded"}
                    </Text>
                    {!!county && <Text style={ui.caption}>{county}</Text>}
                  </View>
                  <Text style={ui.count}>{counts.format(count)}</Text>
                </View>
              ))
            ) : (
              <Text style={ui.caption}>
                No registrations recorded this month.
              </Text>
            )}
          </View>

          <View style={ui.section}>
            <Text accessibilityRole="header" style={ui.heading}>
              Recently visited locations
            </Text>
            {recentLocations.length ? (
              recentLocations.map(({ county, location, date }) => (
                <View key={`${county}:${location}`} style={ui.placeRow}>
                  <MaterialCommunityIcons
                    name="map-marker-outline"
                    size={16}
                    color={colors.accent}
                  />
                  <View style={ui.flex}>
                    <Text style={ui.place}>{location}</Text>
                    {!!county && <Text style={ui.caption}>{county}</Text>}
                  </View>
                  <Text style={ui.caption}>
                    {Number(date.slice(-2))} {month}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={ui.caption}>
                No field visits recorded this month.
              </Text>
            )}
          </View>
        </>
      )}

      <View style={ui.section}>
        <Text accessibilityRole="header" style={ui.heading}>
          Quick links
        </Text>
        {links.map(([icon, title, open]) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            onPress={open}
            style={ui.link}
          >
            <MaterialCommunityIcons
              name={icon}
              size={19}
              color={colors.accent}
            />
            <Text style={[ui.label, ui.flex]}>{title}</Text>
            <MaterialCommunityIcons
              name="chevron-right"
              size={19}
              color={colors.accent}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function SummaryCard({
  title,
  icon,
  value,
  breakdown,
  caption,
  training = false,
}: {
  title: string;
  icon: "account-group-outline" | "school-outline";
  value: number;
  breakdown: [string, number][];
  caption?: string;
  training?: boolean;
}) {
  const { colors, mode } = useTheme();
  const ui = themes[mode];
  return (
    <View style={[ui.kpi, training && ui.trainingKpi]}>
      <MaterialCommunityIcons name={icon} size={19} color={colors.accent} />
      <Text accessibilityRole="header" style={ui.kpiTitle}>
        {title}
      </Text>
      <Text style={ui.metric}>{counts.format(value)}</Text>
      {caption && <Text style={ui.caption}>{caption}</Text>}
      <View style={ui.breakdown}>
        {breakdown.map(([label, count]) => (
          <View key={label} style={ui.stat}>
            <Text style={[ui.caption, ui.flex]}>{label}</Text>
            <Text style={ui.count}>{counts.format(count)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const themes = themedStyles((colors) =>
  StyleSheet.create({
    panel: { gap: 13, padding: 14 },
    intro: { gap: 6 },
    greeting: {
      color: colors.ink,
      fontFamily: "Montserrat_700Bold",
      fontSize: 19,
    },
    month: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 6,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 7,
      backgroundColor: "#172E5A",
    },
    monthText: {
      color: "#FFFFFF",
      fontFamily: "Inter_600SemiBold",
      fontSize: 11,
    },
    section: {
      paddingTop: 12,
      gap: 7,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    withIcon: { flexDirection: "row", alignItems: "center", gap: 9 },
    iconTile: {
      width: 34,
      height: 34,
      borderRadius: 8,
      backgroundColor: colors.tint,
      alignItems: "center",
      justifyContent: "center",
    },
    flex: { flex: 1, minWidth: 0 },
    retry: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: 44,
      paddingHorizontal: 10,
      backgroundColor: colors.soft,
      borderRadius: 8,
    },
    kpis: { flexDirection: "row", gap: 9 },
    kpi: {
      flex: 1,
      minWidth: 0,
      padding: 9,
      gap: 5,
      borderRadius: 10,
      borderWidth: 1,
      borderLeftWidth: 4,
      borderColor: colors.border,
      borderLeftColor: "#D97736",
    },
    trainingKpi: { borderLeftColor: colors.accent },
    kpiTitle: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 12,
    },
    metric: {
      color: colors.accent,
      fontFamily: "Montserrat_700Bold",
      fontSize: 23,
    },
    breakdown: {
      marginTop: "auto",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: 4,
    },
    heading: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 14,
    },
    caption: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 11,
      lineHeight: 15,
    },
    label: { color: colors.ink, fontFamily: "Manrope_500Medium", fontSize: 12 },
    count: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 11 },
    place: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 12 },
    placeRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 4,
    },
    stat: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 20 },
    track: {
      flex: 1,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.soft,
      overflow: "hidden",
    },
    trackFill: { height: "100%", backgroundColor: colors.accent },
    week: { width: 66 },
    calendarRow: { flexDirection: "row", gap: 4 },
    weekday: {
      flex: 1,
      minWidth: 0,
      textAlign: "center",
      color: colors.muted,
      fontSize: 9,
      fontFamily: "Inter_600SemiBold",
    },
    calendarCell: {
      flex: 1,
      minWidth: 0,
      minHeight: 35,
      paddingVertical: 3,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: "transparent",
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    futureDay: { opacity: 0.45 },
    emptyDay: { backgroundColor: colors.soft },
    mediumDay: { backgroundColor: colors.tint },
    highDay: { backgroundColor: colors.accent },
    selectedDay: { borderColor: colors.ink },
    dayNumber: {
      color: colors.ink,
      fontFamily: "Inter_600SemiBold",
      fontSize: 10,
    },
    dayCount: {
      color: colors.muted,
      fontFamily: "Manrope_500Medium",
      fontSize: 9,
    },
    highText: { color: colors.onAccent },
    link: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.soft,
      borderRadius: 8,
      paddingHorizontal: 10,
      minHeight: 42,
    },
  }),
);
