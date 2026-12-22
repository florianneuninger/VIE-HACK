/** The line over which a page hears everything that changes. */
import type { LiveEvent } from "../shared/types";

/** What comes over it, and `lost` while it is broken. */
export type Heard = LiveEvent | { type: "lost" };

export interface Line {
  /** Makes sure that it still works, for example after the computer slept. */
  look(): void;
  close(): void;
}

/** Opens a line to the server and keeps it open. Runs in a page, or in the worker that all pages of a browser share. */
export function openLine(say: (heard: Heard) => void): Line {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  let every = 20_000;
  let last = 0;
  const open = () => {
    if (over) return;
    last = Date.now();
    source = new EventSource("/api/live");
    source.onmessage = (message) => {
      const event = JSON.parse(message.data as string) as LiveEvent;
      last = Date.now();
      if ("every" in event) every = event.every;
      if (event.type !== "beat") say(event);
    };
    source.onerror = () => {
      source?.close();
      if (over) return;
      say({ type: "lost" });
      timer = setTimeout(open, 1500);
    };
  };
  open();
  // After sleep or a change of network a line can be dead without any error. Then the page would just stand still.
  const look = () => {
    if (over || source?.readyState === EventSource.CLOSED || Date.now() - last < every * 2.5) return;
    source?.close();
    say({ type: "lost" });
    open();
  };
  const watch = setInterval(look, 5000);
  return {
    look,
    close() {
      over = true;
      clearTimeout(timer);
      clearInterval(watch);
      source?.close();
    },
  };
}

/** What a page and the worker say to each other. `here` answers every `look`. */
export type ToWorker = "look" | "bye";
export type FromWorker = Heard | { type: "here" };
