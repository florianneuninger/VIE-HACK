"use client";
import { ArrowUp, ArrowUpLeft, FileText } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { find, meantBy } from "../shared/commands";
import { titleFrom } from "../shared/names";
import type { Agent, Attachment, Command } from "../shared/types";
import { act } from "./api";
import { AddFiles, FileRow, useUpload } from "./attach";
import { slashFor, type Slash } from "./commands";
import { ConnectDialog } from "./connect";
import { Critter } from "./critter";
import { LaunchPickers, useLaunch } from "./launch";
import { moodOf, saying } from "./look";
import { Button, IconButton, Tip, useMod } from "./parts";
import { attempt, toast, useBoard, useDraft, useKept } from "./store";

interface Offer {
  kind: "file" | "command" | "value";
  /** Where in the text what was typed so far begins. */
  from: number;
  typed: string;
  found: { text: string; label?: string; hint?: string; about?: string }[];
  at: number;
}

/** Lets a button next to a text box begin a command in it. */
export interface WriteHandle {
  slash(): void;
}

export function SlashButton({ box }: { box: React.RefObject<WriteHandle | null> }) {
  return (
    <IconButton label="Commands" className="slash" onMouseDown={(event) => event.preventDefault()} onClick={() => box.current?.slash()}>
      <span aria-hidden="true">/</span>
    </IconButton>
  );
}

/** A text box that grows, sends with ⌘↵ or Enter, offers project files after "@", and commands after "/". */
export function WriteBox({ value, onChange, onSend, placeholder, projectId, agentId, autoFocus, rows = 1, label, enterSends, slash, handle }: { value: string; onChange: (value: string) => void; /** With a text: that one instead of what stands in the box. */ onSend: (text?: string) => void; placeholder: string; projectId?: string; agentId?: string; autoFocus?: boolean; rows?: number; label: string; enterSends?: boolean; slash?: Slash; handle?: Ref<WriteHandle> }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const files = useRef<{ key: string; list: Promise<string[]> } | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  /** The command that was just taken, to say what belongs behind it. */
  const [taken, setTaken] = useState<Command | null>(null);
  const id = useId();

  useEffect(() => {
    // A phone keyboard that jumps up by itself is in the way.
    if (autoFocus && matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    list.current?.querySelector("[data-highlighted]")?.scrollIntoView({ block: "nearest" });
  }, [offer]);

  useImperativeHandle(handle, () => ({
    slash() {
      const next = value.startsWith("/") ? value : value.trim() ? `/ ${value}` : "/";
      onChange(next);
      const caret = /^\/[\w:.-]*/.exec(next)![0].length;
      requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(caret, caret);
        void look(next, caret);
      });
    },
  }));

  /** Is someone still at the same place? */
  const still = (text: string, caret: number) => box.current?.value === text && box.current.selectionStart === caret && document.activeElement === box.current;

  /** True when what stands before the caret is a command, or what belongs behind one. */
  async function lookForCommand(slash: Slash, text: string, caret: number): Promise<void> {
    const before = text.slice(0, caret);
    const value = /^\/([\w-]+)\s+(\S*)$/.exec(before);
    if (value) {
      const wanted = value[2]!.toLowerCase();
      const values = slash.values(value[1]!.toLowerCase()).filter((item) => item.value.toLowerCase().startsWith(wanted) || item.label.toLowerCase().includes(wanted));
      return setOffer(values.length > 0 ? { kind: "value", from: caret - value[2]!.length, typed: value[2]!, found: values.map((item) => ({ text: item.value, label: item.label, about: item.help })), at: 0 } : null);
    }
    const typed = before.slice(1);
    const show = (commands: Command[]) =>
      setOffer((now) => {
        const found = find(commands, typed, 80).map(({ name, hint, about }) => ({ text: name, hint, about }));
        // More came in while someone was choosing. Stay on what they were at.
        const at = now?.kind === "command" && now.typed === typed ? found.findIndex((item) => item.text === now.found[now.at]?.text) : 0;
        return found.length > 0 ? { kind: "command", from: 1, typed, found, at: Math.max(0, at) } : null;
      });
    const { now, all } = slash.list();
    show(now);
    const more = await all;
    if (still(text, caret)) show(more);
  }

  async function look(text: string, caret: number) {
    if (slash && /^\/(?:[\w:.-]*|[\w-]+\s+\S*)$/.test(text.slice(0, caret))) return lookForCommand(slash, text, caret);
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
      .map((item) => ({ text: item.path }));
    setOffer(found.length > 0 ? { kind: "file", from: caret - match[1]!.length, typed: match[1]!, found, at: 0 } : null);
  }

  function take(index: number) {
    const { kind, from, found } = offer!;
    const one = found[index]!;
    const caret = box.current!.selectionStart;
    setOffer(null);
    // Nothing more can come after it.
    if (kind === "value") return onSend(`${value.slice(0, from)}${one.text}`);
    const rest = kind === "command" ? value.slice(caret).replace(/^[\w:.-]*/, "").trimStart() : value.slice(caret);
    const next = `${value.slice(0, from)}${one.text} ${rest}`;
    onChange(next);
    const to = from + one.text.length + 1;
    if (kind === "command") {
      setTaken({ name: one.text, about: one.about ?? "", hint: one.hint });
      if (slash!.values(one.text).length > 0) requestAnimationFrame(() => void look(next, to));
    }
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
      // Written out in full, there is nothing left to choose.
      const whole = offer.kind === "command" && enterSends && event.key === "Enter" && offer.found[offer.at]!.text === offer.typed && slash!.values(offer.typed).length === 0;
      if (whole) setOffer(null);
      else if ((event.key === "Enter" && !event.metaKey && !event.ctrlKey) || event.key === "Tab") {
        event.preventDefault();
        return take(offer.at);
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
        aria-autocomplete="list"
        aria-controls={offer ? id : undefined}
        aria-activedescendant={offer ? `${id}-${offer.at}` : undefined}
      />
      {offer && (
        <div className="pop write-offer" id={id} ref={list} role="listbox" aria-label={offer.kind === "file" ? "Files" : offer.kind === "command" ? "Commands" : "Choices"} data-kind={offer.kind}>
          {offer.found.map((item, index) => (
            <button key={item.text} id={`${id}-${index}`} type="button" tabIndex={-1} role="option" aria-selected={index === offer.at} className="pop-item" data-highlighted={index === offer.at || undefined} onMouseDown={(event) => (event.preventDefault(), take(index))}>
              {offer.kind === "file" ? (
                <>
                  <FileText size={15} />
                  <span className="cut">{item.text}</span>
                </>
              ) : offer.kind === "command" ? (
                <span className="offer-command">
                  <span className="cut">
                    <b>/{item.text}</b> {item.hint && <span className="offer-hint">{item.hint}</span>}
                  </span>
                  <span className="cut pop-help">{item.about}</span>
                </span>
              ) : (
                <span className="pop-text">
                  {item.label}
                  {item.about && <span className="pop-help">{item.about}</span>}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {!offer && taken?.hint && value === `/${taken.name} ` && (
        <div className="pop write-offer write-hint">
          <b>/{taken.name}</b> <span className="offer-hint">{taken.hint}</span> <span className="quiet">{taken.about}</span>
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
  const box = useRef<WriteHandle>(null);

  const { harness, model } = launch;
  const slash = slashFor(harness, model, false, project && launch.computer?.online && harness ? { projectId: project.id, computerId: launch.computer.id, harness: harness.id } : null);

  async function start(given?: string) {
    let words = (given ?? text).trim();
    if (!words || busy || upload.pending > 0) return;
    const meant = meantBy(words, harness, model, false);
    if (meant.type === "no") return toast(meant.why, true);
    if (meant.type === "more") return write(`${words} `);
    if (meant.type === "do") return;
    if (meant.type === "set") {
      const { effort, model: other, ...rest } = meant.settings;
      if (meant.say) words = meant.say;
      else {
        launch.set({ ...rest, ...(harness && effort !== undefined && { efforts: { [harness.id]: effort ?? "" } }), ...(harness && other !== undefined && { models: { [harness.id]: other ?? "" } }) });
        return write("");
      }
    }
    if (problem) return;
    setBusy(true);
    const agentId = await attempt(() => launch.start({ text: words, files: files.map((file) => file.id), ...(meant.type === "set" && { planning: true }) }));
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
          onSend={(given) => void start(given)}
          slash={slash}
          handle={box}
          projectId={project?.id}
          autoFocus={autoFocus}
          rows={2}
          placeholder={projectId ? `What should get done in ${project?.name}?` : "Describe a change, a bug or a question. Type @ for files and / for commands."}
        />
        <FileRow files={files} pending={upload.pending} onDrop={(file) => setFiles((now) => now.filter((item) => item !== file))} />
        <div className="composer-foot">
          <div className="composer-pickers">
            <LaunchPickers launch={launch} fixedProject={projectId !== undefined} />
          </div>
          <div className="row composer-go">
            <SlashButton box={box} />
            <AddFiles upload={upload} />
            {text.trim() && !text.trim().startsWith("/") && project && (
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
