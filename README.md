# Crowd Controll

One place for all your coding agents, alone or as a team. Say what should get done, and an agent does it in its own copy of the code. You see who is working, who needs an answer, and what changed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img src="docs/home.png" alt="Home: one agent has a question, two change the same files">
</picture>

- **Your turn, in one list.** Questions, permissions and finished work come to you. Answer from the desktop, the browser or your phone.
- **Show it.** Paste a screenshot, drop a log or take a photo with your phone. The agent sees the picture and gets the file. Tasks can have them too.
- **Plan first.** The agent shows you a plan before it touches anything. Comment on single steps, change it yourself, or approve it. Then it starts.
- **Everything your agent can do.** Type `/` for its commands and your own, with suggestions. Choose the model and how hard it thinks, any time. Ask something on the side with `/btw` while it works, and see with `/context` how much room is left.
- **Agents that stay out of each other's way.** Everyone gets a branch and a folder of their own. When two change the same file, you decide who keeps it.
- **Try it before you merge.** One press starts the project from the agent's copy and gives you the link. If it crashes, the agent gets the error.
- **Read the change, then merge.** Code line by line, pictures before and after. Press a line number to say what should be different there; your comments go to the agent together. Undo single files, merge into main or open a pull request.
- **Your agents, your logins.** Claude Code, Codex, Antigravity, Grok Build, OpenCode, Gemini CLI, Cursor and GitHub Copilot, or any command you like.
- **Made for teams.** Accounts, roles, invite links, a shared plan. Agents run on the server or on everyone's own computer. When a laptop is closed, its work stays readable and messages wait for it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/agent-dark.png">
  <img src="docs/agent.png" alt="An agent: the conversation on the left, its changes on the right">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plan-dark.png">
  <img src="docs/plan.png" alt="A plan next to the conversation, with a comment on one step, and the buttons to send it or to approve">
</picture>

Kurz auf Deutsch: [weiter unten](#deutsch).

## Try it

You need macOS or Linux, [Node.js](https://nodejs.org) 22.13 or newer, and git (tested from 2.34, the one in Ubuntu 22.04). On Windows, use it inside WSL. It does not run directly on Windows.

```bash
npm install
npm start
```

The first start builds for up to a minute, then your browser opens. No account needed: it listens on this computer only. Pick **Just looking** for a sample project with a practice agent that needs no AI and no login.

### As a desktop app

```bash
npm run desktop                    # opens the app from this folder
npm run desktop:pack -- --install  # macOS: puts Crowd Controll.app into ~/Applications
```

The app runs its own server, or opens the one your team has. It shows how many agents wait on its icon, and tells you when one needs you.

## For a team

On a server with Docker and a domain that points to it:

```bash
echo "CROWD_DOMAIN=crowd.example.com" > .env
docker compose up -d
docker compose logs crowd     # shows the link to set up your team
```

Https is taken care of. After that, invite people in **Settings → Team**.

Without Docker, run `npm run serve` behind a proxy that does https, and set `CROWD_URL` to the public address. One server is one team.

| Role | Can |
|---|---|
| Owner, admin | everything, including people, projects and the server's agents |
| Member | add tasks, start agents, merge their own work |
| Viewer | look at the board |

When someone leaves, remove them in **Settings → Team**. Their agents stop, their computers are disconnected, links they made no longer work, and an admin can take over what they left unfinished.

Conversations with an agent are private until you share them. The board shows who works on what, and on which files.

### Where agents run

- **On your teammates' own computers.** Each person opens **Settings → Computers → Connect** and runs the command shown there. The desktop app does it with one click. Agents then use that person's logins and files, and only that person can start them, unless they share the computer.
- **On the server.** With Docker, agents live in a container of their own, away from the database and its keys. Sign them in once: `docker compose exec agents claude auth login` or `docker compose exec agents codex login`. Everyone on the team can then start agents there. They share one system user, so use this with people who trust each other. `CROWD_AGENTS_ON_SERVER=0` in `.env` turns it off.

## Agents

| Agent | Program | How it is connected |
|---|---|---|
| Claude Code | `claude` | its own stream protocol |
| Codex | `codex` | its app server |
| Antigravity, Grok Build, OpenCode, Gemini CLI, Cursor, GitHub Copilot | `agy`, `grok`, `opencode`, `gemini`, `cursor-agent`, `copilot` | [Agent Client Protocol](https://agentclientprotocol.com) |
| Anything else | your command | **Settings → Agents → Another agent** |

What is installed is found by itself. How much an agent may do on its own is up to you, each time: **Plan first**, **Ask me first**, **Edit freely** in its own copy, or **Don't ask**.

What you can type after a slash:

| Command | Does |
|---|---|
| `/plan` | shows a plan first and waits for your OK |
| `/btw` | answers a question on the side, also while it works. Claude Code and Codex |
| `/effort`, `/model`, `/permissions` | how hard it thinks, with what, and how freely it works |
| `/context`, `/usage`, `/mcp` | how full its memory is, how much of your subscription is used, and its tool servers. Claude Code and Codex |
| `/compact`, `/clear` | sums up the conversation, or starts afresh and keeps the changes |
| `/diff`, `/rename`, `/stop` | shows the changes, renames the task, stops the agent |

Below those come the commands and skills of the program itself, from your own folders and from the project, such as `/review` or `/init`. What only makes sense in a terminal, like changing its colours, is left out.

Claude Code and Codex were tested with real accounts. The others were tested against a stand-in built on the official library of their protocol, not yet with the real programs.

Did you move or rename a project folder? Add it again from its new place. Its tasks and agents are still there, and they carry on.

Every agent also gets tools for the board: it can read the plan, add tasks, reserve files, write to another agent, start a helper and ask you something.

## GitHub

Connect it in **Settings → GitHub**, with the login of the `gh` program or a token. Then you can pick repositories, turn issues into tasks, open pull requests and merge them. When checks fail, the agent gets to see what they printed and fixes it. When the main branch has moved on, it sorts out the conflicts. Everyone connects their own account. That login is stored encrypted, and only travels to your own computers and the team's server, never to a teammate's computer.

## Settings for the server

| Variable | Meaning |
|---|---|
| `CROWD_HOME` | where everything is kept. Default `~/.crowdcontroll`, in Docker `/data/crowd` |
| `CROWD_URL` | the public address, such as `https://crowd.example.com` |
| `CROWD_AGENTS_ON_SERVER` | `apart`: in their own container, the default with Docker. `1`: as the same user as the server, so they can read its files. `0`: none, the default of `npm run serve` |
| `CROWD_SECRET` | key for stored tokens. Without it, one is made in `CROWD_HOME/secret.key` |
| `PORT`, `HOST` | default `4310`, and `127.0.0.1` alone or `0.0.0.0` for a team |

**Update:** `git pull && npm install`, then start it again: it notices the new code and builds. With Docker, `git pull && docker compose up -d --build`. Connected computers that need the new version say so in **Settings → Computers**, with the command to run.

**Locked out:** admins make a link for a new password in **Settings → Team**. If the owner forgot theirs, run this on the server: `npm run new-password -- ada@example.com`. With Docker, `docker compose exec crowd node scripts/start.mjs --new-password ada@example.com`.

**Backup:** `npm run backup -- /some/folder` writes the board with all accounts and conversations, and its keys, also while the server runs. Run it every night with cron, and keep it safe: whoever has it can read everything. Code that agents have not merged yet is not in it. For that too, stop the server and copy all of `CROWD_HOME`, or with Docker the `data` and `agents` volumes.

**Bringing a backup back:** stop the server, run `npm run restore -- /some/folder/crowd-…` and start it again. What was there before is moved aside, not deleted. When an update changes the database, the server first puts a copy next to it, `crowd.db.before-…`. That works here as well, and you can delete it once everything runs well. If you set `CROWD_SECRET`, a new server needs the same one.

With Docker:

```bash
# make one, and fetch it to a safe place
docker compose exec crowd node scripts/start.mjs --backup /data/backups
docker compose cp crowd:/data/backups .

# bring one back, on this server or a new one
docker compose stop crowd
docker compose run --rm --no-deps --user root -v "$PWD/backups:/restore:ro" crowd node scripts/start.mjs --restore /restore/crowd-…
docker compose up -d
```

**Safety:** an agent can do what its user account can do. **Don't ask** is only for computers you would trust it with. What teammates write into tasks and into a project's settings reaches every agent on that project, so invite only people you trust with that. Do not put the server on the internet without https.

## Working on the code

```bash
npm run dev         # reloads as you type
npm test            # quick checks
npm run e2e         # real servers, a real browser, the desktop app. CROWD_TEST_BROWSER=webkit or firefox for the others
npm run typecheck && npm run lint
```

How it is built is in [SPEC.md](SPEC.md), in German. The short version: one Next.js server with a SQLite file, and one small runner (`public/crowd.mjs`) on every computer that has agents.

## Deutsch

Ein Ort für alle Coding Agents, allein oder im Team. Man sagt, was zu tun ist, und ein Agent macht es in seiner eigenen Kopie des Codes. Man sieht, wer arbeitet, wer eine Antwort braucht und was sich geändert hat.

- **Erst planen:** Auf Wunsch zeigt der Agent zuerst einen Plan. Man kommentiert einzelne Schritte, ändert ihn oder gibt ihn frei. Mit `/` stehen alle Befehle bereit, auch die eigenen.
- **Ausprobieren:** `npm install`, dann `npm start`. Der Browser öffnet sich von selbst. **Just looking** legt ein Beispielprojekt an, ganz ohne KI und Login.
- **Als App:** `npm run desktop`, oder unter macOS fest installieren mit `npm run desktop:pack -- --install`.
- **Für ein Team:** `CROWD_DOMAIN=crowd.example.com` in `.env` schreiben, dann `docker compose up -d`. Den Link zum Einrichten zeigt `docker compose logs crowd`.
- **Eigene Computer:** unter **Settings → Computers** verbinden. Die Agents laufen dann mit den eigenen Logins und Dateien.

Wie es gebaut ist, steht in [SPEC.md](SPEC.md).

## Team

Made for the [Imploa AI](https://imploa.ai/) hackathon on 18 December 2026, where the repository got the name VIE HACK.

- Florian Neuninger — [florianneuninger](https://github.com/florianneuninger)
- Alex — [Alex-saldo](https://github.com/Alex-saldo)
