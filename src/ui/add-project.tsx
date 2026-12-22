"use client";
import { ArrowLeft, ArrowUp, FolderSimple, GitBranch, GithubLogo, Lock, Play } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { ActionResult } from "../server/rpc";
import { inSentence } from "../shared/names";
import type { FolderListing } from "../shared/protocol";
import type { Computer } from "../shared/types";
import { act } from "./api";
import { ConnectSteps } from "./connect";
import { Critter } from "./critter";
import { GithubConnect } from "./github";
import { ago, defaultHarness, isUsable, listOf, usableComputers } from "./look";
import { Button, CopyLine, Dialog, Picker, TextField } from "./parts";
import { attempt, useBoard } from "./store";

type Way = "folder" | "github" | "address";

/** Computers whose folders this person may look through. */
function useMyComputers(): { mine: Computer[]; usable: Computer[] } {
  const { computers, me, server } = useBoard();
  const usable = usableComputers(computers, me, server.agentsOnServer).filter((computer) => computer.online);
  const admin = me.role === "owner" || me.role === "admin";
  return { usable, mine: usable.filter((computer) => (computer.isServer ? admin : computer.ownerId === me.id)) };
}

/** The first thing anyone sees. One question, four ways to answer it. */
export function AddProjectStart() {
  const { me, server } = useBoard();
  const { mine, usable } = useMyComputers();
  const [way, setWay] = useState<Way | null>(null);
  const here = usable[0];
  const found = (here?.harnesses ?? []).filter((item) => isUsable(item) && item.id !== "practice").map((item) => item.label);
  const waiting = (here?.harnesses ?? []).filter((item) => item.available && item.signedIn === false);
  const go = useOpenProject();

  if (me.role === "viewer") {
    return (
      <div className="home">
        <h1 className="home-title">Nothing here yet.</h1>
        <p className="quiet">As soon as someone on the team adds a project, you can watch it here.</p>
      </div>
    );
  }
  if (!here && !server.agentsOnServer) {
    return (
      <div className="home first">
        <h1 className="home-title">Hi {me.name.split(" ")[0]}. First, connect a computer.</h1>
        <p className="first-lead">Agents run on a computer you choose, with the logins and files that are on it. Your own laptop is fine.</p>
        <div className="crowd" aria-hidden="true">
          {["Koda", "Clover", "Ziggy"].map((name) => (
            <Critter key={name} name={name} mood="sleeping" size={56} tile={false} />
          ))}
        </div>
        <div className="first-connect">
          <ConnectSteps />
        </div>
      </div>
    );
  }
  if (here?.noGit) {
    return (
      <div className="home first">
        <h1 className="home-title">Hi {me.name.split(" ")[0]}. First, install Git.</h1>
        <p className="first-lead">Every agent works in its own copy of your project, and every change can be undone. Git does that, and it is not on {server.local ? "this computer" : inSentence(here.name)} yet.</p>
        <div className="crowd" aria-hidden="true">
          {["Koda", "Clover", "Ziggy"].map((name) => (
            <Critter key={name} name={name} mood="sleeping" size={56} tile={false} />
          ))}
        </div>
        <div className="first-connect">
          <GitSteps computer={here} />
        </div>
      </div>
    );
  }
  return (
    <div className="home first">
      <h1 className="home-title">{way ? { folder: "Which folder?", github: "Which repository?", address: "Where is it?" }[way] : `Hi ${me.name.split(" ")[0]}. Where is your code?`}</h1>
      {way ? (
        <div className="first-way">
          <Button look="bare" size="small" onClick={() => setWay(null)}>
            <ArrowLeft size={14} /> Back
          </Button>
          <AddBy way={way} onAdded={() => {}} />
        </div>
      ) : (
        <>
          <div className="ways">
            {mine.length > 0 && (
              <WayButton who="Koda" tone="sky" icon={<FolderSimple size={24} />} title={server.local ? "On this computer" : "In a folder"} help="Pick a project folder" onClick={() => setWay("folder")} />
            )}
            <WayButton who="Clover" tone="sage" icon={<GithubLogo size={24} />} title="On GitHub" help="Pick a repository" onClick={() => setWay("github")} />
            <WayButton who="Ziggy" tone="mist" icon={<GitBranch size={24} />} title="Somewhere else" help="Paste a Git address" onClick={() => setWay("address")} />
            <WayButton
              who="Pixel"
              tone="sand"
              icon={<Play size={24} />}
              title="Just looking"
              help="Start with a small sample project"
              disabled={!here}
              onClick={async () => {
                await go((await act("addSample", { computerId: here!.id })).id);
              }}
            />
          </div>
          <p className="first-agents quiet">
            {!here
              ? "Looking for coding agents…"
              : here.harnesses.length === 0
                ? `Looking for coding agents on ${here.name}…`
                : found.length > 0
                  ? `Ready to work on ${here.name}: ${listOf(found)}.`
                  : waiting.length > 0
                    ? `${listOf(waiting.map((item) => item.label))} ${waiting.length === 1 ? "is" : "are"} on ${here.name}, but not signed in yet.`
                    : `There is no coding agent on ${inSentence(here.name)} yet. The sample project works without one.`}
            {here && here.harnesses.length > 0 && found.length === 0 && (
              <>
                {" "}
                <Link href="/settings/agents" className="text-link">
                  {waiting.length > 0 ? "Show me how to sign in" : "Show me how to get one"}
                </Link>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}

export function GitSteps({ computer }: { computer: Computer }) {
  const { server } = useBoard();
  const mac = computer.platform === "darwin";
  return (
    <div className="stack">
      <p>Open a terminal{server.local && computer.isServer ? "" : ` on ${inSentence(computer.name)}`}, and paste this:</p>
      <CopyLine text={mac ? "xcode-select --install" : "sudo apt install git"} />
      <p className="quiet row" role="status">
        <span className="spinner" /> Waiting for it. This page goes on by itself.
      </p>
      {!mac && <p className="field-help">That is for Ubuntu and Debian. Elsewhere, install the package “git” the way you install others.</p>}
    </div>
  );
}

function WayButton({ who, tone, icon, title, help, onClick, disabled }: { who: string; tone: string; icon: ReactNode; title: string; help: string; onClick: () => unknown; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="way"
      data-tone={tone}
      disabled={disabled || busy}
      onClick={() => {
        const result = onClick();
        if (!(result instanceof Promise)) return;
        setBusy(true);
        void attempt(() => result).finally(() => setBusy(false));
      }}
    >
      {busy ? <span className="spinner" /> : icon}
      <span>
        <b>{title}</b>
        <span>{help}</span>
      </span>
      <Critter name={who} mood={busy ? "working" : "ready"} size={76} tile={false} />
    </button>
  );
}

export function AddProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { mine } = useMyComputers();
  const [way, setWay] = useState<Way>("folder");
  const ways: { id: Way; label: string }[] = [...(mine.length > 0 ? [{ id: "folder" as const, label: "Folder" }] : []), { id: "github", label: "GitHub" }, { id: "address", label: "Git address" }];
  const current = ways.some((item) => item.id === way) ? way : ways[0]!.id;
  return (
    <Dialog open={open} onClose={onClose} title="Add a project" width={600}>
      <div className="tabs" role="tablist">
        {ways.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === current} onClick={() => setWay(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <AddBy way={current} onAdded={onClose} />
    </Dialog>
  );
}

function useOpenProject(): (id: string) => Promise<void> {
  const router = useRouter();
  return async (id) => {
    // The live update may come a moment after the answer.
    for (let tries = 0; tries < 20 && !useBoard.getState().projects[id]; tries += 1) await new Promise((done) => setTimeout(done, 50));
    const project = useBoard.getState().projects[id];
    if (project) router.push(`/p/${project.slug}`);
  };
}

function AddBy({ way, onAdded }: { way: Way; onAdded: () => void }) {
  const go = useOpenProject();
  const added = async (id: string) => {
    onAdded();
    await go(id);
  };
  if (way === "folder") return <Folders onAdded={added} />;
  if (way === "github") return <Repos onAdded={added} />;
  return <Address onAdded={added} />;
}

function Folders({ onAdded }: { onAdded: (id: string) => Promise<void> }) {
  const { mine } = useMyComputers();
  const projects = useBoard((state) => state.projects);
  const [computerId, setComputerId] = useState(mine[0]?.id ?? "");
  const [path, setPath] = useState<string | null>(null);
  const [listing, setListing] = useState<FolderListing | null>(null);
  /** The path the listing was asked for. While it is not `path`, the next folder is still on its way. */
  const [shownFor, setShownFor] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [looking, setLooking] = useState(false);

  const arrived = listing !== null && shownFor === path;
  useEffect(() => {
    if (!computerId || arrived) return;
    let over = false;
    void attempt(() => act("browse", { computerId, path })).then((result) => {
      if (over) return;
      // It could not be opened. Back to the one that is still on the screen.
      if (!result) return setPath(shownFor);
      setListing(result);
      setShownFor(path);
      setFilter("");
    });
    return () => {
      over = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new place asks again
  }, [computerId, path]);

  const shown = listing?.entries.filter((entry) => entry.name.toLowerCase().includes(filter.toLowerCase())) ?? [];
  const add = async (folder: string, init = false) => onAdded((await act("addFolder", { computerId, path: folder, init })).id);
  const computers = mine.length > 1 && <Picker boxed label="Computer" value={computerId} onChange={(id) => (setComputerId(id), setPath(null), setListing(null), setShownFor(null), setLooking(false))} choices={mine.map((item) => ({ value: item.id, label: item.name }))} />;

  if (!listing) {
    return (
      <div className="folders">
        {computers}
        <p className="quiet row">
          <span className="spinner" /> Looking for your projects
        </p>
      </div>
    );
  }
  if (listing.found && listing.found.length > 0 && !looking) {
    const known = new Set(Object.values(projects).flatMap((project) => project.checkouts.filter((checkout) => checkout.computerId === computerId).map((checkout) => checkout.path)));
    const found = listing.found.filter((repo) => `${repo.near}/${repo.name}`.toLowerCase().includes(filter.toLowerCase()));
    return (
      <div className="folders">
        {computers}
        {listing.found.length > 7 && <input className="input" autoFocus placeholder="Filter" aria-label="Filter projects" value={filter} onChange={(event) => setFilter(event.target.value)} />}
        <ul className="folders-list folders-found" aria-label="Projects on this computer">
          {found.map((repo) => (
            <li key={repo.path}>
              <div className="repo">
                <b className="cut">{repo.name}</b>
                <span className="quiet cut">{repo.near}</span>
              </div>
              {known.has(repo.path) ? (
                <span className="quiet">Added</span>
              ) : (
                <Button size="small" onClick={() => add(repo.path)}>
                  Add
                </Button>
              )}
            </li>
          ))}
          {found.length === 0 && <li className="quiet folders-none">No project with that name.</li>}
        </ul>
        <p className="field-help">
          Not in the list?{" "}
          <button type="button" className="text-link" onClick={() => (setLooking(true), setFilter(""))}>
            Look through your folders
          </button>
        </p>
      </div>
    );
  }
  return (
    <div className="folders">
      {computers}
      <div className="folders-bar">
        <Button look="bare" size="small" disabled={!arrived || !listing.parent} onClick={() => setPath(listing!.parent)} aria-label="Up one folder">
          <ArrowUp size={14} />
        </Button>
        <span className="cut mono folders-path" dir="rtl" title={listing?.path}>
          <bdi>{listing?.path ?? "…"}</bdi>
        </span>
        <input className="input folders-filter" placeholder="Filter" aria-label="Filter folders" value={filter} onChange={(event) => setFilter(event.target.value)} />
      </div>
      <ul className="folders-list" aria-label="Folders">
        {shown.map((entry) => (
          <li key={entry.path}>
            <button type="button" onClick={() => setPath(entry.path)}>
              {entry.repo ? <GitBranch size={16} /> : <FolderSimple size={16} />}
              <span className="cut">{entry.name}</span>
            </button>
            {entry.repo && (
              <Button size="small" onClick={() => add(entry.path)}>
                Add
              </Button>
            )}
          </li>
        ))}
        {listing && shown.length === 0 && <li className="quiet folders-none">{filter ? "No folder with that name here." : "No folders in here."}</li>}
      </ul>
      {arrived &&
        (listing.repo ? (
          <Button look="main" size="large" wide onClick={() => add(listing.path)}>
            Add {listing.path.split("/").at(-1)}
          </Button>
        ) : (
          !listing.broad && (
            <p className="field-help">
              This folder has no version history yet.{" "}
              <button type="button" className="text-link" onClick={() => void attempt(() => add(listing.path, true))}>
                Start one here and add it
              </button>
            </p>
          )
        ))}
    </div>
  );
}

function RunsOn({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { usable } = useMyComputers();
  if (usable.length < 2) return null;
  return (
    <div className="field">
      <span className="field-label">Copy it to</span>
      <Picker boxed label="Computer" value={value} onChange={onChange} choices={usable.map((item) => ({ value: item.id, label: item.name, help: defaultHarness(item)?.label }))} />
    </div>
  );
}

const NO_COMPUTER = "No computer is connected to run agents. Connect one in Settings → Computers first.";

function Repos({ onAdded }: { onAdded: (id: string) => Promise<void> }) {
  const login = useBoard((state) => state.github);
  const { usable } = useMyComputers();
  const [computerId, setComputerId] = useState(usable[0]?.id ?? "");
  const [repos, setRepos] = useState<ActionResult<"repos">["repos"] | null>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (login) void attempt(() => act("repos", {})).then((result) => setRepos(result?.repos ?? []));
  }, [login]);

  if (usable.length === 0) return <p className="quiet">{NO_COMPUTER}</p>;
  if (!login) return <GithubConnect />;
  const shown = repos?.filter((repo) => repo.fullName.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
  return (
    <div className="folders">
      <RunsOn value={computerId} onChange={setComputerId} />
      <input className="input" autoFocus placeholder={`Search ${repos ? repos.length : ""} repositories`} aria-label="Search repositories" value={filter} onChange={(event) => setFilter(event.target.value)} />
      <ul className="folders-list" aria-label="Repositories">
        {shown?.map((repo) => (
          <li key={repo.fullName}>
            <div className="repo">
              <span className="cut">
                <span className="quiet">{repo.fullName.split("/")[0]}/</span>
                <b>{repo.name}</b> {repo.private && <Lock size={12} aria-label="Private" />}
              </span>
              <span className="quiet cut">{[repo.description, repo.pushedAt && ago(repo.pushedAt)].filter(Boolean).join(" · ")}</span>
            </div>
            <Button size="small" onClick={async () => onAdded((await act("addRepo", { computerId, github: repo.fullName })).id)}>
              Add
            </Button>
          </li>
        ))}
        {!repos && <li className="quiet folders-none">Asking GitHub…</li>}
        {shown?.length === 0 && <li className="quiet folders-none">No repository matches that.</li>}
      </ul>
    </div>
  );
}

function Address({ onAdded }: { onAdded: (id: string) => Promise<void> }) {
  const { usable } = useMyComputers();
  const [computerId, setComputerId] = useState(usable[0]?.id ?? "");
  const [url, setUrl] = useState("");
  if (usable.length === 0) return <p className="quiet">{NO_COMPUTER}</p>;
  const add = async () => onAdded((await act("addRepo", { computerId, url })).id);
  return (
    <form
      className="stack address"
      onSubmit={(event) => {
        event.preventDefault();
        void attempt(add);
      }}
    >
      <TextField label="Git address" autoFocus placeholder="https://gitlab.com/you/project.git" value={url} onChange={(event) => setUrl(event.target.value)} help="Agents work on a copy of it. The computer that runs them needs access to it." />
      <RunsOn value={computerId} onChange={setComputerId} />
      <Button look="main" size="large" wide disabled={!url.trim()} onClick={add}>
        Add project
      </Button>
    </form>
  );
}
