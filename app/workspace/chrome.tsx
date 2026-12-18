"use client";

export function Chrome(props: {
  repo?: string;
  onProjects?: () => void;
}) {
  const { repo, onProjects } = props;

  return (
    <header
      className="ws-sans t-light"
      style={{
        height: 44,
        flex: "0 0 auto",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "0 16px",
        background: "var(--chrome)",
        borderBottom: "1px solid var(--line)",
        color: "var(--fg)",
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <style>{`.ws-chrome-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}`}</style>
      <div aria-hidden="true" style={{ display: "flex", gap: 8, marginRight: 6 }}>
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
        <span>[Product name]</span>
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
      <p
        style={{
          margin: "0 0 0 auto",
          flex: "0 0 auto",
          fontSize: 12,
          lineHeight: 1.4,
          color: "var(--fg3)",
        }}
      >
        Sample data · not connected
      </p>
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
