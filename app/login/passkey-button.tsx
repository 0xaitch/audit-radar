"use client";

import { useEffect, useRef, useState } from "react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { passkeyLoginFinish, passkeyLoginStart } from "../passkey-actions.ts";
import { Fingerprint } from "../_components/icons.tsx";
import { deviceKind } from "../_components/device.ts";

/** "Sign in with Windows Hello / Face ID / your fingerprint": one touch instead of the password, once a passkey is set up. */
export function PasskeyButton({ next, auto }: { next: string; auto: boolean }) {
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState("a passkey");
  const tried = useRef(false); // one automatic prompt per page, even when React runs effects twice

  /** `quiet`: the automatic try on page load. Phones may block a prompt nobody tapped for; then just show the button. */
  const go = async (quiet = false) => {
    setBusy(true);
    setError(null);
    try {
      const start = await passkeyLoginStart();
      if ("error" in start) { setError(start.error ?? null); return; }
      const response = await startAuthentication({ optionsJSON: start.options });
      const r = await passkeyLoginFinish(response);
      if (r.ok) window.location.assign(next.startsWith("/") && !next.startsWith("//") ? next : "/");
      else setError(r.error ?? "Sign-in failed");
    } catch (e) {
      const name = (e as Error).name;
      if (quiet) return;
      setError(name === "NotAllowedError" || name === "AbortError" ? "Cancelled. Try again or use the password." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const ok = browserSupportsWebAuthn();
    setSupported(ok);
    setMethod(deviceKind().method);
    if (ok && auto && !tried.current) { tried.current = true; void go(true); } // straight to the device's prompt when a passkey exists
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!supported) return null;
  return (
    <>
      <button type="button" className="btn primary" style={{ width: "100%", height: 40 }} onClick={() => go()} disabled={busy}>
        {busy ? <span className="spinner" /> : <Fingerprint />} Sign in with {method}
      </button>
      {error ? <div className="err" role="alert">{error}</div> : null}
      <div className="or"><span>or use the password</span></div>
    </>
  );
}
