"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { HarnessInfo, SetupStatus, StartAgentResult } from "@/src/control-plane/setup-types";
import type { Harness } from "@/src/workspace/types";
import { quietButton } from "../bits";
import { copyText, errorText, SetupApiError, setupOp } from "./api";

export const harnessIds: Record<Harness, string> = {
  "Claude Code": "claude-code",
  Codex: "codex",
  "Grok Build": "grok-build",
};

export interface LaunchNoticeState {
  /** The status message this notice belongs to. It hides once another message replaces it. */
  message: string;
  command: string | null;
  setupLink: boolean;
}

/**
 * Starts an agent from the workspace picker, and reports which harnesses are missing.
 * Redirects to setup on first run when the server knows the setup ops.
 */
export function useStartAgent(options: {
  onStarted: (agentId: string) => Promise<void>;
  onMessage: (message: string) => void;
  redirectOnFirstRun: boolean;
}) {
  const { onStarted, onMessage, redirectOnFirstRun } = options;
  const [harnesses, setHarnesses] = useState<HarnessInfo[] | null>(null);
  const [notice, setNotice] = useState<LaunchNoticeState | null>(null);
  const [starting, setStarting] = useState(false);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    setupOp<SetupStatus>("setup_status")
      .then((status) => {
        if (cancelled) return;
        setHarnesses(status.harnesses);
        if (redirectOnFirstRun && status.profile === null) router.replace("/workspace/setup");
      })
      .catch(() => {
        /* A server without setup ops keeps the picker as it was. */
      });
    return () => {
      cancelled = true;
    };
  }, [redirectOnFirstRun, router]);

  const pickerOptions = useMemo<Harness[]>(() => {
    const builtIn = Object.keys(harnessIds) as Harness[];
    const custom = (harnesses ?? []).filter((item) => !item.builtIn).map((item) => item.label as Harness);
    return [...builtIn, ...custom.filter((label) => !builtIn.includes(label))];
  }, [harnesses]);

  const unavailable = useMemo(() => {
    const missing: Partial<Record<Harness, string>> = {};
    if (!harnesses) return missing;
    for (const label of pickerOptions) {
      const info = harnesses.find((item) => item.id === idFor(label));
      if (info && !info.available) missing[label] = "Not installed";
    }
    return missing;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [harnesses, pickerOptions]);

  function idFor(label: Harness): string {
    const known = harnessIds[label];
    if (known) return known;
    return harnesses?.find((item) => item.label === label)?.id ?? label;
  }

  async function start(projectId: string, harness: Harness) {
    if (starting) return;
    setStarting(true);
    setNotice(null);
    onMessage(`Starting ${harness}.`);
    try {
      const result = await setupOp<StartAgentResult>("start_agent", { projectId, harnessId: idFor(harness) });
      const message = result.launch.detail;
      onMessage(message);
      if (!result.launch.started) setNotice({ message, command: result.launch.command, setupLink: false });
      await onStarted(result.agent.id);
    } catch (error) {
      const message = errorText(error, `${harness} did not start.`);
      onMessage(message);
      if (error instanceof SetupApiError && (error.code === "profile_required" || error.code === "checkout_required")) {
        setNotice({ message, command: null, setupLink: true });
      }
    } finally {
      setStarting(false);
    }
  }

  return { start, starting, unavailable, notice, options: pickerOptions };
}

/** The copyable command or the setup link under a launch message. */
export function LaunchNotice(props: { notice: LaunchNoticeState | null; message: string }) {
  const { notice, message } = props;
  const [copied, setCopied] = useState(false);
  if (!notice || notice.message !== message) return null;
  if (notice.setupLink) {
    return (
      <a href="/workspace/setup" style={{ ...quietButton, display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
        Open setup
      </a>
    );
  }
  if (!notice.command) return null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: "1 1 100%", minWidth: 0 }}>
      <code
        className="ws-mono"
        style={{ fontSize: 12, padding: "4px 8px", borderRadius: 6, background: "var(--panel2)", border: "1px solid var(--line)", color: "var(--fg)", overflowX: "auto", whiteSpace: "nowrap", minWidth: 0, flex: "1 1 auto" }}
      >
        {notice.command}
      </code>
      <button
        type="button"
        onClick={() => {
          void copyText(notice.command ?? "").then((ok) => {
            setCopied(ok);
            if (ok) window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        style={{ ...quietButton, flex: "0 0 auto" }}
      >
        {copied ? "Copied" : "Copy command"}
      </button>
    </span>
  );
}
