"use client";
/** The desktop app around this page, if there is one. The other side is desktop/preload.cjs. */
interface Desktop {
  status(status: { turns: number; working: number }): void;
  notify(note: { title: string; body: string; path: string }): void;
  /** Links the computer the app runs on. False when the person said no. */
  connect(code: string): Promise<boolean>;
  onOpen(listener: (path: string) => void): () => void;
}

export const desktop = (): Desktop | undefined => (typeof window === "undefined" ? undefined : (window as unknown as { crowdDesktop?: Desktop }).crowdDesktop);

const QUIET = "crowd.quiet";
export const isQuiet = (): boolean => localStorage.getItem(QUIET) === "1";
export const setQuiet = (quiet: boolean): void => localStorage.setItem(QUIET, quiet ? "1" : "0");
