"use client";

import { PRODUCT_NAME } from "@/src/product";
import { agentTotals } from "@/src/workspace/overview";
import { sharedPaths } from "@/src/workspace/derive";
import type { Project } from "@/src/workspace/types";

export function Sidebar(props: {
  open: boolean;
  projects: Project[];
  openId: string | null;
  onAll: () => void;
  onOpen: (id: string) => void;
}) {
  const { open, projects, openId, onAll, onOpen } = props;
  return (
    <nav id="ws-sidebar" className="ws-sidebar" data-open={open ? "true" : "false"} aria-label="Projects">
      <div className="ws-side-brand">
        <RelayMark />
        <div className="ws-side-name">
          <strong>{PRODUCT_NAME}</strong>
          <span>Agent out of terminal</span>
        </div>
      </div>
      <div className="ws-side-kicker">Projects</div>
      <button type="button" className="ws-side-item" aria-current={openId === null ? "page" : undefined} onClick={onAll}>
        <span className="ws-side-label">All projects</span>
      </button>
      {projects.map((project) => {
        const { active, total } = agentTotals(project);
        const overlaps = sharedPaths(project).size;
        return (
          <button
            key={project.id}
            type="button"
            className="ws-side-item"
            aria-current={openId === project.id ? "page" : undefined}
            onClick={() => onOpen(project.id)}
          >
            <span className="ws-dot" data-on={active > 0 ? "true" : "false"} aria-hidden="true" />
            <span className="ws-side-label">{project.name}</span>
            {overlaps > 0 ? (
              <span className="ws-side-badge" aria-label={`Overlap on ${overlaps === 1 ? "1 file" : `${overlaps} files`}`}>
                <WarningIcon />
                Overlap
              </span>
            ) : (
              <span className="sr-only">{total === 0 ? "No agents" : active > 0 ? "Active" : "Idle"}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

function RelayMark() {
  return (
    <svg className="ws-side-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="M8 20.5c3.2-6 6.2-6 9.2 0" fill="none" stroke="var(--on-btn)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="21.5" cy="12" r="3" fill="var(--on-btn)" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4.2 2.9 20.2a1.15 1.15 0 0 0 1 1.73h16.2a1.15 1.15 0 0 0 1-1.73L12 4.2z" />
      <path d="M12 10v4.4" />
      <path d="M12 17.3h.01" />
    </svg>
  );
}
