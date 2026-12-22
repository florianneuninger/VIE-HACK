"use client";
import { useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type Theme = "auto" | "light" | "dark";
const listeners = new Set<() => void>();

function paint(): void {
  const theme = stored();
  const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  for (const listener of listeners) listener();
}

const stored = (): Theme => (localStorage.getItem(KEY) as Theme | null) ?? "auto";

export function setTheme(theme: Theme): void {
  localStorage.setItem(KEY, theme);
  paint();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const media = matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", paint);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", paint);
  };
}

export function useTheme(): { theme: Theme; dark: boolean } {
  const theme = useSyncExternalStore(subscribe, stored, () => "auto" as Theme);
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === "dark", () => false);
  return { theme, dark };
}
