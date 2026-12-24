"use client";

import { useActionState } from "react";
import { login } from "../actions.ts";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action}>
      <input type="hidden" name="next" value={next} />
      <label className="sr-only" htmlFor="password">Password</label>
      <input id="password" className="input" type="password" name="password" placeholder="Password" autoComplete="current-password" autoFocus required />
      <button className="btn primary" disabled={pending}>
        {pending ? <span className="spinner" /> : null} Sign in
      </button>
      {state?.error ? <div className="err" role="alert">{state.error}</div> : null}
    </form>
  );
}
