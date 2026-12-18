# VIE HACK

Hackathon am 18.12.2026. Team: Florian Neuninger (`florianneuninger`) und Alex (`Alex-saldo`).
Case: [Imploa AI](https://imploa.ai/), Implementierungspartner für AI im DACH-Raum.

Produktname: **TBD**. VIE HACK ist das Repository und der Hackathon, nicht der Name des Werkzeugs.

## Das Werkzeug

Das Werkzeug ist ein Desktop-Workspace für ein Team, das mit bestehenden Coding Agents arbeitet: Claude Code, Codex und Grok Build. Man öffnet ein Repository und arbeitet darin. Die Fläche zeigt das Projekt, die Dateien, die Änderung und die Agent-Session. Ein eigener Agent-Harness entsteht nicht. Prompts werden nicht gespeichert und nicht angezeigt.

Die Arbeitsfläche ist ein Coding-Workspace in der Art von T3 Code. Was sie vom Einzelplatz unterscheidet, sitzt in derselben Fläche: wer sonst im Projekt ist, auf welchem Branch oder Worktree, und welche Dateien beansprucht sind. Eine Überlappung erscheint an der Datei, während man arbeitet.

## Oberflächen

**Desktop** ist das Werkzeug. Checkout, Git, Worktrees, Zugänge und die Agent-Prozesse liegen lokal. Editieren und Prüfen passiert hier.

**Web** zeigt denselben Team-Stand, wenn man nicht im Checkout ist: welches Projekt, welche Claims, welche Pull Requests sich überschneiden. Die Web-Ansicht ist zum Lesen. Sie ist kein zweiter Editor.

`app/page.tsx` ist ein statisches Beispiel dieser Web-Ansicht, mit Beispieldaten und dem Imploa-Erscheinungsbild. Der Desktop-Workspace ist noch nicht gebaut.

## Verhalten

Vor dem Edit meldet der Agent Projekt, Branch und Dateien.

- Neue Claims starten als `warning`. Die Überlappung wird angezeigt und blockiert nicht.
- `strict` ist ein optionaler Lock auf die genannten Dateien und läuft ab.
- Abgelaufene Claims zählen nicht mehr als Überlappung.
- Pro Agent ein eigener Branch oder Worktree. Es wird nicht auf `main` editiert.
- Überlappende Pull Requests werden markiert, nicht automatisch blockiert.
- Ein gemeinsames Task-Board: Agents nehmen freie Tasks.
- Activity-Feed und Handoff nennen Aufgabe, Status und Dateien. Kein Prompt.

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

## Stand

**Beispiel, im Repo**

- [x] Datenmodell, Overlap-Helfer, Beispieldaten ohne Prompt-Text
- [x] Statische Web-Ansicht des Team-Stands, Imploa Tokens und Logo
- [x] Next.js, TypeScript, Tailwind CSS v4

**Werkzeug, offen**

- [ ] Desktop-Workspace: Projekt, Dateien, Änderung, Agent-Session
- [ ] Web-Ansicht an den echten Team-Stand hängen
- [ ] Claim vor dem Edit: Claude Code, Codex, Grok Build
- [ ] Overlap-Warnung an der betroffenen Datei im Workspace
- [ ] Optionaler Strict Lock, Claims laufen ab
- [ ] Branch oder Worktree pro Agent
- [ ] Flag für überlappende Pull Requests
- [ ] Task-Board: Agent nimmt eine freie Task
- [ ] Activity-Feed und Handoff, ohne Prompt-Text
