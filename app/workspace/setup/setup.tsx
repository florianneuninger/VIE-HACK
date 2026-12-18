"use client";

import { useCallback, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { HarnessInfo, SetupProfile, SetupProject, SetupStatus } from "@/src/control-plane/setup-types";
import type { ThemeName } from "@/src/workspace/types";
import { Chrome } from "../chrome";
import { primaryButton, quietButton, StatusPill } from "../bits";
import { copyText, errorText, setupOp } from "./api";

const THEME_STORAGE_KEY = "vie-workspace-theme";

function themeFromPreference(): ThemeName {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    /* Fall back to the system preference. */
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function SetupScreen() {
  const router = useRouter();
  const [theme, setTheme] = useState<ThemeName>("light");
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await setupOp<SetupStatus>("setup_status");
      setStatus(next);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorText(error, "Setup could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setupOp<SetupStatus>("setup_status")
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(errorText(error, "Setup could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setTheme(themeFromPreference()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const background = theme === "dark" ? "#14161a" : "#f4f4f5";
    root.style.backgroundColor = background;
    body.style.backgroundColor = background;
    root.style.colorScheme = theme;
    body.style.colorScheme = theme;
  }, [theme]);

  function toggleTheme() {
    setTheme((current) => {
      const next = current === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* Keep the choice for this view only. */
      }
      return next;
    });
  }

  const profile = status?.profile ?? null;
  const projects = status?.projects ?? [];
  const harnesses = status?.harnesses ?? [];
  const firstRun = status !== null && profile === null;
  const installed = harnesses.filter((item) => item.available).length;
  const ready = profile !== null && projects.length > 0;

  return (
    <div className={`ws-root ws-sans ${theme === "dark" ? "t-dark" : "t-light"}`}>
      <Chrome theme={theme} onToggleTheme={toggleTheme} repo="Setup" onProjects={() => router.push("/workspace")} />
      <div className="ws-projects" style={{ boxSizing: "border-box", padding: "48px 32px 72px", color: "var(--fg)", fontSize: 13, lineHeight: 1.45 }}>
        <div style={{ maxWidth: 880, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: "1 1 360px" }}>
              <h2 style={{ margin: 0, fontSize: 28, lineHeight: "34px", fontWeight: 500, letterSpacing: "-0.02em" }}>
                {firstRun ? "Set up your workspace" : "Setup"}
              </h2>
              <p style={{ margin: 0, fontSize: 14, color: "var(--fg2)" }}>
                {firstRun
                  ? "Three steps: say who you are, check your coding agents, and add a repository."
                  : "Who you are, the coding agents on this machine, and the repositories in your workspace."}
              </p>
            </div>
            <a
              href="/workspace"
              aria-disabled={!ready}
              onClick={(event) => {
                if (!ready) event.preventDefault();
              }}
              style={{
                ...primaryButton,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
                opacity: ready ? 1 : 0.45,
                cursor: ready ? "pointer" : "not-allowed",
              }}
            >
              Open workspace
            </a>
          </div>

          {loadError ? (
            <div role="alert" style={{ ...card, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", borderColor: "var(--border-strong)" }}>
              <span style={{ flex: "1 1 280px", color: "var(--fg)" }}>{loadError}</span>
              <button type="button" onClick={() => void load()} style={quietButton}>
                Try again
              </button>
            </div>
          ) : null}

          {loading && status === null && !loadError ? (
            <p role="status" style={{ margin: 0, color: "var(--fg3)" }}>
              Loading setup.
            </p>
          ) : null}

          <Section
            step={1}
            title="You"
            done={profile !== null}
            summary={profile ? `${profile.name} · @${profile.handle}` : "Your name shows next to your agents and tasks."}
          >
            <ProfileForm profile={profile} onSaved={(next) => setStatus((current) => (current ? { ...current, profile: next } : current))} />
          </Section>

          <Section
            step={2}
            title="Harnesses"
            done={installed > 0}
            summary={
              harnesses.length === 0
                ? "The coding agents this workspace can start."
                : `${installed} of ${harnesses.length} installed on this machine`
            }
          >
            <HarnessList harnesses={harnesses} onChange={(next) => setStatus((current) => (current ? { ...current, harnesses: next } : current))} />
          </Section>

          <Section
            step={3}
            title="Projects"
            done={projects.length > 0}
            summary={projects.length === 0 ? "Add a local git checkout. Agents work in their own worktrees, never in it." : `${projects.length} in your workspace`}
          >
            <ProjectList projects={projects} onChanged={load} />
          </Section>

          {status ? (
            <p style={{ margin: 0, fontSize: 12, color: "var(--fg3)" }}>
              Workspace data: <span className="ws-mono">{status.dataPath}</span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Section(props: { step: number; title: string; done: boolean; summary: string; children: ReactNode }) {
  const { step, title, done, summary, children } = props;
  return (
    <section aria-labelledby={`setup-${step}`} style={{ ...card, borderRadius: 16, overflow: "hidden" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 20px", borderBottom: "1px solid var(--line)" }}>
        <span
          aria-hidden
          style={{
            width: 24,
            height: 24,
            borderRadius: 999,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12,
            fontWeight: 500,
            flex: "0 0 auto",
            background: done ? "var(--status-active-bg)" : "var(--panel2)",
            color: done ? "var(--status-active-fg)" : "var(--fg2)",
            border: done ? "0" : "1px solid var(--line)",
          }}
        >
          {done ? "✓" : step}
        </span>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
          <h3 id={`setup-${step}`} style={{ margin: 0, fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em" }}>
            {title}
          </h3>
          <span style={{ fontSize: 12.5, color: "var(--fg2)" }}>{summary}</span>
        </div>
      </header>
      <div style={{ padding: "16px 20px 20px" }}>{children}</div>
    </section>
  );
}

function ProfileForm(props: { profile: SetupProfile | null; onSaved: (profile: SetupProfile) => void }) {
  const { profile, onSaved } = props;
  const [name, setName] = useState(profile?.name ?? "");
  const [handle, setHandle] = useState(profile?.handle ?? "");
  const [seen, setSeen] = useState(profile);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (seen !== profile) {
    setSeen(profile);
    setName(profile?.name ?? "");
    setHandle(profile?.handle ?? "");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanHandle = handle.trim().replace(/^@/, "");
    if (!cleanName || !cleanHandle) {
      setError("Enter your name and your GitHub handle.");
      return;
    }
    setSaving(true);
    setError(null);
    setNote(null);
    try {
      const result = await setupOp<{ profile: SetupProfile }>("save_profile", { name: cleanName, handle: cleanHandle });
      onSaved(result.profile);
      setNote("Saved.");
    } catch (failure) {
      setError(errorText(failure, "Your profile was not saved."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
      <Field label="Name" grow>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex" autoComplete="name" style={input} />
      </Field>
      <Field label="GitHub handle" grow>
        <input value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="alex-saldo" autoComplete="username" style={input} />
      </Field>
      <button type="submit" disabled={saving} style={{ ...primaryButton, opacity: saving ? 0.6 : 1 }}>
        {saving ? "Saving" : profile ? "Save" : "Continue"}
      </button>
      <Inline error={error} note={note} />
    </form>
  );
}

function harnessMarkText(harness: HarnessInfo): string {
  if (harness.kind === "claude-code") return "CC";
  if (harness.kind === "codex") return "CX";
  if (harness.kind === "grok-build") return "GB";
  const letters = harness.label
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] ?? "")
    .join("");
  return (letters || harness.label.slice(0, 2)).slice(0, 2).toUpperCase();
}

function HarnessList(props: { harnesses: HarnessInfo[]; onChange: (harnesses: HarnessInfo[]) => void }) {
  const { harnesses, onChange } = props;
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setError(null);
    setNote(null);
    try {
      const result = await setupOp<{ harnesses: HarnessInfo[] }>("check_harnesses");
      onChange(result.harnesses);
      setNote(`Checked. ${result.harnesses.filter((item) => item.available).length} installed.`);
    } catch (failure) {
      setError(errorText(failure, "The check failed."));
    } finally {
      setChecking(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const cleanLabel = label.trim();
    const cleanCommand = command.trim();
    if (!cleanLabel || !cleanCommand) {
      setAddError("Give the harness a name and the command that starts it.");
      return;
    }
    setAdding(true);
    setAddError(null);
    try {
      const result = await setupOp<{ harness: HarnessInfo }>("add_harness", {
        label: cleanLabel,
        command: cleanCommand,
        args: args.trim() ? args.trim().split(/\s+/) : [],
      });
      onChange([...harnesses.filter((item) => item.id !== result.harness.id), result.harness]);
      setLabel("");
      setCommand("");
      setArgs("");
    } catch (failure) {
      setAddError(errorText(failure, "The harness was not added."));
    } finally {
      setAdding(false);
    }
  }

  async function remove(harness: HarnessInfo) {
    setError(null);
    try {
      await setupOp("remove_harness", { harnessId: harness.id });
      onChange(harnesses.filter((item) => item.id !== harness.id));
    } catch (failure) {
      setError(errorText(failure, `${harness.label} was not removed.`));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {harnesses.length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden" }}>
          {harnesses.map((harness, index) => (
            <HarnessRow key={harness.id} harness={harness} first={index === 0} onRemove={() => void remove(harness)} />
          ))}
        </ul>
      ) : (
        <p style={{ margin: 0, color: "var(--fg3)" }}>No harness list yet.</p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" onClick={() => void check()} disabled={checking} style={{ ...quietButton, opacity: checking ? 0.6 : 1 }}>
          {checking ? "Checking" : "Check again"}
        </button>
        <Inline error={error} note={note} />
      </div>
      <form onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
        <span style={{ fontSize: 13, fontWeight: 500 }}>Add a harness</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
          <Field label="Name" grow>
            <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Aider" style={input} />
          </Field>
          <Field label="Command" grow>
            <input value={command} onChange={(event) => setCommand(event.target.value)} placeholder="aider" className="ws-mono" style={input} spellCheck={false} />
          </Field>
          <Field label="Arguments (optional)" grow>
            <input value={args} onChange={(event) => setArgs(event.target.value)} placeholder="--model sonnet" className="ws-mono" style={input} spellCheck={false} />
          </Field>
          <button type="submit" disabled={adding} style={{ ...primaryButton, opacity: adding ? 0.6 : 1 }}>
            {adding ? "Adding" : "Add harness"}
          </button>
        </div>
        <span style={{ fontSize: 12, color: "var(--fg3)" }}>
          Any command-line coding agent works. It runs in the background in its own worktree and branch, with the workspace tools attached, and you talk to it in the app.
        </span>
        <Inline error={addError} note={null} />
      </form>
    </div>
  );
}

function HarnessRow(props: { harness: HarnessInfo; first: boolean; onRemove: () => void }) {
  const { harness, first, onRemove } = props;
  const [copied, setCopied] = useState(false);
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "12px 14px", borderTop: first ? "0" : "1px solid var(--line)", background: "var(--panel)" }}>
      <span
        aria-hidden
        className="ws-mono"
        style={{
          width: 28,
          height: 28,
          borderRadius: 6,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--panel2)",
          border: "1px solid var(--line)",
          color: "var(--fg2)",
          fontSize: 10,
          fontWeight: 500,
          flex: "0 0 auto",
        }}
      >
        {harnessMarkText(harness)}
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0, flex: "1 1 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13.5, fontWeight: 500 }}>{harness.label}</span>
          {harness.available ? (
            <StatusPill tone="active">Installed{harness.version ? ` · ${harness.version}` : ""}</StatusPill>
          ) : (
            <StatusPill tone="idle">Not found</StatusPill>
          )}
          {!harness.builtIn ? <StatusPill tone="neutral">Added by you</StatusPill> : null}
        </div>
        <span className="ws-mono" style={{ fontSize: 12, color: "var(--fg3)", overflowWrap: "anywhere" }}>
          {harness.resolvedPath ?? [harness.command, ...harness.args].join(" ")}
        </span>
        {!harness.available && harness.installHint ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
            <code className="ws-mono" style={{ fontSize: 12, padding: "3px 8px", borderRadius: 6, background: "var(--panel2)", border: "1px solid var(--line)", color: "var(--fg)", overflowWrap: "anywhere" }}>
              {harness.installHint}
            </code>
            <button
              type="button"
              onClick={() => {
                void copyText(harness.installHint ?? "").then((ok) => {
                  setCopied(ok);
                  if (ok) window.setTimeout(() => setCopied(false), 1500);
                });
              }}
              style={{ ...quietButton, height: 26, fontSize: 12, padding: "0 10px" }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        ) : null}
      </div>
      {!harness.builtIn ? (
        <button type="button" onClick={onRemove} style={{ ...quietButton, height: 28, fontSize: 12.5, padding: "0 12px", flex: "0 0 auto" }}>
          Remove
        </button>
      ) : null}
    </li>
  );
}

function ProjectList(props: { projects: SetupProject[]; onChanged: () => Promise<void> }) {
  const { projects, onChanged } = props;
  const [path, setPath] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setDesktop(typeof window.vie?.pickFolder === "function"));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function addPath(localPath: string) {
    const clean = localPath.trim();
    if (!clean) {
      setError("Enter the absolute path of a git checkout.");
      return;
    }
    setAdding(true);
    setError(null);
    setNote(null);
    try {
      const result = await setupOp<{ project: SetupProject }>("add_project", { localPath: clean });
      setPath("");
      setNote(`Added ${result.project.name}.`);
      await onChanged();
    } catch (failure) {
      setError(errorText(failure, "The project was not added."));
    } finally {
      setAdding(false);
    }
  }

  async function choose() {
    setError(null);
    const picked = await window.vie?.pickFolder();
    if (picked) await addPath(picked);
  }

  async function remove(project: SetupProject) {
    setError(null);
    setNote(null);
    try {
      await setupOp("remove_project", { projectId: project.id });
      setConfirmId(null);
      setNote(`Removed ${project.name}. The folder on disk is unchanged.`);
      await onChanged();
    } catch (failure) {
      setError(errorText(failure, `${project.name} was not removed.`));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {projects.length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden" }}>
          {projects.map((project, index) => (
            <li key={project.id} style={{ padding: "12px 14px", borderTop: index === 0 ? "0" : "1px solid var(--line)", background: "var(--panel)", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: "1 1 280px" }}>
                  <span style={{ fontSize: 13.5, fontWeight: 500 }}>{project.name}</span>
                  <span className="ws-mono" style={{ fontSize: 12, color: "var(--fg3)", overflowWrap: "anywhere" }}>
                    {project.localPath ?? "No local checkout attached"}
                  </span>
                </div>
                <StatusPill tone="neutral">
                  <span className="ws-mono">{project.defaultBranch}</span>
                </StatusPill>
                <StatusPill tone={project.activeAgents > 0 ? "active" : "neutral"}>
                  {project.activeAgents === 1 ? "1 agent active" : `${project.activeAgents} agents active`}
                </StatusPill>
                {project.localPath && desktop ? (
                  <button type="button" onClick={() => void window.vie?.revealPath(project.localPath ?? "")} style={{ ...quietButton, height: 28, fontSize: 12.5, padding: "0 12px" }}>
                    Show in Finder
                  </button>
                ) : null}
                {confirmId === project.id ? null : (
                  <button type="button" onClick={() => setConfirmId(project.id)} style={{ ...quietButton, height: 28, fontSize: 12.5, padding: "0 12px" }}>
                    Remove
                  </button>
                )}
              </div>
              {confirmId === project.id ? (
                <div role="group" aria-label={`Remove ${project.name}`} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderRadius: 10, background: "var(--warn-bg)", border: "1px solid var(--warn-line)", color: "var(--warn-fg)" }}>
                  <span style={{ flex: "1 1 260px", fontSize: 12.5 }}>
                    Remove {project.name} from the workspace? Its plan and claims go with it. The folder on disk is not touched.
                  </span>
                  <button type="button" onClick={() => void remove(project)} style={{ ...primaryButton, height: 28, fontSize: 12.5, padding: "0 12px" }}>
                    Remove
                  </button>
                  <button type="button" onClick={() => setConfirmId(null)} style={{ ...quietButton, height: 28, fontSize: 12.5, padding: "0 12px" }}>
                    Cancel
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void addPath(path);
        }}
        style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}
      >
        {desktop ? (
          <button type="button" onClick={() => void choose()} disabled={adding} style={{ ...primaryButton, opacity: adding ? 0.6 : 1 }}>
            Choose folder
          </button>
        ) : null}
        <Field label={desktop ? "Or paste a path" : "Path to a git checkout"} grow>
          <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="/Users/you/code/repo" className="ws-mono" style={input} spellCheck={false} />
        </Field>
        <button type="submit" disabled={adding} style={{ ...(desktop ? quietButton : primaryButton), opacity: adding ? 0.6 : 1 }}>
          {adding ? "Adding" : "Add project"}
        </button>
      </form>
      <Inline error={error} note={note} />
    </div>
  );
}

function Field(props: { label: string; grow?: boolean; children: ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, flex: props.grow ? "1 1 200px" : "0 0 auto", minWidth: 0 }}>
      <span style={{ fontSize: 12, fontWeight: 500, color: "var(--fg2)" }}>{props.label}</span>
      {props.children}
    </label>
  );
}

function Inline(props: { error: string | null; note: string | null }) {
  if (props.error) {
    return (
      <p role="alert" style={{ margin: 0, fontSize: 12.5, color: "var(--fg)", flexBasis: "100%" }}>
        {props.error}
      </p>
    );
  }
  if (props.note) {
    return (
      <p role="status" style={{ margin: 0, fontSize: 12.5, color: "var(--fg2)", flexBasis: "100%" }}>
        {props.note}
      </p>
    );
  }
  return null;
}

const card: CSSProperties = {
  background: "var(--panel)",
  border: "1px solid var(--line)",
  borderRadius: 12,
  boxSizing: "border-box",
};

const input: CSSProperties = {
  height: 32,
  boxSizing: "border-box",
  width: "100%",
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  background: "var(--panel)",
  color: "var(--fg)",
  padding: "0 10px",
  fontSize: 13,
};
