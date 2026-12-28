/**
 * Timing signals and contact discovery: pure functions, so they can be tested without a network.
 * - Bug bounties and contests (Immunefi, Cantina) matched to projects.
 * - Exploits (DefiLlama): the project's own, or of the code it forked.
 * - New contract code and new deployment networks, by comparing a repo with its last reading.
 * - Suggested people from GitHub profiles, and team channels from the project's website.
 */
import { norm, baseName } from "./names.ts";
import { hostOf, type Program } from "./sources/bounties.ts";
import type { Hack } from "./sources/defillama.ts";
import type { GitHubPerson, RepoInfo } from "./sources/github.ts";
import type { SiteChannels } from "./sources/site.ts";
import type { NewContact, ProjectRow, RepoSummary } from "./store.ts";

const DAY = 86_400_000;
const daysAgo = (iso: string | null | undefined, now = Date.now()) => (iso ? (now - Date.parse(iso)) / DAY : Infinity);

/* ---------------------------------------------------------------- bounties and contests */

type Matchable = { github_owner: string | null; website: string | null; name: string };

function matches(p: Matchable, prog: Program): boolean {
  if (prog.github && p.github_owner && prog.github === p.github_owner.toLowerCase()) return true;
  const host = hostOf(p.website);
  if (prog.domain && host && prog.domain === host) return true;
  const a = norm(p.name), b = norm(prog.name);
  return a.length >= 5 && a === b;
}

/** The project's newest live bug bounty, if it has one. */
export function findBounty(p: Matchable, programs: Program[]): ProjectRow["bounty"] {
  const hit = programs
    .filter((x) => x.kind === "bounty" && x.live && matches(p, x))
    .sort((a, b) => (b.launchedAt ?? "").localeCompare(a.launchedAt ?? ""))[0];
  return hit ? { platform: hit.platform, url: hit.url, maxBounty: hit.maxBounty, launchedAt: hit.launchedAt } : null;
}

/** A live or upcoming contest on Cantina (Code4rena and Sherlock come from the audit index). */
export function findCantinaContest(p: Matchable, programs: Program[]): ProjectRow["contest"] {
  const hit = programs.find((x) => x.kind === "contest" && x.live && matches(p, x));
  return hit ? { platform: hit.platform, date: hit.launchedAt, url: hit.url } : null;
}

/* ---------------------------------------------------------------- exploits */

/** Names a protocol can be recognised by: "Curve DEX" → ["curvedex", "curve"]. */
function keysOf(name: string | null | undefined): string[] {
  if (!name) return [];
  const b = baseName(name);
  return [...new Set([norm(b), norm(b.split(" ")[0])])].filter((k) => k.length >= 4);
}
const parentKey = (id: string | null) => (id?.startsWith("parent#") ? keysOf(id.slice(7).replace(/-/g, " ")) : []);

/**
 * The project's own exploit in the last 90 days, else an exploit in the last 30 days of a protocol
 * it forked: the same bug is often in the copy.
 */
export function findExploit(
  p: { name: string; llama_ids: string[]; forked_from: string[] },
  list: Hack[],
  names: Map<string, string>,
  now = Date.now(),
): ProjectRow["exploit"] {
  const ids = new Set(p.llama_ids);
  const own = keysOf(p.name);
  const self = list
    .filter((h) => daysAgo(h.date, now) <= 90)
    .filter((h) => (h.llamaId && ids.has(h.llamaId)) || (h.parentId && ids.has(h.parentId)) || (!ids.size && own.length && norm(baseName(h.name)) === own[0] && own[0].length >= 5))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (self) return { kind: "self", name: self.name, date: self.date, amount: self.amount, technique: self.technique ?? self.classification };

  const forkKeys = new Set(p.forked_from.flatMap(keysOf));
  if (!forkKeys.size) return null;
  const peer = list
    .filter((h) => daysAgo(h.date, now) <= 30)
    .filter((h) => [...keysOf(h.name), ...keysOf(h.llamaId ? names.get(h.llamaId) : null), ...parentKey(h.parentId)].some((k) => forkKeys.has(k)))
    .filter((h) => !own.some((k) => keysOf(h.name).includes(k))) // its own name: not a peer
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return peer ? { kind: "fork", name: peer.name, date: peer.date, amount: peer.amount, technique: peer.technique ?? peer.classification } : null;
}

/* ---------------------------------------------------------------- code and deployments */

const CONTRACT_FILE = /\.(sol|vy|move|cairo|nr|circom|huff|fc|tact|sw)$/i;
const NOT_CORE = /(^|\/)(tests?|mocks?|scripts?|test-?utils|testing|examples?|node_modules|artifacts|out|cache|typechain[^/]*|lib|libs|deps|fixtures|harness|echidna|certora|foundry|interfaces?)\/?$|\.t\.sol$|\.s\.sol$|mock/i;
const CONTRACT_LANGS = new Set(["Solidity", "Vyper", "Move", "Cairo", "Circom", "Noir", "Huff", "FunC", "Tact", "Sway"]);

/** A top-level entry that is contract code, not tests, mocks or scripts. */
export function isContractEntry(entry: string, languages: string[]): boolean {
  if (NOT_CORE.test(entry)) return false;
  if (CONTRACT_FILE.test(entry)) return true;
  if (!entry.endsWith("/")) return false;
  if (/^(contracts|programs|sources|packages\/contracts)\//.test(entry)) return true;
  return entry.startsWith("src/") && languages.some((l) => CONTRACT_LANGS.has(l));
}

const MAINNETS: Record<string, string> = {
  143: "Monad", 196: "X Layer", 204: "opBNB", 9745: "Plasma", 16661: "0G", 43111: "Hemi",
  1: "Ethereum", 10: "Optimism", 56: "BNB Chain", 100: "Gnosis", 130: "Unichain", 137: "Polygon", 146: "Sonic", 169: "Manta", 250: "Fantom",
  252: "Fraxtal", 324: "zkSync Era", 480: "World Chain", 999: "HyperEVM", 1101: "Polygon zkEVM", 1135: "Lisk", 1329: "Sei", 2741: "Abstract",
  5000: "Mantle", 8453: "Base", 34443: "Mode", 42161: "Arbitrum", 42220: "Celo", 43114: "Avalanche", 57073: "Ink", 59144: "Linea",
  80094: "Berachain", 81457: "Blast", 534352: "Scroll", 7777777: "Zora",
};
const TESTNETS: Record<string, string> = {
  11155111: "Sepolia", 17000: "Holesky", 560048: "Hoodi", 84532: "Base Sepolia", 421614: "Arbitrum Sepolia", 11155420: "OP Sepolia",
  80002: "Polygon Amoy", 97: "BNB testnet", 43113: "Avalanche Fuji", 10200: "Chiado", 59141: "Linea Sepolia", 534351: "Scroll Sepolia",
  10143: "Monad testnet", 80069: "Berachain Bepolia", 5: "Goerli",
};
/** Folder names hardhat-deploy and others use for networks. Anything else in deployments/ is not a network. */
const NAMED: Record<string, [string, boolean]> = {
  mainnet: ["Ethereum", true], ethereum: ["Ethereum", true], eth: ["Ethereum", true], arbitrum: ["Arbitrum", true], arbitrumone: ["Arbitrum", true],
  arb: ["Arbitrum", true], base: ["Base", true], optimism: ["Optimism", true], op: ["Optimism", true], polygon: ["Polygon", true], matic: ["Polygon", true],
  bsc: ["BNB Chain", true], bnb: ["BNB Chain", true], avalanche: ["Avalanche", true], avax: ["Avalanche", true], gnosis: ["Gnosis", true], xdai: ["Gnosis", true],
  linea: ["Linea", true], scroll: ["Scroll", true], blast: ["Blast", true], mantle: ["Mantle", true], sonic: ["Sonic", true], berachain: ["Berachain", true],
  zksync: ["zkSync Era", true], mode: ["Mode", true], celo: ["Celo", true], unichain: ["Unichain", true], hyperevm: ["HyperEVM", true], sei: ["Sei", true],
  ink: ["Ink", true], fraxtal: ["Fraxtal", true], worldchain: ["World Chain", true], monad: ["Monad", true], plasma: ["Plasma", true], katana: ["Katana", true],
  fantom: ["Fantom", true], moonbeam: ["Moonbeam", true], metis: ["Metis", true], taiko: ["Taiko", true], abstract: ["Abstract", true], zora: ["Zora", true],
  sepolia: ["Sepolia", false], holesky: ["Holesky", false], hoodi: ["Hoodi", false], goerli: ["Goerli", false], chiado: ["Chiado", false],
  fuji: ["Avalanche Fuji", false], amoy: ["Polygon Amoy", false], mumbai: ["Polygon Mumbai", false], testnet: ["Testnet", false],
};

/** "chain:8453" → Base (mainnet); "arbitrum-sepolia" → testnet. `known: false` for names and ids it can't place. */
export function networkInfo(n: string): { label: string; mainnet: boolean; known: boolean } {
  const m = n.match(/^chain:(\d+)$/);
  if (m) {
    if (MAINNETS[m[1]]) return { label: MAINNETS[m[1]], mainnet: true, known: true };
    if (TESTNETS[m[1]]) return { label: TESTNETS[m[1]], mainnet: false, known: true };
    return { label: `chain ${m[1]}`, mainnet: false, known: false };
  }
  const words = n.toLowerCase().split(/[-_ .]+/).filter(Boolean);
  const test = words.find((w) => NAMED[w] && !NAMED[w][1]) ?? (words.some((w) => /^(sepolia|testnet|devnet|staging|goerli|holesky|fork|local)$/.test(w)) ? "testnet" : null);
  const chain = words.find((w) => NAMED[w]?.[1]);
  if (test) return { label: chain ? `${NAMED[chain][0]} ${NAMED[test]?.[0] ?? "testnet"}` : NAMED[test]?.[0] ?? "Testnet", mainnet: false, known: true };
  if (chain) return { label: NAMED[chain][0], mainnet: true, known: true };
  return { label: n, mainnet: false, known: false };
}

/**
 * What changed in a repo's code and deployments since its last reading. The first reading is the
 * baseline: nothing in it counts as new (otherwise every old project would look like it just shipped).
 */
export function trackRepo(prev: RepoSummary | undefined, r: Pick<RepoInfo, "codeEntries" | "networks" | "languages">, today: string): Pick<RepoSummary, "codeEntries" | "codeAdded" | "networks"> {
  const code = r.codeEntries.filter((e) => isContractEntry(e, r.languages));
  const baseline = !prev?.codeEntries;
  const before = new Set(prev?.codeEntries ?? []);
  const added = baseline ? [] : code.filter((e) => !before.has(e));
  // A restructure (dozens of "new" files at once) is a move, not new code.
  const fresh = added.length > 25 ? [] : added.map((name) => ({ name, date: today }));
  const keep = (prev?.codeAdded ?? []).filter((x) => daysAgo(x.date) <= 60 && code.includes(x.name));
  const prevNets = new Map((prev?.networks ?? []).map((n) => [n.name, n.date]));
  const networks = r.networks.map((name) => ({ name, date: prevNets.has(name) ? prevNets.get(name)! : prev?.networks ? today : null }));
  return { codeEntries: code, codeAdded: [...keep, ...fresh].slice(-40), networks };
}

/** Recent new contract code and first-time deployment networks across a project's repos. */
export function codeSignals(repos: RepoSummary[], now = Date.now()) {
  const newCode = repos.flatMap((r) => (r.codeAdded ?? []).filter((x) => daysAgo(x.date, now) <= 30).map((x) => x.name.replace(/\/$/, "").split("/").pop()!));
  const nets = repos.flatMap((r) => (r.networks ?? []).filter((n) => n.date && daysAgo(n.date, now) <= 60)).map((n) => networkInfo(n.name)).filter((n) => n.known);
  return {
    newCode: [...new Set(newCode)],
    newMainnets: [...new Set(nets.filter((n) => n.mainnet).map((n) => n.label))],
    newTestnets: [...new Set(nets.filter((n) => !n.mainnet).map((n) => n.label))],
  };
}

/* ---------------------------------------------------------------- people */

/** Titles that can sign off an audit: founders, C-level, heads and leads. */
const LEADER = /\b(co-?founder|founder|ceo|cto|coo|chief\s+\w+\s+officer|head of (engineering|protocol|smart contracts|security|research|product)|vp (of )?engineering|lead (dev|developer|engineer|smart contract|protocol|solidity)|tech(nical)? lead)\b/i;
const ROLE_NAMES: [RegExp, string][] = [
  [/\bco-?founder\b.*\bcto\b|\bcto\b.*\bco-?founder\b/i, "Co-founder & CTO"],
  [/\bco-?founder\b.*\bceo\b|\bceo\b.*\bco-?founder\b/i, "Co-founder & CEO"],
  [/\bco-?founder\b/i, "Co-founder"],
  [/\bfounder\b/i, "Founder"],
  [/\bcto\b/i, "CTO"],
  [/\bceo\b/i, "CEO"],
  [/head of (engineering|protocol|smart contracts|security|research|product)/i, "Head of $1"],
  [/\bvp (of )?engineering\b/i, "VP Engineering"],
  [/tech(nical)? lead|lead (dev|developer|engineer|smart contract|protocol|solidity)/i, "Tech lead"],
  [/smart contract (engineer|developer|dev)|solidity (engineer|developer|dev)/i, "Smart contract engineer"],
  [/protocol engineer/i, "Protocol engineer"],
];

/** A role from a GitHub bio, title-cased; null when the bio says nothing useful. */
export function roleFrom(bio: string | null | undefined): string | null {
  if (!bio) return null;
  for (const [re, label] of ROLE_NAMES) {
    const m = bio.match(re);
    if (m) return label.replace("$1", (m[1] ?? "").replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  return null;
}

export interface Author { login: string | null; name: string | null; email: string | null; commits: number }

/** Authors across a project's repos, merged by login, most commits first. */
export function mergeAuthors(repos: Pick<RepoInfo, "authors">[]): Author[] {
  const by = new Map<string, Author>();
  for (const r of repos) for (const a of r.authors) {
    if (!a.login) continue;
    const x = by.get(a.login) ?? { ...a, commits: 0 };
    x.commits += a.commits;
    x.email ??= a.email;
    by.set(a.login, x);
  }
  return [...by.values()].sort((a, b) => b.commits - a.commits);
}

/**
 * Suggested people from GitHub: the top committers, with what their public profile says.
 * Emails: the profile's public email, or a commit email on the project's own domain (a work address).
 */
export function githubContacts(
  p: { github_owner: string | null; name: string; website: string | null },
  authors: Author[],
  profiles: Map<string, GitHubPerson>,
  n = 4,
): NewContact[] {
  const owner = p.github_owner?.toLowerCase() ?? "";
  const host = hostOf(p.website);
  const projectKeys = new Set([norm(p.name), norm(owner)].filter((k) => k.length >= 3));
  return authors.filter((a) => a.login && a.commits >= 2).slice(0, n).map((a, i) => {
    const login = a.login!;
    const pr = profiles.get(login);
    const company = pr?.company?.replace(/^@/, "").trim() ?? "";
    const mentions = (t: string) => t.split(/[\s,/|&()·:;]+/).some((w) => projectKeys.has(norm(w.replace(/^@/, ""))));
    const atProject = !!company && mentions(company);
    const bioMentions = !!pr?.bio && mentions(pr.bio);
    const member = !!pr?.orgs.includes(owner);
    const commitEmailOk = !!a.email && !!host && a.email.endsWith(`@${host}`);
    const affiliated = member || atProject || bioMentions || commitEmailOk;
    const role = roleFrom(pr?.bio) ?? roleFrom(company) ?? (i === 0 ? "Top contributor" : "Core contributor");
    const leader = LEADER.test(role);
    const elsewhere = !!company && !atProject && !member && !bioMentions; // says they work somewhere else: likely a contractor
    const evidence = [
      `${a.commits} commit${a.commits === 1 ? "" : "s"} in 30 days`,
      member ? `public member of ${p.github_owner}` : null,
      company ? `works at ${company}` : null,
      pr?.bio ? `bio: “${pr.bio.replace(/\s+/g, " ").slice(0, 90)}”` : null,
    ].filter(Boolean).join(" · ");
    return {
      dedupe: `gh:${login}`,
      name: pr?.name ?? null,
      role: elsewhere && !leader ? `${/contributor$/i.test(role) ? "Contributor" : role} (${company})` : role,
      source: "github",
      github: login,
      x: pr?.twitter ?? null,
      email: pr?.email ?? (commitEmailOk ? a.email : null),
      url: `https://github.com/${login}`,
      confidence: affiliated && leader ? "strong" : elsewhere ? "weak" : "medium",
      evidence,
    };
  });
}

/** Team channels from the website and SECURITY.md: inboxes, the security contact, the Telegram group. */
export function siteContacts(p: { name: string }, site: SiteChannels, repoSecurityEmails: string[]): NewContact[] {
  const out: NewContact[] = [];
  const seen = new Set<string>();
  for (const e of [...site.securityEmails, ...repoSecurityEmails]) {
    if (seen.has(e)) continue;
    seen.add(e);
    out.push({ dedupe: `email:${e}`, role: "Security contact", source: "security_contact", email: e, confidence: "strong",
      evidence: site.securityEmails.includes(e) ? "Listed in the website's security.txt" : "Listed in the repo's SECURITY.md" });
  }
  for (const e of site.emails) {
    if (seen.has(e)) continue;
    seen.add(e);
    const local = e.split("@")[0];
    const role = /^(security|sec|bugs?|bounty|disclosure)/.test(local) ? "Security contact"
      : /^(partner|bd|business|biz|sales|deals|growth|collab)/.test(local) ? "Partnerships inbox"
      : /^(hello|hi|hey|contact|info|team|gm|support|help|admin|office|inquir)/.test(local) ? "Team inbox"
      : "Team member";
    out.push({ dedupe: `email:${e}`, role, source: "project", email: e, confidence: "medium", evidence: "Linked on the project's website" });
  }
  for (const t of site.telegram.slice(0, 1)) {
    out.push({ dedupe: `tg:${t.toLowerCase()}`, name: `${p.name} Telegram`, role: "Project Telegram group", source: "project", telegram: t, confidence: "weak", evidence: "Linked on the project's website; admins are usually the team" });
  }
  return out;
}
