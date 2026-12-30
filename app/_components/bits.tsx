"use client";

import { useRef, useState } from "react";
import { BANDS, type Band } from "@/lib/rubric.ts";
import { CRM_LABELS, type CrmStage } from "@/lib/crm.ts";
import { initials } from "./format.ts";

export function Avatar({ owner, name, size = 26 }: { owner: string | null; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      {owner && !failed
        ? <img src={`https://github.com/${owner}.png?size=${size * 2}`} alt="" loading="lazy" onError={() => setFailed(true)} />
        : initials(name)}
    </span>
  );
}

export function BandChip({ band }: { band: Band }) {
  return (
    <span className={`chip band-${band}`} title={BANDS[band].hint}>
      <span className="dot" /> {BANDS[band].short}
    </span>
  );
}

export function StageChip({ stage }: { stage: CrmStage }) {
  return <span className={`chip stage-${stage}`}>{CRM_LABELS[stage]}</span>;
}

export function BandDot({ band }: { band: Band }) {
  return <span className={`band-dot band-${band}`} title={BANDS[band].hint}><span className="dot" />{BANDS[band].short}</span>;
}

/** Score as a ring: arc length is the magnitude (one hue), the number sits inside in text ink. */
export function ScoreRing({ score, size = 34 }: { score: number; size?: number }) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const tier = score >= 80 ? "hot" : score >= 60 ? "warm" : "cool";
  return (
    <span className={`ring ${tier}`} style={{ width: size, height: size }} title={`Score ${score}/100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="track" />
        <circle cx={size / 2} cy={size / 2} r={r} className="arc" strokeDasharray={`${(c * Math.max(2, score)) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span className="v">{score}</span>
    </span>
  );
}

export function ScoreMeter({ score }: { score: number }) {
  return (
    <span className="score" title={`Score ${score}/100`}>
      <span className="v">{score}</span>
      <span className="meter" aria-hidden="true"><i style={{ width: `${Math.max(2, score)}%` }} /></span>
    </span>
  );
}

/** Widths the user dragged the Leads columns to, kept in this browser. */
export type ColumnVar = "--list-w" | "--side-w";
const WIDTH_LIMITS: Record<ColumnVar, [number, number]> = { "--list-w": [300, 720], "--side-w": [260, 560] };
const MIN_MAIN = 440; // room always left for the lead itself
const storeKey = (name: ColumnVar) => `ar:${name}`;

export function restoreColumnWidths(host: HTMLElement) {
  for (const name of Object.keys(WIDTH_LIMITS) as ColumnVar[]) {
    const w = Number(localStorage.getItem(storeKey(name)));
    if (w) host.style.setProperty(name, `${w}px`);
  }
}

/** A draggable divider on one edge of a Leads column. Drag, use the arrow keys, or double-click to reset. */
export function ColumnResizer({ name, edge, label }: { name: ColumnVar; edge: "left" | "right"; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const host = () => ref.current?.closest<HTMLElement>(".inbox") ?? null;
  const columnWidth = () => ref.current?.parentElement?.getBoundingClientRect().width ?? 0;
  const clamp = (w: number) => {
    const h = host();
    const [lo, hi] = WIDTH_LIMITS[name];
    if (!h) return Math.round(Math.min(hi, Math.max(lo, w)));
    // The other draggable column, if it's showing, also takes room from the lead.
    const other = h.querySelector<HTMLElement>(`.resizer:not([data-name="${name}"])`);
    const otherW = other && other.offsetParent ? other.parentElement!.getBoundingClientRect().width : 0;
    const room = h.getBoundingClientRect().width - otherW - MIN_MAIN;
    return Math.round(Math.max(lo, Math.min(hi, room, w)));
  };
  const apply = (w: number, save: boolean) => {
    const v = clamp(w);
    host()?.style.setProperty(name, `${v}px`);
    setWidth(v);
    if (save) localStorage.setItem(storeKey(name), String(v));
  };
  const reset = () => { host()?.style.removeProperty(name); localStorage.removeItem(storeKey(name)); setWidth(null); };
  const sign = edge === "right" ? 1 : -1; // moving the divider right grows a left-hand column

  return (
    <div
      ref={ref}
      className={`resizer ${edge}`}
      data-name={name}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={WIDTH_LIMITS[name][0]}
      aria-valuemax={WIDTH_LIMITS[name][1]}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic events have no pointer to capture */ }
        drag.current = { x: e.clientX, w: columnWidth() };
        document.body.classList.add("resizing");
      }}
      onPointerMove={(e) => { if (drag.current) apply(drag.current.w + sign * (e.clientX - drag.current.x), false); }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        apply(drag.current.w + sign * (e.clientX - drag.current.x), true);
        drag.current = null;
        document.body.classList.remove("resizing");
      }}
      onPointerCancel={() => { drag.current = null; document.body.classList.remove("resizing"); }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          apply(columnWidth() + sign * (e.key === "ArrowRight" ? step : -step), true);
        } else if (e.key === "Home" || e.key === "Escape") { e.preventDefault(); reset(); }
      }}
    />
  );
}
