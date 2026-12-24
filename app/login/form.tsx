"use client";

import { useActionState } from "react";
import { login } from "../actions.ts";

export function LoginForm({ next, secondary }: { next: string; secondary?: boolean }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action}>
      <input type="hidden" name="next" value={next} />
      <label className="sr-only" htmlFor="password">Password</label>
      <input id="password" className="input" type="password" name="password" placeholder="Password" autoComplete="current-password" autoFocus={!secondary} required />
      <button className={`btn ${secondary ? "" : "primary"}`} disabled={pending}>
        {pending ? <span className="spinner" /> : null} Sign in{secondary ? " with password" : ""}
      </button>
      {state?.error ? <div className="err" role="alert">{state.error}</div> : null}
    </form>
  );
}
