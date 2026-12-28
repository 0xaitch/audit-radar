/**
 * The daily collector (GitHub Actions runs it; `npm run collect` locally).
 * Env: DATABASE_URL, GITHUB_TOKEN, SCAN_KEY, COPILOT_URL, AUTO_SCANS, OWNER_BUDGET, SITE_BUDGET,
 * OWNERS (comma-separated GitHub owners: read only those, to check a change by hand).
 */
import { collect } from "../lib/collect.ts";
import { ensureDefaultSequences } from "../lib/outreach.ts";

const started = Date.now();
await ensureDefaultSequences();
const stats = await collect();
console.log(`[collect] done in ${Math.round((Date.now() - started) / 1000)}s`, stats);
process.exit(0);
