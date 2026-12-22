import type { LiveEvent } from "../shared/types.ts";

interface Listener {
  personId: string;
  /** The session it was opened with, as the database keeps it. */
  session: string;
  send(event: LiveEvent): void;
  close(): void;
}

interface Shared {
  listeners: Set<Listener>;
  /** Called when someone opens their first or closes their last window. */
  onPresence: ((personId: string) => void) | null;
}

const holder = globalThis as unknown as { crowdLive?: Shared };
const live = (): Shared => (holder.crowdLive ??= { listeners: new Set(), onPresence: null });

export function isOnline(personId: string): boolean {
  for (const listener of live().listeners) if (listener.personId === personId) return true;
  return false;
}

export function onPresence(handler: (personId: string) => void): void {
  live().onPresence = handler;
}

export function listen(listener: Listener): () => void {
  const first = !isOnline(listener.personId);
  live().listeners.add(listener);
  if (first) live().onPresence?.(listener.personId);
  return () => {
    live().listeners.delete(listener);
    if (!isOnline(listener.personId)) live().onPresence?.(listener.personId);
  };
}

/** Whoever is signed out hears nothing more, also on a page that stays open. */
export function hangUp(over: (session: string) => boolean): void {
  for (const listener of [...live().listeners]) if (over(listener.session)) listener.close();
}

/** The same event for everyone, or one made for each person. Return null to skip them. */
export function publish(event: LiveEvent | ((personId: string) => LiveEvent | null)): void {
  for (const listener of live().listeners) {
    const made = typeof event === "function" ? event(listener.personId) : event;
    if (made) listener.send(made);
  }
}
