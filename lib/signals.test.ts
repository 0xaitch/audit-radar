import { describe, expect, it } from "vitest";
import {
  codeSignals, findBounty, findCantinaContest, findExploit, githubContacts, isContractEntry, mergeAuthors, networkInfo, roleFrom,
  siteContacts, trackRepo,
} from "./signals.ts";
import { diff } from "./collect.ts";
import { assess, type Signals } from "./rubric.ts";
import { hostOf, type Program } from "./sources/bounties.ts";
import { networksOf } from "./sources/github.ts";
import { parseChannels } from "./sources/site.ts";
import type { GitHubPerson } from "./sources/github.ts";
import type { Hack } from "./sources/defillama.ts";
import type { ProjectRow, RepoSummary } from "./store.ts";

const iso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const program = (o: Partial<Program>): Program => ({
  platform: "Immunefi", kind: "bounty", name: "Other", url: "https://immunefi.com/bug-bounty/x/", github: null, domain: null,
  twitter: null, maxBounty: 100_000, launchedAt: iso(10), live: true, ...o,
});
const hack = (o: Partial<Hack>): Hack => ({
  date: iso(5), name: "Someone", amount: 1_200_000, technique: "Reentrancy", classification: null, chains: [], llamaId: null, parentId: null, language: null, ...o,
});

describe("bounties and contests", () => {
  const acme = { github_owner: "acme-labs", website: "https://app.acme.xyz", name: "Acme" };
  it("matches by GitHub owner, then website domain", () => {
    expect(findBounty(acme, [program({ github: "acme-labs" })])?.platform).toBe("Immunefi");
    expect(findBounty(acme, [program({ domain: "acme.xyz" })])).not.toBeNull();
    expect(findBounty(acme, [program({ domain: "other.xyz" })])).toBeNull();
  });
  it("ignores paused bounties and short ambiguous names", () => {
    expect(findBounty(acme, [program({ github: "acme-labs", live: false })])).toBeNull();
    expect(findBounty(acme, [program({ name: "Acme" })])).toBeNull(); // "acme" is too short to match by name alone
  });
  it("finds live Cantina contests separately from bounties", () => {
    expect(findCantinaContest(acme, [program({ platform: "Cantina", kind: "contest", github: "acme-labs" })])?.platform).toBe("Cantina");
    expect(findCantinaContest(acme, [program({ github: "acme-labs" })])).toBeNull();
  });
  it("keeps shared hosts whole so unrelated projects don't match", () => {
    expect(hostOf("https://www.app.acme.xyz/x")).toBe("acme.xyz");
    expect(hostOf("https://acme.vercel.app")).toBe("acme.vercel.app");
  });
});

describe("exploits", () => {
  const names = new Map([["11", "Curve DEX"]]);
  it("finds the project's own exploit by DefiLlama id", () => {
    const e = findExploit({ name: "Acme", llama_ids: ["42"], forked_from: [] }, [hack({ llamaId: "42", name: "Acme Lend" })], names);
    expect(e).toMatchObject({ kind: "self", amount: 1_200_000 });
  });
  it("flags a recent exploit of the code it forked, by name or parent", () => {
    const p = { name: "Spiral", llama_ids: ["99"], forked_from: ["Curve DEX"] };
    expect(findExploit(p, [hack({ llamaId: "11", name: "Curve pools" })], names)).toMatchObject({ kind: "fork" });
    expect(findExploit(p, [hack({ parentId: "parent#curve-finance", name: "Legacy pools" })], names)).toMatchObject({ kind: "fork" });
  });
  it("ignores old fork exploits and unrelated ones", () => {
    const p = { name: "Spiral", llama_ids: ["99"], forked_from: ["Curve DEX"] };
    expect(findExploit(p, [hack({ llamaId: "11", date: iso(45) })], names)).toBeNull();
    expect(findExploit(p, [hack({ name: "Unrelated Swap" })], names)).toBeNull();
  });
});

describe("code and deployments", () => {
  it("counts contract code, not tests, mocks or scripts", () => {
    expect(isContractEntry("contracts/Vault.sol", ["Solidity"])).toBe(true);
    expect(isContractEntry("src/v2/", ["Solidity"])).toBe(true);
    expect(isContractEntry("src/v2/", ["TypeScript"])).toBe(false);
    expect(isContractEntry("contracts/mocks/", ["Solidity"])).toBe(false);
    expect(isContractEntry("src/Vault.t.sol", ["Solidity"])).toBe(false);
    expect(isContractEntry("programs/amm/", ["Rust"])).toBe(true);
  });
  it("reads networks from hardhat-deploy, Foundry broadcast and Ignition folders", () => {
    const nets = networksOf([
      { kind: "named", entries: [{ name: "Base", type: "tree" }, { name: "localhost", type: "tree" }, { name: ".chainId", type: "blob" }] },
      { kind: "broadcast", entries: [{ name: "Deploy.s.sol", type: "tree", object: { entries: [{ name: "42161" }, { name: "31337" }] } }] },
      { kind: "ignition", entries: [{ name: "chain-11155111", type: "tree" }] },
    ]);
    expect(nets).toEqual(["base", "chain:42161", "chain:11155111"]);
    expect(networkInfo("chain:42161")).toEqual({ label: "Arbitrum", mainnet: true, known: true });
    expect(networkInfo("chain:11155111")).toEqual({ label: "Sepolia", mainnet: false, known: true });
    expect(networkInfo("base-sepolia")).toEqual({ label: "Base Sepolia", mainnet: false, known: true });
    expect(networkInfo("chiado-906969")).toMatchObject({ label: "Chiado", mainnet: false });
    expect(networkInfo("ethereum-696990")).toMatchObject({ label: "Ethereum", mainnet: true });
    // Folders in deployments/ that aren't networks, and chain ids it can't name, are left out.
    expect(networkInfo("robinhood").known).toBe(false);
    expect(networkInfo("chain:5042").known).toBe(false);
  });
  it("treats the first reading as a baseline, then notices what's new", () => {
    const today = iso(0);
    const r = { codeEntries: ["contracts/Vault.sol", "contracts/test/"], networks: ["chain:1"], languages: ["Solidity"] };
    const first = trackRepo(undefined, r, today);
    expect(first.codeAdded).toEqual([]);
    expect(first.networks).toEqual([{ name: "chain:1", date: null }]);

    const prev = { name: "core", ...first } as RepoSummary;
    const second = trackRepo(prev, { ...r, codeEntries: [...r.codeEntries, "contracts/Router.sol"], networks: ["chain:1", "chain:8453"] }, today);
    expect(second.codeAdded).toEqual([{ name: "contracts/Router.sol", date: today }]);
    expect(second.networks).toEqual([{ name: "chain:1", date: null }, { name: "chain:8453", date: today }]);
    expect(codeSignals([{ ...prev, ...second }])).toEqual({ newCode: ["Router.sol"], newMainnets: ["Base"], newTestnets: [] });
  });
  it("ignores a restructure that moves dozens of files at once", () => {
    const prev = { name: "core", codeEntries: ["contracts/A.sol"], networks: [] } as unknown as RepoSummary;
    const moved = Array.from({ length: 30 }, (_, i) => `src/C${i}.sol`);
    expect(trackRepo(prev, { codeEntries: moved, networks: [], languages: ["Solidity"] }, iso(0)).codeAdded).toEqual([]);
  });
  it("puts new code, deploys, bounties and exploits on the timeline", () => {
    const repo = { name: "core", url: "u", stars: 0, pushedAt: iso(1), languages: ["Solidity"], commits30: 5, commits90: 9, devs30: 2, launchBranches: [], releases: [], readmeFlags: [], auditFiles: [] };
    const before = { ...repo, codeEntries: ["contracts/A.sol"], codeAdded: [], networks: [{ name: "chain:1", date: null }] };
    const prev = { band: "B", repos: [before], activity: {}, bounty: null, exploit: null, contest: null } as unknown as ProjectRow;
    const next: Partial<ProjectRow> = {
      repos: [{ ...before, codeEntries: ["contracts/A.sol", "contracts/B.sol"], codeAdded: [{ name: "contracts/B.sol", date: iso(0) }], networks: [{ name: "chain:1", date: null }, { name: "chain:8453", date: iso(0) }] }],
      activity: {},
      bounty: { platform: "Immunefi", url: "b", maxBounty: 250_000, launchedAt: iso(3) },
      exploit: { kind: "fork", name: "Curve DEX", date: iso(2), amount: 55_000, technique: null },
    };
    const titles = diff(prev, next, "B").map((c) => c.title);
    expect(titles).toEqual(expect.arrayContaining([
      "New contract code: B.sol", "Deploy records for Base", "Launched a $250K bug bounty on Immunefi", "Curve DEX was exploited: this project forks its code",
    ]));
  });
});

describe("timing and reach in the score", () => {
  const base: Signals = {
    name: "Acme", category: "Lending", languages: ["Solidity"], tvl: 0, tvlChange7d: null, isFork: false, funded: true, fundingUsd: null,
    hexensClient: false, incumbent: false, website: "https://acme.xyz", twitter: "acme", stars: 20, commits30: 40, commits90: 80, devs30: 4,
    launchBranches: [], recentRelease: null, readmeFlags: [], audit: null, commitsSinceAudit: null, contest: null, contacts: 0, hasPoc: false,
  };
  const timing = (s: Partial<Signals>) => assess({ ...base, ...s }).factors.find((f) => f.key === "timing")!.points;
  it("adds points for new code, mainnet deploys, a new bounty and exploits", () => {
    expect(timing({})).toBe(0);
    expect(timing({ newCode: ["Vault.sol"] })).toBe(5);
    expect(timing({ newMainnets: ["Base"] })).toBe(6);
    expect(timing({ bounty: { platform: "Immunefi", launchedAt: iso(10) } })).toBe(4);
    expect(timing({ bounty: { platform: "Immunefi", launchedAt: iso(200) } })).toBe(0);
    expect(timing({ exploit: { kind: "self", name: "Acme", date: iso(5) } })).toBe(8);
    expect(timing({ exploit: { kind: "fork", name: "Curve", date: iso(40) } })).toBe(0);
    expect(timing({ newCode: ["a"], newMainnets: ["Base"], exploit: { kind: "self", name: "Acme", date: iso(5) } })).toBe(15);
  });
  it("leads with the exploit in why-now", () => {
    expect(assess({ ...base, exploit: { kind: "self", name: "Acme", date: iso(5), amount: 2e6 } }).whyNow).toMatch(/^Exploited [56] days ago \(\$2M\)/);
  });
  it("counts people fully only when they can be messaged", () => {
    const reach = (s: Partial<Signals>) => assess({ ...base, ...s }).factors.find((f) => f.key === "reach")!.points;
    expect(reach({ contacts: 3, reachable: 0 })).toBe(7);
    expect(reach({ contacts: 3, reachable: 1 })).toBe(9);
  });
});

describe("contact discovery", () => {
  it("reads roles from bios", () => {
    expect(roleFrom("Co-founder & CTO @acme")).toBe("Co-founder & CTO");
    expect(roleFrom("head of engineering at Acme")).toBe("Head of Engineering");
    expect(roleFrom("building things")).toBeNull();
  });
  it("merges authors across repos by login", () => {
    const m = mergeAuthors([
      { authors: [{ login: "a", name: null, email: null, commits: 3 }, { login: null, name: "x", email: "x@y.z", commits: 9 }] },
      { authors: [{ login: "a", name: null, email: "a@acme.xyz", commits: 4 }, { login: "b", name: null, email: null, commits: 5 }] },
    ]);
    expect(m.map((a) => [a.login, a.commits])).toEqual([["a", 7], ["b", 5]]);
    expect(m[0].email).toBe("a@acme.xyz");
  });
  it("builds suggested people with roles, handles and a confidence", () => {
    const profiles = new Map<string, GitHubPerson>([
      ["alice", { login: "alice", name: "Alice", bio: "Co-founder & CTO", company: "@acme-labs", email: null, twitter: "alice_x", website: null, orgs: ["acme-labs"] }],
      ["bob", { login: "bob", name: "Bob", bio: "Solidity dev", company: "@otherfirm", email: "bob@gmail.com", twitter: null, website: null, orgs: [] }],
    ]);
    const found = githubContacts(
      { github_owner: "acme-labs", name: "Acme", website: "https://acme.xyz" },
      [{ login: "alice", name: null, email: "alice@acme.xyz", commits: 30 }, { login: "bob", name: null, email: null, commits: 6 }, { login: "carol", name: null, email: "carol@gmail.com", commits: 4 }],
      profiles);
    expect(found[0]).toMatchObject({ name: "Alice", role: "Co-founder & CTO", x: "alice_x", email: "alice@acme.xyz", confidence: "strong" });
    expect(found[1]).toMatchObject({ role: "Smart contract engineer (otherfirm)", email: "bob@gmail.com", confidence: "weak" });
    const viaBio = githubContacts({ github_owner: "dolomite-exchange", name: "Dolomite", website: null }, [{ login: "corey", name: null, email: null, commits: 9 }],
      new Map([["corey", { login: "corey", name: "Corey", bio: "Co-founder & CTO @dolomite-exchange", company: null, email: null, twitter: null, website: null, orgs: [] }]]));
    expect(viaBio[0]).toMatchObject({ role: "Co-founder & CTO", confidence: "strong" });
    // No profile, and a personal commit email: no email suggested.
    expect(found[2]).toMatchObject({ role: "Core contributor", email: null, confidence: "medium" });
  });
  it("finds team channels on a website, and only real security.txt contacts", () => {
    const html = `<a href="mailto:Partnerships@acme.xyz">bd</a> write to hello@acme.xyz or support@vendor.io
      <a href="mailto:careers@acme.xyz">jobs</a> <a href="https://t.me/acme_announcements">ann</a> <a href="https://t.me/acme_official">tg</a> <a href="https://t.me/share/url?x">share</a> <a href="https://x.com/intent/tweet">t</a> <a href="https://x.com/acme">x</a>`;
    const ch = parseChannels(html, "Contact: mailto:security@acme.xyz\nExpires: 2027-01-01", "acme.xyz");
    expect(ch).toEqual({ emails: ["partnerships@acme.xyz", "hello@acme.xyz"], securityEmails: ["security@acme.xyz"], telegram: ["acme_official"], twitter: "acme" });
    expect(parseChannels("", "<!doctype html><html>Contact: mailto:a@b.co</html>", "acme.xyz").securityEmails).toEqual([]);
    const people = siteContacts({ name: "Acme" }, ch, ["security@acme.xyz", "audit@acme.xyz"]);
    expect(people.map((p) => [p.role, p.email ?? p.telegram])).toEqual([
      ["Security contact", "security@acme.xyz"], ["Security contact", "audit@acme.xyz"],
      ["Partnerships inbox", "partnerships@acme.xyz"], ["Team inbox", "hello@acme.xyz"], ["Project Telegram group", "acme_official"],
    ]);
  });
});
