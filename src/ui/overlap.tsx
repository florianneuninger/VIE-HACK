"use client";
import { useState } from "react";
import { act } from "./api";
import { Critter } from "./critter";
import { listOf, moodOf, type Clash } from "./look";
import { Button, Tip } from "./parts";
import { useBoard } from "./store";

const SHOWN = 3;

/** Agents that changed the same files. Someone picks who gets them. */
export function ClashCard({ clash }: { clash: Clash }) {
  const agents = useBoard((state) => state.agents);
  const people = useBoard((state) => state.people);
  const me = useBoard((state) => state.me);
  const [oneByOne, setOneByOne] = useState(false);
  const rows = clash.agentIds.map((id) => agents[id]).filter((agent) => agent !== undefined);
  if (rows.length < 2) return null;
  const mayDecide = me.role === "owner" || me.role === "admin" || (me.role === "member" && rows.some((agent) => agent.ownerId === me.id));
  const { paths } = clash;
  const many = paths.length > 1;
  const together = rows.length > 2 ? "all" : "both";
  const settle = (keep: string, some = paths) => act("settle", { projectId: clash.projectId, paths: some, keep });
  const choices = (some: string[], size?: "small") => (
    <div className="ask-options">
      {rows.map((agent) => (
        <Button key={agent.id} size={size} onClick={() => settle(agent.id, some)}>
          {agent.name} keeps {some.length > 1 ? "them" : "it"}
        </Button>
      ))}
      <Tip text="Fine when they work on different parts of a file">
        <Button look="bare" size={size} onClick={() => settle("all", some)}>
          {together === "all" ? "Let them all" : "Let them both"}
        </Button>
      </Tip>
      {many && !oneByOne && (
        <Button look="bare" size={size} onClick={() => setOneByOne(true)}>
          Decide one by one
        </Button>
      )}
    </div>
  );
  return (
    <div className="turn">
      <div className="turn-faces">
        {rows.slice(0, 3).map((agent) => (
          <Critter key={agent.id} name={agent.name} mood={moodOf(agent)} size={36} />
        ))}
      </div>
      <div className="turn-text">
        <h2>
          {listOf(rows.map((agent) => agent.name))} are {together} changing {many ? `${paths.length} files` : <code>{paths[0]}</code>}
        </h2>
        {oneByOne && many ? (
          <ul className="clash-files">
            {paths.map((path) => (
              <li key={path}>
                <code className="cut">{path}</code>
                {choices([path], "small")}
              </li>
            ))}
          </ul>
        ) : (
          <>
            {many && (
              <p className="clash-paths">
                {paths.slice(0, SHOWN).map((path) => (
                  <code key={path}>{path}</code>
                ))}
                {paths.length > SHOWN && <span className="quiet">and {paths.length - SHOWN} more</span>}
              </p>
            )}
            {mayDecide ? (
              <>
                <p className="quiet">
                  Give {many ? "them" : "the file"} to one agent, and the {rows.length > 2 ? "others undo" : "other undoes"} that part. Or let it be and sort it out when merging.
                </p>
                {choices(paths)}
              </>
            ) : (
              <p className="quiet">{listOf([...new Set(rows.map((agent) => people[agent.ownerId]?.name ?? "someone"))])} can decide who keeps {many ? "them" : "it"}.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
