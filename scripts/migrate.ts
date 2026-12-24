/** Creates the tables and the default outreach sequences. Safe to run again. */
import { db } from "../lib/db.ts";
import { ensureDefaultSequences } from "../lib/outreach.ts";

await db();
await ensureDefaultSequences();
console.log("[migrate] database ready");
process.exit(0);
