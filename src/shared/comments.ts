/** What people write next to single lines of a change. */
import type { CodeComment } from "./types.ts";

export type Side = "deletions" | "additions";
export interface Range {
  start: number;
  side?: Side;
  end: number;
  endSide?: Side;
}

interface Row {
  was: number | null;
  now: number | null;
  text: string;
}

function rowsOf(patch: string): Row[] {
  const rows: Row[] = [];
  let was = 0;
  let now = 0;
  let inside = false;
  for (const line of patch.split("\n")) {
    const start = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (start) [was, now, inside] = [Number(start[1]), Number(start[2]), true];
    else if (!inside) continue;
    else if (line.startsWith("+")) rows.push({ was: null, now: now++, text: line.slice(1) });
    else if (line.startsWith("-")) rows.push({ was: was++, now: null, text: line.slice(1) });
    else if (line.startsWith(" ")) rows.push({ was: was++, now: now++, text: line.slice(1) });
  }
  return rows;
}

const LONGEST = 12;

/** Which lines are meant, in words, and what stands there. The numbers may have moved by the time someone reads it. */
export function quote(patch: string, { start, end, side = "additions", endSide = side }: Range): Pick<CodeComment, "where" | "code"> {
  const rows = rowsOf(patch);
  const find = (line: number, on: Side) => rows.findIndex((row) => (on === "additions" ? row.now : row.was) === line);
  const [from, to] = [find(start, side), find(end, endSide)].sort((a, b) => a - b) as [number, number];
  const words = (numbers: number[]) => (numbers.length > 1 ? `lines ${numbers[0]} to ${numbers.at(-1)}` : `line ${numbers[0]}`);
  if (from < 0) return { where: words([...new Set([start, end])].sort((a, b) => a - b)), code: "" };
  const meant = rows.slice(from, to + 1);
  const now = meant.flatMap((row) => row.now ?? []);
  const plain = now.length === meant.length;
  const code = meant.map((row) => (plain ? row.text : `${row.now === null ? "-" : row.was === null ? "+" : " "} ${row.text}`));
  return {
    where: now.length > 0 ? words(now) : `${words(meant.flatMap((row) => row.was ?? []))} before the change`,
    code: (code.length > LONGEST ? [...code.slice(0, LONGEST - 1), "…"] : code).join("\n"),
  };
}

export const COMMENTS = "Comments on your changes:";

/** The same for an agent, which reads one text. */
export function commentsText(comments: CodeComment[]): string {
  const each = comments.map(({ path, where, code, text }) => [`${path}${where && `, ${where}`}:`, ...(code ? code.split("\n").map((line) => `> ${line}`) : []), text].join("\n"));
  return `${COMMENTS}\n\n${each.join("\n\n")}`;
}
