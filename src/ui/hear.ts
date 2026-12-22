"use client";
/** Which line a page listens on: one that all tabs share, or one of its own. */
import { openLine, type FromWorker, type Heard, type Line, type ToWorker } from "./line";

/** A worker that stays silent for so long is not coming. */
const PATIENCE = 4000;
/** So long after someone looked away, a page gives back a line of its own. */
const IDLE = 60_000;

/**
 * Browsers allow six connections to one server, over all tabs together, unless it speaks HTTPS. With a line for each,
 * the sixth tab would never load. So one worker holds the line and passes on what it hears.
 */
function sharedLine(say: (heard: Heard) => void, onSilent: () => void): Line {
  const worker = new SharedWorker(new URL("./line-worker.ts", import.meta.url), { name: "line" });
  let silent: ReturnType<typeof setTimeout> | undefined;
  const tell = (what: ToWorker) => worker.port.postMessage(what);
  const close = () => {
    clearTimeout(silent);
    worker.port.onmessage = null;
    worker.onerror = null;
    tell("bye");
    worker.port.close();
  };
  const giveUp = () => {
    close();
    onSilent();
  };
  const look = () => {
    clearTimeout(silent);
    // Out of sight, a phone stops both of them. That says nothing about the worker.
    if (document.visibilityState === "hidden") return;
    silent = setTimeout(giveUp, PATIENCE);
    tell("look");
  };
  worker.onerror = giveUp;
  worker.port.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    clearTimeout(silent);
    if (data.type !== "here") say(data);
  };
  look();
  return { look, close };
}

/** For browsers without shared workers, Chrome on Android for one. */
function ownLine(say: (heard: Heard) => void): Line {
  let line: Line | null = openLine(say);
  let idle: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(idle);
    if (document.visibilityState === "hidden") {
      idle = setTimeout(() => {
        line?.close();
        line = null;
      }, IDLE);
    } else if (line) line.look();
    else line = openLine(say);
  };
  look();
  return {
    look,
    close() {
      clearTimeout(idle);
      line?.close();
    },
  };
}

/** The line of this page, until the returned function is called. */
export function hear(say: (heard: Heard) => void): () => void {
  let line: Line | null = null;
  const own = () => {
    line = ownLine(say);
  };
  const open = () => {
    if (typeof SharedWorker === "undefined") return own();
    try {
      line = sharedLine(say, own);
    } catch {
      own();
    }
  };
  const look = () => line?.look();
  const close = () => {
    line?.close();
    line = null;
  };
  // The browser may keep a page that someone left, and show it again when they come back.
  const back = (event: PageTransitionEvent) => event.persisted && !line && open();
  open();
  document.addEventListener("visibilitychange", look);
  window.addEventListener("online", look);
  window.addEventListener("pagehide", close);
  window.addEventListener("pageshow", back);
  return () => {
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("online", look);
    window.removeEventListener("pagehide", close);
    window.removeEventListener("pageshow", back);
    close();
  };
}
