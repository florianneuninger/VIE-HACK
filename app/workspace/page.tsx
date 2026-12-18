"use client";

import { useState, type CSSProperties } from "react";
import { agents, claims, demoNow, employees, tasks } from "@/src/data/demo";
import { isExpired, overlappingFiles } from "@/src/lib/claims";
import type { FileClaim } from "@/src/types/control-plane";

const files = [
  "app/page.tsx",
  "src/types/control-plane.ts",
  "src/data/demo.ts",
  "public/brand/imploa-logo.svg",
  "SPEC.md",
];

const labels: Record<string, string> = {
  "agt_claude": "Claude Code",
  "agt_codex": "Codex",
  "agt_grok": "Grok Build",
};

const who: Record<string, string> = {
  "agt_claude": "Florian",
  "agt_codex": "Alex",
  "agt_grok": "Florian",
};

export default function WorkspaceSketch() {
  const [me, setMe] = useState("agt_claude");
  const [file, setFile] = useState("app/page.tsx");
  const overlap = overlappingFiles(claims, demoNow);
  const mine = claims.filter((claim) => claim.agentId === me && !isExpired(claim, demoNow));
  const onFile = claims.filter((claim) => claim.files.includes(file));
  const activeOnFile = onFile.filter((claim) => !isExpired(claim, demoNow));
  const others = activeOnFile.filter((claim) => claim.agentId !== me);
  const locked = others.some((claim) => claim.mode === "strict");
  const task = tasks.find((item) => item.claimedByAgentId === me);
  const agent = agents.find((item) => item.id === me);

  return (
    <main style={{ height: "100vh", display: "grid", gridTemplateRows: "auto 1fr", font: "13px/1.4 ui-monospace, monospace", background: "#111", color: "#eee" }}>
      <header style={{ display: "flex", gap: 16, alignItems: "center", padding: "8px 10px", borderBottom: "1px solid #333" }}>
        <strong>TBD</strong>
        <span>VIE-HACK</span>
        <span style={{ color: "#aaa" }}>{agent?.branch ?? "no branch"}</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {agents.map((item) => (
            <button key={item.id} onClick={() => setMe(item.id)} style={pill(item.id === me)}>
              {who[item.id]} · {labels[item.id]} · {item.status}
            </button>
          ))}
        </span>
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "240px 1fr 300px", minHeight: 0 }}>
        <aside style={{ borderRight: "1px solid #333", overflow: "auto", padding: 8 }}>
          <div style={{ color: "#888", marginBottom: 6 }}>files</div>
          {files.map((path) => {
            const hits = claims.filter((claim) => claim.files.includes(path) && !isExpired(claim, demoNow));
            return (
              <button key={path} onClick={() => setFile(path)} style={row(path === file)}>
                <div>{path.split("/").pop()}</div>
                <div style={{ color: "#888" }}>
                  {hits.map((claim) => mark(claim, overlap.has(path))).join(" ")}
                </div>
              </button>
            );
          })}
          <div style={{ color: "#888", margin: "16px 0 6px" }}>your claims</div>
          {mine.flatMap((claim) => claim.files).map((path) => (
            <div key={path} style={{ padding: "2px 0" }}>{path}</div>
          ))}
        </aside>
        <section style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ padding: 8, borderBottom: "1px solid #333" }}>{file}</div>
          {activeOnFile.length > 0 && (
            <div style={{ padding: 8, background: locked ? "#3a1d1d" : "#2a2a12", borderBottom: "1px solid #333" }}>
              {locked
                ? `strict lock · ${others.map(name).join(", ")} · you cannot edit this file`
                : others.length
                  ? `warning · ${others.map(name).join(", ")} also claimed this file · edit anyway`
                  : `your claim · ${activeOnFile.map((claim) => claim.mode).join(", ")}`}
            </div>
          )}
          {onFile.some((claim) => isExpired(claim, demoNow)) && activeOnFile.length === 0 && (
            <div style={{ padding: 8, color: "#888", borderBottom: "1px solid #333" }}>
              expired claim, file is free
            </div>
          )}
          <pre style={{ margin: 0, padding: 8, flex: 1, overflow: "auto", color: "#ccc" }}>{stub(file, mine.some((claim) => claim.files.includes(file)))}</pre>
        </section>
        <aside style={{ borderLeft: "1px solid #333", padding: 8, overflow: "auto" }}>
          <div>{labels[me]} session</div>
          <div style={{ color: "#aaa", margin: "4px 0 10px" }}>{task?.title ?? "no task"}</div>
          <div style={{ color: "#9c9" }}>you · open {file}</div>
          <div style={{ marginTop: 8 }}>{labels[me]} · will touch {mine.flatMap((claim) => claim.files).join(", ") || "nothing"}</div>
          {others.length > 0 && <div style={{ marginTop: 8 }}>{locked ? "blocked" : "overlap shown, not blocked"}</div>}
          <div style={{ color: "#888", marginTop: 16 }}>
            {employees.map((person) => person.name).join(" · ")}
          </div>
          <p style={{ color: "#666", marginTop: 16 }}>
            Sketch of the desktop workspace. Sample data. Click a person to sit in their session. Click a file to see the claim on it.
          </p>
        </aside>
      </div>
    </main>
  );
}

function name(claim: FileClaim): string {
  return `${who[claim.agentId]} · ${labels[claim.agentId]}`;
}

function mark(claim: FileClaim, shared: boolean): string {
  const flag = claim.mode === "strict" ? "lock" : shared ? "overlap" : "claim";
  return `${who[claim.agentId]} ${flag}`;
}

function pill(on: boolean): CSSProperties {
  return { background: on ? "#eee" : "#222", color: on ? "#111" : "#eee", border: "1px solid #444", padding: "2px 6px", cursor: "pointer" };
}

function row(on: boolean): CSSProperties {
  return { display: "block", width: "100%", textAlign: "left", background: on ? "#222" : "transparent", color: "#eee", border: 0, padding: "4px 2px", cursor: "pointer" };
}

function stub(file: string, mine: boolean): string {
  return `${mine ? "  your session has this file\n" : ""}  ${file}\n  ...\n  unchanged line\n${mine ? "- old\n+ new\n" : ""}  unchanged line\n`;
}
