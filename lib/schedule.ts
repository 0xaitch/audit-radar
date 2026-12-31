/**
 * When the collector and the two Telegram messages run, in the user's own time zone.
 * Pure: no database, safe to import in the browser.
 *
 * GitHub's scheduler only knows UTC and can start late, so the workflow wakes every 30 minutes
 * and asks dueSlots() what's due. A slot runs once per local day, at the first wake-up after its
 * time. A message missed by more than SLOT_WINDOW_MIN is skipped, not sent late; the collector stays
 * due until the end of the local day, since a late run is still worth having.
 */

export type Slot = "collect" | "morning" | "evening";
export const SLOTS: readonly Slot[] = ["collect", "morning", "evening"];
export const SLOT_LABELS: Record<Slot, string> = { collect: "Collector", morning: "Morning digest", evening: "Evening outreach update" };

export interface Schedule {
  /** An IANA zone such as Asia/Karachi. */
  timeZone: string;
  /** Keep timeZone in step with the browser the dashboard is opened in. */
  followBrowser: boolean;
  collectAt: string; // "HH:MM", local
  morningAt: string;
  eveningAt: string;
}

export const DEFAULT_SCHEDULE: Schedule = { timeZone: "UTC", followBrowser: true, collectAt: "05:00", morningAt: "07:00", eveningAt: "19:00" };

/** The local date each slot last ran. */
export type SlotState = Partial<Record<Slot, string>>;

export const SLOT_WINDOW_MIN = 180;

/** Every half hour of the day, the times a slot can be set to. */
export const HALF_HOURS: string[] = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export function isSlotTime(t: unknown): t is string {
  return typeof t === "string" && HALF_HOURS.includes(t);
}

/** A stored schedule, with anything missing or invalid replaced by the default. */
export function normalizeSchedule(v: Partial<Schedule> | null | undefined): Schedule {
  const s = v ?? {};
  return {
    timeZone: isTimeZone(s.timeZone) ? s.timeZone : DEFAULT_SCHEDULE.timeZone,
    followBrowser: typeof s.followBrowser === "boolean" ? s.followBrowser : DEFAULT_SCHEDULE.followBrowser,
    collectAt: isSlotTime(s.collectAt) ? s.collectAt : DEFAULT_SCHEDULE.collectAt,
    morningAt: isSlotTime(s.morningAt) ? s.morningAt : DEFAULT_SCHEDULE.morningAt,
    eveningAt: isSlotTime(s.eveningAt) ? s.eveningAt : DEFAULT_SCHEDULE.eveningAt,
  };
}

/** The local calendar date (YYYY-MM-DD) and minutes past local midnight. */
export function localClock(timeZone: string, now = new Date()): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export const localDate = (timeZone: string, now = new Date()) => localClock(timeZone, now).date;

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const prevDay = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
export const slotTime = (s: Schedule, slot: Slot) => (slot === "collect" ? s.collectAt : slot === "morning" ? s.morningAt : s.eveningAt);

/** The slots due now, each with the local date it counts for (yesterday's, when its window crosses midnight). */
export function dueSlots(s: Schedule, state: SlotState, now = new Date()): { slot: Slot; date: string }[] {
  const { date, minutes } = localClock(s.timeZone, now);
  const due: { slot: Slot; date: string }[] = [];
  for (const slot of SLOTS) {
    const at = toMinutes(slotTime(s, slot));
    const window = slot === "collect" ? Math.max(SLOT_WINDOW_MIN, 1440 - at) : SLOT_WINDOW_MIN;
    if (minutes >= at && minutes < at + window) {
      if (state[slot] !== date) due.push({ slot, date });
    } else if (at + window > 1440 && minutes < at + window - 1440) {
      const y = prevDay(date);
      if (state[slot] !== y) due.push({ slot, date: y });
    }
  }
  return due;
}

/** "7am", "7:30pm": how a slot time reads in a sentence. */
export function clockLabel(t: string): string {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  const h12 = h % 12 || 12;
  return `${h12}${m === "00" ? "" : `:${m}`}${h < 12 ? "am" : "pm"}`;
}
