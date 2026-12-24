"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startRegistration } from "@simplewebauthn/browser";
import type { Passkey } from "@/lib/passkeys.ts";
import { passkeyList, passkeyRegisterFinish, passkeyRegisterStart, passkeyRemove } from "../passkey-actions.ts";
import { ago } from "./format.ts";
import { Fingerprint, Key, Plus, Trash } from "./icons.tsx";
import { toast } from "./toast.tsx";

/** Settings card: add Windows Hello (or any passkey) and remove old ones. */
export function Passkeys({ initial }: { initial: Passkey[] }) {
  const [keys, setKeys] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    if (!browserSupportsWebAuthn()) { setPlatform(false); return; }
    void platformAuthenticatorIsAvailable().then(setPlatform);
    setName(defaultName());
  }, []);

  const add = async () => {
    setBusy(true);
    try {
      const options = await passkeyRegisterStart();
      const response = await startRegistration({ optionsJSON: options });
      const r = await passkeyRegisterFinish(response, name || defaultName());
      if (!r.ok) { toast(r.error ?? "Couldn't add the passkey", true); return; }
      setKeys(await passkeyList());
      toast("Windows Hello is set up. Use it next time you sign in.");
    } catch (e) {
      const n = (e as Error).name;
      if (n === "InvalidStateError") toast("This device already has a passkey here.", true);
      else if (n === "NotAllowedError" || n === "AbortError") toast("Cancelled", true);
      else toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await passkeyRemove(id);
    setKeys(await passkeyList());
    toast("Passkey removed");
  };

  return (
    <div className="card">
      <div className="card-head"><h3><Fingerprint /> Windows Hello &amp; passkeys</h3></div>
      <div className="card-body">
        <p className="muted" style={{ marginTop: 0 }}>
          Sign in with your fingerprint, face or PIN instead of the password. Only a public key is stored here; your biometrics never leave the device. The password keeps working as a backup.
        </p>
        {keys.length ? (
          <div style={{ marginBottom: 12 }}>
            {keys.map((k) => (
              <div key={k.id} className="passkey">
                <span className="icon"><Key /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 550 }}>{k.name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>Added {ago(k.created_at)} · {k.last_used_at ? `last used ${ago(k.last_used_at)}` : "not used yet"}</div>
                </div>
                <button className="btn ghost sm danger" onClick={() => remove(k.id)}><Trash size={13} /> Remove</button>
              </div>
            ))}
          </div>
        ) : null}
        {platform === false ? (
          <div className="callout warn">This browser can't use Windows Hello here. Open the site in Edge or Chrome on Windows to set it up.</div>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Passkey name" placeholder="Name, e.g. Work laptop" />
            <button className="btn primary" onClick={add} disabled={busy || platform === null}>
              {busy ? <span className="spinner" /> : <Plus size={14} />} {keys.length ? "Add another" : "Set up Windows Hello"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function defaultName(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows Hello" : /Mac/.test(ua) ? "Mac" : /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : "Passkey";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os} · ${browser}` : os;
}
