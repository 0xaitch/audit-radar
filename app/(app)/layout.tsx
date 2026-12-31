import { requireUser } from "@/lib/session.ts";
import { getSchedule, lastRun } from "@/lib/store.ts";
import { localDate } from "@/lib/schedule.ts";
import { tasksDue } from "@/lib/outreach.ts";
import { digestHealth, digestState } from "@/lib/digest.ts";
import { TELEGRAM_BOT, TELEGRAM_BOT_URL } from "@/lib/channels.ts";
import { logout } from "../actions.ts";
import { Nav, TimeZoneSync } from "../_components/nav.tsx";
import { Logo, Logout, Telegram } from "../_components/icons.tsx";
import { ago } from "../_components/format.ts";
import { Toaster } from "../_components/toast.tsx";
import { ThemeToggle } from "../_components/theme.tsx";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const schedule = await getSchedule();
  const [run, due, jar, digest] = await Promise.all([lastRun(), tasksDue(0, localDate(schedule.timeZone)), cookies(), digestState()]);
  const tg = digestHealth(digest);
  const tgStatus = !digest ? "not sent yet" : tg === "good" ? `sent ${ago(digest.lastAt)}` : `last sent ${ago(digest.lastAt)}, check the Collect workflow`;
  const tgLabel = `Open @${TELEGRAM_BOT} in Telegram · digest ${tgStatus}`;
  const theme = jar.get("ar_theme")?.value === "light" ? "light" : "dark";
  const status = !run ? "idle" : run.error ? "bad" : run.finished_at ? "good" : "idle";
  const label = !run
    ? "No collector run yet"
    : run.error
      ? `Last run failed ${ago(run.started_at)}`
      : run.finished_at
        ? `Updated ${ago(run.finished_at)}`
        : "Collecting now…";
  return (
    <>
      <header className="topbar">
        <a href="/" className="brand"><Logo /> Audit Radar</a>
        <Nav due={due.length} />
        <div className="spacer" />
        <div className="run-status" title={run?.error ?? undefined}>
          <span className={`dot ${status}`} /> {label}
        </div>
        <a href={TELEGRAM_BOT_URL} target="_blank" rel="noreferrer" className="btn ghost sm icon tg-status" title={tgLabel} aria-label={tgLabel}>
          <Telegram /><span className={`dot ${tg}`} />
        </a>
        <ThemeToggle initial={theme} />
        <form action={logout}>
          <button className="btn ghost sm icon" title="Sign out" aria-label="Sign out"><Logout /></button>
        </form>
      </header>
      {children}
      <TimeZoneSync saved={schedule.timeZone} follow={schedule.followBrowser} />
      <Toaster />
    </>
  );
}
