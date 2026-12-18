import { openQuestions } from "./attention.ts";
import { sharedPaths } from "./derive.ts";
import type { Project } from "./types.ts";

export function agentTotals(project: Project): { active: number; total: number } {
  let active = 0;
  let total = 0;
  for (const person of project.people) {
    total += person.agents.length;
    active += person.agents.filter((agent) => agent.status === "active").length;
  }
  return { active, total };
}

/** Counts taken only from the projects currently loaded. Nothing is invented. */
export function overviewTotals(projects: Project[]): {
  projects: number;
  activeAgents: number;
  overlaps: number;
  questions: number;
} {
  return {
    projects: projects.length,
    activeAgents: projects.reduce((sum, project) => sum + agentTotals(project).active, 0),
    overlaps: projects.reduce((sum, project) => sum + sharedPaths(project).size, 0),
    questions: projects.reduce((sum, project) => sum + openQuestions(project).length, 0),
  };
}
