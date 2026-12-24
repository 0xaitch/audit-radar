/**
 * Scans through security-gtm-copilot (/api/analyze), tailored to the firm profile, and the slim
 * copy of each report kept here: scores, why-now events, people, briefs and drafts, no page text.
 */

export interface SlimReport {
  input: string;
  scannedAt: string;
  project: { name?: string; domain?: string; website?: string; xHandle?: string; github?: string; telegram?: string };
  profile?: {
    segments: string[]; stage: string; fundingUsd?: number; backed?: boolean; lastFundingAt?: string;
    tvlUsd?: number; codeLoc?: number; languages: string[];
  };
  triggers: { type: string; occurredAt: string; note?: string; url?: string; quote?: string }[];
  posture: { service: string; status: string; lastCoveredAt?: string }[];
  scores: { service: string; name: string; final: number; confidence: string; fit?: { text: string; effect: string }[] }[];
  briefs: {
    service: string; name: string; priority: string; entryAngle: string; estValueBand: string;
    whyNow: { text: string; date?: string; sourceUrl?: string }[];
    decisionMakers: { role: string; name?: string; handle?: string; found: boolean; affiliation?: string; evidence?: string; url?: string }[];
    engagePoints: { kind: string; url: string }[];
    qualificationQuestions: string[];
  }[];
  templates: { service: string; channel: string; subject?: string; body: string }[];
  people: { name?: string; role: string; handle?: string; channel?: string; affiliation?: string; evidence?: string; sourceUrl?: string }[];
  warnings: string[];
  halted?: string;
}

export interface ScanOutcome {
  report: SlimReport;
  topScore: number | null;
}

/** What to give the copilot for a project: its website, else its X handle. */
export function scanInput(p: { website?: string | null; twitter?: string | null }): string | null {
  if (p.website) return p.website;
  if (p.twitter) return `@${p.twitter.replace(/^@/, "")}`;
  return null;
}

export async function scan(input: string, firm: unknown, opts: { timeoutMs?: number } = {}): Promise<ScanOutcome> {
  const base = (process.env.COPILOT_URL ?? "https://security-gtm-copilot.vercel.app").replace(/\/$/, "");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.SCAN_KEY) headers["x-scan-key"] = process.env.SCAN_KEY;
  const res = await fetch(`${base}/api/analyze`, {
    method: "POST",
    headers,
    body: JSON.stringify({ input, firm, stream: false }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 150_000),
  });
  if (res.status === 401) throw new Error("The copilot refused the scan key. Check SCAN_KEY matches in both projects.");
  if (!res.ok) throw new Error(`The copilot returned ${res.status}`);
  const raw = (await res.json()) as Record<string, any>;
  if (raw.error) throw new Error(String(raw.error));
  return slim(input, raw);
}

export function slim(input: string, r: Record<string, any>): ScanOutcome {
  const names = new Map<string, string>((r.rubrik?.services ?? []).map((s: { key: string; name: string }) => [s.key, s.name]));
  const facts = new Map<string, { sourceUrl?: string; quote?: string }>((r.facts ?? []).map((f: any) => [f.id, f]));
  const scores = (r.scores ?? [])
    .map((s: any) => ({ service: s.service, name: names.get(s.service) ?? s.service, final: s.final, confidence: s.confidence, fit: s.fit?.map((f: any) => ({ text: f.text, effect: f.effect })) }))
    .sort((a: any, b: any) => b.final - a.final);
  const report: SlimReport = {
    input,
    scannedAt: new Date().toISOString(),
    project: pick(r.project ?? {}, ["name", "domain", "website", "xHandle", "github", "telegram"]),
    profile: r.profile
      ? {
          segments: r.profile.segments ?? [], stage: r.profile.stage ?? "unknown", fundingUsd: r.profile.fundingUsd,
          backed: r.profile.backed, lastFundingAt: r.profile.lastFundingAt, tvlUsd: r.profile.tvlUsd,
          codeLoc: r.profile.codeLoc, languages: r.profile.languages ?? [],
        }
      : undefined,
    triggers: (r.triggers ?? []).map((t: any) => {
      const f = facts.get(t.factIds?.[0]);
      return { type: t.type, occurredAt: t.occurredAt, note: t.note, url: f?.sourceUrl, quote: f?.quote?.slice(0, 280) };
    }),
    posture: (r.posture ?? []).map((p: any) => ({ service: names.get(p.service) ?? p.service, status: p.status, lastCoveredAt: p.lastCoveredAt })),
    scores,
    briefs: (r.briefs ?? []).map((b: any) => ({
      service: b.service, name: names.get(b.service) ?? b.service, priority: b.priority, entryAngle: b.entryAngle,
      estValueBand: b.estValueBand, whyNow: b.whyNow ?? [], decisionMakers: b.decisionMakers ?? [],
      engagePoints: b.engagePoints ?? [], qualificationQuestions: b.qualificationQuestions ?? [],
    })),
    templates: (r.rubrik?.templates ?? []).map((t: any) => ({ service: names.get(t.service) ?? t.service, channel: t.channel, subject: t.subject, body: t.body })),
    people: (r.profile?.contacts ?? []).map((c: any) => pick(c, ["name", "role", "handle", "channel", "affiliation", "evidence", "sourceUrl"])),
    warnings: r.warnings ?? [],
    halted: r.halted?.reason,
  };
  return { report, topScore: scores[0]?.final ?? null };
}

function pick<T extends Record<string, any>>(o: T, keys: string[]): any {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") out[k] = o[k];
  return out;
}
