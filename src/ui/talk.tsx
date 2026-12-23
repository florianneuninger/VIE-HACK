"use client";
/** The conversation with one agent. */
import { ArrowBendDownRight, Check, CheckCircle, Circle, CircleHalf, FileText, Globe, Kanban, MagnifyingGlass, PencilSimple, Terminal, Wrench, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Agent, Item, StepKind } from "../shared/types";
import { act } from "./api";
import { AskCard, AskDone, PlanCard } from "./ask";
import { FileRow } from "./attach";
import { Markdown } from "./markdown";
import { Button, PathName, withCode } from "./parts";
import { blocksOf, summary } from "./story";
import { useBoard } from "./store";

const ICONS: Record<StepKind, ReactNode> = {
  edit: <PencilSimple size={15} />,
  run: <Terminal size={15} />,
  read: <FileText size={15} />,
  search: <MagnifyingGlass size={15} />,
  web: <Globe size={15} />,
  board: <Kanban size={15} />,
  other: <Wrench size={15} />,
};

export function Talk({ agent, items, canAnswer, onPlan }: { agent: Agent; items: Item[]; canAnswer: boolean; onPlan: (askId: string) => void }) {
  const people = useBoard((state) => state.people);
  const me = useBoard((state) => state.me);
  const blocks = blocksOf(items);
  const live = agent.state === "starting" || agent.state === "working";
  const nameOf = (id: string | undefined) => (id === me.id ? "You" : (people[id ?? ""]?.name ?? "Someone"));

  return (
    <div className="talk">
      {blocks.map((block, index) => {
        if (block.type === "steps") return <Steps key={block.id} items={block.items} open={live && index === blocks.length - 1} />;
        const { item } = block;
        if (item.kind === "person") {
          return (
            <div key={item.id} className="said" data-queued={item.queued || undefined}>
              {item.by !== me.id && <span className="said-by">{nameOf(item.by)}</span>}
              {item.text && <p>{withCode(item.text)}</p>}
              {item.comments && (
                <ul className="said-notes">
                  {item.comments.map((comment, index) => (
                    <li key={index}>
                      <span className="said-at">
                        <PathName path={comment.path} /> <span className="quiet">{comment.where}</span>
                      </span>
                      {comment.code && <pre tabIndex={0}>{comment.code}</pre>}
                      <p>{withCode(comment.text)}</p>
                    </li>
                  ))}
                </ul>
              )}
              {item.files && <FileRow files={item.files} />}
              {item.output && (
                <details className="said-along">
                  <summary>What GitHub says</summary>
                  <pre className="step-output" tabIndex={0}>
                    {item.output}
                  </pre>
                </details>
              )}
              {item.queued && canAnswer && <Queued agent={agent} item={item} />}
            </div>
          );
        }
        if (item.kind === "agent") return <Markdown key={item.id} text={item.text ?? ""} />;
        if (item.kind === "ask" && item.ask) {
          const { ask } = item;
          const read = ask.kind === "plan" ? () => onPlan(ask.id) : undefined;
          if (agent.ask?.id === ask.id && canAnswer) {
            return (
              <div key={item.id} className="talk-ask">
                <AskCard agent={agent} ask={ask} onRead={read} />
              </div>
            );
          }
          if (agent.ask?.id === ask.id && read) return <PlanCard key={item.id} agent={agent} ask={ask} onRead={read} />;
          if (agent.ask?.id === ask.id) return <p key={item.id} className="quiet">{agent.name} waits for an answer: {ask.title}</p>;
          return <AskDone key={item.id} ask={ask} onRead={read} answer={item.answer} by={item.answeredBy && item.answeredBy !== me.id ? nameOf(item.answeredBy) : null} />;
        }
        if (item.kind === "note") {
          return (
            <div key={item.id} className={item.fresh ? "note note-fresh" : "note"} data-tone={item.tone}>
              {item.tone === "good" ? <Check size={15} weight="bold" /> : item.tone === "bad" ? <X size={15} weight="bold" /> : <ArrowBendDownRight size={15} />}
              <Markdown text={item.text ?? ""} />
            </div>
          );
        }
        return null;
      })}
      {live && (
        <p className="talk-now">
          {agent.away ? (
            <span className="cut">Its computer is offline. {agent.name} carries on when it is back.</span>
          ) : (
            <>
              <span className="talk-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="cut">{agent.doing ?? "Working"}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function Queued({ agent, item }: { agent: Agent; item: Item }) {
  return (
    <div className="said-queue">
      <span>
        {agent.name} reads this when {agent.away || item.forLater ? "its computer is back" : "its turn ends"}.
      </span>
      {!agent.away && !item.forLater && (
        <Button look="bare" size="small" onClick={() => act("sendNow", { agentId: agent.id })}>
          Interrupt and send now
        </Button>
      )}
      <Button look="bare" size="small" onClick={() => act("unqueue", { agentId: agent.id, itemId: item.id })}>
        Take back
      </Button>
    </div>
  );
}

function Steps({ items, open: following }: { items: Item[]; open: boolean }) {
  const [opened, setOpened] = useState<boolean | null>(null);
  const failed = items.filter((item) => item.status === "failed").length;
  const open = opened ?? following;
  const shown = open ? (following && opened === null ? items.slice(-4) : items) : [];
  const hidden = open ? items.length - shown.length : 0;
  return (
    <div className="steps">
      <button type="button" className="steps-line" aria-expanded={open} onClick={() => setOpened(hidden > 0 ? true : !open)}>
        {summary(items)}
        {failed > 0 && <span className="minus"> · {failed === items.length ? "failed" : `${failed} failed`}</span>}
        {hidden > 0 && <span className="quiet"> · show all</span>}
      </button>
      {shown.map((item) => (
        <Step key={item.id} item={item} />
      ))}
    </div>
  );
}

function Step({ item }: { item: Item }) {
  const [open, setOpen] = useState(false);
  const body = (
    <>
      <span className="step-icon">{item.status === "running" ? <span className="spinner" /> : item.status === "failed" ? <X size={15} weight="bold" className="minus" /> : ICONS[item.step ?? "other"]}</span>
      {item.label && (item.step === "edit" || item.step === "read") ? <PathName path={item.label} /> : <span className="cut mono">{item.label}</span>}
      {(item.added ?? 0) + (item.removed ?? 0) > 0 && (
        <span className="num quiet">
          {item.added ? <span className="plus">+{item.added.toLocaleString("en")}</span> : null} {item.removed ? <span className="minus">−{item.removed.toLocaleString("en")}</span> : null}
        </span>
      )}
    </>
  );
  if (!item.output && (item.label?.length ?? 0) < 90) return <div className="step">{body}</div>;
  return (
    <>
      <button type="button" className="step" aria-expanded={open} onClick={() => setOpen(!open)}>
        {body}
      </button>
      {open && (
        <pre className="step-output" tabIndex={0}>
          {(item.label?.length ?? 0) >= 90 && `${item.label}\n\n`}
          {item.output}
        </pre>
      )}
    </>
  );
}

export function Plan({ items, live }: { items: Item[]; live: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  const plan = items.findLast((item) => item.kind === "plan")?.plan;
  const now = plan?.findIndex((entry) => entry.status === "doing") ?? -1;
  // A long plan scrolls. What the agent is at should be in sight, with the step before it.
  useEffect(() => {
    const row = list.current?.children[Math.max(0, now - 1)] as HTMLElement | undefined;
    if (row) list.current!.scrollTop = row.offsetTop - list.current!.offsetTop;
  }, [now]);
  if (!plan || plan.length === 0) return null;
  const done = plan.filter((entry) => entry.status === "done").length;
  // The result says it all then.
  if (!live && done === plan.length) return null;
  return (
    <details className="plan" open={done < plan.length}>
      <summary>
        To do <span className="quiet num">{done} of {plan.length}</span>
      </summary>
      <ol ref={list} tabIndex={plan.length > 5 ? 0 : undefined}>
        {plan.map((entry, index) => (
          <li key={index} data-status={entry.status}>
            {entry.status === "done" ? <CheckCircle size={16} weight="fill" className="plus" /> : entry.status === "doing" ? <CircleHalf size={16} weight="fill" /> : <Circle size={16} />}
            <span>{entry.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
