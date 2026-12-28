/**
 * Public bug bounties and contests from Immunefi and Cantina (both free, no key). A new bounty means
 * a security budget and code about to go live; a live contest means every firm can see the project.
 */

export interface Program {
  platform: "Immunefi" | "Cantina";
  kind: "bounty" | "contest";
  name: string;
  url: string;
  /** GitHub owner, lower case, when the listing names one. */
  github: string | null;
  /** Website host without "www.", when the listing names one. */
  domain: string | null;
  twitter: string | null;
  maxBounty: number | null;
  launchedAt: string | null;   // ISO day
  live: boolean;
}

const UA = { "user-agent": "audit-radar" };

export async function immunefi(): Promise<Program[]> {
  const res = await fetch("https://immunefi.com/public-api/bounties.json", { headers: UA, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Immunefi: ${res.status}`);
  const raw = (await res.json()) as { project: string; slug: string; githubUrl?: string | null; websiteUrl?: string | null; maxBounty?: number | null; launchDate?: string | null; endDate?: string | null; isPaused?: boolean; inviteOnly?: boolean }[];
  return raw.map((b) => ({
    platform: "Immunefi" as const,
    kind: "bounty" as const,
    name: b.project,
    url: `https://immunefi.com/bug-bounty/${b.slug}/`,
    github: githubOwner(b.githubUrl),
    domain: hostOf(b.websiteUrl),
    twitter: null,
    maxBounty: b.maxBounty ?? null,
    launchedAt: b.launchDate?.slice(0, 10) ?? null,
    live: !b.isPaused && !b.inviteOnly && (!b.endDate || Date.parse(b.endDate) > Date.now()),
  }));
}

export async function cantina(): Promise<Program[]> {
  const res = await fetch("https://cantina.xyz/api/v0/opportunities", { headers: UA, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Cantina: ${res.status}`);
  const raw = (await res.json()) as { items: { name: string; url: string; kind: string; status: string; totalRewardPot?: string | null; createdAt?: string; timeframe?: { start?: string | null; end?: string | null }; company?: { name?: string; website?: string | null; github?: string | null; twitter?: string | null } }[] };
  return (raw.items ?? []).map((c) => ({
    platform: "Cantina" as const,
    kind: /bounty/i.test(c.kind) ? ("bounty" as const) : ("contest" as const),
    name: c.company?.name || c.name,
    url: c.url,
    github: c.company?.github ? c.company.github.toLowerCase() : null,
    domain: hostOf(c.company?.website),
    twitter: c.company?.twitter ?? null,
    maxBounty: c.totalRewardPot ? Number(c.totalRewardPot) || null : null,
    launchedAt: (c.timeframe?.start ?? c.createdAt)?.slice(0, 10) ?? null,
    live: c.status === "live" || c.status === "upcoming",
  }));
}

/** "https://github.com/Enzymefinance/protocol" → "enzymefinance". */
export function githubOwner(url?: string | null): string | null {
  const m = url?.match(/github\.com\/([A-Za-z0-9-]+)/i);
  return m ? m[1].toLowerCase() : null;
}

const SHARED_HOSTS = new Set([
  "vercel.app", "netlify.app", "github.io", "gitbook.io", "pages.dev", "webflow.io", "notion.site", "medium.com",
  "substack.com", "mirror.xyz", "carrd.co", "framer.website", "framer.app", "linktr.ee", "herokuapp.com", "web.app", "firebaseapp.com",
]);

/** "https://www.app.example.xyz/path" → "example.xyz" (the last two labels, so app./docs. subdomains match). */
export function hostOf(url?: string | null): string | null {
  if (!url) return null;
  try {
    const h = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
    const parts = h.split(".");
    const last2 = parts.slice(-2).join(".");
    // On shared hosts the subdomain is the project: keep it whole.
    if (SHARED_HOSTS.has(last2) || parts.length <= 2) return h;
    return last2;
  } catch {
    return null;
  }
}
