// Minimal 5-field cron (minute hour day-of-month month day-of-week) with IANA time zones.

interface Field {
  values: Set<number>;
  any: boolean;
}

export interface CronSpec {
  minute: Field;
  hour: Field;
  dom: Field;
  month: Field;
  dow: Field;
}

function parseField(text: string, min: number, max: number, wrapSeven = false): Field {
  const values = new Set<number>();
  let any = false;
  for (const part of text.split(",")) {
    const [rangeText, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) throw new Error(`Invalid step in "${part}"`);
    let from: number;
    let to: number;
    if (rangeText === "*") {
      from = min;
      to = max;
      if (stepText === undefined) any = true;
    } else if (rangeText.includes("-")) {
      const [a, b] = rangeText.split("-").map(Number);
      from = a;
      to = b;
    } else {
      from = Number(rangeText);
      to = stepText === undefined ? from : max;
    }
    const upper = wrapSeven ? 7 : max;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || to > upper || from > to) {
      throw new Error(`Value out of range in "${part}"`);
    }
    for (let v = from; v <= to; v += step) values.add(wrapSeven && v === 7 ? 0 : v);
  }
  return { values, any };
}

export function parseCron(expr: string): CronSpec {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error("Cron needs 5 fields: minute hour day month weekday");
  return {
    minute: parseField(parts[0], 0, 59),
    hour: parseField(parts[1], 0, 23),
    dom: parseField(parts[2], 1, 31),
    month: parseField(parts[3], 1, 12),
    dow: parseField(parts[4], 0, 6, true),
  };
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dow: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(date: Date, timezone: string): LocalParts {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    formatters.set(timezone, formatter);
  }
  const out: Record<string, string> = {};
  for (const p of formatter.formatToParts(date)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour),
    minute: Number(out.minute),
    dow: WEEKDAYS[out.weekday],
  };
}

function dayMatches(spec: CronSpec, p: LocalParts): boolean {
  if (!spec.month.values.has(p.month)) return false;
  const domOk = spec.dom.values.has(p.day);
  const dowOk = spec.dow.values.has(p.dow);
  if (spec.dom.any && spec.dow.any) return true;
  if (spec.dom.any) return dowOk;
  if (spec.dow.any) return domOk;
  return domOk || dowOk;
}

const MINUTE = 60_000;
const MAX_LOOKAHEAD_MINUTES = 366 * 24 * 60 * 5;

/** The first matching minute strictly after `after`, or null when none exists within five years. */
export function nextCronRun(expr: string, timezone: string, after: Date): Date | null {
  const spec = parseCron(expr);
  let t = Math.floor(after.getTime() / MINUTE) * MINUTE + MINUTE;
  const limit = t + MAX_LOOKAHEAD_MINUTES * MINUTE;
  while (t < limit) {
    const p = localParts(new Date(t), timezone);
    if (!dayMatches(spec, p)) {
      // Jump to roughly the next local midnight, then re-check minute by minute.
      t += (24 * 60 - (p.hour * 60 + p.minute)) * MINUTE;
      continue;
    }
    if (!spec.hour.values.has(p.hour)) {
      t += (60 - p.minute) * MINUTE;
      continue;
    }
    if (spec.minute.values.has(p.minute)) return new Date(t);
    t += MINUTE;
  }
  return null;
}

const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const sorted = (field: Field) => [...field.values].sort((a, b) => a - b);
const pad = (n: number) => String(n).padStart(2, "0");

function describeDays(dow: Field): string | null {
  if (dow.any) return null;
  const days = sorted(dow);
  if (days.join() === "1,2,3,4,5") return "Weekdays";
  if (days.join() === "0,6") return "Weekends";
  return days.map((d) => DAY_NAMES[d]).join(", ");
}

/** A short English summary of a cron expression, e.g. "Weekdays at 09:00". Throws when invalid. */
export function describeCron(expr: string): string {
  const spec = parseCron(expr);
  const minutes = sorted(spec.minute);
  const hours = sorted(spec.hour);
  let time: string;
  if (spec.minute.any && spec.hour.any) time = "every minute";
  else if (spec.hour.any && minutes.length === 1) time = `every hour at :${pad(minutes[0])}`;
  else if (spec.hour.any) time = `at minutes ${minutes.map(pad).join(", ")} of every hour`;
  else if (hours.length * minutes.length <= 6) {
    time = `at ${hours.flatMap((h) => minutes.map((m) => `${pad(h)}:${pad(m)}`)).join(", ")}`;
  } else time = `${minutes.length} times an hour during ${hours.length} hours`;
  const parts: string[] = [];
  const days = describeDays(spec.dow);
  if (days) parts.push(days);
  if (!spec.dom.any) parts.push(`on day ${sorted(spec.dom).join(", ")} of the month`);
  if (!spec.month.any) parts.push(`in ${sorted(spec.month).map((m) => MONTH_NAMES[m - 1]).join(", ")}`);
  if (parts.length === 0 && !spec.hour.any) parts.push("every day");
  const text = [...parts, time].join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
