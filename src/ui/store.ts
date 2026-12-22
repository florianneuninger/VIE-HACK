"use client";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { create } from "zustand";
import type { Activity, Agent, Computer, Item, LiveEvent, Lock, Overlap, Person, Project, Snapshot, Task } from "../shared/types";
import { act, patiently, Problem, send, toDoor } from "./api";
import { hear } from "./hear";

type ById<T> = Record<string, T>;

export interface Toast {
  id: number;
  text: string;
  bad: boolean;
}

interface Board {
  ready: boolean;
  online: boolean;
  me: Person;
  team: string;
  server: Snapshot["server"];
  github: string | null;
  people: ById<Person>;
  computers: ById<Computer>;
  projects: ById<Project>;
  tasks: ById<Task>;
  agents: ById<Agent>;
  overlaps: Overlap[];
  locks: Lock[];
  activity: Activity[];
  /** Conversations that are open right now. */
  items: ById<Item[]>;
  /** Which of them have older entries that were not loaded. */
  earlier: ById<boolean>;
  toasts: Toast[];
}

const byId = <T extends { id: string }>(rows: T[]): ById<T> => Object.fromEntries(rows.map((row) => [row.id, row]));

export const useBoard = create<Board>(() => ({
  ready: false,
  online: true,
  me: { id: "", name: "", email: null, role: "viewer", github: null, createdAt: "", lastSeen: null, online: true },
  team: "",
  server: { version: "", local: false, agentsOnServer: true },
  github: null,
  people: {},
  computers: {},
  projects: {},
  tasks: {},
  agents: {},
  overlaps: [],
  locks: [],
  activity: [],
  items: {},
  earlier: {},
  toasts: [],
}));

const set = useBoard.setState;
const get = useBoard.getState;

const without = <T>(rows: ById<T>, id: string): ById<T> => {
  const next = { ...rows };
  delete next[id];
  return next;
};

function withItem(items: Item[], row: Item): Item[] {
  const at = items.findIndex((item) => item.id === row.id);
  if (at < 0) return [...items, row];
  const next = [...items];
  next[at] = row;
  return next;
}

/** Conversations on their way here. What happens in them meanwhile is noted, because the answer may be older than that. */
const underway = new Set<{ agentId: string; events: LiveEvent[] }>();

function apply(event: LiveEvent): void {
  if (event.type === "item" || event.type === "itemGone" || event.type === "delta") {
    const agentId = event.type === "item" ? event.row.agentId : event.agentId;
    for (const load of underway) if (load.agentId === agentId) load.events.push(event);
  }
  if (event.type === "person") {
    set((state) => ({ people: { ...state.people, [event.row.id]: event.row }, me: event.row.id === state.me.id ? event.row : state.me, github: event.row.id === state.me.id ? event.row.github : state.github }));
  } else if (event.type === "computer") set((state) => ({ computers: { ...state.computers, [event.row.id]: event.row } }));
  else if (event.type === "project") set((state) => ({ projects: { ...state.projects, [event.row.id]: event.row } }));
  else if (event.type === "task") set((state) => ({ tasks: { ...state.tasks, [event.row.id]: event.row } }));
  else if (event.type === "agent") set((state) => ({ agents: { ...state.agents, [event.row.id]: event.row } }));
  else if (event.type === "activity") set((state) => ({ activity: [event.row, ...state.activity].slice(0, 60) }));
  else if (event.type === "team") set({ team: event.name });
  else if (event.type === "gone") {
    const { what, id } = event;
    if (what === "person") {
      if (id === get().me.id) return toDoor();
      set((state) => ({ people: without(state.people, id) }));
    } else if (what === "computer") set((state) => ({ computers: without(state.computers, id) }));
    else if (what === "task") set((state) => ({ tasks: without(state.tasks, id) }));
    else if (what === "agent") set((state) => ({ agents: without(state.agents, id) }));
    else if (what === "project") {
      set((state) => ({
        projects: without(state.projects, id),
        tasks: Object.fromEntries(Object.entries(state.tasks).filter(([, task]) => task.projectId !== id)),
        agents: Object.fromEntries(Object.entries(state.agents).filter(([, agent]) => agent.projectId !== id)),
      }));
    }
  } else if (event.type === "files") {
    set((state) => ({
      overlaps: [...state.overlaps.filter((item) => item.projectId !== event.projectId), ...event.overlaps],
      locks: [...state.locks.filter((item) => item.projectId !== event.projectId), ...event.locks],
    }));
  } else if (event.type === "item") {
    set((state) => (state.items[event.row.agentId] ? { items: { ...state.items, [event.row.agentId]: withItem(state.items[event.row.agentId]!, event.row) } } : {}));
  } else if (event.type === "itemGone") {
    set((state) => (state.items[event.agentId] ? { items: { ...state.items, [event.agentId]: state.items[event.agentId]!.filter((item) => item.id !== event.itemId) } } : {}));
  } else if (event.type === "delta") {
    set((state) => {
      const items = state.items[event.agentId];
      if (!items) return {};
      const known = items.find((item) => item.id === event.itemId);
      if (known && event.at < (known.text ?? "").length) return {};
      const row: Item = known
        ? { ...known, text: `${known.text ?? ""}${event.text}` }
        : { id: event.itemId, agentId: event.agentId, at: new Date().toISOString(), kind: "agent", text: event.text };
      return { items: { ...state.items, [event.agentId]: withItem(items, row) } };
    });
  }
}

/** Events that arrive while a fresh copy is on its way. They apply on top of it. */
let held: LiveEvent[] | null = null;
let loads = 0;

async function load(): Promise<void> {
  const mine = ++loads;
  // A newer one has started, for example after the connection came back. An older answer must not replace its result.
  const over = () => mine !== loads;
  try {
    const fresh = await patiently(
      () => {
        held = [];
        return send<Snapshot>("/api/state");
      },
      over,
      () => set({ online: false }),
    );
    if (!fresh) return;
    set({
      ready: true,
      online: true,
      me: fresh.me,
      team: fresh.team.name,
      server: fresh.server,
      github: fresh.github?.login ?? null,
      people: byId(fresh.people),
      computers: byId(fresh.computers),
      projects: byId(fresh.projects),
      tasks: byId(fresh.tasks),
      agents: byId(fresh.agents),
      overlaps: fresh.overlaps,
      locks: fresh.locks,
      activity: fresh.activity,
    });
    await Promise.all(Object.keys(get().items).map((agentId) => patiently(() => loadConversation(agentId), () => over() || !get().items[agentId]).catch(() => {})));
  } finally {
    if (!over()) {
      const waiting = held ?? [];
      held = null;
      waiting.forEach(apply);
    }
  }
}

/** Keeps the page in step with the server until the returned function is called. */
export function follow(): () => void {
  const leave = hear((heard) => {
    if (heard.type === "hello") void load().catch(() => {});
    else if (heard.type === "lost") {
      set({ online: false });
      // Signed out looks the same as unreachable from here.
      void send<{ signedIn: boolean }>("/api/door/status").then((door) => !door.signedIn && toDoor(), () => {});
    } else if (held) held.push(heard);
    else apply(heard);
  });
  return () => {
    loads += 1;
    leave();
  };
}

export async function loadConversation(agentId: string): Promise<void> {
  const load = { agentId, events: [] as LiveEvent[] };
  underway.add(load);
  try {
    const { items, more } = await act("conversation", { agentId });
    set((state) => {
      // After a lost connection, keep the older entries someone already asked for.
      const known = state.items[agentId] ?? [];
      const at = known.findIndex((item) => item.id === items[0]?.id);
      return { items: { ...state.items, [agentId]: at > 0 ? [...known.slice(0, at), ...items] : items }, earlier: { ...state.earlier, [agentId]: at > 0 ? (state.earlier[agentId] ?? more) : more } };
    });
  } finally {
    underway.delete(load);
  }
  load.events.forEach(apply);
}

export async function loadEarlier(agentId: string): Promise<void> {
  const first = get().items[agentId]?.[0];
  if (!first) return;
  const { items, more } = await act("conversation", { agentId, before: first.id });
  if (get().items[agentId]?.[0]?.id !== first.id) return;
  // What someone is reading stays where it is while text appears above it.
  const box = document.querySelector(".agent-scroll");
  const below = box ? box.scrollHeight - box.scrollTop : 0;
  flushSync(() => set((state) => ({ items: { ...state.items, [agentId]: [...items, ...state.items[agentId]!] }, earlier: { ...state.earlier, [agentId]: more } })));
  if (box) box.scrollTop = box.scrollHeight - below;
}

export function closeConversation(agentId: string): void {
  set((state) => ({ items: without(state.items, agentId) }));
}

/** What someone is writing stays there until it is sent, also when they look at something else in between. */
export function useDraft(key: string): [string, (next: string | ((now: string) => string)) => void] {
  const place = `crowd.draft.${key}`;
  const [text, setText] = useState(() => (typeof sessionStorage === "undefined" ? "" : (sessionStorage.getItem(place) ?? "")));
  useEffect(() => {
    if (text) sessionStorage.setItem(place, text);
    else sessionStorage.removeItem(place);
  }, [place, text]);
  return [text, setText];
}

/** The same for lists: files that go along, and comments on the code. */
export function useKept<T>(key: string): [T[], (next: (now: T[]) => T[]) => void] {
  const place = `crowd.${key}`;
  const [list, setList] = useState<T[]>(() => (typeof sessionStorage === "undefined" ? [] : (JSON.parse(sessionStorage.getItem(place) ?? "[]") as T[])));
  useEffect(() => {
    if (list.length > 0) sessionStorage.setItem(place, JSON.stringify(list));
    else sessionStorage.removeItem(place);
  }, [place, list]);
  return [list, setList];
}

let toastId = 0;
export function toast(text: string, bad = false): void {
  const id = ++toastId;
  set((state) => ({ toasts: [...state.toasts.slice(-2), { id, text, bad }] }));
  setTimeout(() => dropToast(id), bad ? 8000 : 4000);
}

export function dropToast(id: number): void {
  set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
}

/** Runs something that may fail, and tells the person when it does. */
export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    toast(error instanceof Problem ? error.message : "Something went wrong. Try again.", true);
    if (!(error instanceof Problem)) console.error(error);
    return undefined;
  }
}
