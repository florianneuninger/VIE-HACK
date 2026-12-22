/** Small helpers for text that people type. */

/** Splits like a shell would: spaces separate, quotes keep together. */
export function splitCommand(text: string): string[] {
  return [...text.matchAll(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)].map(([part]) => part.replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => a ?? b ?? ""));
}

/** Every word has to appear somewhere. A match at the start of the label ranks first. */
export function matches(query: string, label: string, help = ""): number {
  const text = `${label} ${help}`.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.every((word) => text.includes(word))) return 0;
  return label.toLowerCase().startsWith(words[0] ?? "") ? 2 : 1;
}
