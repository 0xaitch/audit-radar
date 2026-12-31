/**
 * Sends a Telegram message (GitHub Actions runs it when scripts/tick.ts says it's due, or by hand).
 *   node scripts/digest.ts             the morning digest: changed leads, outreach due, next steps
 *   node scripts/digest.ts --evening   the evening outreach update, grouped by CRM stage
 *   add --dry                          print it instead of sending; nothing is marked as sent
 *   node scripts/digest.ts --chats     list chats that have messaged the bot, to find your chat id
 * Env: DATABASE_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DASHBOARD_URL (for links to each lead).
 * Dates follow the time zone in Settings. Logs only counts: Action logs of a public repo are readable by anyone.
 */
import {
  eveningCounts, formatDigest, formatEvening, gatherDigest, gatherEvening, markDigestSent, markEveningSent, sendTelegram, telegramChats,
} from "../lib/digest.ts";
import { getSchedule, markSlot } from "../lib/store.ts";
import { localDate } from "../lib/schedule.ts";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
const args = new Set(process.argv.slice(2));
const dry = args.has("--dry");

if (args.has("--chats")) {
  if (!token) throw new Error("Set TELEGRAM_BOT_TOKEN first (from @BotFather).");
  const chats = await telegramChats(token);
  if (!chats.length) console.log("No chats yet. Open your bot in Telegram, press Start (or send it any message), then run this again.");
  for (const c of chats) console.log(`${c.id}\t${c.type}\t${c.name}`);
  process.exit(0);
}

const started = new Date();
const schedule = await getSchedule();
const today = localDate(schedule.timeZone, started);
const canSend = !!(token && chatId);
if (!dry && !canSend) {
  console.log("[digest] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set: skipped.");
  process.exit(0);
}

if (args.has("--evening")) {
  const data = await gatherEvening(schedule.timeZone, today);
  const html = formatEvening(data, process.env.DASHBOARD_URL);
  if (dry) { console.log(data.items.length ? html : "(no sequences running or active today: nothing would be sent)"); process.exit(0); }
  const c = eveningCounts(data);
  // A day with no sequence running or touched sends nothing: an empty update every evening is noise.
  if (data.items.length) {
    await sendTelegram(token!, chatId!, html);
    await markEveningSent(started, { sequences: c.sequences, sent: c.sent, replies: c.replies });
  }
  await markSlot("evening", today);
  console.log(data.items.length ? `[evening] sent: ${c.sequences} sequences, ${c.sent} steps sent today, ${c.replies} replies` : "[evening] nothing to report: not sent");
  process.exit(0);
}

const data = await gatherDigest(started, today);
const html = formatDigest(data, process.env.DASHBOARD_URL);
if (dry) { console.log(html); process.exit(0); }
await sendTelegram(token!, chatId!, html);
await markDigestSent(started, { leads: data.leads.length + data.moreLeads, tasks: data.tasks.length, steps: data.steps.length });
await markSlot("morning", today);
console.log(`[digest] sent: ${data.leads.length + data.moreLeads} changed leads, ${data.tasks.length} outreach steps, ${data.steps.length} next steps`);
process.exit(0);
