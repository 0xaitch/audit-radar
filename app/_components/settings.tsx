"use client";

import { useEffect, useState, useTransition } from "react";
import type { AppSettings } from "@/lib/store.ts";
import { BANDS, DEFAULT_RUBRIC, type RubricSettings } from "@/lib/rubric.ts";
import { saveScheduleSettings, saveSettings } from "../actions.ts";
import { ago, money } from "./format.ts";
import { toast } from "./toast.tsx";
import { Passkeys } from "./passkeys.tsx";
import type { Passkey } from "@/lib/passkeys.ts";
import type { DigestState, EveningState } from "@/lib/digest.ts";
import { HALF_HOURS, clockLabel, type Schedule } from "@/lib/schedule.ts";
import { TELEGRAM_BOT, TELEGRAM_BOT_URL } from "@/lib/channels.ts";
import { External, Telegram } from "./icons.tsx";

type Run = { id: number; started_at: string; finished_at: string | null; stats: Record<string, number>; error: string | null };

export function SettingsForms({ settings, builtInClients, builtInIncumbents, runs, passkeys, digest, digestStatus, evening, schedule }: { settings: AppSettings; builtInClients: number; builtInIncumbents: string[]; runs: Run[]; passkeys: Passkey[]; digest: DigestState | null; digestStatus: "good" | "bad" | "idle"; evening: EveningState | null; schedule: Schedule }) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>How leads are ranked, what scans assume about Hexens, and how outreach signs off.</p>
        </div>
      </div>
      <div className="settings-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Rubric initial={settings.rubric} />
          <Sender initial={settings.sender} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Passkeys initial={passkeys} />
          <Firm initial={settings.firm} />
          <Lists clients={settings.extraClients} incumbents={settings.extraIncumbents} builtInClients={builtInClients} builtInIncumbents={builtInIncumbents} />
          <TelegramDigest state={digest} status={digestStatus} evening={evening} schedule={schedule} />
          <Runs runs={runs} />
        </div>
      </div>
    </>
  );
}

function useSave() {
  const [pending, start] = useTransition();
  const run = (patch: Parameters<typeof saveSettings>[0], ok = "Saved") =>
    start(async () => { try { await saveSettings(patch); toast(ok); } catch (e) { toast((e as Error).message, true); } });
  return { pending, run };
}

function Rubric({ initial }: { initial: RubricSettings }) {
  const [r, setR] = useState(initial);
  const { pending, run } = useSave();
  const num = (k: keyof RubricSettings, label: string, help: string, money_ = false) => (
    <div className="field">
      <label>{label}</label>
      <input className="input num" type="number" value={r[k] as number} onChange={(e) => setR({ ...r, [k]: Number(e.target.value) })} />
      <span className="help">{money_ ? `${money(r[k] as number)} · ` : ""}{help}</span>
    </div>
  );
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run({ rubric: r }, "Rubric saved · every lead re-scored"); }}>
      <div className="card-head"><h3>Stage rubric</h3><button type="button" className="btn ghost sm" onClick={() => setR(DEFAULT_RUBRIC)}>Reset to defaults</button></div>
      <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <p className="muted" style={{ margin: 0 }}>Built from Hexens' 228 public audits: most new clients are growth-stage, ~43% return for more. The very small sit on the watchlist; incumbents are deprioritised.</p>
        <div className="form-grid">
          {num("growthTvl", "Growth starts at TVL", BANDS.C.label, true)}
          {num("scalingTvl", "Scaling starts at TVL", BANDS.D.label, true)}
          {num("incumbentTvl", "Incumbent from TVL", BANDS.E.label, true)}
          {num("emergingTvl", "Emerging needs TVL (or backing)", BANDS.B.label, true)}
          {num("emergingDevs", "Emerging: active devs", "In the last 30 days")}
          {num("growthDevs", "Growth: active devs", "With funding or traction")}
          {num("contestPenalty", "Public contest penalty", "Points off when a contest is live")}
          {num("recentAuditPenalty", "Fresh audit penalty", `Audited in the last ${r.recentAuditDays} days`)}
        </div>
        <div className="field">
          <label>Languages Hexens wants most</label>
          <input className="input" value={r.hotLanguages.join(", ")} onChange={(e) => setR({ ...r, hotLanguages: split(e.target.value) })} />
          <span className="help">Full fit points. Solidity in these categories gets 12/15: {r.hotCategories.slice(0, 6).join(", ")}…</span>
        </div>
        <div><button className="btn primary" disabled={pending}>{pending ? <span className="spinner" /> : null} Save and re-score</button></div>
      </div>
    </form>
  );
}

function Sender({ initial }: { initial: AppSettings["sender"] }) {
  const [s, setS] = useState(initial);
  const { pending, run } = useSave();
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run({ sender: s }); }}>
      <div className="card-head"><h3>Outreach sign-off</h3></div>
      <div className="card-body">
        <div className="form-grid">
          <div className="field"><label>Your name</label><input className="input" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} placeholder="Used as {{sender}}" /></div>
          <div className="field"><label>Firm</label><input className="input" value={s.firm} onChange={(e) => setS({ ...s, firm: e.target.value })} /></div>
        </div>
        <p className="help">New sequence steps use these. Steps already scheduled keep their text.</p>
        <button className="btn primary" disabled={pending}>Save</button>
      </div>
    </form>
  );
}

function Firm({ initial }: { initial: unknown }) {
  const [text, setText] = useState(JSON.stringify(initial, null, 2));
  const [open, setOpen] = useState(false);
  const { pending, run } = useSave();
  const f = initial as { company?: { name?: string; website?: string }; services?: string[]; languages?: string[]; deal?: { minUsd?: number; sweetSpotUsd?: [number, number] }; competitors?: string[]; tone?: string };
  return (
    <div className="card">
      <div className="card-head"><h3>Firm profile for scans</h3><button className="btn ghost sm" onClick={() => setOpen((v) => !v)}>{open ? "Close editor" : "Edit JSON"}</button></div>
      <div className="card-body">
        <p className="muted" style={{ marginTop: 0 }}>Sent with every copilot scan so reports rank Hexens' services and fit. Drafted from hexens.io and its client list. Check it before relying on scans.</p>
        <div className="kv">
          <span className="k">Firm</span><span>{f.company?.name} · {f.company?.website}</span>
          <span className="k">Services</span><span>{f.services?.map((s) => s.replace(/_/g, " ")).join(", ")}</span>
          <span className="k">Languages</span><span>{f.languages?.join(", ")}</span>
          <span className="k">Deal size</span><span>{f.deal?.sweetSpotUsd ? `${money(f.deal.sweetSpotUsd[0])}–${money(f.deal.sweetSpotUsd[1])}` : "—"}{f.deal?.minUsd ? `, min ${money(f.deal.minUsd)}` : ""}</span>
          <span className="k">Competitors</span><span>{f.competitors?.join(", ")}</span>
          <span className="k">Tone</span><span>{f.tone}</span>
        </div>
        {open ? (
          <form style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); run({ firm: text }, "Firm profile saved"); }}>
            <textarea className="input mono" rows={16} style={{ width: "100%" }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
            <p className="help">Format: the copilot's firm profile (security-gtm-copilot lib/onboarding/profile.ts).</p>
            <button className="btn primary" disabled={pending}>Save profile</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function Lists({ clients, incumbents, builtInClients, builtInIncumbents }: { clients: string[]; incumbents: string[]; builtInClients: number; builtInIncumbents: string[] }) {
  const [c, setC] = useState(clients.join("\n"));
  const [i, setI] = useState(incumbents.join("\n"));
  const { pending, run } = useSave();
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run({ extraClients: lines(c), extraIncumbents: lines(i) }, "Lists saved · every lead re-scored"); }}>
      <div className="card-head"><h3>Clients and incumbents</h3></div>
      <div className="card-body">
        <div className="form-grid">
          <div className="field">
            <label>More Hexens clients</label>
            <textarea className="input" rows={5} value={c} onChange={(e) => setC(e.target.value)} placeholder="One per line" />
            <span className="help">{builtInClients} built in from hexens.io/audit-reports. Clients stay out of new leads.</span>
          </div>
          <div className="field">
            <label>More incumbents</label>
            <textarea className="input" rows={5} value={i} onChange={(e) => setI(e.target.value)} placeholder="One per line" />
            <span className="help" title={builtInIncumbents.join(", ")}>{builtInIncumbents.length} built in ({builtInIncumbents.slice(0, 5).join(", ")}…)</span>
          </div>
        </div>
        <button className="btn primary" disabled={pending}>Save and re-score</button>
      </div>
    </form>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function TelegramDigest({ state, status, evening, schedule }: { state: DigestState | null; status: "good" | "bad" | "idle"; evening: EveningState | null; schedule: Schedule }) {
  const counts = state && state.leads !== undefined
    ? `: ${plural(state.leads, "changed lead")}, ${plural(state.tasks ?? 0, "outreach step")}, ${plural(state.steps ?? 0, "next step")}`
    : "";
  const eveningCounts = evening && evening.sequences !== undefined
    ? `: ${plural(evening.sequences, "sequence")}, ${evening.sent ?? 0} sent, ${plural(evening.replies ?? 0, "reply").replace("replys", "replies")}`
    : "";
  return (
    <div className="card" id="telegram">
      <div className="card-head"><h3 className="with-icon"><Telegram /> Telegram digest</h3><span className="help">{clockLabel(schedule.morningAt)} and {clockLabel(schedule.eveningAt)}, your time</span></div>
      <div className="card-body tg-card">
        <div className="tg-line">
          <span className={`dot ${status}`} />
          <span><b>Morning digest</b> · {!state ? "not sent yet." : status === "good" ? `sent ${ago(state.lastAt)}${counts}.` : `last sent ${ago(state.lastAt)}${counts}. Today's hasn't gone out: check the Collect workflow.`}</span>
        </div>
        <div className="tg-line">
          <span className={`dot ${evening ? "good" : "idle"}`} />
          <span><b>Evening update</b> · {evening ? `sent ${ago(evening.lastAt)}${eveningCounts}.` : "not sent yet."}</span>
        </div>

        <ScheduleForm initial={schedule} />

        <p className="help" style={{ marginTop: 4 }}>The <b>morning digest</b> (after the collector) has:</p>
        <ul className="list">
          <li>leads with an important change since the last digest, a competitor's audit of a lead you're working first;</li>
          <li>outreach steps due today;</li>
          <li>next steps that have come due.</li>
        </ul>
        <p className="help">The <b>evening update</b> lists your running sequences by stage (Proposal, In talks, Contacted, Researching): what went out today, replies, what's still to send and what's next. It isn't sent on days with no sequence running.</p>
        <p className="help">Lead names open the lead here. To send one now, run the Collect workflow by hand and pick a message under "Telegram message to send". The bot's token and chat are GitHub secrets (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID).</p>
        <div className="tg-actions">
          <a className="btn sm" href={TELEGRAM_BOT_URL} target="_blank" rel="noreferrer"><Telegram size={13} /> Open @{TELEGRAM_BOT}</a>
          <a className="btn ghost sm" href="https://github.com/0xaitch/audit-radar/actions/workflows/collect.yml" target="_blank" rel="noreferrer">Open the workflow <External size={12} /></a>
        </div>
      </div>
    </div>
  );
}

const FOLLOW = "__browser";

/** Time zone and the three daily times. Times are half-hourly, matching the workflow's wake-ups. */
function ScheduleForm({ initial }: { initial: Schedule }) {
  const [s, setS] = useState(initial);
  const [browserTz, setBrowserTz] = useState<string | null>(null);
  const [zones, setZones] = useState<string[]>([initial.timeZone]);
  const [pending, start] = useTransition();
  useEffect(() => {
    setBrowserTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    setZones([...new Set(["UTC", initial.timeZone, ...all])].sort());
  }, [initial.timeZone]);
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);
  const zone = s.followBrowser && browserTz ? browserTz : s.timeZone;
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString([], { timeZone: zone, hour: "numeric", minute: "2-digit" }));
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [zone]);
  const time = (key: "collectAt" | "morningAt" | "eveningAt", label: string) => (
    <div className="field">
      <label htmlFor={`sched-${key}`}>{label}</label>
      <select id={`sched-${key}`} className="select" value={s[key]} onChange={(e) => setS({ ...s, [key]: e.target.value })}>
        {HALF_HOURS.map((h) => <option key={h} value={h}>{clockLabel(h)}</option>)}
      </select>
    </div>
  );
  return (
    <form className="schedule" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        try {
          const saved = await saveScheduleSettings({ ...s, timeZone: zone });
          setS(saved);
          toast("Schedule saved");
        } catch (err) { toast((err as Error).message, true); }
      });
    }}>
      <div className="field">
        <label htmlFor="sched-tz">Time zone</label>
        <select id="sched-tz" className="select" value={s.followBrowser ? FOLLOW : s.timeZone}
          onChange={(e) => setS(e.target.value === FOLLOW ? { ...s, followBrowser: true, timeZone: browserTz ?? s.timeZone } : { ...s, followBrowser: false, timeZone: e.target.value })}>
          <option value={FOLLOW}>Follow this browser{browserTz ? ` (${browserTz.replace(/_/g, " ")})` : ""}</option>
          {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
        </select>
        <span className="help">{now ? `It's ${now} there now. ` : ""}{s.followBrowser ? "Updates when you open the dashboard somewhere new." : "Pinned: opening the dashboard elsewhere won't change it."}</span>
      </div>
      <div className="schedule-times">
        {time("collectAt", "Collector")}
        {time("morningAt", "Morning digest")}
        {time("eveningAt", "Evening update")}
      </div>
      <span className="help">Messages arrive within about half an hour of these times: GitHub starts scheduled runs a little late. Set the collector before the morning digest so it covers that day's run.</span>
      <div><button className="btn primary sm" disabled={!dirty || pending}>{pending ? <span className="spinner" /> : null} Save schedule</button></div>
    </form>
  );
}

function Runs({ runs }: { runs: Run[] }) {
  return (
    <div className="card">
      <div className="card-head"><h3>Collector runs</h3><span className="help">Daily via GitHub Actions</span></div>
      {runs.length ? (
        <table className="small-table">
          <thead><tr><th>Started</th><th className="num">Read</th><th className="num">New</th><th className="num">Changes</th><th className="num">Scans</th><th>Status</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{ago(r.started_at)}</td>
                <td className="num">{r.stats.read ?? "—"}</td>
                <td className="num">{r.stats.created ?? "—"}</td>
                <td className="num">{r.stats.significant ?? "—"}</td>
                <td className="num">{r.stats.scanned ?? 0}</td>
                <td>{r.error ? <span className="chip stage-lost" title={r.error}>Failed</span> : r.finished_at ? <span className="chip stage-won">Done</span> : <span className="chip">Running</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="card-body muted">No runs yet.</div>}
    </div>
  );
}

const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
