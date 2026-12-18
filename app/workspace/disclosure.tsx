"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";

export function Disclosure(props: { label: string; children: ReactNode }) {
  const reactId = useId().replace(/:/g, "");
  const buttonId = `ws-acc-${reactId}`;
  const panelId = `ws-acc-panel-${reactId}`;
  const [open, setOpen] = useState(false);

  return (
    <section>
      <h3 style={{ margin: 0, fontSize: 13, fontWeight: 500, lineHeight: 1.4 }}>
        <button type="button" id={buttonId} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((current) => !current)} style={buttonStyle}>
          <Caret open={open} />
          {props.label}
        </button>
      </h3>
      <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!open} style={open ? { marginTop: 8 } : undefined}>
        {props.children}
      </div>
    </section>
  );
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ flex: "0 0 auto", transform: open ? "rotate(90deg)" : "none" }}>
      <path d="M4 2.5 8 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const buttonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 32,
  boxSizing: "border-box",
  padding: "0 10px",
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--panel)",
  color: "var(--fg)",
  font: "inherit",
  fontSize: 13,
  fontWeight: 500,
  textAlign: "left",
  cursor: "pointer",
};
