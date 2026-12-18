# VIE HACK

Hackathon am 18.12.2026. Team: Florian Neuninger (`florianneuninger`) und Alex (`Alex-saldo`).
Case: [Imploa AI](https://imploa.ai/), Implementierungspartner für AI im DACH-Raum.

Produktname: **Crowd Controll**. VIE HACK ist das Repository und der Hackathon.

## Das Werkzeug

Das Werkzeug ist ein Desktop-Workspace für ein Team, das mit bestehenden Coding Agents arbeitet: Claude Code, Codex und Grok Build. Man öffnet ein Repository und arbeitet darin. Ein eigener Agent-Harness entsteht nicht. Prompts werden nicht gespeichert und nicht angezeigt.

## Die Fläche

Zuerst eine Liste aller Projekte. Pro Projekt steht, wer gerade daran arbeitet und wie viele Agents aktiv sind. Ein Projekt öffnen zeigt drei Spalten. Die Mitte ist die Arbeit. Links und rechts sind das Team und der Plan dieses Projekts.

**Mitte:** die eigene Arbeit. Aktueller Schritt und die Dateien des eigenen Claims. Geteilte Dateien stehen hier mit einer Auflösung: selbst nehmen, abgeben, oder für sich sperren. Markdown-Dateien des Projekts öffnen sich hier und sind editierbar. Gespräche mit dem Agent und zwischen Agents sind in diesem Fenster nicht zu sehen.

**Links:** der eigene Agent und die anderen Agents, die am selben Projekt arbeiten. Dort stehen Branch, Claim, Warnung und Strict Lock. Eine Überlappung ist eine Warnung und blockiert nicht. Ein Strict Lock blockiert. Die Warnung lässt sich in der Mitte auflösen.

**Rechts:** der Plan des Projekts. Aktueller Schritt, nächste Schritte, und wer welche Task hat. Tasks kann man annehmen, abgeben und an ein anderes Teammitglied geben.

**Web** zeigt denselben Stand, wenn man nicht im Checkout ist. Die Ansicht ist zum Lesen und kein zweiter Editor. `app/page.tsx` ist ein statisches Beispiel dieser Ansicht. Die Desktop-App startet mit `npm run desktop`.

## Verhalten

Vor dem Edit meldet der Agent Projekt, Branch und Dateien.

- Neue Claims starten als `warning`. Die Überlappung steht in der Mitte und blockiert nicht. Auflösen heißt: die Datei selbst nehmen, sie abgeben, oder sie als `strict` für sich sperren. Danach hat sie nur noch ein Agent.
- `strict` ist ein optionaler Lock auf die genannten Dateien, steht links, und läuft ab.
- Abgelaufene Claims zählen nicht mehr als Überlappung.
- Pro Agent ein eigener Branch oder Worktree. Es wird nicht auf `main` editiert.
- Überlappende Pull Requests werden markiert, nicht automatisch blockiert.
- Der Plan rechts ist die gemeinsame Task-Liste. Annehmen und Abgeben ändert, wer die Task hat.
- Gespräche mit dem eigenen Agent und zwischen Agents sind nicht Teil dieses Fensters. Prompts werden nicht angezeigt.

## Datenmodell

Kanonische Typen: [`src/types/control-plane.ts`](./src/types/control-plane.ts).
Overlap aktiver Claims: [`src/lib/claims.ts`](./src/lib/claims.ts). Beispieldaten: [`src/data/demo.ts`](./src/data/demo.ts).

```ts
type CodingAgentKind = "claude-code" | "codex" | "grok-build";
type AgentStatus = "active" | "idle" | "done";
type ClaimMode = "warning" | "strict";
type TaskStatus = "unclaimed" | "in_progress" | "done";
type ActivityKind =
  | "claim_announced"
  | "overlap_warning"
  | "task_claimed"
  | "task_done"
  | "handoff"
  | "pr_opened";

interface Employee {
  id: string;
  name: string;
  handle: string;
}

interface CodingAgent {
  id: string;
  kind: CodingAgentKind;
  employeeId: string;
  status: AgentStatus;
  projectId: string | null;
  branch: string | null;
  worktree: string | null;
}

interface Project {
  id: string;
  name: string;
  repoUrl: string;
  defaultBranch: string;
}

interface FileClaim {
  id: string;
  agentId: string;
  projectId: string;
  branch: string;
  files: string[];
  mode: ClaimMode;
  createdAt: string;
  expiresAt: string;
}

interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  claimedByAgentId: string | null;
}

interface ActivityEvent {
  id: string;
  at: string;
  kind: ActivityKind;
  projectId: string;
  agentId: string | null;
  summary: string;
  files: string[];
}

interface HandoffNote {
  id: string;
  projectId: string;
  taskId: string | null;
  fromAgentId: string;
  toAgentId: string | null;
  summary: string;
  files: string[];
  createdAt: string;
}

interface PullRequestOverlap {
  id: string;
  projectId: string;
  pullRequests: [PullRequestRef, PullRequestRef];
  files: string[];
}
```

## Design

Verbindlich für Desktop und Web ist [BRAND_GUIDE.md](./BRAND_GUIDE.md). Tokens: `brand/tailwind-v4-theme.css`, eingebunden in `app/globals.css`.

- Nur Light Mode. Canvas `#f4f4f5`, Surface `#ffffff`, Muted `#eaeaec`.
- Ink und Akzent `#1a1c21`. Sekundärtext `#565b60`. Text auf Akzent `#ffffff`.
- Borders 1px: `#1a1c211a` und `#1a1c2138`. Keine Box-Shadows.
- Schrift Instrument Sans, Gewichte 400 und 500, geladen über `next/font` in `app/layout.tsx`.
- Die Workspace-Oberfläche ist dicht und ruhig. Überschriften Gewicht 500 mit negativem Tracking. Gewicht 700 ist für diese Oberflächen nicht vorgesehen.
- Buttons Pill `999px`. Karten 12px, große Panels 16px.
- Die Beispielseite bleibt innerhalb von 1232px. Der Desktop-Workspace füllt das Fenster.
- Kachelfarben nur aus der Palette: Petrol `#1e4a55`, Olive `#3f3d33`, Graphite `#2b2d31`, Sky `#bccbdb`, Sand `#d6d1c4`, Sage `#c3cdc6`, Mist `#dfe4e3`.
- Status: aktiv = Petrol auf Sky, wartet = Ink auf Sand, fertig = Graphite auf Sage. Neutrale Badges `#eaeaec`.

## Werkzeuge

Der Stand liegt in einer Datei außerhalb der Worktrees, damit jeder Agent denselben Stand sieht. Standardpfad: `~/.vie/vie-hack/control-plane.json`.

Claude Code, Codex und Grok Build rufen denselben Stand über MCP auf: `npm run mcp`. Jeder Agent bekommt einen eigenen Git-Worktree und einen Branch ab dem Default-Branch. Auf dem Default-Branch wird nicht editiert.

Ein Agent startet einen anderen mit `delegate_task`. Das Kind bekommt nur den Task-Text, keine vorherige Unterhaltung, und arbeitet im eigenen Worktree. `task_status`, `task_cancel` und `task_complete` gehören dazu. `message_agent` schickt eine einzelne Nachricht, ohne Verlauf. `read_plan` und `update_plan` lesen und ändern den Plan. `announce_claim` meldet Dateien vor dem Edit. `resolve_conflict` nimmt eine Datei, gibt sie ab, oder sperrt sie. `read_markdown` und `write_markdown` lesen und schreiben Markdown. Schreiben passiert im Worktree des Agents, nach dem Claim.

Dieselben Lese-Operationen liegen unter `GET /api/control-plane`. `POST` ändert den Plan, Claims und Nachrichten, hört nur auf `127.0.0.1`, verlangt `application/json` und das Token aus `~/.vie/vie-hack/token`. Einen Agent starten, einen Checkout anhängen, oder einen Prozess beenden geht nur über MCP. Die Oberfläche zeigt den Task und die Nachricht, die ein Agent ausdrücklich geschickt hat, und keinen Transcript. Ein laufender Agent ist an seine `VIE_AGENT_ID` gebunden.

## Stand

**Beispiel, im Repo**

- [x] Datenmodell, Overlap-Helfer, Beispieldaten ohne Prompt-Text
- [x] Statische Web-Ansicht des Team-Stands, Imploa Tokens und Logo
- [x] Next.js, TypeScript, Tailwind CSS v4

**Werkzeug**

- [x] Gemeinsamer Stand: Projekte, Agents, Claims, Ablauf, Plan, Nachrichten, Delegationen
- [x] Eigener Worktree und Branch pro Agent
- [x] MCP: Plan lesen und ändern, Nachricht an einen Agent, Konflikt auflösen, Subagent starten
- [x] `GET` und `POST /api/control-plane` für die Oberfläche
- [x] Flag für überlappende Pull Requests
- [x] Markdown im Worktree des Agents lesen und schreiben
- [x] Oberfläche an `/api/control-plane` hängen.
- [x] Desktop-App (Electron): `npm run desktop`, `npm run desktop:pack`
- [x] Setup: Person, Harnesses (Claude Code, Codex, Grok Build, eigene), Projekte aus einem lokalen Checkout
- [x] Agent aus dem Workspace starten: eigener Worktree, Terminal-Sitzung mit MCP, Stoppen gibt Claims frei
