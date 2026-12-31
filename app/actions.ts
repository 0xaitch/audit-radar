"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { COOKIE, issue, passwordMatches, safeNext } from "@/lib/auth.ts";
import { assertUser } from "@/lib/session.ts";
import { db } from "@/lib/db.ts";
import {
  CRM_LABELS, CRM_STAGES, getSchedule, getSettings, logActivity, projectDetail, saveSchedule, setSetting, upsertContacts,
  type AppSettings, type Channel, type CrmStage, type SequenceStep,
} from "@/lib/store.ts";
import { rescore, rescoreAll } from "@/lib/scoring.ts";
import { scanProject } from "@/lib/scanning.ts";
import { completeTask, enroll, markReplied, stopEnrollment } from "@/lib/outreach.ts";
import { DEFAULT_RUBRIC, type RubricSettings } from "@/lib/rubric.ts";
import { isSlotTime, isTimeZone, type Schedule } from "@/lib/schedule.ts";

/* ---------------------------------------------------------------- login */

export async function login(_: unknown, form: FormData): Promise<{ error?: string }> {
  const password = String(form.get("password") ?? "");
  if (!process.env.DASHBOARD_PASSWORD) return { error: "DASHBOARD_PASSWORD isn't set on the server yet." };
  if (!(await passwordMatches(password))) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return { error: "That password isn't right." };
  }
  const { value, maxAge } = await issue();
  (await cookies()).set(COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });
  redirect(safeNext(String(form.get("next") ?? "/")));
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/login?password"); // don't pop the passkey prompt right after signing out
}

/* ---------------------------------------------------------------- leads */

export async function getLead(id: number) {
  await assertUser();
  return projectDetail(id);
}

async function touch(id: number) {
  const s = await getSettings();
  await rescore(id, s.rubric, s.extraIncumbents);
}

export async function setStage(id: number, stage: CrmStage) {
  await assertUser();
  if (!CRM_STAGES.includes(stage)) throw new Error("Unknown stage");
  const conn = await db();
  const [old] = await conn.query<{ crm_stage: CrmStage }>(`select crm_stage from projects where id = $1`, [id]);
  await conn.query(`update projects set crm_stage = $2 where id = $1`, [id, stage]);
  if (old && old.crm_stage !== stage) await logActivity(id, "stage", `Stage: ${CRM_LABELS[old.crm_stage]} → ${CRM_LABELS[stage]}`);
  refresh();
}

export async function setNextStep(id: number, text: string, due: string | null) {
  await assertUser();
  const conn = await db();
  await conn.query(`update projects set next_step = nullif($2, ''), next_step_due = $3::date where id = $1`, [id, text.trim().slice(0, 300), due || null]);
  refresh();
}

export async function saveNotes(id: number, notes: string) {
  await assertUser();
  const conn = await db();
  await conn.query(`update projects set notes = $2 where id = $1`, [id, notes.slice(0, 20000)]);
}

export async function toggleStar(id: number, on: boolean) {
  await assertUser();
  const conn = await db();
  await conn.query(`update projects set starred = $2 where id = $1`, [id, on]);
  refresh();
}

export async function hideLead(id: number) {
  await assertUser();
  const conn = await db();
  await conn.query(`update projects set hidden = true where id = $1`, [id]);
  await logActivity(id, "stage", "Hidden from the sheet");
  refresh();
}

export async function updateLinks(id: number, website: string, twitter: string, name: string) {
  await assertUser();
  const conn = await db();
  const w = website.trim() ? (/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`) : null;
  const t = twitter.trim().replace(/^@/, "").replace(/^https?:\/\/(x|twitter)\.com\//i, "").replace(/\/.*$/, "") || null;
  await conn.query(`update projects set website = $2, twitter = $3, name = coalesce(nullif($4, ''), name) where id = $1`, [id, w, t, name.trim()]);
  await touch(id);
  refresh();
}

export async function addNote(id: number, text: string) {
  await assertUser();
  if (!text.trim()) return;
  await logActivity(id, "note", text.trim().slice(0, 2000));
}

export async function runScan(id: number) {
  await assertUser();
  const r = await scanProject(id, "manual");
  refresh();
  return r;
}

/* ---------------------------------------------------------------- people */

export async function setPoc(projectId: number, contactId: number, on: boolean) {
  await assertUser();
  const conn = await db();
  if (on) await conn.query(`update contacts set is_poc = false where project_id = $1`, [projectId]);
  const [c] = await conn.query<{ name: string | null; github: string | null; x: string | null }>(
    `update contacts set is_poc = $3 where id = $2 and project_id = $1 returning name, github, x`, [projectId, contactId, on]);
  if (c && on) await logActivity(projectId, "poc", `POC set: ${c.name ?? c.x ?? c.github}`);
  await touch(projectId);
  refresh();
}

export async function saveContact(projectId: number, input: { id?: number; name: string; role: string; x: string; email: string; telegram: string; github: string }) {
  await assertUser();
  const clean = (s: string) => s.trim().replace(/^@/, "") || null;
  const conn = await db();
  if (input.id) {
    await conn.query(
      `update contacts set name = $3, role = $4, x = $5, email = $6, telegram = $7, github = $8 where id = $2 and project_id = $1`,
      [projectId, input.id, input.name.trim() || null, input.role.trim() || null, clean(input.x), clean(input.email), clean(input.telegram), clean(input.github)]);
  } else {
    const dedupe = `m:${(input.x || input.email || input.telegram || input.github || input.name).trim().toLowerCase()}`;
    await upsertContacts(projectId, [{
      dedupe, name: input.name.trim() || null, role: input.role.trim() || null, source: "manual",
      x: clean(input.x), email: clean(input.email), telegram: clean(input.telegram), github: clean(input.github), confidence: "strong",
    }]);
    await logActivity(projectId, "poc", `Added contact ${input.name || input.x || input.email}`);
  }
  await touch(projectId);
  refresh();
}

export async function deleteContact(projectId: number, contactId: number) {
  await assertUser();
  const conn = await db();
  // People you added go; people the collector found are only hidden, so the next run doesn't add them back.
  await conn.query(`delete from contacts where id = $2 and project_id = $1 and source = 'manual'`, [projectId, contactId]);
  await conn.query(`update contacts set dismissed = true, is_poc = false where id = $2 and project_id = $1`, [projectId, contactId]);
  await touch(projectId);
  refresh();
}

/* ---------------------------------------------------------------- outreach */

const CHANNELS = new Set(["x", "email", "telegram", "linkedin", "call"]);

export async function startSequence(projectId: number, contactId: number | null, sequenceId: number, startOn: string, channels?: string[]) {
  await assertUser();
  const picked = channels?.every((c) => CHANNELS.has(c)) ? (channels as Channel[]) : undefined;
  await enroll(projectId, contactId, sequenceId, startOn || undefined, picked);
  refresh();
}

export async function finishTask(taskId: number, outcome: "done" | "skipped", body?: string) {
  await assertUser();
  await completeTask(taskId, outcome, body);
  refresh();
}

export async function replied(enrollmentId: number) {
  await assertUser();
  await markReplied(enrollmentId);
  refresh();
}

export async function stopSequence(enrollmentId: number) {
  await assertUser();
  await stopEnrollment(enrollmentId);
  refresh();
}

export async function saveSequence(id: number | null, name: string, steps: SequenceStep[]) {
  await assertUser();
  const clean = steps
    .map((s) => ({ day: Math.max(0, Math.min(90, Math.round(Number(s.day) || 0))), channel: s.channel, subject: s.subject?.trim() || undefined, body: s.body.trim() }))
    .filter((s) => s.body)
    .sort((a, b) => a.day - b.day);
  if (!name.trim() || !clean.length) throw new Error("A sequence needs a name and at least one step");
  const conn = await db();
  if (id) await conn.query(`update sequences set name = $2, steps = $3::jsonb where id = $1`, [id, name.trim(), JSON.stringify(clean)]);
  else await conn.query(`insert into sequences (name, steps) values ($1, $2::jsonb)`, [name.trim(), JSON.stringify(clean)]);
  refresh();
}

export async function deleteSequence(id: number) {
  await assertUser();
  const conn = await db();
  await conn.query(`delete from sequences where id = $1`, [id]);
  refresh();
}

/* ---------------------------------------------------------------- settings */

export async function saveSettings(patch: { rubric?: Partial<RubricSettings>; sender?: AppSettings["sender"]; extraClients?: string[]; extraIncumbents?: string[]; firm?: string }) {
  await assertUser();
  const current = await getSettings();
  if (patch.rubric) {
    const r: RubricSettings = { ...current.rubric };
    for (const [k, v] of Object.entries(patch.rubric)) {
      if (k in DEFAULT_RUBRIC && v !== undefined) (r as unknown as Record<string, unknown>)[k] = v;
    }
    await setSetting("rubric", r);
  }
  if (patch.sender) await setSetting("sender", { name: patch.sender.name.trim(), firm: patch.sender.firm.trim() || "Hexens" });
  if (patch.extraClients) await setSetting("extraClients", patch.extraClients.map((s) => s.trim()).filter(Boolean));
  if (patch.extraIncumbents) await setSetting("extraIncumbents", patch.extraIncumbents.map((s) => s.trim()).filter(Boolean));
  if (patch.firm !== undefined) {
    let parsed: unknown;
    try { parsed = JSON.parse(patch.firm); } catch { throw new Error("The firm profile isn't valid JSON"); }
    await setSetting("firm", parsed);
  }
  if (patch.rubric || patch.extraIncumbents || patch.extraClients) {
    const s = await getSettings();
    await rescoreAll(s.rubric, s.extraClients, s.extraIncumbents);
  }
  refresh();
}

/* ---------------------------------------------------------------- schedule */

/** Called by the dashboard with the browser's time zone; saved only while Settings says to follow the browser. */
export async function syncTimeZone(timeZone: string): Promise<{ changed: boolean }> {
  await assertUser();
  if (!isTimeZone(timeZone)) return { changed: false };
  const s = await getSchedule();
  if (!s.followBrowser || s.timeZone === timeZone) return { changed: false };
  await saveSchedule({ ...s, timeZone });
  return { changed: true };
}

export async function saveScheduleSettings(patch: Partial<Schedule>): Promise<Schedule> {
  await assertUser();
  const s = await getSchedule();
  if (patch.timeZone !== undefined && !isTimeZone(patch.timeZone)) throw new Error("That isn't a time zone.");
  for (const k of ["collectAt", "morningAt", "eveningAt"] as const) {
    if (patch[k] !== undefined && !isSlotTime(patch[k])) throw new Error("Pick a time on the hour or half hour.");
  }
  const next: Schedule = {
    timeZone: patch.timeZone ?? s.timeZone,
    followBrowser: typeof patch.followBrowser === "boolean" ? patch.followBrowser : s.followBrowser,
    collectAt: patch.collectAt ?? s.collectAt,
    morningAt: patch.morningAt ?? s.morningAt,
    eveningAt: patch.eveningAt ?? s.eveningAt,
  };
  await saveSchedule(next);
  refresh();
  return next;
}
