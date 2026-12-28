import { db } from "./db.ts";
import { assess, type Signals, type RubricSettings } from "./rubric.ts";
import { isHexensClient, isIncumbent } from "./hexens.ts";
import type { ProjectRow } from "./store.ts";
import { codeSignals } from "./signals.ts";

/** The rubric's view of a stored project. */
type People = { contacts: number; reachable: number; hasPoc: boolean };

export function signalsOf(p: ProjectRow, people: People, extraIncumbents: string[] = []): Signals {
  const since60 = Date.now() - 60 * 86_400_000;
  const since30 = Date.now() - 30 * 86_400_000;
  const launch = p.repos.flatMap((r) => r.launchBranches.filter((b) => Date.parse(b.date) >= since60).map((b) => b.name));
  // Only major/minor releases (x.0, x.y.0) say "something new shipped"; patches don't.
  const release = p.repos.flatMap((r) => r.releases).filter((r) => Date.parse(r.date) >= since30 && isFeatureRelease(r.tag)).sort((a, b) => b.date.localeCompare(a.date))[0];
  return {
    name: p.name,
    category: p.category,
    languages: p.languages,
    tvl: p.tvl,
    tvlChange7d: p.tvl_change_7d,
    isFork: p.is_fork,
    funded: p.funded,
    fundingUsd: p.funding_usd,
    hexensClient: p.hexens_client,
    incumbent: isIncumbent(p.name, extraIncumbents),
    website: p.website,
    twitter: p.twitter,
    stars: p.activity.stars ?? 0,
    commits30: p.activity.commits30 ?? 0,
    commits90: p.activity.commits90 ?? 0,
    devs30: p.activity.devs30 ?? 0,
    launchBranches: [...new Set(launch)],
    recentRelease: release?.tag ?? null,
    // README words only count for repos someone is still working on.
    readmeFlags: [...new Set(p.repos.filter((r) => r.commits90 > 0).flatMap((r) => r.readmeFlags))],
    audit: p.audit,
    commitsSinceAudit: p.commits_since_audit,
    contest: p.contest,
    ...codeSignals(p.repos),
    bounty: p.bounty,
    exploit: p.exploit,
    contacts: people.contacts,
    reachable: people.reachable,
    hasPoc: people.hasPoc,
  };
}

export function isFeatureRelease(tag: string): boolean {
  const m = tag.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return !!m && (m[3] === undefined || m[3] === "0") && !/test|nightly|canary|dev/i.test(tag);
}

/** Recomputes band, score and why-now for one project and saves them. */
export async function rescore(id: number, rubric: RubricSettings, extraIncumbents: string[] = []) {
  const conn = await db();
  const [p] = await conn.query<ProjectRow>(`select * from projects where id = $1`, [id]);
  if (!p) return null;
  const [c] = await conn.query<{ n: number; reach: number; poc: boolean }>(
    `select count(*)::int as n, count(*) filter (where x is not null or email is not null or telegram is not null)::int as reach, coalesce(bool_or(is_poc), false) as poc from contacts where project_id = $1 and not dismissed`, [id]);
  const a = assess(signalsOf(p, { contacts: c?.n ?? 0, reachable: c?.reach ?? 0, hasPoc: c?.poc ?? false }, extraIncumbents), rubric);
  await conn.query(`update projects set band = $2, score = $3, breakdown = $4::jsonb, why_now = $5 where id = $1`,
    [id, a.band, a.score, JSON.stringify(a.factors), a.whyNow]);
  return a;
}

/** Re-scores every project in three queries (after a settings change). Also re-checks Hexens clients. */
export async function rescoreAll(rubric: RubricSettings, extraClients: string[] = [], extraIncumbents: string[] = []) {
  const conn = await db();
  const rows = await conn.query<ProjectRow>(`select * from projects`);
  const counts = new Map((await conn.query<{ project_id: number; n: number; reach: number; poc: boolean }>(
    `select project_id, count(*)::int as n, count(*) filter (where x is not null or email is not null or telegram is not null)::int as reach, coalesce(bool_or(is_poc), false) as poc from contacts where not dismissed group by project_id`)).map((c) => [c.project_id, c]));
  const ids: number[] = [], bands: string[] = [], scores: number[] = [], breakdowns: string[] = [], whys: string[] = [], clients: boolean[] = [];
  for (const p of rows) {
    p.hexens_client = isHexensClient(p.name, extraClients) || (!!p.github_owner && isHexensClient(p.github_owner, extraClients));
    const c = counts.get(p.id);
    const a = assess(signalsOf(p, { contacts: c?.n ?? 0, reachable: c?.reach ?? 0, hasPoc: c?.poc ?? false }, extraIncumbents), rubric);
    ids.push(p.id); bands.push(a.band); scores.push(a.score); breakdowns.push(JSON.stringify(a.factors)); whys.push(a.whyNow); clients.push(p.hexens_client);
  }
  for (let i = 0; i < ids.length; i += 1000) {
    const s = (xs: unknown[]) => xs.slice(i, i + 1000);
    await conn.query(
      `update projects p set band = u.band, score = u.score, breakdown = u.breakdown::jsonb, why_now = u.why, hexens_client = u.client
       from unnest($1::int[], $2::text[], $3::int[], $4::text[], $5::text[], $6::bool[]) as u(id, band, score, breakdown, why, client)
       where p.id = u.id`,
      [s(ids), s(bands), s(scores), s(breakdowns), s(whys), s(clients)]);
  }
  return rows.length;
}
