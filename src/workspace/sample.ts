import type { ChatItem, Project } from "./types";

const spec = `# relay-server spec

Realtime message relay for the web and mobile clients.

## Rate limits

Each API key may send 100 messages per 10 seconds.
Over the limit, the server closes the socket with code 4429.
The close frame carries Retry-After.
`;

const relayReadme = `# relay-server

Realtime message relay for the web and mobile clients.
The gateway accepts a WebSocket, checks the API key, and forwards the message.
\`SPEC.md\` has the rate-limit rules.
\`BRAND_GUIDE.md\` has the product name and the workspace tokens.

## What the gateway does

Every message takes the same path through the gateway.

- \`src/gateway/socket.ts\` accepts the connection and runs \`onMessage\`.
- \`src/gateway/auth.ts\` checks the API key before a message is accepted.
- \`src/gateway/ratelimit.ts\` keeps one in-memory token bucket per API key.
- \`src/webhooks/retry.ts\` sends a webhook again when the first delivery fails.
- \`src/metrics/otel.ts\` exports OpenTelemetry. \`src/metrics/legacy.ts\` is the previous path.
- \`src/config/load.ts\` loads typed config.
- The health check answers on its own endpoint, ahead of the socket path.

Past the limit, the server closes the socket with code \`4429\`.
The close frame carries \`Retry-After\`.
\`SPEC.md\` still allows 100 messages per 10 seconds.
\`T-14\` raises that to 120, kept in memory, for release 0.9.

## Release 0.9

The work now is to harden the gateway.
After that: load-test, drop \`/v1\` polling, and ship 0.9.

- \`T-11\` moved the server to Node 22. Theo's Claude Code did it on \`chore/node-22\`.
- \`T-10\` added the health check. Jonas's Codex owns it, and it is done.
- \`T-14\` rate-limits WebSocket clients. Mara's Claude Code 1 is on \`feat/rate-limit\`.
- \`T-19\` is the rate-limit fixtures. Mara's Claude Code 2 is on \`feat/rl-fixtures\`.
- \`T-22\` types the config loader. Mara's Codex is on \`feat/config-loader\`.
- \`T-12\` retries failed webhooks. Jonas's Codex is on \`fix/webhook-retry\`.
- \`T-15\` moves metrics to OpenTelemetry. Priya's Grok Build is on \`feat/otel-metrics\`.
- \`T-17\` documents the rate-limit headers once \`T-14\` is done.
- \`T-18\` load-tests 10k sockets once the limit, the fixtures, and webhook retry are done.
- \`T-16\` drops \`/v1\` polling once metrics and the config loader are done.
- \`T-20\` cuts release 0.9 once the docs, the load test, and the polling removal are done.

## In the workspace

Open \`relay-server\` from the project list.
The left rail lists Mara, Jonas, Priya, and Theo, and the harness each one is running.
Chat is Mara's thread with Claude Code 1 on \`T-14\`.
The steps in that thread are a token bucket in \`src/gateway/ratelimit.ts\`.
The check lives in \`onMessage\`.
The test-writer subagent owns \`test/ratelimit.test.ts\`.
An explorer subagent has already mapped the socket handlers.
Jonas's reviewer subagent is reading \`src/webhooks/retry.ts\`.

Mara's Claude Code 1 holds a strict lock on \`src/gateway/ratelimit.ts\`.
It also has a warning on \`src/gateway/socket.ts\`.
Jonas's Codex holds a strict lock on \`src/webhooks/retry.ts\` and a warning on that same file.
The shared \`socket.ts\` waits in the chat until someone takes it, leaves it, or locks it.
Claude Code 2 has a warning on \`test/fixtures/clients.ts\`.
The test-writer warning is on \`test/ratelimit.test.ts\`.
Mara's Codex holds a strict lock on \`src/config/load.ts\`.
Mara's Grok Build is idle on \`main\`. Its claim on \`src/gateway/auth.ts\` has expired.
Priya's Grok Build is idle on \`feat/otel-metrics\`.
The warning on \`src/metrics/otel.ts\` is still open.
The claim on \`src/metrics/legacy.ts\` has expired.
Theo's Claude Code is idle on \`chore/node-22\`. Its claim on \`package.json\` has expired.
The plan graph draws the tasks in four stages, from the finished upgrade to release 0.9.
The docs in the title bar are this file, \`SPEC.md\`, and \`BRAND_GUIDE.md\`.
`;

const mobileReadme = `# mobile-checkout

One-tap checkout for the mobile app, for the spring release.
The shopper pays from a single sheet and stays in the cart.
\`SPEC.md\` puts Apple Pay in the payment sheet.
\`BRAND_GUIDE.md\` is the shared token file.

## What checkout does

The cart totals the order.
The payment sheet takes the charge.
The address form checks the postcode before the order can be placed.

- \`src/pay/ApplePaySheet.tsx\` is the payment sheet. Apple Pay is the button inside it.
- \`src/pay/usePayment.ts\` starts and finishes a charge for that sheet.
- \`src/forms/Postcode.tsx\` and \`src/forms/validate.ts\` check the postcode as the shopper types.
- \`src/cart/totals.ts\` is the cart total. A delivery estimate will read from it.

## The spring release

The work now is to ship one-tap checkout.
After that: saved addresses and delivery estimates.

- \`M-06\`, the payment sheet, is done.
- \`M-07\` puts Apple Pay in that sheet. Jonas's Codex is on \`feat/apple-pay\`.
- \`M-08\` validates postcodes as you type. Priya's Grok Build is on \`fix/postcode\`.
- \`M-11\` refactors the cart totals. Priya's Claude Code is on \`refactor/cart\`.
- \`M-09\` remembers the last address once postcode validation is done.
- \`M-10\` puts a delivery estimate in the cart once the totals refactor is done.

## In the workspace

Open \`mobile-checkout\` from the project list.
Jonas and Priya are the people with agents running.
Jonas's Codex holds a strict lock on \`src/pay/ApplePaySheet.tsx\`.
It also has a warning on \`src/pay/usePayment.ts\`.
The ui-checker subagent is reading the sheet snapshots.
Priya's Grok Build has warnings on \`src/forms/Postcode.tsx\` and \`src/forms/validate.ts\`.
Priya's Claude Code holds a strict lock on \`src/cart/totals.ts\`.
Start an agent on the left, then take \`M-09\` or \`M-10\` from the plan.
The plan graph has three stages.
First the finished sheet, then the three tasks that need it, then the two that wait.
The docs in the title bar are this file, \`SPEC.md\`, and \`BRAND_GUIDE.md\`.
`;

const billingReadme = `# billing-dashboard

The invoice screen finance uses to close the month.
It lists every invoice.
It is growing a filter for the ones past their due date, plus an export.
This README is the only doc on the project.

## What the dashboard does

The screen is a list of invoices.
The overdue filter keeps the rows whose due date has passed.
Export is how a month-end close leaves the screen.

- The invoice list is the screen itself. It is already in place.
- \`src/invoices/filter.ts\` is the overdue filter. It reads the list and keeps the past-due rows.
- Export is the next surface. The branch reserved for it is \`feat/export\`.
- That export branch has no file claim yet.

## Month end

The work now is to close the invoice gaps before month end.
Next is the export, alongside the overdue filter already underway.

- \`B-02\`, the invoice list, is done. Theo's Codex owns it.
- \`B-03\`, the overdue filter, is in progress. Theo's Codex is on \`feat/overdue\`.
- Export has no task yet. Mara's Claude Code is idle on \`feat/export\` and holds no files.

## In the workspace

Open \`billing-dashboard\` from the project list.
Theo is the person with an active agent. His Codex has a warning on \`src/invoices/filter.ts\`.
Your Claude Code is on the repository and idle.
Select it and the chat is with that agent.
The plan graph has two stages: the finished list, then the filter that needs the list.
The docs in the title bar are this README only.
`;

const infraReadme = `# infra-terraform

Terraform for the environments the other repositories ship to.
\`relay-server\`, \`mobile-checkout\`, \`billing-dashboard\`, and \`docs-site\` are the applications.
This repository is where a change to those environments is written, reviewed, and applied.

## What it is for

- One repository holds the environment definitions, on \`main\`, apart from each application.
- A change here gives one of those applications a new environment.
- That covers the relay gateway, checkout, the billing dashboard, and the docs site.
- The plan for that work is still unset.
- An agent drafts tasks, and they show up in stages on the right.

## In the workspace

Open \`infra-terraform\` from the project list.
Priya has one Grok Build agent here. It is idle on \`main\` and holds no files.
Start an agent on the left. It can draft the first tasks.
The plan column has no stages until those tasks exist.
This README is the only doc in the title bar.
`;

const docsSiteReadme = `# docs-site

The published docs for the product.
Readers come here for the relay, the checkout, and the billing screens.
Each application keeps its own working notes.
This site is the copy written for people outside the team.

## What the site publishes

- From \`relay-server\`: the gateway, socket close code \`4429\`, and the \`Retry-After\` frame.
- Those relay rules sit in that repo's \`SPEC.md\` until this site publishes them.
- From \`mobile-checkout\`: one-tap checkout, and Apple Pay inside the payment sheet.
- From \`billing-dashboard\`: the invoice list and the overdue filter.
- That billing copy uses the billing project's README as its source.
- \`infra-terraform\` stays internal. Environment definitions stay off the public site.

## In the workspace

Open \`docs-site\` from the project list.
You are the only person on it, and no agent is running.
Start an agent on the left. It can draft the first tasks for the plan.
The plan is still unset, so the right column is waiting for those tasks.
This README is the only doc in the title bar. It is the starting note for the site.
`;

const brand = `# Brand

The product is called Crowd Controll. Use the workspace tokens, not a new palette.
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
      { path: "README.md", updatedAt: "Yesterday", updatedBy: "Mara", body: relayReadme },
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
      { path: "README.md", updatedAt: "Tuesday", updatedBy: "Priya", body: mobileReadme },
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
    docs: [{ path: "README.md", updatedAt: "Friday", updatedBy: "Theo", body: billingReadme }],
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
    docs: [{ path: "README.md", updatedAt: "Monday", updatedBy: "Priya", body: infraReadme }],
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
    docs: [{ path: "README.md", updatedAt: "Today", updatedBy: "Mara", body: docsSiteReadme }],
    chat: [],
    tasks: [],
    people: [{ id: "mara", name: "Mara Okafor", short: "Mara", initials: "MO", avatar: 1, isYou: true, agents: [] }],
  },
];

export function cloneProjects(): Project[] {
  return structuredClone(projects);
}
