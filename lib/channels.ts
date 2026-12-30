/** Outreach channels: plain helpers, safe to import in the browser. */
import type { Channel } from "./store.ts";

export const CHANNEL_LABELS: Record<Channel, string> = { x: "X", email: "Email", telegram: "Telegram", linkedin: "LinkedIn", call: "Call" };

/** Where to send a step: a link that opens the right app with the person, when we know them there. */
export function sendLink(channel: Channel, c: { x?: string | null; email?: string | null; telegram?: string | null }, subject?: string | null, body?: string): string | null {
  if (channel === "x" && c.x) return `https://x.com/${c.x.replace(/^@/, "")}`;
  if (channel === "telegram" && c.telegram) return `https://t.me/${c.telegram.replace(/^@/, "")}`;
  if (channel === "email" && c.email) return `mailto:${c.email}?subject=${encodeURIComponent(subject ?? "")}&body=${encodeURIComponent(body ?? "")}`;
  return null;
}

/** The bot that sends the daily digest. */
export const TELEGRAM_BOT = "auditradarbot";
export const TELEGRAM_BOT_URL = `https://t.me/${TELEGRAM_BOT}`;
