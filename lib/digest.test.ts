import { describe, expect, it } from "vitest";
import { digestHealth, formatDigest, type DigestData } from "./digest.ts";

const base: DigestData = {
  since: "2026-12-27T05:30:00Z", today: "2026-12-28", leads: [], moreLeads: 0, tasks: [], steps: [],
  run: { finishedAt: "2026-12-28T05:30:00Z", error: null, read: 400, created: 3, scanned: 10, profiles: 120, siteContacts: 20 },
};

describe("formatDigest", () => {
  it("lists changed leads with links, outreach due and next steps", () => {
    const text = formatDigest({
      ...base,
      leads: [{ id: 7, name: "Zama & Co", band: "C", score: 75, whyNow: "", events: ["Launched a $250K bug bounty on Immunefi", "Released v2.0", "third"] }],
      tasks: [
        { projectId: 7, project: "Zama & Co", channel: "email", person: "Rand", due: "2026-12-28", step: 1, steps: 4 },
        { projectId: 9, project: "Acme", channel: "x", person: null, due: "2026-12-26", step: 2, steps: 4 },
      ],
      steps: [{ projectId: 9, project: "Acme", text: "Intro via <Dana>", due: "2026-12-28" }],
    }, "https://radar.example/");
    expect(text).toContain(`<a href="https://radar.example/?lead=7">Zama &amp; Co</a> · Growth · 75`);
    expect(text).toContain("Launched a $250K bug bounty on Immunefi · Released v2.0");
    expect(text).not.toContain("third");
    expect(text).toContain("<b>Outreach due</b> (2, 1 overdue)");
    expect(text).toContain("Email to Rand · step 1/4");
    expect(text).toContain("X · step 2/4 · was due 12-26");
    expect(text).toContain("Intro via &lt;Dana&gt;");
    expect(text).toContain("<i>Run: 400 projects read · 3 new · 10 scanned · 140 contacts checked</i>");
  });
  it("says when nothing changed, and leads with a failed run", () => {
    const text = formatDigest({ ...base, run: { finishedAt: null, error: "DefiLlama timed out", read: 0 } }, null);
    expect(text.split("\n")[2]).toContain("Last collector run failed:</b> DefiLlama timed out");
    expect(text).toContain("No lead changed significantly");
    expect(text).not.toContain("<a href");
  });
  it("stays within Telegram's limit by dropping whole lines", () => {
    const leads = Array.from({ length: 10 }, (_, i) => ({ id: i, name: `Lead ${i}`, band: "B" as const, score: 60, whyNow: "", events: ["x".repeat(390), "y".repeat(390)] }));
    const text = formatDigest({ ...base, leads }, "https://radar.example");
    expect(text.length).toBeLessThanOrEqual(3900);
    expect(text).toContain("cut to fit Telegram");
    expect(text.match(/<a /g)?.length).toBe(text.match(/<\/a>/g)?.length);
  });
});

describe("digestHealth", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  it("is idle before the first digest", () => expect(digestHealth(null, now)).toBe("idle"));
  it("is good within 26 hours of the last send", () => expect(digestHealth({ lastAt: "2026-12-29T11:00:00Z" }, now)).toBe("good"));
  it("is late after a missed day", () => expect(digestHealth({ lastAt: "2026-12-29T09:00:00Z" }, now)).toBe("bad"));
});
