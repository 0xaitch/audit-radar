/**
 * GitHub: discovery (new active repos in the languages Hexens audits), owner and repo activity, and
 * the public audit-report repos of other firms. GraphQL batches many owners/repos per request, so a
 * daily run stays far inside the free limits (1,000 points/hour for the Actions token).
 */

const API = "https://api.github.com";
const BOTS = /\[bot\]|dependabot|renovate|github-actions|semantic-release|snyk|codecov|coderabbit|mergify|allcontributors/i;
/** Bot logins ("osmo-bot") and AI coding agents, by login or email only (a person can be called Claude). */
const AGENTS = /[-_]bot$|^bot[-_]|^(cursoragent|cursor-agent|copilot|copilot-swe-agent|claude|devin-ai-integration|openhands-agent|google-labs-jules)$|^noreply@anthropic\.com$|^cursoragent@cursor\.com$/i;

export class GitHubClient {
  calls = 0;
  pointsUsed = 0;
  private token: string;
  constructor(token = process.env.GITHUB_TOKEN ?? "") {
    if (!token) throw new Error("GITHUB_TOKEN is not set");
    this.token = token;
  }

  async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      this.calls++;
      const res = await fetch(`${API}/graphql`, {
        method: "POST",
        headers: { authorization: `bearer ${this.token}`, "content-type": "application/json", "user-agent": "audit-radar" },
        body: JSON.stringify({ query: `${query}`, variables }),
      });
      if ((res.status === 502 || res.status === 503 || res.status === 403) && attempt < 3) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      const json = (await res.json()) as { data?: T & { rateLimit?: { cost: number } }; errors?: { type?: string; message: string }[] };
      if (json.data?.rateLimit) this.pointsUsed += json.data.rateLimit.cost;
      // Partial errors (an owner or repo that no longer exists) come with data: keep what resolved.
      if (!json.data) throw new Error(`GitHub GraphQL: ${json.errors?.map((e) => e.message).join("; ") ?? res.status}`);
      return json.data;
    }
  }

  async rest<T>(path: string): Promise<T> {
    this.calls++;
    const res = await fetch(`${API}${path}`, {
      headers: { authorization: `bearer ${this.token}`, accept: "application/vnd.github+json", "user-agent": "audit-radar" },
    });
    if (!res.ok) throw new Error(`GitHub ${path}: ${res.status}`);
    return (await res.json()) as T;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: string) => JSON.stringify(s);
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/* ---------------------------------------------------------------- discovery */

/** Searches run each day. Each finds repos created recently that already show traction. */
const DISCOVERY = [
  "language:Solidity",
  "language:Vyper",
  "language:Move",
  "language:Cairo",
  "language:Circom",
  "language:Noir",
  "language:Rust topic:solana",
  "language:Rust topic:zk",
  "language:Rust topic:zkvm",
  "language:Rust topic:ethereum",
  "language:Rust topic:rollup",
  "language:Go topic:ethereum",
  "language:Go topic:blockchain",
  "language:TypeScript topic:defi",
];

const NOT_A_PRODUCT = /tutorial|example|course|ctf|challenge|bootcamp|template|starter|workshop|learn|demo|exercise|homework|awesome|interview|playground|boilerplate|cheatsheet|study|practice|clone|copy/i;

/** Security firms and contest platforms: never leads. */
export const SECURITY_ORGS = new Set([
  "code-423n4", "sherlock-audit", "sherlock-protocol", "cantina-xyz", "spearbit", "cyfrin", "trailofbits", "openzeppelin",
  "consensys", "certik", "hexens", "zellic", "halborn", "pashov", "immunefi-team", "hats-finance", "peckshield",
  "chainsecurity", "sigp", "runtimeverification", "crytic", "a16z", "paradigmxyz", "foundry-rs", "nomicfoundation",
  "ethereum", "solana-labs", "anza-xyz", "aptos-labs", "mystenlabs", "starkware-libs", "matter-labs", "smartcontractkit",
]);

export interface Discovered {
  owner: string;
  repo: string;
  stars: number;
  language: string | null;
  createdAt: string;
  description: string | null;
}

export async function discover(gh: GitHubClient, now = new Date()): Promise<Discovered[]> {
  const since = isoDay(new Date(now.getTime() - 120 * 86_400_000));
  const pushed = isoDay(new Date(now.getTime() - 14 * 86_400_000));
  const found = new Map<string, Discovered>();
  for (const q of DISCOVERY) {
    const query = encodeURIComponent(`${q} created:>${since} pushed:>${pushed} stars:>=8 fork:false archived:false`);
    try {
      const res = await gh.rest<{ items: { name: string; full_name: string; owner: { login: string; type: string }; stargazers_count: number; language: string | null; created_at: string; description: string | null }[] }>(
        `/search/repositories?q=${query}&sort=stars&order=desc&per_page=50`,
      );
      for (const it of res.items) {
        const owner = it.owner.login.toLowerCase();
        if (it.owner.type !== "Organization") continue; // personal repos are mostly experiments
        if (SECURITY_ORGS.has(owner) || NOT_A_PRODUCT.test(`${it.name} ${it.description ?? ""}`)) continue;
        const prev = found.get(owner);
        if (!prev || prev.stars < it.stargazers_count) {
          found.set(owner, { owner, repo: it.name, stars: it.stargazers_count, language: it.language, createdAt: it.created_at, description: it.description });
        }
      }
    } catch (err) {
      console.warn(`[discover] ${q}: ${(err as Error).message}`);
    }
    await sleep(2500); // search API: 30 requests/minute
  }
  return [...found.values()];
}

/* ---------------------------------------------------------------- owners */

export interface OwnerInfo {
  login: string;
  name: string | null;
  website: string | null;
  twitter: string | null;
  description: string | null;
  isOrg: boolean;
  repos: { name: string; pushedAt: string; stars: number; language: string | null; isFork: boolean; archived: boolean }[];
}

export async function owners(gh: GitHubClient, logins: string[]): Promise<Map<string, OwnerInfo>> {
  const out = new Map<string, OwnerInfo>();
  for (const batch of chunks(logins, 25)) {
    const parts = batch.map((l, i) => `o${i}: repositoryOwner(login: ${esc(l)}) {
      login
      ... on Organization { name websiteUrl twitterUsername description }
      ... on User { name websiteUrl twitterUsername bio }
      repositories(first: 15, orderBy: {field: PUSHED_AT, direction: DESC}, privacy: PUBLIC, ownerAffiliations: OWNER) {
        nodes { name pushedAt stargazerCount isFork isArchived primaryLanguage { name } }
      }
    }`);
    type Raw = { login: string; name?: string; websiteUrl?: string; twitterUsername?: string; description?: string; bio?: string; repositories: { nodes: { name: string; pushedAt: string; stargazerCount: number; isFork: boolean; isArchived: boolean; primaryLanguage: { name: string } | null }[] } } | null;
    const data = await gh.gql<Record<string, Raw>>(`{ ${parts.join("\n")} rateLimit { cost remaining } }`);
    batch.forEach((login, i) => {
      const o = data[`o${i}`];
      if (!o) return;
      out.set(login.toLowerCase(), {
        login: o.login,
        name: o.name || null,
        website: normaliseUrl(o.websiteUrl),
        twitter: o.twitterUsername || null,
        description: o.description ?? o.bio ?? null,
        isOrg: "description" in o,
        repos: o.repositories.nodes.map((r) => ({ name: r.name, pushedAt: r.pushedAt, stars: r.stargazerCount, language: r.primaryLanguage?.name ?? null, isFork: r.isFork, archived: r.isArchived })),
      });
    });
  }
  return out;
}

/* ---------------------------------------------------------------- repos */

export interface RepoInfo {
  owner: string;
  name: string;
  url: string;
  stars: number;
  pushedAt: string;
  languages: string[];
  commits30: number;
  commits90: number;
  devs30: string[];
  branches: { name: string; date: string }[];
  releases: { tag: string; date: string; url: string }[];
  readmeFlags: string[];
  auditFiles: string[];
  auditFolderDate: string | null;
  /** Description, topics or README talk about crypto. */
  crypto: boolean;
  /** Committers in the last 30 days, most commits first (bots left out). */
  authors: { login: string | null; name: string | null; email: string | null; commits: number }[];
  /** Contract code at the top of the usual folders: "contracts/Vault.sol", "src/v2". */
  codeEntries: string[];
  /** Networks the repo has deployment records for: hardhat-deploy, Foundry broadcast, Ignition. */
  networks: string[];
  /** Emails in SECURITY.md. */
  securityEmails: string[];
}

export const CRYPTO = /blockchain|\bdefi\b|smart[- ]contracts?|on-?chain|\bevm\b|solidity|solana|ethereum|rollup|\bzk(vm|evm|sync|-?snark|-?stark|p)?\b|zero[- ]knowledge|web3|\bcrypto(currency)?\b|staking|\bdex\b|\bamm\b|stablecoin|layer[- ]2|\berc-?20\b|cross-?chain|liquidity pool/i;
/** Languages that only exist for smart contracts / circuits. */
export const CONTRACT_LANGS = new Set(["Solidity", "Vyper", "Move", "Cairo", "Circom", "Noir", "Sway", "FunC", "Tact", "Clarity", "Huff", "Yul", "Leo", "Aiken"]);

const CODE_LANGS = new Set(["Solidity", "Vyper", "Rust", "Move", "Cairo", "Circom", "Noir", "Go", "Huff", "Yul", "FunC", "Tact", "Sway", "TypeScript", "C++"]);

/** The repos worth reading for an owner: recently pushed, not forks, contract languages first. */
export function pickRepos(o: OwnerInfo, n = 3): OwnerInfo["repos"] {
  const live = o.repos.filter((r) => !r.isFork && !r.archived && !NOT_A_PRODUCT.test(r.name));
  const rank = (r: OwnerInfo["repos"][number]) =>
    (r.language && CODE_LANGS.has(r.language) && r.language !== "TypeScript" ? 2 : 0) + Math.log10(r.stars + 1) + recency(r.pushedAt);
  return live.sort((a, b) => rank(b) - rank(a)).slice(0, n);
}
const recency = (iso: string) => Math.max(0, 2 - (Date.now() - Date.parse(iso)) / (30 * 86_400_000));

export async function repos(gh: GitHubClient, list: { owner: string; name: string }[], now = new Date()): Promise<RepoInfo[]> {
  const d30 = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const d90 = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const out: RepoInfo[] = [];
  for (const batch of chunks(list, 8)) {
    const parts = batch.map((r, i) => `r${i}: repository(owner: ${esc(r.owner)}, name: ${esc(r.name)}) {
      owner { login } name url stargazerCount pushedAt description
      repositoryTopics(first: 12) { nodes { topic { name } } }
      languages(first: 6, orderBy: {field: SIZE, direction: DESC}) { nodes { name } }
      defaultBranchRef { name target { ... on Commit {
        h30: history(since: $d30) { totalCount }
        h90: history(since: $d90) { totalCount }
        recent: history(first: 100, since: $d30) { nodes { author { email name user { login } } } }
        auditA: history(first: 1, path: "audits") { nodes { committedDate } }
        auditB: history(first: 1, path: "audit") { nodes { committedDate } }
      } } }
      refs(refPrefix: "refs/heads/", first: 40, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
        nodes { name target { ... on Commit { committedDate } } }
      }
      releases(first: 3, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { tagName publishedAt url } }
      fa: object(expression: "HEAD:audits") { ... on Tree { entries { name } } }
      fb: object(expression: "HEAD:audit") { ... on Tree { entries { name } } }
      readme: object(expression: "HEAD:README.md") { ... on Blob { text } }
      security: object(expression: "HEAD:SECURITY.md") { ... on Blob { text } }
      ${CODE_DIRS.map((d, k) => `c${k}: object(expression: ${esc(`HEAD:${d}`)}) { ... on Tree { entries { name type } } }`).join("\n")}
      ${DEPLOY_DIRS.map((d, k) => `d${k}: object(expression: ${esc(`HEAD:${d.path}`)}) { ... on Tree { entries { name type ${d.nested ? "object { ... on Tree { entries { name } } }" : ""} } } }`).join("\n")}
    }`);
    type Raw = {
      owner: { login: string }; name: string; url: string; stargazerCount: number; pushedAt: string; description: string | null;
      repositoryTopics: { nodes: { topic: { name: string } }[] };
      languages: { nodes: { name: string }[] };
      defaultBranchRef: { name: string; target: { h30: { totalCount: number }; h90: { totalCount: number }; recent: { nodes: { author: { email: string; name: string; user: { login: string } | null } }[] }; auditA: { nodes: { committedDate: string }[] }; auditB: { nodes: { committedDate: string }[] } } } | null;
      refs: { nodes: { name: string; target: { committedDate?: string } }[] };
      releases: { nodes: { tagName: string; publishedAt: string | null; url: string }[] };
      fa: { entries: { name: string }[] } | null; fb: { entries: { name: string }[] } | null;
      readme: { text: string | null } | null;
      security: { text: string | null } | null;
      [dir: `c${number}` | `d${number}`]: { entries: { name: string; type: string; object?: { entries?: { name: string }[] } | null }[] } | null;
    } | null;
    let data: Record<string, Raw>;
    try {
      data = await gh.gql<Record<string, Raw>>(`query($d30: GitTimestamp!, $d90: GitTimestamp!) { ${parts.join("\n")} rateLimit { cost remaining } }`, { d30, d90 });
    } catch (err) {
      console.warn(`[repos] batch failed: ${(err as Error).message}`);
      continue;
    }
    batch.forEach((_, i) => {
      const r = data[`r${i}`];
      if (!r) return;
      const t = r.defaultBranchRef?.target;
      const byAuthor = new Map<string, RepoInfo["authors"][number]>();
      for (const n of t?.recent.nodes ?? []) {
        const id = n.author.user?.login ?? n.author.email ?? n.author.name;
        if (!id || BOTS.test(id) || BOTS.test(n.author.name ?? "") || AGENTS.test(id) || AGENTS.test(n.author.email ?? "")) continue;
        const key = id.toLowerCase();
        const a = byAuthor.get(key) ?? { login: n.author.user?.login?.toLowerCase() ?? null, name: n.author.name || null, email: null, commits: 0 };
        a.commits++;
        if (!a.email && n.author.email && !/noreply|users\.github/i.test(n.author.email)) a.email = n.author.email.toLowerCase();
        byAuthor.set(key, a);
      }
      const authors = [...byAuthor.values()].sort((a, b) => b.commits - a.commits);
      const devs = new Set([...byAuthor.keys()]);
      const auditDates = [t?.auditA.nodes[0]?.committedDate, t?.auditB.nodes[0]?.committedDate].filter(Boolean) as string[];
      out.push({
        owner: r.owner.login,
        name: r.name,
        url: r.url,
        stars: r.stargazerCount,
        pushedAt: r.pushedAt,
        languages: r.languages.nodes.map((l) => l.name),
        commits30: t?.h30.totalCount ?? 0,
        commits90: t?.h90.totalCount ?? 0,
        devs30: [...devs],
        branches: r.refs.nodes
          .filter((b) => b.name !== r.defaultBranchRef?.name && b.target.committedDate)
          .map((b) => ({ name: b.name, date: b.target.committedDate! })),
        releases: r.releases.nodes.filter((x) => x.publishedAt).map((x) => ({ tag: x.tagName, date: x.publishedAt!, url: x.url })),
        readmeFlags: readmeFlags(r.readme?.text ?? ""),
        crypto: CRYPTO.test([r.description ?? "", ...r.repositoryTopics.nodes.map((t) => t.topic.name), (r.readme?.text ?? "").slice(0, 3000)].join(" ")),
        auditFiles: [...(r.fa?.entries ?? []), ...(r.fb?.entries ?? [])].map((e) => e.name).filter((n) => !/^readme/i.test(n)),
        auditFolderDate: auditDates.sort().at(-1) ?? null,
        authors: authors.slice(0, 10),
        codeEntries: CODE_DIRS.flatMap((d, k) => (r[`c${k}`]?.entries ?? []).map((e) => `${d}/${e.name}${e.type === "tree" ? "/" : ""}`)).slice(0, 300),
        networks: networksOf(DEPLOY_DIRS.map((d, k) => ({ kind: d.kind, entries: r[`d${k}`]?.entries ?? [] }))),
        securityEmails: emailsIn(r.security?.text ?? "").slice(0, 3),
      });
    });
  }
  return out;
}

/** Folders whose top-level entries are the contract code. */
const CODE_DIRS = ["contracts", "src", "contracts/src", "packages/contracts/src", "packages/contracts/contracts", "programs", "sources"];
/** Folders that record deployments, by tool. Foundry's broadcast/<Script>/<chainId> needs one level more. */
const DEPLOY_DIRS: { path: string; kind: "named" | "broadcast" | "ignition"; nested?: boolean }[] = [
  { path: "deployments", kind: "named" },
  { path: "packages/contracts/deployments", kind: "named" },
  { path: "broadcast", kind: "broadcast", nested: true },
  { path: "contracts/broadcast", kind: "broadcast", nested: true },
  { path: "packages/contracts/broadcast", kind: "broadcast", nested: true },
  { path: "ignition/deployments", kind: "ignition" },
];

/** Network names from deployment folders: "base", "chain:8453", "sepolia". Lower case, de-duplicated. */
export function networksOf(dirs: { kind: "named" | "broadcast" | "ignition"; entries: { name: string; type?: string; object?: { entries?: { name: string }[] } | null }[] }[]): string[] {
  const out = new Set<string>();
  for (const d of dirs) {
    for (const e of d.entries) {
      if (d.kind === "named" && (e.type === undefined || e.type === "tree")) out.add(e.name.toLowerCase());
      if (d.kind === "ignition") { const m = e.name.match(/^chain-(\d+)$/); if (m) out.add(`chain:${m[1]}`); }
      if (d.kind === "broadcast") for (const c of e.object?.entries ?? []) if (/^\d+$/.test(c.name)) out.add(`chain:${c.name}`);
    }
  }
  return [...out].filter((n) => !/^(localhost|hardhat|local|anvil|chain:31337|chain:1337|\.|_)/.test(n)).slice(0, 30);
}

export function emailsIn(text: string): string[] {
  const found = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  return [...new Set(found.map((e) => e.toLowerCase()))].filter((e) => !/example\.|noreply|users\.github|\.(png|jpg|svg)$/.test(e));
}

/* ---------------------------------------------------------------- people */

export interface GitHubPerson {
  login: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  /** Always null for now: reading it needs a token scope the Actions token lacks. Commit emails are used instead. */
  email: string | null;
  twitter: string | null;
  website: string | null;
  orgs: string[];            // public org memberships, lower case
}

/** Public profiles of contributors, 40 per request. */
export async function people(gh: GitHubClient, logins: string[]): Promise<Map<string, GitHubPerson>> {
  const out = new Map<string, GitHubPerson>();
  for (const batch of chunks([...new Set(logins.map((l) => l.toLowerCase()))], 40)) {
    const parts = batch.map((l, i) => `u${i}: user(login: ${esc(l)}) { login name bio company twitterUsername websiteUrl organizations(first: 10) { nodes { login } } }`);
    type Raw = { login: string; name: string | null; bio: string | null; company: string | null; twitterUsername: string | null; websiteUrl: string | null; organizations: { nodes: { login: string }[] } } | null;
    let data: Record<string, Raw>;
    try {
      data = await gh.gql<Record<string, Raw>>(`{ ${parts.join("\n")} rateLimit { cost remaining } }`);
    } catch (err) {
      console.warn(`[people] batch failed: ${(err as Error).message}`);
      continue;
    }
    batch.forEach((_, i) => {
      const u = data[`u${i}`];
      if (!u) return;
      out.set(u.login.toLowerCase(), {
        login: u.login.toLowerCase(), name: u.name || null, bio: u.bio || null, company: u.company || null, email: null,
        twitter: u.twitterUsername || null, website: normaliseUrl(u.websiteUrl), orgs: u.organizations.nodes.map((o) => o.login.toLowerCase()),
      });
    });
  }
  return out;
}

/** Commits on the default branch since a date, for repos with a known audit. */
export async function commitsSince(gh: GitHubClient, list: { owner: string; name: string; since: string }[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const batch of chunks(list, 20)) {
    const parts = batch.map((r, i) => `r${i}: repository(owner: ${esc(r.owner)}, name: ${esc(r.name)}) {
      defaultBranchRef { target { ... on Commit { history(since: ${esc(new Date(r.since).toISOString())}) { totalCount } } } }
    }`);
    try {
      const data = await gh.gql<Record<string, { defaultBranchRef: { target: { history: { totalCount: number } } } | null } | null>>(`{ ${parts.join("\n")} rateLimit { cost remaining } }`);
      batch.forEach((r, i) => {
        const n = data[`r${i}`]?.defaultBranchRef?.target.history.totalCount;
        if (n !== undefined) out.set(`${r.owner}/${r.name}`.toLowerCase(), n);
      });
    } catch (err) {
      console.warn(`[commitsSince] ${(err as Error).message}`);
    }
  }
  return out;
}

const BOT_BRANCH = /dependabot|renovate|release-please|snyk|changeset-release|gh-pages|backport/i;
const LAUNCH_SEGMENT = /^(v[2-9](\.\d+)*([-_.].*)?|.*\bmainnet\b.*|launch([-_].*)?|(pre-?)?audit([-_].*)?|.*\b(baseline|pre)-audit\b.*|.*\baudit-(fix(es)?|prep|ready|scope)\b.*)$/i;
/** Launch-type branches: v2, v3-vaults, mainnet-deploy, launch, audit-fixes (last path segment). Bot branches never count. */
export const LAUNCH_BRANCH = { test: (name: string) => !BOT_BRANCH.test(name) && LAUNCH_SEGMENT.test(name.split("/").pop()!.replace(/_/g, "-")) };

export function readmeFlags(text: string): string[] {
  const t = text.slice(0, 20_000).toLowerCase();
  const flags: string[] = [];
  if (/\btestnet\b/.test(t)) flags.push("testnet");
  if (/\bmainnet\b/.test(t)) flags.push("mainnet");
  if (/\bunaudited\b|not (yet )?(been )?audited|has not been audited|pending audit/.test(t)) flags.push("unaudited");
  if (/coming soon|launching soon/.test(t)) flags.push("coming soon");
  if (/\b(beta|alpha)\b/.test(t)) flags.push("beta");
  return flags;
}

/* ---------------------------------------------------------------- audit index */

export interface AuditEntry {
  norms: string[];
  auditor: string;
  kind: "report" | "contest";
  date: string | null;
  url: string;
  title: string;
}

/**
 * Public audit reports and contests from other firms (and Hexens' own report repo), as
 * (project name → auditor, date). Name matching is fuzzy, so matches are marked "possible" in the UI.
 */
export async function auditIndex(gh: GitHubClient): Promise<AuditEntry[]> {
  const tree = (k: string, o: string, r: string, p: string) =>
    `${k}: repository(owner: ${esc(o)}, name: ${esc(r)}) { object(expression: ${esc(`HEAD:${p}`)}) { ... on Tree { entries { name } } } }`;
  const contests = (k: string, login: string) =>
    `${k}: repositoryOwner(login: ${esc(login)}) { repositories(first: 100, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { name url createdAt } } }`;
  type T = { object: { entries: { name: string }[] } | null } | null;
  type C = { repositories: { nodes: { name: string; url: string; createdAt: string }[] } } | null;
  const data = await gh.gql<Record<string, T | C>>(`{
    ${tree("cyfrin", "Cyfrin", "cyfrin-audit-reports", "reports")}
    ${tree("pashovTeam", "pashov", "audits", "team/pdf")}
    ${tree("pashovSolo", "pashov", "audits", "solo/pdf")}
    ${tree("tob", "trailofbits", "publications", "reviews")}
    ${tree("hexens", "Hexens", "Smart-Contract-Review-Public-Reports", "")}
    ${contests("c4", "code-423n4")}
    ${contests("sherlock", "sherlock-audit")}
    rateLimit { cost remaining }
  }`);
  const out: AuditEntry[] = [];
  const files = (k: string) => ((data[k] as T)?.object?.entries ?? []).map((e) => e.name).filter((n) => /\.pdf$/i.test(n));
  const blob = (o: string, r: string, p: string, f: string) => `https://github.com/${o}/${r}/blob/HEAD/${p ? `${p}/` : ""}${encodeURIComponent(f)}`;

  for (const f of files("cyfrin")) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})-(?:cyfrin-)?(.+?)\.pdf$/i);
    if (m) out.push({ norms: nameKeys(m[2]), auditor: "Cyfrin", kind: "report", date: m[1], url: blob("Cyfrin", "cyfrin-audit-reports", "reports", f), title: f });
  }
  for (const [k, p] of [["pashovTeam", "team/pdf"], ["pashovSolo", "solo/pdf"]] as const) {
    for (const f of files(k)) {
      const m = f.match(/^(.+?)-security-review(?:_(\d{4}-\d{2}-\d{2}))?/i);
      if (m) out.push({ norms: nameKeys(m[1]), auditor: "Pashov", kind: "report", date: m[2] ?? null, url: blob("pashov", "audits", p, f), title: f });
    }
  }
  for (const f of files("tob")) {
    out.push({ norms: nameKeys(f.replace(/[-_]?(securityreview|summary|threatmodel|review|fixreview|audit).*$/i, "")), auditor: "Trail of Bits", kind: "report", date: null, url: blob("trailofbits", "publications", "reviews", f), title: f });
  }
  for (const f of files("hexens")) {
    out.push({ norms: nameKeys(f.replace(/[-_ (].*$/, "")), auditor: "Hexens", kind: "report", date: dateFromName(f), url: blob("Hexens", "Smart-Contract-Review-Public-Reports", "", f), title: f });
  }
  for (const [k, platform] of [["c4", "Code4rena"], ["sherlock", "Sherlock"]] as const) {
    for (const r of (data[k] as C)?.repositories.nodes ?? []) {
      const m = r.name.match(/^(\d{4})-(\d{2})-(.+?)(?:-(judging|mitigation.*|findings|bot-reports|validation))?$/i);
      if (!m || m[4]) continue;
      out.push({ norms: nameKeys(m[3]), auditor: platform, kind: "contest", date: r.createdAt.slice(0, 10), url: r.url, title: r.name });
    }
  }
  return out.filter((e) => e.norms.length);
}

/** Candidate normalised names from a report/repo name: "stake-link-v2-report" → ["stakelink", "stake"]. */
export function nameKeys(raw: string): string[] {
  const words = raw
    .replace(/\.pdf$/i, "")
    .split(/[^a-zA-Z0-9]+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w && !/^(v\d+(\.\d+)*|\d+|report|audit|security|review|final|public|draft|fix|fixes|update|smart|contract|contracts|protocol|finance|labs|cyfrin|hexens|mitigation|core|sc)$/.test(w));
  const keys = new Set<string>();
  if (words[0] && words[0].length >= 4) keys.add(words[0]);
  if (words.length >= 2) keys.add(words.slice(0, 2).join(""));
  return [...keys].filter((k) => k.length >= 4);
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
function dateFromName(f: string): string | null {
  const m = f.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_ ]?(\d{2,4})/);
  if (!m) return null;
  const y = m[2].length === 2 ? `20${m[2]}` : m[2];
  return /^20\d\d$/.test(y) ? `${y}-${MONTHS[m[1]]}-01` : null;
}

/* ---------------------------------------------------------------- helpers */

export function normaliseUrl(u?: string | null): string | null {
  if (!u) return null;
  const s = u.trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
