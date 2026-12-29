"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startRegistration } from "@simplewebauthn/browser";
import type { Passkey } from "@/lib/passkeys.ts";
import { passkeyList, passkeyRegisterFinish, passkeyRegisterStart, passkeyRemove } from "../passkey-actions.ts";
import { ago } from "./format.ts";
import { Fingerprint, Key, Plus, Trash } from "./icons.tsx";
import { toast } from "./toast.tsx";
import { deviceKind, passkeyName, type DeviceKind } from "./device.ts";

/** Settings card: add a passkey on this device (Windows Hello, Face ID, Touch ID, Android fingerprint) and remove old ones. */
export function Passkeys({ initial }: { initial: Passkey[] }) {
  const [keys, setKeys] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [device, setDevice] = useState<DeviceKind>({ os: "other", method: "a passkey" });

  useEffect(() => {
    setDevice(deviceKind());
    if (!browserSupportsWebAuthn()) { setPlatform(false); return; }
    void platformAuthenticatorIsAvailable().then(setPlatform);
    setName(passkeyName());
  }, []);
  const label = device.os === "ios" ? "Face ID / Touch ID" : device.os === "android" ? "fingerprint" : device.os === "other" ? "a passkey" : device.method;

  const add = async () => {
    setBusy(true);
    try {
      const options = await passkeyRegisterStart();
      const response = await startRegistration({ optionsJSON: options });
      const r = await passkeyRegisterFinish(response, name || passkeyName());
      if (!r.ok) { toast(r.error ?? "Couldn't add the passkey", true); return; }
      setKeys(await passkeyList());
      toast(`Done. Next time, sign in here with ${device.method}.`);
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
      <div className="card-head"><h3><Fingerprint /> Passkeys · Windows Hello, Face ID, fingerprint</h3></div>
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
          <div className="callout warn">This browser can't make a passkey on this device. Use Chrome, Edge or Safari, or set one up on your phone.</div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="input" style={{ flex: "1 1 160px", minWidth: 0 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Passkey name" placeholder="Name, e.g. Work laptop" />
            <button className="btn primary" onClick={add} disabled={busy || platform === null}>
              {busy ? <span className="spinner" /> : <Plus size={14} />} {keys.length ? `Add ${label} on this device` : `Set up ${label}`}
            </button>
          </div>
        )}
        <details className="basis-prep" style={{ marginTop: 12, fontSize: 12.5 }}>
          <summary>Signing in on a phone</summary>
          <ol style={{ margin: "6px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }} className="muted">
            <li>Open this site on the phone and sign in with the password once.</li>
            <li>Open Settings and tap the Face ID / Touch ID button on iPhone, or the fingerprint button on Android.</li>
            <li>Next time, tap Sign in and confirm with your face or finger.</li>
          </ol>
          <p className="muted" style={{ margin: "8px 0 0" }}>iPhone keeps the passkey in iCloud Keychain and Android in Google Password Manager, so your other devices on the same account can use it too. On a computer, the sign-in prompt can also offer &quot;Use a phone or tablet&quot;: scan the QR code and confirm on the phone.</p>
        </details>
      </div>
    </div>
  );
}

