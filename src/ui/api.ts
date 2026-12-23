import type { ActionInput, ActionName, ActionResult } from "../server/rpc";

/** Something went wrong and a person should read why. */
export class Problem extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

const unreachable = () => new Problem("The server does not answer. Check your connection, then try again.", "unreachable");

let leaving = false;
/** To the sign-in page. Whoever signs out hears of it from several sides at once, and one of them is enough. */
export function toDoor(): void {
  if (leaving || location.pathname.startsWith("/enter")) return;
  leaving = true;
  // The browser may bring this very page back, with everything it remembers.
  setTimeout(() => (leaving = false), 5000);
  location.assign("/enter");
}

export async function send<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": body instanceof Blob ? "application/octet-stream" : "application/json" },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      // Reading is quick. Merging or copying a project may take its time.
      signal: body === undefined ? AbortSignal.timeout(30_000) : undefined,
    });
  } catch {
    throw unreachable();
  }
  const read = (await response.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  // An answer that broke off on the way says nothing. Taken for an empty one, it would bring down the page that reads it.
  if (response.ok && read === null) throw unreachable();
  if (response.ok) return read!;
  const result = read ?? ({} as { error?: string; code?: string });
  // What stands in front of the server answers while it restarts.
  if (!result.code && response.status >= 502) throw unreachable();
  if (result.code === "signed_out") toDoor();
  throw new Problem(result.error ?? "The server could not answer that.", result.code ?? "unknown");
}

/**
 * Reads something, and keeps trying for as long as the server cannot be reached.
 * Ends with null once `over` says that nobody waits for it any more.
 */
export async function patiently<T>(read: () => Promise<T>, over: () => boolean, onFail?: () => void): Promise<T | null> {
  for (let pause = 1000; ; pause = Math.min(pause * 2, 15_000)) {
    try {
      const result = await read();
      return over() ? null : result;
    } catch (error) {
      if (over()) return null;
      if (!(error instanceof Problem) || error.code !== "unreachable") throw error;
      onFail?.();
      await new Promise((done) => setTimeout(done, pause));
      if (over()) return null;
    }
  }
}

/** Every action the server offers, typed end to end. */
export function act<N extends ActionName>(name: N, input: ActionInput<N>): Promise<ActionResult<N>> {
  return send(`/api/do/${name}`, input);
}
