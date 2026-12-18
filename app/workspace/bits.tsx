import type { CSSProperties, ReactNode } from "react";
import { claimModeLabel } from "@/src/workspace/attention";
import type { ClaimKind, Harness } from "@/src/workspace/types";

export function harnessMark(harness: Harness): string {
  if (harness === "Claude Code") return "CC";
  if (harness === "Codex") return "CX";
  if (harness === "Grok Build") return "GB";
  const letters = harness.replace(/[^A-Za-z0-9]/g, "");
  return (letters.slice(0, 2) || "AG").toUpperCase();
}

const avatarFill = ["var(--a1)", "var(--a2)", "var(--a3)", "var(--a4)"];
const avatarInk = ["var(--a1f)", "var(--a2f)", "var(--a3f)", "var(--a4f)"];

export function Avatar({ initials, avatar, size = 22, fontSize }: { initials: string; avatar: 1 | 2 | 3 | 4; size?: number; fontSize?: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: 999,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: avatarFill[avatar - 1],
        color: avatarInk[avatar - 1],
        fontSize: fontSize ?? (size < 24 ? 10 : 11),
        fontWeight: 500,
        flex: "0 0 auto",
      }}
    >
      {initials}
    </span>
  );
}

export function Mark({ harness, size = 22 }: { harness: Harness; size?: number }) {
  return (
    <span
      aria-hidden
      className="ws-mono"
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--panel2)",
        border: "1px solid var(--line)",
        color: "var(--fg2)",
        fontSize: 9,
        fontWeight: 500,
        flex: "0 0 auto",
      }}
    >
      {harnessMark(harness)}
    </span>
  );
}

export function StatusDot({ status }: { status: "active" | "idle" | "running" | "done" }) {
  const on = status === "active" || status === "running";
  return (
    <span
      aria-hidden
      style={{
        width: 8,
        height: 8,
        borderRadius: 99,
        boxSizing: "border-box",
        background: on ? "var(--status-active-fg)" : "transparent",
        border: on ? "0" : "1.5px solid var(--fg3)",
        display: "inline-block",
        flex: "0 0 auto",
      }}
    />
  );
}

export function StatusPill({ tone, children }: { tone: "active" | "idle" | "done" | "overlap" | "neutral"; children: ReactNode }) {
  const tones: Record<typeof tone, CSSProperties> = {
    active: { background: "var(--status-active-bg)", color: "var(--status-active-fg)" },
    idle: { background: "var(--status-idle-bg)", color: "var(--status-idle-fg)" },
    done: { background: "var(--status-done-bg)", color: "var(--status-done-fg)" },
    overlap: { background: "var(--status-overlap-bg)", color: "var(--status-overlap-fg)", border: "1px solid var(--border-strong)" },
    neutral: { background: "var(--panel2)", color: "var(--fg2)", border: "1px solid var(--line)" },
  };
  return (
    <span
      style={{
        ...tones[tone],
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        minHeight: 22,
        boxSizing: "border-box",
        padding: "0 8px",
        borderRadius: 999,
        fontSize: 13,
        fontWeight: tone === "overlap" ? 700 : 600,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

export function Badge({ kind }: { kind: ClaimKind | "shared" }) {
  const map: Record<string, CSSProperties> = {
    lock: { background: "var(--lock)", color: "var(--on-lock)", border: "1px solid var(--lock)" },
    warning: { background: "var(--warn-bg)", color: "var(--warn-fg)", border: "1px solid var(--warn-line)" },
    expired: { background: "var(--panel2)", color: "var(--fg3)", border: "1px dashed var(--dash)" },
    shared: { background: "var(--status-overlap-bg)", color: "var(--status-overlap-fg)", border: "1px solid var(--border-strong)" },
  };
  return (
    <span style={{ ...map[kind], borderRadius: 8, padding: "2px 8px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}>
      {claimModeLabel(kind)}
    </span>
  );
}

export const quietButton: CSSProperties = {
  height: 32,
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--panel)",
  color: "var(--fg)",
  padding: "0 12px",
  fontSize: 14,
  fontWeight: 600,
};

export const primaryButton: CSSProperties = {
  height: 32,
  borderRadius: 8,
  border: "1px solid var(--btn)",
  background: "var(--btn)",
  color: "var(--on-btn)",
  padding: "0 12px",
  fontSize: 14,
  fontWeight: 600,
};
