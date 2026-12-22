"use client";
import { ArrowClockwise, ArrowSquareOut, ArrowUp, CaretLeft, ChatCircle, Columns, DotsThree, Eye, EyeSlash, GitDiff, GitMerge, GitPullRequest, House, Stop, Trash, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Agent, Attachment, FileChange, Leash } from "../shared/types";
import { act, patiently, Problem } from "./api";
import { AddFiles, FileRow, useUpload } from "./attach";
import { Critter } from "./critter";
import { FileDiff, isLong, type DraftComment } from "./diff";
import { WriteBox } from "./composer";
import { LeashPicker } from "./launch";
import { clashesOf, harnessLabel, moodOf } from "./look";
import { ClashCard } from "./overlap";
import { Avatar, Button, Changes, Confirm, Dialog, Field, IconButton, Menu, TextField, Tip } from "./parts";
import { attempt, closeConversation, loadConversation, loadEarlier, toast, useBoard, useDraft, useKept } from "./store";
import { Plan, Talk } from "./talk";
import { TrialCard, TryButton } from "./trial";

export function AgentPage({ id }: { id: string }) {
  const agent = useBoard((state) => state.agents[id]);
  if (!agent) {
    return (
      <div className="home">
        <h1 className="home-title">This agent went home.</h1>
        <p className="quiet">
          Its changes were dropped or its project was removed. <Link className="text-link" href="/">Go home</Link>
        </p>
      </div>
    );
  }
  return <Loaded key={id} agent={agent} />;
}

function Loaded({ agent }: { agent: Agent }) {
  const { tasks, projects, people, computers, me, overlaps, github } = useBoard();
  const items = useBoard((state) => state.items[agent.id]);
  const earlier = useBoard((state) => state.earlier[agent.id]);
  const router = useRouter();
  const task = tasks[agent.taskId];
  const project = projects[agent.projectId];
  const [refused, setRefused] = useState(false);
  const [side, setSide] = useState<"talk" | "changes">("talk");
  const [discarding, setDiscarding] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const mine = agent.ownerId === me.id;
  const admin = me.role === "owner" || me.role === "admin";
  const canSteer = me.role !== "viewer" && (mine || agent.open);
  const canEnd = me.role !== "viewer" && (mine || admin);
  const live = agent.state === "starting" || agent.state === "working" || (agent.state === "asking" && !agent.ask?.later);
  const over = agent.state === "done";
  const mayRead = mine || agent.open;
  const secret = !mayRead || refused;
  const abandoned = !people[agent.ownerId];

  useEffect(() => {
    if (!mayRead) return;
    let gone = false;
    void patiently(() => loadConversation(agent.id), () => gone).then(
      () => !gone && setRefused(false),
      (error: Error) => (error instanceof Problem && error.code === "not_allowed" ? setRefused(true) : toast(error.message, true)),
    );
    return () => {
      gone = true;
      closeConversation(agent.id);
    };
  }, [agent.id, mayRead]);

  useEffect(() => {
    if (mine && agent.unseen && document.visibilityState === "visible") void act("seen", { agentId: agent.id }).catch(() => {});
  }, [agent.id, agent.unseen, mine]);

  const canReply = canSteer && !over;
  const reply = useReply(agent, canReply);
  const changes = useChanges(agent);
  const hasChanges = agent.changes.files > 0;
  const shared = clashesOf(overlaps.filter((overlap) => overlap.agentIds.includes(agent.id)));
  const merge = () => act("merge", { agentId: agent.id });
  // With nothing to merge, taking over is the only thing left to do.
  const finishActions = !(abandoned && !hasChanges) && canEnd && !over && !live && agent.state !== "asking" && (
    <Finish agent={agent} computer={computers[agent.computerId]?.name ?? null} canSteer={canSteer} branch={project?.defaultBranch ?? "main"} onGithub={project?.github !== null && project?.github !== undefined} connected={github !== null} merge={merge} publish={() => setPublishing(true)} waiting={canReply ? reply.comments.length : 0} send={() => void reply.send()} tryIt={canSteer && project ? <TryButton agent={agent} project={project} /> : null} />
  );

  return (
    <div className="agent" data-side={side} data-changes={hasChanges || undefined}>
      <header className="agent-head">
        <Link href={`/p/${project?.slug}`} className="icon-btn agent-back" aria-label={`Back to ${project?.name}`}>
          <CaretLeft size={16} weight="bold" />
        </Link>
        <Critter name={agent.name} mood={moodOf(agent)} size={40} />
        <div className="agent-title">
          <h1 className="cut">{task?.title}</h1>
          <p className="quiet cut">
            {agent.name}
            <span className="sep" />
            {harnessLabel(agent, computers)}
            <span className="sep" />
            {computers[agent.computerId]?.name ?? "A computer that left"}
            {agent.branch && (
              <>
                <span className="sep" />
                <code>{agent.branch}</code>
              </>
            )}
          </p>
        </div>
        {!mine && <Avatar person={people[agent.ownerId]} />}
        {agent.pr && (
          <a className={agent.pr.behind ? "tag" : agent.pr.checks === "failing" || agent.pr.clash ? "tag tag-bad" : agent.pr.checks === "passing" ? "tag tag-good" : "tag"} href={agent.pr.url} target="_blank" rel="noreferrer">
            <GitPullRequest size={14} /> #{agent.pr.number}
          </a>
        )}
        {mine && !over && Object.keys(people).length > 1 && (
          <Tip text={agent.open ? "The team can read this and write here" : "Only you can read this conversation"}>
            <Button look="bare" size="small" className="agent-share" onClick={() => act("setOpen", { agentId: agent.id, open: !agent.open }).then(() => toast(agent.open ? "Only you can read this now." : "The team can read this and write here now."))}>
              {agent.open ? <Eye size={16} /> : <EyeSlash size={16} />} {agent.open ? "Open to the team" : "Private"}
            </Button>
          </Tip>
        )}
        {canEnd && !over && (
          <Menu
            trigger={
              <button type="button" className="icon-btn" aria-label="More">
                <DotsThree size={20} weight="bold" />
              </button>
            }
            entries={[
              { label: "Finish without merging", icon: <House size={16} />, help: agent.branch ? "Ticks off the task. The work stays on its branch." : "Ticks off the task.", onSelect: () => act("markDone", { agentId: agent.id }) },
              "line",
              { label: "Drop the changes", icon: <Trash size={16} />, bad: true, help: "The task goes back to the board.", onSelect: () => setDiscarding(true) },
            ]}
          />
        )}
      </header>

      {hasChanges && (
        <div className="tabs agent-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={side === "talk"} onClick={() => setSide("talk")}>
            <ChatCircle size={16} /> Conversation
          </button>
          <button type="button" role="tab" aria-selected={side === "changes"} onClick={() => setSide("changes")}>
            <GitDiff size={16} /> <Changes {...agent.changes} />
          </button>
        </div>
      )}

      <div className="agent-body">
        <section className="agent-talk" aria-label="Conversation">
          <Scroller watch={items}>
            {abandoned && !over && (
              <div className="talk">
                <div className="finish finish-first">
                  <p>
                    Whoever started {agent.name} has left the team.{" "}
                    <span className="quiet">{admin ? "Take over to read what was said and to go on from here." : "An admin can take over and go on from here."}</span>
                  </p>
                  {admin && (
                    <Button look={hasChanges ? "line" : "main"} onClick={() => act("takeOver", { agentId: agent.id }).then(() => toast(`${agent.name} works for you now.`))}>
                      Take over
                    </Button>
                  )}
                </div>
              </div>
            )}
            {secret && abandoned ? (
              over && (
                <div className="talk">
                  <p className="quiet">This conversation was private to someone who has left the team.</p>
                </div>
              )
            ) : secret ? (
              <div className="talk">
                <p className="quiet">
                  This conversation is private to {people[agent.ownerId]?.name ?? "its owner"}. You can see what {agent.name} changes, and its state on the board. Its owner can open the conversation to the team.
                </p>
              </div>
            ) : !items ? (
              <div className="talk">
                <p className="quiet">Loading…</p>
              </div>
            ) : (
              <>
                {earlier && (
                  <div className="talk">
                    <Button size="small" className="talk-earlier" onClick={() => loadEarlier(agent.id)}>
                      Show earlier
                    </Button>
                  </div>
                )}
                <Talk agent={agent} items={items} canAnswer={canSteer} />
              </>
            )}
            {shared.map((clash) => (
              <div className="talk" key={clash.agentIds.join()}>
                <ClashCard clash={clash} />
              </div>
            ))}
            {agent.trial && project && !over && !agent.away && (
              <div className="talk">
                <TrialCard agent={agent} project={project} computer={computers[agent.computerId]} canSteer={canSteer} busy={live} />
              </div>
            )}
            {finishActions && <div className="talk">{finishActions}</div>}
          </Scroller>
          <div className="reply">
            {items && !over && <Plan items={items} live={live} />}
            {canReply && <Reply agent={agent} live={live} reply={reply} />}
            {over && <p className="quiet reply-over">{agent.name} is done and has gone home. Start a new agent for anything else.</p>}
          </div>
        </section>
        {hasChanges && (
          <ChangesPane agent={agent} changes={changes} canEnd={canEnd && !live && !over && !agent.away} reply={canReply ? reply : null} onSent={() => setSide("talk")} />
        )}
      </div>

      <Confirm
        open={discarding}
        onClose={() => setDiscarding(false)}
        title={`Drop what ${agent.name} did?`}
        action="Drop it"
        onConfirm={async () => {
          await act("discard", { agentId: agent.id });
          router.push(`/p/${project?.slug}`);
        }}
      >
        Its working copy, its branch and this conversation are deleted. The task goes back to the board.
      </Confirm>
      {publishing && task && <Publish agent={agent} title={task.title} body={items?.findLast((item) => item.kind === "agent")?.text ?? task.notes} onClose={() => setPublishing(false)} />}
    </div>
  );
}

/** What to do with the result. Shown where the eye already is: under the last message. */
function Finish({ agent, computer, canSteer, branch, onGithub, connected, merge, publish, waiting, send, tryIt }: { agent: Agent; computer: string | null; canSteer: boolean; branch: string; onGithub: boolean; connected: boolean; merge: () => Promise<unknown>; publish: () => void; /** Comments nobody has sent yet. */ waiting: number; send: () => void; tryIt: ReactNode }) {
  const [clash, setClash] = useState<string | null>(null);
  const [passed, setPassed] = useState(0);
  const tryMerge = () =>
    merge().catch((error: Error) => {
      if (error instanceof Problem && error.code === "conflict") setClash(error.message);
      else throw error;
    });
  const pr = agent.pr?.state === "open" && onGithub && connected ? agent.pr : null;
  const see = pr && (
    <a className="btn btn-line" href={pr.url} target="_blank" rel="noreferrer">
      See it on GitHub <ArrowSquareOut size={15} />
    </a>
  );
  if (agent.away && agent.changes.files > 0) {
    return (
      <div className="finish">
        {computer ? (
          <p>
            {computer} is offline. <span className="quiet">You can {see ? "merge here" : "merge"} when it is back.</span>
          </p>
        ) : (
          <p>
            The computer with this work was disconnected. <span className="quiet">You can still read what changed. To do it again, drop it and start a new agent.</span>
          </p>
        )}
        {see}
      </div>
    );
  }
  const halfway = agent.state === "failed" || agent.state === "stopped";
  const again = canSteer && (
    <Button look="main" onClick={() => act("say", { agentId: agent.id, text: agent.state === "failed" ? "Please try again." : "Please carry on." })}>
      <ArrowClockwise size={16} /> {agent.state === "failed" ? "Try again" : "Carry on"}
    </Button>
  );
  if (agent.changes.files === 0) {
    if (halfway) {
      return (
        <div className="finish">
          <p>
            {agent.name} is not done yet. <span className="quiet">{agent.state === "failed" ? "Is the problem out of the way?" : "It remembers where it was."}</span>
          </p>
          {again}
        </div>
      );
    }
    if (agent.state !== "ready") return null;
    return (
      <div className="finish">
        <p>{agent.name} changed nothing. Write back, or tick it off.</p>
        <Button onClick={() => act("markDone", { agentId: agent.id })}>Done</Button>
      </div>
    );
  }
  if (clash || (pr?.clash && !pr.behind && canSteer)) {
    return (
      <div className="finish">
        <p>
          It does not fit any more. <span className="quiet">{clash ?? "The main branch changed the same lines since this work started."}</span>
        </p>
        <div className="ask-options">
          <Button look="main" onClick={() => act("sortOut", { agentId: agent.id }).then(() => setClash(null))}>
            Let {agent.name} sort it out
          </Button>
          {clash ? (
            <Button look="bare" onClick={() => setClash(null)}>
              Not now
            </Button>
          ) : (
            see
          )}
        </div>
      </div>
    );
  }
  // Merging now would leave them behind without a word.
  if (waiting > 0 && waiting !== passed) {
    return (
      <div className="finish">
        <p>
          {waiting === 1 ? "Your comment is" : `Your ${waiting} comments are`} not sent yet. <span className="quiet">Add more, or let {agent.name} work {waiting === 1 ? "it" : "them"} in.</span>
        </p>
        <div className="ask-options">
          <Button look="main" onClick={send}>
            Send to {agent.name}
          </Button>
          <Button look="bare" onClick={() => setPassed(waiting)}>
            Not now
          </Button>
        </div>
      </div>
    );
  }
  if (pr && !halfway) {
    const checks = pr.behind ? null : pr.checks;
    const failed = pr.failed ?? [];
    const words = pr.behind
      ? ["There is new work since the last push.", "Merging takes it along."]
      : checks === "failing"
        ? [failed.length === 1 ? "A check on GitHub failed." : "Checks on GitHub failed.", failed.length > 3 ? `${failed.slice(0, 3).join(", ")} and ${failed.length - 3} more` : failed.join(", ")]
        : checks === "pending"
          ? ["GitHub is still checking it.", "You can wait for that, or merge now."]
          : [checks === "passing" ? "The checks passed. Happy with it?" : "Happy with it?", canSteer && `If not, tell ${agent.name} what to change.`];
    return (
      <div className="finish">
        <p>
          {words[0]} <span className="quiet">{words[1]}</span>
        </p>
        <div className="ask-options">
          {pr.behind && (
            <Button look="main" onClick={() => act("publish", { agentId: agent.id })}>
              <ArrowUp size={16} /> Push to #{pr.number}
            </Button>
          )}
          {checks === "failing" && canSteer && (
            <Button look="main" onClick={() => act("fixChecks", { agentId: agent.id })}>
              Let {agent.name} fix it
            </Button>
          )}
          <Button look={pr.behind || checks === "failing" || checks === "pending" ? "line" : "main"} onClick={tryMerge}>
            <GitMerge size={16} /> {checks === "failing" ? "Merge anyway" : `Merge #${pr.number}`}
          </Button>
          {tryIt}
          {see}
        </div>
      </div>
    );
  }
  return (
    <div className="finish">
      <p>
        {halfway ? `${agent.name} is not done yet.` : "Happy with it?"} <span className="quiet">{halfway ? (canSteer ? "Let it finish, or use what is there." : "You can use what is there.") : canSteer && `If not, tell ${agent.name} what to change.`}</span>
      </p>
      <div className="ask-options">
        {halfway && again}
        {onGithub && connected ? (
          <>
            {!pr && tryIt}
            {pr ? (
              <>
                <Button onClick={tryMerge}>
                  <GitMerge size={16} /> Merge #{pr.number}
                </Button>
                {see}
              </>
            ) : (
              <Button look={halfway ? "line" : "main"} onClick={publish}>
                <GitPullRequest size={16} /> Open pull request
              </Button>
            )}
            {!pr && (
              <Button look="bare" onClick={tryMerge}>
                Merge here
              </Button>
            )}
          </>
        ) : (
          <>
            <Button look={halfway ? "line" : "main"} onClick={tryMerge}>
              <GitMerge size={16} /> Merge into {branch}
            </Button>
            {tryIt}
            {onGithub && (
              <Link className="btn btn-bare" href="/settings/github">
                Connect GitHub for pull requests
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Publish({ agent, title: first, body: text, onClose }: { agent: Agent; title: string; body: string; onClose: () => void }) {
  const [title, setTitle] = useState(first);
  const [body, setBody] = useState(text);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Open a pull request"
      width={620}
      foot={
        <Button
          look="main"
          disabled={!title.trim()}
          onClick={async () => {
            const { pr } = await act("publish", { agentId: agent.id, title, body });
            toast(`Pull request #${pr.number} is open.`);
            onClose();
          }}
        >
          Open pull request
        </Button>
      }
    >
      <div className="stack">
        <TextField label="Title" value={title} onChange={(event) => setTitle(event.target.value)} />
        <Field label="Description" help="From the agent's last message. Everyone who can see the repository can read it.">
          {(id) => <textarea id={id} className="input" value={body} onChange={(event) => setBody(event.target.value)} />}
        </Field>
      </div>
    </Dialog>
  );
}

/** What someone is about to say to an agent. Words, files and comments on the code go out together, wherever they press Send. */
function useReply(agent: Agent, on: boolean) {
  const [text, setText] = useDraft(agent.id);
  const [files, setFiles] = useKept<Attachment>(`files.${agent.id}`);
  const [comments, setComments] = useKept<DraftComment>(`comments.${agent.id}`);
  const upload = useUpload(files.length, (file) => setFiles((now) => [...now, file]), !on);
  const said = text.trim();
  const ready = (said !== "" || files.length > 0 || comments.length > 0) && upload.pending === 0;
  async function send() {
    if (!ready) return;
    setText("");
    setFiles(() => []);
    setComments(() => []);
    const ok = await attempt(() =>
      act("say", { agentId: agent.id, text: said, files: files.map((file) => file.id), comments: comments.map(({ path, where, code, text }) => ({ path, where, code, text })) }).then(() => true),
    );
    if (ok) return;
    setText((now) => (now && said ? `${said}\n\n${now}` : said || now));
    setFiles((now) => [...files, ...now]);
    setComments((now) => [...comments, ...now]);
  }
  return {
    text,
    setText,
    files,
    dropFile: (file: Attachment) => setFiles((now) => now.filter((item) => item !== file)),
    comments,
    addComment: (comment: DraftComment) => setComments((now) => [...now, comment]),
    dropComment: (id: string) => setComments((now) => now.filter((item) => item.id !== id)),
    upload,
    ready,
    send,
  };
}
type ReplyDraft = ReturnType<typeof useReply>;

function Reply({ agent, live, reply }: { agent: Agent; live: boolean; reply: ReplyDraft }) {
  const { text, files, comments, upload } = reply;
  const me = useBoard((state) => state.me);
  const project = useBoard((state) => state.projects[agent.projectId]);
  const running = agent.state === "starting" || agent.state === "working";
  return (
    <div className="composer-box" data-over={upload.over || undefined}>
      <WriteBox
        label={`Message to ${agent.name}`}
        value={text}
        onChange={reply.setText}
        onSend={() => void reply.send()}
        enterSends
        projectId={project?.id}
        agentId={agent.id}
        placeholder={comments.length > 0 ? "Anything else? Your comments go along" : agent.away ? `Its computer is offline. ${agent.name} reads this when it is back` : running ? "Add something for when it is done" : agent.state === "asking" ? "Answer above, or write something else" : `Tell ${agent.name} what to change`}
      />
      {comments.length > 0 && (
        <ul className="notes" aria-label="Comments on the code">
          {comments.map((comment) => (
            <li key={comment.id}>
              <span className="notes-at">
                {comment.path.split("/").at(-1)}
                {comment.where && ` · ${comment.where}`}
              </span>
              <span className="cut">{comment.text}</span>
              <button type="button" className="notes-drop" aria-label={`Take back the comment on ${comment.path}`} onClick={() => reply.dropComment(comment.id)}>
                <X size={12} weight="bold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <FileRow files={files} pending={upload.pending} onDrop={reply.dropFile} />
      <div className="composer-foot">
        <div className="composer-pickers">
          {agent.ownerId === me.id && agent.harness !== "practice" && (
            <LeashPicker value={agent.leash} onChange={(leash: Leash) => void attempt(() => act("setLeash", { agentId: agent.id, leash }))} />
          )}
        </div>
        <div className="row">
          <AddFiles upload={upload} />
          {live && (
            <Button look="line" onClick={() => act("stop", { agentId: agent.id })}>
              <Stop size={14} weight="fill" /> Stop
            </Button>
          )}
          <Button look="main" disabled={!reply.ready} onClick={() => void reply.send()} aria-label="Send">
            <ArrowUp size={16} weight="bold" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Stays at the bottom while new lines come in, unless the person scrolled up to read. */
function Scroller({ children, watch }: { children: React.ReactNode; watch: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const last = useRef(0);
  const atEnd = ({ scrollTop, scrollHeight, clientHeight }: HTMLDivElement) => scrollHeight - scrollTop - clientHeight < 80;
  useLayoutEffect(() => {
    const now = box.current;
    if (!now) return;
    // The browser reports scrolling a moment late. Whoever has just left the end must not be taken back there.
    if (now.scrollTop < last.current - 1 && !atEnd(now)) stick.current = false;
    if (stick.current) now.scrollTop = now.scrollHeight;
    last.current = now.scrollTop;
  });
  void watch;
  return (
    <div
      className="agent-scroll"
      ref={box}
      onScroll={(event) => {
        stick.current = atEnd(event.currentTarget);
        last.current = event.currentTarget.scrollTop;
      }}
    >
      {children}
    </div>
  );
}

interface Loadable {
  files: FileChange[] | null;
  truncated: boolean;
  /** Its computer is offline: how it looked after the last turn. */
  old?: boolean;
  problem: string | null;
  reload: () => void;
}

/** Asks for the changes again whenever their size moves. */
function useChanges(agent: Agent): Loadable {
  const [state, setState] = useState<Omit<Loadable, "reload">>({ files: null, truncated: false, problem: null });
  const [round, setRound] = useState(0);
  const { files, added, removed } = agent.changes;
  const done = agent.state === "done";
  useEffect(() => {
    if (files === 0) return;
    let over = false;
    const timer = setTimeout(() => {
      patiently(() => act("changes", { agentId: agent.id }), () => over).then(
        // After the end there may be nothing to get. Then what is already here stays.
        (result) => result && setState((before) => (done && result.files.length === 0 ? { ...before, problem: null } : { ...result, problem: null })),
        (error: Error) => !over && setState((before) => ({ ...before, problem: error.message })),
      );
    }, 150);
    return () => {
      over = true;
      clearTimeout(timer);
    };
    // Also when its computer is back.
  }, [agent.id, agent.away, files, added, removed, done, round]);
  return { ...state, reload: () => setRound(round + 1) };
}

const COMMENTED = "crowd.commented";

/** `reply` is null for those who may only look. */
function ChangesPane({ agent, changes, canEnd, reply, onSent }: { agent: Agent; changes: Loadable; canEnd: boolean; reply: ReplyDraft | null; onSent: () => void }) {
  const { locks, agents } = useBoard();
  const [split, setSplit] = useState(false);
  const holder = (path: string) => {
    const lock = locks.find((item) => item.projectId === agent.projectId && item.path === path);
    return lock ? agents[lock.agentId]?.name : undefined;
  };
  const { files, problem, truncated, old } = changes;
  // Nobody guesses that the numbers can be pressed. Whoever has done it once knows.
  const [knows, setKnows] = useState(() => localStorage.getItem(COMMENTED) === "1");
  const comment = (written: DraftComment) => {
    localStorage.setItem(COMMENTED, "1");
    setKnows(true);
    reply?.addComment(written);
  };
  return (
    <aside className="changes" aria-label="Changes">
      <div className="changes-head">
        <h2>
          <Changes {...agent.changes} />
        </h2>
        {reply && !knows && files?.some((file) => file.patch) && <p className="quiet changes-hint">Press a line number to comment</p>}
        <IconButton label={split ? "One column" : "Side by side"} onClick={() => setSplit(!split)} aria-pressed={split}>
          <Columns size={17} />
        </IconButton>
      </div>
      <div className="changes-list">
        {agent.state === "done" && !files && !problem && <p className="quiet file-none">Its working copy was cleaned up, so there is nothing to show here any more.</p>}
        {problem && <p className={agent.away ? "quiet file-none" : "wrong"}>{problem}</p>}
        {old && !problem && <p className="quiet changes-old">From before its computer went offline.</p>}
        {files?.map((file, index) => (
          <FileDiff key={file.path} file={file} agent={agent} canRevert={canEnd} startOpen={files.length === 1 || ((files.length <= 6 || index < 3) && !isLong(file))} split={split} lockedFor={holder(file.path)} onReverted={changes.reload} comments={reply?.comments.filter((item) => item.path === file.path)} onComment={reply ? comment : undefined} onTakeBack={reply?.dropComment} />
        ))}
        {truncated && <p className="quiet file-none">There are more files than fit here. Open the branch in your editor to see all of them.</p>}
        {!files && !problem && agent.state !== "done" && <p className="quiet file-none">Loading…</p>}
      </div>
      {/* Only where the message field is out of sight. */}
      {reply && reply.comments.length > 0 && (
        <div className="changes-bar">
          <span>{reply.comments.length === 1 ? "1 comment" : `${reply.comments.length} comments`}</span>
          <Button
            look="main"
            disabled={!reply.ready}
            onClick={() => {
              void reply.send();
              onSent();
            }}
          >
            Send to {agent.name}
          </Button>
        </div>
      )}
    </aside>
  );
}
