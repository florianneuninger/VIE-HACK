/** The connections to computers that run agents. */
import type { CustomHarness, Method, Methods, Numbered, Order, Report } from "../shared/protocol.ts";
import { computerRow, connectedComputers, touchAgentsOn, touchComputer } from "./board.ts";
import { runnerBuild } from "./build.ts";
import { all, newId, now, run } from "./db.ts";
import { BEAT } from "./http.ts";
import { Oops } from "./oops.ts";

interface Call {
  computerId: string;
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

interface Link {
  key: string;
  since: number;
  /** How many beats ago it was last heard. Null for an older program that does not answer them. */
  silent: number | null;
  send(order: Numbered): void;
  close(): void;
}

/** What one start of the program was told and has not confirmed yet. */
interface Post {
  run: string;
  last: number;
  orders: Numbered[];
}

interface Shared {
  links: Map<string, Link>;
  calls: Map<string, Call>;
  post: Map<string, Post>;
  watch?: NodeJS.Timeout;
}

const holder = globalThis as unknown as { crowdHub?: Shared };
const hub = (): Shared => (holder.crowdHub ??= { links: new Map(), calls: new Map(), post: new Map() });

export function customHarnesses(): CustomHarness[] {
  return all<{ id: string; label: string; command: string }>("select id, label, command from harnesses order by label").map((row) => ({
    id: row.id,
    label: row.label,
    command: JSON.parse(row.command) as string[],
  }));
}

/** A closed laptop does not say goodbye. Whoever stays silent for three beats is gone. */
function watch(): void {
  hub().watch ??= setInterval(() => {
    for (const link of [...hub().links.values()]) {
      if (link.silent === null) continue;
      link.silent += 1;
      if (link.silent > 3) link.close();
    }
  }, BEAT).unref();
}

/** The computer is there, and has everything up to this order. */
export function heard(computerId: string, from: string | undefined, got: number | undefined): void {
  const link = hub().links.get(computerId);
  if (link && link.silent !== null) link.silent = 0;
  const post = hub().post.get(computerId);
  if (post && post.run === from && got) post.orders = post.orders.filter((order) => order.n! > got);
}

const MOST = 500;

function send(computerId: string, order: Order): void {
  const link = hub().links.get(computerId);
  const post = hub().post.get(computerId);
  if (!post || order.type === "hello" || order.type === "ping") return link?.send(order);
  // Only the newest of these counts.
  if (order.type === "leash" || order.type === "locks") post.orders = post.orders.filter((old) => old.type !== order.type || old.agentId !== order.agentId);
  const numbered = { ...order, n: ++post.last };
  post.orders = [...post.orders, numbered].slice(-MOST);
  link?.send(numbered);
}

/** Returns the function to call when the connection ends. `from` says which orders the computer already has. */
export function connectComputer(computerId: string, say: (order: Numbered) => void, close: () => void, from: { run: string; got: number } | null): () => void {
  const key = newId("lnk");
  hub().links.set(computerId, { key, since: Date.now(), silent: from ? 0 : null, send: say, close });
  watch();
  // Another start of the program knows nothing about the old orders: its agents are gone, and it says so.
  if (!from) hub().post.delete(computerId);
  else if (hub().post.get(computerId)?.run !== from.run) hub().post.set(computerId, { run: from.run, last: from.got, orders: [] });
  heard(computerId, from?.run, from?.got);
  connectedComputers().add(computerId);
  run("update computers set last_seen = ? where id = ?", now(), computerId);
  // First what got lost on the way, so that the computer already counts it when it says what it is working on.
  for (const order of hub().post.get(computerId)?.orders ?? []) if (order.type !== "call" || hub().calls.has(order.id)) say(order);
  say({ type: "hello", computerId, custom: customHarnesses(), build: runnerBuild(), beat: BEAT });
  touchComputer(computerId);
  touchAgentsOn(computerId);
  return () => {
    // A newer connection from the same computer already took over.
    if (hub().links.get(computerId)?.key !== key) return;
    hub().links.delete(computerId);
    connectedComputers().delete(computerId);
    run("update computers set last_seen = ? where id = ?", now(), computerId);
    for (const [id, call] of hub().calls) {
      if (call.computerId !== computerId) continue;
      clearTimeout(call.timer);
      hub().calls.delete(id);
      call.reject(new Oops("offline", "The computer disconnected before it finished. Try again.", 503));
    }
    touchComputer(computerId);
    touchAgentsOn(computerId);
  };
}

/** It no longer belongs here. Nothing more is said to it, and nothing is kept for it. */
export function disconnect(computerId: string): void {
  hub().links.get(computerId)?.close();
  hub().post.delete(computerId);
}

export function isConnected(computerId: string): boolean {
  return hub().links.has(computerId);
}

export const connectedSince = (computerId: string): number | undefined => hub().links.get(computerId)?.since;

export function tell(computerId: string, order: Order): void {
  const link = hub().links.get(computerId);
  if (!link) {
    const row = computerRow(computerId);
    throw new Oops(
      "offline",
      row.is_server === 1
        ? "The part of this server that runs agents is still starting. Try again in a moment."
        : `${row.name} is offline. Turn it on, or start Crowd Controll there again.`,
      503,
    );
  }
  send(computerId, order);
}

/** Like `tell`, but a computer that is offline just hears it when it is back. */
export function mention(computerId: string, order: Order): void {
  send(computerId, order);
}

export function ask<M extends Method>(computerId: string, method: M, params: Methods[M]["params"], timeoutMs = 60_000): Promise<Methods[M]["result"]> {
  return new Promise((resolve, reject) => {
    const id = newId("cal");
    const timer = setTimeout(() => {
      hub().calls.delete(id);
      reject(new Oops("timeout", "The computer took too long to answer. Try again.", 504));
    }, timeoutMs);
    hub().calls.set(id, { computerId, resolve: resolve as (value: unknown) => void, reject, timer });
    try {
      tell(computerId, { type: "call", id, method, params });
    } catch (error) {
      clearTimeout(timer);
      hub().calls.delete(id);
      reject(error as Error);
    }
  });
}

export function settleCall(computerId: string, report: Extract<Report, { type: "reply" }>): void {
  const call = hub().calls.get(report.id);
  if (!call || call.computerId !== computerId) return;
  clearTimeout(call.timer);
  hub().calls.delete(report.id);
  if (report.ok) call.resolve(report.result);
  else call.reject(new Oops("computer", report.error));
}
