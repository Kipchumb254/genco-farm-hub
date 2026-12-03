const nairobi = "Africa/Nairobi";
const hourInNairobi = new Intl.DateTimeFormat("en-GB", {
  timeZone: nairobi,
  hour: "numeric",
  hourCycle: "h23",
});
const dateParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: nairobi,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const display = new Intl.DateTimeFormat("en-GB", {
  timeZone: nairobi,
  dateStyle: "medium",
  timeStyle: "short",
  hourCycle: "h23",
});

export function nairobiDate(instant: Date) {
  const parts = Object.fromEntries(
    dateParts.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  return [parts.year, parts.month, parts.day].join("-");
}

export function formatNairobiTime(instant: Date, county?: string) {
  return display.format(instant) + (county ? ", " + county : "");
}

export function nairobiGreeting(instant: Date) {
  const hour = Number(hourInNairobi.format(instant));
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
