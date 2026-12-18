import type { NextRequest } from "next/server";
import { requireIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { ControlPlaneError } from "./errors";
import { readControlPlane } from "./store";

/** Set by the host when this app is published. Never set it locally. */
export function hostedApp(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export async function allowControlPlane(request: NextRequest): Promise<VerifiedIdentity | Response> {
  return requireIdentity(request);
}

export function employeeForViewer(
  employees: { id: string; name: string; handle: string }[],
  viewer: { kind: string; name: string; email: string },
): string | null {
  if (viewer.kind !== "person") return null;
  const emailName = viewer.email.split("@")[0]?.trim().toLowerCase() ?? "";
  const name = viewer.name.trim().toLowerCase();
  const byHandle = employees.find((employee) => employee.handle.toLowerCase() === emailName && emailName.length > 0);
  if (byHandle) return byHandle.id;
  const byFullName = employees.find((employee) => employee.name.trim().toLowerCase() === name && name.length > 0);
  if (byFullName) return byFullName.id;
  const byFirstName = employees.filter((employee) => {
    const first = employee.name.trim().toLowerCase().split(/\s+/)[0] ?? "";
    return first.length > 0 && first === name;
  });
  return byFirstName.length === 1 ? byFirstName[0].id : null;
}

/** A hosted viewer may act only as their own agent. Local callers keep the token check. */
export async function assertOwnsAgent(identity: VerifiedIdentity, agentId: string | undefined, dataPath: string, now: string): Promise<void> {
  if (!hostedApp() || !agentId) return;
  if (identity.kind !== "person") {
    throw new ControlPlaneError("forbidden", "An API key cannot act as an agent.");
  }
  const state = await readControlPlane(dataPath, now);
  const employeeId = employeeForViewer(state.employees, identity);
  if (!employeeId) throw new ControlPlaneError("forbidden", "This account is not on the project.");
  const agent = state.agents.find((item) => item.id === agentId);
  if (!agent || agent.employeeId !== employeeId) {
    throw new ControlPlaneError("forbidden", "That agent belongs to someone else.");
  }
}
