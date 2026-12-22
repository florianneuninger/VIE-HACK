"use client";
import { ArrowClockwise, ArrowSquareOut, Play, Stop, X } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Agent, Computer, Project } from "../shared/types";
import { act } from "./api";
import { Button, Dialog, IconButton, TextField } from "./parts";
import { useBoard } from "./store";

/** Starts the project from the agent's copy. The first time, someone has to say how. */
export function TryButton({ agent, project, main }: { agent: Agent; project: Project; main?: boolean }) {
  const { me } = useBoard();
  const [asking, setAsking] = useState(false);
  const admin = me.role === "owner" || me.role === "admin";
  if (agent.trial || agent.away || (!project.run && !admin)) return null;
  return (
    <>
      <Button look={main ? "main" : "line"} onClick={() => (project.run ? act("tryOut", { agentId: agent.id }) : setAsking(true))}>
        <Play size={16} /> Try it
      </Button>
      {asking && <HowToStart agent={agent} project={project} onClose={() => setAsking(false)} />}
    </>
  );
}

function HowToStart({ agent, project, onClose }: { agent: Agent; project: Project; onClose: () => void }) {
  const [ways, setWays] = useState<string[] | null>(null);
  const [command, setCommand] = useState("");
  useEffect(() => {
    let gone = false;
    act("waysToTry", { agentId: agent.id }).then(
      ({ commands }) => {
        if (gone) return;
        setWays(commands);
        setCommand((now) => now || (commands[0] ?? ""));
      },
      () => !gone && setWays([]),
    );
    return () => {
      gone = true;
    };
  }, [agent.id]);
  const start = async () => {
    await act("tryOut", { agentId: agent.id, command: command.trim() });
    onClose();
  };
  const others = (ways ?? []).filter((way) => way !== command);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`How does ${project.name} start?`}
      width={520}
      foot={
        <Button look="main" disabled={!command.trim()} onClick={start}>
          <Play size={16} /> Try it
        </Button>
      }
    >
      <div className="stack">
        <p>
          This runs in {agent.name}&apos;s copy, so you see the project with its changes. You are only asked once: the command is kept in the project&apos;s settings.
        </p>
        <TextField label="Command" className="input mono" placeholder={ways === null ? "Taking a look…" : "npm run dev"} value={command} onChange={(event) => setCommand(event.target.value)} onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && command.trim() && void start()} help="A web server should listen on the port in $PORT, or say where it is." />
        {others.length > 0 && (
          <div className="trial-ways" role="group" aria-label="Other ways">
            {others.map((way) => (
              <Button key={way} size="small" className="mono" onClick={() => setCommand(way)}>
                {way}
              </Button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}

const HERE = ["localhost", "127.0.0.1", "[::1]"];

/** What is running, where to look at it, and what it says. */
export function TrialCard({ agent, project, computer, canSteer, busy }: { agent: Agent; project: Project; computer: Computer | undefined; canSteer: boolean; busy: boolean }) {
  const trial = agent.trial!;
  const { url, output, code } = trial;
  const over = trial.state === "ended";
  const again = () => act("tryOut", { agentId: agent.id });
  const stop = () => act("stopTrial", { agentId: agent.id });
  // The address only means something on the computer where it runs. Is that the one in front of this person?
  const sure = computer?.isServer === true && HERE.includes(location.hostname);
  const never = computer?.isServer === true && !sure;
  const place = computer?.name ?? "its computer";
  return (
    <section className="trial" data-bad={(over && !!code) || undefined} aria-label="Trying it out">
      <header>
        {!over && <span className={url ? "trial-on" : "spinner"} aria-hidden="true" />}
        <p>
          {over ? (code ? "It ended with an error." : output ? "This is what it printed." : "It ran, and printed nothing.") : url ? "It is running." : "Starting…"}{" "}
          <span className="quiet">
            {!over && url && !sure ? (never ? `On the server, at ${url.replace(/^https?:\/\//, "")}. It cannot be opened from here.` : `Open it on ${place}.`) : <code>{project.run}</code>}
          </span>
        </p>
        {canSteer && over && (
          <IconButton label="Close" onClick={stop}>
            <X size={15} />
          </IconButton>
        )}
      </header>
      {output && (over || !url ? <Output text={output} /> : <details><summary>What it says</summary><Output text={output} /></details>)}
      {((url && !never) || canSteer) && (
        <div className="ask-options">
          {url && !never && (
            <a className="btn btn-main" href={url} target="_blank" rel="noreferrer">
              Open {url.replace(/^https?:\/\//, "").replace(/\/$/, "")} <ArrowSquareOut size={15} />
            </a>
          )}
          {canSteer && over && !!code && !busy && (
            <Button look="main" onClick={() => act("fixTrial", { agentId: agent.id })}>
              Let {agent.name} fix it
            </Button>
          )}
          {canSteer && over && (
            <Button onClick={again}>
              <ArrowClockwise size={16} /> Try again
            </Button>
          )}
          {canSteer && !over && (
            <Button look="bare" onClick={stop}>
              <Stop size={16} /> Stop
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** Stays at the end, where the news is. */
function Output({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [text]);
  return (
    <pre ref={box} tabIndex={0} aria-label="What it printed">
      {text.trim()}
    </pre>
  );
}
