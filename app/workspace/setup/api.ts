/** Client calls for the setup ops. Same auth as the workspace: session cookie, then JSON ops. */

export class SetupApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "SetupApiError";
    this.code = code;
    this.status = status;
  }
}

let session: Promise<void> | null = null;

async function openSession(): Promise<void> {
  const response = await fetch("/api/control-plane/session", { cache: "no-store" });
  let payload: { authenticated?: boolean; error?: string; code?: string } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    /* An empty or HTML body is handled below. */
  }
  if (!response.ok || payload.authenticated !== true) {
    throw new SetupApiError(
      payload.error ?? "The workspace server did not accept this page.",
      payload.code ?? "session",
      response.status,
    );
  }
}

export function ensureSession(): Promise<void> {
  if (!session) {
    session = openSession().catch((error: unknown) => {
      session = null;
      throw error;
    });
  }
  return session;
}

function readable(op: string, status: number, payload: { error?: string; code?: string } | null): SetupApiError {
  const code = payload?.code ?? `http_${status}`;
  if (code === "unknown_op") {
    return new SetupApiError(
      `This workspace server does not support "${op}" yet. Update the app and restart it.`,
      code,
      status,
    );
  }
  return new SetupApiError(payload?.error ?? `The workspace server answered ${status}.`, code, status);
}

export async function setupOp<T>(op: string, body: Record<string, unknown> = {}, retried = false): Promise<T> {
  await ensureSession();
  let response: Response;
  try {
    response = await fetch("/api/control-plane", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, op }),
    });
  } catch {
    throw new SetupApiError("The workspace server is not reachable.", "network", 0);
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (response.status === 401 && !retried) {
    session = null;
    return setupOp<T>(op, body, true);
  }
  if (!response.ok) throw readable(op, response.status, payload as { error?: string; code?: string } | null);
  return payload as T;
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
