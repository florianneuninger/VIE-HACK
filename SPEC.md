# Crowd Controll

Ein Ort für alle Coding Agents, allein oder im Team. Das Repository heißt VIE HACK, nach dem Hackathon von [Imploa AI](https://imploa.ai/) am 18.12.2026. Installation und Betrieb stehen im [README](README.md), dieses Dokument beschreibt, was es ist und wie es gebaut ist.

## Worum es geht

Ein Agent allein ist einfach. Mit fünf Agents und drei Menschen weiß niemand mehr, wer woran arbeitet, wer auf eine Antwort wartet und wer gerade dieselbe Datei ändert. Crowd Controll beantwortet genau diese drei Fragen, und startet, steuert und merged die Arbeit gleich dort.

Einen eigenen Agent gibt es nicht. Claude Code, Codex, Antigravity und die anderen bleiben, was sie sind, mit den Logins, die schon da sind.

## Was man sieht

- **Home.** Oben das Feld für die nächste Aufgabe. Darunter **Your turn**: alles, was auf einen selbst wartet. Fragen lassen sich gleich dort beantworten.
- **Projekt.** Aufgaben als Board oder als Map, die zeigt, was wovon abhängt.
- **Agent.** Links das Gespräch, rechts der Plan, die Änderungen, Fragen nebenbei und wie voll das Gedächtnis ist. Unten merged man oder sagt, was anders werden soll.
- **Settings.** Man selbst, Team, Computer, Agents, GitHub.

Orange heißt immer und nur: Du bist dran. Jeder Agent hat ein eigenes Gesicht, das seine Stimmung zeigt, damit man ihn überall wiedererkennt.

## Regeln

- Jeder Agent arbeitet in einem eigenen Git-Worktree auf einem eigenen Branch, nie auf dem Hauptbranch.
- Ändern zwei Agents dieselbe Datei, entscheidet ein Mensch: Einer behält sie und der andere nimmt seinen Teil zurück, oder beide dürfen. Bis dahin ist es eine Warnung und blockiert nicht.
- Wer erst einen Plan zeigen soll, ändert vorher nichts und startet keine Helfer, auch mit **Don't ask**.
- Eine Datei, die einem Agent zugesprochen wurde, ist für die anderen gesperrt.
- Gespräche sind privat, bis man sie teilt. Alle sehen, wer woran arbeitet und an welchen Dateien.
- Passt eine Arbeit nicht mehr auf den Hauptbranch, bleibt dieser unberührt. Der Agent bekommt den Auftrag, die Konflikte zu lösen.
- Nur wer einen Computer verbunden hat, startet dort Agents. Außer er oder sie gibt ihn für das Team frei.

## Aufbau

```
Browser, Handy, Desktop-App
        │  Aktionen (POST /api/do/…), Live-Stand (SSE /api/live)
     Server ─── crowd.db (SQLite)
        │  Aufträge (SSE), Berichte (POST /api/runner/…)
     Runner, einer pro Computer ─── Repositories, Worktrees
        │  stdin und stdout
     Claude Code, Codex, Antigravity, …
        │  MCP: Werkzeuge für das Board (POST /api/tools/…)
     Server
```

Ein Server ist ein Team. Runner verbinden sich immer von sich aus zum Server. So funktioniert es auch hinter einem Router, und Code verlässt den Computer nur über Git oder als Diff, den jemand ansieht. Fehlt Git auf einem Computer, sagt die erste Seite, wie man es bekommt, und geht von selbst weiter, sobald es da ist.

Aufträge und Berichte sind nummeriert. Bricht die Verbindung ab, kommt danach genau das nach, was fehlt, und nichts zählt doppelt. Alle 20 Sekunden sagen beide Seiten etwas. Wer dreimal nicht antwortet, gilt als offline und erfährt später, was inzwischen entschieden wurde. Nachrichten an seine Agenten warten so lange, und was sie zuletzt geändert haben, bleibt lesbar.

Alle Tabs eines Browsers teilen sich eine Live-Verbindung (`line-worker.ts`), denn ohne HTTPS erlauben Browser nur sechs pro Server. Kann ein Browser das nicht, hat jeder Tab seine eigene und gibt sie nach einer Minute im Hintergrund zurück.

Kennt das Programm eines Agenten sein Gespräch nicht mehr (erster Start gescheitert, alte Sitzung gelöscht), bekommt es mit der nächsten Nachricht das Wichtigste noch einmal gesagt. Was ein Agent geändert hat, bleibt nach dem Ende in der Datenbank, auch wenn seine Arbeitskopie weg ist.

Bilder und Dateien, die jemand mitschickt, liegen in der Datenbank (Tabelle `attachments`) und gehören entweder zu einer Aufgabe oder zum Gespräch mit einem Agenten. Danach richtet sich, wer sie öffnen darf. Der Browser verkleinert große Bilder, bevor er sie schickt. Der Computer legt sie in der Arbeitskopie unter `.crowd-files` ab. Dieser Ordner enthält eine `.gitignore`, die alles darin ausnimmt, auch sich selbst. So darf jedes Programm dort lesen, und nichts davon landet im Commit. Claude Code, Codex und Agenten über ACP bekommen Bilder zusätzlich direkt zu sehen.

Anmerkungen an einzelnen Zeilen einer Änderung gehören zur Nachricht, mit der sie abgeschickt werden (`comments`). Bis dahin liegen sie nur im Browser. Weil sich Zeilennummern verschieben, solange ein Agent arbeitet, trägt jede Anmerkung auch die Zeilen selbst bei sich. Der Agent bekommt alles als einen Text, die Zeilen darin mit `>` davor (`src/shared/comments.ts`). Menschen sehen die Anmerkungen einzeln.

„Try it“ startet das Projekt aus der Arbeitskopie eines Agenten (`src/runner/trial.ts`). Den Befehl dafür legt ein Admin einmal pro Projekt fest (`run`), weil er auf den Computern aller läuft; Vorschläge kommen aus `package.json`, `Makefile` und Ähnlichem. Das Programm bekommt einen freien Port in `$PORT`. Die Adresse liest der Computer aus der Ausgabe, sonst fragt er den Port ab. Was läuft, weiß nur der Computer: Nach einem Neustart des Servers meldet er es erneut. Es endet mit dem Agenten, und erst danach wird dessen Arbeitskopie gelöscht. Ein Tunnel nach außen ist nicht dabei, die Adresse gilt also nur auf dem Computer des Agenten.

Die Arbeitskopie räumt der Computer weg, auf dem sie liegt. Ist er gerade aus, wartet das in der Tabelle `chores`, bis er wieder da ist. Zu welchem Repository eine Arbeitskopie gehört, sagt sie selbst (`cameFrom` in `git.ts`), denn der Ordner des Projekts kann inzwischen ein anderer sein. Wird ein verschobener Ordner neu hinzugefügt, erkennt der Server das Projekt am Remote oder am ersten Commit wieder, und `relink` verbindet die Arbeitskopien mit dem neuen Ort.

Zu einem Pull Request merkt sich der Server, welchen Stand aller Dateien er zuletzt gepusht hat. Daran erkennt er, ob der Agent seitdem weitergearbeitet hat. Schlägt auf GitHub eine Prüfung fehl, bekommt der Agent auf Knopfdruck das Ende ihres Protokolls.

| Ordner | Inhalt |
|---|---|
| `app/` | Seiten, Styles und Routen (Next.js) |
| `src/ui/` | Oberfläche. `store.ts` hält den Live-Stand |
| `src/server/` | Regeln und Daten. `rpc.ts` listet jede Aktion, `db.ts` das Schema |
| `src/runner/` | Läuft auf jedem Computer mit Agents. `drivers/` spricht mit den Programmen |
| `src/shared/` | Typen und das Protokoll zwischen Server und Runner |
| `desktop/` | Desktop-App (Electron) |
| `scripts/` | Start, Build, Icons |
| `tests/` | Schnelle Tests, und in `e2e/` echte Server, Browser und App |

### Agents anbinden

Ein Treiber übersetzt ein Programm in gemeinsame Ereignisse: Text, Schritt, Plan, Frage, Ende. Es gibt fünf: `claude.ts` (Stream-JSON), `codex.ts` (App-Server), `acp.ts` ([Agent Client Protocol](https://agentclientprotocol.com), für alle anderen bekannten), `plain.ts` (irgendein Befehl) und `practice.ts` (ein festes Skript ohne KI, zum Ausprobieren und Testen). Ein weiteres Programm mit ACP ist ein Eintrag in `harnesses.ts`.

Ein Plan ist eine Frage der Art `plan`, mit dem Plan als Markdown. Beantwortet wird sie noch in derselben Runde: ja, ja mit einer von Hand geänderten Fassung (`plan`), oder nein mit dem, was anders werden soll (`note`). Wer stattdessen einfach schreibt, will etwas anderes im Plan. Claude Code kennt das selbst (`ExitPlanMode`). Codex, ACP und der Übungs-Agent beenden ihre Runde mit dem Plan; dort stellt der Treiber die Frage und beginnt danach die nächste Runde (`withPlan` in `driver.ts`). ACP hat dafür nichts im Protokoll, deshalb bittet der Treiber um einen Plan und lehnt Änderungen so lange ab.

Modell, Denkaufwand und „erst planen“ (`effort`, `planning` in der Tabelle `agents`) gehen mit jeder Nachricht mit (`Manner`), gelten also ab der nächsten. Welche Stufen es gibt, sagt das Programm selbst.

Was man nach einem `/` tippt, steht in `src/shared/commands.ts`. Zuerst kommt, was die App selbst macht, dann was das Programm mitbringt (`commands` im Protokoll, je Ordner eine Minute gemerkt). Alles andere geht als Text an das Programm, und zwar allein, denn ein Befehl wirkt nur am Anfang einer Nachricht. Eine Frage mit `/btw` beantwortet Claude Code selbst, bei Codex eine Kopie des Gesprächs, die niemand aufhebt. Sie steht in keinem Gespräch und in keiner Datenbank, nur im Browser. `/clear` vergisst die Sitzung des Programms, das Gespräch bleibt lesbar.

Claude Code kann nach dem Ende einer Runde von selbst weitermachen, wenn etwas im Hintergrund fertig wird. Laufen noch eigene Helfer, bleibt die Runde deshalb offen. Läuft nur noch ein Befehl, endet sie, denn der läuft vielleicht für immer. Meldet er sich später doch, beginnt eine neue Runde (`again` im Protokoll). Wer gestoppt wurde, fängt nie von selbst wieder an.

Jeder Agent bekommt dazu Werkzeuge für das Board: Plan lesen, Aufgaben anlegen und ändern, Dateien reservieren und freigeben, einem Agent schreiben, einen Helfer starten, einen Menschen fragen.

### Sicherheit

- Passwörter mit scrypt. Von Sitzungen, Einladungen und Runner-Tokens liegt nur ein Hash in der Datenbank. GitHub-Logins sind mit AES-256-GCM verschlüsselt. Endet eine Sitzung, enden sofort auch ihre offenen Live-Verbindungen. Verlässt jemand das Team, halten die eigenen Agents an, die Computer sind sofort getrennt, und selbst erstellte Einladungs- und Passwort-Links gelten nicht mehr. Letzteres gilt auch, wenn jemand kein Admin mehr ist. Die Einträge getrennter Computer bleiben in der Datenbank, denn an ihnen hängen die Gespräche.
- Alleine genutzt hört der Server nur auf `127.0.0.1`. Der erste Zugang braucht den Schlüssel aus dem Terminal.
- Schreibende Anfragen brauchen den eigenen `Origin`. Anmelden und Verbinden sind in der Zahl der Versuche begrenzt.
- Ein Agent hat die Rechte des Systembenutzers, unter dem er läuft. Auf einem Team-Server mit Docker ist das ein eigener Container ohne Zugriff auf Datenbank und Schlüssel. Ohne Docker laufen dort nur Agents, wenn man es ausdrücklich einschaltet.
- Ein GitHub-Login geht nur an eigene Computer und den Server, nie an den Computer eines anderen.

## Gestaltung

Ruhig und hell, mit einem dunklen Gegenstück. Die Farben kommen aus dem [Brand Guide](BRAND_GUIDE.md) von Imploa: Canvas, Ink und die Töne Sky, Sand, Sage und Mist. Schrift ist Schibsted Grotesk, Code steht in Commit Mono. Die Werte stehen in `app/styles/base.css`. Text ist kurz, in ganzen Sätzen und ohne Fachwörter, die man nicht braucht.

## Offen

- Antigravity, Grok Build, OpenCode, Gemini CLI, Cursor und Copilot sind gegen ein Testprogramm auf Basis der offiziellen Protokoll-Bibliothek geprüft, noch nicht mit den echten Programmen.
- GitHub: Anmelden, Repositories, Issues und der Stand von Pull Requests sind gegen das echte GitHub geprüft. Pushen, Öffnen und Mergen nur gegen einen Nachbau.
- Planen, Denkaufwand, Befehle und Fragen nebenbei sind mit dem echten Claude Code (2.1.356) und dem echten Codex (0.155.1) geprüft. Bei den Agents über ACP nur mit dem Testprogramm.
- Benachrichtigungen sind mit Chrome und dem echten Push-Dienst geprüft, noch nicht auf einem iPhone.
- Windows ist nicht geprüft. Dort hilft WSL.
- Die macOS-App ist nur für den eigenen Computer signiert. Zum Weitergeben braucht sie einen Developer Account.
- Aus Version 1 (`~/.vie/vie-hack`) wird nichts übernommen. Die alten Dateien bleiben, wo sie sind.
