"use server";

import { cookies, headers } from "next/headers";
import { refresh } from "next/cache";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { CHALLENGE_COOKIE, COOKIE, issue, openChallenge, sealChallenge } from "@/lib/auth.ts";
import { assertUser } from "@/lib/session.ts";
import {
  authenticationOptions, finishAuthentication, finishRegistration, listPasskeys, registrationOptions, removePasskey, type Origin,
} from "@/lib/passkeys.ts";

/** The site's own address, from the request: passkeys are bound to it. */
async function origin(): Promise<Origin> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  const rpID = host.replace(/:\d+$/, "");
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() ?? (rpID === "localhost" || rpID === "127.0.0.1" ? "http" : "https");
  return { rpID, origin: `${proto}://${host}` };
}

async function setChallenge(value: string) {
  (await cookies()).set(CHALLENGE_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 300 });
}
async function takeChallenge(purpose: "login" | "register") {
  const jar = await cookies();
  const v = jar.get(CHALLENGE_COOKIE)?.value;
  jar.delete(CHALLENGE_COOKIE); // one use only
  return openChallenge(v, purpose);
}

/* ---------------------------------------------------------------- sign in */

export async function passkeyLoginStart() {
  const o = await origin();
  const options = await authenticationOptions(o);
  if (!options) return { error: "No passkey is set up yet. Sign in with the password, then add one in Settings." };
  await setChallenge(await sealChallenge(options.challenge, "login"));
  return { options };
}

export async function passkeyLoginFinish(response: AuthenticationResponseJSON): Promise<{ ok: boolean; error?: string }> {
  const challenge = await takeChallenge("login");
  if (!challenge) return { ok: false, error: "That took too long. Try again." };
  let ok = false;
  try {
    ok = await finishAuthentication(await origin(), response, challenge);
  } catch (e) {
    console.warn("[passkey] sign-in failed:", (e as Error).message);
  }
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600));
    return { ok: false, error: "That passkey wasn't accepted." };
  }
  const { value, maxAge } = await issue();
  (await cookies()).set(COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });
  return { ok: true };
}

/* ---------------------------------------------------------------- manage (signed in) */

export async function passkeyRegisterStart() {
  await assertUser();
  const options = await registrationOptions(await origin());
  await setChallenge(await sealChallenge(options.challenge, "register"));
  return options;
}

export async function passkeyRegisterFinish(response: RegistrationResponseJSON, name: string): Promise<{ ok: boolean; error?: string }> {
  await assertUser();
  const challenge = await takeChallenge("register");
  if (!challenge) return { ok: false, error: "That took too long. Try again." };
  try {
    await finishRegistration(await origin(), response, challenge, name);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  refresh();
  return { ok: true };
}

export async function passkeyList() {
  await assertUser();
  return listPasskeys();
}

export async function passkeyRemove(id: string) {
  await assertUser();
  await removePasskey(id);
  refresh();
}
