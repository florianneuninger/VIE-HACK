"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Project } from "../shared/types";
import { act } from "./api";
import { Button, Confirm, Dialog, Field, TextField } from "./parts";
import { toast, useBoard } from "./store";

export function ProjectSettings({ project, onClose }: { project: Project; onClose: () => void }) {
  const { me, computers } = useBoard();
  const router = useRouter();
  const admin = me.role === "owner" || me.role === "admin";
  const [name, setName] = useState(project.name);
  const [guide, setGuide] = useState(project.guide);
  const [setup, setSetup] = useState(project.setup);
  const [run, setRun] = useState(project.run);
  const [branch, setBranch] = useState(project.defaultBranch);
  const [removing, setRemoving] = useState(false);
  const canEdit = me.role !== "viewer";
  return (
    <Dialog
      open
      onClose={onClose}
      title={project.name}
      width={600}
      foot={
        canEdit && (
          <>
            {(admin || project.createdBy === me.id) && (
              <Button look="bare" onClick={() => setRemoving(true)}>
                Remove project
              </Button>
            )}
            <span className="grow" />
            <Button
              look="main"
              onClick={async () => {
                await act("updateProject", { id: project.id, name, guide, defaultBranch: branch, ...(admin ? { setup, run } : {}) });
                toast("Saved.");
                onClose();
              }}
            >
              Save
            </Button>
          </>
        )
      }
    >
      <fieldset className="stack" disabled={!canEdit}>
        <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} />
        <Field label="What every agent should know" help="Every new agent on this project reads this first.">
          {(id) => <textarea id={id} className="input" value={guide} onChange={(event) => setGuide(event.target.value)} placeholder="How things are done here. Conventions, commands, what to leave alone." />}
        </Field>
        <TextField label="Prepare each copy with" className="input mono" placeholder="npm install" value={setup} disabled={!admin} onChange={(event) => setSetup(event.target.value)} help={admin ? "Runs once in every agent's own copy, before it starts." : "Only an admin can change this, because it runs on everyone's computers."} />
        <TextField label="Try it with" className="input mono" placeholder="npm run dev" value={run} disabled={!admin} onChange={(event) => setRun(event.target.value)} help={admin ? "Starts the project from an agent's copy, when someone presses “Try it”." : "Only an admin can change this, too."} />
        <TextField label="Main branch" className="input mono" value={branch} onChange={(event) => setBranch(event.target.value)} help="Agents start from here, and finished work goes back into it." />
        <div className="field">
          <span className="field-label">Copies</span>
          <ul className="facts">
            {project.checkouts.map((checkout) => (
              <li key={checkout.computerId}>
                <span>{computers[checkout.computerId]?.name ?? "A removed computer"}</span>
                <code className="cut quiet">{checkout.path ?? (checkout.state === "preparing" ? "On its way" : "Failed")}</code>
              </li>
            ))}
          </ul>
        </div>
      </fieldset>
      <Confirm
        open={removing}
        onClose={() => setRemoving(false)}
        title={`Remove ${project.name}?`}
        action="Remove"
        onConfirm={async () => {
          await act("removeProject", { id: project.id });
          router.push("/");
        }}
      >
        Its board and conversations are deleted for everyone, and unmerged agent work is dropped. The project folder itself stays where it is.
      </Confirm>
    </Dialog>
  );
}
