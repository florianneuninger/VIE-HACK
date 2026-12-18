"use client";

export function Chrome(props: {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  navOpen: boolean;
  onToggleNav: () => void;
  repo?: string;
  onProjects?: () => void;
}) {
  const { theme, onToggleTheme, navOpen, onToggleNav, repo, onProjects } = props;
  const dark = theme === "dark";

  return (
    <header className="ws-top ws-sans">
      <button
        type="button"
        className="ws-icon-btn"
        aria-expanded={navOpen}
        aria-controls="ws-sidebar"
        aria-label={navOpen ? "Hide projects" : "Show projects"}
        onClick={onToggleNav}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
      {repo ? (
        <nav className="ws-crumbs" aria-label="Breadcrumb">
          <button type="button" onClick={() => onProjects?.()}>
            Projects
          </button>
          <span aria-hidden="true" style={{ color: "var(--fg2)" }}>
            /
          </span>
          <h1>{repo}</h1>
        </nav>
      ) : (
        <h1 className="ws-overview-title">Projects</h1>
      )}
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flex: "0 1 auto" }}>
        <p className="ws-sample">Sample data · not connected</p>
        <button
          type="button"
          className="ws-theme-btn"
          aria-pressed={dark}
          aria-label={dark ? "Dark theme on. Switch to light theme." : "Light theme on. Switch to dark theme."}
          onClick={onToggleTheme}
        >
          {dark ? "Dark" : "Light"}
        </button>
      </div>
    </header>
  );
}
