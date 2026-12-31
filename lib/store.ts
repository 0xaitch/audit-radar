import type { DraftBasis } from "./scan-facts.ts";
import { db } from "./db.ts";
import { DEFAULT_RUBRIC, type Band, type Factor, type RubricSettings } from "./rubric.ts";
import { HEXENS_PROFILE } from "./hexens.ts";
import type { SlimReport } from "./copilot.ts";
import { normalizeSchedule, type Schedule, type Slot, type SlotState } from "./schedule.ts";

/* ---------------------------------------------------------------- types */

export interface RepoSummary {
  name: string;
  url: string;
  stars: number;
  pushedAt: string;
  languages: string[];
  commits30: number;
  commits90: number;
  devs30: number;
  launchBranches: { name: string; date: string }[];
  releases: { tag: string; date: string; url: string }[];
  readmeFlags: string[];
  auditFiles: string[];
  /** Contract code entries at the last reading (absent before contact discovery shipped: that reading is the baseline). */
  codeEntries?: string[];
  /** Contract entries that appeared since an earlier reading, with the day they were first seen (kept 60 days). */
  codeAdded?: { name: string; date: string }[];
  /** Deployment networks, with the day each was first seen (null: already there at the baseline). */
  networks?: { name: string; date: string | null }[];
  securityEmails?: string[];
}

export interface ProjectRow {
  id: number;
  key: string;
  name: string;
  llama_slug: string | null;
  website: string | null;
  twitter: string | null;
  github_owner: string | null;
  description: string | null;
  category: string | null;
  chains: string[];
  languages: string[];
  tvl: number | null;
  tvl_change_7d: number | null;
  is_fork: boolean;
  funded: boolean;
  funding_usd: number | null;
  funding_at: string | null;
  repos: RepoSummary[];
  activity: { commits30?: number; commits90?: number; devs30?: number; stars?: number; devs?: string[] };
  audit: { date: string | null; auditor: string | null; url: string | null; source: string; possible: boolean } | null;
  commits_since_audit: number | null;
  contest: { platform: string; date: string | null; url: string | null } | null;
  hexens_client: boolean;
  llama_ids: string[];
  forked_from: string[];
  bounty: { platform: string; url: string; maxBounty: number | null; launchedAt: string | null } | null;
  exploit: { kind: "self" | "fork"; name: string; date: string; amount: number | null; technique: string | null } | null;
  site_checked_at: string | null;
  band: Band;
  score: number;
  breakdown: Factor[];
  why_now: string;
  first_seen: string;
  last_checked: string | null;
  last_event_at: string | null;
  last_event: string | null;
  last_scan_at: string | null;
  crm_stage: CrmStage;
  next_step: string | null;
  next_step_due: string | null;
  notes: string;
  starred: boolean;
  hidden: boolean;
}

import { CRM_STAGES, CRM_LABELS, type CrmStage } from "./crm.ts";
export { CRM_STAGES, CRM_LABELS, type CrmStage };

export interface EventRow { id: number; project_id: number; kind: string; title: string; detail: string | null; url: string | null; significant: boolean; at: string }
export interface ContactRow {
  id: number; project_id: number; dedupe: string; name: string | null; role: string | null; source: string;
  x: string | null; github: string | null; email: string | null; telegram: string | null; url: string | null;
  confidence: string | null; evidence: string | null; is_poc: boolean; dismissed: boolean; created_at: string;
}
export interface ReportRow { id: number; project_id: number; created_at: string; top_score: number | null; data: SlimReport }
export interface ActivityRow { id: number; project_id: number; kind: string; text: string; at: string }
export interface SequenceStep { day: number; channel: Channel; subject?: string; body: string }
export type Channel = "x" | "email" | "telegram" | "linkedin" | "call";
export interface SequenceRow { id: number; name: string; steps: SequenceStep[]; created_at: string }
export interface EnrollmentRow { id: number; project_id: number; contact_id: number | null; sequence_id: number | null; sequence_name: string; status: string; started_on: string; created_at: string; basis: DraftBasis | null }
export interface TaskRow { id: number; enrollment_id: number; step: number; steps_total: number; channel: Channel; due: string; subject: string | null; body: string; status: string; done_at: string | null }

/* ---------------------------------------------------------------- settings */

export interface AppSettings {
  rubric: RubricSettings;
  firm: unknown;
  extraClients: string[];
  extraIncumbents: string[];
  sender: { name: string; firm: string };
}

const DEFAULTS: AppSettings = {
  rubric: DEFAULT_RUBRIC,
  firm: HEXENS_PROFILE,
  extraClients: [],
  extraIncumbents: [],
  sender: { name: "", firm: "Hexens" },
};

export async function getSettings(): Promise<AppSettings> {
  const conn = await db();
  const rows = await conn.query<{ key: string; value: unknown }>(`select key, value from settings`);
  const got = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<AppSettings>;
  return {
    rubric: { ...DEFAULTS.rubric, ...(got.rubric as object | undefined) },
    firm: got.firm ?? DEFAULTS.firm,
    extraClients: got.extraClients ?? [],
    extraIncumbents: got.extraIncumbents ?? [],
    sender: { ...DEFAULTS.sender, ...(got.sender as object | undefined) },
  };
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  const conn = await db();
  await conn.query(`insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
}

/* ---------------------------------------------------------------- schedule */

export async function getSchedule(): Promise<Schedule> {
  const conn = await db();
  const [row] = await conn.query<{ value: Partial<Schedule> }>(`select value from settings where key = 'schedule'`);
  return normalizeSchedule(row?.value);
}

export async function saveSchedule(s: Schedule): Promise<void> {
  const conn = await db();
  await conn.query(`insert into settings (key, value) values ('schedule', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(normalizeSchedule(s))]);
}

export async function getSlotState(): Promise<SlotState> {
  const conn = await db();
  const [row] = await conn.query<{ value: SlotState }>(`select value from settings where key = 'slots'`);
  return row?.value ?? {};
}

/** Records that a slot ran for a local date; merged in, so two slots marked at once don't clobber each other. */
export async function markSlot(slot: Slot, date: string): Promise<void> {
  const conn = await db();
  await conn.query(
    `insert into settings (key, value) values ('slots', $1::jsonb) on conflict (key) do update set value = settings.value || excluded.value`,
    [JSON.stringify({ [slot]: date })]);
}

/* ---------------------------------------------------------------- reads */

export async function listProjects(): Promise<ProjectRow[]> {
  const conn = await db();
  return conn.query<ProjectRow>(`select * from projects where not hidden order by coalesce(last_event_at, first_seen) desc limit 3000`);
}

export async function projectDetail(id: number) {
  const conn = await db();
  const [project] = await conn.query<ProjectRow>(`select * from projects where id = $1`, [id]);
  if (!project) return null;
  const [events, contacts, reports, activity, enrollments] = await Promise.all([
    conn.query<EventRow>(`select * from events where project_id = $1 order by at desc limit 60`, [id]),
    conn.query<ContactRow>(
      `select * from contacts where project_id = $1 and not dismissed
       order by is_poc desc, (source = 'manual') desc, (confidence = 'strong') desc, (confidence = 'weak'), (email is not null or x is not null or telegram is not null) desc, id`, [id]),
    conn.query<ReportRow>(`select * from reports where project_id = $1 order by created_at desc limit 3`, [id]),
    conn.query<ActivityRow>(`select * from activity where project_id = $1 order by at desc limit 50`, [id]),
    conn.query<EnrollmentRow & { contact_name: string | null }>(
      `select e.*, c.name as contact_name from enrollments e left join contacts c on c.id = e.contact_id where e.project_id = $1 order by e.created_at desc`, [id]),
  ]);
  return { project, events, contacts, reports, activity, enrollments };
}

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof projectDetail>>>;

export async function lastRun() {
  const conn = await db();
  const [run] = await conn.query<{ id: number; started_at: string; finished_at: string | null; stats: Record<string, number>; error: string | null }>(
    `select * from runs order by id desc limit 1`);
  return run ?? null;
}

export async function recentRuns(n = 10) {
  const conn = await db();
  return conn.query<{ id: number; started_at: string; finished_at: string | null; stats: Record<string, number>; error: string | null }>(
    `select * from runs order by id desc limit $1`, [n]);
}

/** POC per project, for the sheet. */
export async function pocs(): Promise<Map<number, ContactRow>> {
  const conn = await db();
  const rows = await conn.query<ContactRow>(`select distinct on (project_id) * from contacts where is_poc and not dismissed order by project_id, id`);
  return new Map(rows.map((r) => [r.project_id, r]));
}

/* ---------------------------------------------------------------- writes */

export async function addEvent(projectId: number, e: { kind: string; title: string; detail?: string | null; url?: string | null; significant?: boolean }) {
  const conn = await db();
  await conn.query(`insert into events (project_id, kind, title, detail, url, significant) values ($1, $2, $3, $4, $5, $6)`,
    [projectId, e.kind, e.title, e.detail ?? null, e.url ?? null, e.significant ?? false]);
  if (e.significant) {
    await conn.query(`update projects set last_event_at = now(), last_event = $2 where id = $1`, [projectId, e.title]);
  }
}

export async function logActivity(projectId: number, kind: string, text: string) {
  const conn = await db();
  await conn.query(`insert into activity (project_id, kind, text) values ($1, $2, $3)`, [projectId, kind, text]);
}

export interface NewContact {
  dedupe: string; name?: string | null; role?: string | null; source: string; x?: string | null; github?: string | null;
  email?: string | null; telegram?: string | null; url?: string | null; confidence?: string | null; evidence?: string | null;
}

/** Adds people without overwriting what you edited: existing rows only gain empty fields. */
export async function upsertContacts(projectId: number, people: NewContact[]) {
  if (!people.length) return;
  const conn = await db();
  for (const p of people) {
    await conn.query(
      `insert into contacts (project_id, dedupe, name, role, source, x, github, email, telegram, url, confidence, evidence)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       on conflict (project_id, dedupe) do update set
         name = coalesce(contacts.name, excluded.name),
         -- A generic role found earlier gives way to a real one ("Core contributor" → "Co-founder & CTO").
         role = case when contacts.source <> 'manual' and contacts.role in ('Core contributor', 'Top contributor') and excluded.role is not null
                     then excluded.role else coalesce(contacts.role, excluded.role) end,
         x = coalesce(contacts.x, excluded.x), github = coalesce(contacts.github, excluded.github),
         email = coalesce(contacts.email, excluded.email), telegram = coalesce(contacts.telegram, excluded.telegram),
         url = coalesce(contacts.url, excluded.url), confidence = coalesce(excluded.confidence, contacts.confidence),
         evidence = case when contacts.source = 'manual' then contacts.evidence else coalesce(excluded.evidence, contacts.evidence) end`,
      [projectId, p.dedupe, p.name ?? null, p.role ?? null, p.source, p.x ?? null, p.github ?? null, p.email ?? null, p.telegram ?? null, p.url ?? null, p.confidence ?? null, p.evidence ?? null],
    );
  }
}

/** Saves a report and keeps the latest 3 per project (storage stays small on Neon's free plan). */
export async function saveReport(projectId: number, data: SlimReport, topScore: number | null) {
  const conn = await db();
  await conn.query(`insert into reports (project_id, top_score, data) values ($1, $2, $3::jsonb)`, [projectId, topScore, JSON.stringify(data)]);
  await conn.query(
    `delete from reports where project_id = $1 and id not in (select id from reports where project_id = $1 order by created_at desc limit 3)`,
    [projectId]);
  await conn.query(`update projects set last_scan_at = now() where id = $1`, [projectId]);
}
