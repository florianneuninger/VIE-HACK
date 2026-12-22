# Imploa AI – Brand Guide (CI/CD) für VIE HACK

Ablage in diesem Repository:

| Datei im Repo | Inhalt |
|---|---|
| `public/brand/imploa-logo.svg` | Wortmarke, ohne C2PA-Metadaten |
| `public/brand/imploa-icon.svg` | Signet, ohne C2PA-Metadaten |
| `brand/imploa-tokens.css` | CSS-Custom-Properties |
| `brand/tailwind-v4-theme.css` | Tailwind v4 `@theme` |
| `brand/tailwind-v3.config.js` | Tailwind v3 Referenz, nicht das aktive Setup |
| `app/styles/base.css` | die Tokens von Crowd Controll. Farben gehen auf diese Palette zurück, Schrift und Dark Mode sind eigen |

Die Werte unten sind unverändert aus der Website extrahiert. Pfade in Abschnitt 4 zeigen die ursprüngliche Extraktion, nicht die Repo-Ablage.

Quelle: `https://imploa.ai/` (HTML + einziges Stylesheet `/_next/static/chunks/3qb_7fq9cd27z.css`), abgerufen am 18.12.2026.
Alle Werte unten stammen direkt aus diesem CSS/HTML bzw. den Logo-SVGs. Es gibt keine geschätzten Farben.
Stack der Website: Next.js + Tailwind CSS v4, Font via `next/font` (`instrument_sans_…__variable`).

Look in einem Satz: **hell, ruhig, fast monochrom** – hellgrauer Canvas, fast schwarzer Text, schwarze Pill-Buttons, gedämpfte Pastell-/Erdtöne nur als Flächenfarben für Kacheln, **keine Schatten**, feine 1px-Linien.

---

## 1. Farbpalette

### Basis-Tokens (Original-Namen aus `:root`)

| Token | Hex | Rolle / Einsatzzweck |
|---|---|---|
| `--canvas` | `#f4f4f5` | Seitenhintergrund (`body`, Header, Footer) |
| `--surface` | `#ffffff` | Karten, Input-Felder, sekundärer Button „Produkt ansehen“ |
| `--surface-muted` | `#eaeaec` | dezente Flächen, Hover-Hintergrund, Badges („We're hiring“) |
| `--ink` | `#1a1c21` | Primärtext, Logo-Farbe, dunkle Sektionen/CTA-Banner |
| `--ink-muted` | `#565b60` | Sekundärtext, Nav-Links, Fließtext unter Headlines |
| `--ink-subtle` | `#6a6f74` | Captions, Footer-Kleingedrucktes |
| `--border` | `#1a1c211a` | Standard-Border/Trennlinien = Ink @ 10 % (Alpha `1a` = 26/255 ≈ 10,2 %) |
| `--border-strong` | `#1a1c2138` | stärkere Border (Outline-Buttons, Inputs) = Ink @ 22 % (Alpha `38` = 56/255 ≈ 22 %) |
| `--accent` | `var(--ink)` = `#1a1c21` | Akzent = Ink → **monochrom**, kein bunter Akzent |
| `--accent-ink` | `#ffffff` | Text auf Akzent (Primary Button) |
| `--inverse` | `#1a1c21` | dunkle Fläche (CTA-Banner) |
| `--inverse-ink` | `#f4f4f5` | Text auf dunkler Fläche |

Opake Entsprechungen der transparenten Borders (berechnet, nur zur Orientierung):
- `--border` auf Canvas ≈ `#dededf`, auf Weiß ≈ `#e8e8e8`
- `--border-strong` auf Canvas ≈ `#c4c5c6`, auf Weiß ≈ `#cdcdce`

Weitere Transparenz-Abstufungen im CSS (via `color-mix(in oklab, …)`): `bg-ink/4`, `bg-ink/5`, `bg-ink/10`, `bg-ink/15`, `bg-ink/40` (runde Icon-Buttons, Hover), `from-ink/60` (Gradient-Overlays auf Bildern), `text-ink/80`, auf dunklen Flächen `bg-inverse-ink/15…/50`, `text-inverse-ink/70`, `text-inverse-ink/80`. Hover Primary Button: `hover:bg-accent/90`.

### Kachel-/Akzentfarben (gedämpft, für Flächen & Status)

| Token | Hex | Verwendung auf der Website |
|---|---|---|
| `--tile-petrol` | `#1e4a55` | dunkle Kachel (Schritt 3), Punkt im Hero-Pill (auf Sky/Mist) – **kräftigste Buntfarbe** |
| `--tile-olive` | `#3f3d33` | Punkt im Hero-Pill (auf Sand) |
| `--tile-graphite` | `#2b2d31` | dunkle Kacheln (Case Studies), Punkt im Hero-Pill (auf Sage) |
| `--tile-sky` | `#bccbdb` | helle Kachel, Hero-Pill „Hidden Champions“ |
| `--tile-sand` | `#d6d1c4` | helle Kachel, Hero-Pill „Familienunternehmen“ |
| `--tile-sage` | `#c3cdc6` | helle Kachel (Schritt 1), Hero-Pill „Mittelständler“ |
| `--tile-mist` | `#dfe4e3` | Hero-Pill „Konzerne“ |
| `--tile-ink-light` | `var(--inverse-ink)` = `#f4f4f5` | Text auf dunklen Kacheln (Petrol, Graphite) |
| `--tile-ink-dark` | `var(--ink)` = `#1a1c21` | Text auf hellen Kacheln (Sky, Sand, Sage, Mist) |

Vorschlag für die Agent-Übersicht (abgeleitet aus obigen Tokens, keine neuen Farben): Status „aktiv“ = Petrol `#1e4a55` auf Sky `#bccbdb`; „wartet/idle“ = Ink `#1a1c21` auf Sand `#d6d1c4`; „fertig“ = Graphite `#2b2d31` auf Sage `#c3cdc6`; neutrale Badges = `#eaeaec`.

---

## 2. Typografie

- **Schrift:** `Instrument Sans` (einzige Schrift, für Headlines und Body). Geladen per `next/font` als variable Font (Achse 400–700).
- `@font-face` deklariert die Gewichte **400, 500, 700**; Fallback: `"Instrument Sans Fallback"` = Arial mit `size-adjust: 102.74%`.
- Stack: `var(--font-instrument-sans), ui-sans-serif, system-ui, sans-serif`
- Google Fonts (für unser Projekt): `https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&display=swap`
- Body: 16px, line-height 1.55, weight 400, `antialiased`.
- Gewichte im Einsatz: 400 (Body), **500 (alle Headlines außer Hero, Buttons, Labels)**, **700 (nur Hero-Headline)**.

| Stil | Mobile | Desktop (≥ 64rem) | Weight | Line-height | Letter-spacing |
|---|---|---|---|---|---|
| `text-hero` (H1) | 38px | `clamp(2.75rem, 6vw, 5.25rem)` (ab 48rem) | 700 | 1.0 | -0.03em |
| `text-display` | 36px | 56px | 500 | 1.1 | -0.04em |
| `text-h2` | 28px | 40px | 500 | 1.1 | -0.03em |
| `text-tile-title` | 20px | 20px | 500 | 1.2 | -0.02em |
| `text-h3` | 18px | 20px | 500 | 1.2 | -0.02em |
| `text-h4` | 16px | 18px | 500 | 1.3 | -0.01em |
| `text-body-lg` | 16px | 18px | 400 | 1.5 | – |
| `text-body` | 16px | 16px | 400 | 1.55 | – |
| `text-small` (Buttons, Nav) | 14px | 14px | 400/500 | 1.5 | – |
| `text-caption` | 12px | 12px | 400 | 1.4 | – |

Merkmal: große Headlines mit **negativem Letter-Spacing** (-0.03 bis -0.04em) und enger Zeilenhöhe.

---

## 3. UI-Stil

- **Modus:** nur Light Mode. Es gibt kein Dark-Theme und keine `dark:`-Klassen (die einzige `prefers-color-scheme: dark`-Regel gehört zur Next.js-Fehlerseite).
- **Radien:** `--radius-sm: 8px`, `--radius-md: 12px`, `--radius-lg: 16px`, `--radius-pill: 999px`. Pills sind das häufigste Element (42× auf der Startseite): Buttons, Badges, Hero-Kicker, Hero-Pill, Icon-Buttons.
- **Borders:** 1px, Farbe `--border` (`#1a1c211a`) für Trennlinien/Sektionen, `--border-strong` (`#1a1c2138`) für Outline-Buttons und Inputs.
- **Shadows:** **keine** Box-Shadows im gesamten CSS – Tiefe entsteht nur über Flächenfarben und 1px-Linien.
- **Buttons** (alle `rounded-pill`, `font-medium`, `text-small` = 14px, `transition-colors`):
  - Primary („Jetzt starten“, „Abonnieren“): `bg-accent` (`#1a1c21`) + `text-accent-ink` (`#fff`), Hover `accent/90`. Größe `h-10 px-4` (40px) bzw. `h-11 px-6` (44px).
  - Secondary Outline („Kontakt“): `border border-border-strong text-ink`, Hover `border-ink-muted` + `bg-surface-muted`, `h-10 px-4`.
  - Secondary Filled („Produkt ansehen“): `border border-border-strong bg-surface text-ink`, Hover `bg-surface-muted`, `h-11 px-6`.
  - Runde Icon-Buttons: `size-10 rounded-pill bg-ink/4` bzw. `bg-ink/5`, Hover `bg-ink/10`.
- **Karten/Kacheln:** farbige Bento-Kacheln `rounded-md` (12px) mit Tile-Farben, Hover `scale(1.01)` (0.25s); große Panels `rounded-lg` (16px); Logo-Kacheln `rounded-sm bg-surface` (8px); Medienrahmen `border border-border bg-surface-muted rounded-lg`.
- **Header:** sticky, `h-16`, `bg-canvas`; beim Scrollen `bg-canvas/80` + `backdrop-blur-md` (12px) + untere Border `--border`.
- **Inputs:** Pill-Form `h-12 rounded-pill border border-border-strong bg-surface`, Placeholder `text-ink-muted`.
- **Fokus:** `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`
- **Layout:** `--container-max: 1232px`; Gutter 16px (Desktop 24px); Grid-Gap 12/16px; Card-Padding 24/32px; Section-Abstand vertikal 64/96/128px.
- **Motion:** Hover .15s, Menü .2s, Tile .25s, Slider .3s, Easing `cubic-bezier(.2, 0, 0, 1)`.

---

## 4. Logo & Assets

| Datei | Quelle | Hinweis |
|---|---|---|
| `/workspace/imploa-brand/imploa-logo.svg` | `https://imploa.ai/brand/imploa-logo.svg` | Wortmarke „Imploa AI“ + Signet, einfarbig `#1a1c21`, viewBox 366×102; enthält C2PA-Metadaten |
| `/workspace/imploa-brand/imploa-logo-clean.svg` | abgeleitet | gleiche Grafik ohne C2PA-`<metadata>` (kleiner, für Inline-Nutzung) |
| `/workspace/imploa-brand/imploa-icon.svg` | `https://imploa.ai/icon.svg` | Signet (Favicon), `fill="#1A1C21"`, 512×512 |
| `/workspace/imploa-brand/imploa-icon-clean.svg` | abgeleitet | ohne Metadaten |
| `/workspace/imploa-brand/favicon.ico` | `https://imploa.ai/favicon.ico` | 16/32px |
| `/workspace/imploa-brand/apple-icon.png` | `https://imploa.ai/apple-icon.png` | 180×180, Signet `#1a1c21` auf `#f4f4f5` |
| `/workspace/imploa-brand/opengraph-image.png` | `https://imploa.ai/opengraph-image` | 1200×630, weiße Karte auf Canvas `#f4f4f5` |
| `/workspace/imploa-brand/font-preload.woff2` | `/_next/static/media/f06bf9da926bae75-s.p.2874ccu1_u7jf.woff2` | Instrument Sans (variabel) |
| `/workspace/imploa-brand/screenshot-home.png` | Headless-Chrome-Screenshot 1440×900 | Referenz-Look |
| `/workspace/imploa-brand/index.html`, `site.css` | Rohdaten | zum Nachprüfen |

Logo im Header: 100×28px. Für dunkle Flächen das Logo weiß einfärben (einfarbige Pfade).

---

## 5. Copy-paste CSS

Datei: `/workspace/imploa-brand/imploa-tokens.css`

```css
/* Imploa AI – Brand Tokens (extrahiert aus https://imploa.ai/_next/static/chunks/3qb_7fq9cd27z.css, 18.12.2026) */
:root {
  /* Farben – Original-Tokens der Website */
  --canvas: #f4f4f5;          /* Seitenhintergrund */
  --surface: #fff;            /* Karten, Inputs */
  --surface-muted: #eaeaec;   /* dezente Flächen, Hover, Badges */
  --ink: #1a1c21;             /* Primärtext, Logo, dunkle Flächen */
  --ink-muted: #565b60;       /* Sekundärtext */
  --ink-subtle: #6a6f74;      /* Captions, Footer-Kleingedrucktes */
  --border: #1a1c211a;        /* ink @ ~10 % */
  --border-strong: #1a1c2138; /* ink @ ~22 % */
  --accent: var(--ink);       /* Akzent = Ink (monochrom) */
  --accent-ink: #fff;         /* Text auf Akzent */
  --inverse: #1a1c21;         /* dunkle Sektion */
  --inverse-ink: #f4f4f5;     /* Text auf dunkler Sektion */

  /* Kachel-/Akzentfarben (Bento-Tiles, Hero-Pill) */
  --tile-olive: #3f3d33;
  --tile-sky: #bccbdb;
  --tile-sand: #d6d1c4;
  --tile-petrol: #1e4a55;
  --tile-sage: #c3cdc6;
  --tile-graphite: #2b2d31;
  --tile-mist: #dfe4e3;
  --tile-ink-light: var(--inverse-ink);
  --tile-ink-dark: var(--ink);

  /* Typografie */
  --font-instrument-sans: "Instrument Sans", "Instrument Sans Fallback";
  --font-sans: var(--font-instrument-sans), ui-sans-serif, system-ui, sans-serif;
  --font-weight-normal: 400;
  --font-weight-medium: 500;
  --font-weight-bold: 700;
  --fs-hero: 38px;            /* >= 48rem: clamp(2.75rem, 6vw, 5.25rem) */
  --fs-display: 36px;         /* >= 64rem: 56px */
  --fs-h2: 28px;              /* >= 64rem: 40px */
  --fs-h3: 18px;              /* >= 64rem: 20px */
  --fs-h4: 16px;              /* >= 64rem: 18px */
  --fs-tile-title: 20px;
  --fs-body-lg: 16px;         /* >= 64rem: 18px */
  --fs-body: 16px;
  --fs-small: 14px;
  --fs-caption: 12px;

  /* Radien */
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-pill: 999px;

  /* Layout */
  --container-max: 1232px;
  --gutter: 16px;             /* >= 48rem: 24px */
  --grid-gap: 12px;           /* >= 48rem: 16px */
  --card-pad: 24px;           /* >= 48rem: 32px */
  --section-y: 64px;          /* >= 48rem: 96px, >= 64rem: 128px */

  /* Motion */
  --motion-hover: .15s;
  --motion-menu: .2s;
  --motion-tile: .25s;
  --motion-slider: .3s;
  --motion-ease: cubic-bezier(.2, 0, 0, 1);
}

body {
  background-color: var(--canvas);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: var(--fs-body);
  font-weight: var(--font-weight-normal);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}

:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Buttons (wie auf imploa.ai) */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: 40px; padding-inline: 16px;          /* groß: height 44px; padding-inline 24px */
  border-radius: var(--radius-pill);
  font-size: var(--fs-small); font-weight: var(--font-weight-medium);
  white-space: nowrap; transition: colors var(--motion-hover);
  border: 1px solid transparent;
}
.btn-primary { background: var(--accent); color: var(--accent-ink); }
.btn-primary:hover { background: color-mix(in oklab, var(--accent) 90%, transparent); }
.btn-secondary { border-color: var(--border-strong); color: var(--ink); background: transparent; }
.btn-secondary:hover { border-color: var(--ink-muted); background: var(--surface-muted); }
.btn-secondary-filled { border-color: var(--border-strong); background: var(--surface); color: var(--ink); }
.btn-secondary-filled:hover { background: var(--surface-muted); }

/* Karte */
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: var(--card-pad); }
```

Font einbinden:
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&display=swap" rel="stylesheet">
```

## 6. Tailwind v4 `@theme`

Datei: `/workspace/imploa-brand/tailwind-v4-theme.css`

```css
/* Tailwind v4 */
@import "tailwindcss";

@theme {
  --color-canvas: #f4f4f5;
  --color-surface: #fff;
  --color-surface-muted: #eaeaec;
  --color-ink: #1a1c21;
  --color-ink-muted: #565b60;
  --color-ink-subtle: #6a6f74;
  --color-border: #1a1c211a;
  --color-border-strong: #1a1c2138;
  --color-accent: #1a1c21;
  --color-accent-ink: #fff;
  --color-inverse: #1a1c21;
  --color-inverse-ink: #f4f4f5;
  --color-tile-olive: #3f3d33;
  --color-tile-sky: #bccbdb;
  --color-tile-sand: #d6d1c4;
  --color-tile-petrol: #1e4a55;
  --color-tile-sage: #c3cdc6;
  --color-tile-graphite: #2b2d31;
  --color-tile-mist: #dfe4e3;

  --font-sans: "Instrument Sans", ui-sans-serif, system-ui, sans-serif;

  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-pill: 999px;

  --container-site: 1232px;
}
```

Damit funktionieren u. a. `bg-canvas`, `bg-surface`, `bg-surface-muted`, `text-ink`, `text-ink-muted`, `border-border`, `bg-accent`, `text-accent-ink`, `bg-tile-petrol`, `rounded-pill` – genau wie auf imploa.ai.

## 7. Tailwind v3 `theme.extend`

Datei: `/workspace/imploa-brand/tailwind-v3.config.js`

```js
// tailwind.config.js (Tailwind v3)
module.exports = {
  theme: {
    extend: {
      colors: {
        canvas: "#f4f4f5",
        surface: { DEFAULT: "#fff", muted: "#eaeaec" },
        ink: { DEFAULT: "#1a1c21", muted: "#565b60", subtle: "#6a6f74" },
        border: { DEFAULT: "#1a1c211a", strong: "#1a1c2138" },
        accent: { DEFAULT: "#1a1c21", ink: "#ffffff" },
        inverse: { DEFAULT: "#1a1c21", ink: "#f4f4f5" },
        tile: {
          olive: "#3f3d33", sky: "#bccbdb", sand: "#d6d1c4", petrol: "#1e4a55",
          sage: "#c3cdc6", graphite: "#2b2d31", mist: "#dfe4e3",
        },
      },
      fontFamily: {
        sans: ['"Instrument Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: { sm: "8px", md: "12px", lg: "16px", pill: "999px" },
      maxWidth: { site: "1232px" },
    },
  },
};
```
