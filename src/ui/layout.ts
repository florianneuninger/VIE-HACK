/** Where each task sits on the map. */
import type { Task } from "../shared/types.ts";

export const WIDTH = 224;
export const HEIGHT = 74;
const GAP_X = 72;
const GAP_Y = 18;

export interface Place {
  task: Task;
  x: number;
  y: number;
}

/** Each task sits one step to the right of the last thing it waits for. */
export function layOut(tasks: Task[]): { places: Map<string, Place>; width: number; height: number } {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const depths = new Map<string, number>();
  const depth = (task: Task, seen: Set<string>): number => {
    const known = depths.get(task.id);
    if (known !== undefined) return known;
    if (seen.has(task.id)) return 0;
    seen.add(task.id);
    const before = task.needs.map((id) => byId.get(id)).filter((item) => item !== undefined);
    const value = before.length === 0 ? 0 : 1 + Math.max(...before.map((item) => depth(item, seen)));
    depths.set(task.id, value);
    return value;
  };
  const columns: Task[][] = [];
  for (const task of [...tasks].sort((a, b) => a.number - b.number)) (columns[depth(task, new Set())] ??= []).push(task);
  const leads = new Set(tasks.flatMap((task) => task.needs));
  const places = new Map<string, Place>();
  columns.forEach((column, index) => {
    // Next to what it waits for, so lines cross as little as possible.
    const wish = (task: Task) => {
      const rows = task.needs.map((id) => places.get(id)?.y).filter((y) => y !== undefined);
      return rows.length > 0 ? rows.reduce((sum, y) => sum + y, 0) / rows.length : Number.MAX_SAFE_INTEGER;
    };
    const ordered = index === 0 ? [...column].sort((a, b) => Number(leads.has(b.id)) - Number(leads.has(a.id)) || a.number - b.number) : [...column].sort((a, b) => wish(a) - wish(b) || a.number - b.number);
    let y = 0;
    for (const task of ordered) {
      const wanted = wish(task);
      if (index > 0 && wanted !== Number.MAX_SAFE_INTEGER) y = Math.max(y, wanted);
      places.set(task.id, { task, x: index * (WIDTH + GAP_X), y });
      y += HEIGHT + GAP_Y;
    }
  });
  const rows = [...places.values()];
  return { places, width: Math.max(0, ...rows.map((place) => place.x + WIDTH)), height: Math.max(0, ...rows.map((place) => place.y + HEIGHT)) };
}
