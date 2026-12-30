/**
 * One-password login. The cookie holds an expiry and an HMAC of it, signed with AUTH_SECRET, so it
 * can be checked in the proxy (Web Crypto, no database) and again in every server action.
 */
export const COOKIE = "ar_session";
const DAYS = 30;

const enc = new TextEncoder();

async function key(): Promise<CryptoKey> {
  const secret = process.env.AUTH_SECRET || process.env.DASHBOARD_PASSWORD;
  if (!secret) throw new Error("Set DASHBOARD_PASSWORD (and AUTH_SECRET) to use the dashboard");
  return crypto.subtle.importKey("raw", enc.encode(`audit-radar:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function issue(): Promise<{ value: string; maxAge: number }> {
  const exp = Date.now() + DAYS * 86_400_000;
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(String(exp)));
  return { value: `${exp}.${b64(sig)}`, maxAge: DAYS * 86_400 };
}

export async function valid(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  try {
    const expected = b64(await crypto.subtle.sign("HMAC", await key(), enc.encode(exp)));
    return timingSafe(expected, sig);
  } catch {
    return false;
  }
}

/**
 * Where to go after signing in: a path on this site only. Rejects other sites, including the
 * tricks browsers read as one ("//evil.com", "/\\evil.com", control characters).
 */
export function safeNext(next: string | null | undefined): string {
  const n = String(next ?? "");
  if (!/^\/(?![\/\\])/.test(n) || /[\\\u0000-\u001f\u007f]/.test(n)) return "/";
  try {
    const u = new URL(n, "https://x.invalid");
    return u.origin === "https://x.invalid" ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}

/** Compares the typed password without leaking where it differs. */
export async function passwordMatches(typed: string): Promise<boolean> {
  const want = process.env.DASHBOARD_PASSWORD;
  if (!want) return false;
  const h = async (s: string) => b64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return timingSafe(await h(typed), await h(want));
}

function timingSafe(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------------------------------------------------------------- passkey challenges */

export const CHALLENGE_COOKIE = "ar_challenge";
const CHALLENGE_TTL = 5 * 60_000;

/** A passkey challenge in a signed, 5-minute cookie: the server needs no table to remember it. */
export async function sealChallenge(challenge: string, purpose: "login" | "register"): Promise<string> {
  const exp = Date.now() + CHALLENGE_TTL;
  const body = `${purpose}.${exp}.${challenge}`;
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(`challenge:${body}`));
  return `${body}.${b64(sig)}`;
}

export async function openChallenge(sealed: string | undefined, purpose: "login" | "register"): Promise<string | null> {
  if (!sealed) return null;
  const i = sealed.lastIndexOf(".");
  const body = sealed.slice(0, i), sig = sealed.slice(i + 1);
  const [p, exp, ...rest] = body.split(".");
  if (p !== purpose || !/^\d+$/.test(exp ?? "") || Number(exp) < Date.now()) return null;
  try {
    const expected = b64(await crypto.subtle.sign("HMAC", await key(), enc.encode(`challenge:${body}`)));
    return timingSafe(expected, sig) ? rest.join(".") : null;
  } catch {
    return null;
  }
}
