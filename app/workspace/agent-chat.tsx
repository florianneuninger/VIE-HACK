"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatThread } from "@/src/control-plane/setup-types";

interface OpResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

async function postOp<T>(body: Record<string, unknown>): Promise<OpResult<T>> {
  try {
    const response = await fetch("/api/control-plane", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
    if (!response.ok) return { ok: false, error: payload.error ?? "The control plane refused that.", code: payload.code };
    return { ok: true, data: payload };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The workspace server did not answer." };
  }
}

/**
 * The in-app conversation with one of your own agents.
 * Polls every 1.5 s while the agent works on a message, every 5 s otherwise.
 */
export function useAgentChat(agentId: string | null) {
  // Kept per agent, so switching agents never shows the previous one's thread.
  const [view, setView] = useState<{ agentId: string | null; thread: ChatThread | null; notice: string | null }>({ agentId: null, thread: null, notice: null });
  const thread = view.agentId === agentId ? view.thread : null;
  const notice = view.agentId === agentId ? view.notice : null;
  const [sending, setSending] = useState(false);
  const unsupported = useRef(false);
  const current = useRef<string | null>(agentId);
  useEffect(() => {
    current.current = agentId;
  }, [agentId]);

  const refresh = useCallback(async () => {
    const id = current.current;
    if (!id || unsupported.current) return;
    const result = await postOp<ChatThread>({ op: "chat_read", agentId: id });
    if (current.current !== id) return;
    if (result.ok && result.data) {
      const data = result.data;
      setView({ agentId: id, thread: data, notice: null });
      return;
    }
    if (result.code === "unknown_op") {
      unsupported.current = true;
      setView((prev) => ({ agentId: id, thread: prev.agentId === id ? prev.thread : null, notice: "Chat needs the latest server. Restart the app." }));
      return;
    }
    const message = result.error ?? "The conversation could not be read.";
    setView((prev) => ({ agentId: id, thread: prev.agentId === id ? prev.thread : null, notice: message }));
  }, []);

  useEffect(() => {
    if (!agentId) return;
    const first = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(first);
  }, [agentId, refresh]);

  const running = thread?.running ?? false;
  useEffect(() => {
    if (!agentId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, running || sending ? 1500 : 5000);
    return () => window.clearInterval(timer);
  }, [agentId, running, sending, refresh]);

  const send = useCallback(
    async (text: string): Promise<OpResult<unknown>> => {
      const id = current.current;
      if (!id) return { ok: false, error: "Choose one of your agents first." };
      setSending(true);
      try {
        const result = await postOp<unknown>({ op: "chat_send", agentId: id, text });
        if (!result.ok && result.code === "unknown_op") {
          unsupported.current = true;
          setView((prev) => ({ agentId: id, thread: prev.agentId === id ? prev.thread : null, notice: "Chat needs the latest server. Restart the app." }));
        }
        await refresh();
        return result;
      } finally {
        setSending(false);
      }
    },
    [refresh],
  );

  return { thread, notice, running: running || sending, send, refresh };
}
