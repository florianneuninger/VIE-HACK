/** Pictures and files that people put into messages and tasks. They live in the database, so every backup has them. */
import type { Attachment } from "../shared/types.ts";
import { requireRole, type PersonRow } from "./auth.ts";
import { agentRow, attachmentsOf, mayRead, type AttachmentRow } from "./board.ts";
import { all, atomic, newId, now, one, run } from "./db.ts";
import { must, notAllowed, Oops } from "./oops.ts";

/** What belongs to no message yet. More than this of one person is not needed, so the oldest go. */
const LOOSE = 40;
/** So many at one message or task. The page says the same before it comes to that. */
export const MOST_FILES = 10;

/** Known by its first bytes, not by its name. Everything else is only ever handed out as a download. */
export function pictureType(bytes: Buffer): string | null {
  const head = bytes.toString("latin1", 0, 12);
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(head)) return "image/gif";
  if (head.startsWith("RIFF") && head.endsWith("WEBP")) return "image/webp";
  return null;
}

/** `picture`: the browser could show it. A broken one would only confuse the agent. */
export function keepFile(person: PersonRow, name: string, bytes: Buffer, picture: boolean): Attachment {
  requireRole(person, "member");
  if (bytes.length === 0) throw new Oops("invalid", "That file is empty.");
  const kept: Attachment = {
    id: newId("att"),
    name: name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(-120) || "file",
    type: (picture && pictureType(bytes)) || "application/octet-stream",
    size: bytes.length,
  };
  atomic(() => {
    run("insert into attachments (id, name, type, size, data, person_id, created_at) values (?, ?, ?, ?, ?, ?, ?)", kept.id, kept.name, kept.type, kept.size, bytes, person.id, now());
    run(
      "delete from attachments where id in (select id from attachments where person_id = ? and task_id is null and agent_id is null order by created_at desc, rowid desc limit -1 offset ?)",
      person.id,
      LOOSE,
    );
  });
  return kept;
}

const read = (id: string) => must(one<AttachmentRow & { data: Uint8Array }>("select * from attachments where id = ?", id), "That file");

/** Tasks are for the whole team. What went to an agent is as private as the conversation, and what was not sent yet belongs to one person. */
export function openFile(person: PersonRow, id: string): AttachmentRow & { data: Uint8Array } {
  const row = read(id);
  if (row.task_id) return row;
  if (row.agent_id ? mayRead(agentRow(row.agent_id), person.id) : row.person_id === person.id) return row;
  throw notAllowed("This file belongs to a private conversation.");
}

/** A computer gets the files of the agents that work on it, and no others. */
export function fileForComputer(computerId: string, id: string): AttachmentRow & { data: Uint8Array } {
  const row = read(id);
  if (!row.agent_id || agentRow(row.agent_id).computer_id !== computerId) throw notAllowed("This file is for an agent on another computer.");
  return row;
}

/** Puts what someone has just uploaded into its place. */
export function attach(person: PersonRow, ids: string[], to: { agentId: string } | { taskId: string }): Attachment[] {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return [];
  if (wanted.length > MOST_FILES) throw new Oops("invalid", `That is too much at once. ${MOST_FILES} files fit.`);
  atomic(() => {
    for (const id of wanted) {
      const changes = "agentId" in to
        ? run("update attachments set agent_id = ? where id = ? and person_id = ? and task_id is null and agent_id is null", to.agentId, id, person.id)
        : run("update attachments set task_id = ? where id = ? and person_id = ? and task_id is null and agent_id is null", to.taskId, id, person.id);
      if (changes === 0) throw new Oops("no_file", "One of the files is no longer there. Take it out and add it again.");
    }
  });
  const kept = attachmentsOf("agentId" in to ? "agent_id" : "task_id", "agentId" in to ? to.agentId : to.taskId);
  return wanted.map((id) => kept.find((file) => file.id === id)!);
}

/** An agent gets its own copies of what belongs to its task. They stay in the conversation, whatever happens to the task. */
export function handOver(taskId: string, agentId: string): Attachment[] {
  return attachmentsOf("task_id", taskId).map((file) => {
    const id = newId("att");
    run("insert into attachments (id, name, type, size, data, person_id, agent_id, created_at) select ?, name, type, size, data, person_id, ?, ? from attachments where id = ?", id, agentId, now(), file.id);
    return { ...file, id };
  });
}

export function changeTaskFiles(person: PersonRow, taskId: string, add: string[], drop: string[]): void {
  atomic(() => {
    for (const id of drop) run("delete from attachments where id = ? and task_id = ?", id, taskId);
    attach(person, add, { taskId });
    if (add.length > 0 && attachmentsOf("task_id", taskId).length > MOST_FILES) throw new Oops("invalid", `That is too much for one task. ${MOST_FILES} files fit.`);
  });
}

/** A message was taken back before anyone read it. */
export function dropFiles(agentId: string, files: Attachment[] | undefined): void {
  for (const file of files ?? []) run("delete from attachments where id = ? and agent_id = ?", file.id, agentId);
}

/** Uploaded, but never sent. */
export function sweepFiles(): void {
  const old = new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString();
  for (const { id } of all<{ id: string }>("select id from attachments where task_id is null and agent_id is null and created_at < ?", old)) run("delete from attachments where id = ?", id);
}
