"use client";

import Link from "next/link";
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
        <Link key={i.href} href={i.href} aria-current={(i.href === "/" ? path === "/" : path.startsWith(i.href)) ? "page" : undefined}>
          {i.icon} {i.label}
          {i.count ? <span className="count" aria-label={`${i.count} due`}>{i.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
