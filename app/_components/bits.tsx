"use client";

import { useState } from "react";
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

export function ScoreMeter({ score }: { score: number }) {
  return (
    <span className="score" title={`Score ${score}/100`}>
      <span className="v">{score}</span>
      <span className="meter" aria-hidden="true"><i style={{ width: `${Math.max(2, score)}%` }} /></span>
    </span>
  );
}
