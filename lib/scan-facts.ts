import type { SlimReport } from "./copilot.ts";

/**
 * What a copilot scan adds to an outreach draft: the newest why-now event, the best-fit service,
 * and whether a public audit was found. Only checkable facts get through: a dated event from the
 * last 60 days with a source, not marked unverified, reading like a headline (not a scraped
 * snippet), from a scan at most 30 days old. Nothing here ever claims an issue in their code.
 * Coverage ("no public audit found") is only a lead: scans miss audits, so no default template uses it.
 */

export interface ScanFact { text: string; date?: string; url?: string; label: string }

export interface ScanFacts {
  scannedAt: string;
  whyNow: (ScanFact & { sentence: string }) | null;
  service: string | null;
  coverage: (ScanFact & { sentence: string }) | null;
  questions: string[];
  angle: string | null;
}

export const SCAN_MAX_AGE_DAYS = 30;
export const EVENT_MAX_AGE_DAYS = 60;
const DAY = 86_400_000;

/** Event types fine to open a cold note with. Incidents and regulation need a human touch. */
const OPENERS = new Set(["funding", "testnet_launch", "mainnet_launch", "token_launch", "product_launch", "partnership", "new_security_leader", "security_hiring"]);

/** Copilot service names as they read inside a sentence. */
const SERVICE_PHRASE: Record<string, string> = {
  "smart contract audit": "smart contract audit",
  "blockchain / protocol audit": "protocol audit",
  "zk circuit audit": "ZK circuit audit",
  "wallet / dapp security review": "wallet and dApp security review",
  "penetration testing": "penetration test",
  "red teaming": "red team engagement",
  "on-chain monitoring": "on-chain monitoring setup",
  "bug bounty / contests": "bug bounty program",
  "security advisory / vciso": "security advisory engagement",
};
export const servicePhrase = (name: string) => SERVICE_PHRASE[name.trim().toLowerCase()] ?? name.trim().toLowerCase();

/** A headline, not a scraped page fragment. */
export function isHeadline(text: string): boolean {
  const t = text.trim();
  if (t.length < 6 || t.length > 110) return false;
  if (/^\(unverified\)/i.test(t) || t.includes("…") || t.includes("...")) return false;
  if (/^[a-z]/.test(t)) return false; // starts mid-sentence
  if (/https?:\/\//.test(t)) return false;
  return t.split(/\s+/).length >= 2;
}

export function scanFacts(report: SlimReport | null | undefined, now = new Date()): ScanFacts | null {
  if (!report?.scannedAt || report.halted) return null;
  const scanned = new Date(report.scannedAt);
  if (!(now.getTime() - scanned.getTime() <= SCAN_MAX_AGE_DAYS * DAY)) return null;
  const label = `${dayMonth(report.scannedAt)} scan`;

  // Newest qualifying why-now event across the briefs.
  const typeOf = new Map(report.triggers.map((t) => [(t.note ?? "").trim(), t.type]));
  const events = report.briefs.flatMap((b) => b.whyNow)
    .filter((w) => w.date && w.sourceUrl && isHeadline(w.text))
    .filter((w) => { const age = now.getTime() - new Date(w.date!).getTime(); return age >= -DAY && age <= EVENT_MAX_AGE_DAYS * DAY; })
    .filter((w) => { const type = typeOf.get(w.text.trim()); return !type || OPENERS.has(type); })
    .sort((a, b) => b.date!.localeCompare(a.date!));
  const e = events[0];
  const headline = e?.text.trim().replace(/[.!]+$/, "");
  const whyNow = e ? { text: headline!, date: e.date, url: e.sourceUrl, label, sentence: `Saw "${headline}".` } : null;

  const top = report.scores[0];
  const service = top ? servicePhrase(top.name) : null;

  // Coverage: only the code audit, the one the default sequences pitch.
  const audit = report.posture.find((p) => /^smart contract audit$/i.test(p.service));
  let coverage: ScanFacts["coverage"] = null;
  if (audit?.status === "none") coverage = { text: "No public smart contract audit found", label, sentence: "I couldn't find a public audit for it yet." };
  else if (audit?.status === "stale") coverage = { text: `Last public audit looks stale${audit.lastCoveredAt ? ` (${dayMonth(audit.lastCoveredAt)})` : ""}`, label, sentence: "The last public audit looks older than most of the current code." };

  const best = report.briefs.find((b) => b.name === top?.name) ?? report.briefs[0];
  const questions = (best?.qualificationQuestions ?? []).slice(0, 4);
  return { scannedAt: report.scannedAt, whyNow, service, coverage, questions, angle: best?.entryAngle ?? null };
}

/** The scan's why-now event, unless the tracker saw a launch branch newer than it. */
export function scanOpener(p: { repos: { launchBranches: { date: string }[] }[] }, scan: ScanFacts | null) {
  const w = scan?.whyNow;
  if (!w) return null;
  const branch = p.repos.flatMap((r) => r.launchBranches).map((b) => b.date.slice(0, 10)).sort().at(-1);
  return branch && branch > (w.date ?? "") ? null : w;
}

/** What a sequence's drafts were built from, kept with it so each fact can be checked before sending. */
export interface DraftBasis { scannedAt: string | null; facts: ScanFact[]; questions: string[]; angle: string | null; service?: string | null }

export function basisOf(p: { audit: unknown; repos: { launchBranches: { date: string }[] }[] }, scan: ScanFacts | null, withCoverage = false): DraftBasis {
  const facts: ScanFact[] = [];
  const opener = scanOpener(p, scan);
  if (opener) facts.push({ text: opener.text, date: opener.date, url: opener.url, label: opener.label });
  if (withCoverage && scan?.coverage && !p.audit) facts.push({ text: scan.coverage.text, label: scan.coverage.label });
  return { scannedAt: scan?.scannedAt ?? null, facts, questions: scan?.questions ?? [], angle: scan?.angle ?? null, service: scan?.service ?? null };
}

function dayMonth(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
