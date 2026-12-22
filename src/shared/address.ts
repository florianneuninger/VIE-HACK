const ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+(?:\/[^\s"'<>`)\]]*)?/i;

/** The first address on this very computer in what a program has printed. */
export function addressIn(output: string): string | null {
  return ADDRESS.exec(output)?.[0].replace(/\/\/(0\.0\.0\.0|\[::\])/, "//localhost").replace(/[.,;:]+$/, "") ?? null;
}
