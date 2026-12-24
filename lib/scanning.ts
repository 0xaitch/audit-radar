import { db } from "./db.ts";
import { scan, scanInput, type SlimReport } from "./copilot.ts";
import { addEvent, getSettings, logActivity, saveReport, upsertContacts, type NewContact, type ProjectRow } from "./store.ts";
import { rescore } from "./scoring.ts";
import { compact } from "./rubric.ts";

/**
 * Runs a copilot scan for a project and folds what it found back into the tracker: the report,
 * the people it named (as POC candidates), funding, and a fresh score.
 */
export async function scanProject(id: number, via: "manual" | "auto"): Promise<{ ok: true; topScore: number | null } | { ok: false; error: string }> {
  const conn = await db();
  const [p] = await conn.query<ProjectRow>(`select * from projects where id = $1`, [id]);
  if (!p) return { ok: false, error: "Project not found" };
  const input = scanInput(p);
  if (!input) return { ok: false, error: "No website or X account to scan. Add one in the lead's details first." };
  const settings = await getSettings();
  let outcome;
  try {
    outcome = await scan(input, settings.firm);
  } catch (err) {
    const msg = (err as Error).name === "TimeoutError" ? "The scan took too long. Try again in a minute." : (err as Error).message;
    return { ok: false, error: msg };
  }
  const { report, topScore } = outcome;
  await saveReport(id, report, topScore);
  await upsertContacts(id, peopleFrom(report));

  // Funding: the copilot reads raises from the project's site and the news.
  const fundingUsd = report.profile?.fundingUsd ?? null;
  const funded = !!(fundingUsd || report.profile?.backed);
  const fundingAt = report.profile?.lastFundingAt?.slice(0, 10) ?? null;
  if (funded && (!p.funded || (fundingUsd && fundingUsd !== p.funding_usd))) {
    await conn.query(`update projects set funded = true, funding_usd = coalesce($2, funding_usd), funding_at = coalesce($3::date, funding_at) where id = $1`, [id, fundingUsd, fundingAt]);
    const recent = fundingAt && Date.now() - Date.parse(fundingAt) < 120 * 86_400_000;
    await addEvent(id, {
      kind: "funding",
      title: fundingUsd ? `Raised $${compact(fundingUsd)}` : "Investor-backed",
      detail: fundingAt ? `Last round ${fundingAt}` : null,
      url: report.triggers.find((t) => t.type === "funding")?.url,
      significant: !!recent,
    });
  }
  if (!p.website && report.project.website) await conn.query(`update projects set website = $2 where id = $1`, [id, report.project.website]);
  if (!p.twitter && report.project.xHandle) await conn.query(`update projects set twitter = $2 where id = $1`, [id, report.project.xHandle.replace(/^@/, "")]);

  const best = report.scores[0];
  await addEvent(id, {
    kind: "scan",
    title: best ? `Scanned: ${best.name} ${best.final}/10` : "Scanned",
    detail: report.halted ?? (report.briefs[0]?.entryAngle || null),
  });
  await logActivity(id, "scan", via === "auto" ? "Automatic copilot scan" : "Copilot scan");
  await rescore(id, settings.rubric, settings.extraIncumbents);
  return { ok: true, topScore };
}

/** People named in a report, as contact rows. Decision makers first; unfound roles are skipped. */
export function peopleFrom(r: SlimReport): NewContact[] {
  const out = new Map<string, NewContact>();
  const add = (c: NewContact) => { if (!out.has(c.dedupe)) out.set(c.dedupe, c); };
  for (const b of r.briefs) {
    for (const d of b.decisionMakers) {
      if (!d.found || (!d.name && !d.handle)) continue;
      add({
        dedupe: key(d.handle, d.name), name: d.name ?? null, role: d.role, source: "copilot",
        x: xHandle(d.handle, d.url), url: d.url ?? null, confidence: d.affiliation ?? null, evidence: d.evidence ?? null,
      });
    }
  }
  for (const c of r.people) {
    if (!c.name && !c.handle) continue;
    add({
      dedupe: key(c.handle, c.name), name: c.name ?? null, role: c.role, source: "copilot",
      x: c.channel === "x" || !c.channel ? xHandle(c.handle, c.sourceUrl) : null,
      telegram: c.channel === "telegram" ? c.handle ?? null : null,
      email: c.channel === "email" ? c.handle ?? null : null,
      url: c.sourceUrl ?? null, confidence: c.affiliation ?? null, evidence: c.evidence ?? null,
    });
  }
  return [...out.values()].slice(0, 12);
}

const key = (handle?: string, name?: string) => (handle ? `h:${handle.replace(/^@/, "").toLowerCase()}` : `n:${(name ?? "").toLowerCase().trim()}`);
function xHandle(handle?: string, url?: string): string | null {
  if (handle) return handle.replace(/^@/, "");
  const m = url?.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:$|[/?])/);
  return m ? m[1] : null;
}
