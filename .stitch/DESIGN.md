---
name: 核电建设管理智库 (Nuclear Construction Think Tank)
colors:
  surface: '#f3f5f7'
  surface-dim: '#e4eaf0'
  surface-bright: '#ffffff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f7f9fb'
  surface-container: '#f4f7fa'
  surface-container-high: '#e8eef5'
  surface-container-highest: '#dce2e8'
  on-surface: '#1f2933'
  on-surface-variant: '#5a6570'
  inverse-surface: '#0b2545'
  inverse-on-surface: '#d5e0ea'
  outline: '#c5ced6'
  outline-variant: '#dce2e8'
  surface-tint: '#1f5fbf'
  primary: '#0b2545'
  on-primary: '#ffffff'
  primary-container: '#2563a6'
  on-primary-container: '#ffffff'
  inverse-primary: '#8eabc8'
  secondary: '#1f7a4d'
  on-secondary: '#ffffff'
  secondary-container: '#e3f3eb'
  on-secondary-container: '#1f7a4d'
  tertiary: '#1f5fbf'
  on-tertiary: '#ffffff'
  tertiary-container: '#eef3f8'
  on-tertiary-container: '#0b2545'
  error: '#b42318'
  on-error: '#ffffff'
  error-container: '#fdecea'
  on-error-container: '#8a1f13'
  warning: '#7a5410'
  warning-container: '#fff6df'
  background: '#f3f5f7'
  on-background: '#1f2933'
  surface-variant: '#e4eaf0'
typography:
  display-lg:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 52px
    fontWeight: '700'
    lineHeight: 60px
    letterSpacing: -0.02em
  stat-hero:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 40px
    fontWeight: '800'
    lineHeight: 48px
    letterSpacing: -0.01em
  headline-lg:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
    letterSpacing: '0'
  title-md:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 18px
    fontWeight: '700'
    lineHeight: 26px
    letterSpacing: '0'
  body-base:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
    letterSpacing: '0'
  label-control:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 12px
    fontWeight: '650'
    lineHeight: 16px
    letterSpacing: '0'
  label-kicker:
    fontFamily: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif'
    fontSize: 11px
    fontWeight: '700'
    lineHeight: 16px
    letterSpacing: 0.12em
  mono-code:
    fontFamily: 'ui-monospace, Consolas, Menlo, monospace'
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 18px
    letterSpacing: '0'
rounded:
  xs: 4px
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  section: 48px
  gutter: 14px
  margin-desktop: 32px
---

# Design System: 核电建设管理智库 (Nuclear Construction Think Tank)

> Extracted statically from frontend source (`src/index.css`, `src/App.tsx`, `src/modules/*.tsx`, `src/pages/*.tsx`, `server/lib/config.ts`). Designed for an air-gapped / closed enterprise intranet (封闭局域网), using zero external CDN fonts or remote assets.

## 1. Visual Theme & Atmosphere

The Nuclear Construction Management Think Tank embodies an **authoritative, engineering-grade intranet command aesthetic** built for clarity, traceability, and institutional rigor. Set on a cool technical mist-gray canvas (`#f3f5f7`), crisp pure-white modular panels (`#ffffff`) with hairline translucent navy borders (`rgba(11, 37, 69, 0.1)`) and soft ambient elevation organize dense nuclear construction schedules, reactor fleet inventories, capital cost analytics, and governance workflows without visual fatigue.

The color temperature is **cool, disciplined, and high-trust**—anchored by Deep Nuclear Navy (`#0b2545` / `#0B2748`), balanced by Engineering Cobalt Blue (`#1f5fbf` / `#2563a6`) for interactive actions and Clean Energy Green (`#1f7a4d`) for operational excellence and completed milestones. Warm amber (`#fff6df` / `#7a5410`) and crimson red (`#b42318` / `#fdecea`) are used sparingly and semantically for data-provenance warnings, example-data banners, cost-authorization locks, and the domestic duration "Red Board" (红榜) highlight. All brand tokens are intentionally structured as replaceable CSS variables (`--navy`, `--green`, `--blue`, `--gray`, `--white`) so corporate VI guidelines can be swapped in cleanly.

## 2. Color Palette & Roles

### Primary Foundation
- **Cool Technical Canvas (`#f3f5f7`, `--surface`)** — Primary page and header background, providing calm separation beneath elevated white cards.
- **Pure Panel White (`#ffffff`, `--white`)** — Primary container surface for KPI cards, data panels, sticky navigation bar, modals, and form controls.
- **Mist Tint Surface (`#f4f7fa` / `#f7f9fb`)** — Secondary recessed fills for sticky table headers, timeline tiles, tip boxes, admin metadata bars, and plain news items.
- **Muted Control Track (`#e4eaf0` / `#e8eef5`)** — Segmented tab bar tracks, progress/bar chart tracks, role pills, and admin status badges.
- **Deep Nuclear Navy (`#0b2545`, runtime VI `#0B2748`, `--navy`)** — Brand anchor for primary display headings, dark 3D globe backdrop (`#0d2849`), full-bleed footer, active dark toggles, and back-to-top button.
- **Hairline Navy Divider (`rgba(11, 37, 69, 0.1)`, `--line`)** — Universal 1px structural border for cards, tables, inputs, and section dividers.
- **Utility Prototype Charcoal (`#3a3f45` with `#d7dde3` text)** — Topmost slim prototype / batch notice bar.

### Accent & Interactive
- **Engineering Cobalt Blue (`#2563a6` / `#1f5fbf`, runtime VI `#2A6AAD`, `--blue`)** — Primary action buttons (`.btn-primary`, `.btn-solid`), active segmented tabs, focus/selected list outlines, links, progress fills, and current milestone indicators.
- **Clean Energy Green (`#1f7a4d`, `--green`)** — Hero kicker text, top-ranked schedule metrics, completed milestone dots, OK status pills, and practice card top borders.
- **Disabled Slate Blue (`#8eabc8`) / Muted Gray (`#c5ced6`)** — Inactive states and upcoming (todo) milestone outlines.

### Typography & Text Hierarchy
- **Obsidian Metric Ink (`#071828`)** — Maximum-contrast hero KPI figures (`tabular-nums`).
- **Deep Ink Primary (`#1f2933` / `#10233d`)** — Default body text, table cells, and section headings.
- **Steel Secondary (`#243140` / `#3d4754`)** — Navigation links, hero subtitle, card subheaders, metadata rows, and inactive tab labels.
- **Graphite Slate (`#5a6570`, `--gray`)** — Helper descriptions, provenance notes, timestamps, and table secondary labels.
- **Muted Placeholder (`#7b8794` / `#8a96a3`)** — Search placeholders and locked/unavailable metric dashes.

### Functional States & Domain Data Encoding
- **Warning / Example / Provenance Amber (`#7a5410` / `#8a4f0b` on `#fff6df` / `#f3e2b8`, border `#f0d7a2`)** — Example-data banners (`.example-banner`), pending tags, provenance badges, lock notices, and CCPM striped buffer chips (`#f8e7b0` / `#e2c36a`).
- **Crimson Alert & Red Board (`#b42318` / `#8a1f13` on `#fdecea`)** — Domestic duration Red Board (`.red-board`) top accent and rows, 5th KPI top accent, admin warnings (`.admin-warn`), and attention alerts.
- **Reactor Fleet Status Encoding (`EnergyGlobe.tsx`)**:
  - **Operating (在运):** `#2F8F62` (Emerald Green)
  - **Under Construction (在建):** `#2F6FDB` (Bright Engineering Blue)
  - **Built Not Operating (已建成未商运):** `#3D8FA8` (Ocean Teal)
  - **Decommissioned (退役):** `#8A9199` (Cool Neutral Gray)

## 3. Typography Rules

### Font Families (Air-Gapped Intranet Safe)
- **Primary Sans-Serif (`--font`):** `"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Source Han Sans SC", system-ui, sans-serif` — Clean humanist/neo-grotesque CJK system stack ensuring crisp Chinese and Latin rendering in offline Windows/macOS enterprise browsers with zero external font fetches.
- **Monospace (`.admin-json`):** `ui-monospace, Consolas, Menlo, monospace` — Used in admin JSON/raw configuration editors.

### Hierarchy & Weights
- **Hero Display (`h1`):** `52px` (`32px` on ≤1100px), weight `700`, line-height `1.15`, tracking `-0.02em`, `#0b2545`.
- **Hero KPI Stat (`.hero-metric .metric-value`):** `40px` (standard metric card `26px`), weight `800`, `font-variant-numeric: tabular-nums`, `#071828`.
- **Module Section Heading (`h2`):** `28px`, weight `700`, `#0b2545` / `#10233d`.
- **Card / Panel Title (`h3` / `.unit-selected-name`):** `16px–18px`, weight `700`, `#0b2545`.
- **Hero Lead Copy (`.hero-sub`):** `16px`, weight `400`, `#3d4754`.
- **Primary Nav Anchors (`.nav-anchors a`):** `14px`, weight `400` (`700` active), single-line `nowrap`.
- **Body, Detail Lists & News (`13px`):** Line-height `1.5–1.55`, balanced density for engineering summaries and forms.
- **UI Controls, Tables, Tabs & Hints (`12px`):** Weight `650–700` on buttons/tabs/table headers; `400` on hints and descriptions.
- **Micro Kickers, Pills & Provenance (`10px–11px`):** Uppercase `0.12em` letter-spacing on `.module-kicker`, weight `700` on badges and pills.

### Spacing Principles
- Tight negative tracking (`-0.02em`) reserved exclusively for the `52px` hero headline; standard `0` tracking for Chinese prose and tables; wide `0.12em` tracking on `11px` uppercase kickers.
- Tabular numerals (`tabular-nums`) enforce vertical alignment across KPI metrics, unit counts, durations, and cost percentages.

## 4. Component Stylings

### Buttons
- **Shape & Density:** Compact enterprise ergonomics — `8px` radius, `7px 12px` padding, `12px` font size, weight `650`, `inline-flex` with `6px` icon/label gap.
- **Primary / Solid (`.btn-primary`, `.btn-solid`):** Cobalt blue fill (`#2563a6`) with crisp white text (`#ffffff`), transparent border.
- **Outline / Secondary (`.btn-outline`, `.hero-secondary`):** Pure white surface (`#ffffff`), hairline navy border (`var(--line)` or `rgba(11, 37, 69, 0.2)`), Deep Nuclear Navy text (`#0b2545`).
- **Ghost (`.btn-ghost`):** Transparent fill, `rgba(11, 37, 69, 0.16)` border, `#243140` text.
- **Disabled / Muted:** Solid muted slate (`#8eabc8` / `#c5ced6`) with `cursor: not-allowed` and no hover lift.

### Cards & Panels
- **Standard Panel (`.panel`, `.detail-card`, `.group-card`, `.practice-card`, `.theory-card`):** Pure white (`#ffffff`), `12px` radius (`--radius`), `1px solid rgba(11, 37, 69, 0.1)`, soft shadow `0 8px 22px rgba(16, 35, 61, 0.06)`, internal padding `14px`.
- **Hero KPI Metric Cards (`.metric-card.hero-metric`):** White surface with a distinctive `3px` colored top accent bar (`--blue` default, `--green` for 2nd card, `#b42318` for 5th card), oversized `40px` tabular value, and a single-line warm amber provenance chip (`#fff6df` / `#7a5410`) pinned at the bottom.
- **Hero Search Card (`.search-card`):** Elevated `16px`-radius white card (`16px` padding) containing inline search input + solid button, data-as-of stamp, and a segmented 5-swatch VI color token strip (`.token-row`).
- **Authorized / Locked Panels (`.locked-panel`, `.cost-lock-stage`, `.watermark-bar`):** Diagonal subtle stripe background (`repeating-linear-gradient(-45deg, #f7f9fb, #eef2f6)`) visually communicating server-enforced confidentiality and access boundaries.

### Navigation & Tabs
- **Top Utility Bar (`.header-top`):** Full-width flex bar housing a dashed-border brand logo placeholder box (`.brand-reserve-box`) on the left and demo-identity switcher, role pill (`.role-pill`), login/logout, and Admin entry buttons on the right.
- **Sticky Anchor Bar (`.nav-anchors`):** Sticky (`top: 0`, `z-index: 50`) white bar bordered top and bottom by subtle `rgba(11, 37, 69, 0.08)` hairlines, displaying single-line horizontal module links (`18px` gap) with horizontal scroll overflow on narrow screens.
- **Subpage Breadcrumb Bar (`.subpage-bar`):** Clean horizontal return bar (`返回首页` in cobalt blue + site title + current page title) shown on all non-home routes.
- **Segmented Tabs (`.tabs`, `.admin-tabs`):** Recessed `#e4eaf0` pill container (`3px` padding, `8px` radius) with `6px`-radius inner buttons; active tab switches to solid `--blue` (`#1f5fbf`) or `#0b2545` (in hot board) with white text.

### Inputs, Forms & Data Tables
- **Text Inputs, Textareas & Selects (`.input`, `.field input/select/textarea`):** Pure white fill, `1px solid var(--line)` border, `8px` radius, `7px–8px 10px` padding; labeled cleanly in vertical `.field` grids (`4px` gap).
- **Data Tables (`.table-wrap`, `table.data`):** Horizontally scrollable `8px`-radius bordered frame with sticky `#f4f7fa` header row, `8px 10px` cell padding, `12px` nowrap text, and soft cobalt hover/selection tint (`rgba(42, 106, 173, 0.06)`).

### Domain-Specific Components
- **3D Global Nuclear Globe Container (`.globe-panel`, `.nuclear-globe-embed`):** Deep ocean-navy stage (`#0d2849`) or bordered `12px`-radius iframe container (`760px` tall) with translucent white-on-dark toolbar buttons and circular/geometric reactor-model SVG legend chips (`ReactorSymbolSvg`: circle for HPR1000, triangle for CPR1000, diamond for EPR, square for AP1000, hexagon for VVER-1200, ring for APR1400).
- **Domestic Duration Red Board (`.red-board`):** White card crowned with a `3px` `#b42318` top bar, crimson badge, and soft blush-pink (`#fdecea`) ranked rows highlighting fastest FCD-to-COD commercial units.
- **Admin Master-Detail Workspace (`.admin-split`):** Two-column operational workbench (`240px–320px` scrollable item list on the left with cobalt active border ring, fluid editor/review detail pane with 2-column `.catalog-fields` form grid and metadata strip on the right).

## 5. Layout Principles

### Grid & Structure
- **Container Max-Width:** Centered `1440px` shell (`.shell-pad`, `.workspace`) with `32px` left/right edge padding; expands to `1680px` on ultrawide monitors (`≥1800px`).
- **Core Grid Archetypes:**
  - Hero split: `1.15fr` copy / `0.85fr` search card (`28px` gap).
  - KPI Strip: 6 equal columns (`repeat(6, 1fr)`, `10px` gap).
  - Data + Side Panel Splits: `1.4fr / 0.8fr` (`.domestic-split`, `.cost-public-view`, `.contribute-grid`) and `1.6fr / 0.7fr` (`.global-table-layout`).
  - Card Collections: 3-column grid (`repeat(3, 1fr)`, `12px` gap) for Hualong project cards, Plans groups, Experience cards, and Critical Chain theory cards.
  - Admin Workbench: `minmax(240px, 320px) minmax(0, 1fr)` split (`14px` gap) with 2-column form fields (`repeat(2, minmax(0, 1fr))`).

### Whitespace Strategy
- **4px Base Rhythm:** Compact `4px / 8px / 12px / 14px / 16px` micro-spacing inside dense data cards and tables, contrasted with generous `36px–48px` vertical separation between major workspace modules (`.module { margin-top: 48px }`) so long-scroll dashboards breathe cleanly.
- **Footer Anchor:** `56px` top margin leading into a solid Deep Nuclear Navy 3-column footer (`1fr 1.4fr 1fr`, `24px` gap).

### Alignment & Visual Balance
- Strictly left-aligned Chinese editorial and data hierarchy across headers, tables, and forms; numeric values and rankings right-aligned in bar rows and hot lists for fast visual scanning.
- Module headers pair left-aligned titles + concise descriptions with right-aligned helper notes, subpage links (`.module-entry`), and amber provenance banners (`.example-banner`).

### Responsive Behavior (Desktop-First)
- **`≥ 1800px`:** Container widens from `1440px` to `1680px` for control-room / large-monitor viewing.
- **`≤ 1100px`:** KPI strip collapses from 6 columns to 3 columns; hero headline scales from `52px` to `32px`; 3-column grids, split layouts, and hero split stack to 1 column; mobile navigation toggle button appears.
- **`≤ 900px`:** Admin split, catalog editor, form field grids, and plan groups stack to single column; globe embed adjusts to `680px`.
- **`≤ 720px`:** KPI strip collapses to 2 columns.

## 6. Design System Notes for Stitch Generation

### Language to Use
- Describe layouts as **"an enterprise nuclear engineering intranet portal"**, **"cool technical light-gray canvas with crisp white bordered data cards"**, **"high-density institutional dashboard with clear provenance badges"**, and **"clean Chinese system sans-serif typography"**.
- Emphasize **clarity, auditability, and restraint**: flat white cards with hairline borders and soft shadows—avoid neon glows, heavy glassmorphism, or decorative illustrations.

### Color References
- **Deep Nuclear Navy (`#0b2545`)** — Display titles, footer, dark globe stage, primary brand anchor.
- **Engineering Cobalt Blue (`#2563a6` / `#1f5fbf`)** — Primary buttons, active tabs, selected outlines, links, progress bars.
- **Clean Energy Green (`#1f7a4d`)** — Positive schedule metrics, operating reactors, completed milestones, top accents.
- **Cool Technical Canvas (`#f3f5f7`) & Pure Panel White (`#ffffff`)** — Background and card surface pairing.
- **Graphite Slate (`#5a6570`)** — Metadata, provenance notes, descriptions.
- **Provenance Amber (`#fff6df` bg / `#7a5410` text)** — Example-data banners and caution notices.
- **Red Board Crimson (`#b42318` accent / `#fdecea` row fill)** — Top schedule red-board highlights and admin warnings.

### Component Prompts
- **Homepage Overview & KPI Strip:** "A desktop enterprise intranet portal header on a cool mist-gray background (`#f3f5f7`) with a sticky white navigation bar, a two-column hero pairing a bold Deep Nuclear Navy (`#0b2545`) title and Engineering Cobalt Blue (`#2563a6`) primary CTA on the left with a rounded white search-and-token card on the right, followed by a 6-column row of white KPI cards featuring 3px top accent borders (blue, green, crimson), oversized bold tabular numerals, and compact warm-amber provenance badges."
- **Unit Search & Filter Table Page:** "A structured nuclear reactor fleet search and filter page inside a 1440px workspace: a white toolbar panel with keyword search input, country dropdown, sort selector, and clickable pill filter chips for reactor status (green, blue, teal, gray dots) and geometric reactor-type SVG icons, above a two-column split showing a scrollable data table with sticky light-slate headers (`#f4f7fa`) on the left and a selected-unit detail card on the right."
- **Unified Admin Workbench:** "A clean enterprise intranet admin backend featuring segmented top navigation tabs in a soft slate track (`#e4eaf0`) with an Engineering Cobalt active tab, a subtle status banner, and a two-column master-detail workspace: a scrollable list of bordered white item cards on the left with a blue active outline, and a detail panel on the right containing action buttons, a recessed `#f4f7fa` audit metadata strip, and a structured two-column form grid."

### Incremental Iteration
- Keep all Chinese copy crisp and domain-accurate (FCD/COD, 华龙一号, 关键链 CCPM, 示例数据批次).
- Preserve the offline/intranet constraint: never introduce external webfont dependencies or decorative stock photography that would break in a closed LAN.
- Maintain clear visual separation between public data, example-data disclaimers (amber), and permission-locked cost modules (diagonal hatched lock panels).
