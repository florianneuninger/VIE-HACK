"use client";
import { ArrowSquareOut, GithubLogo } from "@phosphor-icons/react";
import { useState } from "react";
import { act } from "./api";
import { Button, TextField } from "./parts";
import { toast, useBoard } from "./store";

const NEW_TOKEN = "https://github.com/settings/tokens/new?scopes=repo&description=Crowd%20Controll";

/** Connects GitHub: with one click when `gh` is signed in on your own computer, or with a token. */
export function GithubConnect() {
  const { computers, me, server } = useBoard();
  const [token, setToken] = useState("");
  const [byHand, setByHand] = useState(false);
  const own = Object.values(computers).find((computer) => computer.online && (computer.ownerId === me.id || (computer.isServer && server.local)));
  const hello = (login: string) => toast(`Connected as ${login}.`);

  if (own && !byHand) {
    return (
      <div className="stack">
        <p className="quiet">With GitHub connected you can pick repositories, turn issues into tasks and open pull requests from finished work.</p>
        <div className="row">
          <Button look="main" size="large" onClick={async () => hello((await act("githubFromComputer", { computerId: own.id })).login)}>
            <GithubLogo size={18} weight="fill" /> Use the login on {own.name}
          </Button>
          <Button look="bare" size="large" onClick={() => setByHand(true)}>
            Paste a token
          </Button>
        </div>
        <p className="field-help">
          This uses the <code>gh</code> program if you have it. Your login is stored encrypted, and only you act with it.
        </p>
      </div>
    );
  }
  const connect = async () => {
    hello((await act("connectGithub", { token })).login);
    setToken("");
  };
  return (
    <div className="settings-form">
      <p className="quiet">With GitHub connected you can pick repositories, turn issues into tasks and open pull requests from finished work.</p>
      <a className="btn btn-line" href={NEW_TOKEN} target="_blank" rel="noreferrer">
        Make a token on GitHub <ArrowSquareOut size={15} />
      </a>
      <TextField label="Token" type="password" autoComplete="off" placeholder="ghp_… or github_pat_…" value={token} onChange={(event) => setToken(event.target.value)} help="It needs access to code, issues and pull requests. It is stored encrypted, and only you act with it." />
      <Button look="main" disabled={!token.trim()} onClick={connect}>
        Connect
      </Button>
    </div>
  );
}
