/**
 * A request can be refused before all of it has arrived. What is left would stay in the connection, and the next
 * request behind it would hang. Behind a proxy that next request belongs to someone else.
 */
import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";

/** More than this is not worth waiting for. The connection ends instead. */
const MOST = 32 * 1024 * 1024;

const holder = globalThis as { crowdDrain?: boolean };

export function drainRefused(): void {
  if (holder.crowdDrain) return;
  holder.crowdDrain = true;
  subscribe("http.server.response.finish", (message) => {
    const { request } = message as { request: IncomingMessage };
    if (request.complete) return;
    let left = MOST;
    request.unpipe();
    // Whoever was reading it has given up, and would only hold the rest back.
    request.removeAllListeners("data");
    request.removeAllListeners("readable");
    request.on("data", (chunk: Buffer) => {
      left -= chunk.length;
      if (left < 0) request.socket.destroy();
    });
    request.resume();
  });
}
