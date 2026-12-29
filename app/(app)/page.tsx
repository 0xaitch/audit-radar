import { db } from "@/lib/db.ts";
import { listProjects, pocs, type SequenceRow } from "@/lib/store.ts";
import { ensureDefaultSequences, usesCoverage } from "@/lib/outreach.ts";
import { LeadsInbox, type LeadRow } from "../_components/inbox.tsx";

export const dynamic = "force-dynamic";
// Scans run as server actions from this page and can take a minute.
export const maxDuration = 180;

export default async function LeadsPage() {
  await ensureDefaultSequences();
  const conn = await db();
  const [projects, poc, sequences] = await Promise.all([
    listProjects(),
    pocs(),
    conn.query<SequenceRow>(`select * from sequences order by id`),
  ]);

  // Watchlist and incumbents are capped so the page stays light.
  let watch = 0;
  const rows: LeadRow[] = [];
  for (const p of projects) {
    if ((p.band === "A" || p.band === "E") && ++watch > 400) continue;
    const c = poc.get(p.id);
    rows.push({
      id: p.id,
      name: p.name,
      owner: p.github_owner,
      website: p.website,
      twitter: p.twitter,
      category: p.category,
      chains: p.chains.length,
      firstChain: p.chains[0] ?? null,
      languages: p.languages.slice(0, 3),
      tvl: p.tvl,
      band: p.band,
      score: p.score,
      whyNow: p.why_now,
      lastEvent: p.last_event,
      lastEventAt: p.last_event_at,
      firstSeen: p.first_seen,
      audit: p.audit ? { auditor: p.audit.auditor, date: p.audit.date, possible: p.audit.possible } : null,
      sinceAudit: p.commits_since_audit,
      commits30: p.activity.commits30 ?? 0,
      devs30: p.activity.devs30 ?? 0,
      contest: !!p.contest,
      funded: p.funded,
      crm: p.crm_stage,
      nextStep: p.next_step,
      nextDue: p.next_step_due ? String(p.next_step_due).slice(0, 10) : null,
      poc: c ? (c.name ?? (c.x ? `@${c.x}` : c.github ?? c.email ?? "")) : null,
      starred: p.starred,
      scanned: !!p.last_scan_at,
    });
  }
  return (
    <main className="page-fill">
      <LeadsInbox rows={rows} sequences={sequences.map((s) => ({ id: s.id, name: s.name, steps: s.steps.length, plan: s.steps.map((x) => ({ day: x.day, channel: x.channel })), coverage: usesCoverage(s.steps) }))} />
    </main>
  );
}
