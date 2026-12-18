import type { CSSProperties } from "react";
import type { ClaimKind, Harness } from "@/src/workspace/types";

export function harnessMark(harness: Harness): string {
  if (harness === "Claude Code") return "CC";
  if (harness === "Codex") return "CX";
  return "GB";
}

const avatarFill = ["var(--a1)", "var(--a2)", "var(--a3)", "var(--a4)"];
const avatarInk = ["var(--a1f)", "var(--a2f)", "var(--a3f)", "var(--a4f)"];

export function Avatar({ initials, avatar, size = 22 }: { initials: string; avatar: 1 | 2 | 3 | 4; size?: number }) {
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
        fontSize: size < 24 ? 10 : 11,
        fontWeight: 600,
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
        fontWeight: 600,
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
      role="img"
      aria-label={on ? "Active" : status === "done" ? "Done" : "Idle"}
      style={{
        width: 8,
        height: 8,
        borderRadius: 99,
        boxSizing: "border-box",
        background: on ? "var(--ok)" : "transparent",
        border: on ? "0" : "1.5px solid var(--fg3)",
        boxShadow: on ? "0 0 0 3px var(--ok-ring)" : "none",
        display: "inline-block",
        flex: "0 0 auto",
      }}
    />
  );
}

export function Badge({ kind }: { kind: ClaimKind | "shared" }) {
  const map: Record<string, CSSProperties> = {
    lock: { background: "var(--lock)", color: "var(--on-lock)", border: "1px solid var(--lock)" },
    warning: { background: "var(--warn-bg)", color: "var(--warn-fg)", border: "1px solid var(--warn-line)" },
    expired: { background: "transparent", color: "var(--fg3)", border: "1px dashed var(--dash)" },
    shared: { background: "var(--conf-bg)", color: "var(--conf)", border: "1px solid var(--conf-line)" },
  };
  const label = kind === "lock" ? "Lock" : kind === "warning" ? "Warning" : kind === "expired" ? "Expired" : "Shared";
  return (
    <span style={{ ...map[kind], borderRadius: 4, padding: "1px 6px", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
}

export const quietButton: CSSProperties = {
  height: 28,
  borderRadius: 5,
  border: "1px solid var(--line)",
  background: "var(--panel)",
  color: "var(--fg)",
  padding: "0 8px",
  fontSize: 12,
  fontWeight: 500,
};

export const primaryButton: CSSProperties = {
  height: 28,
  borderRadius: 5,
  border: "1px solid var(--btn)",
  background: "var(--btn)",
  color: "var(--on-btn)",
  padding: "0 10px",
  fontSize: 12,
  fontWeight: 600,
};
