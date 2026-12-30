import { describe, expect, it } from "vitest";
import { safeNext } from "./auth.ts";

describe("safeNext", () => {
  it("keeps paths on this site", () => {
    expect(safeNext("/outreach")).toBe("/outreach");
    expect(safeNext("/?lead=12#x")).toBe("/?lead=12#x");
  });
  it("refuses other sites, however they are spelled", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "\\\\evil.com", "/\t/evil.com", "/%0a/evil.com".replace("%0a", "\n"), "javascript:alert(1)", "", null, undefined, "evil.com"]) {
      expect(safeNext(bad as string)).toBe("/");
    }
  });
});
