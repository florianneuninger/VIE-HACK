import { ZodError } from "zod";
import { isLocal, personFor, type PersonRow } from "./auth.ts";
import { Oops } from "./oops.ts";

const COOKIE = "crowd_session";

/** Browsers share cookies between all ports of this computer, and a second Crowd Controll may well run on one of them. */
export function cookieName(host: string | null | undefined): string {
  const near = /^(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)$/i.exec(host ?? "");
  return near ? `${COOKIE}_${near[1]}` : COOKIE;
}
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return Response.json(body, { status: init.status ?? 200, headers: { "cache-control": "no-store", ...init.headers } });
}

const MB = 1024 * 1024;
/** What a stranger may send, what someone signed in or an agent may, and what a computer may, with whole diffs in it. */
export const SIZE = { stranger: 20 * 1024, person: 4 * MB, computer: 128 * MB, file: 10 * MB };

/** Reads what was sent, and stops as soon as it is too much, so that nobody can fill the memory. */
export async function bytes(request: Request, max: number): Promise<Buffer> {
  const tooBig = () => new Oops("too_big", "That is too much at once.", 413);
  if (Number(request.headers.get("content-length") ?? 0) > max) throw tooBig();
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let read = await reader?.read(); read && !read.done; read = await reader!.read()) {
    size += read.value.length;
    // Only stops reading. Cancelling would leave the rest stuck in the connection, see drain.ts.
    if (size > max) throw tooBig();
    parts.push(read.value);
  }
  return Buffer.concat(parts);
}

export async function body(request: Request, max: number): Promise<unknown> {
  return JSON.parse((await bytes(request, max)).toString("utf8"));
}

/** Pictures can be looked at. Anything else can only be saved, so that no file ever opens as a page of this server. */
export function fileResponse(request: Request, { id, name, type, data }: { id: string; name: string; type: string; data: Uint8Array }): Response {
  const headers = {
    // Kept, but asked for again each time: who may see it can change.
    "cache-control": "private, no-cache",
    etag: `"${id}"`,
    "content-type": type,
    "content-disposition": `${type.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`)}`,
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-origin",
  };
  if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(data), { headers });
}

export function failed(error: unknown): Response {
  if (error instanceof Oops) return json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof SyntaxError || error instanceof ZodError) return json({ error: "That request was not readable.", code: "invalid" }, { status: 400 });
  console.error(error);
  return json({ error: "Something went wrong on the server. Its log has the details.", code: "internal" }, { status: 500 });
}

export function origin(request: Request): string {
  const fixed = process.env.CROWD_URL?.trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const host = request.headers.get("host") ?? "localhost";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  return `${proto}://${host}`;
}

function hostname(host: string): string {
  return host.replace(/:\d+$/, "").toLowerCase();
}

/** On a personal computer only this computer may talk to the server, also not through a renamed domain. */
export function checkHost(request: Request): void {
  if (!isLocal()) return;
  if (!LOCAL_HOSTS.has(hostname(request.headers.get("host") ?? ""))) {
    throw new Oops("forbidden", "This Crowd Controll only answers on this computer.", 403);
  }
}

/** Stops other websites from acting with this browser's cookie. Neither of the two types can be sent by a plain form. */
export function checkSameSite(request: Request, type: "application/json" | "application/octet-stream" = "application/json"): void {
  checkHost(request);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== type) {
    throw new Oops("invalid", `Send ${type}.`, 415);
  }
  const from = request.headers.get("origin");
  if (from) {
    const allowed = [new URL(origin(request)).host, request.headers.get("host")];
    let host: string | null = null;
    try {
      host = new URL(from).host;
    } catch {
      // "null" and other opaque origins.
    }
    if (!host || !allowed.includes(host)) throw new Oops("forbidden", "Another website tried to use Crowd Controll.", 403);
  } else {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") throw new Oops("forbidden", "Another website tried to use Crowd Controll.", 403);
  }
}

export function sessionToken(request: Request): string | null {
  const wanted = cookieName(request.headers.get("host"));
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === wanted) return value.join("=") || null;
  }
  return null;
}

export function sessionCookie(request: Request, token: string | null): string {
  const secure = origin(request).startsWith("https://") ? "; Secure" : "";
  const life = token ? 60 * 24 * 60 * 60 : 0;
  return `${cookieName(request.headers.get("host"))}=${token ?? ""}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${life}${secure}`;
}

export function signedIn(request: Request): { person: PersonRow; session: string } {
  const session = sessionToken(request);
  const person = personFor(session);
  if (!person || !session) throw new Oops("signed_out", "Sign in first.", 401);
  return { person, session };
}

export function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : null;
}

export function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/** Server-sent events. `open` gets a function to send with and returns what to do when the reader leaves. */
/** How often an open line says something, so that both ends notice when it is dead. */
export const BEAT = Number(process.env.CROWD_BEAT ?? 20_000);

export function eventStream<T>(request: Request, open: (send: (event: T) => void, close: () => void) => () => void, beat?: T): Response {
  const encoder = new TextEncoder();
  let close = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let ended = false;
      const write = (chunk: string) => {
        if (ended) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };
      let leave = () => {};
      const say = (event: T) => write(`data: ${JSON.stringify(event)}\n\n`);
      // Proxies drop connections that stay silent.
      const timer = setInterval(() => (beat ? say(beat) : write(": beat\n\n")), BEAT);
      close = () => {
        if (ended) return;
        ended = true;
        clearInterval(timer);
        leave();
        try {
          controller.close();
        } catch {
          // Already closed by the reader.
        }
      };
      leave = open(say, () => close());
      write(": hi\n\n");
      request.signal.addEventListener("abort", () => close());
    },
    cancel: () => close(),
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
}
