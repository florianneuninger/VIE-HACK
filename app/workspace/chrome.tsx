"use client";

export function Chrome(props: {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  navOpen?: boolean;
  onToggleNav?: () => void;
  repo?: string;
  onProjects?: () => void;
  setupHref?: string;
  status?: string;
}) {
  const { theme, onToggleTheme, navOpen = false, onToggleNav, repo, onProjects, setupHref, status } = props;
  const dark = theme === "dark";

  return (
    <header className="ws-top ws-sans">
      <style>{`.vie-desktop .ws-top{-webkit-app-region:drag;user-select:none}.vie-desktop .ws-top a,.vie-desktop .ws-top button,.vie-desktop .ws-top input{-webkit-app-region:no-drag}.vie-darwin .ws-side-brand{padding-top:40px;-webkit-app-region:drag}.vie-darwin .ws-sidebar[data-open="false"] ~ .ws-stage .ws-top,.vie-darwin .ws-top:first-child{padding-left:84px}`}</style>
      {onToggleNav ? (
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
      ) : null}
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
        <p className="ws-sample">{status ?? "Live · this machine"}</p>
        {setupHref ? (
          <a href={setupHref} className="ws-theme-btn" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
            Setup
          </a>
        ) : null}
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
