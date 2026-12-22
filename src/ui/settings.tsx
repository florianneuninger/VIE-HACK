"use client";
import { ArrowsClockwise, CaretRight, CheckCircle, Desktop, DotsThree, HardDrives, Moon, Plus, SignOut, Sun, CircleHalf, Trash } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { inSentence } from "../shared/names";
import type { Computer, Harness, Role } from "../shared/types";
import { GitSteps } from "./add-project";
import { act, send, toDoor } from "./api";
import { ConnectDialog } from "./connect";
import { desktop } from "./desktop";
import { GithubConnect } from "./github";
import { ago } from "./look";
import { Avatar, Button, Confirm, CopyLine, Dialog, Field, IconButton, Menu, Picker, Switch, TextField } from "./parts";
import { pushOff, pushOn, pushState, type PushState } from "./push";
import { attempt, toast, useBoard } from "./store";
import { setTheme, useTheme, type Theme } from "./theme";
import { splitCommand } from "./words";

const SECTIONS = [
  { id: "you", label: "You" },
  { id: "team", label: "Team" },
  { id: "computers", label: "Computers" },
  { id: "agents", label: "Agents" },
  { id: "github", label: "GitHub" },
];

export function SettingsPage({ section }: { section: string }) {
  const current = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0]!;
  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Settings">
        {SECTIONS.map((item) => (
          <Link key={item.id} href={`/settings/${item.id}`} className="side-link" aria-current={item.id === current.id ? "page" : undefined}>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="settings-body">
        <h1>{current.label}</h1>
        {current.id === "you" && <You />}
        {current.id === "team" && <Team />}
        {current.id === "computers" && <Computers />}
        {current.id === "agents" && <Agents />}
        {current.id === "github" && <Github />}
      </div>
    </div>
  );
}

function Line({ title, help, children }: { title: ReactNode; help?: ReactNode; children?: ReactNode }) {
  return (
    <div className="line">
      <div>
        <h2>{title}</h2>
        {help && <p className="quiet">{help}</p>}
      </div>
      {children && <div className="line-end">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ you

function You() {
  const { me, server } = useBoard();
  const { theme } = useTheme();
  const [name, setName] = useState(me.name);
  const [email, setEmail] = useState(me.email ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  return (
    <div className="stack settings-stack">
      <div className="settings-form">
        <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
        <TextField label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" help={server.local && !me.email ? "Only needed if you want to sign in from somewhere else later." : undefined} />
        <Button look="main" disabled={!name.trim() || (name === me.name && email === (me.email ?? ""))} onClick={() => act("updateProfile", { name, ...(email ? { email } : {}) }).then(() => toast("Saved."))}>
          Save
        </Button>
      </div>
      <Notifications />
      <Line title="Appearance">
        <div className="tabs" role="tablist">
          {(
            [
              ["auto", "Auto", <CircleHalf key="a" size={15} />],
              ["light", "Light", <Sun key="l" size={15} />],
              ["dark", "Dark", <Moon key="d" size={15} />],
            ] as [Theme, string, ReactNode][]
          ).map(([id, label, icon]) => (
            <button key={id} type="button" role="tab" aria-selected={theme === id} onClick={() => setTheme(id)}>
              {icon} {label}
            </button>
          ))}
        </div>
      </Line>
      {(me.email || !server.local) && (
        <details className="more">
          <summary>Change password</summary>
          <div className="settings-form">
            <TextField label="Current password" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} help={server.local ? "Leave it empty if you never set one." : undefined} />
            <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} help="At least 10 characters. Other devices are signed out." />
            <Button
              disabled={next.length < 10}
              onClick={async () => {
                await act("changePassword", { current: current || undefined, next });
                setCurrent("");
                setNext("");
                toast("Your password is changed.");
              }}
            >
              Change password
            </Button>
          </div>
        </details>
      )}
      {!server.local && (
        <Line title="Signed in on this device">
          <Button onClick={() => act("signOutElsewhere", {}).then(() => toast("Every other device is signed out."))}>Sign out everywhere else</Button>
          <Button
            onClick={async () => {
              await send("/api/door/out", {});
              toDoor();
            }}
          >
            <SignOut size={16} /> Sign out
          </Button>
        </Line>
      )}
      <p className="field-help">Crowd Controll {server.version}</p>
    </div>
  );
}

const PUSH_WORDS: Record<PushState, string> = {
  on: "This device tells you when an agent has a question or a result.",
  off: "Get told when an agent has a question or a result, also when this page is closed.",
  blocked: "Your browser blocks notifications for this page. Allow them in its site settings, then come back.",
  unsupported: "This browser cannot show notifications.",
  insecure: "Notifications need an encrypted address (https).",
  install: "iPhones and iPads only allow this for apps on the home screen. In Safari, tap Share, then “Add to Home Screen” (it may be under “View More”). Open Crowd Controll from there, sign in once more, and turn this on.",
};

function Notifications() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  return (
    <Line title="Notifications" help={state ? PUSH_WORDS[state] : "…"}>
      <Switch label="Notifications on this device" checked={state === "on"} disabled={state !== "on" && state !== "off"} onChange={async (on) => setState(await (on ? pushOn() : pushOff()))} />
    </Line>
  );
}

// ------------------------------------------------------------------ team

const ROLE_HELP: Record<Role, string> = {
  owner: "Can do everything",
  admin: "Manages people, projects and agents",
  member: "Starts agents and works on tasks",
  viewer: "Can look, not touch",
};
const ROLE_NAMES: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" };

function Team() {
  const { me, people, team, server } = useBoard();
  const admin = me.role === "owner" || me.role === "admin";
  const [name, setName] = useState(team);
  const [role, setRole] = useState<Role>("member");
  const [link, setLink] = useState<{ link: string; words: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [heir, setHeir] = useState<string | null>(null);
  const [invites, setInvites] = useState<{ id: string; role: Role; expiresAt: string }[]>([]);
  const load = () => void act("invites", {}).then((result) => setInvites(result.invites), () => {});
  useEffect(() => {
    if (admin) void act("invites", {}).then((result) => setInvites(result.invites), () => {});
  }, [admin]);

  return (
    <div className="stack settings-stack">
      {admin && (
        <div className="settings-form settings-inline">
          <TextField label="Team name" value={name} onChange={(event) => setName(event.target.value)} />
          <Button disabled={!name.trim() || name === team} onClick={() => act("renameTeam", { name }).then(() => toast("Saved."))}>
            Save
          </Button>
        </div>
      )}
      <ul className="lines">
        {Object.values(people)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((person) => (
            <li key={person.id} className="line">
              <div className="row">
                <Avatar person={person} size={36} />
                <div>
                  <h2>
                    {person.name} {person.id === me.id && <span className="quiet">(you)</span>}
                  </h2>
                  <p className="quiet">{[person.email, person.online ? "here now" : person.lastSeen ? `last here ${ago(person.lastSeen)}` : null].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              <div className="line-end">
                {admin && person.id !== me.id && (person.role !== "owner" || me.role === "owner") ? (
                  <Picker label={`Role of ${person.name}`} value={person.role} onChange={(next) => (next === "owner" ? setHeir(person.id) : void attempt(() => act("setRole", { personId: person.id, role: next as Role }).then(load)))} choices={(["owner", "admin", "member", "viewer"] as Role[]).filter((item) => item !== "owner" || me.role === "owner").map((item) => ({ value: item, label: ROLE_NAMES[item], help: ROLE_HELP[item] }))} />
                ) : (
                  <span className="quiet">{ROLE_NAMES[person.role]}</span>
                )}
                {admin && person.id !== me.id && person.role !== "owner" && (
                  <Menu
                    trigger={
                      <button type="button" className="icon-btn" aria-label={`More about ${person.name}`}>
                        <DotsThree size={18} weight="bold" />
                      </button>
                    }
                    entries={[
                      { label: "Make a link to reset the password", onSelect: async () => setLink({ link: (await act("resetLink", { personId: person.id })).link, words: `Send this to ${person.name}. It works once, for one day.` }) },
                      { label: "Remove from the team", bad: true, icon: <Trash size={16} />, onSelect: () => setRemoving(person.id) },
                    ]}
                  />
                )}
              </div>
            </li>
          ))}
      </ul>
      {admin && server.local && (
        <p className="tag-note">
          {desktop() ? (
            <>Here you work alone. For a team, one of you sets Crowd Controll up on a server. Then everyone opens it from the menu: File → Team Server.</>
          ) : (
            <>Here you work alone. For a team, set Crowd Controll up on a server. The README shows how.</>
          )}
        </p>
      )}
      {admin && !server.local && (
        <div className="stack">
          <Line title="Invite someone" help="You get a link to send them. It works once, for seven days.">
            <Picker label="Role" value={role} onChange={(next) => setRole(next as Role)} choices={(["admin", "member", "viewer"] as Role[]).map((item) => ({ value: item, label: ROLE_NAMES[item], help: ROLE_HELP[item] }))} />
            <Button
              look="main"
              onClick={async () => {
                setLink({ link: (await act("invite", { role })).link, words: "Send this to your teammate. It works once, for seven days." });
                load();
              }}
            >
              <Plus size={15} weight="bold" /> Make a link
            </Button>
          </Line>
          {invites.map((invite) => (
            <Line key={invite.id} title={<span className="quiet">Open invitation for {invite.role === "admin" ? "an" : "a"} {ROLE_NAMES[invite.role].toLowerCase()}</span>} help={`Until ${new Date(invite.expiresAt).toLocaleDateString("en", { month: "long", day: "numeric" })}`}>
              <Button size="small" onClick={() => act("cancelInvite", { id: invite.id }).then(load)}>
                Cancel
              </Button>
            </Line>
          ))}
        </div>
      )}
      <Dialog open={link !== null} onClose={() => setLink(null)} title="Here is the link">
        <div className="stack">
          <p className="quiet">{link?.words} You will not see it again.</p>
          {link && <CopyLine text={link.link} />}
        </div>
      </Dialog>
      <Confirm open={removing !== null} onClose={() => setRemoving(null)} title={`Remove ${people[removing ?? ""]?.name ?? "them"}?`} action="Remove" onConfirm={() => act("removePerson", { personId: removing! }).then(load)}>
        They are signed out right away, their agents stop, their computers are disconnected, and links they made no longer work. Their work stays on the board, and an admin can take over what is not finished.
      </Confirm>
      <Confirm open={heir !== null} onClose={() => setHeir(null)} title={`Make ${people[heir ?? ""]?.name ?? "them"} the owner?`} action="Hand over" onConfirm={() => act("setRole", { personId: heir!, role: "owner" })}>
        A team has one owner. You become an admin, and only the new owner can change that again.
      </Confirm>
    </div>
  );
}

// ------------------------------------------------------------------ computers

function Computers() {
  const { computers, me, people, server, agents } = useBoard();
  const [updating, setUpdating] = useState<Computer | null>(null);
  const [gitless, setGitless] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Computer | null>(null);
  const [removing, setRemoving] = useState<Computer | null>(null);
  const [name, setName] = useState("");
  const admin = me.role === "owner" || me.role === "admin";
  const rows = Object.values(computers)
    .filter((computer) => !computer.isServer || server.agentsOnServer)
    .sort((a, b) => Number(b.isServer) - Number(a.isServer) || a.name.localeCompare(b.name));
  return (
    <div className="stack settings-stack">
      <p className="quiet">Agents run on these computers, with the logins and files that are there. Share one only with people you trust with that.</p>
      <ul className="lines">
        {rows.map((computer) => {
          const own = computer.ownerId === me.id;
          const busy = Object.values(agents).filter((agent) => agent.computerId === computer.id && agent.state !== "done").length;
          return (
            <li key={computer.id} className="line">
              <div className="row">
                <span className="line-icon">{computer.isServer ? <HardDrives size={20} /> : <Desktop size={20} />}</span>
                <div>
                  <h2>
                    {computer.name} <span className="dot" data-on={computer.online || undefined} />
                  </h2>
                  <p className="quiet">
                    {[computer.isServer ? (server.local ? "This computer" : "The server") : own ? "Yours" : (people[computer.ownerId ?? ""]?.name ?? "A teammate's"), computer.online ? (busy > 0 ? `${busy} ${busy === 1 ? "agent" : "agents"}` : "free") : `offline${computer.lastSeen ? `, last seen ${ago(computer.lastSeen)}` : ""}`].join(" · ")}
                  </p>
                </div>
              </div>
              <div className="line-end">
                {computer.noGit && computer.online && (
                  <Button size="small" onClick={() => setGitless(computer.id)}>
                    Git is missing
                  </Button>
                )}
                {computer.update && computer.online && (own || admin) && (
                  <Button size="small" onClick={() => setUpdating(computer)}>
                    Update
                  </Button>
                )}
                {own && (
                  <label className="row quiet" title="Teammates can then start agents here. Those work with your files and logins.">
                    Team may use it
                    <Switch label={`The team may use ${inSentence(computer.name)}`} checked={computer.shared} onChange={(shared) => act("updateComputer", { id: computer.id, shared })} />
                  </label>
                )}
                {(own || admin) && (
                  <Menu
                    trigger={
                      <button type="button" className="icon-btn" aria-label={`More about ${inSentence(computer.name)}`}>
                        <DotsThree size={18} weight="bold" />
                      </button>
                    }
                    entries={[
                      { label: "Rename", onSelect: () => (setName(computer.name), setRenaming(computer)) },
                      { label: "Look for agents again", disabled: !computer.online, onSelect: () => act("lookAgain", { id: computer.id }).then(() => toast("Looked again.")) },
                      !computer.isServer && { label: "Disconnect", bad: true, onSelect: () => setRemoving(computer) },
                    ]}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {me.role !== "viewer" && !server.local && (
        <ConnectLine title={desktop() ? "Connect this computer" : "Connect a computer"} help="Run agents on your own machine, with your own logins and folders." />
      )}
      {gitless && computers[gitless]?.noGit && (
        <Dialog open onClose={() => setGitless(null)} title={`Install Git on ${computers[gitless].name}`} width={560}>
          <GitSteps computer={computers[gitless]} />
        </Dialog>
      )}
      <Dialog open={updating !== null} onClose={() => setUpdating(null)} title={`Update ${updating?.name ?? ""}`} width={620}>
        <div className="stack">
          {updating?.update === "app" ? (
            <p>The desktop app on {updating.name} is not the same version as this server. Things may not fit together until you put the current one there. The README shows how.</p>
          ) : (
            <>
              <p>The program on {updating?.name} is not the same version as this server. In its terminal, stop it with Ctrl+C, then paste this:</p>
              <CopyLine text={`curl -fsSL ${typeof location === "undefined" ? "" : location.origin}/crowd.mjs -o crowd.mjs && node crowd.mjs connect`} />
              <p className="field-help">It stays linked. Agents that are working there stop, so wait until they are done.</p>
            </>
          )}
        </div>
      </Dialog>
      <Dialog
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Rename"
        foot={
          <Button look="main" disabled={!name.trim()} onClick={() => act("updateComputer", { id: renaming!.id, name }).then(() => setRenaming(null))}>
            Save
          </Button>
        }
      >
        <TextField label="Name" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      </Dialog>
      <Confirm open={removing !== null} onClose={() => setRemoving(null)} title={`Disconnect ${removing?.name}?`} action="Disconnect" onConfirm={() => act("removeComputer", { id: removing!.id })}>
        No agent can run there until someone connects it again. Files on it stay as they are, and so does everything its agents did on the board.
      </Confirm>
    </div>
  );
}

function ConnectLine({ title, help }: { title: string; help: string }) {
  const [linking, setLinking] = useState(false);
  const connect = async () => {
    const app = desktop();
    if (!app) setLinking(true);
    else if (await app.connect((await act("linkCode", {})).code)) toast("This computer is connected.");
  };
  return (
    <Line title={title} help={help}>
      <Button look="main" onClick={connect}>
        <Plus size={15} weight="bold" /> Connect
      </Button>
      {linking && <ConnectDialog onClose={() => setLinking(false)} />}
    </Line>
  );
}

// ------------------------------------------------------------------ agents

function Agents() {
  const { computers, me, server } = useBoard();
  const admin = me.role === "owner" || me.role === "admin";
  const rows = Object.values(computers).filter((computer) => (computer.isServer && server.agentsOnServer) || computer.ownerId === me.id);
  const [picked, setPicked] = useState(rows.find((computer) => computer.online)?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [command, setCommand] = useState("");
  const [acp, setAcp] = useState(false);
  const computer = computers[picked] ?? rows[0];
  const canLook = computer && (computer.ownerId === me.id || admin);
  const harnesses = [...(computer?.harnesses ?? [])].sort((a, b) => rank(a) - rank(b));
  const here = harnesses.filter((harness) => harness.available || harness.custom);
  const missing = harnesses.filter((harness) => !harness.available && !harness.custom);
  return (
    <div className="stack settings-stack">
      <p className="quiet">Crowd Controll works with the coding agents you already use. It starts them with your own login and never sees your keys.</p>
      {!computer && !server.local && (me.role === "viewer" ? (
        <p>You can watch the agents of this team. To start your own, ask an admin to make you a member.</p>
      ) : (
        <ConnectLine title="No computer yet" help="Agents run on a computer you connect. Then you see here which ones it has, and how to get more." />
      ))}
      {computer && (rows.length > 1 || canLook) && (
        <div className="row">
          {rows.length > 1 && <Picker label="Computer" boxed value={computer.id} onChange={setPicked} choices={rows.map((item) => ({ value: item.id, label: item.name, disabled: !item.online }))} />}
          {canLook && (
            <Button disabled={!computer.online} onClick={() => act("lookAgain", { id: computer.id }).then(() => toast("Looked again."))}>
              <ArrowsClockwise size={15} /> Look again
            </Button>
          )}
        </div>
      )}
      {here.length > 0 && <ul className="lines">
        {here.map((harness) => (
          <li key={harness.id} className="line line-tall">
            <div>
              <h2>
                {harness.label} {harness.version && <span className="quiet harness-version">{harness.version}</span>}
              </h2>
              {harness.available && harness.signedIn === false && (
                <div className="line-hint">
                  <p>It is installed, but not signed in. Run this on {inSentence(computer?.name ?? "it")}:</p>
                  <CopyLine text={harness.hint ?? ""} />
                </div>
              )}
              {(harness.id === "practice" || (harness.custom && !harness.available)) && <p className="quiet">{harness.hint}</p>}
            </div>
            <div className="line-end">
              {harness.available && harness.signedIn !== false && (
                <span className="tag tag-good">
                  <CheckCircle size={14} weight="fill" /> Ready
                </span>
              )}
              {harness.custom && admin && (
                <IconButton label={`Remove ${harness.label}`} onClick={() => void attempt(() => act("removeHarness", { id: harness.id }))}>
                  <Trash size={16} />
                </IconButton>
              )}
            </div>
          </li>
        ))}
      </ul>}
      {missing.length > 0 && (
        <div>
          <p className="part-title">You can also install</p>
          <ul className="lines">
            {missing.map((harness) => (
              <li key={harness.id}>
                <details className="install">
                  <summary>
                    <h2>{harness.label}</h2> <CaretRight size={14} />
                  </summary>
                  <p className="quiet">Run this on {inSentence(computer?.name ?? "it")}, sign in, then look again.</p>
                  <CopyLine text={harness.hint ?? ""} />
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
      {admin && (
        <Line title="Another agent" help="Any program that takes a message and prints an answer, or speaks the Agent Client Protocol.">
          <Button onClick={() => setAdding(true)}>
            <Plus size={15} weight="bold" /> Add
          </Button>
        </Line>
      )}
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add an agent"
        foot={
          <Button
            look="main"
            disabled={!label.trim() || !command.trim()}
            onClick={async () => {
              await act("addHarness", { label, command: [...(acp ? ["acp:"] : []), ...splitCommand(command)] });
              setAdding(false);
              setLabel("");
              setCommand("");
            }}
          >
            Add
          </Button>
        }
      >
        <div className="stack">
          <TextField label="Name" autoFocus placeholder="Goose" value={label} onChange={(event) => setLabel(event.target.value)} />
          <TextField label="Command" className="input mono" placeholder={acp ? "goose acp" : "aider --yes --message {prompt}"} value={command} onChange={(event) => setCommand(event.target.value)} help={acp ? "The command that starts it as an ACP server." : "{prompt} is replaced with the message. Without it, the message goes to its input."} />
          <Field label="It speaks the Agent Client Protocol" help="Then it can ask questions and show each step. Many agents do.">
            {() => <Switch label="It speaks the Agent Client Protocol" checked={acp} onChange={setAcp} />}
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

const rank = (harness: Harness) => (harness.id === "practice" ? 3 : harness.available && harness.signedIn !== false ? 0 : harness.available ? 1 : 2);

// ------------------------------------------------------------------ github

function Github() {
  const login = useBoard((state) => state.github);
  if (!login) {
    return (
      <div className="settings-stack">
        <GithubConnect />
      </div>
    );
  }
  return (
    <div className="stack settings-stack">
      <Line title={`Connected as ${login}`} help="Pull requests and imported issues use this account. Your teammates connect their own.">
        <Button onClick={() => act("disconnectGithub", {}).then(() => toast("GitHub is disconnected."))}>Disconnect</Button>
      </Line>
    </div>
  );
}
