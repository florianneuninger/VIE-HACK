"use client";
/** The way in: first setup, signing in, joining with a link. */
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Role } from "../shared/types";
import { Problem, send } from "./api";
import { Critter, Logo } from "./critter";
import { Button, TextField } from "./parts";

interface Status {
  needsSetup: boolean;
  local: boolean;
  signedIn: boolean;
  team: string | null;
}

const CROWD = ["Wren", "Koda", "Ziggy", "Clover", "Pixel", "Bramble", "Fig"];

function Frame({ title, words, children }: { title: string; words?: ReactNode; children?: ReactNode }) {
  return (
    <main className="door">
      <div className="door-box">
        <Logo size={34} />
        <h1>{title}</h1>
        {words && <p className="quiet">{words}</p>}
        {children}
      </div>
      <div className="door-crowd" aria-hidden="true">
        {CROWD.map((name, index) => (
          <Critter key={name} name={name} mood={index === 2 ? "asking" : index % 3 === 0 ? "ready" : "working"} size={72} tile={false} />
        ))}
      </div>
    </main>
  );
}

/** A form that shows what went wrong right above its button. */
function DoorForm({ fields, action, submit }: { fields: ReactNode; action: string; submit: (data: Record<string, string>) => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // On a phone this would open the keyboard over half the form before anyone asked for it.
    if (matchMedia("(pointer: fine)").matches) form.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
  }, []);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await submit(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>);
    } catch (error) {
      setProblem(error instanceof Problem ? error.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  }
  return (
    <form ref={form} className="stack" onSubmit={(event) => void onSubmit(event)}>
      {fields}
      {problem && (
        <p className="wrong" role="alert">
          {problem}
        </p>
      )}
      <Button type="submit" look="main" size="large" wide busy={busy}>
        {action}
      </Button>
    </form>
  );
}

const inside = () => location.replace("/");

export function Enter() {
  const key = useSearchParams().get("key") ?? "";
  const [status, setStatus] = useState<Status | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void (async () => {
      const found = await send<Status>("/api/door/status");
      if (found.signedIn && !found.needsSetup) return inside();
      if (found.local && !found.needsSetup && key) {
        await send("/api/door/enter", { key });
        return inside();
      }
      setStatus(found);
    })().catch((error: Error) => {
      setProblem(error.message);
      void send<Status>("/api/door/status").then(setStatus, () => {});
    });
  }, [key]);

  if (!status) return <Frame title={problem ? "That did not work" : "One moment"} words={problem} />;
  const keyField = key ? <input type="hidden" name="key" value={key} /> : <TextField label="Code from the terminal" name="key" required autoComplete="off" placeholder="ABCD-EFGH-JKMN" help="It was printed where Crowd Controll was started." />;

  if (status.needsSetup && status.local) {
    return (
      <Frame title="Meet your crowd" words="Coding agents that work for you side by side, each in its own copy of your project. You decide what they do and what gets in.">
        <DoorForm
          action="Let's go"
          fields={
            <>
              <TextField label="What should we call you?" name="name" required autoComplete="name" maxLength={80} />
              {keyField}
            </>
          }
          submit={async ({ name, key: code }) => {
            await send("/api/door/setup", { key: code, name, team: "" });
            inside();
          }}
        />
      </Frame>
    );
  }
  if (status.needsSetup) {
    return (
      <Frame title="Set up your team" words="You will be the owner. Afterwards you invite the others with a link.">
        <DoorForm
          action="Create the team"
          fields={
            <>
              {!key && keyField}
              {key && keyField}
              <TextField label="Team name" name="team" required maxLength={60} />
              <TextField label="Your name" name="name" required autoComplete="name" maxLength={80} />
              <TextField label="Email" name="email" type="email" required autoComplete="email" />
              <TextField label="Password" name="password" type="password" required minLength={10} autoComplete="new-password" help="At least 10 characters." />
            </>
          }
          submit={async (data) => {
            await send("/api/door/setup", data);
            inside();
          }}
        />
      </Frame>
    );
  }
  if (status.local) {
    return (
      <Frame title="Welcome back" words="Open the link from the terminal where Crowd Controll was started, or type its code here.">
        <DoorForm
          action="Come in"
          fields={
            <>
              {problem && <p className="wrong">{problem}</p>}
              <TextField label="Code" name="key" required autoComplete="off" placeholder="ABCD-EFGH-JKMN" />
            </>
          }
          submit={async (data) => {
            await send("/api/door/enter", data);
            inside();
          }}
        />
      </Frame>
    );
  }
  return (
    <Frame title={status.team ?? "Crowd Controll"} words="Sign in to see your board.">
      <DoorForm
        action="Sign in"
        fields={
          <>
            <TextField label="Email" name="email" type="email" required autoComplete="username" />
            <TextField label="Password" name="password" type="password" required autoComplete="current-password" help="Forgot it? An admin of your team can send you a new link. Whoever runs the server can make one too." />
          </>
        }
        submit={async (data) => {
          await send("/api/door/in", data);
          inside();
        }}
      />
    </Frame>
  );
}

interface Invite {
  kind: "join" | "reset";
  team: string;
  from: string | null;
  name: string | null;
  email: string | null;
  role: Role | null;
}

export function Join({ code }: { code: string }) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void send<Invite>(`/api/door/invite?code=${encodeURIComponent(code)}`).then(setInvite, (error: Error) => setProblem(error.message));
  }, [code]);
  if (problem) return <Frame title="This link does not work" words={problem} />;
  if (!invite) return <Frame title="One moment" />;
  const reset = invite.kind === "reset";
  return (
    <Frame title={reset ? `Hi ${invite.name}` : `Join ${invite.team}`} words={reset ? "Choose a new password." : `${invite.from ?? "Your team"} invited you. Here you work on projects together with coding agents.`}>
      <DoorForm
        action={reset ? "Save and sign in" : "Join"}
        fields={
          <>
            {!reset && (
              <>
                <TextField label="Your name" name="name" required autoComplete="name" maxLength={80} />
                <TextField label="Email" name="email" type="email" required autoComplete="email" help="You sign in with it." />
              </>
            )}
            <TextField label="Password" name="password" type="password" required minLength={10} autoComplete="new-password" help="At least 10 characters." />
          </>
        }
        submit={async (data) => {
          await send("/api/door/join", { ...data, code });
          inside();
        }}
      />
    </Frame>
  );
}
