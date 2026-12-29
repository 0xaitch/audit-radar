/**
 * What this device calls its passkey sign-in, for button labels. Passkeys are the same everywhere
 * (WebAuthn); only the name changes: Windows Hello, Face ID / Touch ID, an Android fingerprint.
 */
export interface DeviceKind { os: "windows" | "ios" | "android" | "mac" | "other"; method: string }

export function deviceKind(ua = navigator.userAgent, touch = navigator.maxTouchPoints ?? 0): DeviceKind {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return { os: "ios", method: "Face ID or Touch ID" }; // iPadOS reports a Mac
  if (/Android/.test(ua)) return { os: "android", method: "your fingerprint" };
  if (/Windows/.test(ua)) return { os: "windows", method: "Windows Hello" };
  if (/Mac/.test(ua)) return { os: "mac", method: "Touch ID" };
  return { os: "other", method: "a passkey" };
}

/** A name for a new passkey, e.g. "iPhone · Safari". */
export function passkeyName(ua = navigator.userAgent, touch = navigator.maxTouchPoints ?? 0): string {
  const os = { ios: /iPad/.test(ua) || /Macintosh/.test(ua) ? "iPad" : "iPhone", android: "Android", windows: "Windows Hello", mac: "Mac", other: "Passkey" }[deviceKind(ua, touch).os];
  const browser = /EdgA?\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os} · ${browser}` : os;
}
