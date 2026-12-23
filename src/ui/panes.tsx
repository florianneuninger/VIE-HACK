"use client";
/** What stands to the right of a conversation, beside the changes: the plan, questions on the side, and how full its memory is. */
import { ArrowClockwise, ArrowCounterClockwise, ArrowUp, ChatText, ListChecks, PencilSimple, X } from "@phosphor-icons/react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { hasLeash } from "../shared/commands";
import { planNotes, type PlanNote } from "../shared/comments";
import type { Agent, Answer, Ask, Gauge, Item } from "../shared/types";
import { act, Problem } from "./api";
import { Note, NoteEditor } from "./diff";
import { LeashPicker } from "./launch";
import { harnessOf } from "./look";
import { LOOKS, Markdown } from "./markdown";
import { Button, IconButton, Picker, withCode } from "./parts";
import { attempt, useBoard, useKept } from "./store";

export type Pane = "plan" | "changes" | "aside" | "gauge";

/** The frame every one of them has. `tabs` is there when there is more than one. */
export function PaneFrame({ title, tabs, extra, className, children }: { title: string; tabs: ReactNode; extra?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <aside className={["pane", className].filter(Boolean).join(" ")} aria-label={title}>
      <div className="pane-head">
        {tabs}
        <h2>{title}</h2>
        <span className="grow" />
        {extra}
      </div>
      {children}
    </aside>
  );
}

// ------------------------------------------------------------------ the plan

interface Version {
  ask: Ask;
  answer: Answer | undefined;
  by: string | undefined;
}

interface Draft extends PlanNote {
  id: string;
  askId: string;
}

/** Every plan an agent showed, and what someone is about to say about the open one. */
export function usePlans(agent: Agent, items: Item[] | undefined, canAnswer: boolean) {
  const [kept, setKept] = useKept<Draft>(`plan.${agent.id}`);
  const [changed, setChanged] = useKept<{ askId: string; text: string }>(`planned.${agent.id}`);
  const [sent, setSent] = useState<string | null>(null);
  const versions: Version[] = (items ?? []).flatMap(({ ask, answer, answeredBy }) => (ask?.kind === "plan" ? [{ ask, answer, by: answeredBy }] : []));
  const open = agent.ask?.kind === "plan" ? agent.ask : null;
  if (open && !versions.some((version) => version.ask.id === open.id)) versions.push({ ask: open, answer: undefined, by: undefined });
  const notes = kept.filter((note) => note.askId === open?.id);
  const edited = changed.find((item) => item.askId === open?.id)?.text ?? null;
  const say = async (answer: Answer) => {
    if (!open) return;
    setSent(open.id);
    const ok = await attempt(() => act("answer", { agentId: agent.id, askId: open.id, answer }).then(() => true));
    if (!ok) return setSent(null);
    setKept(() => []);
    setChanged(() => []);
  };
  const option = (tone: "yes" | "no") => open?.options.find((item) => item.tone === tone)?.id;
  return {
    versions,
    open,
    notes,
    edited,
    /** Someone here can say something about it now. */
    ready: open !== null && canAnswer && !agent.away && sent !== open.id,
    add: (note: PlanNote) => open && setKept((now) => [...now.filter((item) => item.askId === open.id), { ...note, id: crypto.randomUUID(), askId: open.id }]),
    drop: (id: string) => setKept((now) => now.filter((item) => item.id !== id)),
    edit: (text: string | null) => open && setChanged(() => (text === null || text.trim() === open.detail?.trim() ? [] : [{ askId: open.id, text }])),
    approve: () => say({ option: option("yes"), ...(edited?.trim() && { plan: edited }) }),
    revise: (more: string) => say({ option: option("no"), note: planNotes(notes, more, edited) || undefined }),
  };
}
export type Plans = ReturnType<typeof usePlans>;

export function PlanPane({ agent, plans, shown, onShow, tabs, canAnswer }: { agent: Agent; plans: Plans; /** Null for the newest. */ shown: string | null; onShow: (askId: string | null) => void; tabs: ReactNode; canAnswer: boolean }) {
  const { people, me, computers } = useBoard();
  const { versions, open, notes, edited } = plans;
  const [writing, setWriting] = useState(false);
  const [revising, setRevising] = useState(false);
  const [more, setMore] = useState("");
  const harness = harnessOf(agent, computers);
  const version = versions.find((item) => item.ask.id === shown) ?? versions.at(-1);
  if (!version) return null;
  const isOpen = open?.id === version.ask.id;
  const text = (isOpen ? edited : version.answer?.plan) ?? version.ask.detail ?? "";
  const acting = isOpen && canAnswer;
  const editing = acting && writing;
  const who = version.by && (version.by === me.id ? "You" : (people[version.by]?.name ?? "Someone"));
  const approved = version.answer?.option !== undefined && version.ask.options.find((option) => option.id === version.answer!.option)?.tone === "yes";
  const send = () => plans.revise(more).then(() => (setMore(""), setRevising(false)));

  return (
    <PaneFrame
      title="Plan"
      className="plan-pane"
      tabs={tabs}
      extra={
        <>
          {versions.length > 1 && <Picker label="Version" value={version.ask.id} onChange={(id) => onShow(id === versions.at(-1)!.ask.id ? null : id)} choices={versions.map((item, index) => ({ value: item.ask.id, label: `Version ${index + 1}`, help: index === versions.length - 1 ? "The newest" : undefined })).reverse()} />}
          {acting && !editing && (
            <IconButton label="Edit the plan" onClick={() => setWriting(true)}>
              <PencilSimple size={16} />
            </IconButton>
          )}
        </>
      }
    >
      {editing ? (
        <textarea className="plan-edit" aria-label="The plan" autoFocus value={edited ?? version.ask.detail ?? ""} onChange={(event) => plans.edit(event.target.value)} />
      ) : (
        <div className="pane-body" tabIndex={0} role="group" aria-label="The plan">
          {version.answer && (
            <div className="plan-said" data-tone={approved ? "good" : undefined}>
              <b>{approved ? (version.answer.plan ? "Approved with changes" : "Approved") : "Sent back"}</b> <span className="quiet">by {who === "You" ? "you" : who}</span>
              {version.answer.note && <Markdown text={version.answer.note} />}
            </div>
          )}
          {!version.answer && !isOpen && <p className="plan-said quiet">Nobody answered this one.</p>}
          {isOpen && edited !== null && (
            <div className="plan-said">
              With your changes.{" "}
              <button type="button" className="text-link" onClick={() => plans.edit(null)}>
                Undo them
              </button>
            </div>
          )}
          <Pieces text={text} notes={isOpen ? notes : []} onAdd={acting ? plans.add : undefined} onTakeBack={plans.drop} />
        </div>
      )}
      {acting && (
        <div className="plan-foot">
          {editing ? (
            <div className="ask-options">
              <Button look="main" onClick={() => setWriting(false)}>
                Done
              </Button>
              <Button
                look="bare"
                onClick={() => {
                  plans.edit(null);
                  setWriting(false);
                }}
              >
                Undo my changes
              </Button>
            </div>
          ) : revising ? (
            <form
              className="plan-revise"
              onSubmit={(event) => {
                event.preventDefault();
                if (plans.ready && (more.trim() || notes.length > 0 || edited !== null)) void send();
              }}
            >
              <textarea
                className="input"
                rows={2}
                autoFocus
                aria-label="What should be different?"
                placeholder={notes.length > 0 ? "Anything else? Your comments go along" : "What should be different?"}
                value={more}
                onChange={(event) => setMore(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !matchMedia("(pointer: fine)").matches) return;
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }}
              />
              <div className="ask-options">
                <Button type="submit" look="main" disabled={!plans.ready || (!more.trim() && notes.length === 0 && edited === null)}>
                  Send
                </Button>
                <Button look="bare" onClick={() => setRevising(false)}>
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <>
              {notes.length > 0 && (
                <p>
                  {notes.length === 1 ? "Your comment is" : `Your ${notes.length} comments are`} not sent yet. <span className="quiet">{agent.name} works {notes.length === 1 ? "it" : "them"} in and shows you the plan again.</span>
                </p>
              )}
              <div className="ask-options">
                {notes.length > 0 && (
                  <Button look="main" disabled={!plans.ready} onClick={() => plans.revise("")}>
                    Send {notes.length === 1 ? "the comment" : `${notes.length} comments`}
                  </Button>
                )}
                <Button look={notes.length > 0 ? "line" : "main"} disabled={!plans.ready} onClick={plans.approve}>
                  {notes.length === 0 ? "Approve and start" : `Approve without ${notes.length === 1 ? "it" : "them"}`}
                </Button>
                {notes.length === 0 && <Button onClick={() => setRevising(true)}>Ask for changes</Button>}
                {agent.ownerId === me.id && hasLeash(harness) && (
                  <span className="plan-then">
                    <span className="quiet">and then</span>
                    <LeashPicker harness={harness} value={agent.leash} onChange={({ leash }) => leash && void attempt(() => act("setLeash", { agentId: agent.id, leash }))} />
                  </span>
                )}
              </div>
              {agent.away && <p className="quiet">Its computer is offline. You can answer when it is back.</p>}
            </>
          )}
        </div>
      )}
    </PaneFrame>
  );
}

// ------------------------------------------------------------------ comments on parts of it

interface Tree {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Tree[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** Marks every paragraph and every step, so that each can be commented on. */
function inPieces() {
  const isList = (node: Tree) => node.tagName === "ul" || node.tagName === "ol";
  const spot = (node: Tree) => ({ dataFrom: node.position?.start.offset, dataTo: node.children?.find(isList)?.position?.start.offset ?? node.position?.end.offset });
  const steps = (list: Tree): void => {
    for (const step of list.children ?? []) {
      if (step.tagName !== "li") continue;
      step.properties = { ...step.properties, ...spot(step) };
      step.children?.filter(isList).forEach(steps);
    }
  };
  return (tree: Tree) => {
    tree.children = tree.children?.map((node) => {
      if (isList(node)) steps(node);
      if (node.type !== "element" || isList(node) || node.tagName === "hr" || !node.position) return node;
      return { type: "element", tagName: "div", properties: spot(node), children: [node] };
    });
  };
}

const Remarks = createContext<{ text: string; notes: Draft[]; at: string | null; start(quote: string | null): void; add?: (note: PlanNote) => void; drop(id: string): void }>({ text: "", notes: [], at: null, start: () => {}, drop: () => {} });

function Piece({ as: As, from, to, className, children }: { as: "div" | "li"; from: unknown; to: unknown; className?: string; children?: ReactNode }) {
  const { text, notes, at, start, add, drop } = useContext(Remarks);
  if (from === undefined) return <As className={className}>{children}</As>;
  const quote = text.slice(Number(from), Number(to)).trim();
  const mine = notes.filter((note) => note.quote === quote);
  const open = at === quote && add;
  return (
    <As className={["piece", className].filter(Boolean).join(" ")} data-noted={mine.length > 0 || open || undefined}>
      {children}
      {add && (
        <IconButton label="Comment on this" className="piece-add" side="left" onClick={() => start(quote)}>
          <ChatText size={15} />
        </IconButton>
      )}
      {(mine.length > 0 || open) && (
        <div className="piece-notes">
          {mine.map((note) => (
            <Note key={note.id} comment={note} onTakeBack={drop} />
          ))}
          {open && (
            <NoteEditor
              onAdd={(words) => {
                add({ quote, text: words });
                start(null);
              }}
              onCancel={() => start(null)}
            />
          )}
        </div>
      )}
    </As>
  );
}

type Marked = { "data-from"?: unknown; "data-to"?: unknown };
const PIECES: Components = {
  ...LOOKS,
  div: ({ children, className, ...rest }) => (
    <Piece as="div" className={className} from={(rest as Marked)["data-from"]} to={(rest as Marked)["data-to"]}>
      {children}
    </Piece>
  ),
  li: ({ children, className, ...rest }) => (
    <Piece as="li" className={className} from={(rest as Marked)["data-from"]} to={(rest as Marked)["data-to"]}>
      {children}
    </Piece>
  ),
};

function Pieces({ text, notes, onAdd, onTakeBack }: { text: string; notes: Draft[]; onAdd?: (note: PlanNote) => void; onTakeBack: (id: string) => void }) {
  const [at, setAt] = useState<string | null>(null);
  const plan = useMemo(
    () => (
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[inPieces]} components={PIECES}>
        {text}
      </ReactMarkdown>
    ),
    [text],
  );
  return (
    <Remarks.Provider value={{ text, notes, at, start: setAt, add: onAdd, drop: onTakeBack }}>
      <div className="prose plan-text">{plan}</div>
    </Remarks.Provider>
  );
}

// ------------------------------------------------------------------ by the way

interface Aside {
  id: string;
  question: string;
  answer?: string;
  problem?: string;
}

/** Questions on the side. Only this browser knows them, and only until it is closed. */
export function useAsides(agent: Agent) {
  const [done, setDone] = useKept<Aside>(`asides.${agent.id}`);
  const [open, setOpen] = useState<Aside[]>([]);
  const ask = async (question: string) => {
    const mine = { id: crypto.randomUUID(), question };
    setOpen((now) => [...now, mine]);
    const result = await act("aside", { agentId: agent.id, question }).then(
      ({ text }) => ({ answer: text }),
      (error: Error) => ({ problem: error instanceof Problem ? error.message : "Something went wrong. Try again." }),
    );
    setOpen((now) => now.filter((item) => item.id !== mine.id));
    setDone((now) => [...now, { ...mine, ...result }].slice(-30));
  };
  return { all: [...done, ...open], ask };
}

export function AsidePane({ agent, asides, tabs, onClose }: { agent: Agent; asides: ReturnType<typeof useAsides>; tabs: ReactNode; onClose: () => void }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const { all, ask } = asides;
  const last = all.at(-1);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [all.length, last?.answer]);
  const send = () => {
    if (!text.trim()) return;
    setText("");
    void ask(text.trim());
  };
  return (
    <PaneFrame title="By the way" tabs={tabs} extra={<CloseButton onClose={onClose} />}>
      <div className="pane-body" ref={list} tabIndex={0} role="group" aria-label="Questions on the side">
        {all.length === 0 && <p className="quiet">Ask {agent.name} something while it works. It answers from what it knows, and forgets the question right away.</p>}
        <ul className="asides" aria-live="polite">
          {all.map((item) => (
            <li key={item.id}>
              <p className="aside-ask">{withCode(item.question)}</p>
              {item.answer !== undefined ? (
                <Markdown text={item.answer} />
              ) : item.problem ? (
                <p className="wrong">{item.problem}</p>
              ) : (
                <p className="quiet row">
                  <span className="spinner" /> Thinking about it
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>
      <form
        className="aside-form"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <input className="input" aria-label="A question on the side" placeholder="Ask something on the side" value={text} onChange={(event) => setText(event.target.value)} />
        <Button type="submit" look="main" disabled={!text.trim()} aria-label="Ask">
          <ArrowUp size={16} weight="bold" />
        </Button>
      </form>
    </PaneFrame>
  );
}

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <IconButton label="Close" onClick={onClose}>
    <X size={16} />
  </IconButton>
);

// ------------------------------------------------------------------ how full it is

const short = (tokens: number) => {
  const [size, unit] = tokens < 1000 ? [tokens, ""] : tokens < 999_500 ? [tokens / 1000, "k"] : [tokens / 1_000_000, "M"];
  return `${unit && size < 10 ? size.toFixed(1).replace(/\.0$/, "") : Math.round(size)}${unit}`;
};
const until = (at: string) => new Date(at).toLocaleString(undefined, { ...(Date.parse(at) - Date.now() > 20 * 3600_000 && { weekday: "short" }), hour: "numeric", minute: "2-digit" });
const STATES = { on: "Connected", off: "Off", login: "Needs a login", failed: "Does not start" };

/** One line with its share of the whole. The numbers say everything the bar shows. */
function Share({ label, value, part, thin }: { label: ReactNode; value: string; part: number; thin?: boolean }) {
  return (
    <div className="share" data-thin={thin || undefined}>
      <span>{label}</span>
      <span className="num quiet">{value}</span>
      <span className="share-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, Math.max(part > 0 ? 0.6 : 0, part * 100))}%` }} />
      </span>
    </div>
  );
}

export function GaugePane({ agent, tabs, onClose, onCompact, onClear }: { agent: Agent; tabs: ReactNode; onClose: () => void; /** Missing where nobody may, or it cannot. */ onCompact?: () => unknown; onClear?: () => unknown }) {
  const [state, setState] = useState<{ gauge: Gauge | null; problem: string | null; busy: boolean }>({ gauge: null, problem: null, busy: true });
  const [round, setRound] = useState(0);
  const live = agent.state === "starting" || agent.state === "working";
  useEffect(() => {
    let gone = false;
    act("gauge", { agentId: agent.id }).then(
      (gauge) => !gone && setState({ gauge, problem: null, busy: false }),
      (error: Error) => !gone && setState((now) => ({ ...now, problem: error instanceof Problem ? error.message : "Something went wrong. Try again.", busy: false })),
    );
    return () => {
      gone = true;
    };
    // Again when a turn is over.
  }, [agent.id, live, round]);
  const { gauge, problem, busy } = state;
  const context = gauge?.context;
  return (
    <PaneFrame
      title="Context"
      tabs={tabs}
      extra={
        <>
          <IconButton
            label="Look again"
            disabled={busy}
            onClick={() => {
              setState({ ...state, busy: true });
              setRound(round + 1);
            }}
          >
            <ArrowClockwise size={16} />
          </IconButton>
          <CloseButton onClose={onClose} />
        </>
      }
    >
      <div className="pane-body gauge" tabIndex={0} role="group" aria-label="Context" aria-busy={busy}>
        {problem && <p className="wrong">{problem}</p>}
        {!gauge && !problem && (
          <p className="quiet row">
            <span className="spinner" /> Asking {agent.name}
          </p>
        )}
        {gauge && (
          <section>
            <h3>The conversation</h3>
            {context ? (
              <>
                <Share label={`${Math.round((context.used / context.max) * 100)}% full`} value={`${short(context.used)} of ${short(context.max)} tokens`} part={context.used / context.max} />
                {context.parts.length > 0 && (
                  <div className="share-parts">
                    {[...context.parts]
                      .sort((a, b) => b.tokens - a.tokens)
                      .map((part) => (
                        <Share key={part.label} thin label={part.label} value={short(part.tokens)} part={part.tokens / context.used} />
                      ))}
                  </div>
                )}
              </>
            ) : (
              <p className="quiet">It can say how full it is after its next answer.</p>
            )}
            {!live && agent.state !== "asking" && (onCompact || onClear) && (
              <div className="ask-options">
                {onCompact && <Button onClick={onCompact}>Sum it up</Button>}
                {onClear && (
                  <Button look="bare" onClick={onClear}>
                    <ArrowCounterClockwise size={15} /> Fresh start
                  </Button>
                )}
              </div>
            )}
          </section>
        )}
        {gauge && gauge.limits.length > 0 && (
          <section>
            <h3>Your subscription</h3>
            {gauge.limits.map((limit) => (
              <Share key={limit.label} label={limit.label} value={`${Math.round(limit.percent)}% used${limit.resets ? `, resets ${until(limit.resets)}` : ""}`} part={limit.percent / 100} />
            ))}
          </section>
        )}
        {gauge && gauge.servers.length > 0 && (
          <section>
            <h3>Tool servers</h3>
            <ul className="gauge-servers">
              {gauge.servers.map((server) => (
                <li key={server.name}>
                  <span className="cut">{server.name}</span>
                  <span className={server.state === "failed" ? "minus" : "quiet"}>{STATES[server.state]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </PaneFrame>
  );
}

export const PlanIcon = ListChecks;
