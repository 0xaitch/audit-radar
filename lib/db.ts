import { SCHEMA } from "./schema.ts";

/**
 * One tiny interface over two Postgres drivers: Neon over HTTP in production, and an embedded
 * PGlite database (in .data/pglite) when DATABASE_URL is unset, for local development.
 *
 * PGlite is single-process: don't run the collector while `next dev` has the local database open.
 */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

declare global {
  var __auditRadarDb: Promise<Db> | undefined;
}

export function db(): Promise<Db> {
  globalThis.__auditRadarDb ??= open().catch((err) => {
    globalThis.__auditRadarDb = undefined; // let the next call retry
    throw err;
  });
  return globalThis.__auditRadarDb;
}

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (!url && process.env.VERCEL) throw new Error("DATABASE_URL is not set on Vercel. Add the Neon connection string in the project's environment variables.");
  const conn: Db = url ? await neonDb(url) : await localDb();
  await migrate(conn);
  return conn;
}

async function neonDb(url: string): Promise<Db> {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return plain((await sql.query(text, params)) as T[]);
    },
  };
}

async function localDb(): Promise<Db> {
  const dir = process.env.PGLITE_DIR ?? ".data/pglite";
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir !== "memory") (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const pg = dir === "memory" ? new PGlite() : new PGlite(dir);
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return plain((await pg.query<T>(text, params)).rows);
    },
  };
}

/** Dates come back as ISO strings from both drivers, so pages and the client see one shape. */
function plain<T>(rows: T[]): T[] {
  for (const r of rows as Record<string, unknown>[]) {
    for (const k in r) if (r[k] instanceof Date) r[k] = (r[k] as Date).toISOString();
  }
  return rows;
}

/** Creates the tables on first use. Statements are idempotent and run one at a time (Neon HTTP). */
export async function migrate(conn: Db): Promise<void> {
  const [row] = await conn.query<{ v: string | null }>(`select to_regclass('public.schema_version')::text as v`);
  if (row?.v) {
    const [ver] = await conn.query<{ version: number }>(`select max(version) as version from schema_version`);
    if ((ver?.version ?? 0) >= SCHEMA.length) return;
  }
  await conn.query(`create table if not exists schema_version (version int primary key, at timestamptz default now())`);
  const [ver] = await conn.query<{ version: number | null }>(`select max(version) as version from schema_version`);
  for (let v = (ver?.version ?? 0) + 1; v <= SCHEMA.length; v++) {
    for (const stmt of SCHEMA[v - 1]) await conn.query(stmt);
    await conn.query(`insert into schema_version (version) values ($1) on conflict do nothing`, [v]);
  }
}
