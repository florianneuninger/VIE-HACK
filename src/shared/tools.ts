/** The tools an agent gets for the board. The server checks calls against this, and `src/runner/mcp.ts` offers them to the agent's program. */
import { z } from "zod";

const paths = z.array(z.string().min(1)).min(1);

export const TOOLS = {
  read_board: {
    about: "The project's tasks, the agents working on it, and the files each of them is changing.",
    input: z.object({}),
  },
  add_tasks: {
    about: "Put one or more tasks on the board for people and agents to pick up.",
    input: z.object({
      tasks: z
        .array(
          z.object({
            title: z.string().describe("One line, starts with a verb"),
            notes: z.string().optional().describe("What someone needs to know to do it. Markdown"),
            after: z.array(z.union([z.number(), z.string()])).optional().describe("Tasks that must be done first: a number like 12, or the exact title of an earlier task in this list"),
          }),
        )
        .min(1)
        .max(30),
    }),
  },
  update_task: {
    about: "Change a task's title or notes, or tick it off.",
    input: z.object({ number: z.number().int(), title: z.string().optional(), notes: z.string().optional(), done: z.boolean().optional() }),
  },
  claim_files: {
    about: "Tell the team which files you are about to change. Answers with who else is in them.",
    input: z.object({ paths }),
  },
  release_files: {
    about: "Give files back that you will not change after all.",
    input: z.object({ paths }),
  },
  message_agent: {
    about: "Send a message to another agent that is working right now. It reads it when its turn ends.",
    input: z.object({ to: z.string().describe("Its name"), text: z.string() }),
  },
  start_helper: {
    about: "Start another agent on a part of the work, in its own copy and on its own branch. Only when a person asked for it.",
    input: z.object({
      task: z.string().describe("Everything it needs to know. It does not see your conversation"),
      title: z.string().optional().describe("Short title for the board"),
      harness: z.string().optional().describe("Which program: claude, codex, antigravity… Same as yours when left out"),
    }),
  },
  ask_person: {
    about: "Ask the person you work for to decide something. End your turn after this: the answer comes as your next message.",
    input: z.object({
      question: z.string(),
      options: z.array(z.string()).max(6).optional().describe("Answers to pick from. They can always write their own"),
    }),
  },
} as const;

export type ToolName = keyof typeof TOOLS;
export type ToolInput<N extends ToolName> = z.infer<(typeof TOOLS)[N]["input"]>;
