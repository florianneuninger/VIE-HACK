# VIE HACK

Desktop workspace for a team that codes with Claude Code, Codex, and Grok Build. [Imploa AI](https://imploa.ai/). Hackathon 18.12.2026.

Product name: **Crowd Controll**. VIE HACK is the repository and the hackathon.

## English

You start from a list of every project: who is working on it, and how many agents are active there. You open one repository and work in three columns. The middle is your work: the current step, the files you have claimed, and any file two agents share. A shared file can be taken, left to the other agent, or locked for you. The left is you and the other agents on this project: their branches, claims, warnings, and locks. The right is the plan: the current step, the next steps, and the tasks you can take, release, or hand to someone else. Markdown files of the project open in the middle and can be edited. Conversations with an agent are not part of this window.

Claude Code, Codex, and Grok Build stay the agents. Prompts are not stored and not shown.

**Desktop** is the tool. The checkout, git, worktrees, and the agent processes are local.

**Web** is the same state when you are away from the checkout. It is for reading.

The app in this repository has two parts. `/` is a static sample of the web view. `/workspace` reads and updates the shared control plane at `/api/control-plane`: claims, plan, messages, and one git worktree per agent. The dev server listens on `127.0.0.1`. Reads stay on localhost. Writes need `application/json` and the token in `~/.vie/vie-hack/token`. Adding a project, setting up harnesses, and starting or stopping an agent happen in the desktop app (**Setup** and the workspace), and over MCP (`npm run mcp`). The product spec is [SPEC.md](./SPEC.md), in German. Visual rules: [BRAND_GUIDE.md](./BRAND_GUIDE.md).

## Deutsch

Man startet mit einer Liste aller Projekte: wer gerade daran arbeitet, und wie viele Agents aktiv sind. Man öffnet ein Repository und arbeitet in drei Spalten. In der Mitte ist die eigene Arbeit: der aktuelle Schritt, die eigenen Dateien, und jede Datei, die zwei Agents teilen. Eine geteilte Datei kann man selbst nehmen, dem anderen lassen, oder für sich sperren. Links ist man selbst und die anderen Agents am selben Projekt: Branch, Claims, Warnungen und Locks. Rechts ist der Plan: der aktuelle Schritt, die nächsten Schritte, und die Tasks, die man annehmen, freigeben oder weitergeben kann. Markdown-Dateien des Projekts öffnen sich in der Mitte und sind editierbar. Gespräche mit einem Agent sind nicht Teil dieses Fensters.

Claude Code, Codex und Grok Build bleiben die Agents. Prompts werden nicht gespeichert und nicht angezeigt.

**Desktop** ist das Werkzeug. Checkout, Git, Worktrees und die Agent-Prozesse liegen lokal.

**Web** zeigt denselben Stand, wenn man nicht im Checkout ist. Die Ansicht ist zum Lesen.

Die App in diesem Repository hat zwei Teile. `/` ist ein statisches Beispiel der Web-Ansicht. `/workspace` liest und ändert den gemeinsamen Stand über `/api/control-plane`: Claims, Plan, Nachrichten, und ein Git-Worktree pro Agent. Der Dev-Server hört auf `127.0.0.1`. Lesen bleibt auf localhost. Schreiben braucht `application/json` und das Token in `~/.vie/vie-hack/token`. Projekte hinzufügen, Harnesses einrichten und Agents starten oder stoppen geht in der Desktop-App unter **Setup** und im Workspace, außerdem über MCP (`npm run mcp`). Der Produktname ist **Crowd Controll**. VIE HACK ist das Repository und der Hackathon. Die Produktspezifikation steht auf Deutsch in [SPEC.md](./SPEC.md). Erscheinungsbild: [BRAND_GUIDE.md](./BRAND_GUIDE.md).

## Desktop app

```bash
npm install
npm run desktop
```

`npm run desktop` opens the workspace in its own window. It needs Node.js 22.6 or newer on your PATH and runs from this checkout.

The first start downloads Electron if npm skipped it, builds the agent tools (`dist/mcp.mjs`) and the app (`next build`), which takes about a minute, and shows a small "Starting the workspace…" window meanwhile. Later starts reuse the build, and build again only when files in `app/`, `src/`, `brand/`, `public/` or the package files changed. `npm run desktop:rebuild` forces a build. `npm run desktop:dev` runs `next dev` instead, with hot reload.

The window loads `/workspace` from a server on a free `127.0.0.1` port, so nothing is reachable from the network. The server gets your login shell's PATH, so `git`, `claude`, `codex` and `grok` are found even when the app is opened from the Dock. **File › Setup…** (⌘,) opens `/workspace/setup`. Closing the app stops the server.

State is shared with `npm run dev`: the board is `~/.vie/vie-hack/control-plane.json`, the write token `~/.vie/vie-hack/token`, agent worktrees `~/.vie/vie-hack/worktrees/`. The server log is `~/.vie/vie-hack/logs/desktop-server.log` (**File › Open server log**). If the server does not start, the window shows the last lines of that log, with **Try again**.

`npm run desktop:pack` makes `dist-desktop/Crowd Controll.app` (macOS, about a second, ad-hoc signed for this machine). Add `-- --install` to copy it to `~/Applications`. The .app holds only the Electron shell and runs the workspace from the checkout it was packed in, so keep the checkout where it is, and pack again if you move it.

The product name is in `src/product.ts`, `desktop/main.cjs`, `desktop/pack.cjs` and `package.json` (`productName`).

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

`npm run e2e` builds the app, starts it on `127.0.0.1` with its own checkout and control-plane file, and runs the real flows: open a project, claim and hand a task, settle a shared file, and start a child agent in its own worktree. The browser opens `/` and `/workspace`, and Take on a live task updates the plan.

`npm run e2e` baut die App, startet sie auf `127.0.0.1` mit eigenem Checkout und eigener Stand-Datei, und läuft die echten Abläufe: Projekt öffnen, Task übernehmen und weitergeben, eine geteilte Datei klären, und ein Kind in seinem eigenen Worktree starten. Der Browser öffnet `/` und `/workspace`, und Take auf einem echten Task ändert den Plan.

Sample stack: Next.js (App Router), TypeScript, Tailwind CSS v4, Instrument Sans. Tokens and logos: `brand/`, `public/brand/`.

## Team

- Florian Neuninger — [florianneuninger](https://github.com/florianneuninger)
- Alex — [Alex-saldo](https://github.com/Alex-saldo)
