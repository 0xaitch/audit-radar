import { describe, expect, it } from "vitest";
import { DEFAULT_SEQUENCES, draftFor, render, toDm, type TemplateVars } from "./outreach.ts";

const vars: TemplateVars = {
  first_name: "Dana", project: "Osmosis DEX", stack: "Go/Rust", firm: "Hexens", sender: "Sam",
  since_audit: "344", audit_by: " (Cantina, Nov 2026)", milestone: "mainnet", similar: "1inch and Valantis",
  trigger_sentence: "Saw the v33.0.0 release.", tvl: "$4.7M",
};
const founder = DEFAULT_SEQUENCES.find((s) => s.name.startsWith("Founder"))!;
const reaudit = DEFAULT_SEQUENCES.find((s) => s.name.startsWith("Re-audit"))!;

describe("toDm", () => {
  const email = "Hi Dana,\n\nBeen following Osmosis DEX. Saw the v33.0.0 release. Teams at this point usually want a review that covers the new code before it reaches users.\n\nHexens has reviewed 1inch and Valantis, mostly Go/Rust. A focused review usually takes 2–4 weeks.\n\nWorth a 20-minute call to scope it?\n\nSam";

  it("drops the greeting line and sign-off, keeps the point and the ask", () => {
    const dm = toDm(email, "Dana", "Sam");
    expect(dm.startsWith("Hi Dana, been following Osmosis DEX.")).toBe(true);
    expect(dm.endsWith("Worth a 20-minute call to scope it?")).toBe(true);
    expect(dm).not.toMatch(/\n/);
    expect(dm).not.toMatch(/Sam$/);
    expect(dm.length).toBeLessThanOrEqual(280);
    expect(dm.length).toBeLessThan(email.length);
  });

  it("drops common sign-offs and keeps proper nouns capitalised", () => {
    const dm = toDm("Hello Dana,\n\nOsmosis DEX shipped a lot this month. Could we help with a review?\n\nBest,\nSam", "Dana", "Sam");
    expect(dm).toBe("Hi Dana, Osmosis DEX shipped a lot this month. Could we help with a review?");
  });

  it("keeps a short email without a question whole", () => {
    expect(toDm("Hi Dana,\n\nI'll stop here. Reply any time.\n\nSam", "Dana", "Sam")).toBe("Hi Dana, I'll stop here. Reply any time.");
  });

  it("caps a very long email near the DM limit", () => {
    const long = `Hi Dana,\n\n${"This sentence is padding for a long email body. ".repeat(20)}\n\nSam`;
    expect(toDm(long, "Dana", "Sam").length).toBeLessThanOrEqual(320);
  });
});

describe("draftFor", () => {
  it("uses the hand-written DM when a built-in email step goes out on X or Telegram", () => {
    const step = founder.steps[0];
    expect(step.channel).toBe("email");
    const x = draftFor(step, "x", vars);
    expect(x).toBe(render(step.dm!, vars));
    expect(x.length).toBeLessThan(280);
    expect(draftFor(step, "telegram", vars)).toBe(x);
  });

  it("keeps the email text when the step stays on email", () => {
    expect(draftFor(founder.steps[0], "email", vars)).toBe(render(founder.steps[0].body, vars));
  });

  it("falls back to the shortener when the email was edited", () => {
    const edited = { ...founder.steps[0], body: `${founder.steps[0].body}\n\nP.S. We're in Denver next month.`, dm: undefined };
    const dm = draftFor(edited, "x", vars);
    expect(dm.startsWith("Hi Dana, ")).toBe(true);
    expect(dm).not.toContain("\n");
  });

  it("gives every built-in email step a DM version", () => {
    for (const s of [...founder.steps, ...reaudit.steps]) if (s.channel === "email") expect(s.dm, s.body.slice(0, 40)).toBeTruthy();
  });

  it("leaves DM steps alone on any platform", () => {
    expect(draftFor(founder.steps[1], "telegram", vars)).toBe(render(founder.steps[1].body, vars));
  });
});
