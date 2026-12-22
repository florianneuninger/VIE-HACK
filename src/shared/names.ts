/** Given names for agents. Short, easy to say in a stand-up, not a teammate's name. */
export const NAMES = [
  "Wren", "Pixel", "Otto", "Juno", "Mango", "Fig", "Biscuit", "Koda", "Pepper", "Tofu",
  "Ziggy", "Clover", "Moss", "Nori", "Pico", "Quill", "Rusty", "Sable", "Tango", "Umber",
  "Waffle", "Yuzu", "Bramble", "Cosmo", "Dill", "Echo", "Fable", "Gizmo", "Hazel", "Inky",
  "Jasper", "Kiwi", "Lotus", "Maple", "Nimbus", "Olive", "Pogo", "Radish", "Sorrel", "Truffle",
  "Vesper", "Widget", "Acorn", "Bean", "Comet", "Dumpling", "Ember", "Fennel", "Ginger", "Huckle",
  "Iggy", "Jolly", "Kelp", "Lemon", "Miso", "Nugget", "Orbit", "Pesto", "Rocket", "Sprout",
  "Turnip", "Velvet", "Whisk", "Apricot", "Bolt", "Cricket", "Dot", "Flint", "Gumbo", "Hopper",
  "Jellybean", "Kernel", "Latte", "Marble", "Noodle", "Peanut", "Ripple", "Saffron", "Tumble", "Zest",
] as const;

/** An agent's face is drawn from this number, so the same name always gets the same face. */
export function seedOf(text: string): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2246822507);
  return (hash ^ (hash >>> 13)) >>> 0;
}

/** How many colours faces come in. The colour is the first thing the seed decides. */
export const FACE_COLOURS = 7;
export const colourOf = (name: string): number => seedOf(name) % FACE_COLOURS;

/** A name nobody in `taken` uses, in a colour few of them have. Falls back to "Wren 2" once the list runs out. */
export function pickName(taken: ReadonlySet<string>, random: () => number = Math.random): string {
  const used = new Array<number>(FACE_COLOURS).fill(0);
  for (const name of taken) used[colourOf(name)]! += 1;
  const unused = NAMES.filter((name) => !taken.has(name));
  const rarest = Math.min(...unused.map((name) => used[colourOf(name)]!));
  const free = unused.filter((name) => used[colourOf(name)] === rarest);
  if (free.length > 0) return free[Math.floor(random() * free.length)] ?? free[0]!;
  for (let round = 2; ; round += 1) {
    const again = NAMES.find((name) => !taken.has(`${name} ${round}`));
    if (again) return `${again} ${round}`;
  }
}

export function slugify(text: string, max = 40): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max + 1);
  const edge = cut.lastIndexOf("-");
  return (edge > max / 2 ? cut.slice(0, edge) : slug.slice(0, max)).replace(/-+$/g, "");
}

/** The first sentence of a request, short enough for a card. */
export function titleFrom(prompt: string, max = 72): string {
  const line = prompt
    .split("\n")
    .map((part) => part.replace(/^[#>*\-\s]+/, "").trim())
    .find((part) => part.length > 0) ?? "Untitled";
  const sentence = /^(.{12,}?[.!?])(\s|$)/.exec(line)?.[1] ?? line;
  const clean = sentence.replace(/[.\s]+$/, "");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const edge = cut.lastIndexOf(" ");
  return `${(edge > max / 2 ? cut.slice(0, edge) : cut).trimEnd()}…`;
}

/**
 * Whether git would take this as the name of a branch, by the rules of `git check-ref-format`.
 * Names travel to other people's computers and end up in git commands there. "--upload-pack=…" or "+a:b" would be
 * read as an option or as an order to overwrite a branch.
 */
export function isBranchName(name: string): boolean {
  if (name.length === 0 || name.length > 200 || name === "@" || name.startsWith("-") || name.endsWith(".")) return false;
  if (/[\x00-\x20\x7f~^:?*[\\]|\.\.|@\{/.test(name)) return false;
  return name.split("/").every((part) => part.length > 0 && !part.startsWith(".") && !part.endsWith(".lock"));
}

/** An address other computers can clone from. A path on someone's disk is not one. */
export const isRemote = (address: string): boolean => /^(https?:\/\/|ssh:\/\/|[\w.][\w.-]*@[\w.][\w.-]*:)[^\s]+$/.test(address);

/** The name of a computer inside a sentence. The server is called “This server”, which is no name to write with a capital there. */
export const inSentence = (name: string) => name.replace(/^This (server|computer)$/, "this $1");
