# VIE HACK

Desktop workspace for a team that codes with Claude Code, Codex, and Grok Build. [Imploa AI](https://imploa.ai/). Hackathon 18.12.2026.

Product name: **TBD**. VIE HACK is the repository and the hackathon, not the product name.

## English

You start from a list of every project: who is working on it, and how many agents are active there. You open one repository and work in three columns. The middle is your work: the current step, the files you have claimed, and any file two agents share. A shared file can be taken, left to the other agent, or locked for you. The left is you and the other agents on this project: their branches, claims, warnings, and locks. The right is the plan: the current step, the next steps, and the tasks you can take, release, or hand to someone else. Markdown files of the project open in the middle and can be edited. Conversations with an agent are not part of this window.

Claude Code, Codex, and Grok Build stay the agents. Prompts are not stored and not shown.

**Desktop** is the tool. The checkout, git, worktrees, and the agent processes are local.

**Web** is the same state when you are away from the checkout. It is for reading.

The app in this repository has two parts. `/` is a static sample of the web view. `/api/control-plane` and `npm run mcp` are the shared control plane: claims, plan, messages, and one git worktree per agent. The dev server listens on `127.0.0.1`. Reads stay on localhost. Writes need `application/json` and the token in `~/.vie/vie-hack/token`. Starting an agent, attaching a checkout, and stopping a process are MCP only (`npm run mcp`). The workspace UI is not wired to that API yet. The product spec is [SPEC.md](./SPEC.md), in German. Visual rules: [BRAND_GUIDE.md](./BRAND_GUIDE.md).

## Deutsch

Man startet mit einer Liste aller Projekte: wer gerade daran arbeitet, und wie viele Agents aktiv sind. Man öffnet ein Repository und arbeitet in drei Spalten. In der Mitte ist die eigene Arbeit: der aktuelle Schritt, die eigenen Dateien, und jede Datei, die zwei Agents teilen. Eine geteilte Datei kann man selbst nehmen, dem anderen lassen, oder für sich sperren. Links ist man selbst und die anderen Agents am selben Projekt: Branch, Claims, Warnungen und Locks. Rechts ist der Plan: der aktuelle Schritt, die nächsten Schritte, und die Tasks, die man annehmen, freigeben oder weitergeben kann. Markdown-Dateien des Projekts öffnen sich in der Mitte und sind editierbar. Gespräche mit einem Agent sind nicht Teil dieses Fensters.

Claude Code, Codex und Grok Build bleiben die Agents. Prompts werden nicht gespeichert und nicht angezeigt.

**Desktop** ist das Werkzeug. Checkout, Git, Worktrees und die Agent-Prozesse liegen lokal.

**Web** zeigt denselben Stand, wenn man nicht im Checkout ist. Die Ansicht ist zum Lesen.

Die App in diesem Repository hat zwei Teile. `/` ist ein statisches Beispiel der Web-Ansicht. `/api/control-plane` und `npm run mcp` sind der gemeinsame Stand: Claims, Plan, Nachrichten, und ein Git-Worktree pro Agent. Der Dev-Server hört auf `127.0.0.1`. Lesen bleibt auf localhost. Schreiben braucht `application/json` und das Token in `~/.vie/vie-hack/token`. Einen Agent starten, einen Checkout anhängen und einen Prozess beenden geht nur über MCP (`npm run mcp`). Die Workspace-Oberfläche hängt noch nicht an dieser API. Der Produktname ist **TBD**. VIE HACK ist das Repository und der Hackathon. Die Produktspezifikation steht auf Deutsch in [SPEC.md](./SPEC.md). Erscheinungsbild: [BRAND_GUIDE.md](./BRAND_GUIDE.md).

## Sample / Beispiel

```bash
npm install
npm run dev
```

[http://localhost:3000](http://localhost:3000)

```bash
npm run build
npm run typecheck
npm run lint
npm run e2e
```

`npm run e2e` builds the app, starts it on `127.0.0.1` with its own checkout and control-plane file, and runs the real flows: open a project, claim and hand a task, settle a shared file, and start a child agent in its own worktree. The browser opens `/` and `/workspace`. The live-task check waits until those screens read `/api/control-plane`.

`npm run e2e` baut die App, startet sie auf `127.0.0.1` mit eigenem Checkout und eigener Stand-Datei, und läuft die echten Abläufe: Projekt öffnen, Task übernehmen und weitergeben, eine geteilte Datei klären, und ein Kind in seinem eigenen Worktree starten. Der Browser öffnet `/` und `/workspace`. Die Prüfung auf den echten Task wartet, bis diese Seiten `/api/control-plane` lesen.

Sample stack: Next.js (App Router), TypeScript, Tailwind CSS v4, Instrument Sans. Tokens and logos: `brand/`, `public/brand/`.

## Team

- Florian Neuninger — [florianneuninger](https://github.com/florianneuninger)
- Alex — [Alex-saldo](https://github.com/Alex-saldo)
