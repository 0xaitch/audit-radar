"use client";

import { useState } from "react";
import { Moon, Sun } from "./icons.tsx";

export type Theme = "dark" | "light";

/** Dark is the default; the choice is kept in a cookie so the server renders the right theme first time. */
export function ThemeToggle({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const flip = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.cookie = `ar_theme=${next}; path=/; max-age=31536000; samesite=lax`;
    setTheme(next);
  };
  return (
    <button className="btn ghost sm icon" onClick={flip} title={theme === "dark" ? "Light theme" : "Dark theme"} aria-label="Switch theme">
      {theme === "dark" ? <Sun /> : <Moon />}
    </button>
  );
}
