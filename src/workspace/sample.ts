import type { ChatItem, Project } from "./types";

const spec = `# relay-server spec

Realtime message relay for the web and mobile clients.

## Rate limits

Each API key may send 100 messages per 10 seconds.
Over the limit, the server closes the socket with code 4429.
The close frame carries Retry-After.
`;

const readme = `# relay-server

Realtime message relay. See SPEC.md for the rate-limit rules.
`;

const brand = `# Brand

Product name is not decided. Use the workspace tokens, not a new palette.
`;

const relayChat: ChatItem[] = [
  {
    type: "user",
    at: "13:48",
    text: "Take T-14. A token bucket per API key, 120 messages per 10 seconds, in memory for now. Over the limit, close with 4429 and send Retry-After.",
  },
  {
    type: "agent",
    at: "13:49",
    agentId: "cc1",
    blocks: [
      {
        kind: "text",
        markdown:
          "On it. Here is the plan:\n\n1. Add a token bucket in `src/gateway/ratelimit.ts`\n2. Check it in the `onMessage` handler in `socket.ts`\n3. Give the tests to a subagent while I wire it up",
      },
      {
        kind: "activity",
        rows: [
          { icon: "lock", text: "Claimed src/gateway/ratelimit.ts with a strict lock", meta: "13:49" },
          { icon: "subagent", text: "Started subagent test-writer on test/ratelimit.test.ts", meta: "13:50" },
          { icon: "edit", text: "Edited src/gateway/ratelimit.ts", meta: "+84 −0" },
        ],
      },
    ],
  },
  {
    type: "agent",
    at: "14:09",
    agentId: "cc1",
    blocks: [
      {
        kind: "conflict",
        text: "Jonas’s Codex agent also claimed src/gateway/socket.ts. I stopped before editing it. Settle the file and I’ll carry on.",
      },
    ],
  },
];

export const projects: Project[] = [
  {
    id: "relay",
    name: "relay-server",
    path: "~/code/relay-server",
    now: "Harden the gateway for the 0.9 release.",
    next: "Load-test, drop /v1 polling, ship 0.9.",
    docs: [
      { path: "README.md", updatedAt: "Yesterday", updatedBy: "Mara", body: readme },
      { path: "SPEC.md", updatedAt: "11:20", updatedBy: "Jonas", body: spec },
      { path: "BRAND_GUIDE.md", updatedAt: "Monday", updatedBy: "Priya", body: brand },
    ],
    chat: relayChat,
    tasks: [
      { id: "T-11", title: "Upgrade to Node 22", status: "done", ownerAgentId: "cc-theo", needs: [] },
      { id: "T-10", title: "Health check endpoint", status: "done", ownerAgentId: "cx-jonas", needs: [] },
      { id: "T-14", title: "Rate-limit WebSocket clients", status: "in_progress", ownerAgentId: "cc1", needs: ["T-10"] },
      { id: "T-19", title: "Rate-limit test fixtures", status: "in_progress", ownerAgentId: "cc2", needs: ["T-10"] },
      { id: "T-22", title: "Typed config loader", status: "in_progress", ownerAgentId: "cx-mara", needs: ["T-11"] },
      { id: "T-12", title: "Retry failed webhooks", status: "in_progress", ownerAgentId: "cx-jonas", needs: ["T-10"] },
      { id: "T-15", title: "Metrics on OpenTelemetry", status: "in_progress", ownerAgentId: "gb-priya", needs: ["T-11"] },
      { id: "T-17", title: "Document rate-limit headers", status: "waiting", ownerAgentId: "cc1", needs: ["T-14"] },
      { id: "T-18", title: "Load-test 10k sockets", status: "waiting", needs: ["T-14", "T-19", "T-12"] },
      { id: "T-16", title: "Drop /v1 polling", status: "waiting", needs: ["T-15", "T-22"] },
      { id: "T-20", title: "Release 0.9", status: "waiting", ownerAgentId: "cx-jonas", needs: ["T-17", "T-18", "T-16"] },
    ],
    people: [
      {
        id: "mara",
        name: "Mara Okafor",
        short: "Mara",
        initials: "MO",
        avatar: 1,
        isYou: true,
        agents: [
          {
            id: "cc1",
            harness: "Claude Code",
            label: "Claude Code 1",
            status: "active",
            branch: "feat/rate-limit",
            taskId: "T-14",
            subagents: [
              { name: "test-writer", status: "running", note: "ratelimit.test.ts" },
              { name: "explorer", status: "done", note: "mapped socket handlers" },
            ],
            claims: [
              { path: "src/gateway/ratelimit.ts", kind: "lock", since: "13:49" },
              { path: "src/gateway/socket.ts", kind: "warning", since: "14:02" },
              { path: "test/ratelimit.test.ts", kind: "warning", since: "13:50", viaSubagent: "test-writer" },
            ],
          },
          {
            id: "cc2",
            harness: "Claude Code",
            label: "Claude Code 2",
            status: "active",
            branch: "feat/rl-fixtures",
            taskId: "T-19",
            subagents: [],
            claims: [{ path: "test/fixtures/clients.ts", kind: "warning", since: "13:40" }],
          },
          {
            id: "cx-mara",
            harness: "Codex",
            label: "Codex",
            status: "active",
            branch: "feat/config-loader",
            taskId: "T-22",
            subagents: [],
            claims: [{ path: "src/config/load.ts", kind: "lock", since: "12:10" }],
          },
          {
            id: "gb-mara",
            harness: "Grok Build",
            label: "Grok Build",
            status: "idle",
            idleLabel: "Idle · 40 min",
            branch: "main",
            subagents: [],
            claims: [{ path: "src/gateway/auth.ts", kind: "expired", since: "09:00" }],
          },
        ],
      },
      {
        id: "jonas",
        name: "Jonas Weber",
        short: "Jonas",
        initials: "JW",
        avatar: 2,
        isYou: false,
        agents: [
          {
            id: "cx-jonas",
            harness: "Codex",
            label: "Codex",
            status: "active",
            branch: "fix/webhook-retry",
            taskId: "T-12",
            subagents: [{ name: "reviewer", status: "running", note: "reading retry.ts" }],
            claims: [
              { path: "src/webhooks/retry.ts", kind: "lock", since: "11:05" },
              { path: "src/gateway/socket.ts", kind: "warning", since: "14:09" },
            ],
          },
        ],
      },
      {
        id: "priya",
        name: "Priya Raman",
        short: "Priya",
        initials: "PR",
        avatar: 3,
        isYou: false,
        agents: [
          {
            id: "gb-priya",
            harness: "Grok Build",
            label: "Grok Build",
            status: "idle",
            idleLabel: "Idle · 25 min",
            branch: "feat/otel-metrics",
            taskId: "T-15",
            subagents: [],
            claims: [
              { path: "src/metrics/otel.ts", kind: "warning", since: "10:12" },
              { path: "src/metrics/legacy.ts", kind: "expired", since: "08:00" },
            ],
          },
        ],
      },
      {
        id: "theo",
        name: "Theo Laurent",
        short: "Theo",
        initials: "TL",
        avatar: 4,
        isYou: false,
        agents: [
          {
            id: "cc-theo",
            harness: "Claude Code",
            label: "Claude Code",
            status: "idle",
            idleLabel: "Idle · 2 h",
            branch: "chore/node-22",
            subagents: [],
            claims: [{ path: "package.json", kind: "expired", since: "08:30" }],
          },
        ],
      },
    ],
  },
  {
    id: "mobile",
    name: "mobile-checkout",
    path: "~/code/mobile-checkout",
    now: "Ship one-tap checkout for the spring release.",
    next: "Saved addresses and delivery estimates.",
    docs: [
      { path: "README.md", updatedAt: "Tuesday", updatedBy: "Priya", body: "# mobile-checkout\n\nOne-tap checkout.\n" },
      { path: "SPEC.md", updatedAt: "Tuesday", updatedBy: "Jonas", body: "# Checkout spec\n\nApple Pay lives in the payment sheet.\n" },
      { path: "BRAND_GUIDE.md", updatedAt: "Monday", updatedBy: "Priya", body: brand },
    ],
    chat: [],
    tasks: [
      { id: "M-06", title: "Payment sheet", status: "done", ownerAgentId: "cx-jonas-m", needs: [] },
      { id: "M-07", title: "Apple Pay in the payment sheet", status: "in_progress", ownerAgentId: "cx-jonas-m", needs: ["M-06"] },
      { id: "M-08", title: "Validate postcodes as you type", status: "in_progress", ownerAgentId: "gb-priya-m", needs: ["M-06"] },
      { id: "M-11", title: "Refactor cart totals", status: "in_progress", ownerAgentId: "cc-priya-m", needs: ["M-06"] },
      { id: "M-09", title: "Remember the last address", status: "waiting", needs: ["M-08"] },
      { id: "M-10", title: "Delivery estimate in the cart", status: "waiting", needs: ["M-11"] },
    ],
    people: [
      { id: "mara", name: "Mara Okafor", short: "Mara", initials: "MO", avatar: 1, isYou: true, agents: [] },
      {
        id: "jonas",
        name: "Jonas Weber",
        short: "Jonas",
        initials: "JW",
        avatar: 2,
        isYou: false,
        agents: [
          {
            id: "cx-jonas-m",
            harness: "Codex",
            label: "Codex",
            status: "active",
            branch: "feat/apple-pay",
            taskId: "M-07",
            subagents: [{ name: "ui-checker", status: "running", note: "sheet snapshots" }],
            claims: [
              { path: "src/pay/ApplePaySheet.tsx", kind: "lock", since: "09:20" },
              { path: "src/pay/usePayment.ts", kind: "warning", since: "09:40" },
            ],
          },
        ],
      },
      {
        id: "priya",
        name: "Priya Raman",
        short: "Priya",
        initials: "PR",
        avatar: 3,
        isYou: false,
        agents: [
          {
            id: "gb-priya-m",
            harness: "Grok Build",
            label: "Grok Build",
            status: "active",
            branch: "fix/postcode",
            taskId: "M-08",
            subagents: [],
            claims: [
              { path: "src/forms/Postcode.tsx", kind: "warning", since: "10:00" },
              { path: "src/forms/validate.ts", kind: "warning", since: "10:05" },
            ],
          },
          {
            id: "cc-priya-m",
            harness: "Claude Code",
            label: "Claude Code",
            status: "active",
            branch: "refactor/cart",
            taskId: "M-11",
            subagents: [],
            claims: [{ path: "src/cart/totals.ts", kind: "lock", since: "11:15" }],
          },
        ],
      },
    ],
  },
  {
    id: "billing",
    name: "billing-dashboard",
    path: "~/code/billing-dashboard",
    now: "Close the invoice gaps before month end.",
    next: "Export and the overdue filter.",
    docs: [{ path: "README.md", updatedAt: "Friday", updatedBy: "Theo", body: "# billing-dashboard\n" }],
    chat: [],
    tasks: [
      { id: "B-02", title: "Invoice list", status: "done", ownerAgentId: "cx-theo-b", needs: [] },
      { id: "B-03", title: "Overdue filter", status: "in_progress", ownerAgentId: "cx-theo-b", needs: ["B-02"] },
    ],
    people: [
      {
        id: "theo",
        name: "Theo Laurent",
        short: "Theo",
        initials: "TL",
        avatar: 4,
        isYou: false,
        agents: [
          {
            id: "cx-theo-b",
            harness: "Codex",
            label: "Codex",
            status: "active",
            branch: "feat/overdue",
            taskId: "B-03",
            subagents: [],
            claims: [{ path: "src/invoices/filter.ts", kind: "warning", since: "15:00" }],
          },
        ],
      },
      {
        id: "mara",
        name: "Mara Okafor",
        short: "Mara",
        initials: "MO",
        avatar: 1,
        isYou: true,
        agents: [
          {
            id: "cc-mara-b",
            harness: "Claude Code",
            label: "Claude Code",
            status: "idle",
            idleLabel: "Idle · 3 h",
            branch: "feat/export",
            subagents: [],
            claims: [],
          },
        ],
      },
    ],
  },
  {
    id: "infra",
    name: "infra-terraform",
    path: "~/code/infra-terraform",
    now: "Not set yet",
    next: "Not set yet",
    docs: [{ path: "README.md", updatedAt: "Monday", updatedBy: "Priya", body: "# infra\n" }],
    chat: [],
    tasks: [],
    people: [
      { id: "mara", name: "Mara Okafor", short: "Mara", initials: "MO", avatar: 1, isYou: true, agents: [] },
      {
        id: "priya",
        name: "Priya Raman",
        short: "Priya",
        initials: "PR",
        avatar: 3,
        isYou: false,
        agents: [
          {
            id: "gb-priya-i",
            harness: "Grok Build",
            label: "Grok Build",
            status: "idle",
            idleLabel: "Idle · 1 d",
            branch: "main",
            subagents: [],
            claims: [],
          },
        ],
      },
    ],
  },
  {
    id: "docs",
    name: "docs-site",
    path: "~/code/docs-site",
    now: "Not set yet",
    next: "Not set yet",
    docs: [{ path: "README.md", updatedAt: "—", updatedBy: "—", body: "# docs-site\n\nNothing here yet.\n" }],
    chat: [],
    tasks: [],
    people: [{ id: "mara", name: "Mara Okafor", short: "Mara", initials: "MO", avatar: 1, isYou: true, agents: [] }],
  },
];

export function cloneProjects(): Project[] {
  return structuredClone(projects);
}
