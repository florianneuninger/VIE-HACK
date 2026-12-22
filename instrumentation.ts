export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { drainRefused } = await import("./src/server/drain");
  drainRefused();
  const { startBackground } = await import("./src/server/runner");
  startBackground();
}
