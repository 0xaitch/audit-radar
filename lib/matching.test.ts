import { describe, expect, it } from "vitest";
import { norm, baseName } from "./names.ts";
import { nameKeys, readmeFlags, LAUNCH_BRANCH } from "./sources/github.ts";
import { dateInUrl, auditorOf, groupByOwner } from "./sources/defillama.ts";
import { isHexensClient, isIncumbent } from "./hexens.ts";

describe("names", () => {
  it("normalises across sources", () => {
    expect(norm("Royco Protocol")).toBe("royco");
    expect(norm("roycoprotocol")).toBe("royco");
    expect(norm("Secured Finance")).toBe("secured");
    expect(norm("1inch")).toBe("1inch");
    expect(baseName("Uniswap V3")).toBe("Uniswap");
    expect(baseName("Aave V2 (Polygon)")).toBe("Aave");
  });
  it("recognises Hexens clients and incumbents", () => {
    expect(isHexensClient("LayerZero")).toBe(true);
    expect(isHexensClient("Royco Protocol")).toBe(true);
    expect(isHexensClient("Acme Lend")).toBe(false);
    expect(isIncumbent("Uniswap")).toBe(true);
  });
});

describe("audit report names", () => {
  it("pulls project names out of report files and contest repos", () => {
    expect(nameKeys("stake-link-v2-report")).toEqual(["stake", "stakelink"]);
    expect(nameKeys("YuzuUSD")).toEqual(["yuzuusd"]);
    expect(nameKeys("fluid-dex-v2")).toEqual(["fluid", "fluiddex"]);
  });
  it("reads dates and auditors from links", () => {
    expect(dateInUrl("https://x.io/audits/2025-03-12-acme.pdf")).toBe("2025-03-12");
    expect(dateInUrl("https://x.io/Acme_Mar2024.pdf")).toBe("2024-03-01");
    expect(auditorOf("https://github.com/Hexens/Smart-Contract-Review-Public-Reports/blob/main/x.pdf")).toBe("Hexens");
    expect(auditorOf("https://docs.acme.xyz/audits")).toBe(null);
  });
});

describe("repo signals", () => {
  it("spots launch branches", () => {
    for (const b of ["v2", "feat/v3-vaults", "mainnet-deploy", "launch", "audit-fixes", "V2_Upgrade", "e00.2/baseline-audit", "pre-audit"]) expect(LAUNCH_BRANCH.test(b)).toBe(true);
    for (const b of ["main", "fix-typo", "dev", "v1", "release/4.1.1", "prod", "dependabot/go_modules/x/v2-2.9.0", "release-please--branches--master", "feat/solariskit-wagmi-v3", "juicer-release-cleanup", "codex/remove-migrated-adapter-audit-reports"]) expect(LAUNCH_BRANCH.test(b)).toBe(false);
  });
  it("reads README stage words", () => {
    expect(readmeFlags("Live on testnet. This code is unaudited.")).toEqual(["testnet", "unaudited"]);
    expect(readmeFlags("Mainnet launching soon")).toEqual(["mainnet", "coming soon"]);
  });
});

describe("DefiLlama grouping", () => {
  it("groups sub-protocols by GitHub owner and sums TVL", () => {
    const g = groupByOwner([
      { name: "Acme V2", slug: "acme-v2", github: ["AcmeOrg"], tvl: 10, chains: ["Ethereum"], forkedFrom: [] },
      { name: "Acme V3", slug: "acme-v3", github: ["acmeorg"], tvl: 30, chains: ["Base"], listedAt: 1700000000 },
      { name: "NoCode", slug: "nocode", tvl: 99 },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ owner: "acmeorg", name: "Acme", tvl: 40, chains: ["Base", "Ethereum"], isFork: false });
  });
});

import { isFeatureRelease } from "./scoring.ts";
describe("releases", () => {
  it("counts feature releases, not patches", () => {
    for (const t of ["v33.0.0", "4.3.0-rc1", "v2.0", "1.1.0"]) expect(isFeatureRelease(t)).toBe(true);
    for (const t of ["v57.0.2", "fhevm-sdk-0.14.10", "v8.0.0-test", "nightly"]) expect(isFeatureRelease(t)).toBe(false);
  });
});
