import { baseName } from "../names.ts";

/**
 * DefiLlama's free protocol list: value locked, category, chains, GitHub orgs and audit links.
 * Sub-protocols (Uniswap V2, V3…) share a GitHub owner, so they're grouped by owner.
 * (Fundraising data moved to DefiLlama's paid API; funding comes from copilot scans instead.)
 */

interface RawProtocol {
  name: string;
  slug: string;
  url?: string;
  twitter?: string | null;
  github?: string[] | null;
  category?: string;
  chains?: string[];
  tvl?: number | null;
  change_7d?: number | null;
  audits?: string | null;
  audit_links?: string[];
  forkedFrom?: string[];
  listedAt?: number;
  parentProtocol?: string;
  description?: string;
}

export interface LlamaProject {
  owner: string;           // GitHub owner, lower case
  name: string;
  slug: string;
  website: string | null;
  twitter: string | null;
  description: string | null;
  category: string | null;
  chains: string[];
  tvl: number;
  tvlChange7d: number | null;
  isFork: boolean;
  auditLinks: string[];
  listedAt: string | null;
}

export async function llamaProjects(): Promise<LlamaProject[]> {
  const res = await fetch("https://api.llama.fi/protocols", { headers: { "user-agent": "audit-radar" } });
  if (!res.ok) throw new Error(`DefiLlama protocols: ${res.status}`);
  return groupByOwner((await res.json()) as RawProtocol[]);
}

export function groupByOwner(list: RawProtocol[]): LlamaProject[] {
  const byOwner = new Map<string, RawProtocol[]>();
  for (const p of list) {
    if (p.category === "CEX") continue; // exchanges' wallets, not their code
    const owner = p.github?.[0]?.trim().toLowerCase();
    if (!owner) continue;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), p]);
  }
  const out: LlamaProject[] = [];
  for (const [owner, ps] of byOwner) {
    ps.sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
    const top = ps[0];
    const tvl = ps.reduce((a, p) => a + (p.tvl ?? 0), 0);
    const weighted = ps.filter((p) => p.change_7d != null && (p.tvl ?? 0) > 0);
    const w = weighted.reduce((a, p) => a + (p.tvl ?? 0), 0);
    out.push({
      owner,
      name: baseName(top.name),
      slug: top.slug,
      website: top.url || null,
      twitter: top.twitter || null,
      description: top.description ?? null,
      category: top.category ?? null,
      chains: [...new Set(ps.flatMap((p) => p.chains ?? []))],
      tvl,
      tvlChange7d: w ? weighted.reduce((a, p) => a + (p.change_7d ?? 0) * (p.tvl ?? 0), 0) / w : null,
      isFork: ps.every((p) => (p.forkedFrom?.length ?? 0) > 0),
      auditLinks: [...new Set(ps.flatMap((p) => p.audit_links ?? []))],
      listedAt: firstListed(ps),
    });
  }
  return out;
}

function firstListed(ps: RawProtocol[]): string | null {
  const ts = ps.map((p) => p.listedAt).filter((t): t is number => !!t);
  return ts.length ? new Date(Math.min(...ts) * 1000).toISOString().slice(0, 10) : null;
}

const AUDITORS: [RegExp, string][] = [
  [/hexens/i, "Hexens"], [/trailofbits|trail-of-bits/i, "Trail of Bits"], [/openzeppelin/i, "OpenZeppelin"],
  [/spearbit/i, "Spearbit"], [/cantina/i, "Cantina"], [/zellic/i, "Zellic"], [/halborn/i, "Halborn"],
  [/certik/i, "CertiK"], [/peckshield/i, "PeckShield"], [/cyfrin/i, "Cyfrin"], [/code4rena|code-423n4/i, "Code4rena"],
  [/sherlock/i, "Sherlock"], [/pashov/i, "Pashov"], [/consensys|diligence/i, "Consensys Diligence"],
  [/chainsecurity/i, "ChainSecurity"], [/sigmaprime/i, "Sigma Prime"], [/ottersec|osec/i, "OtterSec"],
  [/quantstamp/i, "Quantstamp"], [/hacken/i, "Hacken"], [/omniscia/i, "Omniscia"], [/mixbytes/i, "MixBytes"],
  [/dedaub/i, "Dedaub"], [/blocksec/i, "BlockSec"], [/runtimeverification/i, "Runtime Verification"],
  [/veridise/i, "Veridise"], [/ackee/i, "Ackee"], [/guardian/i, "Guardian"], [/oaksecurity|oak-security/i, "Oak Security"],
  [/statemind/i, "Statemind"], [/salus/i, "Salus"], [/hashlock/i, "Hashlock"], [/solidproof/i, "SolidProof"],
];

/** The audit firm a link or file name points to, when it's one we know. */
export function auditorOf(url: string): string | null {
  for (const [re, name] of AUDITORS) if (re.test(url)) return name;
  return null;
}

/** A date in an audit link's path or file name ("…/2025-03-…", "…_Mar2025.pdf"), if there is one. */
export function dateInUrl(url: string): string | null {
  const iso = url.match(/(20\d\d)[-_/.]?(0[1-9]|1[0-2])(?:[-_/.]?(0[1-9]|[12]\d|3[01]))?/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3] ?? "01"}`;
  const m = url.toLowerCase().match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_ ]?(20\d\d)/);
  if (m) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    return `${m[2]}-${String(months.indexOf(m[1]) + 1).padStart(2, "0")}-01`;
  }
  return null;
}
