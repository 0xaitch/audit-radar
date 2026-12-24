import { db } from "./db.ts";
import { compact, monthYear } from "./rubric.ts";
import { CHANNEL_LABELS } from "./channels.ts";
import { getSettings, logActivity, type Channel, type ContactRow, type ProjectRow, type SequenceRow, type SequenceStep, type TaskRow } from "./store.ts";

/**
 * Outreach sequences: templates of timed steps. Enrolling a POC turns each step into a dated task
 * with its draft filled in from the lead's own trigger. Nothing is sent from here: you send each
 * step yourself and mark it done. A reply stops the rest of the sequence.
 */

export const DEFAULT_SEQUENCES: { name: string; steps: SequenceStep[] }[] = [
  {
    name: "Founder · 4 touches",
    steps: [
      { day: 0, channel: "email", subject: "{{project}}: security review before {{milestone}}", body: "Hi {{first_name}},\n\nBeen following {{project}}. {{trigger_sentence}} Teams at this point usually want a review that covers the new code before it reaches users.\n\n{{firm}} has reviewed {{similar}}, mostly {{stack}}. A focused review usually takes 2–4 weeks.\n\nWorth a 20-minute call to scope it?\n\n{{sender}}" },
      { day: 3, channel: "x", body: "Hey {{first_name}}, dropped you an email about a security review for {{project}}. We've audited {{similar}} at {{firm}}. Happy to share what we usually find in {{stack}} code at this stage, if useful?" },
      { day: 7, channel: "telegram", body: "Hi {{first_name}}, {{sender}} from {{firm}} here. Following up on {{project}}: happy to do a quick scoping call or send our pre-launch checklist. Which is easier?" },
      { day: 14, channel: "email", subject: "Closing the loop on {{project}}", body: "Hi {{first_name}},\n\nI'll stop here so I don't crowd your inbox. If a review for {{project}} comes up later, just reply here and I'll get a slot sorted quickly.\n\n{{sender}}" },
    ],
  },
  {
    name: "Re-audit · existing code",
    steps: [
      { day: 0, channel: "email", subject: "{{project}}: {{since_audit}} commits since the last audit", body: "Hi {{first_name}},\n\n{{project}} has had {{since_audit}} commits since its last public audit{{audit_by}}. That's usually enough new surface to want a delta review before the next release.\n\n{{firm}} can scope a delta review from the diff alone. Want me to send an estimate?\n\n{{sender}}" },
      { day: 4, channel: "x", body: "Hi {{first_name}}, sent you a note about a delta review for {{project}}. Happy to scope it from the diff, no call needed." },
      { day: 10, channel: "telegram", body: "Hi {{first_name}}, last nudge from me on {{project}}. If a delta review is on the roadmap, I can hold a slot this month." },
    ],
  },
];

/** Earlier built-in versions: a saved sequence still exactly like one of these is upgraded to the current default. */
const SUPERSEDED: { name: string; steps: SequenceStep[] }[] = [
  {
    name: "Founder · 4 touches",
    steps: [
      { day: 0, channel: "x", body: "Hey {{first_name}}, been following {{project}}. {{trigger_sentence}} We've audited {{similar}} at {{firm}}. Happy to share what we usually find in {{stack}} code at this stage, if useful?" },
      { day: 3, channel: "email", subject: "{{project}}: security review before {{milestone}}", body: "Hi {{first_name}},\n\n{{trigger_sentence}} Teams at this point usually want a review that covers the new code before it reaches users.\n\n{{firm}} has reviewed {{similar}}, mostly {{stack}}. A focused review usually takes 2–4 weeks.\n\nWorth a 20-minute call to scope it?\n\n{{sender}}" },
      { day: 7, channel: "telegram", body: "Hi {{first_name}}, {{sender}} from {{firm}} here. Following up on {{project}}: happy to do a quick scoping call or send our pre-launch checklist. Which is easier?" },
      { day: 14, channel: "email", subject: "Closing the loop on {{project}}", body: "Hi {{first_name}},\n\nI'll stop here so I don't crowd your inbox. If a review for {{project}} comes up later, just reply here and I'll get a slot sorted quickly.\n\n{{sender}}" },
    ],
  },
];

export async function ensureDefaultSequences() {
  const conn = await db();
  for (const old of SUPERSEDED) {
    const now = DEFAULT_SEQUENCES.find((d) => d.name === old.name);
    if (now) await conn.query(`update sequences set steps = $1::jsonb where name = $2 and steps = $3::jsonb`, [JSON.stringify(now.steps), old.name, JSON.stringify(old.steps)]);
  }
  const [row] = await conn.query<{ n: number }>(`select count(*)::int as n from sequences`);
  if ((row?.n ?? 0) > 0) return;
  for (const s of DEFAULT_SEQUENCES) {
    await conn.query(`insert into sequences (name, steps) values ($1, $2::jsonb)`, [s.name, JSON.stringify(s.steps)]);
  }
}

export interface TemplateVars { [k: string]: string }

const CONTRACT_STACK = new Set(["Solidity", "Vyper", "Rust", "Move", "Cairo", "Circom", "Noir", "Go", "Sway", "FunC", "Tact", "Clarity", "Huff"]);
const GLUE = new Set(["Python", "JavaScript", "TypeScript", "Shell", "HTML", "CSS", "Makefile"]);

export function varsFor(p: ProjectRow, c: ContactRow | null, sender: { name: string; firm: string }): TemplateVars {
  const first = (c?.name ?? "").split(/\s+/)[0] || "there";
  const contract = p.languages.filter((l) => CONTRACT_STACK.has(l));
  const stack = (contract.length ? contract : p.languages.filter((l) => !GLUE.has(l))).slice(0, 2).join("/") || "smart contract";
  const since = p.commits_since_audit ?? 0;
  const trigger = triggerSentence(p);
  return {
    first_name: first,
    project: p.name,
    stack,
    firm: sender.firm || "Hexens",
    sender: sender.name || sender.firm || "",
    since_audit: String(since),
    audit_by: p.audit?.auditor ? ` (${p.audit.auditor}${p.audit.date ? `, ${monthYear(p.audit.date)}` : ""})` : "",
    milestone: p.repos.some((r) => r.readmeFlags.includes("testnet")) ? "mainnet" : "your next release",
    similar: similarClients(p),
    trigger_sentence: trigger,
    tvl: p.tvl ? `$${compact(p.tvl)}` : "",
  };
}

function triggerSentence(p: ProjectRow): string {
  const branch = p.repos.flatMap((r) => r.launchBranches).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (branch) return `Saw the ${branch.name} branch going up.`;
  if ((p.commits_since_audit ?? 0) >= 100) return `Noticed ${p.commits_since_audit} commits since the last audit.`;
  if (p.funded && p.funding_usd) return `Congrats on the $${compact(p.funding_usd)} raise.`;
  if ((p.tvl_change_7d ?? 0) >= 50) return `TVL is up ${Math.round(p.tvl_change_7d!)}% this week. Congrats.`;
  const rel = p.repos.flatMap((r) => r.releases).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (rel) return `Saw the ${rel.tag} release.`;
  return `The pace of commits on the repo caught my eye.`;
}

/** Hexens clients worth naming for this kind of project. */
function similarClients(p: ProjectRow): string {
  const c = (p.category ?? "").toLowerCase();
  const langs = p.languages.join(" ");
  if (/zk|circom|noir|cairo/i.test(langs) || /rollup|chain/.test(c)) return "Polygon zkEVM, ZKsync and RISC Zero";
  if (/bridge|cross/.test(c)) return "LayerZero, Socket and Everclear";
  if (/staking|restaking/.test(c)) return "Lido, EigenCloud and StakeWise";
  if (/lending|cdp|rwa|stable|synthetic/.test(c)) return "Usual, Secured Finance and Lendle";
  if (/yield|vault|allocator|curator/.test(c)) return "Royco, Spool and Yelay";
  if (/dex|amm|aggregator|derivative|perp|option/.test(c)) return "1inch, PancakeSwap and Valantis";
  return "LayerZero, 1inch and Royco";
}

export function render(text: string, vars: TemplateVars): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "").replace(/[ \t]+([.,!?])/g, "$1");
}

/** Start a sequence. `channels` overrides the platform of each step (same order as the steps). */
export async function enroll(projectId: number, contactId: number | null, sequenceId: number, startOn?: string, channels?: Channel[]) {
  const conn = await db();
  const [p] = await conn.query<ProjectRow>(`select * from projects where id = $1`, [projectId]);
  const [s] = await conn.query<SequenceRow>(`select * from sequences where id = $1`, [sequenceId]);
  if (!p || !s) throw new Error("Lead or sequence not found");
  const [c] = contactId ? await conn.query<ContactRow>(`select * from contacts where id = $1 and project_id = $2`, [contactId, projectId]) : [];
  const { sender } = await getSettings();
  const vars = varsFor(p, c ?? null, sender);
  const start = startOn ? new Date(`${startOn}T00:00:00Z`) : todayUtc();
  const [e] = await conn.query<{ id: number }>(
    `insert into enrollments (project_id, contact_id, sequence_id, sequence_name, started_on) values ($1, $2, $3, $4, $5::date) returning id`,
    [projectId, c?.id ?? null, s.id, s.name, iso(start)]);
  for (const [i, step] of s.steps.entries()) {
    const due = new Date(start.getTime() + step.day * 86_400_000);
    const channel = channels?.[i] ?? step.channel;
    // Email needs a subject even when the step was written for a DM; DMs never carry one.
    const subject = channel === "email" ? (step.subject ?? "{{project}} × {{firm}}") : null;
    await conn.query(
      `insert into tasks (enrollment_id, step, steps_total, channel, due, subject, body) values ($1, $2, $3, $4, $5::date, $6, $7)`,
      [e.id, i + 1, s.steps.length, channel, iso(due), subject ? render(subject, vars) : null, render(step.body, vars)]);
  }
  await conn.query(`update projects set crm_stage = case when crm_stage in ('new','researching') then 'researching' else crm_stage end where id = $1`, [projectId]);
  await logActivity(projectId, "sequence", `Started "${s.name}"${c?.name ? ` with ${c.name}` : ""}`);
  return e.id;
}

export interface DueTask extends TaskRow {
  project_id: number; project_name: string; sequence_name: string; enrollment_status: string;
  contact_name: string | null; contact_role: string | null; x: string | null; email: string | null; telegram: string | null; github: string | null;
}

export async function tasksDue(horizonDays = 0): Promise<DueTask[]> {
  const conn = await db();
  return conn.query<DueTask>(
    `select t.*, e.project_id, p.name as project_name, e.sequence_name, e.status as enrollment_status,
            c.name as contact_name, c.role as contact_role, c.x, c.email, c.telegram, c.github
     from tasks t join enrollments e on e.id = t.enrollment_id join projects p on p.id = e.project_id
     left join contacts c on c.id = e.contact_id
     where t.status = 'open' and e.status = 'active' and t.due <= current_date + $1::int
     order by t.due, t.id`, [horizonDays]);
}

export async function completeTask(taskId: number, outcome: "done" | "skipped", body?: string) {
  const conn = await db();
  const [t] = await conn.query<TaskRow & { project_id: number; sequence_name: string }>(
    `select t.*, e.project_id, e.sequence_name from tasks t join enrollments e on e.id = t.enrollment_id where t.id = $1`, [taskId]);
  if (!t) return;
  await conn.query(`update tasks set status = $2, done_at = now(), body = coalesce($3, body) where id = $1`, [taskId, outcome, body ?? null]);
  if (outcome === "done") {
    await conn.query(`update projects set crm_stage = 'contacted' where id = $1 and crm_stage in ('new','researching')`, [t.project_id]);
    await logActivity(t.project_id, "outreach", `Sent step ${t.step}/${t.steps_total} by ${CHANNEL_LABELS[t.channel]} (${t.sequence_name})`);
  } else {
    await logActivity(t.project_id, "outreach", `Skipped step ${t.step}/${t.steps_total} (${t.sequence_name})`);
  }
  const [left] = await conn.query<{ n: number }>(`select count(*)::int as n from tasks where enrollment_id = $1 and status = 'open'`, [t.enrollment_id]);
  if (!left?.n) await conn.query(`update enrollments set status = 'done' where id = $1`, [t.enrollment_id]);
}

export async function markReplied(enrollmentId: number) {
  const conn = await db();
  const [e] = await conn.query<{ project_id: number; sequence_name: string }>(`update enrollments set status = 'replied' where id = $1 returning project_id, sequence_name`, [enrollmentId]);
  if (!e) return;
  await conn.query(`update tasks set status = 'cancelled' where enrollment_id = $1 and status = 'open'`, [enrollmentId]);
  await conn.query(`update projects set crm_stage = 'in_talks' where id = $1 and crm_stage in ('new','researching','contacted')`, [e.project_id]);
  await logActivity(e.project_id, "reply", `Got a reply (${e.sequence_name}). Sequence stopped.`);
}

export async function stopEnrollment(enrollmentId: number) {
  const conn = await db();
  const [e] = await conn.query<{ project_id: number; sequence_name: string }>(`update enrollments set status = 'stopped' where id = $1 returning project_id, sequence_name`, [enrollmentId]);
  if (!e) return;
  await conn.query(`update tasks set status = 'cancelled' where enrollment_id = $1 and status = 'open'`, [enrollmentId]);
  await logActivity(e.project_id, "sequence", `Stopped "${e.sequence_name}"`);
}

const todayUtc = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
