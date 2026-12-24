"use client";

import { useEffect, useState } from "react";

type T = { id: number; text: string; bad?: boolean };
let push: ((t: Omit<T, "id">) => void) | null = null;

/** Show a short message at the bottom of the screen. */
export function toast(text: string, bad = false) {
  push?.({ text, bad });
}

export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let n = 0;
    push = (t) => {
      const id = ++n;
      setItems((xs) => [...xs, { ...t, id }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.bad ? 6000 : 2800);
    };
    return () => { push = null; };
  }, []);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {items.map((t) => <div key={t.id} className={`toast${t.bad ? " bad" : ""}`}>{t.text}</div>)}
    </div>
  );
}
