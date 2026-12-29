import { describe, expect, it } from "vitest";
import type { SlimReport } from "./copilot.ts";
import { basisOf, isHeadline, scanFacts, scanOpener } from "./scan-facts.ts";
import { DEFAULT_SEQUENCES, render, usesCoverage, varsFor } from "./outreach.ts";
import type { ProjectRow } from "./store.ts";

const NOW = new Date("2026-12-29T12:00:00Z");

/** Shaped like the saved Osmosis report: one clean headline, scraped snippets marked unverified. */
function report(over: Partial<SlimReport> = {}): SlimReport {
  return {
    input: "https://osmosis.zone", scannedAt: "2026-12-24T10:19:12Z", project: { name: "Osmosis" },
    triggers: [
      { type: "product_launch", occurredAt: "2026-12-14", note: "BlueChip Creator Pool Is Now Live", url: "https://forum.osmosis.zone/t/4312" },
      { type: "mainnet_launch", occurredAt: "2026-11-09", note: "…g. Install osmosisd Minimum specs and installation…", url: "https://docs.osmosis.zone/" },
    ],
    posture: [{ service: "Smart contract audit", status: "none" }, { service: "Penetration testing", status: "none" }],
    scores: [{ service: "pentest", name: "Penetration testing", final: 8, confidence: "high" }, { service: "sca", name: "Smart contract audit", final: 6, confidence: "med" }],
    briefs: [{
      service: "pentest", name: "Penetration testing", priority: "A", entryAngle: "Penetration testing — Osmosis shipped a new product.", estValueBand: "",
      whyNow: [
        { date: "2026-12-14", text: "BlueChip Creator Pool Is Now Live", sourceUrl: "https://forum.osmosis.zone/t/4312" },
        { date: "2026-11-09", text: "(unverified) …g. Install osmosisd Minimum specs and installation…", sourceUrl: "https://docs.osmosis.zone/" },
        { text: "No existing penetration testing found." },
      ],
      decisionMakers: [], engagePoints: [], qualificationQuestions: ["When was the last independent pentest?", "Is an engagement already booked?"],
    }],
    templates: [], people: [], warnings: [],
    ...over,
  };
}

const project = (over: Partial<ProjectRow> = {}) => ({
  name: "Osmosis", languages: ["Go"], repos: [], audit: null, commits_since_audit: null, category: "Dexs",
  funded: false, funding_usd: null, tvl: null, tvl_change_7d: null, ...over,
}) as unknown as ProjectRow;

describe("isHeadline", () => {
  it("keeps headlines and drops scraped snippets", () => {
    expect(isHeadline("BlueChip Creator Pool Is Now Live")).toBe(true);
    expect(isHeadline("(unverified) Mainnet is live")).toBe(false);
    expect(isHeadline("…g. Install osmosisd Minimum specs")).toBe(false);
    expect(isHeadline("omplexities of building regulated products")).toBe(false);
    expect(isHeadline("Launch")).toBe(false);
  });
});

describe("scanFacts", () => {
  it("picks the newest sourced headline and the best-fit service", () => {
    const f = scanFacts(report(), NOW)!;
    expect(f.whyNow?.sentence).toBe('Saw "BlueChip Creator Pool Is Now Live".');
    expect(f.whyNow?.url).toBe("https://forum.osmosis.zone/t/4312");
    expect(f.service).toBe("penetration test");
    expect(f.questions).toEqual(["When was the last independent pentest?", "Is an engagement already booked?"]);
    expect(f.coverage?.sentence).toMatch(/couldn't find a public audit/);
  });
  it("ignores a scan over 30 days old, and events over 60 days old", () => {
    expect(scanFacts(report(), new Date("2027-02-01T00:00:00Z"))).toBeNull();
    expect(scanFacts(report({ scannedAt: "2027-02-20T00:00:00Z" }), new Date("2027-02-21T00:00:00Z"))?.whyNow).toBeNull();
  });
  it("never opens with an incident, even a clean headline", () => {
    const r = report();
    r.triggers[0].type = "own_incident";
    expect(scanFacts(r, NOW)?.whyNow).toBeNull();
  });
  it("skips halted scans", () => {
    expect(scanFacts(report({ halted: "No website" }), NOW)).toBeNull();
  });
});

describe("drafts with scan facts", () => {
  const founder = DEFAULT_SEQUENCES.find((s) => s.name.startsWith("Founder"))!;
  const sender = { name: "Sam", firm: "Hexens" };

  it("opens with the scan's event instead of the generic line", () => {
    const v = varsFor(project(), null, sender, scanFacts(report(), NOW));
    expect(render(founder.steps[0].body, v)).toContain('Been following Osmosis. Saw "BlueChip Creator Pool Is Now Live". Teams at this point');
    expect(varsFor(project(), null, sender, null).trigger_sentence).toBe("The pace of commits on the repo caught my eye.");
  });
  it("lets a newer launch branch win over an older scan event", () => {
    const p = project({ repos: [{ launchBranches: [{ name: "mainnet-v2", date: "2026-12-20T00:00:00Z" }], releases: [], readmeFlags: [] }] as never });
    expect(scanOpener(p, scanFacts(report(), NOW))).toBeNull();
    expect(varsFor(p, null, sender, scanFacts(report(), NOW)).trigger_sentence).toBe("Saw the mainnet-v2 branch going up.");
  });
  it("leaves the audit-coverage line out of the default sequences", () => {
    expect(DEFAULT_SEQUENCES.some((s) => usesCoverage(s.steps))).toBe(false);
    const b = basisOf(project(), scanFacts(report(), NOW), false);
    expect(b.facts.map((f) => f.text)).toEqual(["BlueChip Creator Pool Is Now Live"]);
    expect(basisOf(project(), scanFacts(report(), NOW), true).facts).toHaveLength(2);
    expect(basisOf(project({ audit: { auditor: "Oak" } as never }), scanFacts(report(), NOW), true).facts).toHaveLength(1);
  });
  it("closes the gap an empty field leaves", () => {
    expect(render("A. {{coverage_sentence}} B.", { coverage_sentence: "" })).toBe("A. B.");
  });
});
