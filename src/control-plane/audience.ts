import type { NextRequest } from "next/server";
import { requireIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { ControlPlaneError } from "./errors";
import { readControlPlane, type BoardStage } from "./store";

/** Set by the host when this app is published. Never set it locally. */
export function hostedApp(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export async function allowControlPlane(request: NextRequest): Promise<VerifiedIdentity | Response> {
  return requireIdentity(request);
}

export function employeeForViewer(
  employees: { id: string; cursorSub?: string | null }[],
  viewer: { kind: string; sub: string },
): string | null {
  if (viewer.kind !== "person") return null;
  const sub = viewer.sub.trim();
  if (sub.length === 0) return null;
  const matches = employees.filter((employee) => employee.cursorSub === sub);
  return matches.length === 1 ? matches[0].id : null;
}

/** A hosted viewer may act only as the agent bound to their Cursor account. */
export async function assertOwnsAgent(
  identity: VerifiedIdentity,
  agentId: string | undefined,
  dataPath: string,
  now: string,
  stage: BoardStage,
): Promise<void> {
  if (!hostedApp() || !agentId) return;
  if (identity.kind !== "person") {
    throw new ControlPlaneError("forbidden", "An API key cannot act as an agent.");
  }
  const state = await readControlPlane(dataPath, now, stage);
  const employeeId = employeeForViewer(state.employees, identity);
  if (!employeeId) throw new ControlPlaneError("forbidden", "This account is not on the project.");
  const agent = state.agents.find((item) => item.id === agentId);
  if (!agent || agent.employeeId !== employeeId) {
    throw new ControlPlaneError("forbidden", "That agent belongs to someone else.");
  }
}
