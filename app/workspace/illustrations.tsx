type Illustration = "agents" | "clear" | "claims" | "chat";

export function EmptyState(props: { kind: Illustration; title: string; body: string; compact?: boolean }) {
  return (
    <div className={props.compact ? "ws-empty ws-empty-compact" : "ws-empty"}>
      <Illustration kind={props.kind} />
      <h3>{props.title}</h3>
      <p>{props.body}</p>
    </div>
  );
}

function Illustration({ kind }: { kind: Illustration }) {
  if (kind === "agents") return <AgentsArt />;
  if (kind === "clear") return <ClearArt />;
  if (kind === "claims") return <ClaimsArt />;
  return <ChatArt />;
}

function AgentsArt() {
  return (
    <svg className="ws-illu" viewBox="0 0 240 160" aria-hidden="true">
      <rect x="18" y="28" width="150" height="104" rx="16" fill="var(--illu-sand)" />
      <rect x="36" y="46" width="92" height="64" rx="10" fill="var(--illu-sky)" />
      <rect x="48" y="58" width="68" height="8" rx="4" fill="var(--illu-paper)" />
      <rect x="48" y="74" width="44" height="8" rx="4" fill="var(--illu-mint)" />
      <circle cx="176" cy="48" r="22" fill="var(--illu-amber)" />
      <circle cx="168" cy="112" r="28" fill="var(--illu-coral)" />
      <path d="M158 108c6-14 22-14 28 0" fill="none" stroke="var(--illu-ink)" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="160" cy="100" r="2.5" fill="var(--illu-ink)" />
      <circle cx="174" cy="100" r="2.5" fill="var(--illu-ink)" />
      <rect x="78" y="118" width="46" height="8" rx="4" fill="var(--illu-cobalt)" />
    </svg>
  );
}

function ClearArt() {
  return (
    <svg className="ws-illu" viewBox="0 0 240 160" aria-hidden="true">
      <circle cx="58" cy="46" r="20" fill="var(--illu-amber)" />
      <path d="M28 118c28-36 48-36 70-8" fill="none" stroke="var(--illu-cobalt)" strokeWidth="8" strokeLinecap="round" />
      <path d="M118 78c22 28 42 36 78 18" fill="none" stroke="var(--illu-mint)" strokeWidth="8" strokeLinecap="round" />
      <rect x="132" y="36" width="72" height="72" rx="36" fill="var(--illu-mint)" />
      <path d="M154 72l12 12 22-24" fill="none" stroke="var(--illu-ink)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ClaimsArt() {
  return (
    <svg className="ws-illu" viewBox="0 0 240 160" aria-hidden="true">
      <path d="M28 62h52l12 14h108a12 12 0 0 1 12 12v40a12 12 0 0 1-12 12H40a12 12 0 0 1-12-12V74a12 12 0 0 1 0-12z" fill="var(--illu-amber)" />
      <path d="M28 78h184v50a12 12 0 0 1-12 12H40a12 12 0 0 1-12-12V78z" fill="var(--illu-sand)" />
      <rect x="96" y="28" width="56" height="70" rx="8" fill="var(--illu-paper)" stroke="var(--illu-ink)" strokeWidth="2" />
      <rect x="108" y="44" width="32" height="6" rx="3" fill="var(--illu-sky)" />
      <rect x="108" y="56" width="24" height="6" rx="3" fill="var(--illu-mint)" />
      <circle cx="176" cy="108" r="16" fill="var(--illu-cobalt)" />
      <path d="M176 100v8l6 4" fill="none" stroke="var(--illu-on-cobalt)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function ChatArt() {
  return (
    <svg className="ws-illu" viewBox="0 0 240 160" aria-hidden="true">
      <rect x="24" y="36" width="120" height="72" rx="18" fill="var(--illu-sky)" />
      <circle cx="58" cy="72" r="6" fill="var(--illu-cobalt)" />
      <circle cx="80" cy="72" r="6" fill="var(--illu-cobalt)" />
      <circle cx="102" cy="72" r="6" fill="var(--illu-cobalt)" />
      <rect x="96" y="68" width="116" height="64" rx="18" fill="var(--illu-coral)" />
      <path d="M118 92h72M118 108h48" stroke="var(--illu-ink)" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

