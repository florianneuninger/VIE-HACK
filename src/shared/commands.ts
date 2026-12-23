/** What people type after a slash, and what of it the app does itself. */
import { LEASHES, type Ability, type Command, type Harness, type Leash } from "./types.ts";

/** "/plan fix the login" → ["plan", "fix the login"]. Null for a path like /usr/bin, and for everything else. */
export function commandIn(text: string): { name: string; rest: string } | null {
  const match = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return match && { name: match[1]!.toLowerCase(), rest: (match[2] ?? "").trim() };
}

const NAMES: Record<string, string> = { minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra" };
export const effortLabel = (effort: string): string => NAMES[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);

/** What a program can be set to with this model. Without one, its own first choice counts. */
export function effortsOf(harness: Harness | undefined, model: string | null): string[] {
  const models = harness?.models ?? [];
  return (models.find((item) => item.id === (model ?? "default")) ?? (model === null ? models[0] : undefined))?.efforts ?? [];
}

/** Works in the app, whatever the program: these have buttons and views of their own. */
interface Own extends Command {
  /** Only for programs that can do it. */
  needs?: Ability | "effort" | "model" | "leash";
  /** Only in a conversation, not when starting one. */
  inside?: true;
}

export const OWN: readonly Own[] = [
  { name: "plan", about: "Shows a plan first and waits for your OK", hint: "<what to do>", needs: "plan" },
  { name: "btw", about: "Ask something on the side while it works", hint: "<question>", needs: "aside", inside: true },
  { name: "effort", about: "How hard it thinks", hint: "<level>", needs: "effort" },
  { name: "model", about: "Picks another model", hint: "<name>", needs: "model" },
  { name: "permissions", about: "How freely it works", hint: "<how>", needs: "leash" },
  { name: "context", about: "How much room is left in the conversation", needs: "gauge", inside: true },
  { name: "usage", about: "How much of the subscription is used", needs: "gauge", inside: true },
  { name: "mcp", about: "Which tool servers it is connected to", needs: "gauge", inside: true },
  { name: "compact", about: "Sums up the conversation to make room", hint: "<what to keep>", needs: "compact", inside: true },
  { name: "clear", about: "Forgets the conversation, keeps the changes", inside: true },
  { name: "diff", about: "Shows what it changed", inside: true },
  { name: "rename", about: "Gives the task another title", hint: "<title>", inside: true },
  { name: "stop", about: "Stops it where it is", inside: true },
];

/** Other names for the same thing, the way the programs call them. */
export const SAME: Record<string, string> = { status: "context", cost: "usage", stats: "usage", new: "clear", reset: "clear", approvals: "permissions" };

/** These only do something in a terminal, or belong to the program itself. Typed out, they still go through. */
const NOT_HERE = new Set(["agents", "color", "fast", "focus", "heapdump", "workflow-launch-exec"]);

export const hasLeash = (harness: Harness | undefined): boolean => harness !== undefined && harness.id !== "practice" && !harness.custom;

/** Can this program, with this model, do that? */
export function isThere({ needs }: Own, harness: Harness | undefined, model: string | null): boolean {
  if (needs === undefined) return true;
  if (needs === "effort") return effortsOf(harness, model).length > 0;
  if (needs === "model") return (harness?.models.length ?? 0) > 1;
  if (needs === "leash") return hasLeash(harness);
  return harness?.can?.includes(needs) ?? false;
}

/** Everything to choose from: what the app does, then what the program brings along. */
export function commandsFor(harness: Harness | undefined, model: string | null, inside: boolean, theirs: Command[]): Command[] {
  const there = OWN.filter((command) => isThere(command, harness, model));
  const own = there.filter((command) => inside || !command.inside).map(({ name, about, hint }) => ({ name, about, ...(hint && { hint }) }));
  const names = new Set(there.map((command) => command.name));
  const taken = new Set([...names, ...Object.keys(SAME).filter((name) => names.has(SAME[name]!))]);
  return [
    ...own,
    ...theirs.filter(({ name }) => {
      if (taken.has(name) || NOT_HERE.has(name) || name.startsWith("__")) return false;
      // Two with one name could not be told apart.
      taken.add(name);
      return true;
    }),
  ];
}

const LEASH_WORDS: Record<string, Leash> = { ask: "short", short: "short", edit: "normal", normal: "normal", free: "off", off: "off" };
export const leashIn = (word: string): Leash | null => LEASH_WORDS[word.toLowerCase()] ?? null;

/** The best fitting first: how it begins counts more than what is in the middle or in the description. */
export function find(commands: Command[], typed: string, most = 8): Command[] {
  const wanted = typed.toLowerCase();
  const rank = ({ name, about }: Command) => (name === wanted ? 0 : name.startsWith(wanted) ? 1 : name.split(/[-:_]/).some((part) => part.startsWith(wanted)) ? 2 : wanted.length > 2 && about.toLowerCase().includes(wanted) ? 3 : 9);
  return commands
    .map((command, at) => ({ command, at, rank: rank(command) }))
    .filter((item) => item.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .slice(0, most)
    .map((item) => item.command);
}

export interface Value {
  value: string;
  label: string;
  help?: string;
}

export const PLAN_HELP = "It looks around, shows you a plan, and changes nothing before you say yes.";
const LEASH_WORD: Record<Leash, string> = { short: "ask", normal: "edit", off: "free" };

/** What can stand behind "/effort" and the like. Empty when anything can. */
export function valuesOf(name: string, harness: Harness | undefined, model: string | null): Value[] {
  const own = OWN.find((command) => command.name === (SAME[name] ?? name));
  if (!own || !isThere(own, harness, model)) return [];
  if (own.name === "effort") return [{ value: "default", label: "Default effort", help: "Whatever is usual for it" }, ...effortsOf(harness, model).map((value) => ({ value, label: effortLabel(value) }))];
  if (own.name === "model") return [...(harness!.models.some((item) => item.id === "default") ? [] : [{ value: "default", label: "Default model" }]), ...harness!.models.map((item) => ({ value: item.id, label: item.label }))];
  if (own.name === "permissions") return [...(harness?.can?.includes("plan") ? [{ value: "plan", label: "Plan first", help: PLAN_HELP }] : []), ...LEASHES.map((item) => ({ value: LEASH_WORD[item.id], label: item.label, help: item.help }))];
  return [];
}

export interface Settings {
  model?: string | null;
  effort?: string | null;
  leash?: Leash;
  planning?: boolean;
}

export type Meant =
  /** Not for the app. Send it the way it is. */
  | { type: "theirs" }
  /** Something is missing behind it. */
  | { type: "more" }
  | { type: "set"; settings: Settings; say?: string; words: string }
  | { type: "do"; name: string; rest: string }
  | { type: "no"; why: string };

/** What someone wants who typed this. */
export function meantBy(text: string, harness: Harness | undefined, model: string | null, inside: boolean): Meant {
  const typed = commandIn(text);
  const name = typed && (SAME[typed.name] ?? typed.name);
  const own = OWN.find((command) => command.name === name);
  if (!typed || !own) return { type: "theirs" };
  const program = harness?.label ?? "This agent";
  const { rest } = typed;
  // It may have a command of its own by that name.
  if (!isThere(own, harness, model)) return ["btw", "effort", "model", "permissions", "plan"].includes(own.name) ? { type: "no", why: `${program} does not have /${own.name}.` } : { type: "theirs" };
  if (own.inside && !inside) return { type: "no", why: `/${own.name} is for an agent that is already at work.` };
  const wanted = rest.toLowerCase();
  if (own.name === "plan") return { type: "set", settings: { planning: true }, say: rest, words: "shows you a plan first" };
  if (own.name === "effort") {
    if (!rest) return { type: "more" };
    if (wanted === "default" || wanted === "auto") return { type: "set", settings: { effort: null }, words: "thinks as hard as usual" };
    const level = effortsOf(harness, model).find((item) => item === wanted || effortLabel(item).toLowerCase() === wanted);
    return level ? { type: "set", settings: { effort: level }, words: `works with ${effortLabel(level).toLowerCase()} effort` } : { type: "no", why: `There is no level called ${rest}. Pick one of: ${effortsOf(harness, model).join(", ")}.` };
  }
  if (own.name === "model") {
    if (!rest) return { type: "more" };
    if (wanted === "default") return { type: "set", settings: { model: null }, words: "uses its default model" };
    const found = harness!.models.find((item) => item.id.toLowerCase() === wanted) ?? harness!.models.find((item) => item.label.toLowerCase().startsWith(wanted));
    return found ? { type: "set", settings: { model: found.id }, words: `uses ${found.label}` } : { type: "no", why: `${program} has no model called ${rest}.` };
  }
  if (own.name === "permissions") {
    if (!rest) return { type: "more" };
    if (wanted === "plan") return { type: "set", settings: { planning: true }, words: "shows you a plan first" };
    const leash = leashIn(wanted);
    return leash ? { type: "set", settings: { leash, planning: false }, words: LEASHES.find((item) => item.id === leash)!.help.replace(/^It /, "").split(/\.(?: |$)/)[0]! } : { type: "no", why: "Pick one of: plan, ask, edit, free." };
  }
  if ((own.name === "btw" || own.name === "rename") && !rest) return { type: "more" };
  return { type: "do", name: own.name, rest };
}
