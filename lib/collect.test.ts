import { describe, expect, it } from "vitest";
import { diff, findAudit, findContest } from "./collect.ts";
import { render, varsFor } from "./outreach.ts";
import type { ProjectRow } from "./store.ts";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

const prev = {
  id: 1, key: "gh:acme", name: "Acme", band: "B", repos: [{ name: "core", url: "https://github.com/acme/core", stars: 10, pushedAt: day(1), languages: ["Solidity"], commits30: 20, commits90: 50, devs30: 3, launchBranches: [], releases: [], readmeFlags: [], auditFiles: [] }],
  activity: { commits30: 20 }, commits_since_audit: 40, audit: null, contest: null, tvl_change_7d: 0,
} as unknown as ProjectRow;

describe("diff", () => {
  it("flags a new lead on first sighting, but not a watchlist entry", () => {
    expect(diff(undefined, { description: "x" }, "C")[0]).toMatchObject({ title: "New lead · Growth", significant: true });
    expect(diff(undefined, {}, "A")[0]).toMatchObject({ title: "Added to watchlist", significant: false });
  });
  it("notices new launch branches, spikes and re-audit thresholds", () => {
    const next: Partial<ProjectRow> = {
      repos: [{ ...prev.repos[0], launchBranches: [{ name: "v2", date: day(2) }] }],
      activity: { commits30: 90 },
      commits_since_audit: 120,
      audit: { date: "2025-01-01", auditor: "Cyfrin", url: "u", source: "repo", possible: false },
    };
    const titles = diff(prev, next, "C").map((c) => c.title);
    expect(titles).toEqual(expect.arrayContaining(["Moved up to Growth", "New branch v2", "Commit spike: 90 in 30 days", "120 commits since last audit", "Audit found: Cyfrin"]));
  });
  it("stays quiet when nothing changed", () => {
    expect(diff(prev, { repos: prev.repos, activity: prev.activity, commits_since_audit: 40 }, "B")).toEqual([]);
  });
});

describe("audits and contests", () => {
  const index = [
    { norms: ["acme"], auditor: "Cyfrin", kind: "report" as const, date: "2025-05-01", url: "c", title: "" },
    { norms: ["acme"], auditor: "Code4rena", kind: "contest" as const, date: day(10).slice(0, 10), url: "c4", title: "" },
  ];
  it("prefers the latest dated audit", () => {
    const a = findAudit("Acme", "acmeorg", [], { auditLinks: ["https://x.io/acme-2024-02.pdf"] } as never, index);
    expect(a).toMatchObject({ auditor: "Cyfrin", date: "2025-05-01", possible: true });
  });
  it("finds a recent contest", () => {
    expect(findContest("Acme", "acmeorg", index)).toMatchObject({ platform: "Code4rena" });
  });
});

describe("drafts", () => {
  it("fills templates from the lead", () => {
    const p = { ...prev, languages: ["Rust"], category: "Bridge", commits_since_audit: 300, audit: { auditor: "Zellic", date: "2025-03-01" }, repos: [], funded: false } as unknown as ProjectRow;
    const v = varsFor(p, { name: "Dana Kim" } as never, { name: "Sam", firm: "Hexens" });
    expect(render("Hi {{first_name}}, {{trigger_sentence}} We did {{similar}}.", v)).toBe("Hi Dana, Noticed 300 commits since the last audit. We did LayerZero, Socket and Everclear.");
    expect(v.audit_by).toBe(" (Zellic, Mar 2025)");
  });
});
