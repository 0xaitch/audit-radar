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
