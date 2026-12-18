# VIE HACK — Control Plane für Imploa AI

Hackathon am 18.12.2026. Team: Florian Neuninger (`florianneuninger`) und Alex (`Alex-saldo`).
Case: [Imploa AI](https://imploa.ai/), Implementierungspartner für AI im DACH-Raum.

## Produktvision

Ein **Coding-Agent Control Plane**, angelehnt an T3 Code, im Corporate Design von Imploa AI.
Es zeigt, welche Kolleginnen, Kollegen und Coding Agents gerade an welchen Projekten arbeiten.

Kein eigener Agent-Harness. Wir binden bestehende Agents an:

- **Claude Code**
- **Codex**
- **Grok Build** (für diesen Grok-/Cursor-Hackathon)

### Konflikt auf Datei- und Branch-Ebene

Ein Agent meldet vor dem Edit Projekt, Branch und Dateien an.
Der Default ist eine **Überlappungs-Warnung**, kein harter Block.
Optional gibt es **strikte Locks**. Jeder Claim **läuft ab**.

### Git-Isolation

Pro Agent ein eigener Branch oder ein eigener Worktree.
Überlappende Pull Requests werden markiert, nicht automatisch blockiert.

### Team-Koordination

Gemeinsames Task-Board: Agents nehmen unclaimed Tasks.
Dazu ein Activity-Feed und Handoff-Notizen.

### Privacy by design

Sichtbar sind nur Aufgabe, Status und betroffene Dateien.
Private Prompts werden nicht gespeichert und nicht angezeigt.

## MVP

Der Starter unter `app/page.tsx` zeigt das Modell mit Beispieldaten. Die Anbindung der Agents ist offen.

Im MVP:

- Übersicht: Person, Agent-Typ, Projekt, Branch, Worktree, Status
- Claims mit Modus Warnung oder Strict Lock, plus Ablauf
- Overlap-Hinweis, wenn zwei aktive Claims dieselbe Datei nennen
- Task-Board: offen, in Arbeit, fertig
- Activity-Feed ohne Prompt-Inhalt
- Handoff-Notiz
- Flag für überlappende Pull Requests
- Imploa CI, siehe [BRAND_GUIDE.md](./BRAND_GUIDE.md)

Nicht im MVP:

- Eigener Agent-Runtime oder Prompt-Speicher
- Harter Block als Default
- Auth jenseits einer einfachen Team-Sicht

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

Regeln:

- Neue Claims starten als `warning`. Eine Überlappung wird angezeigt und blockiert nicht.
- `strict` ist ein optionaler Lock auf die genannten Dateien.
- `expiresAt` beendet den Claim. Abgelaufene Claims zählen nicht mehr als Überlappung.
- `branch` und `worktree` sind die Git-Isolation. Ein Agent editiert nicht auf `main`.
- `ActivityEvent.summary` und `HandoffNote.summary` beschreiben Aufgabe, Status und Dateien. Kein Prompt.

## Design

Verbindlich ist [BRAND_GUIDE.md](./BRAND_GUIDE.md). Tokens: `brand/tailwind-v4-theme.css`, eingebunden in `app/globals.css`.

- Nur Light Mode. Canvas `#f4f4f5`, Surface `#ffffff`, Muted `#eaeaec`.
- Ink und Akzent `#1a1c21`. Sekundärtext `#565b60`. Text auf Akzent `#ffffff`.
- Borders 1px: `#1a1c211a` und `#1a1c2138`. Keine Box-Shadows.
- Schrift Instrument Sans, Gewichte 400, 500 und 700, geladen über `next/font` in `app/layout.tsx`.
- Headlines Gewicht 500 mit negativem Tracking. Hero-Gewicht 700 bleibt der Marketing-Seite vorbehalten.
- Buttons Pill `999px`. Karten 12px, große Panels 16px. Container maximal 1232px.
- Kachelfarben nur aus der Palette: Petrol `#1e4a55`, Olive `#3f3d33`, Graphite `#2b2d31`, Sky `#bccbdb`, Sand `#d6d1c4`, Sage `#c3cdc6`, Mist `#dfe4e3`.
- Status: aktiv = Petrol auf Sky, wartet = Ink auf Sand, fertig = Graphite auf Sage. Neutrale Badges `#eaeaec`.

## Hackathon-Checkliste

- [x] Next.js App Router, TypeScript, Tailwind CSS v4
- [x] Imploa Tokens, Logo, Instrument Sans
- [x] Datenmodell und Beispieldaten
- [ ] Claim-Ankündigung vor dem Edit — Claude Code
- [ ] Claim-Ankündigung vor dem Edit — Codex
- [ ] Claim-Ankündigung vor dem Edit — Grok Build
- [ ] Overlap-Warnung als Default, an echte Edits gekoppelt
- [ ] Optionaler Strict Lock
- [ ] Ablaufende Claims
- [ ] Branch oder Worktree pro Agent
- [ ] Flag für überlappende Pull Requests
- [ ] Task-Board: Agent nimmt eine freie Task
- [ ] Live Activity-Feed
- [ ] Handoff-Notizen
- [ ] Privacy: keine Prompts in Feed, Claims oder Notizen
