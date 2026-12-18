"use client";
import { PRODUCT_NAME } from "@/src/product";

export function Chrome(props: {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  repo?: string;
  onProjects?: () => void;
  setupHref?: string;
  status?: string;
}) {
  const { theme, onToggleTheme, repo, onProjects, setupHref } = props;
  const dark = theme === "dark";

  return (
    <header
      className={`ws-sans ws-chrome t-${theme}`}
      style={{
        minHeight: 44,
        height: "auto",
        flex: "0 0 auto",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 10,
        rowGap: 6,
        padding: "6px 16px",
        background: "var(--chrome)",
        borderBottom: "1px solid var(--line)",
        color: "var(--fg)",
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <style>{`.ws-chrome-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.vie-desktop .ws-chrome{-webkit-app-region:drag;user-select:none}.vie-desktop .ws-chrome a,.vie-desktop .ws-chrome button,.vie-desktop .ws-chrome input{-webkit-app-region:no-drag}.vie-darwin .ws-chrome-dots{visibility:hidden}`}</style>
      <div aria-hidden="true" className="ws-chrome-dots" style={{ display: "flex", gap: 8, marginRight: 6 }}>
        <span style={dot} />
        <span style={dot} />
        <span style={dot} />
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
          fontWeight: 500,
          color: "var(--fg2)",
          whiteSpace: "nowrap",
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 18,
            height: 18,
            borderRadius: 3,
            border: "1.5px dashed var(--fg3)",
            boxSizing: "border-box",
            display: "inline-block",
            flex: "0 0 auto",
          }}
        />
        <span>{PRODUCT_NAME}</span>
      </div>
      {repo ? (
        <nav
          aria-label="Breadcrumb"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginLeft: 6,
            paddingLeft: 16,
            borderLeft: "1px solid var(--line)",
            height: 20,
            minWidth: 0,
          }}
        >
          <button type="button" className="ws-chrome-btn" onClick={() => onProjects?.()} style={crumb}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ flex: "0 0 auto", display: "block" }}
            >
              <path d="m14.5 6-6 6 6 6" />
            </svg>
            Projects
          </button>
          <span aria-hidden="true" style={{ color: "var(--fg3)" }}>
            /
          </span>
          <h1
            style={{
              margin: 0,
              fontSize: 13,
              fontWeight: 500,
              color: "var(--fg)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {repo}
          </h1>
        </nav>
      ) : null}
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, flex: "0 0 auto", maxWidth: "100%" }}>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--fg3)" }}>{props.status ?? "Live · this machine"}</p>
        {setupHref ? (
          <a href={setupHref} className="ws-chrome-btn" style={{ height: 32, boxSizing: "border-box", display: "inline-flex", alignItems: "center", borderRadius: 8, border: "1px solid var(--border-strong, var(--line))", background: "var(--panel)", color: "var(--fg)", padding: "0 12px", fontSize: 13, fontWeight: 500, textDecoration: "none" }}>
            Setup
          </a>
        ) : null}
        <button
          type="button"
          className="ws-chrome-btn"
          aria-pressed={dark}
          aria-label={dark ? "Dark theme on. Switch to light theme." : "Light theme on. Switch to dark theme."}
          onClick={onToggleTheme}
          style={{
            height: 32,
            minWidth: 32,
            minHeight: 32,
            boxSizing: "border-box",
            flex: "0 0 auto",
            borderRadius: 8,
            border: "1px solid var(--border-strong, var(--line))",
            background: "var(--panel)",
            color: "var(--fg)",
            padding: "0 12px",
            fontSize: 13,
            fontWeight: 500,
            fontFamily: "inherit",
            cursor: "pointer",
          }}
        >
          {dark ? "Dark" : "Light"}
        </button>
      </div>
    </header>
  );
}

const dot = {
  width: 12,
  height: 12,
  borderRadius: "50%",
  background: "var(--dash)",
  display: "block",
  opacity: 0.6,
} as const;

const crumb = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: 0,
  border: 0,
  background: "transparent",
  fontFamily: "inherit",
  fontSize: 13,
  fontWeight: 500,
  color: "var(--fg2)",
  cursor: "pointer",
  whiteSpace: "nowrap",
} as const;
