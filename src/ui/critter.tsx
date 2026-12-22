/**
 * Every agent has a face. It is drawn from its name, so Wren always looks like Wren,
 * and it shows how the agent is doing: eyes move while it works, and an orange arm goes up
 * when it needs a person.
 */
import type { CSSProperties } from "react";
import { seedOf } from "../shared/names";
import type { Mood } from "./look";

/** As many as FACE_COLOURS says. */
const PALETTE = [
  { tile: "#bccbdb", body: "#2d4660" },
  { tile: "#d8d2c2", body: "#6a5733" },
  { tile: "#c1cfc5", body: "#2f5340" },
  { tile: "#cddfe0", body: "#1e4a55" },
  { tile: "#d3d1bc", body: "#4a472f" },
  { tile: "#e0cdc7", body: "#743f37" },
  { tile: "#d2cbdc", body: "#4d4168" },
] as const;

const BODIES = [
  { path: "M12 39V25a12 12 0 0 1 24 0v14a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2z", top: 13, eyes: 25, side: 36, width: 12 },
  { path: "M7 38v-7a10 10 0 0 1 10-10h14a10 10 0 0 1 10 10v7a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z", top: 21, eyes: 30, side: 41, width: 15 },
  { path: "M14 38V19a10 10 0 0 1 20 0v19a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z", top: 9, eyes: 21, side: 34, width: 10 },
  { path: "M24 14a14 14 0 0 1 14 14c0 8-5 13-14 13s-14-5-14-13a14 14 0 0 1 14-14z", top: 14, eyes: 26, side: 38, width: 13 },
  { path: "M24 12c3.2 0 4.8 1.7 6 4.4l8 18.6c1.5 3.6 0 6-3.4 6H13.4C10 41 8.5 38.6 10 35l8-18.6c1.2-2.7 2.8-4.4 6-4.4z", top: 12, eyes: 27, side: 35, width: 9 },
  { path: "M17 16h14a6 6 0 0 1 6 6v16a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V22a6 6 0 0 1 6-6z", top: 16, eyes: 26, side: 37, width: 12 },
  { path: "M10.5 34a7 7 0 0 1 3-12.6 10.8 10.8 0 0 1 21 0 7 7 0 0 1 3 12.6V38a3 3 0 0 1-3 3h-21a3 3 0 0 1-3-3z", top: 13, eyes: 26, side: 38, width: 12 },
] as const;

function faceOf(name: string) {
  let seed = seedOf(name);
  const pick = (many: number) => {
    const value = seed % many;
    seed = Math.floor(seed / many) + 7919 * (value + 1);
    return value;
  };
  return { colour: PALETTE[pick(PALETTE.length)]!, body: BODIES[pick(BODIES.length)]!, topper: pick(7), look: pick(3), pattern: pick(4) };
}

export function Critter({ name, mood = "sleeping", size = 32, tile = true, title }: { name: string; mood?: Mood; size?: number; tile?: boolean; title?: string }) {
  const { colour, body, topper, look, pattern } = faceOf(name);
  const { top, eyes, width } = body;
  const gap = look === 2 ? 0 : width > 11 ? 5.5 : 4.5;
  const at = gap === 0 ? [24] : [24 - gap, 24 + gap];
  const white = look === 2 ? 5.6 : look === 1 ? 3.9 : 3.3;
  const wide = Math.min(width - 3, 8);
  const shut = mood === "sleeping" || mood === "ready" || mood === "done";

  return (
    <svg className="critter" data-mood={mood} width={size} height={size} viewBox="0 0 48 48" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ "--tile": colour.tile, "--body": colour.body } as CSSProperties}>
      {tile && <rect className="critter-tile" width="48" height="48" rx="12" />}
      <g className="critter-body" stroke="none">
        {mood === "asking" && (
          <g className="critter-arm">
            <path d={`M${body.side - 3} ${eyes + 7}C${body.side + 5} ${eyes + 3} ${body.side + 3} ${eyes - 6} ${body.side + 3} ${eyes - 12}`} fill="none" stroke="var(--signal)" strokeWidth="4.2" strokeLinecap="round" />
            <circle cx={body.side + 3} cy={eyes - 13} r="4" fill="var(--signal)" />
          </g>
        )}
        <rect x="16" y="38" width="5.5" height="6" rx="2.4" />
        <rect x="26.5" y="38" width="5.5" height="6" rx="2.4" />
        {topper === 0 && [24 - wide, 24 + wide].map((x) => <circle key={x} cx={x} cy={top + 2} r="4.2" />)}
        {topper === 1 && [-1, 1].map((side) => <path key={side} d={`M${24 + side * (wide - 4)} ${top + 3}l${side * 2.5} -8 ${side * 5} 9z`} strokeLinejoin="round" stroke="var(--face)" strokeWidth="1.5" />)}
        {topper === 2 && (
          <>
            <path d={`M24 ${top + 2}v-6`} stroke="var(--face)" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="24" cy={top - 5} r="2.6" />
          </>
        )}
        {topper === 3 &&
          [-1, 1].map((side) => (
            <g key={side}>
              <path d={`M${24 + side * 4} ${top + 3}q${side} -5 ${side * 4} -6`} fill="none" stroke="var(--face)" strokeWidth="2" strokeLinecap="round" />
              <circle cx={24 + side * 8.5} cy={top - 3.5} r="2" />
            </g>
          ))}
        {topper === 4 && <path d={`M20 ${top + 2}l1 -5M24 ${top + 1}v-6M28 ${top + 2}l-1 -5`} stroke="var(--face)" strokeWidth="2.2" strokeLinecap="round" />}
        {topper === 5 && <path d={`M24 ${top + 1}c-1 -4 1 -8 6 -8 0 5 -2 8 -6 8z`} />}
        <path d={body.path} />
        {pattern === 1 && <path d={`M${24 - width + 3} 36h${2 * width - 6}`} stroke="var(--back)" strokeWidth="2" strokeLinecap="round" opacity=".45" />}
        {pattern === 2 && [20, 24, 28].map((x, index) => <circle key={x} cx={x} cy={index === 1 ? 37 : 35} r="1.1" fill="var(--back)" opacity=".55" />)}
        <g className="critter-eyes">
          {mood === "failed"
            ? at.map((x) => <path key={x} d={`M${x - 2} ${eyes - 2}l4 4m0 -4l-4 4`} stroke="#fff" strokeWidth="1.9" strokeLinecap="round" />)
            : shut
              ? at.map((x) => (
                  <path
                    key={x}
                    d={mood === "sleeping" ? `M${x - 2.6} ${eyes}q2.6 2.2 5.2 0` : `M${x - 2.8} ${eyes + 1}q2.8 -4 5.6 0`}
                    fill="none"
                    stroke="#fff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                ))
              : at.map((x) => (
                  <g key={x}>
                    <circle cx={x} cy={eyes} r={white} fill="#fff" />
                    <circle className="critter-pupil" cx={x} cy={eyes + (mood === "asking" ? -0.6 : 0.3)} r={white * 0.5} fill="#1a1c21" />
                  </g>
                ))}
        </g>
      </g>
    </svg>
  );
}

/** A crowd, and one of them has something to say. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="logo">
      {[6, 12, 18].map((x) => (
        <g key={x} fill="currentColor">
          {x !== 12 && <circle cx={x} cy="8.5" r="2.3" />}
          <circle cx={x} cy="14.2" r="2.3" />
          <circle cx={x} cy="19.9" r="2.3" />
        </g>
      ))}
      <circle cx="12" cy="4" r="2.7" fill="var(--signal)" />
    </svg>
  );
}
