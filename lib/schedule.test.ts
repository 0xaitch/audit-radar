import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEDULE, clockLabel, dueSlots, localClock, normalizeSchedule, type Schedule } from "./schedule.ts";

const karachi: Schedule = { ...DEFAULT_SCHEDULE, timeZone: "Asia/Karachi" }; // UTC+5, no summer time
const at = (iso: string) => new Date(iso);
const slots = (s: Schedule, state: Record<string, string>, iso: string) => dueSlots(s, state, at(iso)).map((d) => `${d.slot}@${d.date}`);

describe("localClock", () => {
  it("reads the local date and time", () => {
    expect(localClock("Asia/Karachi", at("2026-12-31T02:10:00Z"))).toEqual({ date: "2026-12-31", minutes: 7 * 60 + 10 });
    expect(localClock("America/Los_Angeles", at("2026-12-31T02:10:00Z"))).toEqual({ date: "2026-12-30", minutes: 18 * 60 + 10 });
  });
});

describe("dueSlots", () => {
  it("is quiet before a slot's time", () => {
    expect(slots(karachi, { collect: "2026-12-31" }, "2026-12-31T01:50:00Z")).toEqual([]); // 06:50 local, collector done
  });
  it("sends the morning digest at the first wake-up after 7am local", () => {
    expect(slots(karachi, { collect: "2026-12-31" }, "2026-12-31T02:04:00Z")).toEqual(["morning@2026-12-31"]);
  });
  it("sends each slot once a day", () => {
    expect(slots(karachi, { collect: "2026-12-31", morning: "2026-12-31" }, "2026-12-31T02:34:00Z")).toEqual([]);
  });
  it("runs a late collector and digest together, collector first", () => {
    expect(slots(karachi, {}, "2026-12-31T02:04:00Z")).toEqual(["collect@2026-12-31", "morning@2026-12-31"]);
  });
  it("skips a slot missed by more than three hours instead of sending it late", () => {
    expect(slots(karachi, { collect: "2026-12-31" }, "2026-12-31T05:10:00Z")).toEqual([]); // 10:10 local
  });
  it("still runs a late collector, until the end of the local day", () => {
    expect(slots(karachi, { morning: "2026-12-31" }, "2026-12-31T12:04:00Z")).toEqual(["collect@2026-12-31"]); // 17:04 local
    expect(slots(karachi, { morning: "2026-12-31" }, "2026-12-31T19:04:00Z")).toEqual([]); // 00:04 next day, outside its day
  });
  it("sends the evening update at 7pm local", () => {
    expect(slots(karachi, { collect: "2026-12-31" }, "2026-12-31T14:04:00Z")).toEqual(["evening@2026-12-31"]);
  });
  it("counts a slot whose window runs past midnight for the day it started", () => {
    const late: Schedule = { ...karachi, eveningAt: "23:00" };
    expect(slots(late, { evening: "2026-12-30" }, "2026-12-30T19:34:00Z")).toEqual([]); // 00:34 local on the 31st, done
    expect(slots(late, {}, "2026-12-30T19:34:00Z")).toEqual(["evening@2026-12-30"]);
  });
  it("follows summer time", () => {
    const ny: Schedule = { ...DEFAULT_SCHEDULE, timeZone: "America/New_York" };
    expect(slots(ny, { collect: "2026-01-15" }, "2026-01-15T12:04:00Z")).toEqual(["morning@2026-01-15"]); // 07:04 EST
    expect(slots(ny, { collect: "2026-07-15" }, "2026-07-15T11:04:00Z")).toEqual(["morning@2026-07-15"]); // 07:04 EDT
  });
});

describe("normalizeSchedule", () => {
  it("drops invalid values", () => {
    expect(normalizeSchedule({ timeZone: "Mars/Olympus", morningAt: "07:15" })).toEqual(DEFAULT_SCHEDULE);
  });
  it("labels times", () => {
    expect([clockLabel("07:00"), clockLabel("19:30"), clockLabel("00:00"), clockLabel("12:00")]).toEqual(["7am", "7:30pm", "12am", "12pm"]);
  });
});
