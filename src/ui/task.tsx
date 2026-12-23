"use client";
/** One task: what it is, what it waits for, and who does it. */
import { ArrowSquareOut, Check, DotsThree, Trash } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Attachment, Task } from "../shared/types";
import { act } from "./api";
import { AddFiles, FileRow, useUpload } from "./attach";
import { LaunchPickers, useLaunch } from "./launch";
import { Avatar, Button, Confirm, Dialog, Menu, Picker, Tip } from "./parts";
import { attempt, useBoard } from "./store";

export function taskText(task: Task): string {
  const issue = task.issue ? `\n\nGitHub issue: ${task.issue.url}` : "";
  return `${task.title}${task.notes.trim() ? `\n\n${task.notes.trim()}` : ""}${issue}`;
}

/** What has to be done before a task makes sense. */
function Needs({ projectId, except, needs, onToggle }: { projectId: string; /** It cannot wait for itself. */ except?: string; needs: string[]; /** Missing for those who may only look. */ onToggle?: (id: string) => unknown }) {
  const tasks = useBoard((state) => state.tasks);
  const others = Object.values(tasks)
    .filter((item) => item.projectId === projectId && item.id !== except && !item.done && !needs.includes(item.id))
    .sort((a, b) => a.number - b.number);
  return (
    <>
      {needs.map((id) => tasks[id]).map((item) => item && (
        <span key={item.id} className={item.done ? "tag tag-good" : "tag"}>
          {item.done && <Check size={12} weight="bold" />}
          <span className="cut">
            #{item.number} {item.title}
          </span>
          {onToggle && (
            <button type="button" aria-label={`Do not wait for ${item.title}`} onClick={() => onToggle(item.id)}>
              ×
            </button>
          )}
        </span>
      ))}
      {onToggle && others.length > 0 && <Picker label={needs.length > 0 ? "Add another" : "Nothing. It can start any time"} value="" onChange={onToggle} choices={others.map((item) => ({ value: item.id, label: `#${item.number} ${item.title}` }))} />}
    </>
  );
}

export function TaskDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const { people, me } = useBoard();
  const router = useRouter();
  const launch = useLaunch(task.projectId);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [removing, setRemoving] = useState(false);
  const canEdit = me.role !== "viewer";
  const upload = useUpload(task.files.length, (file) => act("updateTask", { id: task.id, addFiles: [file.id] }), !canEdit);

  const save = async () => {
    if (title.trim() && (title !== task.title || notes !== task.notes)) await act("updateTask", { id: task.id, title, notes });
  };
  const close = () => {
    void attempt(save);
    onClose();
  };
  const toggle = (id: string) => act("updateTask", { id: task.id, needs: task.needs.includes(id) ? task.needs.filter((item) => item !== id) : [...task.needs, id] });

  return (
    <Dialog
      open
      onClose={close}
      title={`Task ${task.number}`}
      width={620}
      bare
      foot={
        canEdit && !task.done ? (
          <>
            <div className="composer-pickers">
              <LaunchPickers launch={launch} fixedProject />
            </div>
            <Tip text={launch.problem ?? "Give this task to an agent"}>
              <Button
                look="main"
                disabled={launch.problem !== null || upload.pending > 0}
                onClick={async () => {
                  await save();
                  const agentId = await launch.start({ taskId: task.id, text: taskText({ ...task, title, notes }) });
                  router.push(`/a/${agentId}`);
                }}
              >
                Start
              </Button>
            </Tip>
          </>
        ) : undefined
      }
    >
      <div className="task" data-over={upload.over || undefined}>
        <div className="task-bar">
          <span className="quiet num">#{task.number}</span>
          {task.issue && (
            <a className="quiet task-issue" href={task.issue.url} target="_blank" rel="noreferrer">
              Issue {task.issue.number} <ArrowSquareOut size={13} />
            </a>
          )}
          <span className="grow" />
          {canEdit && (
            <>
              <Button look="bare" size="small" onClick={() => act("updateTask", { id: task.id, done: !task.done }).then(onClose)}>
                <Check size={14} weight="bold" /> {task.done ? "Reopen" : "Mark done"}
              </Button>
              <Menu
                trigger={
                  <button type="button" className="icon-btn" aria-label="More">
                    <DotsThree size={18} weight="bold" />
                  </button>
                }
                entries={[{ label: "Delete task", icon: <Trash size={16} />, bad: true, onSelect: () => setRemoving(true) }]}
              />
            </>
          )}
          <Button look="bare" size="small" onClick={close}>
            Close
          </Button>
        </div>
        <textarea className="task-title" aria-label="Title" rows={1} value={title} readOnly={!canEdit} onChange={(event) => setTitle(event.target.value.replace(/\n/g, " "))} />
        <textarea className="task-notes" aria-label="Notes" value={notes} readOnly={!canEdit} placeholder="What does someone need to know to do this? The agent reads it too." onChange={(event) => setNotes(event.target.value)} />
        <FileRow files={task.files} pending={upload.pending} onDrop={canEdit ? (file) => void attempt(() => act("updateTask", { id: task.id, dropFiles: [file.id] })) : undefined} />
        {canEdit && (
          <div className="task-add">
            <AddFiles upload={upload} words="Add a picture or a file" />
          </div>
        )}
        <dl className="task-facts">
          <dt>Responsible</dt>
          <dd>
            <Picker
              label="Responsible"
              value={task.assigneeId ?? ""}
              icon={task.assigneeId ? <Avatar person={people[task.assigneeId]} size={20} /> : undefined}
              onChange={(id) => void attempt(() => act("updateTask", { id: task.id, assigneeId: id || null }))}
              choices={[{ value: "", label: "Nobody yet" }, ...Object.values(people).map((person) => ({ value: person.id, label: person.id === me.id ? `${person.name} (you)` : person.name }))]}
            />
          </dd>
          <dt>Comes after</dt>
          <dd className="task-needs">
            <Needs projectId={task.projectId} except={task.id} needs={task.needs} onToggle={canEdit ? (id) => void attempt(() => toggle(id)) : undefined} />
          </dd>
        </dl>
      </div>
      <Confirm open={removing} onClose={() => setRemoving(false)} title="Delete this task?" action="Delete" onConfirm={() => act("removeTask", { id: task.id }).then(onClose)}>
        “{task.title}” disappears for everyone. If an agent is on it, its changes are dropped too.
      </Confirm>
    </Dialog>
  );
}

export function NewTaskDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [needs, setNeeds] = useState<string[]>([]);
  const waitable = useBoard((state) => Object.values(state.tasks).some((task) => task.projectId === projectId && !task.done));
  const upload = useUpload(files.length, (file) => setFiles((now) => [...now, file]));
  const add = async () => {
    await act("addTask", { projectId, title, notes, needs, files: files.map((file) => file.id) });
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="New task"
      foot={
        <Button look="main" disabled={!title.trim() || upload.pending > 0} onClick={add}>
          Add to the board
        </Button>
      }
    >
      <form
        className="stack"
        data-over={upload.over || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim() && upload.pending === 0) void attempt(add);
        }}
      >
        <input className="input" autoFocus aria-label="Title" placeholder="What should get done?" value={title} onChange={(event) => setTitle(event.target.value)} />
        <textarea className="input" aria-label="Notes" placeholder="Notes for whoever does it (optional)" value={notes} onChange={(event) => setNotes(event.target.value)} />
        <FileRow files={files} pending={upload.pending} onDrop={(file) => setFiles((now) => now.filter((item) => item !== file))} />
        <div className="task-add">
          <AddFiles upload={upload} words="Add a picture or a file" />
        </div>
        {waitable && (
          <dl className="task-facts">
            <dt>Comes after</dt>
            <dd className="task-needs">
              <Needs projectId={projectId} needs={needs} onToggle={(id) => setNeeds((now) => (now.includes(id) ? now.filter((item) => item !== id) : [...now, id]))} />
            </dd>
          </dl>
        )}
      </form>
    </Dialog>
  );
}

export function IssuesDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [issues, setIssues] = useState<{ number: number; title: string; labels: string[]; added: boolean }[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [asked, setAsked] = useState(false);
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const shown = issues?.filter((issue) => !wanted || `#${issue.number} ${issue.title} ${issue.labels.join(" ")}`.toLowerCase().includes(wanted));
  if (!asked) {
    setAsked(true);
    void attempt(() => act("issues", { projectId })).then((result) => (result ? setIssues(result.issues) : onClose()));
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Bring in GitHub issues"
      width={620}
      foot={
        <Button look="main" disabled={picked.length === 0} onClick={() => act("importIssues", { projectId, numbers: picked }).then(onClose)}>
          {picked.length > 0 ? `Add ${picked.length} to the board` : "Pick some"}
        </Button>
      }
    >
      {issues && issues.length > 7 && <input className="input issues-filter" autoFocus placeholder={`Search ${issues.length} open issues`} aria-label="Search issues" value={filter} onChange={(event) => setFilter(event.target.value)} />}
      <ul className="folders-list issues">
        {shown?.map((issue) => (
          <li key={issue.number}>
            <label>
              <input type="checkbox" disabled={issue.added} checked={issue.added || picked.includes(issue.number)} onChange={(event) => setPicked(event.target.checked ? [...picked, issue.number] : picked.filter((item) => item !== issue.number))} />
              <span className="quiet num">#{issue.number}</span>
              <span className="issue-title">{issue.title}</span>
              <span className="issue-labels">{issue.added ? <span className="quiet">On the board</span> : issue.labels.slice(0, 2).map((label) => <span key={label} className="tag">{label}</span>)}</span>
            </label>
          </li>
        ))}
        {!issues && <li className="quiet folders-none">Asking GitHub…</li>}
        {shown?.length === 0 && <li className="quiet folders-none">{wanted ? "No open issue matches that." : "There are no open issues."}</li>}
      </ul>
    </Dialog>
  );
}
