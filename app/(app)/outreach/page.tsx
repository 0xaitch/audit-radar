import { db } from "@/lib/db.ts";
import { ensureDefaultSequences, tasksDue } from "@/lib/outreach.ts";
import { getSchedule, type SequenceRow } from "@/lib/store.ts";
import { localDate } from "@/lib/schedule.ts";
import { OutreachBoard, type ActiveEnrollment } from "../../_components/outreach.tsx";

export const dynamic = "force-dynamic";
export const metadata = { title: "Outreach" };

export default async function OutreachPage() {
  await ensureDefaultSequences();
  const conn = await db();
  const today = localDate((await getSchedule()).timeZone);
  const [due, upcoming, sequences, active] = await Promise.all([
    tasksDue(0, today),
    tasksDue(14, today),
    conn.query<SequenceRow>(`select * from sequences order by id`),
    conn.query<ActiveEnrollment>(
      `select e.id, e.project_id, p.name as project_name, e.sequence_name, e.started_on, c.name as contact_name,
              (select count(*)::int from tasks t where t.enrollment_id = e.id and t.status = 'done') as done,
              (select count(*)::int from tasks t where t.enrollment_id = e.id) as total,
              (select min(t.due) from tasks t where t.enrollment_id = e.id and t.status = 'open') as next_due
       from enrollments e join projects p on p.id = e.project_id left join contacts c on c.id = e.contact_id
       where e.status = 'active' order by next_due nulls last`),
  ]);
  const dueIds = new Set(due.map((t) => t.id));
  const norm = <T extends { due: string }>(t: T) => ({ ...t, due: String(t.due).slice(0, 10) });
  return (
    <main className="page">
      <OutreachBoard
        due={due.map(norm)}
        upcoming={upcoming.filter((t) => !dueIds.has(t.id)).map(norm)}
        sequences={sequences}
        active={active.map((a) => ({ ...a, started_on: String(a.started_on).slice(0, 10), next_due: a.next_due ? String(a.next_due).slice(0, 10) : null }))}
      />
    </main>
  );
}
