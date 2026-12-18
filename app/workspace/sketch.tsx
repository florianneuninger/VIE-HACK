"use client";

import { useState, type CSSProperties } from "react";
import { agents, claims, demoNow, tasks as seedTasks } from "@/src/data/demo";
import { isExpired } from "@/src/lib/claims";

const me = "agt_claude";
const names: Record<string, string> = {
  agt_claude: "You · Claude Code",
  agt_codex: "Alex · Codex",
  agt_grok: "Florian · Grok Build",
};

type Doc = { name: string; text: string };
type Note = { from: string; text: string };

const projects = [
  { id: "vie", name: "VIE-HACK", people: ["Florian · Claude Code", "Alex · Codex"] },
  { id: "site", name: "imploa-site", people: ["Alex · Codex"] },
  { id: "handoff", name: "client-handoff", people: [] as string[] },
];

const starter: Note[] = [
  { from: "agt_codex", text: "I also have app/page.tsx. Warning only, I'll stay on the board task." },
  { from: "agt_claude", text: "I'll keep the overlap task. Don't take the logo, that's your lock." },
];

export default function Sketch({ docs }: { docs: Doc[] }) {
  const [project, setProject] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState(docs);
  const [tasks, setTasks] = useState(seedTasks.map((task) => ({ ...task })));
  const [notes, setNotes] = useState(starter);
  const [draft, setDraft] = useState("");
  const [say, setSay] = useState("");
  const [chat, setChat] = useState<Note[]>([
    { from: "you", text: "Continue on the overlap. Codex is on the same file, warning only." },
    { from: "agt_claude", text: "Editing app/page.tsx and src/types/control-plane.ts. I will not touch the logo." },
  ]);

  const mine = tasks.find((task) => task.claimedByAgentId === me && task.status === "in_progress");
  const doc = files.find((file) => file.name === open);

  function give(id: string, to: string | null) {
    setTasks((current) =>
      current.map((task) =>
        task.id === id
          ? { ...task, claimedByAgentId: to, status: to === null ? "unclaimed" : task.status === "done" ? "done" : "in_progress" }
          : task,
      ),
    );
  }

  if (project !== "vie") {
    return (
      <main style={{ height: "100vh", padding: 16, font: "13px/1.4 ui-monospace, monospace", background: "#111", color: "#eee" }}>
        <div style={{ color: "#888" }}>all projects</div>
        {projects.map((item) => (
          <button key={item.id} onClick={() => setProject(item.id)} style={{ display: "block", width: 420, textAlign: "left", marginTop: 8, padding: 8, background: "#1c1c1c", color: "#eee", border: "1px solid #333", cursor: "pointer" }}>
            <b>{item.name}</b>
            <span style={{ color: "#aaa" }}> · {item.people.length} working</span>
            <div>{item.people.length === 0 ? "nobody" : item.people.join(" · ")}</div>
          </button>
        ))}
        {project !== null && (
          <p style={{ color: "#aaa" }}>This sketch only opens VIE-HACK. The other rows are the same list.</p>
        )}
      </main>
    );
  }

  return (
    <main style={{ height: "100vh", display: "grid", gridTemplateColumns: "260px 1fr 300px", font: "13px/1.4 ui-monospace, monospace", background: "#111", color: "#eee" }}>
      <aside style={{ borderRight: "1px solid #333", overflow: "auto", padding: 8 }}>
        <button style={btn} onClick={() => setProject(null)}>all projects</button>
        <div style={{ color: "#888", marginTop: 8 }}>this project</div>
        {agents.map((agent) => {
          const own = claims.filter((claim) => claim.agentId === agent.id);
          return (
            <div key={agent.id} style={{ border: "1px solid #333", padding: 6, marginTop: 8, background: agent.id === me ? "#1c1c1c" : "transparent" }}>
              <b>{names[agent.id]}</b>
              <div style={{ color: "#aaa" }}>{agent.status} · {agent.branch ?? "no branch"}</div>
              {own.map((claim) => (
                <div key={claim.id} style={{ color: isExpired(claim, demoNow) ? "#666" : claim.mode === "strict" ? "#f99" : "#dd8" }}>
                  {isExpired(claim, demoNow) ? "expired" : claim.mode} · {claim.files.join(", ")}
                </div>
              ))}
            </div>
          );
        })}
        <div style={{ color: "#888", marginTop: 14 }}>agents in this project</div>
        <div style={{ border: "1px solid #333", marginTop: 6, padding: 6, maxHeight: 180, overflow: "auto" }}>
          {notes.map((note, index) => (
            <div key={index} style={{ marginBottom: 6 }}>
              <b>{names[note.from] ?? note.from}</b>
              <div>{note.text}</div>
            </div>
          ))}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!say.trim()) return;
            setNotes((current) => [...current, { from: me, text: say.trim() }]);
            setSay("");
          }}
          style={{ display: "flex", gap: 4, marginTop: 6 }}
        >
          <input value={say} onChange={(event) => setSay(event.target.value)} placeholder="tell the other agents" style={field} />
          <button style={btn}>send</button>
        </form>
      </aside>

      <section style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <div style={{ padding: 8, borderBottom: "1px solid #333", display: "flex", justifyContent: "space-between" }}>
          <span>{doc ? doc.name : "Claude Code"}</span>
          {doc && <button style={btn} onClick={() => setOpen(null)}>back to agent</button>}
        </div>
        {doc ? (
          <textarea
            value={doc.text}
            onChange={(event) => {
              const text = event.target.value;
              setFiles((current) => current.map((file) => (file.name === doc.name ? { ...file, text } : file)));
            }}
            style={{ flex: 1, margin: 0, padding: 8, border: 0, resize: "none", background: "#111", color: "#eee", font: "inherit" }}
          />
        ) : (
          <div style={{ flex: 1, overflow: "auto", padding: 8 }}>
            <div style={{ color: "#aaa", marginBottom: 8 }}>{mine?.title ?? "no current task"}</div>
            {chat.map((note, index) => (
              <p key={index}><b>{note.from === "you" ? "you" : "Claude Code"}</b><br />{note.text}</p>
            ))}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!draft.trim()) return;
                setChat((current) => [...current, { from: "you", text: draft.trim() }]);
                setDraft("");
              }}
              style={{ display: "flex", gap: 4 }}
            >
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="message your agent" style={field} />
              <button style={btn}>send</button>
            </form>
          </div>
        )}
      </section>

      <aside style={{ borderLeft: "1px solid #333", overflow: "auto", padding: 8 }}>
        <div style={{ color: "#888" }}>plan</div>
        <div style={{ marginTop: 6 }}><b>now</b> · {mine?.title ?? "nothing in progress for you"}</div>
        <div style={{ marginTop: 4 }}><b>next</b> · {tasks.find((task) => task.status === "unclaimed")?.title ?? "no free step"}</div>
        <div style={{ color: "#888", marginTop: 14 }}>tasks</div>
        {tasks.map((task) => (
          <div key={task.id} style={{ borderTop: "1px solid #333", padding: "6px 0" }}>
            <div>{task.title}</div>
            <div style={{ color: "#aaa" }}>{task.status} · {task.claimedByAgentId ? names[task.claimedByAgentId] : "nobody"}</div>
            <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
              {task.claimedByAgentId !== me && task.status !== "done" && (
                <button style={btn} onClick={() => give(task.id, me)}>take</button>
              )}
              {task.claimedByAgentId === me && (
                <>
                  <button style={btn} onClick={() => give(task.id, "agt_codex")}>give to Codex</button>
                  <button style={btn} onClick={() => give(task.id, null)}>release</button>
                </>
              )}
            </div>
          </div>
        ))}
        <div style={{ color: "#888", marginTop: 14 }}>markdown</div>
        {files.map((file) => (
          <button key={file.name} style={{ ...btn, display: "block", marginTop: 4, background: file.name === open ? "#eee" : "#222", color: file.name === open ? "#111" : "#eee" }} onClick={() => setOpen(file.name)}>
            {file.name}
          </button>
        ))}
      </aside>
    </main>
  );
}

const field: CSSProperties = { flex: 1, background: "#000", color: "#eee", border: "1px solid #444", padding: 4, font: "inherit" };
const btn: CSSProperties = { background: "#222", color: "#eee", border: "1px solid #444", padding: "2px 6px", cursor: "pointer" };
