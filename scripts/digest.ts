/**
 * Sends the daily Telegram digest (GitHub Actions runs it after the collector).
 *   node scripts/digest.ts           send it (needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)
 *   node scripts/digest.ts --dry     print it instead of sending; nothing is marked as sent
 *   node scripts/digest.ts --chats   list chats that have messaged the bot, to find your chat id
 * Env: DATABASE_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, DASHBOARD_URL (for links to each lead).
 * Logs only counts: Action logs of a public repo are readable by anyone.
 */
import { formatDigest, gatherDigest, markDigestSent, sendTelegram, telegramChats } from "../lib/digest.ts";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
const arg = process.argv[2];

if (arg === "--chats") {
  if (!token) throw new Error("Set TELEGRAM_BOT_TOKEN first (from @BotFather).");
  const chats = await telegramChats(token);
  if (!chats.length) console.log("No chats yet. Open your bot in Telegram, press Start (or send it any message), then run this again.");
  for (const c of chats) console.log(`${c.id}\t${c.type}\t${c.name}`);
  process.exit(0);
}

const started = new Date();
const data = await gatherDigest(started);
const html = formatDigest(data, process.env.DASHBOARD_URL);

if (arg === "--dry") {
  console.log(html);
  process.exit(0);
}
if (!token || !chatId) {
  console.log("[digest] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set: skipped.");
  process.exit(0);
}
await sendTelegram(token, chatId, html);
await markDigestSent(started, { leads: data.leads.length + data.moreLeads, tasks: data.tasks.length, steps: data.steps.length });
console.log(`[digest] sent: ${data.leads.length + data.moreLeads} changed leads, ${data.tasks.length} outreach steps, ${data.steps.length} next steps`);
process.exit(0);
