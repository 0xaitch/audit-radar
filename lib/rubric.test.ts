import { describe, expect, it } from "vitest";
import { assess, bandOf, type Signals } from "./rubric.ts";

const base: Signals = {
  name: "Acme", category: "Lending", languages: ["Solidity"], tvl: 0, tvlChange7d: null, isFork: false,
  funded: false, fundingUsd: null, hexensClient: false, incumbent: false, website: "https://acme.xyz", twitter: "acme",
  stars: 20, commits30: 40, commits90: 80, devs30: 4, launchBranches: [], recentRelease: null, readmeFlags: [],
  audit: null, commitsSinceAudit: null, contest: null, contacts: 0, hasPoc: false,
};

describe("bandOf", () => {
  it("puts funded mid-size teams in Growth", () => {
    expect(bandOf({ ...base, tvl: 40e6 })).toBe("C");
    expect(bandOf({ ...base, devs30: 8, funded: true })).toBe("C");
  });
  it("treats seed-stage teams with a few devs as Emerging", () => {
    expect(bandOf({ ...base, funded: true })).toBe("B");
  });
  it("keeps the unfunded and tiny on the watchlist", () => {
    expect(bandOf({ ...base, devs30: 1, stars: 3 })).toBe("A");
    expect(bandOf({ ...base, isFork: true, funded: true })).toBe("A");
  });
  it("deprioritises incumbents and very large protocols", () => {
    expect(bandOf({ ...base, tvl: 5e9 })).toBe("E");
    expect(bandOf({ ...base, incumbent: true, tvl: 1e6 })).toBe("E");
  });
  it("routes $500M–$2B and funded infra to Scaling", () => {
    expect(bandOf({ ...base, tvl: 9e8 })).toBe("D");
    expect(bandOf({ ...base, category: "Chain", funded: true })).toBe("D");
  });
  it("marks Hexens clients whatever their size", () => {
    expect(bandOf({ ...base, hexensClient: true, tvl: 5e9 })).toBe("client");
  });
});

describe("assess", () => {
  it("ranks a growth lead with fresh code above a quiet incumbent", () => {
    const hot = assess({ ...base, tvl: 60e6, commits30: 120, commits90: 180, devs30: 9, launchBranches: ["v2"], languages: ["Rust"], contacts: 2 });
    const og = assess({ ...base, tvl: 8e9, commits30: 5, commits90: 20, devs30: 2, audit: { date: "2026-10-01", auditor: "Spearbit" }, commitsSinceAudit: 4 });
    expect(hot.score).toBeGreaterThan(og.score + 30);
    expect(hot.whyNow).toMatch(/v2/);
  });
  it("rewards code written since the last audit", () => {
    const fresh = assess({ ...base, audit: { date: "2025-06-01", auditor: "Cyfrin" }, commitsSinceAudit: 400 }, undefined, new Date("2026-12-24"));
    const code = fresh.factors.find((f) => f.key === "code")!;
    expect(code.points).toBe(20);
    expect(fresh.whyNow).toMatch(/400 commits since its Jun 2025 audit \(Cyfrin\)/);
  });
  it("penalises public contests and very recent audits by others", () => {
    const clean = assess(base, undefined, new Date("2026-12-24"));
    const seen = assess({ ...base, contest: { platform: "Code4rena", date: "2026-12-10" }, audit: { date: "2026-11-20", auditor: "Zellic" }, commitsSinceAudit: 5 }, undefined, new Date("2026-12-24"));
    expect(seen.factors.find((f) => f.key === "penalty")!.points).toBe(-25);
    expect(seen.score).toBeLessThan(clean.score);
  });
  it("keeps scores within 0–100", () => {
    const a = assess({ ...base, contest: { platform: "Sherlock" }, devs30: 0, commits30: 0, commits90: 0, website: null, twitter: null });
    expect(a.score).toBeGreaterThanOrEqual(0);
  });
});
