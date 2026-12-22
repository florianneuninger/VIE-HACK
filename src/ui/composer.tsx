"use client";
import { ArrowUp, ArrowUpLeft, FileText } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { titleFrom } from "../shared/names";
import type { Agent, Attachment } from "../shared/types";
import { act } from "./api";
import { AddFiles, FileRow, useUpload } from "./attach";
import { ConnectDialog } from "./connect";
import { Critter } from "./critter";
import { LaunchPickers, useLaunch } from "./launch";
import { moodOf, saying } from "./look";
import { Button, Tip, useMod } from "./parts";
import { attempt, toast, useBoard, useDraft, useKept } from "./store";

/** A text box that grows, sends with ⌘↵ or Enter, and offers project files after "@". */
export function WriteBox({ value, onChange, onSend, placeholder, projectId, agentId, autoFocus, rows = 1, label, enterSends }: { value: string; onChange: (value: string) => void; onSend: () => void; placeholder: string; projectId?: string; agentId?: string; autoFocus?: boolean; rows?: number; label: string; enterSends?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const files = useRef<{ key: string; list: Promise<string[]> } | null>(null);
  const [offer, setOffer] = useState<{ from: number; found: string[]; at: number } | null>(null);

  useEffect(() => {
    // A phone keyboard that jumps up by itself is in the way.
    if (autoFocus && matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [autoFocus]);

  async function look(text: string, caret: number) {
    const match = /(?:^|\s)@([\w./-]*)$/.exec(text.slice(0, caret));
    if (!match || !projectId) return setOffer(null);
    const key = `${projectId}:${agentId ?? ""}`;
    if (files.current?.key !== key) files.current = { key, list: act("listFiles", { projectId, agentId }).then((result) => result.files, () => []) };
    const wanted = match[1]!.toLowerCase();
    const list = await files.current.list;
    if (box.current?.selectionStart !== caret) return;
    const found = list
      .map((path) => ({ path, score: path.split("/").at(-1)!.toLowerCase().startsWith(wanted) ? 0 : path.toLowerCase().includes(wanted) ? 1 : 2 }))
      .filter((item) => item.score < 2)
      .sort((a, b) => a.score - b.score || a.path.length - b.path.length)
      .slice(0, 7)
      .map((item) => item.path);
    setOffer(found.length > 0 ? { from: caret - match[1]!.length, found, at: 0 } : null);
  }

  function take(path: string) {
    const caret = box.current!.selectionStart;
    const next = `${value.slice(0, offer!.from)}${path} ${value.slice(caret)}`;
    onChange(next);
    const to = offer!.from + path.length + 1;
    setOffer(null);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(to, to);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (offer) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        return setOffer({ ...offer, at: (offer.at + step + offer.found.length) % offer.found.length });
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        return take(offer.found[offer.at]!);
      }
      if (event.key === "Escape") {
        event.stopPropagation();
        return setOffer(null);
      }
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey || (enterSends && !event.shiftKey && matchMedia("(pointer: fine)").matches))) {
      event.preventDefault();
      onSend();
    }
  }

  return (
    <div className="write">
      <textarea
        ref={box}
        aria-label={label}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          onChange(event.target.value);
          void look(event.target.value, event.target.selectionStart);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setOffer(null), 150)}
      />
      {offer && (
        <div className="pop write-offer" role="listbox" aria-label="Files">
          {offer.found.map((path, index) => (
            <button key={path} type="button" role="option" aria-selected={index === offer.at} className="pop-item" data-highlighted={index === offer.at || undefined} onMouseDown={(event) => (event.preventDefault(), take(path))}>
              <FileText size={15} />
              <span className="cut">{path}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** So many figures fit on a phone. The stylesheet hides the others there. */
const ON_PHONES = 4;

const IDEAS = ["Explain how this project is built and where to start reading", "Find a bug, fix it and add a test for it", "Write a readme that gets a new teammate started"];

/** "What should get done?" The start of everything. The agents already at work stand on top of it. */
export function Composer({ projectId, crowd, autoFocus, fresh }: { projectId?: string; crowd: Agent[]; autoFocus?: boolean; /** Nothing was ever done here, so offer a few ideas. */ fresh?: boolean }) {
  const router = useRouter();
  const mod = useMod();
  const launch = useLaunch(projectId);
  const [text, write] = useDraft("new");
  const [files, setFiles] = useKept<Attachment>("files.new");
  const upload = useUpload(files.length, (file) => setFiles((now) => [...now, file]));
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const server = useBoard((state) => state.server);
  const { project, problem } = launch;
  const shown = crowd.slice(0, 8);

  async function start() {
    if (!text.trim() || problem || busy || upload.pending > 0) return;
    setBusy(true);
    const agentId = await attempt(() => launch.start({ text, files: files.map((file) => file.id) }));
    setBusy(false);
    if (!agentId) return;
    write("");
    setFiles(() => []);
    router.push(`/a/${agentId}`);
  }

  async function later() {
    const [first, ...rest] = text.trim().split("\n");
    const title = titleFrom(first!, 120);
    const notes = rest.join("\n").trim() || (title.length < first!.trim().length - 1 ? first!.trim() : "");
    await act("addTask", { projectId: project!.id, title, notes, files: files.map((file) => file.id) });
    write("");
    setFiles(() => []);
    toast(`Added to ${project!.name}. Start it whenever you like.`);
  }

  return (
    <section className="composer" aria-label="Start something">
      {shown.length > 0 && (
        <div className="crowd">
          {shown.map((agent) => (
            <Tip key={agent.id} text={`${agent.name}: ${saying(agent)}`}>
              <button type="button" className="crowd-one" aria-label={`Open ${agent.name}. ${saying(agent)}`} onClick={() => router.push(`/a/${agent.id}`)}>
                <Critter name={agent.name} mood={moodOf(agent)} size={56} tile={false} />
              </button>
            </Tip>
          ))}
          {crowd.length > shown.length && <span className="crowd-more">+{crowd.length - shown.length}</span>}
          {crowd.length > ON_PHONES && <span className="crowd-more" data-phone="">+{crowd.length - ON_PHONES}</span>}
        </div>
      )}
      <div className="composer-box" data-over={upload.over || undefined}>
        <WriteBox
          label="What should get done?"
          value={text}
          onChange={write}
          onSend={() => void start()}
          projectId={project?.id}
          autoFocus={autoFocus}
          rows={2}
          placeholder={projectId ? `What should get done in ${project?.name}?` : "Describe a change, a bug or a question. Paste a picture, or type @ to mention a file."}
        />
        <FileRow files={files} pending={upload.pending} onDrop={(file) => setFiles((now) => now.filter((item) => item !== file))} />
        <div className="composer-foot">
          <div className="composer-pickers">
            <LaunchPickers launch={launch} fixedProject={projectId !== undefined} />
          </div>
          <div className="row composer-go">
            <AddFiles upload={upload} />
            {text.trim() && project && (
              <Button look="bare" disabled={upload.pending > 0} onClick={later} aria-label="Save for later">
                <span className="composer-long">Save for later</span>
                <span className="composer-short">Later</span>
              </Button>
            )}
            <Tip text={problem ?? (files.length > 0 && !text.trim() ? "Say what to do with it" : `Start an agent on it (${mod}↵)`)}>
              <Button look="main" busy={busy} disabled={!text.trim() || problem !== null || upload.pending > 0} onClick={() => void start()} aria-label="Start">
                {!busy && <ArrowUp size={16} weight="bold" />}
                Start
              </Button>
            </Tip>
          </div>
        </div>
      </div>
      {problem && project && (
        <p className="composer-problem">
          {problem}
          {launch.needsComputer && !server.local && (
            <Button size="small" onClick={() => setConnecting(true)}>
              Connect a computer
            </Button>
          )}
        </p>
      )}
      {connecting && <ConnectDialog onClose={() => setConnecting(false)} />}
      {fresh && !text && !problem && (
        <ul className="ideas" aria-label="Ideas to start with">
          {IDEAS.map((idea) => (
            <li key={idea}>
              <button
                type="button"
                onClick={() => {
                  write(idea);
                  document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus();
                }}
              >
                {idea} <ArrowUpLeft size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
