"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BANDS, type Band } from "@/lib/rubric.ts";
import type { CrmStage } from "@/lib/crm.ts";
import type { Channel } from "@/lib/store.ts";
import { toggleStar } from "../actions.ts";
import { money } from "./format.ts";
import { Search, Star } from "./icons.tsx";
import { Avatar, BandDot, ColumnResizer, ScoreRing, StageChip, restoreColumnWidths } from "./bits.tsx";
import { LeadPanel } from "./lead-panel.tsx";

export interface LeadRow {
  id: number; name: string; owner: string | null; website: string | null; twitter: string | null;
  category: string | null; chains: number; firstChain: string | null; languages: string[]; tvl: number | null;
  band: Band; score: number; whyNow: string; lastEvent: string | null; lastEventAt: string | null; firstSeen: string;
  audit: { auditor: string | null; date: string | null; possible: boolean } | null; sinceAudit: number | null;
  commits30: number; devs30: number; contest: boolean; funded: boolean;
  crm: CrmStage; nextStep: string | null; nextDue: string | null; poc: string | null; starred: boolean; scanned: boolean;
}
export interface SequenceOption { id: number; name: string; steps: number; plan: { day: number; channel: Channel }[]; coverage?: boolean }

type Queue = "leads" | "changed" | "reaudit" | "pipeline" | "starred" | "clients" | "watchlist";
type SortKey = "score" | "updated" | "since" | "tvl" | "activity" | "name";

const LEAD_BANDS: Band[] = ["B", "C", "D"];
const WEEK = 7 * 86_400_000;
const PAGE = 150;
const SEEN_KEY = "ar_seen_v1";

const QUEUES: { key: Queue; label: string; sort: SortKey; hint: string }[] = [
  { key: "leads", label: "Leads", sort: "score", hint: "Growth, emerging and scaling projects, best first" },
  { key: "changed", label: "Changed", sort: "updated", hint: "A significant update in the last 7 days" },
  { key: "reaudit", label: "Re-audit due", sort: "since", hint: "100+ commits since their last public audit" },
  { key: "pipeline", label: "Pipeline", sort: "updated", hint: "Leads you're working" },
  { key: "starred", label: "Starred", sort: "score", hint: "Leads you starred" },
  { key: "clients", label: "Hexens clients", sort: "since", hint: "Already audited by Hexens" },
  { key: "watchlist", label: "Watchlist", sort: "score", hint: "Too early or incumbents: watched, not ranked" },
];
const SORTS: { key: SortKey; label: string }[] = [
  { key: "score", label: "Best score" },
  { key: "updated", label: "Recently changed" },
  { key: "since", label: "Most code since audit" },
  { key: "activity", label: "Most active (30d)" },
  { key: "tvl", label: "Highest TVL" },
  { key: "name", label: "Name A–Z" },
];

const updatedAt = (r: LeadRow) => r.lastEventAt ?? r.firstSeen;
/** A real change after the lead was first found (not the "new lead" event itself). */
const changedRecently = (r: LeadRow, now: number) =>
  !!r.lastEventAt && now - Date.parse(r.lastEventAt) < WEEK && Date.parse(r.lastEventAt) - Date.parse(r.firstSeen) > 2 * 3_600_000;

function inQueue(r: LeadRow, q: Queue, starred: boolean, now: number): boolean {
  const live = r.crm !== "not_fit" && r.crm !== "lost";
  switch (q) {
    case "leads": return LEAD_BANDS.includes(r.band) && live;
    case "changed": return (LEAD_BANDS.includes(r.band) || r.band === "client") && live && changedRecently(r, now);
    case "reaudit": return (LEAD_BANDS.includes(r.band) || r.band === "client") && live && (r.sinceAudit ?? 0) >= 100;
    case "pipeline": return r.crm !== "new" && r.crm !== "not_fit";
    case "starred": return starred;
    case "clients": return r.band === "client";
    case "watchlist": return r.band === "A" || r.band === "E";
  }
}

const NO_AUDIT = "__none";

export function LeadsInbox({ rows, sequences }: { rows: LeadRow[]; sequences: SequenceOption[] }) {
  const [queue, setQueue] = useState<Queue>("leads");
  const [sort, setSort] = useState<SortKey | null>(null);
  const [q, setQ] = useState("");
  const [stack, setStack] = useState("");
  const [auditor, setAuditor] = useState(""); // "" any · NONE no public audit · else the last auditor
  const [band, setBand] = useState<"" | Band>("");
  const [selected, setSelected] = useState<number | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [stars, setStars] = useState<Record<number, boolean>>({});
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [seen, setSeen] = useState<{ base: number; ids: Record<number, number> } | null>(null);
  const [, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [now] = useState(() => Date.now());

  const isStarred = useCallback((r: LeadRow) => stars[r.id] ?? r.starred, [stars]);

  // "Unread" like an inbox: anything updated since you last opened it. The first visit sets the baseline.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      if (raw) setSeen(JSON.parse(raw));
      else {
        const fresh = { base: Date.now(), ids: {} };
        localStorage.setItem(SEEN_KEY, JSON.stringify(fresh));
        setSeen(fresh);
      }
    } catch { setSeen({ base: Date.now(), ids: {} }); }
  }, []);
  const unread = (r: LeadRow) => !!seen && Date.parse(updatedAt(r)) > Math.max(seen.base, seen.ids[r.id] ?? 0);
  const markSeen = useCallback((id: number) => {
    setSeen((s) => {
      if (!s) return s;
      const next = { ...s, ids: { ...s.ids, [id]: Date.now() } };
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);

  const visible = useMemo(() => rows.filter((r) => !hidden.has(r.id)), [rows, hidden]);

  const counts = useMemo(() => {
    const c = {} as Record<Queue, number>;
    for (const x of QUEUES) c[x.key] = 0;
    for (const r of visible) for (const x of QUEUES) if (inQueue(r, x.key, isStarred(r), now)) c[x.key]++;
    return c;
  }, [visible, isStarred, now]);

  const stacks = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of visible) for (const l of r.languages) m.set(l, (m.get(l) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([l]) => l);
  }, [visible]);

  // Last auditors of the leads in this queue, most common first.
  const auditors = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of visible) if (r.audit?.auditor && inQueue(r, queue, isStarred(r), now)) m.set(r.audit.auditor, (m.get(r.audit.auditor) ?? 0) + 1);
    if (auditor && auditor !== NO_AUDIT && !m.has(auditor)) m.set(auditor, 0); // keep the current pick listed
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([a, n]) => ({ a, n }));
  }, [visible, queue, isStarred, now, auditor]);

  const activeSort: SortKey = sort ?? QUEUES.find((x) => x.key === queue)!.sort;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const xs = visible.filter((r) => {
      if (!inQueue(r, queue, isStarred(r), now)) return false;
      if (stack && !r.languages.includes(stack)) return false;
      if (auditor === NO_AUDIT ? !!r.audit : auditor && r.audit?.auditor !== auditor) return false;
      if (band && r.band !== band) return false;
      if (needle && !`${r.name} ${r.owner ?? ""} ${r.category ?? ""} ${r.poc ?? ""} ${r.languages.join(" ")} ${r.audit?.auditor ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
    const val = (r: LeadRow): number | string =>
      activeSort === "updated" ? updatedAt(r).slice(0, 13) // same hour = same collector run: score decides
      : activeSort === "score" ? r.score
      : activeSort === "since" ? r.sinceAudit ?? -1
      : activeSort === "tvl" ? r.tvl ?? -1
      : activeSort === "activity" ? r.commits30
      : r.name.toLowerCase();
    const asc = activeSort === "name";
    return xs.sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va === vb) return b.score - a.score;
      return (va < vb ? -1 : 1) * (asc ? 1 : -1);
    });
  }, [visible, queue, stack, auditor, band, q, activeSort, isStarred, now]);

  const shown = list.slice(0, limit);

  // Keep a lead selected on wide screens so the right side is never empty.
  useEffect(() => {
    if (selected !== null && list.some((r) => r.id === selected)) return;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 981px)").matches) setSelected(list[0]?.id ?? null);
    else setSelected(null);
  }, [list, selected]);

  useEffect(() => { if (selected !== null) markSeen(selected); }, [selected, markSeen]);

  const select = (id: number) => { setSelected(id); setMobileOpen(true); };

  // ?lead=<id> (links in the Telegram digest) opens that lead, in whichever queue holds it.
  // Read once on first load, so re-running the effect (React does in development) gives the same answer.
  const [deepLink] = useState(() => (typeof window === "undefined" ? 0 : Number(new URLSearchParams(window.location.search).get("lead")) || 0));
  useEffect(() => {
    const id = deepLink;
    const row = id ? rows.find((r) => r.id === id) : undefined;
    if (!row) return;
    setQueue(row.band === "client" ? "clients" : row.band === "A" || row.band === "E" ? "watchlist" : "leads");
    setQ(""); setStack(""); setAuditor(""); setBand("");
    setSelected(id); setMobileOpen(true);
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const move = useCallback((d: 1 | -1) => {
    if (!shown.length) return;
    const i = shown.findIndex((r) => r.id === selected);
    const next = shown[Math.min(shown.length - 1, Math.max(0, i + d))];
    if (!next) return;
    setSelected(next.id);
    listRef.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
  }, [shown, selected]);

  const star = useCallback((r: LeadRow) => {
    const v = !(stars[r.id] ?? r.starred);
    setStars((s) => ({ ...s, [r.id]: v }));
    start(() => toggleStar(r.id, v));
  }, [stars]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, button, a, [contenteditable]") && !t.closest(".item") || e.metaKey || e.ctrlKey || e.altKey) {
        if (e.key === "Escape" && t === searchRef.current) { setQ(""); searchRef.current?.blur(); }
        return;
      }
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "s") { const r = rows.find((x) => x.id === selected); if (r) star(r); }
      else if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [move, star, rows, selected]);

  const inboxRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (inboxRef.current) restoreColumnWidths(inboxRef.current); }, []);

  const pickQueue = (k: Queue) => { setQueue(k); setSort(null); setLimit(PAGE); listRef.current?.scrollTo({ top: 0 }); };
  const current = rows.find((r) => r.id === selected) ?? null;
  const filtersOn = !!(q || stack || auditor || band);

  return (
    <div ref={inboxRef} className={`inbox${mobileOpen && current ? " show-detail" : ""}`}>
      <section className="inbox-list" aria-label="Leads">
        <div className="queues" role="tablist" aria-label="Queues">
          {QUEUES.map((x) => (
            <button key={x.key} role="tab" aria-selected={queue === x.key} title={x.hint} onClick={() => pickQueue(x.key)}>
              {x.label}<span className="n">{counts[x.key]}</span>
            </button>
          ))}
        </div>
        <div className="list-tools">
          <label className="search">
            <Search size={14} />
            <span className="sr-only">Search</span>
            <input ref={searchRef} className="input" placeholder="Search name, person, stack, auditor" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
            <kbd>/</kbd>
          </label>
        </div>
        <div className="list-tools sub">
          <select className="select bare" value={activeSort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select className="select bare" value={stack} onChange={(e) => setStack(e.target.value)} aria-label="Stack">
            <option value="">Any stack</option>
            {stacks.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="select bare" value={auditor} onChange={(e) => { setAuditor(e.target.value); if (e.target.value && e.target.value !== NO_AUDIT && !sort) setSort("since"); }} aria-label="Last audited by" title="Last public audit by">
            <option value="">Any auditor</option>
            <option value={NO_AUDIT}>No public audit</option>
            {auditors.map(({ a, n }) => <option key={a} value={a}>{a} · {n}</option>)}
          </select>
          <select className="select bare" value={band} onChange={(e) => setBand(e.target.value as Band | "")} aria-label="Stage">
            <option value="">Any stage</option>
            {(["C", "B", "D", "client", "E", "A"] as Band[]).map((b) => <option key={b} value={b}>{BANDS[b].label}</option>)}
          </select>
          <span className="spacer" />
          {filtersOn ? <button className="btn ghost sm" onClick={() => { setQ(""); setStack(""); setAuditor(""); setBand(""); }}>Clear</button> : <span className="count-label">{list.length}</span>}
        </div>

        <div className="items" ref={listRef}>
          {shown.map((r) => {
            const on = r.id === selected;
            const st = isStarred(r);
            return (
              <div
                key={r.id}
                data-id={r.id}
                className={`item${on ? " on" : ""}`}
                role="button"
                tabIndex={0}
                aria-current={on || undefined}
                onClick={() => select(r.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(r.id); } }}
              >
                <Avatar owner={r.owner} name={r.name} size={30} />
                <div className="body">
                  <div className="line1">
                    {unread(r) ? <span className="unread" aria-label="Updated since you last looked" /> : null}
                    <span className="name">{r.name}</span>
                    <BandDot band={r.band} />
                    {st ? <span className="starred" aria-label="Starred"><Star filled size={12} /></span> : null}
                  </div>
                  <div className="why">{r.whyNow || <span className="faint">{r.lastEvent ?? "No strong trigger yet"}</span>}</div>
                  <div className="meta">
                    {r.languages[0] ? <span>{r.languages[0]}</span> : null}
                    {r.tvl ? <span>{money(r.tvl)} TVL</span> : null}
                    {r.commits30 ? <span>{r.commits30.toLocaleString()} commits/30d</span> : <span>quiet</span>}
                    {r.contest ? <span className="warn-text">contest live</span> : null}
                  </div>
                  {r.crm !== "new" || r.poc ? (
                    <div className="crm">
                      {r.crm !== "new" ? <StageChip stage={r.crm} /> : null}
                      {r.poc ? <span className="faint">POC {r.poc}</span> : null}
                      {r.nextStep ? <span className="faint ell">{r.nextDue ? `${r.nextDue.slice(5)} · ` : ""}{r.nextStep}</span> : null}
                    </div>
                  ) : null}
                </div>
                <ScoreRing score={r.score} />
              </div>
            );
          })}
          {!list.length ? (
            <div className="empty">
              <h3>{rows.length ? "Nothing here" : "No leads yet"}</h3>
              <p>{rows.length ? (filtersOn ? "Nothing matches these filters." : QUEUES.find((x) => x.key === queue)!.hint + ": none right now.") : "The collector runs daily. Leads appear here after its first run."}</p>
            </div>
          ) : list.length > limit ? (
            <div className="more-row"><button className="btn sm" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more</button></div>
          ) : null}
        </div>
        <div className="keys" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> move <kbd>s</kbd> star <kbd>/</kbd> search</div>
        <ColumnResizer name="--list-w" edge="right" label="Resize the lead list" />
      </section>

      <section className="inbox-detail" aria-label="Lead detail">
        {current ? (
          <LeadPanel
            key={current.id}
            id={current.id}
            sequences={sequences}
            starred={isStarred(current)}
            onStar={() => star(current)}
            onBack={() => setMobileOpen(false)}
            onClose={() => { setHidden((h) => new Set(h).add(current.id)); move(1); }}
          />
        ) : (
          <div className="detail-empty">
            <h3>{rows.length ? "Pick a lead" : "Waiting for the first run"}</h3>
            <p>{rows.length ? "Its signals, people, scan report and pipeline open here." : "Leads appear after the daily collector runs."}</p>
          </div>
        )}
      </section>
    </div>
  );
}
