import {
  agents,
  claims,
  demoNow,
  employees,
  events,
  handoffs,
  projects,
  pullRequestOverlaps,
  tasks,
} from "@/src/data/demo";
import type { PlaneState } from "./types";

function shift(iso: string, deltaMs: number): string {
  return new Date(Date.parse(iso) + deltaMs).toISOString();
}

/** Demo board, moved so the same claims are active relative to `now`. */
export function seedState(now: string): PlaneState {
  const delta = Date.parse(now) - Date.parse(demoNow);
  return {
    employees: employees.map((employee) => ({ ...employee })),
    projects: projects.map((project) => ({ ...project, localPath: null })),
    agents: agents.map((agent) => ({ ...agent, parentAgentId: null })),
    claims: claims.map((claim) => ({
      ...claim,
      files: [...claim.files],
      createdAt: shift(claim.createdAt, delta),
      expiresAt: shift(claim.expiresAt, delta),
    })),
    tasks: tasks.map((task) => ({ ...task, needs: [] })),
    events: events.map((event) => ({ ...event, files: [...event.files], at: shift(event.at, delta) })),
    handoffs: handoffs.map((note) => ({
      ...note,
      files: [...note.files],
      createdAt: shift(note.createdAt, delta),
    })),
    pullRequestOverlaps: pullRequestOverlaps.map((overlap) => ({
      ...overlap,
      files: [...overlap.files],
      pullRequests: [
        { ...overlap.pullRequests[0] },
        { ...overlap.pullRequests[1] },
      ] as PlaneState["pullRequestOverlaps"][number]["pullRequests"],
    })),
    delegations: [],
    messages: [],
  };
}
