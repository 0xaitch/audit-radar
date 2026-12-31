/**
 * Says what's due now in the user's time zone: the collector, the morning digest, the evening update.
 * The workflow runs it every 30 minutes and uses its outputs to pick the steps that follow.
 *   node scripts/tick.ts          print and, in Actions, write collect/morning/evening=true|false to GITHUB_OUTPUT
 * The collector is marked as run for the day here, before it starts, so a failing collector is tried once a
 * day, not every half hour; its failure reaches you in the next digest. The digests mark themselves once sent.
 */
import { appendFileSync } from "node:fs";
import { getSchedule, getSlotState, lastRun, markSlot } from "../lib/store.ts";
import { digestState, eveningState } from "../lib/digest.ts";
import { dueSlots, localDate, SLOTS, type Slot, type SlotState } from "../lib/schedule.ts";

const schedule = await getSchedule();
const [slots, morning, evening, run] = await Promise.all([getSlotState(), digestState(), eveningState(), lastRun()]);
// Also count what actually ran (a manual run, or one from before the schedule existed) as done for its local day.
const ranOn = (at: string | null | undefined) => (at ? localDate(schedule.timeZone, new Date(at)) : undefined);
const later = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b);
const derived: Record<Slot, string | undefined> = { collect: ranOn(run?.started_at), morning: ranOn(morning?.lastAt), evening: ranOn(evening?.lastAt) };
const state: SlotState = Object.fromEntries(SLOTS.map((s) => [s, later(slots[s], derived[s])]));
const due = dueSlots(schedule, state);
const collect = due.find((d) => d.slot === "collect");
if (collect) await markSlot("collect", collect.date);

const lines = SLOTS.map((s) => `${s}=${due.some((d) => d.slot === s)}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
console.log(`[tick] ${lines.join(" ")}`);
process.exit(0);
