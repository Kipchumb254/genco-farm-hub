export function tripDays(start: string, end: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
    start > end
  )
    return [];
  const draft = new Date(start);
  const last = new Date(end);
  if (
    !Number.isFinite(draft.getTime()) ||
    !Number.isFinite(last.getTime()) ||
    draft.toISOString().slice(0, 10) !== start ||
    last.toISOString().slice(0, 10) !== end
  )
    return [];
  const days: string[] = [];
  while (draft <= last) {
    days.push(draft.toISOString().slice(0, 10));
    draft.setUTCDate(draft.getUTCDate() + 1);
  }
  return days;
}

export function validOfficialPhone(value: string) {
  const local = value.replace(/\D/g, "").replace(/^254/, "0");
  return /^0[17][0-9]{8}$/.test(local);
}

export function costInCents(value: string) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return 0;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}
