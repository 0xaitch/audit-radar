import { getSchedule, getSettings, recentRuns } from "@/lib/store.ts";
import { HEXENS_CLIENTS, INCUMBENTS } from "@/lib/hexens.ts";
import { listPasskeys } from "@/lib/passkeys.ts";
import { digestHealth, digestState, eveningState } from "@/lib/digest.ts";
import { SettingsForms } from "../../_components/settings.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const [s, runs, passkeys, digest, evening, schedule] = await Promise.all([getSettings(), recentRuns(8), listPasskeys(), digestState(), eveningState(), getSchedule()]);
  return (
    <main className="page">
      <SettingsForms
        settings={JSON.parse(JSON.stringify(s))}
        builtInClients={HEXENS_CLIENTS.length}
        builtInIncumbents={INCUMBENTS}
        runs={runs}
        passkeys={passkeys}
        digest={digest}
        digestStatus={digestHealth(digest)}
        evening={evening}
        schedule={schedule}
      />
    </main>
  );
}
