import { db } from "./db.ts";
import { norm } from "./names.ts";
import { isHexensClient, isIncumbent } from "./hexens.ts";
import { llamaProjects, auditorOf, dateInUrl, type LlamaProject } from "./sources/defillama.ts";
import {
  GitHubClient, auditIndex, commitsSince, discover, owners, pickRepos, repos, LAUNCH_BRANCH, SECURITY_ORGS, CONTRACT_LANGS, CRYPTO,
  type Discovered, type OwnerInfo, type RepoInfo,
} from "./sources/github.ts";
import { addEvent, getSettings, upsertContacts, type ProjectRow, type RepoSummary } from "./store.ts";
import { rescore } from "./scoring.ts";
import { scanProject } from "./scanning.ts";
import { BANDS, compact } from "./rubric.ts";

/**
 * One collector run: discover → enrich → find audits → score → note what changed → auto-scan.
 * Each run reads a budget of owners (new ones first, then the longest unchecked), so the whole list
 * is refreshed over a few days without exceeding GitHub's free limits.
 */
export interface CollectOptions {
  ownerBudget?: number;
  autoScans?: number;
  log?: (msg: string) => void;
}

export async function collect(opts: CollectOptions = {}) {
  const log = opts.log ?? ((m: string) => console.log(`[collect] ${m}`));
  const budget = opts.ownerBudget ?? Number(process.env.OWNER_BUDGET ?? 400);
  const autoScans = opts.autoScans ?? Number(process.env.AUTO_SCANS ?? 10);
  const conn = await db();
  const [run] = await conn.query<{ id: number }>(`insert into runs default values returning id`);
  const stats: Record<string, number> = {};
  try {
    const settings = await getSettings();
    const gh = new GitHubClient();
    const rubric = settings.rubric;

    // 1. Sources
    const [llama, found, index] = await Promise.all([
      llamaProjects().catch((e) => { log(`DefiLlama failed: ${e.message}`); return [] as LlamaProject[]; }),
      discover(gh).catch((e) => { log(`discovery failed: ${e.message}`); return [] as Discovered[]; }),
      auditIndex(gh).catch((e) => { log(`audit index failed: ${e.message}`); return []; }),
    ]);
    stats.llama = llama.length; stats.discovered = found.length; stats.auditIndex = index.length;
    log(`DefiLlama ${llama.length} owners, discovery ${found.length} orgs, audit index ${index.length} entries`);
    await storeAuditIndex(index);

    // 2. Who to read this run
    const existing = new Map((await conn.query<ProjectRow>(`select * from projects`)).map((p) => [p.key, p]));
    const llamaBy = new Map(llama.map((l) => [l.owner, l]));
    const foundBy = new Map(found.map((d) => [d.owner, d]));
    const candidates = new Set<string>();
    for (const l of llama) {
      if (SECURITY_ORGS.has(l.owner)) continue;
      const client = isHexensClient(l.name, settings.extraClients);
      // Incumbents aren't leads; Hexens clients stay tracked for re-audits whatever their size.
      if (!client && (l.tvl >= rubric.incumbentTvl || isIncumbent(l.name, settings.extraIncumbents))) continue;
      candidates.add(l.owner);
    }
    for (const d of found) candidates.add(d.owner);
    for (const p of existing.values()) if (p.github_owner) candidates.add(p.github_owner);

    const now = Date.now();
    // Owners that didn't resolve (renamed, deleted, nothing public) are skipped for 30 days.
    const [skipRow] = await conn.query<{ value: Record<string, string> }>(`select value from settings where key = 'skipOwners'`);
    const skip: Record<string, string> = Object.fromEntries(
      Object.entries(skipRow?.value ?? {}).filter(([, at]) => now - Date.parse(at) < 30 * 86_400_000));
    for (const o of Object.keys(skip)) candidates.delete(o);
    const due = (o: string) => {
      const p = existing.get(`gh:${o}`);
      if (!p) return { o, rank: 0 }; // never read: first
      const age = p.last_checked ? (now - Date.parse(p.last_checked)) / 86_400_000 : 99;
      const every = p.band === "A" ? 7 : p.band === "E" ? 14 : 1;
      return age >= every * 0.9 ? { o, rank: 1 + 1 / (1 + age) - p.score / 1000 } : null;
    };
    const fresh = (o: string) => (llamaBy.get(o)?.tvl ?? 0) + (foundBy.get(o)?.stars ?? 0) * 1e4;
    const picked = [...candidates]
      .map(due)
      .filter((x): x is { o: string; rank: number } => !!x)
      .sort((a, b) => a.rank - b.rank || fresh(b.o) - fresh(a.o))
      .slice(0, budget)
      .map((x) => x.o);
    stats.read = picked.length;
    log(`reading ${picked.length} of ${candidates.size} owners`);

    // 3. GitHub: owners, then their main repos
    const ownerInfo = await owners(gh, picked);
    const wanted: { owner: string; name: string }[] = [];
    const repoPick = new Map<string, string[]>();
    for (const [login, info] of ownerInfo) {
      const rs = pickRepos(info);
      repoPick.set(login, rs.map((r) => r.name));
      for (const r of rs) wanted.push({ owner: info.login, name: r.name });
    }
    const repoInfo = await repos(gh, wanted);
    const reposBy = new Map<string, RepoInfo[]>();
    for (const r of repoInfo) reposBy.set(r.owner.toLowerCase(), [...(reposBy.get(r.owner.toLowerCase()) ?? []), r]);
    const stamp = new Date().toISOString();
    for (const o of picked) {
      if (!ownerInfo.has(o) || (!llamaBy.has(o) && !reposBy.has(o))) skip[o] = stamp;
    }
    log(`read ${ownerInfo.size} owners, ${repoInfo.length} repos (${gh.calls} GitHub calls, ${gh.pointsUsed} points)`);

    // 4. Assemble each project, find its last audit, save, note changes
    const sinceWanted: { owner: string; name: string; since: string; key: string }[] = [];
    const staged: { key: string; row: Partial<ProjectRow>; prev?: ProjectRow; repos: RepoInfo[] }[] = [];
    for (const login of picked) {
      const info = ownerInfo.get(login);
      if (!info) continue;
      const l = llamaBy.get(login);
      const rs = reposBy.get(login) ?? [];
      if (!l && rs.length === 0) continue;
      // Not on DefiLlama: only keep it if its code or its words are about crypto.
      if (!l && !looksCrypto(info, rs)) { skip[login] = stamp; continue; }
      const name = l?.name ?? info.name ?? info.login;
      const prev = existing.get(`gh:${login}`);
      const audit = findAudit(name, login, rs, l, index);
      const contest = findContest(name, login, index);
      const row: Partial<ProjectRow> = {
        key: `gh:${login}`,
        name: prev?.name && prev.name !== prev.github_owner ? prev.name : name,
        llama_slug: l?.slug ?? prev?.llama_slug ?? null,
        website: prev?.website ?? l?.website ?? info.website,
        twitter: prev?.twitter ?? l?.twitter ?? info.twitter,
        github_owner: login,
        description: l?.description ?? info.description ?? foundBy.get(login)?.description ?? null,
        category: l?.category ?? prev?.category ?? null,
        chains: l?.chains ?? prev?.chains ?? [],
        languages: languagesOf(rs),
        tvl: l ? l.tvl : prev?.tvl ?? null,
        tvl_change_7d: l?.tvlChange7d ?? null,
        is_fork: l?.isFork ?? false,
        repos: rs.map(summarise),
        activity: activityOf(rs, info),
        audit,
        contest,
        hexens_client: isHexensClient(name, settings.extraClients) || isHexensClient(login, settings.extraClients),
      };
      staged.push({ key: row.key!, row, prev, repos: rs });
      if (audit?.date) for (const r of rs) sinceWanted.push({ owner: r.owner, name: r.name, since: audit.date, key: row.key! });
    }
    await conn.query(`insert into settings (key, value) values ('skipOwners', $1::jsonb) on conflict (key) do update set value = excluded.value`, [JSON.stringify(skip)]);
    const since = await commitsSince(gh, sinceWanted);
    for (const s of staged) {
      const counts = s.repos.map((r) => since.get(`${r.owner}/${r.name}`.toLowerCase())).filter((n): n is number => n !== undefined);
      s.row.commits_since_audit = s.row.audit?.date ? counts.reduce((a, n) => a + n, 0) : null;
    }

    let created = 0, significant = 0;
    for (const s of staged) {
      const id = await saveProject(s.row, s.prev);
      if (!s.prev) created++;
      const a = await rescore(id, rubric, settings.extraIncumbents);
      if (!a) continue;
      const changes = diff(s.prev, s.row, a.band);
      for (const c of changes) {
        await addEvent(id, c);
        if (c.significant) significant++;
      }
      // Top contributors as POC candidates (public GitHub logins only)
      const devs = (s.row.activity?.devs ?? []).filter((d) => /^[a-z0-9-]+$/i.test(d) && !d.includes("@")).slice(0, 5);
      await upsertContacts(id, devs.map((d) => ({ dedupe: `gh:${d}`, name: null, role: "Core contributor", source: "github", github: d, url: `https://github.com/${d}`, confidence: "medium", evidence: "Committed to the main repos in the last 30 days" })));
    }
    stats.created = created; stats.significant = significant;
    log(`saved ${staged.length} projects (${created} new, ${significant} significant changes)`);

    // 5. Automatic copilot scans: the freshest strong leads without a recent report
    if (autoScans > 0) {
      const toScan = await conn.query<{ id: number; name: string }>(
        `select id, name from projects
         where band in ('B','C','D') and score >= 45 and not hidden and crm_stage not in ('won','lost','not_fit')
           and (website is not null or twitter is not null)
           and (last_scan_at is null or last_scan_at < now() - interval '30 days')
         order by (last_event_at > now() - interval '2 days') desc nulls last, score desc
         limit $1`, [autoScans]);
      let scanned = 0;
      for (const p of toScan) {
        const r = await scanProject(p.id, "auto");
        // No project names in logs: Action logs of a public repo are readable by anyone.
        if (!r.ok) log(`scan ${toScan.indexOf(p) + 1}/${toScan.length} failed: ${r.error.replace(p.name, "<project>")}`);
        if (r.ok) scanned++;
      }
      stats.scanned = scanned;
    }
    stats.githubCalls = gh.calls; stats.githubPoints = gh.pointsUsed;
    await conn.query(`update runs set finished_at = now(), stats = $2::jsonb where id = $1`, [run.id, JSON.stringify(stats)]);
    return stats;
  } catch (err) {
    await conn.query(`update runs set finished_at = now(), stats = $2::jsonb, error = $3 where id = $1`, [run.id, JSON.stringify(stats), (err as Error).message]);
    throw err;
  }
}

/* ---------------------------------------------------------------- assembly */

function looksCrypto(info: OwnerInfo, rs: RepoInfo[]): boolean {
  return rs.some((r) => r.crypto || r.languages.some((l) => CONTRACT_LANGS.has(l))) || CRYPTO.test(`${info.name ?? ""} ${info.description ?? ""}`);
}

const IGNORED_LANGS = new Set(["Shell", "Makefile", "Dockerfile", "HTML", "CSS", "SCSS", "Nix", "Just", "Batchfile", "PowerShell", "Jupyter Notebook", "MDX"]);

function languagesOf(rs: RepoInfo[]): string[] {
  const seen: string[] = [];
  for (const r of rs) for (const l of r.languages) if (!IGNORED_LANGS.has(l) && !seen.includes(l)) seen.push(l);
  return seen.slice(0, 6);
}

function summarise(r: RepoInfo): RepoSummary {
  return {
    name: r.name, url: r.url, stars: r.stars, pushedAt: r.pushedAt, languages: r.languages.slice(0, 4),
    commits30: r.commits30, commits90: r.commits90, devs30: r.devs30.length,
    launchBranches: r.branches.filter((b) => LAUNCH_BRANCH.test(b.name)).slice(0, 6),
    releases: r.releases.slice(0, 3), readmeFlags: r.readmeFlags, auditFiles: r.auditFiles.slice(0, 20),
  };
}

function activityOf(rs: RepoInfo[], info: OwnerInfo): ProjectRow["activity"] {
  const devs = new Set(rs.flatMap((r) => r.devs30));
  return {
    commits30: rs.reduce((a, r) => a + r.commits30, 0),
    commits90: rs.reduce((a, r) => a + r.commits90, 0),
    devs30: devs.size,
    stars: Math.max(0, ...info.repos.map((r) => r.stars)),
    devs: [...devs].slice(0, 20),
  };
}

type IndexEntry = { norms: string[]; auditor: string; kind: "report" | "contest"; date: string | null; url: string; title: string };

/** The latest public audit: the repo's own audits folder, DefiLlama's audit links, then other firms' report lists. */
export function findAudit(name: string, login: string, rs: RepoInfo[], l: LlamaProject | undefined, index: IndexEntry[]): ProjectRow["audit"] {
  const found: NonNullable<ProjectRow["audit"]>[] = [];
  for (const r of rs) {
    if (!r.auditFiles.length) continue;
    const auditor = r.auditFiles.map((f) => auditorOf(f)).find((a) => a && !a.includes(".")) ?? null;
    const dated = r.auditFiles.map((f) => dateInUrl(f)).filter(Boolean).sort().at(-1) ?? null;
    found.push({ date: dated ?? r.auditFolderDate?.slice(0, 10) ?? null, auditor, url: `${r.url}/tree/HEAD/audits`, source: "repo", possible: false });
  }
  for (const u of l?.auditLinks ?? []) {
    found.push({ date: dateInUrl(u), auditor: auditorOf(u), url: u, source: "defillama", possible: false });
  }
  const keys = new Set([norm(name), norm(login)].filter((k) => k.length >= 4));
  for (const e of index) {
    if (e.kind !== "report") continue;
    if (e.norms.some((n) => keys.has(n))) found.push({ date: e.date, auditor: e.auditor, url: e.url, source: "report-index", possible: true });
  }
  if (!found.length) return null;
  // Latest dated audit wins; an undated one only if nothing has a date.
  return found.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || Number(a.possible) - Number(b.possible))[0];
}

/** A public contest in the last 45 days means every firm can see this project. */
export function findContest(name: string, login: string, index: IndexEntry[]): ProjectRow["contest"] {
  const keys = new Set([norm(name), norm(login)].filter((k) => k.length >= 4));
  const cutoff = Date.now() - 45 * 86_400_000;
  const hit = index
    .filter((e) => e.kind === "contest" && e.date && Date.parse(e.date) >= cutoff && e.norms.some((n) => keys.has(n)))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
  return hit ? { platform: hit.auditor, date: hit.date, url: hit.url } : null;
}

async function storeAuditIndex(index: IndexEntry[]) {
  if (!index.length) return;
  const conn = await db();
  const rows = index.flatMap((e) => e.norms.map((n) => [n, e.auditor, e.kind, e.date, e.url, e.title] as const));
  await conn.query(`delete from audit_index`);
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await conn.query(
      `insert into audit_index (norm, auditor, kind, date, url, title)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::date[], $5::text[], $6::text[]) on conflict do nothing`,
      [part.map((r) => r[0]), part.map((r) => r[1]), part.map((r) => r[2]), part.map((r) => r[3]), part.map((r) => r[4]), part.map((r) => r[5])],
    );
  }
}

const COLUMNS = [
  "name", "llama_slug", "website", "twitter", "github_owner", "description", "category", "chains", "languages", "tvl",
  "tvl_change_7d", "is_fork", "repos", "activity", "audit", "commits_since_audit", "contest", "hexens_client",
] as const;
const JSON_COLS = new Set(["repos", "activity", "audit", "contest"]);

async function saveProject(row: Partial<ProjectRow>, prev?: ProjectRow): Promise<number> {
  const conn = await db();
  const values = COLUMNS.map((c) => (JSON_COLS.has(c) ? (row[c] === null || row[c] === undefined ? null : JSON.stringify(row[c])) : row[c] ?? null));
  if (prev) {
    const sets = COLUMNS.map((c, i) => `${c} = $${i + 2}${JSON_COLS.has(c) ? "::jsonb" : ""}`).join(", ");
    await conn.query(`update projects set ${sets}, last_checked = now() where id = $1`, [prev.id, ...values]);
    return prev.id;
  }
  const cols = ["key", ...COLUMNS, "last_checked"];
  const ph = COLUMNS.map((c, i) => `$${i + 2}${JSON_COLS.has(c) ? "::jsonb" : ""}`);
  const [r] = await conn.query<{ id: number }>(
    `insert into projects (${cols.join(", ")}) values ($1, ${ph.join(", ")}, now()) on conflict (key) do update set last_checked = now() returning id`,
    [row.key, ...values]);
  return r.id;
}

/* ---------------------------------------------------------------- what changed */

type Change = { kind: string; title: string; detail?: string | null; url?: string | null; significant?: boolean };

/** Changes worth a line on the timeline. Significant ones move the lead to the top of the sheet. */
export function diff(prev: ProjectRow | undefined, next: Partial<ProjectRow>, band: ProjectRow["band"]): Change[] {
  const out: Change[] = [];
  const leadBand = band === "B" || band === "C" || band === "D" || band === "client";
  if (!prev) {
    out.push({
      kind: "new", title: band === "A" ? "Added to watchlist" : `New lead · ${BANDS[band].label}`,
      detail: next.description?.slice(0, 200) ?? null, significant: leadBand,
    });
    return out; // first sighting: no history to compare against
  }
  if (prev.band !== band && leadBand && rank(band) > rank(prev.band)) {
    out.push({ kind: "band", title: `Moved up to ${BANDS[band].label}`, detail: `Was ${BANDS[prev.band].label}`, significant: true });
  }
  const oldBranches = new Set(prev.repos.flatMap((r) => r.launchBranches.map((b) => `${r.name}:${b.name}`)));
  for (const r of next.repos ?? []) {
    for (const b of r.launchBranches) {
      if (!oldBranches.has(`${r.name}:${b.name}`) && Date.now() - Date.parse(b.date) < 30 * 86_400_000) {
        out.push({ kind: "branch", title: `New branch ${b.name}`, detail: r.name, url: `${r.url}/tree/${encodeURIComponent(b.name)}`, significant: leadBand });
      }
    }
    const oldTags = new Set(prev.repos.find((x) => x.name === r.name)?.releases.map((x) => x.tag) ?? []);
    for (const rel of r.releases) {
      if (!oldTags.has(rel.tag) && Date.now() - Date.parse(rel.date) < 30 * 86_400_000) {
        out.push({ kind: "release", title: `Released ${rel.tag}`, detail: r.name, url: rel.url, significant: leadBand && /^v?\d+\.0(\.0)?$|v[2-9]|mainnet/i.test(rel.tag) });
      }
    }
    const oldFlags = new Set(prev.repos.find((x) => x.name === r.name)?.readmeFlags ?? []);
    for (const f of r.readmeFlags) {
      if (!oldFlags.has(f) && (f === "testnet" || f === "mainnet" || f === "coming soon")) {
        out.push({ kind: "readme", title: `README now mentions ${f}`, detail: r.name, url: r.url, significant: leadBand });
      }
    }
  }
  const was = prev.activity.commits30 ?? 0;
  const now30 = next.activity?.commits30 ?? 0;
  if (now30 >= 40 && now30 >= was * 2) {
    out.push({ kind: "activity", title: `Commit spike: ${now30} in 30 days`, detail: `Up from ${was}`, significant: leadBand });
  }
  if ((next.tvl_change_7d ?? 0) >= 50 && (next.tvl ?? 0) >= 1e6 && (prev.tvl_change_7d ?? 0) < 50) {
    out.push({ kind: "tvl", title: `TVL up ${Math.round(next.tvl_change_7d!)}% in 7 days`, detail: `Now $${compact(next.tvl!)}`, significant: leadBand });
  }
  const since = next.commits_since_audit ?? 0;
  for (const mark of [100, 250, 500]) {
    if (since >= mark && (prev.commits_since_audit ?? 0) < mark) {
      out.push({ kind: "reaudit", title: `${since} commits since last audit`, detail: next.audit?.auditor ? `Last audited by ${next.audit.auditor}` : null, url: next.audit?.url, significant: leadBand });
      break;
    }
  }
  if (next.audit && (next.audit.url !== prev.audit?.url) && (next.audit.date ?? "") > (prev.audit?.date ?? "")) {
    out.push({ kind: "audit", title: `Audit found${next.audit.auditor ? `: ${next.audit.auditor}` : ""}`, detail: next.audit.possible ? "Possible match by name" : null, url: next.audit.url });
  }
  if (next.contest && next.contest.url !== prev.contest?.url) {
    out.push({ kind: "contest", title: `Public ${next.contest.platform} contest`, detail: "Visible to every firm now", url: next.contest.url });
  }
  return out;
}

const rank = (b: ProjectRow["band"]) => ({ A: 0, E: 1, B: 2, D: 3, C: 4, client: 2 })[b];
