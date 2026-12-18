"use client";

import { useEffect, useRef } from "react";
import { primaryButton, quietButton } from "./bits";

export function ConfirmDialog(props: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCancelRef = useRef(props.onCancel);
  const onConfirmRef = useRef(props.onConfirm);

  useEffect(() => {
    onCancelRef.current = props.onCancel;
    onConfirmRef.current = props.onConfirm;
  });

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () =>
      dialog
        ? [...dialog.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")].filter(
            (element) => !element.hasAttribute("disabled"),
          )
        : [];
    focusable()[0]?.focus();

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  return (
    <div
      role="presentation"
      onMouseDown={() => onCancelRef.current()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 40,
        background: "color-mix(in srgb, #000 55%, transparent)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ws-confirm-title"
        aria-describedby="ws-confirm-body"
        onMouseDown={(event) => event.stopPropagation()}
        style={{
          width: "min(520px, 100%)",
          boxSizing: "border-box",
          background: "var(--panel)",
          color: "var(--fg)",
          border: "1px solid var(--border-strong, var(--line))",
          borderRadius: 16,
          padding: 24,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <h2 id="ws-confirm-title" style={{ margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 500, letterSpacing: "-0.02em" }}>
          {props.title}
        </h2>
        <p id="ws-confirm-body" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "var(--fg2)" }}>
          {props.body}
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
          <button type="button" onClick={() => onCancelRef.current()} style={quietButton}>
            Cancel
          </button>
          <button type="button" onClick={() => onConfirmRef.current()} style={confirmStyle(props.confirmLabel)}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function confirmStyle(label: string) {
  if (label === "Take claim" || label === "Leave claim" || label === "Strict lock") {
    return { ...primaryButton, borderRadius: 8 };
  }
  return primaryButton;
}
