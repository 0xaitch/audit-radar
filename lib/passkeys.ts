import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { db } from "./db.ts";

/**
 * Passkeys (Windows Hello, Touch ID, a phone): sign in with the device's fingerprint, face or PIN.
 * Only public keys are stored. Each passkey belongs to the address it was made on (rpID), so the
 * live site and a local copy have separate passkeys. User verification is always required.
 */

export interface Passkey { id: string; name: string; created_at: string; last_used_at: string | null }
interface Row extends Passkey { public_key: string; counter: string | number; transports: string[] }

export interface Origin { rpID: string; origin: string }

const USER_ID = new TextEncoder().encode("audit-radar-owner");

export async function listPasskeys(): Promise<Passkey[]> {
  const conn = await db();
  return conn.query<Passkey>(`select id, name, created_at, last_used_at from passkeys order by created_at`);
}

export async function registrationOptions(o: Origin) {
  const existing = await allRows();
  return generateRegistrationOptions({
    rpName: "Audit Radar",
    rpID: o.rpID,
    userName: "owner",
    userDisplayName: "Audit Radar",
    userID: USER_ID,
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    preferredAuthenticatorType: "localDevice", // Windows Hello / the device's own sensor first
  });
}

export async function finishRegistration(o: Origin, response: RegistrationResponseJSON, expectedChallenge: string, name: string) {
  const v = await verifyRegistrationResponse({
    response, expectedChallenge, expectedOrigin: o.origin, expectedRPID: o.rpID, requireUserVerification: true,
  });
  if (!v.verified) throw new Error("The passkey couldn't be verified");
  const c = v.registrationInfo.credential;
  const conn = await db();
  await conn.query(
    `insert into passkeys (id, public_key, counter, transports, name) values ($1, $2, $3, $4, $5) on conflict (id) do nothing`,
    [c.id, Buffer.from(c.publicKey).toString("base64url"), c.counter, c.transports ?? [], name.trim().slice(0, 60) || "Passkey"]);
}

export async function authenticationOptions(o: Origin) {
  const rows = await allRows();
  if (!rows.length) return null;
  return generateAuthenticationOptions({
    rpID: o.rpID,
    allowCredentials: rows.map((p) => ({ id: p.id, transports: p.transports })),
    userVerification: "required",
  });
}

export async function finishAuthentication(o: Origin, response: AuthenticationResponseJSON, expectedChallenge: string): Promise<boolean> {
  const conn = await db();
  const [row] = await conn.query<Row>(`select * from passkeys where id = $1`, [response.id]);
  if (!row) return false;
  const v = await verifyAuthenticationResponse({
    response, expectedChallenge, expectedOrigin: o.origin, expectedRPID: o.rpID, requireUserVerification: true,
    credential: { id: row.id, publicKey: new Uint8Array(Buffer.from(row.public_key, "base64url")), counter: Number(row.counter), transports: row.transports },
  });
  if (!v.verified) return false;
  await conn.query(`update passkeys set counter = $2, last_used_at = now() where id = $1`, [row.id, v.authenticationInfo.newCounter]);
  return true;
}

export async function removePasskey(id: string) {
  const conn = await db();
  await conn.query(`delete from passkeys where id = $1`, [id]);
}

export async function hasPasskeys(): Promise<boolean> {
  try {
    const conn = await db();
    const [r] = await conn.query<{ n: number }>(`select count(*)::int as n from passkeys`);
    return (r?.n ?? 0) > 0;
  } catch {
    return false; // no database yet: password only
  }
}

async function allRows(): Promise<Row[]> {
  const conn = await db();
  return conn.query<Row>(`select * from passkeys`);
}
