import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, valid } from "./auth.ts";

/** Pages: send anyone without a valid login cookie to /login. */
export async function requireUser(): Promise<void> {
  const jar = await cookies();
  if (!(await valid(jar.get(COOKIE)?.value))) redirect("/login");
}

/** Server actions: refuse without a valid login cookie (the proxy checks too; this is the real gate). */
export async function assertUser(): Promise<void> {
  const jar = await cookies();
  if (!(await valid(jar.get(COOKIE)?.value))) throw new Error("Not signed in");
}
