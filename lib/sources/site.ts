import { hostOf } from "./bounties.ts";

/**
 * A project's own public channels, read from its homepage and /.well-known/security.txt:
 * team emails, Telegram, X. Best effort: sites built entirely in JavaScript show little.
 */
export interface SiteChannels {
  emails: string[];
  securityEmails: string[];
  telegram: string[];
  twitter: string | null;
}

const UA = { "user-agent": "Mozilla/5.0 (compatible; audit-radar/1.0)", accept: "text/html,text/plain;q=0.9,*/*;q=0.5" };
const MAX_BYTES = 600_000;

async function getText(url: string, timeoutMs = 8000): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !res.body) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !/text|html|plain/i.test(type)) return null;
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    return new TextDecoder().decode(Buffer.concat(parts));
  } catch {
    return null;
  }
}

export async function siteChannels(website: string): Promise<SiteChannels> {
  const base = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  const [html, sec] = await Promise.all([
    getText(base.origin + base.pathname),
    getText(`${base.origin}/.well-known/security.txt`, 5000),
  ]);
  return parseChannels(html ?? "", sec ?? "", hostOf(base.href));
}

const NOT_A_GROUP = /^(share|joinchat|addstickers|iv|s|proxy|socks|setlanguage|addtheme)$/i;
const NOT_A_HANDLE = /^(intent|share|home|search|hashtag|i|privacy|tos|explore|settings|login|signup)$/i;
const GENERIC_HANDLES = /^(x|twitter|elonmusk|ethereum|solana|github|vercel|discord|telegram)$/i;

/** Pure part, for tests: channels from homepage HTML and a security.txt body. */
export function parseChannels(html: string, securityTxt: string, domain: string | null): SiteChannels {
  const emails = new Set<string>();
  for (const m of html.matchAll(/mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi)) emails.add(m[1].toLowerCase());
  // Plain-text addresses only count on the project's own domain (avoids library and template noise).
  if (domain) {
    const re = new RegExp(`[A-Za-z0-9._%+-]+@${domain.replace(/\./g, "\\.")}\\b`, "gi");
    for (const m of html.match(re) ?? []) emails.add(m.toLowerCase());
  }
  const securityEmails = new Set<string>();
  // security.txt served as an HTML page (an SPA's catch-all route) isn't one.
  if (securityTxt && !/<html|<!doctype/i.test(securityTxt.slice(0, 500))) {
    for (const m of securityTxt.matchAll(/^\s*Contact:\s*(?:mailto:)?([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gim)) securityEmails.add(m[1].toLowerCase());
  }
  const telegram = new Set<string>();
  // Announcement channels can't be messaged: keep chats and groups.
  for (const m of html.matchAll(/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{4,32})\b/gi)) if (!NOT_A_GROUP.test(m[1]) && !/announce|_ann$|news|alerts?$|updates?$|channel|bot$/i.test(m[1])) telegram.add(m[1]);
  let twitter: string | null = null;
  for (const m of html.matchAll(/(?:twitter\.com|x\.com)\/([A-Za-z0-9_]{2,15})(?=["'/?#\s]|$)/gi)) {
    if (!NOT_A_HANDLE.test(m[1]) && !GENERIC_HANDLES.test(m[1])) { twitter = m[1]; break; }
  }
  const junk = (e: string) => /example\.|sentry|wixpress|@(email|domain|yourdomain)\.|\.(png|jpg|svg|webp)$/.test(e)
    // Inboxes nobody reads for an audit conversation: hiring, legal, press, newsletters.
    || /^(talent|jobs?|careers?|hiring|hr|recruit\w*|people|legal|privacy|dmca|abuse|compliance|no-?reply|do-?not-?reply|notice|notices|newsletter|unsubscribe|press|media|marketing|pr)@/.test(e);
  return {
    emails: [...emails].filter((e) => !junk(e)).slice(0, 5),
    securityEmails: [...securityEmails].filter((e) => !junk(e)).slice(0, 3),
    telegram: [...telegram].slice(0, 3),
    twitter,
  };
}
