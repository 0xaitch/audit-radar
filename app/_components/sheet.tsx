"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { BANDS, type Band } from "@/lib/rubric.ts";
import { CRM_LABELS, type CrmStage } from "@/lib/crm.ts";
import { toggleStar } from "../actions.ts";
import { ago, money, monthYear } from "./format.ts";
import { Search, Sort, Star } from "./icons.tsx";
import { Avatar, BandChip, ScoreMeter, StageChip } from "./bits.tsx";
import { LeadPanel } from "./lead-panel.tsx";

export interface LeadRow {
  id: number; name: string; owner: string | null; website: string | null; twitter: string | null;
  category: string | null; chains: number; firstChain: string | null; languages: string[]; tvl: number | null;
  band: Band; score: number; whyNow: string; lastEvent: string | null; lastEventAt: string | null; firstSeen: string;
  audit: { auditor: string | null; date: string | null; possible: boolean } | null; sinceAudit: number | null;
  commits30: number; devs30: number; contest: boolean; funded: boolean;
  crm: CrmStage; nextStep: string | null; nextDue: string | null; poc: string | null; starred: boolean; scanned: boolean;
}
export interface SequenceOption { id: number; name: string; steps: number }

type View = "updates" | "top" | "pipeline" | "clients" | "watchlist";
type Preset = null | "new" | "changed" | "reaudit";
type SortKey = "updated" | "score" | "tvl" | "since" | "name" | "activity";

const VIEWS: { key: View; label: string }[] = [
  { key: "updates", label: "Latest" },
  { key: "top", label: "Top score" },
  { key: "pipeline", label: "Pipeline" },
  { key: "clients", label: "Hexens clients" },
  { key: "watchlist", label: "Watchlist" },
];
const LEAD_BANDS: Band[] = ["B", "C", "D"];
const PAGE = 100;
const WEEK = 7 * 86_400_000;

const inView = (r: LeadRow, v: View) =>
  v === "updates" || v === "top" ? LEAD_BANDS.includes(r.band) && r.crm !== "not_fit" && r.crm !== "lost"
  : v === "pipeline" ? r.crm !== "new" && r.crm !== "not_fit"
  : v === "clients" ? r.band === "client"
  : r.band === "A" || r.band === "E";

const updatedAt = (r: LeadRow) => r.lastEventAt ?? r.firstSeen;

export function LeadsSheet({ rows, dueToday, sequences }: { rows: LeadRow[]; dueToday: number; sequences: SequenceOption[] }) {
  const [view, setView] = useState<View>("updates");
  const [preset, setPreset] = useState<Preset>(null);
  const [q, setQ] = useState("");
  const [band, setBand] = useState<"" | Band>("");
  const [stack, setStack] = useState("");
  const [stage, setStage] = useState<"" | CrmStage>("");
  const [starredOnly, setStarredOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [stars, setStars] = useState<Record<number, boolean>>({});
  const [, start] = useTransition();
  const now = Date.now();

  const counts = useMemo(() => {
    const c: Record<View, number> = { updates: 0, top: 0, pipeline: 0, clients: 0, watchlist: 0 };
    for (const r of rows) for (const v of VIEWS) if (inView(r, v.key)) c[v.key]++;
    return c;
  }, [rows]);

  const tiles = useMemo(() => {
    const leads = rows.filter((r) => LEAD_BANDS.includes(r.band));
    return {
      new: leads.filter((r) => now - Date.parse(r.firstSeen) < WEEK).length,
      changed: leads.filter((r) => r.lastEventAt && now - Date.parse(r.lastEventAt) < WEEK).length,
      reaudit: rows.filter((r) => (LEAD_BANDS.includes(r.band) || r.band === "client") && (r.sinceAudit ?? 0) >= 100).length,
      pipeline: rows.filter((r) => ["contacted", "in_talks", "proposal"].includes(r.crm)).length,
    };
  }, [rows, now]);

  const stacks = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) for (const l of r.languages) m.set(l, (m.get(l) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([l]) => l);
  }, [rows]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let xs = rows.filter((r) => {
      if (preset === "new") { if (!LEAD_BANDS.includes(r.band) || now - Date.parse(r.firstSeen) >= WEEK) return false; }
      else if (preset === "changed") { if (!LEAD_BANDS.includes(r.band) || !r.lastEventAt || now - Date.parse(r.lastEventAt) >= WEEK) return false; }
      else if (preset === "reaudit") { if (!(LEAD_BANDS.includes(r.band) || r.band === "client") || (r.sinceAudit ?? 0) < 100) return false; }
      else if (!inView(r, view)) return false;
      if (band && r.band !== band) return false;
      if (stack && !r.languages.includes(stack)) return false;
      if (stage && r.crm !== stage) return false;
      if (starredOnly && !(stars[r.id] ?? r.starred)) return false;
      if (needle && !`${r.name} ${r.owner ?? ""} ${r.category ?? ""} ${r.poc ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
    const key: SortKey = sort?.key ?? (view === "top" || preset === "reaudit" ? (preset === "reaudit" ? "since" : "score") : "updated");
    const dir = sort?.dir ?? "desc";
    const val = (r: LeadRow): number | string =>
      key === "updated" ? updatedAt(r).slice(0, 13) /* same hour = same run: score decides */ : key === "score" ? r.score : key === "tvl" ? r.tvl ?? -1 : key === "since" ? r.sinceAudit ?? -1 : key === "activity" ? r.commits30 : r.name.toLowerCase();
    xs = xs.sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va === vb) return b.score - a.score; // ties: best lead first, whatever the direction
      const c = va < vb ? -1 : 1;
      return dir === "asc" ? c : -c;
    });
    return xs;
  }, [rows, view, preset, q, band, stack, stage, starredOnly, sort, stars, now]);

  const pickView = (v: View) => { setView(v); setPreset(null); setSort(null); setLimit(PAGE); setOpen(null); };
  const pickPreset = (p: Preset) => { setPreset((cur) => (cur === p ? null : p)); setSort(null); setLimit(PAGE); setOpen(null); };
  const sortBy = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: key === "name" ? "asc" : "desc" }));
  const sortState = (key: SortKey) => {
    const active = sort?.key ?? (view === "top" ? "score" : preset === "reaudit" ? "since" : "updated");
    return active === key ? (sort?.dir ?? "desc") : undefined;
  };
  const Th = ({ k, children, className }: { k?: SortKey; children: React.ReactNode; className?: string }) => {
    const s = k ? sortState(k) : undefined;
    return (
      <th className={className} aria-sort={s ? (s === "asc" ? "ascending" : "descending") : undefined}>
        {k ? <button onClick={() => sortBy(k)}>{children} <Sort dir={s} /></button> : children}
      </th>
    );
  };

  const filtersOn = !!(q || band || stack || stage || starredOnly);
  const shown = list.slice(0, limit);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leads</h1>
          <p>Crypto projects whose code is moving, ranked for Hexens. New and updated projects rise to the top.</p>
        </div>
      </div>

      <div className="tiles">
        <Tile label="New leads" sub="first seen this week" value={tiles.new} on={preset === "new"} onClick={() => pickPreset("new")} />
        <Tile label="Significant updates" sub="in the last 7 days" value={tiles.changed} on={preset === "changed"} onClick={() => pickPreset("changed")} />
        <Tile label="Re-audit due" sub="100+ commits since audit" value={tiles.reaudit} on={preset === "reaudit"} onClick={() => pickPreset("reaudit")} />
        <Tile label="In conversation" sub="contacted, talks, proposal" value={tiles.pipeline} on={false} onClick={() => pickView("pipeline")} />
        <a className="tile" href="/outreach">
          <div className="label">Outreach due</div>
          <div className="value">{dueToday}</div>
          <div className="sub">steps to send today →</div>
        </a>
      </div>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.key} aria-pressed={!preset && view === v.key} onClick={() => pickView(v.key)}>
              {v.label} <span className="n">{counts[v.key]}</span>
            </button>
          ))}
        </div>
        <div className="spacer" />
        <label className="search">
          <Search />
          <span className="sr-only">Search</span>
          <input className="input" placeholder="Search projects, people…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        </label>
        <select className="select" value={band} onChange={(e) => setBand(e.target.value as Band | "")} aria-label="Stage band">
          <option value="">All stages</option>
          {(["C", "B", "D", "client", "E", "A"] as Band[]).map((b) => <option key={b} value={b}>{BANDS[b].label}</option>)}
        </select>
        <select className="select" value={stack} onChange={(e) => setStack(e.target.value)} aria-label="Stack">
          <option value="">Any stack</option>
          {stacks.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="select" value={stage} onChange={(e) => setStage(e.target.value as CrmStage | "")} aria-label="CRM stage">
          <option value="">Any CRM stage</option>
          {Object.entries(CRM_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={starredOnly} onChange={(e) => setStarredOnly(e.target.checked)} /> Starred</label>
        {filtersOn ? <button className="btn ghost sm" onClick={() => { setQ(""); setBand(""); setStack(""); setStage(""); setStarredOnly(false); }}>Clear</button> : null}
      </div>

      <div className="sheet">
        <div className="sheet-scroll">
          <table className="grid">
            <thead>
              <tr>
                <th style={{ width: 30 }}><span className="sr-only">Star</span></th>
                <Th k="updated">Updated</Th>
                <Th k="name">Project</Th>
                <Th k="score">Score</Th>
                <th>Stage</th>
                <th>Latest change</th>
                <th>Stack</th>
                <Th k="since">Last audit</Th>
                <Th k="activity" className="num">30 days</Th>
                <Th k="tvl" className="num">TVL</Th>
                <th>Pipeline</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = open === r.id;
                const starred = stars[r.id] ?? r.starred;
                const fresh = r.lastEventAt && now - Date.parse(r.lastEventAt) < 86_400_000;
                return (
                  <Fragment key={r.id}>
                    <tr
                      className={`row${isOpen ? " open" : ""}${fresh ? " unseen" : ""}`}
                      onClick={() => setOpen(isOpen ? null : r.id)}
                      aria-expanded={isOpen}
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(isOpen ? null : r.id); } }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <button className="star" aria-pressed={starred} aria-label={starred ? "Unstar" : "Star"}
                          onClick={() => { setStars((s) => ({ ...s, [r.id]: !starred })); start(() => toggleStar(r.id, !starred)); }}>
                          <Star filled={starred} />
                        </button>
                      </td>
                      <td><span className={`when${fresh ? " fresh" : ""}`}>{ago(updatedAt(r), now)}</span></td>
                      <td>
                        <div className="cell-project">
                          <Avatar owner={r.owner} name={r.name} />
                          <div style={{ minWidth: 0 }}>
                            <div className="name">{r.name}</div>
                            <div className="meta">{[r.category, r.firstChain && (r.chains > 1 ? `${r.firstChain} +${r.chains - 1}` : r.firstChain)].filter(Boolean).join(" · ") || r.owner}</div>
                          </div>
                        </div>
                      </td>
                      <td><ScoreMeter score={r.score} /></td>
                      <td><BandChip band={r.band} /></td>
                      <td>
                        <div className="change">
                          <span className="what">{r.lastEvent ?? "First seen"}{r.contest ? <span className="tag" style={{ marginLeft: 6 }}>public contest</span> : null}</span>
                          {r.whyNow ? <span className="why" title={r.whyNow}>{r.whyNow}</span> : null}
                        </div>
                      </td>
                      <td title={r.languages.join(", ")}><div className="tags">{r.languages.slice(0, 1).map((l) => <span key={l} className="tag">{l}</span>)}</div></td>
                      <td>
                        <div className="stack2">
                          {r.audit ? (
                            <span className="nowrap" title={r.audit.possible ? "Matched by name in a public report list: check it" : undefined}>
                              {r.audit.auditor ?? "Listed"} <span className="faint">· {r.audit.date ? monthYear(r.audit.date) : "undated"}</span>{r.audit.possible ? <span className="possible"> ?</span> : null}
                            </span>
                          ) : <span className="faint nowrap">No public audit</span>}
                          {r.sinceAudit !== null && r.sinceAudit !== undefined ? (
                            <span className="sub" style={r.sinceAudit >= 100 ? { color: "var(--ink)", fontWeight: 550 } : undefined}>{r.sinceAudit.toLocaleString()} commits since</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="num nowrap">{r.commits30 ? <div className="stack2"><span>{r.commits30.toLocaleString()} commit{r.commits30 === 1 ? "" : "s"}</span><span className="sub">{r.devs30} dev{r.devs30 === 1 ? "" : "s"}</span></div> : <span className="faint">quiet</span>}</td>
                      <td className="num">{money(r.tvl)}</td>
                      <td>
                        <div className="stack2" style={{ gap: 3 }}>
                          <span style={{ display: "flex", gap: 6, alignItems: "center" }}><StageChip stage={r.crm} />{r.poc ? <span className="sub" title="POC">{r.poc}</span> : null}</span>
                          {r.nextStep ? <span className="sub" title={r.nextStep}>{r.nextDue ? `${r.nextDue.slice(5)} · ` : ""}{r.nextStep}</span> : null}
                        </div>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="panel-row">
                        <td colSpan={11}><LeadPanel id={r.id} sequences={sequences} onClose={() => setOpen(null)} /></td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!list.length ? (
          <div className="empty">
            <h3>{rows.length ? "Nothing matches" : "No leads yet"}</h3>
            <p>{rows.length ? "Try another view or clear the filters." : "The collector runs daily. Leads appear here after its first run."}</p>
          </div>
        ) : list.length > limit ? (
          <div className="more-row">
            <button className="btn" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more · {list.length - limit} left</button>
          </div>
        ) : null}
      </div>
    </>
  );
}

function Tile({ label, sub, value, on, onClick }: { label: string; sub: string; value: number; on: boolean; onClick: () => void }) {
  return (
    <button className="tile" aria-pressed={on} onClick={onClick}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="sub">{sub}</div>
    </button>
  );
}
