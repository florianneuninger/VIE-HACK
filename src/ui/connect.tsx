"use client";
import { Desktop } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { act } from "./api";
import { desktop } from "./desktop";
import { Button, CopyLine, Dialog } from "./parts";
import { toast, useBoard } from "./store";

/** A code is good for 15 minutes. Someone may take longer than that to find the right terminal. */
const RENEW = 14 * 60 * 1000;

/** What to do on the computer that should run agents. The desktop app needs only a click. */
export function ConnectSteps() {
  const [code, setCode] = useState<string | null>(null);
  const app = desktop();
  useEffect(() => {
    if (app) return;
    let gone = false;
    const get = () => act("linkCode", {}).then((made) => !gone && setCode(made.code), () => {});
    // A mount that is thrown away right after must not use one up.
    const first = setTimeout(get, 0);
    const again = setInterval(get, RENEW);
    return () => {
      gone = true;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [app]);

  if (app) {
    return (
      <Button look="main" onClick={async () => (await app.connect((await act("linkCode", {})).code)) && toast("This computer is connected.")}>
        <Desktop size={17} /> Connect this computer
      </Button>
    );
  }
  const { origin } = location;
  return (
    <div className="stack">
      <p>Open a terminal on the computer that has your coding agents, and paste this:</p>
      {/Windows/.test(navigator.userAgent) && (
        <p className="field-help">
          On Windows, use a WSL terminal: type <code>wsl</code> first. Your agents and Node.js have to be installed in there.
        </p>
      )}
      <CopyLine text={code ? `curl -fsSL ${origin}/crowd.mjs -o crowd.mjs && node crowd.mjs connect ${origin} ${code}` : "…"} />
      <p className="quiet row" role="status">
        <span className="spinner" /> Waiting for it to connect.
      </p>
      <p className="field-help">
        It needs Node.js 22.13 or newer, and stays connected while that terminal is open. To connect again later, run <code>node crowd.mjs connect</code>.
      </p>
    </div>
  );
}

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const { computers, me } = useBoard();
  const mine = Object.values(computers).filter((computer) => computer.ownerId === me.id && computer.online);
  const [before] = useState(() => mine.map((computer) => computer.id));
  const fresh = mine.find((computer) => !before.includes(computer.id));
  return (
    <Dialog open onClose={onClose} title={fresh ? `${fresh.name} is connected` : "Connect a computer"} width={620}>
      {fresh ? (
        <div className="stack">
          <p className="quiet">You can pick it when you start an agent.</p>
          <Button look="main" onClick={onClose}>
            Good
          </Button>
        </div>
      ) : (
        <ConnectSteps />
      )}
    </Dialog>
  );
}
