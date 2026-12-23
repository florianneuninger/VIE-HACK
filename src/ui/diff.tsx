"use client";
import { PatchDiff } from "@pierre/diffs/react";
import { ArrowCounterClockwise, CaretDown, CaretRight, ChatText, Lock, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { quote, type Range, type Side } from "../shared/comments";
import type { Agent, CodeComment, FileChange } from "../shared/types";
import { act } from "./api";
import { Button, Confirm, IconButton, PathName, Tip, withCode } from "./parts";
import { useTheme } from "./theme";

/** The code themes bring their own page colour, and the library its own blue. */
const ON_OUR_PAPER = `
  :host { --diffs-bg: var(--surface); }
  [data-gutter-utility-slot] button { background: var(--ink); color: var(--on-ink); }
`;

/** Not sent yet. Knows its place, so that it can be shown there. */
export interface DraftComment extends CodeComment {
  id: string;
  side: Side;
  /** The last line it is about. 0: the whole file. */
  line: number;
}

/** Data and generated files. Open, they would push everything else out of sight. */
export const isLong = (file: FileChange) => file.added + file.removed > 500 || (file.patch?.length ?? 0) > 40_000 || /[^\n]{2000}/.test(file.patch ?? "");

/** Why there is no line to show, in words. */
function without(file: FileChange): string | null {
  if (!file.patch) return file.added + file.removed === 0 ? "Nothing readable to show, probably a binary file." : "This change is too large to show here.";
  if (/^@@ /m.test(file.patch)) return null;
  if (file.status === "renamed") return "Only its name changed.";
  return file.status === "modified" ? "Only its permissions changed." : "The file is empty.";
}

const NAMES = { added: "new", modified: "", deleted: "deleted", renamed: "renamed" };

export function FileDiff({ file, agent, canRevert, startOpen, split, lockedFor, onReverted, comments = [], onComment, onTakeBack }: { file: FileChange; agent: Agent; canRevert: boolean; startOpen: boolean; split: boolean; lockedFor?: string; onReverted: () => void; comments?: DraftComment[]; onComment?: (comment: DraftComment) => void; onTakeBack?: (id: string) => void }) {
  const [open, setOpen] = useState(startOpen);
  const [asking, setAsking] = useState(false);
  /** The lines a comment is being written on. Null for the whole file. */
  const [writing, setWriting] = useState<{ range: Range | null } | false>(false);
  const { dark } = useTheme();
  const slash = file.path.lastIndexOf("/");
  const before = file.status === "renamed" ? file.was : undefined;
  const nothing = open ? without(file) : null;
  const range = writing ? writing.range : null;
  // The plus would come up right under the finger, and Safari gives it the tap that was meant for the number.
  const fingers = matchMedia("(any-pointer: coarse)").matches;
  const spot = range && { side: range.endSide ?? range.side ?? "additions", line: range.end };
  const add = (text: string) => {
    onComment!({ id: crypto.randomUUID(), path: file.path, side: spot?.side ?? "additions", line: spot?.line ?? 0, ...(range ? quote(file.patch ?? "", range) : { where: "", code: "" }), text });
    setWriting(false);
  };
  const editor = <NoteEditor key="editor" onAdd={add} onCancel={() => setWriting(false)} />;
  const notes = (list: DraftComment[]) => list.map((comment) => <Note key={comment.id} comment={comment} onTakeBack={onTakeBack!} />);
  const places = new Map<string, { side: Side; lineNumber: number }>();
  for (const { side, line } of [...comments, ...(spot ? [spot] : [])]) if (line > 0) places.set(`${side}${line}`, { side, lineNumber: line });
  return (
    <section className="file" data-open={open || undefined}>
      <header>
        <button type="button" className="file-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <CaretDown size={12} weight="bold" /> : <CaretRight size={12} weight="bold" />}
          <PathName path={file.path} />
          {NAMES[file.status] && <span className={before ? "quiet cut" : "quiet file-status"}>{before ? `was ${before}` : NAMES[file.status]}</span>}
        </button>
        {lockedFor && (
          <Tip text={`Reserved for ${lockedFor}`}>
            <span className="tag">
              <Lock size={12} /> {lockedFor}
            </span>
          </Tip>
        )}
        <span className="num file-count">
          {file.added > 0 && <span className="plus">+{file.added.toLocaleString("en")}</span>} {file.removed > 0 && <span className="minus">−{file.removed.toLocaleString("en")}</span>}
        </span>
        {onComment && (
          <IconButton
            label="Comment on this file"
            onClick={() => {
              setOpen(true);
              setWriting({ range: null });
            }}
          >
            <ChatText size={16} />
          </IconButton>
        )}
        {canRevert && (
          <IconButton label="Undo this file" onClick={() => setAsking(true)}>
            <ArrowCounterClockwise size={15} />
          </IconButton>
        )}
      </header>
      {open && ((writing && !range) || comments.some((comment) => comment.line === 0)) && (
        <div className="file-notes">
          {notes(comments.filter((comment) => comment.line === 0))}
          {writing && !range && editor}
        </div>
      )}
      {open &&
        (nothing === null ? (
          <PatchDiff
            patch={file.patch!}
            className="file-diff"
            lineAnnotations={[...places.values()].map((place) => ({ ...place, metadata: place }))}
            renderAnnotation={({ side, lineNumber }) => (
              <div className="file-notes">
                {notes(comments.filter((comment) => comment.line === lineNumber && comment.side === side))}
                {spot?.line === lineNumber && spot.side === side && editor}
              </div>
            )}
            selectedLines={range}
            options={{ ...(onComment && !fingers && { enableGutterUtility: true, onGutterUtilityClick: (range) => setWriting({ range }) }), ...(onComment && { onLineNumberClick: ({ lineNumber, annotationSide }) => setWriting({ range: { start: lineNumber, end: lineNumber, side: annotationSide } }) }), diffStyle: split ? "split" : "unified", themeType: dark ? "dark" : "light", theme: { light: "github-light-high-contrast", dark: "github-dark" }, disableFileHeader: true, unsafeCSS: ON_OUR_PAPER, overflow: "wrap", diffIndicators: "classic", lineDiffType: "word" }}
          />
        ) : !file.patch && /\.(png|jpe?g|gif|webp)$/i.test(file.path) ? (
          <PictureChange key={agent.state} file={file} agent={agent} />
        ) : (
          <p className="quiet file-none">{nothing}</p>
        ))}
      <Confirm open={asking} onClose={() => setAsking(false)} title={`Undo ${file.path.slice(slash + 1)}?`} action="Undo" onConfirm={() => act("revertFile", { agentId: agent.id, path: file.path }).then(onReverted)}>
        The file goes back to how it was before {agent.name} started. Everything else stays.
      </Confirm>
    </section>
  );
}

export function Note({ comment, onTakeBack }: { comment: { id: string; text: string }; onTakeBack: (id: string) => void }) {
  return (
    <div className="note-card">
      <p>{withCode(comment.text)}</p>
      <button type="button" className="notes-drop" aria-label="Take back this comment" onClick={() => onTakeBack(comment.id)}>
        <X size={12} weight="bold" />
      </button>
    </div>
  );
}

export function NoteEditor({ onAdd, onCancel }: { onAdd: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const add = () => text.trim() && onAdd(text.trim());
  return (
    <div className="note-card note-new">
      <textarea
        ref={box}
        rows={2}
        aria-label="Comment"
        placeholder="What should be different here?"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            onCancel();
          } else if (event.key === "Enter" && !event.shiftKey && matchMedia("(pointer: fine)").matches) {
            event.preventDefault();
            add();
          }
        }}
      />
      <div className="row">
        <Button look="bare" size="small" onClick={onCancel}>
          Cancel
        </Button>
        <Button look="main" size="small" disabled={!text.trim()} onClick={add}>
          Comment
        </Button>
      </div>
    </div>
  );
}

/** How a picture was, and how it is now. */
function PictureChange({ file, agent }: { file: FileChange; agent: Agent }) {
  const [broken, setBroken] = useState<string[]>([]);
  const at = (path: string, before: boolean) => `/api/picture?agent=${agent.id}&path=${encodeURIComponent(path)}${before ? "&before" : ""}&at=${agent.state}`;
  const sides = [
    ...(file.status === "added" ? [] : [{ label: "Before", src: at(file.was ?? file.path, true) }]),
    ...(file.status === "deleted" ? [] : [{ label: "Now", src: at(file.path, false) }]),
  ];
  // By address, so that it gets another chance once the agent is further on.
  const shown = sides.filter((side) => !broken.includes(side.src));
  if (shown.length === 0) {
    return <p className="quiet file-none">{agent.state === "done" ? "A picture. It is in the project now." : agent.away ? "A picture. It can be seen again when the agent's computer is back." : "A picture that cannot be shown here."}</p>;
  }
  return (
    <div className="file-pictures">
      {shown.map(({ label, src }) => (
        <figure key={label}>
          {/* eslint-disable-next-line @next/next/no-img-element -- comes from the agent's computer, and changes any time */}
          <img src={src} alt={`${file.path}, ${label.toLowerCase()}`} onError={() => setBroken((now) => [...now, src])} />
          {sides.length > 1 && <figcaption className="quiet">{label}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
