import Image from "next/image";
import { isExpired, overlappingFiles } from "@/src/lib/claims";
import {
  agents,
  claims,
  demoNow,
  employees,
  events,
  handoffs,
  projects,
  pullRequestOverlaps,
  tasks,
} from "@/src/data/demo";
import type {
  AgentStatus,
  CodingAgentKind,
  FileClaim,
  Task,
  TaskStatus,
} from "@/src/types/control-plane";

const timeFormatter = new Intl.DateTimeFormat("de-AT", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Vienna",
});

const agentLabels: Record<CodingAgentKind, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  "grok-build": "Grok Build",
  custom: "Custom",
};

const statusLabels: Record<AgentStatus, string> = {
  active: "aktiv",
  idle: "wartet",
  done: "fertig",
};

const statusClass: Record<AgentStatus, string> = {
  active: "bg-tile-sky text-tile-petrol",
  idle: "bg-tile-sand text-ink",
  done: "bg-tile-sage text-tile-graphite",
};

const kindSwatch: Record<CodingAgentKind, string> = {
  "claude-code": "bg-tile-petrol",
  codex: "bg-tile-olive",
  "grok-build": "bg-tile-graphite",
  custom: "bg-tile-graphite",
};

const taskLabels: Record<TaskStatus, string> = {
  unclaimed: "Offen",
  in_progress: "In Arbeit",
  done: "Fertig",
};

const taskOrder: TaskStatus[] = ["unclaimed", "in_progress", "done"];

const primaryLink =
  "inline-flex h-10 shrink-0 items-center justify-center rounded-pill bg-accent px-4 text-sm font-medium text-accent-ink transition-colors duration-150 ease-brand hover:bg-accent/90";

const navLink =
  "text-sm text-ink-muted transition-colors duration-150 ease-brand hover:text-ink";

function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

function mustGet<T>(map: Map<string, T>, id: string): T {
  const value = map.get(id);
  if (value === undefined) {
    throw new Error(`Missing ${id}`);
  }
  return value;
}

export default function Home() {
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  const overlap = overlappingFiles(claims, demoNow);
  const activeAgents = agents.filter((agent) => agent.status === "active").length;
  const orderedClaims = [...claims].sort(
    (left, right) =>
      Number(isExpired(left, demoNow)) - Number(isExpired(right, demoNow)),
  );

  return (
    <>
      <a
        href="#inhalt"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-30 focus:rounded-pill focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:text-accent-ink"
      >
        Zum Inhalt
      </a>
      <header
        id="top"
        className="sticky top-0 z-20 border-b border-border bg-canvas/80 backdrop-blur-md"
      >
        <div className="mx-auto flex h-16 w-full max-w-site items-center justify-between gap-4 px-4 md:px-6">
          <a href="#top" className="flex items-center gap-3">
            <Image
              src="/brand/imploa-logo.svg"
              alt="Imploa AI"
              width={366}
              height={102}
              priority
              className="h-7 w-auto"
            />
            <span className="hidden h-4 border-l border-border sm:block" aria-hidden />
            <span className="hidden text-sm font-medium tracking-[-0.01em] sm:inline">
              Control Plane
            </span>
          </a>
          <nav className="hidden items-center gap-5 md:flex" aria-label="Bereiche">
            <a className={navLink} href="/workspace">
              Workspace
            </a>
            <a className={navLink} href="#agents">
              Agents
            </a>
            <a className={navLink} href="#claims">
              Claims
            </a>
            <a className={navLink} href="#board">
              Board
            </a>
            <a className={navLink} href="#activity">
              Aktivität
            </a>
          </nav>
          <a className={primaryLink} href="#board">
            Board öffnen
          </a>
        </div>
      </header>

      <main
        id="inhalt"
        className="mx-auto flex w-full max-w-site flex-col gap-12 px-4 py-10 md:px-6 md:py-14"
      >
        <section className="flex flex-col gap-8">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-pill bg-tile-mist px-3 py-1 text-xs text-ink">
              <span className="size-1.5 rounded-pill bg-tile-petrol" aria-hidden />
              VIE HACK · 18.12.2026 · Beispieldaten
            </p>
            <h1 className="mt-5 text-[36px] font-medium leading-[1.1] tracking-[-0.04em] md:text-[56px]">
              Wer arbeitet woran.
            </h1>
            <p className="mt-4 max-w-2xl text-base text-ink-muted md:text-lg md:leading-normal">
              Control Plane für Imploa AI. Claude Code, Codex und Grok Build
              melden Projekt, Branch und Dateien, bevor sie editieren.
              Überlappungen werden gewarnt. Prompts bleiben privat.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat tone="bg-tile-sky text-tile-petrol" label="Aktiv" value={String(activeAgents)} />
            <Stat tone="bg-tile-sand text-ink" label="Claims offen" value={String(claims.filter((claim) => !isExpired(claim, demoNow)).length)} />
            <Stat tone="bg-tile-sage text-tile-graphite" label="Überlappung" value={String(overlap.size)} />
            <Stat tone="bg-tile-mist text-ink" label="Tasks frei" value={String(tasks.filter((task) => task.status === "unclaimed").length)} />
          </dl>
          <nav className="flex flex-wrap gap-2 md:hidden" aria-label="Bereiche">
            <a className="rounded-pill bg-surface-muted px-3 py-1 text-sm" href="/workspace">
              Workspace
            </a>
            <a className="rounded-pill bg-surface-muted px-3 py-1 text-sm" href="#agents">
              Agents
            </a>
            <a className="rounded-pill bg-surface-muted px-3 py-1 text-sm" href="#claims">
              Claims
            </a>
            <a className="rounded-pill bg-surface-muted px-3 py-1 text-sm" href="#board">
              Board
            </a>
            <a className="rounded-pill bg-surface-muted px-3 py-1 text-sm" href="#activity">
              Aktivität
            </a>
          </nav>
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-5">
          <section id="agents" className="scroll-mt-24 lg:col-span-3">
            <SectionTitle
              title="Agents"
              detail="Eigener Branch oder Worktree pro Agent."
            />
            <ul className="mt-4 flex flex-col gap-3">
              {agents.map((agent) => {
                const employee = mustGet(employeeById, agent.employeeId);
                const project =
                  agent.projectId === null
                    ? null
                    : mustGet(projectById, agent.projectId);
                return (
                  <li
                    key={agent.id}
                    className="rounded-md border border-border bg-surface p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`size-8 shrink-0 rounded-sm ${kindSwatch[agent.kind]}`}
                          aria-hidden
                        />
                        <div className="min-w-0">
                          <h3 className="text-base font-medium tracking-[-0.01em]">
                            {agentLabels[agent.kind]}
                          </h3>
                          <p className="truncate text-xs text-ink-muted">
                            {employee.name} · {employee.handle}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`rounded-pill px-2.5 py-1 text-xs font-medium ${statusClass[agent.status]}`}
                      >
                        {statusLabels[agent.status]}
                      </span>
                    </div>
                    <dl className="mt-4 grid gap-1.5 text-sm">
                      <Fact label="Projekt" value={project?.name ?? "keins"} />
                      <Fact label="Branch" value={agent.branch ?? "—"} />
                      <Fact label="Worktree" value={agent.worktree ?? "—"} />
                    </dl>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            id="claims"
            className="scroll-mt-24 rounded-lg border border-border bg-surface p-5 md:p-6 lg:col-span-2"
          >
            <SectionTitle
              title="Claims"
              detail="Warnung ist der Default. Strict Lock ist optional und läuft ab."
            />
            <ul className="mt-4 flex flex-col gap-3">
              {orderedClaims.map((claim) => (
                <ClaimRow
                  key={claim.id}
                  claim={claim}
                  agentLabel={agentLabels[mustGet(agentById, claim.agentId).kind]}
                  overlap={overlap}
                />
              ))}
            </ul>
          </section>
        </div>

        <section id="board" className="scroll-mt-24">
          <SectionTitle
            title="Board"
            detail="Agents nehmen freie Tasks. Niemand sieht den Prompt."
          />
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {taskOrder.map((status) => (
              <div key={status} className="rounded-lg bg-surface-muted p-3">
                <h3 className="px-2 py-1 text-sm font-medium">{taskLabels[status]}</h3>
                <ul className="mt-2 flex flex-col gap-2">
                  {tasks
                    .filter((task) => task.status === status)
                    .map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        agentLabel={
                          task.claimedByAgentId === null
                            ? "nicht vergeben"
                            : agentLabels[mustGet(agentById, task.claimedByAgentId).kind]
                        }
                      />
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <section
            id="activity"
            className="scroll-mt-24 rounded-lg border border-border bg-surface p-5 md:p-6"
          >
            <SectionTitle title="Aktivität" detail="Aufgabe, Status, Dateien." />
            <ol className="mt-2">
              {events.map((event) => (
                <li key={event.id} className="border-t border-border py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium">
                      {event.agentId === null
                        ? "Git"
                        : agentLabels[mustGet(agentById, event.agentId).kind]}
                    </p>
                    <time className="text-xs text-ink-subtle" dateTime={event.at}>
                      {formatTime(event.at)}
                    </time>
                  </div>
                  <p className="mt-1 text-sm leading-normal text-ink-muted">{event.summary}</p>
                </li>
              ))}
            </ol>
          </section>

          <div className="flex flex-col gap-4">
            <section className="rounded-lg border border-border bg-surface p-5 md:p-6">
              <SectionTitle title="Übergabe" detail="Was die nächste Person braucht." />
              <ul className="mt-4 flex flex-col gap-4">
                {handoffs.map((note) => (
                  <li key={note.id}>
                    <p className="text-sm font-medium">
                      {agentLabels[mustGet(agentById, note.fromAgentId).kind]}
                      <span className="font-normal text-ink-muted">
                        {" "}
                        · {formatTime(note.createdAt)}
                      </span>
                    </p>
                    <p className="mt-2 text-sm leading-normal text-ink-muted">{note.summary}</p>
                    <FileList files={note.files} overlap={new Set()} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-lg bg-tile-sand p-5 text-ink md:p-6">
              <SectionTitle
                title="Pull Requests"
                detail="Gleiches Repo, überlappende Diffs. Nur ein Flag."
              />
              <ul className="mt-4 flex flex-col gap-4">
                {pullRequestOverlaps.map((flag) => (
                  <li key={flag.id}>
                    <p className="text-sm leading-normal">
                      PR #{flag.pullRequests[0].number} ({flag.pullRequests[0].branch}) und
                      PR #{flag.pullRequests[1].number} ({flag.pullRequests[1].branch}) teilen
                      sich Dateien.
                    </p>
                    <FileList files={flag.files} overlap={new Set(flag.files)} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        <aside className="rounded-lg bg-inverse px-6 py-8 text-inverse-ink md:px-8">
          <h2 className="text-[20px] font-medium leading-[1.2] tracking-[-0.02em]">
            Privacy by design
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-normal text-inverse-ink/80">
            Sichtbar sind Aufgabe, Status und Dateien. Private Prompts werden
            nicht gespeichert und nicht angezeigt.
          </p>
        </aside>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-site flex-col gap-2 px-4 py-8 text-xs text-ink-subtle md:flex-row md:items-center md:justify-between md:px-6">
          <p>
            <a className="hover:text-ink" href="https://imploa.ai/">
              Imploa AI
            </a>
            {" · "}
            <a className="hover:text-ink" href="https://github.com/florianneuninger/VIE-HACK">
              VIE HACK
            </a>
          </p>
          <p>Florian Neuninger und Alex · Beispieldaten, Stand 11:00</p>
        </div>
      </footer>
    </>
  );
}

function SectionTitle({ title, detail }: { title: string; detail: string }) {
  return (
    <div>
      <h2 className="text-[20px] font-medium leading-[1.2] tracking-[-0.02em]">{title}</h2>
      <p className="mt-1 text-sm text-ink-muted">{detail}</p>
    </div>
  );
}

function Stat({ tone, label, value }: { tone: string; label: string; value: string }) {
  return (
    <div className={`rounded-md p-5 ${tone}`}>
      <dt className="text-xs">{label}</dt>
      <dd className="mt-2 text-[20px] font-medium leading-[1.2] tracking-[-0.02em]">{value}</dd>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-all text-right text-ink">{value}</dd>
    </div>
  );
}

function ClaimRow({
  claim,
  agentLabel,
  overlap,
}: {
  claim: FileClaim;
  agentLabel: string;
  overlap: Set<string>;
}) {
  const expired = isExpired(claim, demoNow);
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{agentLabel}</p>
        <span className="rounded-pill border border-border-strong px-2 py-0.5 text-xs">
          {claim.mode === "strict" ? "Strict Lock" : "Warnung"}
        </span>
        {expired ? (
          <span className="rounded-pill bg-surface-muted px-2 py-0.5 text-xs text-ink-muted">
            abgelaufen
          </span>
        ) : null}
      </div>
      <FileList files={claim.files} overlap={expired ? new Set() : overlap} />
      <p className="mt-2 text-xs text-ink-subtle">
        {claim.branch} · {expired ? "abgelaufen" : "bis"} {formatTime(claim.expiresAt)}
      </p>
    </li>
  );
}

function FileList({ files, overlap }: { files: string[]; overlap: Set<string> }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {files.map((file) => {
        const hit = overlap.has(file);
        return (
          <li
            key={file}
            className={
              hit
                ? "rounded-pill bg-tile-sky px-2 py-0.5 text-xs font-medium text-tile-petrol"
                : "rounded-pill bg-surface-muted px-2 py-0.5 text-xs text-ink-muted"
            }
          >
            {file}
            {hit ? " · Überlappung" : ""}
          </li>
        );
      })}
    </ul>
  );
}

function TaskCard({ task, agentLabel }: { task: Task; agentLabel: string }) {
  return (
    <li className="rounded-md border border-border bg-surface p-4">
      <p className="text-sm font-medium leading-normal">{task.title}</p>
      <p className="mt-2 text-xs text-ink-muted">{agentLabel}</p>
    </li>
  );
}
