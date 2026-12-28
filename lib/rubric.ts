/**
 * The lead rubric: which stage a project is at (band) and how good a lead it is right now (0–100).
 * Built from Hexens' 228 public audit reports: most new clients are growth-stage teams, about 43%
 * came back for more audits, and incumbents were mostly landed years ago. So the rubric favours
 * funded, active, mid-stage teams with new code to review, and deprioritises the very small and the
 * incumbents. Pure functions, no I/O; thresholds live in settings so they can be tuned.
 */

export type Band = "A" | "B" | "C" | "D" | "E" | "client";

export const BANDS: Record<Band, { label: string; short: string; hint: string }> = {
  C: { label: "Growth", short: "Growth", hint: "Funded, $5M–$500M or a sizeable team, shipping new versions. The sweet spot." },
  B: { label: "Emerging", short: "Emerging", hint: "Seed-stage or backed, 3+ active devs, pre-mainnet or new. Cheapest point to land a long-term client." },
  D: { label: "Scaling infra", short: "Scaling", hint: "L1/L2, ZK, bridges or $500M–$2B. Large deals, longer cycle." },
  E: { label: "Incumbent", short: "Incumbent", hint: "Over ~$2B or a household name. Every firm chases these." },
  A: { label: "Too early", short: "Watchlist", hint: "No funding signal, 1–2 devs or an unchanged fork. Watched, not ranked." },
  client: { label: "Hexens client", short: "Client", hint: "Already audited by Hexens. Flagged when new code makes a re-audit due." },
};

export interface RubricSettings {
  incumbentTvl: number;
  scalingTvl: number;
  growthTvl: number;
  emergingTvl: number;
  emergingDevs: number;
  growthDevs: number;
  hotLanguages: string[];
  hotCategories: string[];
  infraCategories: string[];
  contestPenalty: number;
  recentAuditPenalty: number;
  recentAuditDays: number;
}

export const DEFAULT_RUBRIC: RubricSettings = {
  incumbentTvl: 2e9,
  scalingTvl: 5e8,
  growthTvl: 5e6,
  emergingTvl: 5e5,
  emergingDevs: 3,
  growthDevs: 6,
  hotLanguages: ["Rust", "Move", "Cairo", "Circom", "Noir", "Go", "Vyper"],
  hotCategories: [
    "Liquid Staking", "Restaking", "Liquid Restaking", "Bridge", "Cross Chain Bridge", "Canonical Bridge",
    "Lending", "Derivatives", "Perps", "Yield Aggregator", "Yield", "RWA", "CDP", "Basis Trading",
    "Stablecoin", "Synthetics", "Options", "Onchain Capital Allocator", "Risk Curators", "Chain",
  ],
  infraCategories: ["Chain", "Canonical Bridge", "Bridge", "Cross Chain Bridge", "Rollup", "Oracle", "Interface", "Infrastructure"],
  contestPenalty: 15,
  recentAuditPenalty: 10,
  recentAuditDays: 90,
};

/** Everything the rubric looks at. Collected by the collector, enriched by copilot scans. */
export interface Signals {
  name: string;
  category?: string | null;
  languages: string[];
  tvl?: number | null;
  tvlChange7d?: number | null;
  isFork: boolean;
  funded: boolean;
  fundingUsd?: number | null;
  hexensClient: boolean;
  incumbent: boolean;
  website?: string | null;
  twitter?: string | null;
  stars: number;
  commits30: number;
  commits90: number;
  devs30: number;
  /** Branch names like v2, mainnet, launch, created or updated in the last 60 days. */
  launchBranches: string[];
  /** A release in the last 30 days. */
  recentRelease?: string | null;
  /** README words: "testnet", "mainnet", "unaudited", "coming soon", "beta". */
  readmeFlags: string[];
  audit?: { date?: string | null; auditor?: string | null; possible?: boolean } | null;
  commitsSinceAudit?: number | null;
  contest?: { platform: string; date?: string | null } | null;
  /** Contract files or folders that appeared in the last 30 days. */
  newCode?: string[];
  /** Networks with deployment records first seen in the last 60 days. */
  newMainnets?: string[];
  newTestnets?: string[];
  bounty?: { platform: string; maxBounty?: number | null; launchedAt?: string | null } | null;
  exploit?: { kind: "self" | "fork"; name: string; date: string; amount?: number | null } | null;
  contacts: number;
  /** People with a way to message them: X, email or Telegram. */
  reachable?: number;
  hasPoc: boolean;
}

export interface Factor {
  key: "stage" | "code" | "activity" | "fit" | "timing" | "reach" | "penalty";
  label: string;
  points: number;
  max: number;
  why: string;
}

export interface Assessment {
  band: Band;
  score: number;
  factors: Factor[];
  whyNow: string;
}

const STAGE_POINTS: Record<Band, number> = { C: 25, B: 20, D: 18, client: 14, E: 5, A: 0 };
const DAY = 86_400_000;

export function bandOf(s: Signals, r: RubricSettings = DEFAULT_RUBRIC): Band {
  const tvl = s.tvl ?? 0;
  if (s.hexensClient) return "client";
  if (s.incumbent || tvl >= r.incumbentTvl) return "E";
  if (tvl >= r.scalingTvl) return "D";
  const infra = !!s.category && r.infraCategories.includes(s.category);
  if (infra && (s.devs30 >= 10 || s.funded || tvl >= r.growthTvl)) return "D";
  if (tvl >= r.growthTvl) return "C";
  if (s.devs30 >= r.growthDevs && (s.funded || tvl >= r.emergingTvl || s.stars >= 200)) return "C";
  if (s.isFork && s.devs30 < r.growthDevs) return "A";
  const backed = s.funded || tvl >= r.emergingTvl || s.stars >= 50;
  if (s.devs30 >= r.emergingDevs && backed && (s.website || s.twitter)) return "B";
  if (s.devs30 >= r.growthDevs && (s.website || s.twitter)) return "B";
  return "A";
}

export function assess(s: Signals, r: RubricSettings = DEFAULT_RUBRIC, now = new Date()): Assessment {
  const band = bandOf(s, r);
  const factors: Factor[] = [];
  const reasons: { weight: number; text: string }[] = [];

  // Stage
  factors.push({ key: "stage", label: "Stage", points: STAGE_POINTS[band], max: 25, why: BANDS[band].label });

  // Code since the last public audit
  let code: number;
  let codeWhy: string;
  const auditAgeDays = s.audit?.date ? (now.getTime() - Date.parse(s.audit.date)) / DAY : undefined;
  if (!s.audit) {
    code = s.commits90 >= 20 ? 16 : s.commits90 > 0 ? 10 : 4;
    codeWhy = "No public audit found";
    if (s.commits90 >= 20) reasons.push({ weight: 7, text: `no public audit, ${s.commits90} commits in 90 days` });
  } else if (!s.audit.date) {
    code = s.commits90 >= 20 ? 10 : 6;
    codeWhy = `Audit listed${s.audit.auditor ? ` (${s.audit.auditor})` : ""}, date unknown`;
  } else {
    const since = s.commitsSinceAudit ?? 0;
    code = Math.min(20, Math.round(since / 15) + (auditAgeDays !== undefined && auditAgeDays > 365 ? 4 : 0));
    const who = s.audit.auditor ? ` (${s.audit.auditor})` : "";
    codeWhy = `${since} commits since last audit${who}${s.audit.date ? `, ${monthYear(s.audit.date)}` : ""}`;
    if (since >= 100) reasons.push({ weight: 9, text: `${since} commits since its ${s.audit.date ? monthYear(s.audit.date) + " " : ""}audit${who}` });
  }
  factors.push({ key: "code", label: "Code since audit", points: code, max: 20, why: codeWhy });

  // Activity trend
  const prev60 = Math.max(0, s.commits90 - s.commits30) / 2; // avg per 30 days over the 60 before
  const rising = s.commits30 >= 15 && s.commits30 > prev60 * 1.5;
  const activity = Math.min(8, Math.round(s.commits30 / 10)) + Math.min(4, Math.round(s.devs30 / 2)) + (rising ? 3 : 0);
  factors.push({
    key: "activity", label: "Activity", points: Math.min(15, activity), max: 15,
    why: `${s.commits30} commits, ${s.devs30} devs in 30 days${rising ? ", rising" : ""}`,
  });
  if (rising) reasons.push({ weight: 6, text: `commits up ${prev60 ? `${Math.round((s.commits30 / prev60) * 10) / 10}×` : "from zero"} (${s.commits30} in 30 days)` });

  // Fit with what Hexens sells
  const hot = s.languages.filter((l) => r.hotLanguages.includes(l));
  const sol = s.languages.includes("Solidity");
  const hotCat = !!s.category && r.hotCategories.includes(s.category);
  const fit = hot.length ? 15 : sol && hotCat ? 12 : sol ? 9 : hotCat ? 7 : 3;
  factors.push({
    key: "fit", label: "Fit", points: fit, max: 15,
    why: hot.length ? `${hot.join(", ")}${s.category ? ` · ${s.category}` : ""}` : [sol ? "Solidity" : s.languages[0] ?? "Unknown stack", s.category].filter(Boolean).join(" · "),
  });

  // Timing
  let timing = 0;
  const timingWhy: string[] = [];
  if (s.launchBranches.length) { timing += 6; timingWhy.push(`branch ${s.launchBranches.slice(0, 2).join(", ")}`); reasons.push({ weight: 8, text: `new ${s.launchBranches[0]} branch` }); }
  if (s.recentRelease) { timing += 4; timingWhy.push(`release ${s.recentRelease}`); reasons.push({ weight: 4, text: `released ${s.recentRelease}` }); }
  const pre = s.readmeFlags.filter((f) => ["testnet", "coming soon", "unaudited", "beta"].includes(f));
  if (pre.length) { timing += 5; timingWhy.push(`README: ${pre.join(", ")}`); reasons.push({ weight: 5, text: `README says ${pre[0]}` }); }
  if ((s.tvlChange7d ?? 0) >= 50 && (s.tvl ?? 0) >= 1e6) { timing += 5; timingWhy.push(`TVL +${Math.round(s.tvlChange7d!)}% in 7d`); reasons.push({ weight: 7, text: `TVL up ${Math.round(s.tvlChange7d!)}% in a week` }); }
  const newCode = s.newCode ?? [];
  if (newCode.length) {
    timing += 5;
    const names = `${newCode.slice(0, 2).join(", ")}${newCode.length > 2 ? ` +${newCode.length - 2}` : ""}`;
    timingWhy.push(`new contracts: ${names}`);
    reasons.push({ weight: 8, text: `new contract code (${names})` });
  }
  if (s.newMainnets?.length) {
    timing += 6; timingWhy.push(`deploying to ${s.newMainnets.slice(0, 2).join(", ")}`);
    reasons.push({ weight: 9, text: `new deploy records for ${s.newMainnets.slice(0, 2).join(" and ")} mainnet` });
  } else if (s.newTestnets?.length) {
    timing += 3; timingWhy.push(`testnet deploy (${s.newTestnets[0]})`);
    reasons.push({ weight: 5, text: `deploying to ${s.newTestnets[0]}` });
  }
  const bountyAge = s.bounty?.launchedAt ? (now.getTime() - Date.parse(s.bounty.launchedAt)) / DAY : undefined;
  if (s.bounty && bountyAge !== undefined && bountyAge <= 90) {
    const size = s.bounty.maxBounty ? `$${compact(s.bounty.maxBounty)} ` : "";
    timing += 4; timingWhy.push(`${size}${s.bounty.platform} bounty launched`);
    reasons.push({ weight: 6, text: `launched a ${size}${s.bounty.platform} bug bounty` });
  }
  const exploitAge = s.exploit ? (now.getTime() - Date.parse(s.exploit.date)) / DAY : undefined;
  if (s.exploit && exploitAge !== undefined) {
    const lost = s.exploit.amount ? ` ($${compact(s.exploit.amount)})` : "";
    if (s.exploit.kind === "self" && exploitAge <= 90) {
      timing += 8; timingWhy.push(`exploited ${Math.max(0, Math.round(exploitAge))}d ago${lost}`);
      reasons.push({ weight: 10, text: `exploited ${Math.max(0, Math.round(exploitAge))} days ago${lost}` });
    } else if (s.exploit.kind === "fork" && exploitAge <= 30) {
      timing += 5; timingWhy.push(`forked code exploited: ${s.exploit.name}`);
      reasons.push({ weight: 7, text: `${s.exploit.name}, whose code it forks, was exploited${lost}` });
    }
  }
  factors.push({ key: "timing", label: "Timing", points: Math.min(15, timing), max: 15, why: timingWhy.join(" · ") || "No launch signal yet" });

  // Reachability
  // People only count fully when there's a way to message them (X, email, Telegram); a bare GitHub login counts a little.
  const reachable = s.reachable ?? s.contacts;
  const people = reachable > 0 ? 3 : s.contacts > 0 ? 1 : 0;
  const reach = Math.min(10, (s.website ? 3 : 0) + (s.twitter ? 3 : 0) + people + (s.hasPoc ? 1 : 0));
  factors.push({
    key: "reach", label: "Reach", points: reach, max: 10,
    why: [s.website && "website", s.twitter && "X", s.contacts && (reachable ? `${reachable} reachable ${reachable === 1 ? "person" : "people"}` : `${s.contacts} on GitHub only`), s.hasPoc && "POC set"].filter(Boolean).join(", ") || "No public contact yet",
  });

  // Penalties: already visible to every firm, or freshly audited by someone else
  let penalty = 0;
  const penaltyWhy: string[] = [];
  if (s.contest) { penalty -= r.contestPenalty; penaltyWhy.push(`public ${s.contest.platform} ${s.contest.platform === "Immunefi" ? "bounty" : "contest"}`); }
  if (s.audit && auditAgeDays !== undefined && auditAgeDays < r.recentAuditDays && (s.commitsSinceAudit ?? 0) < 50 && !s.hexensClient) {
    penalty -= r.recentAuditPenalty;
    penaltyWhy.push(`audited ${Math.round(auditAgeDays)} days ago`);
  }
  if (penalty) factors.push({ key: "penalty", label: "Penalty", points: penalty, max: 0, why: penaltyWhy.join(" · ") });

  if (s.funded) reasons.push({ weight: 6, text: s.fundingUsd ? `raised $${compact(s.fundingUsd)}` : "investor-backed" });
  if (band === "client" && (s.commitsSinceAudit ?? 0) >= 100) reasons.unshift({ weight: 10, text: "Hexens client: re-audit looks due" });

  const score = Math.max(0, Math.min(100, factors.reduce((a, f) => a + f.points, 0)));
  const whyNow = reasons.sort((a, b) => b.weight - a.weight).slice(0, 3).map((r) => r.text).join(" · ");
  return { band, score, factors, whyNow: capitalise(whyNow) };
}

export function compact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${trim(n / 1e9)}B`;
  if (abs >= 1e6) return `${trim(n / 1e6)}M`;
  if (abs >= 1e3) return `${trim(n / 1e3)}K`;
  return `${Math.round(n)}`;
}
const trim = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ""));
const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function monthYear(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
