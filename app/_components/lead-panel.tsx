"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type { ContactRow, ProjectDetail, ReportRow } from "@/lib/store.ts";
import type { SlimReport } from "@/lib/copilot.ts";
import { CRM_LABELS, CRM_STAGES, type CrmStage } from "@/lib/crm.ts";
import { BANDS } from "@/lib/rubric.ts";
import { codeSignals, networkInfo } from "@/lib/signals.ts";
import { basisOf, scanFacts } from "@/lib/scan-facts.ts";
import { BasisNote } from "./outreach.tsx";
import { CHANNEL_LABELS } from "@/lib/channels.ts";
import type { Channel } from "@/lib/store.ts";
import {
  addNote, deleteContact, getLead, hideLead, runScan, saveContact, saveNotes, setNextStep, setPoc, setStage,
  startSequence, stopSequence, updateLinks,
} from "../actions.ts";
import { ago, money, monthYear, shortDate, today } from "./format.ts";
import { Avatar, BandDot, ColumnResizer, ScoreRing } from "./bits.tsx";
import { ChannelIcon, Chevron, Copy, External, Eye, GitHub, Globe, Mail, Plus, Scan, Star, Telegram, Trash, XLogo } from "./icons.tsx";
import { toast } from "./toast.tsx";
import type { SequenceOption } from "./inbox.tsx";

const COPILOT = "https://security-gtm-copilot.vercel.app";
type Tab = "overview" | "timeline" | "people" | "report";

export function LeadPanel({ id, sequences, onClose, starred, onStar, onBack }: {
  id: number; sequences: SequenceOption[]; onClose: () => void; starred: boolean; onStar: () => void; onBack: () => void;
}) {
  const [d, setD] = useState<ProjectDetail | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [scanning, setScanning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const x = await getLead(id);
      if (!x) { setFailed(true); return; }
      setD(x);
    } catch {
      setFailed(true);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      await load();
      if (ok) toast(ok);
    } catch (e) {
      toast((e as Error).message || "Something went wrong", true);
    }
  }, [load]);

  if (failed) return <div className="panel"><div className="empty">Couldn't load this lead. <button className="btn sm" onClick={() => { setFailed(false); void load(); }}>Retry</button></div></div>;
  if (!d) return <div className="panel"><div className="empty"><span className="spinner" /></div></div>;

  const p = d.project;
  const scanTarget = p.website ?? (p.twitter ? `@${p.twitter}` : null);
  const doScan = async () => {
    setScanning(true);
    try {
      const r = await runScan(p.id);
      if (r.ok) { toast(r.topScore ? `Scan done · top service ${r.topScore}/10` : "Scan done"); setTab("report"); }
      else toast(r.error, true);
      await load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-main">
        <div className="panel-head">
          <button className="btn ghost sm back" onClick={onBack} aria-label="Back to the list"><Chevron dir="left" /> Leads</button>
          <div className="title-row">
            <Avatar owner={p.github_owner} name={p.name} size={44} />
            <div className="title">
              <h2>{p.name}</h2>
              <div className="sub-row">
                <BandDot band={p.band} />
                {p.category ? <span>{p.category}</span> : null}
                {p.chains.length ? <span>{p.chains.slice(0, 3).join(", ")}{p.chains.length > 3 ? ` +${p.chains.length - 3}` : ""}</span> : null}
              </div>
            </div>
            <ScoreRing score={p.score} size={52} />
          </div>
          <div className="actions">
            <button className="btn accent" onClick={doScan} disabled={scanning || !scanTarget} title={scanTarget ? `Scan ${scanTarget} with the copilot` : "Add a website or X account first"}>
              {scanning ? <><span className="spinner" /> Scanning…</> : <><Scan /> {d.reports.length ? "Rescan" : "Scan with copilot"}</>}
            </button>
            {scanTarget ? <a className="btn" href={`${COPILOT}/?q=${encodeURIComponent(scanTarget)}`} target="_blank" rel="noreferrer" title="Open the full report in the copilot">Copilot <External /></a> : null}
            <button className={`btn icon${starred ? " starred" : ""}`} onClick={onStar} aria-pressed={starred} title={starred ? "Unstar (s)" : "Star (s)"} aria-label="Star"><Star filled={starred} size={15} /></button>
            <button className="btn icon" title="Hide this lead" aria-label="Hide" onClick={() => act(async () => { await hideLead(p.id); onClose(); }, "Hidden")}><Eye /></button>
            <span className="spacer" />
            <div className="links">
              {p.website ? <a href={p.website} target="_blank" rel="noreferrer"><Globe size={13} /> {host(p.website)}</a> : null}
              {p.twitter ? <a href={`https://x.com/${p.twitter}`} target="_blank" rel="noreferrer"><XLogo /> {p.twitter}</a> : null}
              {p.github_owner ? <a href={`https://github.com/${p.github_owner}`} target="_blank" rel="noreferrer"><GitHub size={13} /> {p.github_owner}</a> : null}
              {p.llama_slug ? <a href={`https://defillama.com/protocol/${p.llama_slug}`} target="_blank" rel="noreferrer">DefiLlama <External /></a> : null}
              <button className="linkish" onClick={() => setEditing((v) => !v)}>{editing ? "Close" : "Edit"}</button>
            </div>
          </div>
        </div>
        {scanning ? <div style={{ padding: "0 22px 12px" }}><div className="callout info">Scanning {scanTarget}. This usually takes 10–60 seconds. The report opens when it's ready.</div></div> : null}
        {editing ? <EditLinks d={d} onSave={(w, t, n) => act(async () => { await updateLinks(p.id, w, t, n); setEditing(false); }, "Saved")} /> : null}

        <div className="tabs" role="tablist">
          <TabBtn on={tab === "overview"} onClick={() => setTab("overview")}>Overview</TabBtn>
          <TabBtn on={tab === "timeline"} onClick={() => setTab("timeline")}>Timeline <span className="n">{d.events.length + d.activity.length}</span></TabBtn>
          <TabBtn on={tab === "people"} onClick={() => setTab("people")}>People <span className="n">{d.contacts.length}</span></TabBtn>
          <TabBtn on={tab === "report"} onClick={() => setTab("report")}>Report <span className="n">{d.reports.length}</span></TabBtn>
        </div>
        <div className="tab-body">
          {tab === "overview" ? <Overview d={d} /> : null}
          {tab === "timeline" ? <Timeline d={d} onNote={(t) => act(() => addNote(p.id, t), "Note added")} /> : null}
          {tab === "people" ? <People d={d} act={act} /> : null}
          {tab === "report" ? <Report reports={d.reports} onScan={doScan} scanning={scanning} canScan={!!scanTarget} /> : null}
        </div>
      </div>
      <Pipeline d={d} sequences={sequences} act={act} />
    </div>
  );
}

function TabBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button role="tab" aria-selected={on} onClick={onClick}>{children}</button>;
}

/* ---------------------------------------------------------------- overview */

function Overview({ d }: { d: ProjectDetail }) {
  const p = d.project;
  const branches = p.repos.flatMap((r) => r.launchBranches.map((b) => ({ ...b, repo: r.name, url: `${r.url}/tree/${encodeURIComponent(b.name)}` }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const releases = p.repos.flatMap((r) => r.releases.map((x) => ({ ...x, repo: r.name }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const flags = [...new Set(p.repos.filter((r) => r.commits90 > 0).flatMap((r) => r.readmeFlags))];
  const recent = codeSignals(p.repos);
  const nets = [...new Map(p.repos.flatMap((r) => r.networks ?? []).map((n) => [n.name, networkInfo(n.name)])).values()].filter((n) => n.known);
  const mainnets = [...new Set(nets.filter((n) => n.mainnet).map((n) => n.label))];
  const testnets = [...new Set(nets.filter((n) => !n.mainnet).map((n) => n.label))];
  const any = branches.length || releases.length || flags.length || p.bounty || p.exploit || recent.newCode.length || nets.length;
  return (
    <>
      <p className="why-now">{p.why_now || <span className="muted">No strong trigger yet. {BANDS[p.band].hint}</span>}</p>
      {p.description ? <p className="muted" style={{ marginTop: -6, marginBottom: 14 }}>{p.description}</p> : null}
      <div className="facts">
        <div className="fact"><div className="k">Value locked</div><div className="v num">{money(p.tvl)}</div><div className="s">{p.tvl_change_7d != null && p.tvl ? `${p.tvl_change_7d >= 0 ? "+" : ""}${Math.round(p.tvl_change_7d)}% in 7 days` : p.category ?? "Not on DefiLlama"}</div></div>
        <div className="fact"><div className="k">Last public audit</div><div className="v">{p.audit ? (p.audit.auditor ?? "Listed") : "None found"}</div><div className="s">{p.audit ? <>{monthYear(p.audit.date)}{p.audit.possible ? " · name match, check it" : ""}{p.audit.url ? <> · <a href={p.audit.url} target="_blank" rel="noreferrer">report</a></> : null}</> : "Repos, DefiLlama, report lists"}</div></div>
        <div className="fact"><div className="k">Commits since audit</div><div className="v num">{p.commits_since_audit?.toLocaleString() ?? "—"}</div><div className="s">{p.contest ? <>Public {p.contest.platform} contest · <a href={p.contest.url ?? "#"} target="_blank" rel="noreferrer">view</a></> : "across the main repos"}</div></div>
        <div className="fact"><div className="k">Last 30 days</div><div className="v num">{(p.activity.commits30 ?? 0).toLocaleString()} commits</div><div className="s">{p.activity.devs30 ?? 0} active devs · {(p.activity.commits90 ?? 0).toLocaleString()} in 90d</div></div>
      </div>
      <div className="two-col">
        <div>
          <h4 className="section-title">Why this score</h4>
          <div className="factors">
            {p.breakdown.map((f) => (
              <div key={f.key} className={`factor${f.key === "penalty" ? " penalty" : ""}`}>
                <span className="name">{f.label}</span>
                <span className="bar">{f.max > 0 ? <i style={{ width: `${(Math.max(0, f.points) / f.max) * 100}%` }} /> : null}</span>
                <span className="pts">{f.points}{f.max ? <span className="faint">/{f.max}</span> : null}</span>
                <span className="why">{f.why}</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h4 className="section-title">Code</h4>
          {p.repos.length ? p.repos.map((r) => (
            <div key={r.name} className="repo">
              <div style={{ minWidth: 0 }}>
                <a className="n" href={r.url} target="_blank" rel="noreferrer">{r.name}</a>
                <div className="faint" style={{ fontSize: 12 }}>{r.languages.slice(0, 3).join(" · ")} · pushed {ago(r.pushedAt)}</div>
              </div>
              <div className="stats num"><span>{r.commits30} / 30d</span><span>{r.devs30} devs</span><span>★ {r.stars.toLocaleString()}</span></div>
            </div>
          )) : <p className="muted">No public repos read yet.</p>}
          {any ? (
            <>
              <h4 className="section-title" style={{ marginTop: 16 }}>Signals</h4>
              <ul className="list">
                {p.exploit ? (
                  <li className="sig-bad">
                    {p.exploit.kind === "self" ? <>Exploited {shortDate(p.exploit.date)}</> : <>Forks <b>{p.exploit.name}</b>, exploited {shortDate(p.exploit.date)}</>}
                    <span className="faint"> · {p.exploit.amount ? `${money(p.exploit.amount)} lost` : "loss not reported"}{p.exploit.technique ? ` · ${p.exploit.technique}` : ""}</span>
                  </li>
                ) : null}
                {p.bounty ? (
                  <li>
                    {p.bounty.maxBounty ? `${money(p.bounty.maxBounty)} ` : ""}bug bounty on <a href={p.bounty.url} target="_blank" rel="noreferrer">{p.bounty.platform}</a>
                    <span className="faint">{p.bounty.launchedAt ? ` · launched ${shortDate(p.bounty.launchedAt)}` : ""}</span>
                  </li>
                ) : null}
                {recent.newCode.length ? <li>New contract code <span className="mono">{recent.newCode.slice(0, 4).join(", ")}</span>{recent.newCode.length > 4 ? <span className="faint"> +{recent.newCode.length - 4} more</span> : null} <span className="faint">· last 30 days</span></li> : null}
                {mainnets.length ? <li>Deploy records for {mainnets.join(", ")}{recent.newMainnets.length ? <span className="faint"> · new: {recent.newMainnets.join(", ")}</span> : null}</li> : null}
                {testnets.length ? <li>Testnet deploys: {testnets.slice(0, 4).join(", ")}</li> : null}
                {branches.map((b) => <li key={b.repo + b.name}>Branch <a href={b.url} target="_blank" rel="noreferrer" className="mono">{b.name}</a> <span className="faint">in {b.repo}, {shortDate(b.date)}</span></li>)}
                {releases.map((r) => <li key={r.repo + r.tag}>Release <a href={r.url} target="_blank" rel="noreferrer" className="mono">{r.tag}</a> <span className="faint">{shortDate(r.date)}</span></li>)}
                {flags.length ? <li>README mentions {flags.join(", ")}</li> : null}
              </ul>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- timeline */

function Timeline({ d, onNote }: { d: ProjectDetail; onNote: (t: string) => void }) {
  const [text, setText] = useState("");
  const items = useMemo(() => [
    ...d.events.map((e) => ({ key: `e${e.id}`, at: e.at, title: e.title, detail: e.detail, url: e.url, kind: e.significant ? "sig" : "" })),
    ...d.activity.map((a) => ({ key: `a${a.id}`, at: a.at, title: a.text, detail: a.kind === "note" ? "Note" : null, url: null, kind: "you" })),
  ].sort((a, b) => b.at.localeCompare(a.at)), [d]);
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onNote(text); setText(""); } }}>
        <input className="input" style={{ flex: 1 }} placeholder="Log a call, a meeting, anything worth remembering…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={!text.trim()}>Add note</button>
      </form>
      <ul className="timeline">
        {items.map((i) => (
          <li key={i.key}>
            <span className={`mark ${i.kind}`} />
            <div>
              <div className="t">{i.url ? <a href={i.url} target="_blank" rel="noreferrer">{i.title}</a> : i.title}</div>
              {i.detail ? <div className="d">{i.detail}</div> : null}
            </div>
            <span className="at" title={new Date(i.at).toLocaleString()}>{ago(i.at)}</span>
          </li>
        ))}
      </ul>
      <p className="help" style={{ marginTop: 10 }}><span className="dot" style={{ background: "var(--accent)" }} /> significant change · <span className="dot" style={{ background: "var(--ink)" }} /> your activity</p>
    </>
  );
}

/* ---------------------------------------------------------------- people */

type Act = (fn: () => Promise<unknown>, ok?: string) => Promise<void>;

function People({ d, act }: { d: ProjectDetail; act: Act }) {
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<ContactRow | null>(null);
  const pid = d.project.id;
  return (
    <>
      <div className="toolbar">
        <p className="muted" style={{ margin: 0, flex: 1 }}>Found by scans, GitHub profiles and the project's website, strongest first. Set one as the POC to confirm them for sequences; remove wrong ones and they stay gone.</p>
        <button className="btn sm" onClick={() => { setAdding(true); setEdit(null); }}><Plus size={13} /> Add person</button>
      </div>
      {adding || edit ? (
        <ContactForm initial={edit} onCancel={() => { setAdding(false); setEdit(null); }}
          onSave={(c) => act(async () => { await saveContact(pid, { ...c, id: edit?.id }); setAdding(false); setEdit(null); }, "Saved")} />
      ) : null}
      {d.contacts.length ? (
        <div className="people">
          {d.contacts.map((c) => (
            <div key={c.id} className={`person${c.is_poc ? " poc" : ""}`}>
              <Avatar owner={c.github} name={c.name ?? c.x ?? c.github ?? "?"} size={30} />
              <div style={{ minWidth: 0 }}>
                <div className="who">{c.name ?? (c.x ? `@${c.x}` : c.github ?? c.email)} {c.is_poc ? <span className="chip stage-in_talks" style={{ height: 19 }}>POC</span> : null}</div>
                <div className="role">{c.role ?? "Role unknown"} <span className="conf">· {sourceLabel(c.source)}{c.confidence ? `, ${c.confidence} match` : ""}</span></div>
                <div className="ch">
                  {c.x ? <a href={`https://x.com/${c.x}`} target="_blank" rel="noreferrer"><XLogo size={11} /> @{c.x}</a> : null}
                  {c.telegram ? <a href={`https://t.me/${c.telegram}`} target="_blank" rel="noreferrer"><Telegram size={12} /> {c.telegram}</a> : null}
                  {c.email ? <a href={`mailto:${c.email}`}><Mail size={12} /> {c.email}</a> : null}
                  {c.github ? <a href={`https://github.com/${c.github}`} target="_blank" rel="noreferrer"><GitHub size={11} /> {c.github}</a> : null}
                  {c.url && !c.url.includes("github.com") && !c.url.includes("x.com") ? <a href={c.url} target="_blank" rel="noreferrer">source <External /></a> : null}
                </div>
                {c.evidence ? <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>{c.evidence}</div> : null}
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                <button className="btn sm" onClick={() => act(() => setPoc(pid, c.id, !c.is_poc), c.is_poc ? "POC cleared" : "POC set")}>{c.is_poc ? "Unset POC" : "Set as POC"}</button>
                <button className="btn ghost sm" onClick={() => { setEdit(c); setAdding(false); }}>Edit</button>
                <button className="btn ghost sm danger" aria-label={c.source === "manual" ? "Remove" : "Not them: hide"} title={c.source === "manual" ? "Remove" : "Not them: hide for good"} onClick={() => act(() => deleteContact(pid, c.id), c.source === "manual" ? "Removed" : "Hidden for good")}><Trash size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty" style={{ padding: 28 }}>
          <h3>No people yet</h3>
          <p>Run a scan to find founders and decision makers, or add someone you know.</p>
        </div>
      )}
    </>
  );
}

const sourceLabel = (s: string) => ({ copilot: "from scan", github: "GitHub", manual: "added by you", security_contact: "security contact", project: "website" } as Record<string, string>)[s] ?? s;

function ContactForm({ initial, onSave, onCancel }: { initial: ContactRow | null; onSave: (c: { name: string; role: string; x: string; email: string; telegram: string; github: string }) => void; onCancel: () => void }) {
  const [c, setC] = useState({
    name: initial?.name ?? "", role: initial?.role ?? "", x: initial?.x ?? "", email: initial?.email ?? "", telegram: initial?.telegram ?? "", github: initial?.github ?? "",
  });
  const set = (k: keyof typeof c) => (e: React.ChangeEvent<HTMLInputElement>) => setC({ ...c, [k]: e.target.value });
  return (
    <form className="callout" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); onSave(c); }}>
      <div className="form-grid">
        <div className="field"><label>Name</label><input className="input" value={c.name} onChange={set("name")} placeholder="Dana Kim" autoFocus /></div>
        <div className="field"><label>Role</label><input className="input" value={c.role} onChange={set("role")} placeholder="CTO" /></div>
        <div className="field"><label>X handle</label><input className="input" value={c.x} onChange={set("x")} placeholder="@dana" /></div>
        <div className="field"><label>Telegram</label><input className="input" value={c.telegram} onChange={set("telegram")} placeholder="dana_k" /></div>
        <div className="field"><label>Email</label><input className="input" value={c.email} onChange={set("email")} placeholder="dana@project.xyz" /></div>
        <div className="field"><label>GitHub</label><input className="input" value={c.github} onChange={set("github")} placeholder="danak" /></div>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
        <button className="btn primary sm" disabled={!(c.name || c.x || c.email || c.telegram || c.github)}>{initial ? "Save" : "Add person"}</button>
        <button type="button" className="btn ghost sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- report */

function Report({ reports, onScan, scanning, canScan }: { reports: ReportRow[]; onScan: () => void; scanning: boolean; canScan: boolean }) {
  const [i, setI] = useState(0);
  if (!reports.length) {
    return (
      <div className="empty" style={{ padding: 32 }}>
        <h3>No scan yet</h3>
        <p>A scan reads the project's site, GitHub and news through the copilot, scores Hexens' services, finds decision makers and drafts outreach. It takes 10–60 seconds.</p>
        <button className="btn accent" style={{ marginTop: 10 }} onClick={onScan} disabled={scanning || !canScan}>{scanning ? <><span className="spinner" /> Scanning…</> : <><Scan /> Scan now</>}</button>
        {!canScan ? <p className="help">Add a website or X account with “Edit details” first.</p> : null}
      </div>
    );
  }
  const r: SlimReport = reports[Math.min(i, reports.length - 1)].data;
  const top = r.briefs[0];
  const people = r.briefs.flatMap((b) => b.decisionMakers).filter((m, k, xs) => xs.findIndex((y) => (y.name ?? y.role) === (m.name ?? m.role)) === k);
  return (
    <>
      <div className="toolbar">
        <span className="muted">Scanned {ago(r.scannedAt)} from <span className="mono">{r.input}</span></span>
        <div className="spacer" />
        {reports.length > 1 ? (
          <select className="select" value={i} onChange={(e) => setI(Number(e.target.value))} aria-label="Report">
            {reports.map((x, k) => <option key={x.id} value={k}>{new Date(x.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{x.top_score ? ` · top ${x.top_score}/10` : ""}</option>)}
          </select>
        ) : null}
      </div>
      {r.halted ? <div className="callout warn" style={{ marginBottom: 12 }}>{r.halted}</div> : null}
      {r.profile ? (
        <div className="facts" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))" }}>
          <div className="fact"><div className="k">Stage</div><div className="v">{r.profile.stage.replace("_", " ")}</div><div className="s">{r.profile.segments.slice(0, 3).join(", ")}</div></div>
          <div className="fact"><div className="k">Funding</div><div className="v">{r.profile.fundingUsd ? money(r.profile.fundingUsd) : r.profile.backed ? "Backed" : "Not found"}</div><div className="s">{r.profile.lastFundingAt ? `Last round ${monthYear(r.profile.lastFundingAt)}` : "from site and news"}</div></div>
          <div className="fact"><div className="k">Deal size</div><div className="v">{top?.estValueBand ?? "—"}</div><div className="s">{top ? `${top.name}, priority ${top.priority}` : "no brief"}</div></div>
          <div className="fact"><div className="k">Code</div><div className="v">{r.profile.codeLoc ? `${r.profile.codeLoc.toLocaleString()} lines` : "—"}</div><div className="s">{r.profile.languages.slice(0, 3).join(", ")}</div></div>
        </div>
      ) : null}
      <h4 className="section-title">Services for Hexens</h4>
      <div className="report-scores">
        {r.scores.slice(0, 6).map((s, k) => (
          <div key={s.service} className={`svc${k === 0 ? " top" : ""}`} title={s.fit?.map((f) => f.text).join("\n")}>
            <span>{s.name}</span><span className="s">{s.final}<span className="faint">/10</span></span>
          </div>
        ))}
      </div>
      <div className="two-col">
        <div>
          {top?.entryAngle ? <><h4 className="section-title">Entry angle</h4><p style={{ marginTop: 0 }}>{top.entryAngle}</p></> : null}
          <h4 className="section-title">Why now</h4>
          {(top?.whyNow.length ? top.whyNow : r.triggers.map((t) => ({ text: t.note ?? t.type.replace(/_/g, " "), date: t.occurredAt, sourceUrl: t.url }))).length ? (
            <ul className="list">
              {(top?.whyNow.length ? top.whyNow : r.triggers.map((t) => ({ text: t.note ?? t.type.replace(/_/g, " "), date: t.occurredAt, sourceUrl: t.url }))).slice(0, 6).map((w, k) => (
                <li key={k}>{w.sourceUrl ? <a href={w.sourceUrl} target="_blank" rel="noreferrer">{w.text}</a> : w.text}{w.date ? <span className="faint"> · {shortDate(w.date)}</span> : null}</li>
              ))}
            </ul>
          ) : <p className="muted">No dated events found.</p>}
          {top?.qualificationQuestions.length ? (
            <>
              <h4 className="section-title" style={{ marginTop: 14 }}>Questions to qualify</h4>
              <ul className="list">{top.qualificationQuestions.slice(0, 5).map((q, k) => <li key={k}>{q}</li>)}</ul>
            </>
          ) : null}
        </div>
        <div>
          <h4 className="section-title">Decision makers</h4>
          {people.length ? (
            <ul className="list">
              {people.slice(0, 8).map((m, k) => (
                <li key={k}>
                  <b style={{ fontWeight: 550 }}>{m.role}</b>{m.found ? <>: {m.url ? <a href={m.url} target="_blank" rel="noreferrer">{m.name ?? m.handle}</a> : (m.name ?? m.handle)}{m.affiliation ? <span className="faint"> · {m.affiliation}</span> : null}</> : <span className="faint">: not found yet</span>}
                </li>
              ))}
            </ul>
          ) : <p className="muted">None named in public sources.</p>}
          <p className="help">Found people are added to the People tab automatically.</p>
          {r.templates.length ? (
            <>
              <h4 className="section-title" style={{ marginTop: 14 }}>Copilot drafts</h4>
              {r.templates.slice(0, 2).map((t, k) => (
                <div key={k} className="callout" style={{ marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                    <span className="faint">{t.service} · {t.channel}</span>
                    <button className="btn ghost sm" onClick={() => { void navigator.clipboard.writeText(`${t.subject ? `${t.subject}\n\n` : ""}${t.body}`); toast("Copied"); }}><Copy size={13} /> Copy</button>
                  </div>
                  {t.subject ? <div style={{ fontWeight: 550 }}>{t.subject}</div> : null}
                  <div className="draft">{t.body}</div>
                </div>
              ))}
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- pipeline (side) */

function Pipeline({ d, sequences, act }: { d: ProjectDetail; sequences: SequenceOption[]; act: Act }) {
  const p = d.project;
  const [next, setNext] = useState(p.next_step ?? "");
  const [due, setDue] = useState(p.next_step_due ? String(p.next_step_due).slice(0, 10) : "");
  const [notes, setNotes] = useState(p.notes);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const poc = d.contacts.find((c) => c.is_poc) ?? null;
  const [contact, setContact] = useState<number | "">(poc?.id ?? d.contacts[0]?.id ?? "");
  const [seq, setSeq] = useState<number | "">(sequences[0]?.id ?? "");
  const plan = sequences.find((s) => s.id === seq)?.plan ?? [];
  const [channels, setChannels] = useState<Channel[]>(plan.map((s) => s.channel));
  useEffect(() => { setChannels((sequences.find((s) => s.id === seq)?.plan ?? []).map((s) => s.channel)); }, [seq, sequences]);
  const [startOn, setStartOn] = useState(today());
  const [, start] = useTransition();
  const active = d.enrollments.filter((e) => e.status === "active");
  const withCoverage = !!sequences.find((s) => s.id === seq)?.coverage;
  const preview = useMemo(() => basisOf(p, scanFacts(d.reports[0]?.data), withCoverage), [p, d.reports, withCoverage]);
  const pastE = d.enrollments.filter((e) => e.status !== "active");
  useEffect(() => { if (poc?.id) setContact(poc.id); }, [poc?.id]);

  const saveNotesNow = () => {
    if (notes === p.notes) return;
    start(async () => { await saveNotes(p.id, notes); setSavedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })); });
  };

  return (
    <aside className="panel-side">
      <ColumnResizer name="--side-w" edge="left" label="Resize the pipeline sidebar" />
      <div>
        <h4 className="section-title">Pipeline</h4>
        <div className="field">
          <label htmlFor={`stage-${p.id}`}>Stage</label>
          <select id={`stage-${p.id}`} className="select" value={p.crm_stage} onChange={(e) => act(() => setStage(p.id, e.target.value as CrmStage), "Stage updated")}>
            {CRM_STAGES.map((s) => <option key={s} value={s}>{CRM_LABELS[s]}</option>)}
          </select>
        </div>
      </div>
      <form className="field" onSubmit={(e) => { e.preventDefault(); void act(() => setNextStep(p.id, next, due || null), "Next step saved"); }}>
        <span className="lbl">Next step</span>
        <input className="input" value={next} onChange={(e) => setNext(e.target.value)} placeholder="e.g. Intro via Dana at ETHDenver" />
        <div className="row-2">
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
          <button className="btn sm" style={{ height: 32 }} disabled={next === (p.next_step ?? "") && due === (p.next_step_due ? String(p.next_step_due).slice(0, 10) : "")}>Save</button>
        </div>
      </form>

      <div>
        <h4 className="section-title">Outreach</h4>
        {active.map((e) => (
          <div key={e.id} className="callout info" style={{ marginBottom: 8 }}>
            <div style={{ fontWeight: 550 }}>{e.sequence_name}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>{e.contact_name ? `with ${e.contact_name} · ` : ""}started {shortDate(e.started_on)}</div>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <a className="btn sm" href="/outreach">Open steps</a>
              <button className="btn ghost sm" onClick={() => act(() => stopSequence(e.id), "Sequence stopped")}>Stop</button>
            </div>
          </div>
        ))}
        {sequences.length ? (
          <form className="field" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (seq) void act(() => startSequence(p.id, contact || null, Number(seq), startOn, channels), "Sequence started · steps are in Outreach"); }}>
            <select className="select" value={contact} onChange={(e) => setContact(e.target.value ? Number(e.target.value) : "")} aria-label="Person">
              <option value="">No person yet</option>
              {d.contacts.map((c) => <option key={c.id} value={c.id}>{c.is_poc ? "★ " : ""}{c.name ?? (c.x ? `@${c.x}` : c.github ?? c.email)}{c.role ? ` · ${c.role}` : ""}</option>)}
            </select>
            <select className="select" value={seq} onChange={(e) => setSeq(Number(e.target.value))} aria-label="Sequence">
              {sequences.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.steps} steps</option>)}
            </select>
            {preview ? <BasisNote basis={preview} preview /> : null}
            <ChannelPlan plan={plan} channels={channels} onChange={setChannels} person={d.contacts.find((c) => c.id === contact) ?? null} startOn={startOn} />
            <div className="row-2">
              <input className="input" type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} aria-label="Start on" />
              <button className="btn primary sm" style={{ height: 32 }} disabled={!seq}>Start sequence</button>
            </div>
          </form>
        ) : <p className="help">Create a sequence in Outreach first.</p>}
        {pastE.length ? <p className="help" style={{ marginTop: 6 }}>{pastE.map((e) => `${e.sequence_name}: ${e.status}`).join(" · ")}</p> : null}
      </div>

      <div className="field" style={{ flex: 1 }}>
        <span className="lbl" style={{ display: "flex", justifyContent: "space-between" }}>Notes {savedAt ? <span className="saved">Saved {savedAt}</span> : null}</span>
        <textarea className="input" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotesNow} placeholder="Context, warm intros, who you met where…" />
      </div>
    </aside>
  );
}

const PICKABLE: Channel[] = ["email", "x", "telegram", "linkedin", "call"];

/** Where we can reach this person on a platform, or null when we don't know them there. */
function handleOn(ch: Channel, person: ContactRow | null): string | null {
  if (!person) return null;
  if (ch === "x") return person.x ? `@${person.x}` : null;
  if (ch === "email") return person.email;
  if (ch === "telegram") return person.telegram ? `t.me/${person.telegram}` : null;
  if (ch === "linkedin") return person.url?.includes("linkedin.com") ? "LinkedIn profile" : null;
  return "your call";
}

/**
 * The platform each step goes out on, chosen by you: as the sequence plans it, all on one platform,
 * or whatever reaches this person. Each step can also be changed on its own.
 */
function ChannelPlan({ plan, channels, onChange, person, startOn }: {
  plan: { day: number; channel: Channel }[]; channels: Channel[]; onChange: (c: Channel[]) => void; person: ContactRow | null; startOn: string;
}) {
  if (!plan.length || channels.length !== plan.length) return null;
  const planned = plan.map((s) => s.channel);
  const same = (a: Channel[]) => a.every((c, i) => c === channels[i]);
  const reachable = PICKABLE.filter((c) => c !== "call" && handleOn(c, person));
  const best = planned.map((c) => (handleOn(c, person) || c === "call" || !reachable.length ? c : reachable[0]));
  const modes: { label: string; value: Channel[]; title: string }[] = [
    { label: "As planned", value: planned, title: "The platforms the sequence was written for" },
    ...(person && reachable.length && !best.every((c, i) => c === planned[i]) ? [{ label: "Reachable", value: best, title: "Swap steps we can't deliver to a platform this person is on" }] : []),
    ...(["email", "x", "telegram", "linkedin"] as Channel[]).map((c) => ({ label: `All ${CHANNEL_LABELS[c]}`, value: plan.map(() => c), title: `Send every step via ${CHANNEL_LABELS[c]}` })),
  ];
  const dateOf = (day: number) => {
    const t = Date.parse(`${startOn || today()}T00:00:00Z`) + day * 86_400_000;
    return Number.isNaN(t) ? "" : shortDate(new Date(t).toISOString());
  };
  const used = [...new Set(channels)];
  const missing = person ? used.filter((ch) => ch !== "call" && !handleOn(ch, person)) : [];
  return (
    <div className="plan">
      <div className="plan-head">Send via</div>
      <div className="modes" role="group" aria-label="Outreach mode">
        {modes.map((m) => (
          <button type="button" key={m.label} aria-pressed={same(m.value)} title={m.title} onClick={() => onChange(m.value)}>{m.label}</button>
        ))}
      </div>
      <ol>
        {plan.map((s, i) => {
          const ch = channels[i];
          const h = handleOn(ch, person);
          return (
            <li key={i} className={person && !h ? "gap" : undefined}>
              <label className="ch-pick">
                <ChannelIcon channel={ch} />
                <select value={ch} onChange={(e) => onChange(channels.map((c, k) => (k === i ? (e.target.value as Channel) : c)))} aria-label={`Platform for step ${i + 1}`}>
                  {PICKABLE.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
                </select>
              </label>
              <span className="when" title={`Day ${s.day} of the sequence`}>{dateOf(s.day)}</span>
              <span className="to">{!person ? "pick a person" : h ?? `no ${CHANNEL_LABELS[ch]} yet`}</span>
            </li>
          );
        })}
      </ol>
      {plan.some((st, i) => st.channel === "email" && ["x", "telegram", "linkedin"].includes(channels[i])) ? <p className="help" style={{ margin: "6px 0 0" }}>Email steps sent as a DM get a short DM version of the draft.</p> : null}
      {missing.length ? <p className="help" style={{ margin: "6px 0 0" }}>Add their {missing.map((c) => CHANNEL_LABELS[c]).join(" and ")} in People{reachable.length ? `, or pick “Reachable”` : ""}. Otherwise those steps wait for you to find them.</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- edit */

function EditLinks({ d, onSave }: { d: ProjectDetail; onSave: (website: string, twitter: string, name: string) => void }) {
  const [w, setW] = useState(d.project.website ?? "");
  const [t, setT] = useState(d.project.twitter ?? "");
  const [n, setN] = useState(d.project.name);
  return (
    <form className="callout" style={{ margin: "12px 18px 0" }} onSubmit={(e) => { e.preventDefault(); onSave(w, t, n); }}>
      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
        <div className="field"><label>Name</label><input className="input" value={n} onChange={(e) => setN(e.target.value)} /></div>
        <div className="field"><label>Website</label><input className="input" value={w} onChange={(e) => setW(e.target.value)} placeholder="https://project.xyz" /></div>
        <div className="field"><label>X account</label><input className="input" value={t} onChange={(e) => setT(e.target.value)} placeholder="@project" /></div>
      </div>
      <div style={{ marginTop: 10 }}><button className="btn primary sm">Save details</button></div>
    </form>
  );
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
