/** Small line icons (16px grid, 1.5 stroke), drawn here so the app has no icon dependency. */
type P = { size?: number; className?: string };
const S = ({ size = 16, className, children }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {children}
  </svg>
);

export const Logo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <rect width="24" height="24" rx="6" fill="var(--logo-bg)" />
    <circle cx="12" cy="12" r="6.5" fill="none" stroke="var(--logo-ink)" strokeOpacity="0.35" strokeWidth="1.4" />
    <circle cx="12" cy="12" r="3" fill="none" stroke="var(--logo-ink)" strokeOpacity="0.6" strokeWidth="1.4" />
    <path d="M12 12 L17.6 7.4" stroke="var(--logo-ink)" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="16.4" cy="8.4" r="1.6" fill="var(--accent)" />
  </svg>
);

export const Search = (p: P) => <S {...p}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></S>;
export const Star = ({ filled, ...p }: P & { filled?: boolean }) => (
  <svg width={p.size ?? 15} height={p.size ?? 15} viewBox="0 0 16 16" aria-hidden="true" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
    <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />
  </svg>
);
export const Globe = (p: P) => <S {...p}><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14C6.2 12.3 5.4 10.3 5.4 8S6.2 3.7 8 2z" /></S>;
export const XLogo = ({ size = 13 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M9.5 6.8 14.6 1h-1.2L8.9 6 5.4 1H1.3l5.4 7.7L1.3 15h1.2l4.7-5.4 3.8 5.4h4.1L9.5 6.8zm-1.7 1.9-.5-.8L2.9 1.9h1.9l3.5 4.9.5.8 4.6 6.5h-1.9L7.8 8.7z" /></svg>
);
export const GitHub = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M8 .2a8 8 0 0 0-2.5 15.6c.4 0 .5-.2.5-.4v-1.5c-2.2.5-2.7-1-2.7-1-.4-.9-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.3 1.9.9 2.3.7.1-.5.3-.9.5-1.1-1.8-.2-3.6-.9-3.6-4 0-.9.3-1.6.8-2.1-.1-.2-.4-1 .1-2.1 0 0 .7-.2 2.2.8a7.6 7.6 0 0 1 4 0c1.5-1 2.2-.8 2.2-.8.4 1.1.2 1.9.1 2.1.5.6.8 1.3.8 2.1 0 3.1-1.9 3.8-3.6 4 .3.3.6.8.6 1.5v2.2c0 .2.1.5.6.4A8 8 0 0 0 8 .2z" /></svg>
);
export const Telegram = (p: P) => <S {...p}><path d="M14 2.5 1.8 7.3c-.6.2-.6 1 0 1.2l3 1 1.2 3.7c.2.5.8.6 1.1.2l1.7-1.8 3 2.2c.4.3 1 .1 1.1-.4L14.9 3.4c.1-.6-.4-1.1-.9-.9z" /><path d="m4.8 9.5 6.4-4.4" /></S>;
export const Mail = (p: P) => <S {...p}><rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.8" /><path d="m2.4 4.2 5.6 4.3 5.6-4.3" /></S>;
export const Phone = (p: P) => <S {...p}><path d="M5.2 2H3.3A1.3 1.3 0 0 0 2 3.4C2.2 9.3 6.7 13.8 12.6 14a1.3 1.3 0 0 0 1.4-1.3v-1.9l-3-1.2-1.4 1.4a8.2 8.2 0 0 1-3.6-3.6l1.4-1.4z" /></S>;
export const LinkedIn = ({ size = 13 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><path d="M3.6 5.6H1.2V15h2.4V5.6zM2.4 1.2a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM15 9.8c0-2.5-1.3-4.4-3.7-4.4-1.2 0-2 .6-2.4 1.3V5.6H6.6V15H9v-5c0-1.2.4-2.1 1.6-2.1s1.6 1 1.6 2.2V15H15V9.8z" /></svg>
);
export const Radar = (p: P) => <S {...p}><circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="2.5" /><path d="M8 8l4.2-4.2" /></S>;
export const Send = (p: P) => <S {...p}><path d="M14.5 1.5 7 9M14.5 1.5 10 14.5 7 9 1.5 6z" /></S>;
export const Gear = (p: P) => <S {...p}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.5v1.7M8 12.8v1.7M14.5 8h-1.7M3.2 8H1.5M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2M12.6 12.6l-1.2-1.2M4.6 4.6 3.4 3.4" /></S>;
export const Chevron = ({ open, dir, ...p }: P & { open?: boolean; dir?: "left" }) => <S {...p}><path d={dir === "left" ? "M10 4 6 8l4 4" : open ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} /></S>;
export const Sun = (p: P) => <S {...p}><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></S>;
export const Moon = (p: P) => <S {...p}><path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" /></S>;
export const Sort = ({ dir, ...p }: P & { dir?: "asc" | "desc" }) => (
  <S size={12} {...p}>{dir === "asc" ? <path d="M8 12V4M4.5 7.5 8 4l3.5 3.5" /> : dir === "desc" ? <path d="M8 4v8M4.5 8.5 8 12l3.5-3.5" /> : <path d="M5 6l3-3 3 3M5 10l3 3 3-3" opacity=".5" />}</S>
);
export const Scan = (p: P) => <S {...p}><path d="M2 5V3.2C2 2.5 2.5 2 3.2 2H5M11 2h1.8c.7 0 1.2.5 1.2 1.2V5M14 11v1.8c0 .7-.5 1.2-1.2 1.2H11M5 14H3.2C2.5 14 2 13.5 2 12.8V11M2 8h12" /></S>;
export const External = (p: P) => <S size={12} {...p}><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" /></S>;
export const Plus = (p: P) => <S {...p}><path d="M8 3v10M3 8h10" /></S>;
export const Check = (p: P) => <S {...p}><path d="m3 8.5 3.2 3L13 4.5" /></S>;
export const Copy = (p: P) => <S {...p}><rect x="5" y="5" width="9" height="9" rx="1.6" /><path d="M11 5V3.6c0-.9-.7-1.6-1.6-1.6H3.6C2.7 2 2 2.7 2 3.6v5.8c0 .9.7 1.6 1.6 1.6H5" /></S>;
export const Reply = (p: P) => <S {...p}><path d="M6 4 2 8l4 4M2 8h7.5a4.5 4.5 0 0 1 4.5 4.5" /></S>;
export const Skip = (p: P) => <S {...p}><path d="M3 3.5 9 8l-6 4.5zM12 3.5v9" /></S>;
export const Trash = (p: P) => <S {...p}><path d="M2.5 4h11M6 4V2.6c0-.3.3-.6.6-.6h2.8c.3 0 .6.3.6.6V4M4 4l.7 9.2c0 .5.5.8 1 .8h4.6c.5 0 1-.3 1-.8L12 4" /></S>;
export const Pin = (p: P) => <S {...p}><path d="M8 14.5s-4.5-4-4.5-7.5a4.5 4.5 0 0 1 9 0c0 3.5-4.5 7.5-4.5 7.5z" /><circle cx="8" cy="7" r="1.6" /></S>;
export const Logout = (p: P) => <S {...p}><path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6" /></S>;
export const Eye = (p: P) => <S {...p}><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></S>;

export function ChannelIcon({ channel, size = 13 }: { channel: string; size?: number }) {
  if (channel === "x") return <XLogo size={size - 1} />;
  if (channel === "email") return <Mail size={size} />;
  if (channel === "telegram") return <Telegram size={size} />;
  if (channel === "linkedin") return <LinkedIn size={size - 1} />;
  return <Phone size={size} />;
}
export const Fingerprint = (p: P) => <S {...p}><g strokeWidth="1.2"><path d="M3.4 5.35a6 6 0 0 1 9.2 0" /><path d="M4 12.6V9.2a4 4 0 0 1 8 0v1.3" /><path d="M11.75 13.1c.1-.3.2-.65.25-1" /><path d="M5.9 13.8c.08-.9.1-2.1.1-3.2V9.2a2 2 0 0 1 4 0v1.4c0 1.2-.2 2.3-.6 3.3" /><path d="M8 9.4v1.4c0 1.3-.2 2.5-.7 3.6" /></g></S>;
export const Key = (p: P) => <S {...p}><circle cx="5" cy="11" r="3" /><path d="M7.2 8.8 13.5 2.5M11 5l2 2M12.5 3.5l1.5 1.5" /></S>;
