"use client";
import { Tooltip } from "@base-ui/react/tooltip";
import { GearSix, House, List, MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Agent } from "../shared/types";
import { AddProjectDialog } from "./add-project";
import { watchForFiles } from "./attach";
import { Critter, Logo } from "./critter";
import { desktop, isQuiet } from "./desktop";
import { isYourTurn, moodOf, saying } from "./look";
import { Palette } from "./palette";
import { Avatar, IconButton, Toasts, useMod } from "./parts";
import { follow, useBoard } from "./store";

export function Shell({ children }: { children: ReactNode }) {
  const ready = useBoard((state) => state.ready);
  const online = useBoard((state) => state.online);
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  const [adding, setAdding] = useState(false);
  const path = usePathname();

  useEffect(() => follow(), []);
  useEffect(watchForFiles, []);
  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setFinding((open) => !open);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  // A link in the drawer was followed.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setMenu(false);
  }

  return (
    <Tooltip.Provider delay={450}>
      <div className="shell" data-menu={menu || undefined}>
        <header className="topbar">
          <button type="button" className="icon-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            {menu ? <X size={20} /> : <List size={20} />}
          </button>
          <Link href="/" className="brand" aria-label="Home">
            <Logo size={22} />
          </Link>
          <button type="button" className="icon-btn" aria-label="Search" onClick={() => setFinding(true)}>
            <MagnifyingGlass size={19} />
          </button>
        </header>
        {menu && <div className="shell-shade" onClick={() => setMenu(false)} />}
        <Sidebar onFind={() => setFinding(true)} onAdd={() => setAdding(true)} />
        <main className="main" id="main">
          {!online && ready && (
            <p className="offline" role="status">
              <span className="spinner" /> Lost the server. Trying again…
            </p>
          )}
          {ready ? children : <Waiting />}
        </main>
      </div>
      {finding && <Palette onClose={() => setFinding(false)} onAddProject={() => setAdding(true)} />}
      {adding && <AddProjectDialog open onClose={() => setAdding(false)} />}
      <Toasts />
      <Title />
    </Tooltip.Provider>
  );
}

/** Only shows when loading takes noticeably long. */
function Waiting() {
  const online = useBoard((state) => state.online);
  return (
    <div className="waiting" role="status" aria-label={online ? "Loading" : undefined}>
      <Critter name="Pixel" mood={online ? "working" : "sleeping"} size={56} tile={false} />
      {!online && <p>The server does not answer. Trying again…</p>}
    </div>
  );
}

/** The tab, the dock and the home screen say how many agents wait, so it works from the corner of the eye. */
function Title() {
  const { agents, tasks, me, team, ready } = useBoard();
  const router = useRouter();
  const mine = Object.values(agents).filter((agent) => agent.ownerId === me.id);
  const turns = mine.filter(isYourTurn).length;
  const working = mine.filter((agent) => moodOf(agent) === "working").length;
  useEffect(() => {
    document.title = `${turns > 0 ? `(${turns}) ` : ""}${team || "Crowd Controll"}`;
    const badge = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void> };
    if (desktop()) desktop()!.status({ turns, working });
    else void badge.setAppBadge?.(turns).catch(() => {});
  }, [turns, working, team]);

  // In a browser the service worker tells people. The desktop app does it from here.
  const known = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!ready) return;
    const now = new Map(mine.filter(isYourTurn).map((agent) => [agent.id, `${agent.state}:${agent.ask?.id ?? ""}`]));
    const before = known.current;
    known.current = now;
    if (!before || !desktop() || isQuiet()) return;
    for (const agent of mine) {
      if (now.has(agent.id) && now.get(agent.id) !== before.get(agent.id)) desktop()!.notify({ title: `${agent.name}: ${saying(agent)}`, body: tasks[agent.taskId]?.title ?? "", path: `/a/${agent.id}` });
    }
  });
  useEffect(() => desktop()?.onOpen((path) => router.push(path)), [router]);
  return null;
}

function Sidebar({ onFind, onAdd }: { onFind: () => void; onAdd: () => void }) {
  const { projects, agents, me, team, ready } = useBoard();
  const path = usePathname();
  const mod = useMod();
  const rows = Object.values(projects).sort((a, b) => a.name.localeCompare(b.name));
  const crew = (projectId: string) =>
    Object.values(agents)
      .filter((agent) => agent.projectId === projectId && agent.state !== "done")
      .sort((a, b) => Number(b.ownerId === me.id) - Number(a.ownerId === me.id) || a.createdAt.localeCompare(b.createdAt));
  const turns = Object.values(agents).filter((agent) => agent.ownerId === me.id && isYourTurn(agent)).length;
  return (
    <nav className="side" aria-label="Main">
      <Link href="/" className="brand">
        <Logo size={24} />
        <span className="cut">{team || "Crowd Controll"}</span>
      </Link>
      <Link href="/" className="side-link" aria-current={path === "/" ? "page" : undefined}>
        <House size={17} /> Home
        {turns > 0 && <span className="side-count">{turns}</span>}
      </Link>
      <button type="button" className="side-link" onClick={onFind}>
        <MagnifyingGlass size={17} /> Search
        <kbd className="side-key">{mod}K</kbd>
      </button>
      <div className="side-head">
        <h2>Projects</h2>
        {me.role !== "viewer" && (
          <IconButton label="Add a project" onClick={onAdd}>
            <Plus size={15} />
          </IconButton>
        )}
      </div>
      <div className="side-projects">
        {rows.map((project) => (
          <div key={project.id}>
            <Link href={`/p/${project.slug}`} className="side-link" aria-current={path === `/p/${project.slug}` ? "page" : undefined}>
              <span className="cut">{project.name}</span>
            </Link>
            <Crew agents={crew(project.id)} path={path} meId={me.id} />
          </div>
        ))}
        {ready && rows.length === 0 && <p className="quiet side-none">None yet</p>}
      </div>
      <div className="side-foot">
        <Link href="/settings" className="side-link" aria-label={`${me.name}, settings`} aria-current={path.startsWith("/settings") ? "page" : undefined}>
          <Avatar person={me} size={24} />
          <span className="cut">{me.name}</span>
          <GearSix size={17} className="side-gear" />
        </Link>
      </div>
    </nav>
  );
}

/** So many agents of one project are listed. More would push the other projects out of sight. */
const CREW_SHOWN = 6;

function Crew({ agents, path, meId }: { agents: Agent[]; path: string; meId: string }) {
  const [all, setAll] = useState(false);
  const isMyTurn = (agent: Agent) => agent.ownerId === meId && isYourTurn(agent);
  // The ones that wait for an answer and the open one are always among them. The order stays, so nothing jumps.
  const weight = (agent: Agent) => (path === `/a/${agent.id}` ? 0 : isMyTurn(agent) ? (agent.state === "asking" ? 1 : 2) : agent.ownerId === meId ? 3 : 4);
  const picked = new Set([...agents].sort((a, b) => weight(a) - weight(b)).slice(0, CREW_SHOWN));
  const folds = agents.length > CREW_SHOWN + 1;
  return (
    <>
      {agents
        .filter((agent) => all || !folds || picked.has(agent))
        .map((agent) => (
          <SideAgent key={agent.id} agent={agent} current={path === `/a/${agent.id}`} mine={agent.ownerId === meId} />
        ))}
      {folds && (
        <button type="button" className="side-agent side-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `${agents.length - CREW_SHOWN} more`}
        </button>
      )}
    </>
  );
}

function SideAgent({ agent, current, mine }: { agent: Agent; current: boolean; mine: boolean }) {
  const title = useBoard((state) => state.tasks[agent.taskId]?.title);
  return (
    <Link href={`/a/${agent.id}`} className="side-agent" aria-current={current ? "page" : undefined} title={`${title}\n${agent.name}: ${saying(agent)}`}>
      <Critter name={agent.name} mood={moodOf(agent)} size={24} />
      <span className="cut">{title}</span>
      {mine && isYourTurn(agent) && <span className="dot" data-signal aria-label="Your turn" />}
    </Link>
  );
}
