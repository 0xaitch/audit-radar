"use client";

import { useRef, useState, useTransition } from "react";
import type { DueTask } from "@/lib/outreach.ts";
import type { DraftBasis } from "@/lib/scan-facts.ts";
import type { Channel, SequenceRow, SequenceStep } from "@/lib/store.ts";
import { CHANNEL_LABELS, sendLink } from "@/lib/channels.ts";
import { deleteSequence, finishTask, replied, saveSequence, stopSequence } from "../actions.ts";
import { dueLabel, shortDate } from "./format.ts";
import { ChannelIcon, Check, Copy, External, Plus, Reply, Skip, Trash } from "./icons.tsx";
import { toast } from "./toast.tsx";

export interface ActiveEnrollment {
  id: number; project_id: number; project_name: string; sequence_name: string; started_on: string;
  contact_name: string | null; done: number; total: number; next_due: string | null;
}

const CHANNELS: Channel[] = ["x", "email", "telegram", "linkedin", "call"];

export function OutreachBoard({ due, upcoming, sequences, active }: { due: DueTask[]; upcoming: DueTask[]; sequences: SequenceRow[]; active: ActiveEnrollment[] }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Outreach</h1>
          <p>Each step is drafted from the lead's own trigger. You send it yourself, then mark it done. A reply stops the sequence.</p>
        </div>
      </div>
      <div className="out-grid">
        <section>
          <h3 className="section-title">Due today · {due.length}</h3>
          {due.length ? due.map((t) => <TaskCard key={t.id} t={t} />) : (
            <div className="card"><div className="empty" style={{ padding: 36 }}>
              <h3>You're clear for today</h3>
              <p>Start a sequence from any lead's panel on the Leads page. Its steps land here on their day.</p>
            </div></div>
          )}
          {upcoming.length ? (
            <>
              <h3 className="section-title" style={{ marginTop: 22 }}>Next 14 days · {upcoming.length}</h3>
              <div className="card">
                <table className="small-table">
                  <thead><tr><th>When</th><th>Lead</th><th>Person</th><th>Step</th><th>Channel</th></tr></thead>
                  <tbody>
                    {upcoming.map((t) => (
                      <tr key={t.id}>
                        <td className="nowrap">{dueLabel(t.due).text} <span className="faint">· {shortDate(t.due)}</span></td>
                        <td>{t.project_name}</td>
                        <td>{t.contact_name ?? <span className="faint">—</span>}</td>
                        <td className="num">{t.step}/{t.steps_total} <span className="faint">{t.sequence_name}</span></td>
                        <td><span className="ch-badge"><ChannelIcon channel={t.channel} /> {CHANNEL_LABELS[t.channel]}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
        <aside style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div className="card">
            <div className="card-head"><h3>Running sequences <span className="faint num">{active.length}</span></h3></div>
            {active.length ? (
              <table className="small-table">
                <tbody>
                  {active.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div style={{ fontWeight: 550 }}>{a.project_name}</div>
                        <div className="faint" style={{ fontSize: 12 }}>{a.contact_name ? `${a.contact_name} · ` : ""}{a.sequence_name} · {a.done}/{a.total} sent{a.next_due ? ` · next ${shortDate(a.next_due)}` : ""}</div>
                      </td>
                      <td style={{ textAlign: "right" }} className="nowrap">
                        <ActionBtn label="Replied" icon={<Reply size={13} />} run={() => replied(a.id)} ok="Marked as replied · moved to In talks" />
                        <ActionBtn label="Stop" run={() => stopSequence(a.id)} ok="Stopped" ghost />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <div className="card-body muted">None running.</div>}
          </div>
          <Sequences sequences={sequences} />
        </aside>
      </div>
    </>
  );
}

function ActionBtn({ label, icon, run, ok, ghost }: { label: string; icon?: React.ReactNode; run: () => Promise<unknown>; ok: string; ghost?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button className={`btn sm${ghost ? " ghost" : ""}`} disabled={pending} onClick={() => start(async () => { try { await run(); toast(ok); } catch (e) { toast((e as Error).message, true); } })}>
      {pending ? <span className="spinner" /> : icon} {label}
    </button>
  );
}

function TaskCard({ t }: { t: DueTask }) {
  const [body, setBody] = useState(t.body);
  const [pending, start] = useTransition();
  const d = dueLabel(t.due);
  const link = sendLink(t.channel, t, t.subject, body);
  const copy = () => { void navigator.clipboard.writeText(t.subject ? `${t.subject}\n\n${body}` : body); toast("Draft copied"); };
  const finish = (o: "done" | "skipped") => start(async () => {
    try { await finishTask(t.id, o, body !== t.body ? body : undefined); toast(o === "done" ? "Marked as sent" : "Skipped"); }
    catch (e) { toast((e as Error).message, true); }
  });
  return (
    <div className="task">
      <div className="task-head">
        <span className="ch-badge"><ChannelIcon channel={t.channel} /> {CHANNEL_LABELS[t.channel]}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="who">{t.contact_name ?? "No person set"} <span className="faint" style={{ fontWeight: 400 }}>· {t.project_name}</span></div>
          <div className="ctx">{t.contact_role ? `${t.contact_role} · ` : ""}Step {t.step} of {t.steps_total} · {t.sequence_name}</div>
        </div>
        <span className={d.overdue ? "overdue" : "faint"}>{d.text}</span>
      </div>
      <div className="task-body">
        {t.subject ? <div><span className="faint">Subject </span><b style={{ fontWeight: 550 }}>{t.subject}</b></div> : null}
        <textarea className="input draft" rows={Math.min(10, Math.max(3, body.split("\n").length + 1))} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Draft" />
        {t.basis ? <BasisNote basis={t.basis} /> : null}
        {!link && t.channel !== "call" ? <div className="help">No {CHANNEL_LABELS[t.channel]} handle for this person yet. Add one in the lead's People tab.</div> : null}
      </div>
      <div className="task-actions">
        <button className="btn sm" onClick={copy}><Copy size={13} /> Copy</button>
        {link ? <a className="btn sm" href={link} target="_blank" rel="noreferrer">Open {CHANNEL_LABELS[t.channel]} <External /></a> : null}
        <div style={{ flex: 1 }} />
        <button className="btn ghost sm" disabled={pending} onClick={() => finish("skipped")}><Skip size={13} /> Skip</button>
        <button className="btn sm" disabled={pending} onClick={() => start(async () => { await replied(t.enrollment_id); toast("Marked as replied · moved to In talks"); })}><Reply size={13} /> They replied</button>
        <button className="btn primary sm" disabled={pending} onClick={() => finish("done")}>{pending ? <span className="spinner" /> : <Check size={13} />} Mark sent</button>
      </div>
    </div>
  );
}

/** Where the draft's facts came from, with sources to check, and questions for the call. */
export function BasisNote({ basis, preview }: { basis: DraftBasis; preview?: boolean }) {
  if (!basis.facts.length && !basis.questions.length) return null;
  return (
    <div className="basis">
      {basis.facts.length ? (
        <div className="basis-facts">
          <span className="faint">{preview ? "Drafts will use" : "Built from"}</span>
          {basis.facts.map((f, i) => (
            <span key={i} className="basis-fact" title={f.label}>
              {f.text}{f.date ? <span className="faint"> · {shortDate(f.date)}</span> : null}
              {f.url ? <a href={f.url} target="_blank" rel="noreferrer" aria-label="Open source"> <External /></a> : null}
            </span>
          ))}
          <span className="faint">from the {basis.facts[0].label}</span>
        </div>
      ) : null}
      {basis.questions.length && !preview ? (
        <details className="basis-prep">
          <summary>Call prep{basis.service ? ` for a ${basis.service}` : ""} · {basis.questions.length} questions</summary>
          <ul>{basis.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

function Sequences({ sequences }: { sequences: SequenceRow[] }) {
  const [editing, setEditing] = useState<SequenceRow | "new" | null>(null);
  return (
    <div className="card">
      <div className="card-head">
        <h3>Sequence templates</h3>
        <button className="btn sm" onClick={() => setEditing("new")}><Plus size={13} /> New</button>
      </div>
      <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {editing ? <SequenceEditor seq={editing === "new" ? null : editing} onDone={() => setEditing(null)} /> : null}
        {sequences.map((s) => (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div>
              <div style={{ fontWeight: 550 }}>{s.name}</div>
              <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                {s.steps.map((st, i) => <span key={i} className="tag"><ChannelIcon channel={st.channel} size={11} />&nbsp;day {st.day}</span>)}
              </div>
            </div>
            <button className="btn ghost sm" onClick={() => setEditing(s)}>Edit</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Template fields, in the order they're offered. Scan-based ones use the latest scan if it's under 30 days old. */
const FIELDS: { key: string; label: string; hint: string; warn?: boolean }[] = [
  { key: "first_name", label: "First name", hint: "The contact's first name, or \"there\" if unknown" },
  { key: "project", label: "Project", hint: "The project's name" },
  { key: "trigger_sentence", label: "Opening line", hint: "The scan's newest sourced event, else the tracker's own signal (launch branch, commits since audit, raise, TVL, release)" },
  { key: "why_now", label: "Why now", hint: "The scan's newest sourced event only; empty without a recent scan" },
  { key: "service", label: "Service", hint: "Best-fit service from the scan, e.g. \"penetration test\"; \"security review\" without one" },
  { key: "since_audit", label: "Commits since audit", hint: "Number of commits since the last public audit" },
  { key: "audit_by", label: "Last auditor", hint: "\" (Firm, Mon YYYY)\" for the last audit; empty if none" },
  { key: "stack", label: "Stack", hint: "Contract languages, e.g. Solidity/Rust" },
  { key: "similar", label: "Similar clients", hint: "Hexens clients like this project" },
  { key: "milestone", label: "Milestone", hint: "\"mainnet\" if they're on testnet, else \"your next release\"" },
  { key: "tvl", label: "TVL", hint: "e.g. $12M; empty if unknown" },
  { key: "firm", label: "Your firm", hint: "Your firm's name from Settings" },
  { key: "sender", label: "Your name", hint: "Your name from Settings" },
  { key: "coverage_sentence", label: "No-audit line", hint: "Says the scan found no public audit. Scans miss audits: check before sending", warn: true },
];

function SequenceEditor({ seq, onDone }: { seq: SequenceRow | null; onDone: () => void }) {
  const [name, setName] = useState(seq?.name ?? "");
  const [steps, setSteps] = useState<SequenceStep[]>(seq?.steps ?? [{ day: 0, channel: "x", body: "" }]);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<SequenceStep>) => setSteps((xs) => xs.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  // The text box a field goes into: the last one focused, else the last step's message.
  const target = useRef<{ i: number; part: "body" | "subject"; el: HTMLInputElement | HTMLTextAreaElement } | null>(null);
  const track = (i: number, part: "body" | "subject") => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { i, part, el: e.currentTarget }; };
  const insert = (key: string) => {
    const token = `{{${key}}}`;
    const a = document.activeElement;
    if ((a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) && a.dataset.step) target.current = { i: Number(a.dataset.step), part: a.dataset.part as "body" | "subject", el: a };
    const t = target.current && target.current.el.isConnected && target.current.i < steps.length ? target.current : null;
    const i = t?.i ?? steps.length - 1;
    const part = t?.part ?? "body";
    if (i < 0) return;
    const text = (part === "subject" ? steps[i].subject : steps[i].body) ?? "";
    const from = t ? t.el.selectionStart ?? text.length : text.length;
    const to = t ? t.el.selectionEnd ?? from : from;
    set(i, { [part]: text.slice(0, from) + token + text.slice(to) });
    if (t) requestAnimationFrame(() => { t.el.focus(); t.el.setSelectionRange(from + token.length, from + token.length); });
  };
  return (
    <form className="callout" onSubmit={(e) => { e.preventDefault(); start(async () => { try { await saveSequence(seq?.id ?? null, name, steps); toast("Sequence saved"); onDone(); } catch (err) { toast((err as Error).message, true); } }); }}>
      <div className="field" style={{ marginBottom: 10 }}><label>Name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Founder · 4 touches" autoFocus /></div>
      <div className="steps">
        {steps.map((s, i) => (
          <div key={i} className="step">
            <div className="step-top">
              <span className="faint" style={{ width: 44 }}>Step {i + 1}</span>
              <label className="faint" style={{ display: "flex", alignItems: "center", gap: 6 }}>Day <input className="input num" type="number" min={0} max={90} value={s.day} onChange={(e) => set(i, { day: Number(e.target.value) })} style={{ width: 64 }} /></label>
              <select className="select" value={s.channel} onChange={(e) => set(i, { channel: e.target.value as Channel })} aria-label="Channel">
                {CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
              </select>
              <div style={{ flex: 1 }} />
              <button type="button" className="btn ghost sm danger" aria-label="Remove step" onClick={() => setSteps((xs) => xs.filter((_, k) => k !== i))}><Trash size={13} /></button>
            </div>
            {s.channel === "email" ? <input className="input" value={s.subject ?? ""} onChange={(e) => set(i, { subject: e.target.value })} data-step={i} data-part="subject" onFocus={track(i, "subject")} placeholder="Subject" /> : null}
            <textarea className="input" rows={4} value={s.body} onChange={(e) => set(i, { body: e.target.value })} data-step={i} data-part="body" onFocus={track(i, "body")} placeholder="Hi {{first_name}}, …" />
          </div>
        ))}
      </div>
      <div className="fields">
        <span className="faint">Insert field</span>
        {FIELDS.map((f) => (
          <button key={f.key} type="button" className={`field-chip${f.warn ? " warn" : ""}`} title={`{{${f.key}}}: ${f.hint}`} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(f.key)}>{f.label}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
        <button type="button" className="btn sm" onClick={() => setSteps((xs) => [...xs, { day: (xs.at(-1)?.day ?? 0) + 3, channel: "email", body: "" }])}><Plus size={13} /> Step</button>
        <div style={{ flex: 1 }} />
        {seq ? <button type="button" className="btn ghost sm danger" onClick={() => start(async () => { await deleteSequence(seq.id); toast("Deleted"); onDone(); })}>Delete</button> : null}
        <button type="button" className="btn ghost sm" onClick={onDone}>Cancel</button>
        <button className="btn primary sm" disabled={pending}>{pending ? <span className="spinner" /> : null} Save</button>
      </div>
    </form>
  );
}
