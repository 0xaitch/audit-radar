/**
 * The daily Telegram digest: what changed among your leads since the last digest, outreach due
 * today, next steps due, and how the collector run went. Sent by scripts/digest.ts after each
 * scheduled run, through a Telegram bot you create (token and chat id are GitHub secrets).
 */
import { db } from "./db.ts";
import { BANDS, type Band } from "./rubric.ts";
import { tasksDue } from "./outreach.ts";
import { CHANNEL_LABELS } from "./channels.ts";
import { CRM_LABELS, WORKING_STAGES, type CrmStage } from "./crm.ts";

export interface DigestLead { id: number; name: string; band: Band; score: number; whyNow: string; events: string[]; working?: boolean }
export interface DigestTask { projectId: number; project: string; channel: string; person: string | null; due: string; step: number; steps: number }
export interface DigestStep { projectId: number; project: string; text: string; due: string }
export interface DigestRun { finishedAt: string | null; error: string | null; read?: number; created?: number; significant?: number; scanned?: number; profiles?: number; siteContacts?: number }

export interface DigestData {
  since: string;
  today: string;
  leads: DigestLead[];
  moreLeads: number;
  tasks: DigestTask[];
  steps: DigestStep[];
  run: DigestRun | null;
}

const LEAD_BANDS = ["B", "C", "D", "client"];

/** `today` is the user's local date (scripts/digest.ts passes it from the schedule's time zone). */
export async function gatherDigest(now = new Date(), today = now.toISOString().slice(0, 10)): Promise<DigestData> {
  const conn = await db();
  const [state] = await conn.query<{ value: { lastAt?: string } }>(`select value from settings where key = 'digest'`);
  const since = state?.value.lastAt ?? new Date(now.getTime() - 24 * 3_600_000).toISOString();

  // Leads, plus any lead you're working whatever its band.
  const evs = await conn.query<{ id: number; name: string; band: Band; score: number; why_now: string; title: string; at: string; crm_stage: string }>(
    `select p.id, p.name, p.band, p.score, p.why_now, e.title, e.at, p.crm_stage
     from events e join projects p on p.id = e.project_id
     where e.significant and e.at > $1 and not p.hidden and (p.band = any($2) or p.crm_stage = any($3))
       and p.crm_stage not in ('won', 'lost', 'not_fit')
     order by p.score desc, e.at desc`, [since, LEAD_BANDS, WORKING_STAGES]);
  const byId = new Map<number, DigestLead>();
  for (const e of evs) {
    const l = byId.get(e.id) ?? { id: e.id, name: e.name, band: e.band, score: e.score, whyNow: e.why_now, events: [], working: WORKING_STAGES.includes(e.crm_stage as never) };
    if (!l.events.includes(e.title)) l.events.push(e.title);
    byId.set(e.id, l);
  }
  // A competitor's audit of a lead you're working first, then exploits, bounties, deploys and new audits, then by score.
  const urgent = (l: DigestLead) =>
    l.working && l.events.some((t) => /^New audit by/.test(t)) ? 2
    : l.events.some((t) => /exploit|bounty|Deploy records|^New audit by/i.test(t)) ? 1 : 0;
  const all = [...byId.values()].sort((a, b) => urgent(b) - urgent(a) || b.score - a.score);

  const tasks = (await tasksDue(0, today)).map((t) => ({
    projectId: t.project_id, project: t.project_name, channel: t.channel, due: String(t.due).slice(0, 10), step: t.step, steps: t.steps_total,
    person: t.contact_name ?? (t.x ? `@${t.x}` : t.email ?? t.telegram ?? t.github ?? null),
  }));
  const steps = (await conn.query<{ id: number; name: string; next_step: string; next_step_due: string }>(
    `select id, name, next_step, next_step_due from projects
     where next_step_due is not null and next_step_due <= $1::date and not hidden and crm_stage not in ('won', 'lost', 'not_fit')
     order by next_step_due, score desc limit 10`, [today]))
    .map((p) => ({ projectId: p.id, project: p.name, text: p.next_step || "Next step", due: String(p.next_step_due).slice(0, 10) }));

  const [run] = await conn.query<{ finished_at: string | null; error: string | null; stats: Record<string, number> }>(`select finished_at, error, stats from runs order by id desc limit 1`);
  return {
    since, today, leads: all.slice(0, 10), moreLeads: Math.max(0, all.length - 10), tasks, steps,
    run: run ? { finishedAt: run.finished_at, error: run.error, ...run.stats } : null,
  };
}

/** What the last digest sent, kept in settings under 'digest'. `lastAt` also starts the next digest's window. */
export interface DigestState { lastAt: string; leads?: number; tasks?: number; steps?: number }
export interface DigestCounts { leads: number; tasks: number; steps: number }

export async function markDigestSent(at = new Date(), counts?: DigestCounts) {
  const conn = await db();
  const value: DigestState = { lastAt: at.toISOString(), ...counts };
  await conn.query(`insert into settings (key, value) values ('digest', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(value)]);
}

export async function digestState(): Promise<DigestState | null> {
  const conn = await db();
  const [row] = await conn.query<{ value: DigestState }>(`select value from settings where key = 'digest'`);
  return row?.value?.lastAt ? row.value : null;
}

/** Late once a day's digest is missed: it goes out daily after the collector, so 26 hours allows for a slow run. */
export const DIGEST_LATE_HOURS = 26;
export function digestHealth(state: DigestState | null, now = new Date()): "good" | "bad" | "idle" {
  if (!state) return "idle";
  return now.getTime() - new Date(state.lastAt).getTime() <= DIGEST_LATE_HOURS * 3_600_000 ? "good" : "bad";
}

/* ---------------------------------------------------------------- formatting (pure) */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MAX = 3900; // Telegram allows 4096 characters per message

/** The digest as Telegram HTML. Lead names link to the lead in the dashboard when its address is known. */
export function formatDigest(d: DigestData, dashboardUrl?: string | null): string {
  const base = dashboardUrl?.replace(/\/$/, "");
  const link = (id: number, name: string) => (base ? `<a href="${base}/?lead=${id}">${esc(name)}</a>` : `<b>${esc(name)}</b>`);
  const date = new Date(`${d.today}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const out: string[] = [`📡 <b>Audit Radar</b> · ${date}`];

  if (d.run?.error) out.push(`\n⚠️ <b>Last collector run failed:</b> ${esc(d.run.error.slice(0, 200))}`);

  if (d.leads.length) {
    out.push(`\n<b>Changed leads</b> (${d.leads.length + d.moreLeads})`);
    for (const l of d.leads) {
      const band = l.band === "client" ? "Hexens client" : BANDS[l.band].short;
      out.push(`• ${link(l.id, l.name)} · ${band} · ${l.score}\n  ${esc(l.events.slice(0, 2).join(" · "))}`);
    }
    if (d.moreLeads) out.push(`  …and ${d.moreLeads} more in the Changed queue`);
  } else {
    out.push(`\nNo lead changed significantly since the last digest.`);
  }

  if (d.tasks.length) {
    const overdue = d.tasks.filter((t) => t.due < d.today).length;
    out.push(`\n<b>Outreach due</b> (${d.tasks.length}${overdue ? `, ${overdue} overdue` : ""})`);
    for (const t of d.tasks.slice(0, 8)) {
      const ch = CHANNEL_LABELS[t.channel as keyof typeof CHANNEL_LABELS] ?? t.channel;
      out.push(`• ${link(t.projectId, t.project)} · ${ch}${t.person ? ` to ${esc(t.person)}` : ""} · step ${t.step}/${t.steps}${t.due < d.today ? ` · was due ${t.due.slice(5)}` : ""}`);
    }
    if (d.tasks.length > 8) out.push(`  …and ${d.tasks.length - 8} more in Outreach`);
  }

  if (d.steps.length) {
    out.push(`\n<b>Next steps due</b>`);
    for (const s of d.steps.slice(0, 6)) out.push(`• ${link(s.projectId, s.project)}: ${esc(s.text.slice(0, 80))}${s.due < d.today ? ` · was due ${s.due.slice(5)}` : ""}`);
  }

  if (d.run && !d.run.error) {
    const bits = [
      d.run.read != null && `${d.run.read} projects read`,
      d.run.created ? `${d.run.created} new` : null,
      d.run.scanned ? `${d.run.scanned} scanned` : null,
      d.run.profiles || d.run.siteContacts ? `${(d.run.profiles ?? 0) + (d.run.siteContacts ?? 0)} contacts checked` : null,
    ].filter(Boolean);
    if (bits.length) out.push(`\n<i>Run: ${bits.join(" · ")}</i>`);
  }
  if (base) out.push(`<a href="${base}/">Open the dashboard</a>`);

  // Too long for one message: drop whole lines (never cut inside a tag), keeping the header.
  let text = out.join("\n");
  while (text.length > MAX && out.length > 2) {
    out.splice(out.length - 2, 1);
    text = `${out.join("\n")}\n…(cut to fit Telegram)`;
  }
  return text;
}

/* ---------------------------------------------------------------- the evening outreach update */

export interface EveningStep { step: number; channel: string; due: string }
export interface EveningItem {
  projectId: number;
  project: string;
  stage: CrmStage;
  person: string | null;
  sequence: string;
  done: number; // steps sent or skipped
  total: number;
  sentToday: string[]; // channels
  skippedToday: number;
  repliedToday: boolean;
  finishedToday: boolean; // the last step went out today and nobody has replied
  open: EveningStep[]; // due by today and not yet sent
  next: EveningStep | null; // the next step after today
}
export interface EveningData { today: string; tomorrow: string; items: EveningItem[] }
export interface EveningState { lastAt: string; sequences?: number; sent?: number; replies?: number }

/** Stages in the order the update lists them: closest to a deal first. */
const STAGE_ORDER: CrmStage[] = ["proposal", "in_talks", "contacted", "researching", "new", "won", "lost", "not_fit"];
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Every running sequence, plus any that got a reply or finished today, with what happened today and what's next. */
export async function gatherEvening(timeZone: string, today: string): Promise<EveningData> {
  const conn = await db();
  const tomorrow = nextDay(today);
  const ens = await conn.query<{
    id: number; project_id: number; name: string; crm_stage: CrmStage; sequence_name: string; status: string; replied_today: boolean;
    contact_name: string | null; x: string | null; email: string | null; telegram: string | null; github: string | null;
  }>(
    `select e.id, e.project_id, p.name, p.crm_stage, e.sequence_name, e.status,
            c.name as contact_name, c.x, c.email, c.telegram, c.github,
            (e.status = 'replied' and exists (select 1 from activity a where a.project_id = e.project_id and a.kind = 'reply'
               and (a.at at time zone $1)::date = $2::date)) as replied_today
     from enrollments e join projects p on p.id = e.project_id left join contacts c on c.id = e.contact_id
     where not p.hidden and (
       e.status = 'active'
       or exists (select 1 from tasks t where t.enrollment_id = e.id and t.done_at is not null and (t.done_at at time zone $1)::date = $2::date)
       or (e.status = 'replied' and exists (select 1 from activity a where a.project_id = e.project_id and a.kind = 'reply'
             and (a.at at time zone $1)::date = $2::date)))
     order by p.score desc, e.id`, [timeZone, today]);
  if (!ens.length) return { today, tomorrow, items: [] };

  const tasks = await conn.query<{ enrollment_id: number; step: number; steps_total: number; channel: string; due: string; status: string; done_on: string | null }>(
    `select enrollment_id, step, steps_total, channel, due::text as due, status,
            case when done_at is null then null else (done_at at time zone $1)::date::text end as done_on
     from tasks where enrollment_id = any($2::int[]) order by enrollment_id, step`, [timeZone, ens.map((e) => e.id)]);

  const items = ens.map((e): EveningItem => {
    const ts = tasks.filter((t) => t.enrollment_id === e.id);
    const today_ = ts.filter((t) => t.done_on === today);
    const sentToday = today_.filter((t) => t.status === "done").map((t) => t.channel);
    const openAll = e.status === "active" ? ts.filter((t) => t.status === "open") : [];
    const step = (t: (typeof ts)[number]): EveningStep => ({ step: t.step, channel: t.channel, due: t.due });
    return {
      projectId: e.project_id,
      project: e.name,
      stage: e.crm_stage,
      person: e.contact_name ?? (e.x ? `@${e.x}` : e.email ?? e.telegram ?? e.github ?? null),
      sequence: e.sequence_name,
      done: ts.filter((t) => t.status === "done" || t.status === "skipped").length,
      total: ts[0]?.steps_total ?? ts.length,
      sentToday,
      skippedToday: today_.filter((t) => t.status === "skipped").length,
      repliedToday: e.replied_today,
      finishedToday: e.status === "done" && today_.length > 0,
      open: openAll.filter((t) => t.due <= today).map(step),
      next: openAll.find((t) => t.due > today) ? step(openAll.find((t) => t.due > today)!) : null,
    };
  });
  return { today, tomorrow, items };
}

const dayMonth = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const channelName = (c: string) => CHANNEL_LABELS[c as keyof typeof CHANNEL_LABELS] ?? c;
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

export function eveningCounts(d: EveningData) {
  return {
    sequences: d.items.length,
    sent: d.items.reduce((n, i) => n + i.sentToday.length, 0),
    replies: d.items.filter((i) => i.repliedToday).length,
    stillOpen: d.items.reduce((n, i) => n + i.open.length, 0),
    tomorrow: d.items.filter((i) => i.next?.due === d.tomorrow).length,
  };
}

/** The evening update as Telegram HTML, grouped by CRM stage. */
export function formatEvening(d: EveningData, dashboardUrl?: string | null): string {
  const base = dashboardUrl?.replace(/\/$/, "");
  const link = (id: number, name: string) => (base ? `<a href="${base}/?lead=${id}">${esc(name)}</a>` : `<b>${esc(name)}</b>`);
  const c = eveningCounts(d);
  const out: string[] = [`🌙 <b>Outreach update</b> · ${weekday(d.today)}`];
  out.push([
    `Today: ${c.sent} sent`,
    c.replies ? `${c.replies} ${c.replies === 1 ? "reply" : "replies"}` : null,
    c.stillOpen ? `${c.stillOpen} still to send` : null,
  ].filter(Boolean).join(" · ") + `\nTomorrow: ${c.tomorrow} ${c.tomorrow === 1 ? "step" : "steps"}`);

  for (const stage of STAGE_ORDER) {
    const group = d.items.filter((i) => i.stage === stage);
    if (!group.length) continue;
    out.push(`\n<b>${CRM_LABELS[stage]}</b> (${group.length})`);
    for (const i of group) {
      const notes: string[] = [];
      if (i.repliedToday) notes.push("✅ Replied today, sequence stopped");
      if (i.sentToday.length) notes.push(`Sent ${listOf(i.sentToday.map(channelName))} today`);
      if (i.skippedToday) notes.push(`skipped ${i.skippedToday}`);
      if (i.finishedToday) notes.push("🏁 Last step sent, no reply yet: decide what's next");
      const first = i.open[0];
      if (first) {
        const when = first.due < d.today ? ` (was due ${dayMonth(first.due)})` : " (due today)";
        notes.push(i.open.length === 1
          ? `⏳ Still to send: ${channelName(first.channel)}${when}`
          : `⏳ ${i.open.length} steps behind, oldest ${channelName(first.channel)}${when}`);
      }
      if (i.next) notes.push(`${notes.length ? "then" : "Next:"} ${channelName(i.next.channel)} ${i.next.due === d.tomorrow ? "tomorrow" : weekday(i.next.due)}`);
      if (!notes.length) notes.push("waiting");
      out.push(`• ${link(i.projectId, i.project)}${i.person ? ` · ${esc(i.person)}` : ""} · ${i.done}/${i.total}\n  ${esc(notes.join(" · "))}`);
    }
  }
  if (base) out.push(`\n<a href="${base}/outreach">Open Outreach</a>`);

  let text = out.join("\n");
  while (text.length > MAX && out.length > 3) {
    out.splice(out.length - 2, 1);
    text = `${out.join("\n")}\n…(cut to fit Telegram)`;
  }
  return text;
}

export async function markEveningSent(at: Date, counts: { sequences: number; sent: number; replies: number }) {
  const conn = await db();
  const value: EveningState = { lastAt: at.toISOString(), ...counts };
  await conn.query(`insert into settings (key, value) values ('digest_evening', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(value)]);
}

export async function eveningState(): Promise<EveningState | null> {
  const conn = await db();
  const [row] = await conn.query<{ value: EveningState }>(`select value from settings where key = 'digest_evening'`);
  return row?.value?.lastAt ? row.value : null;
}

/* ---------------------------------------------------------------- sending */

export async function sendTelegram(token: string, chatId: string, html: string): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !json.ok) throw new Error(`Telegram refused the message: ${json.description ?? res.status}`);
}

/** Chats that have messaged the bot, to find your chat id during setup. */
export async function telegramChats(token: string): Promise<{ id: number; name: string; type: string }[]> {
  const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(20_000) });
  const json = (await res.json()) as { ok: boolean; description?: string; result?: { message?: { chat: { id: number; type: string; first_name?: string; title?: string; username?: string } } }[] };
  if (!json.ok) throw new Error(`Telegram: ${json.description ?? res.status}`);
  const seen = new Map<number, { id: number; name: string; type: string }>();
  for (const u of json.result ?? []) {
    const c = u.message?.chat;
    if (c) seen.set(c.id, { id: c.id, name: c.title ?? c.first_name ?? c.username ?? "", type: c.type });
  }
  return [...seen.values()];
}

