"use client";

import Link from "next/link";
import { useEffect } from "react";
import { syncTimeZone } from "../actions.ts";
import { usePathname } from "next/navigation";
import { Gear, Radar, Send } from "./icons.tsx";

export function Nav({ due }: { due: number }) {
  const path = usePathname();
  const items = [
    { href: "/", label: "Leads", icon: <Radar /> },
    { href: "/outreach", label: "Outreach", icon: <Send />, count: due },
    { href: "/settings", label: "Settings", icon: <Gear /> },
  ];
  return (
    <nav className="nav" aria-label="Main">
      {items.map((i) => (
        <Link key={i.href} href={i.href} title={i.label} aria-current={(i.href === "/" ? path === "/" : path.startsWith(i.href)) ? "page" : undefined}>
          {i.icon} <span className="nav-label">{i.label}</span>
          {i.count ? <span className="count" aria-label={`${i.count} due`}>{i.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Tells the server this browser's time zone, so the bot's messages follow you (unless Settings pins a zone). */
export function TimeZoneSync({ saved, follow }: { saved: string; follow: boolean }) {
  useEffect(() => {
    if (!follow) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== saved) void syncTimeZone(tz).catch(() => {});
  }, [saved, follow]);
  return null;
}
