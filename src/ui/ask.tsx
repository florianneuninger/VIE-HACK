"use client";
/** A question only a person can answer. The same card everywhere: home, board and conversation. */
import { CheckCircle, Circle, Square, CheckSquare } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { gist } from "../shared/comments";
import type { Agent, Answer, Ask } from "../shared/types";
import { act } from "./api";
import { Markdown } from "./markdown";
import { Button, withCode } from "./parts";
import { attempt } from "./store";

/** `onRead` opens a plan next to the conversation. Elsewhere it is a link to there. */
export function AskCard({ agent, ask, onRead }: { agent: Agent; ask: Ask; onRead?: () => void }) {
  const [sent, setSent] = useState(false);
  const answer = async (given: Answer) => {
    setSent(true);
    const ok = await attempt(() => act("answer", { agentId: agent.id, askId: ask.id, answer: given }).then(() => true));
    if (!ok) setSent(false);
  };
  // Without its computer the answer would not reach it.
  const off = sent || agent.away;
  return (
    <>
      {ask.kind === "plan" ? <PlanCard agent={agent} ask={ask} sent={off} answer={answer} onRead={onRead} /> : ask.kind === "permission" ? <Permission agent={agent} ask={ask} sent={off} answer={answer} /> : <Questions key={ask.id} ask={ask} sent={off} answer={answer} />}
      {agent.away && <p className="ask-away">Its computer is offline. You can answer when it is back.</p>}
    </>
  );
}

/** `answer` is missing for those who may only read. */
export function PlanCard({ agent, ask, sent, answer, onRead }: { agent: Agent; ask: Ask; sent?: boolean; answer?: (given: Answer) => Promise<void>; onRead?: () => void }) {
  const { title, steps, more } = gist(ask.detail ?? "");
  const yes = ask.options.find((option) => option.tone === "yes");
  return (
    <div className="ask ask-plan">
      <p className="ask-title">
        {agent.name} has a plan{title && `: ${title}`}
      </p>
      {!onRead && steps.length > 0 && (
        <ol className="ask-steps">
          {steps.map((step, index) => (
            <li key={index}>{withCode(step)}</li>
          ))}
          {more > 0 && <li className="quiet ask-more">and {more} more</li>}
        </ol>
      )}
      <div className="ask-options">
        {answer && yes && (
          <Button look="main" disabled={sent} onClick={() => answer({ option: yes.id })}>
            {yes.label}
          </Button>
        )}
        {onRead ? (
          <Button className="ask-read" onClick={onRead}>
            Read the plan
          </Button>
        ) : (
          <Link className="btn btn-line" href={`/a/${agent.id}`}>
            Read the plan
          </Link>
        )}
      </div>
    </div>
  );
}

/** What goes and what comes, the way changes look everywhere else. */
const inColour = (patch: string) =>
  patch.split("\n").map((line, index) => (
    <span key={index} className={/^\+(?!\+\+ )/.test(line) ? "plus" : /^-(?!-- )/.test(line) ? "minus" : undefined}>
      {line}
      {"\n"}
    </span>
  ));

function Permission({ agent, ask, sent, answer }: { agent: Agent; ask: Ask; sent: boolean; answer: (given: Answer) => Promise<void> }) {
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState("");
  const no = ask.options.find((option) => option.tone === "no");
  return (
    <div className="ask">
      <p className="ask-title">
        {agent.name} wants to {ask.title.charAt(0).toLowerCase()}
        {ask.title.slice(1)}
      </p>
      {/* One that scrolls has to be reachable with the keyboard. A short one would only be in the way. */}
      {ask.detail && <pre className="ask-detail" tabIndex={ask.detail.length > 400 || ask.detail.split("\n").length > 9 ? 0 : undefined}>{/^Edit/.test(ask.title) ? inColour(ask.detail) : ask.detail}</pre>}
      {refusing && no ? (
        <form
          className="ask-refuse"
          onSubmit={(event) => {
            event.preventDefault();
            void answer({ option: no.id, note: note.trim() || undefined });
          }}
        >
          <input className="input" autoFocus value={note} onChange={(event) => setNote(event.target.value)} placeholder="What should it do instead? (optional)" aria-label="What should it do instead?" />
          <Button type="submit" look="main" disabled={sent}>
            Send
          </Button>
          <Button look="bare" onClick={() => setRefusing(false)}>
            Back
          </Button>
        </form>
      ) : (
        <div className="ask-options">
          {ask.options.map((option) => (
            <Button key={option.id} look={option.tone === "yes" ? "main" : "line"} disabled={sent} title={option.help} onClick={() => (option.tone === "no" && option.id === no?.id ? setRefusing(true) : void answer({ option: option.id }))}>
              {option.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function Questions({ ask, sent, answer }: { ask: Ask; sent: boolean; answer: (given: Answer) => Promise<void> }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [own, setOwn] = useState<Record<string, string>>({});
  const single = ask.questions.length === 1 && !ask.questions[0]!.multi;
  const answers = Object.fromEntries(ask.questions.map((question) => [question.id, [...(picked[question.id] ?? []), ...(own[question.id]?.trim() ? [own[question.id]!.trim()] : [])]]));
  const complete = Object.values(answers).every((list) => list.length > 0);

  return (
    <form
      className="ask"
      onSubmit={(event) => {
        event.preventDefault();
        if (complete) void answer({ answers });
      }}
    >
      {ask.questions.map((question) => (
        <fieldset key={question.id} disabled={sent}>
          <legend className="ask-title">{question.question}</legend>
          <div className="ask-choices">
            {question.options.map((option) => {
              const on = picked[question.id]?.includes(option.label) ?? false;
              return (
                <button
                  key={option.id}
                  type="button"
                  className="ask-choice"
                  aria-pressed={single ? undefined : on}
                  onClick={() => {
                    if (single) return void answer({ answers: { [question.id]: [option.label] } });
                    const list = picked[question.id] ?? [];
                    setPicked({ ...picked, [question.id]: question.multi ? (on ? list.filter((item) => item !== option.label) : [...list, option.label]) : [option.label] });
                    if (!question.multi) setOwn({ ...own, [question.id]: "" });
                  }}
                >
                  {!single && (question.multi ? on ? <CheckSquare size={18} weight="fill" /> : <Square size={18} /> : on ? <CheckCircle size={18} weight="fill" /> : <Circle size={18} />)}
                  <span>
                    <b>{option.label}</b>
                    {option.help && <span className="pop-help">{option.help}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <input
            className="input"
            value={own[question.id] ?? ""}
            aria-label="Your own answer"
            placeholder={question.options.length > 0 ? "Or write your own answer" : "Write your answer"}
            onChange={(event) => {
              setOwn({ ...own, [question.id]: event.target.value });
              if (!question.multi && event.target.value) setPicked({ ...picked, [question.id]: [] });
            }}
          />
        </fieldset>
      ))}
      {(!single || own[ask.questions[0]!.id]?.trim()) && (
        <div className="ask-options">
          <Button type="submit" look="main" disabled={!complete || sent}>
            Answer
          </Button>
        </div>
      )}
    </form>
  );
}

/** What was asked and what the person said, once it is settled. */
export function AskDone({ ask, answer, by, onRead }: { ask: Ask; answer: Answer | undefined; by: string | null; onRead?: () => void }) {
  if (ask.kind === "plan") {
    const approved = ask.options.find((option) => option.id === answer?.option)?.tone === "yes";
    return (
      <div className="ask-done">
        <button type="button" className="text-link" onClick={onRead}>
          {gist(ask.detail ?? "").title ?? "The plan"}
        </button>
        <b>{!answer ? "Not answered" : approved ? (answer.plan ? "Approved with changes" : "Approved") : "Sent back"}</b>
        {by && <span className="quiet">{by}</span>}
        {answer?.note && (
          <div className="ask-note">
            <Markdown text={answer.note} />
          </div>
        )}
      </div>
    );
  }
  const words = !answer
    ? "Not answered"
    : ask.kind === "permission"
      ? `${ask.options.find((option) => option.id === answer.option)?.label ?? answer.option}${answer.note ? `: ${answer.note}` : ""}`
      : Object.values(answer.answers ?? {})
          .map((list) => list.join(", "))
          .join(" · ");
  return (
    <div className="ask-done">
      <span className="quiet">{ask.kind === "permission" ? `${ask.title}${ask.detail ? ": " : ""}` : ask.title}</span>
      {ask.kind === "permission" && ask.detail && <code className="cut">{ask.detail.split("\n")[0]}</code>}
      <b>{words}</b>
      {by && <span className="quiet">{by}</span>}
    </div>
  );
}
