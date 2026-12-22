/** Turns what an agent did into something short enough to read. */
import type { Item, StepKind } from "../shared/types.ts";
import { count, listOf } from "./look.ts";

type Block = { type: "item"; item: Item } | { type: "steps"; id: string; items: Item[] };

/** Steps in a row become one line. What was said and asked stays apart. */
export function blocksOf(items: Item[]): Block[] {
  const blocks: Block[] = [];
  for (const item of items) {
    if (item.kind === "plan") continue;
    const last = blocks.at(-1);
    if (item.kind !== "step") blocks.push({ type: "item", item });
    else if (last?.type === "steps") last.items.push(item);
    else blocks.push({ type: "steps", id: item.id, items: [item] });
  }
  return blocks;
}

/** "Read 3 files, edited 2 files and ran a command" */
export function summary(items: Item[]): string {
  const many = (kind: StepKind) => items.filter((item) => item.step === kind);
  const files = (kind: StepKind) => new Set(many(kind).map((item) => item.label)).size;
  const some = (number: number, one: string) => (number === 1 ? `a ${one}` : count(number, one));
  const parts = [
    files("read") > 0 && `read ${some(files("read"), "file")}`,
    many("search").length > 0 && (many("search").length === 1 ? "searched once" : `searched ${many("search").length} times`),
    files("edit") > 0 && `changed ${some(files("edit"), "file")}`,
    many("run").length > 0 && `ran ${some(many("run").length, "command")}`,
    many("web").length > 0 && `looked at ${some(many("web").length, "web page")}`,
    many("board").length > 0 && "used the board",
    many("other").length > 0 && `took ${some(many("other").length, "step")}`,
  ].filter((part) => part !== false);
  const text = listOf(parts);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
