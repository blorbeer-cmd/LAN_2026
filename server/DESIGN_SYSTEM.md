# Design System

Single source of truth for colors, spacing, typography, radius, shadows and
breakpoints in the frontend (`server/public/`). No framework, no build step —
tokens are plain CSS custom properties defined once in `server/public/css/style.css`
(`:root` block, top of the file) and consumed everywhere else via `var(--token-name)`,
including inline `style="..."` attributes built by the JS views.

Arcade-only presentation rules live in `server/public/css/arcade.css`. The app loads that
stylesheet only for Arcade views, while `kiosk.html` loads it statically for its Arcade dashboard.
Keep new Arcade selectors there so shared-view changes do not expand the Arcade browser-test
trigger.

Arcade browser code lives under `server/public/js/arcade/`; route renderers live in its `views/`
subdirectory and are declared directly in `viewManifest.js` with `area: 'arcade'`. The Core app
loads those renderers with native `import()` and waits for `arcade.css` before rendering. New
Arcade code stays inside this subtree. Move a helper to shared Core code only when Core genuinely
uses it. The kiosk is the deliberate exception: it loads Arcade CSS statically and may import only
the small spectator helpers under `arcade/shared/`.

If you're adding or changing UI, the rule is simple: **never write a raw color,
pixel value, or font-size — always reference a token below.** If the token you
need doesn't exist yet, add it to the `:root` block first (with a short comment
on why), then use it. Don't invent a new one-off value at the call site.

This document is mandatory for every change under `server/public/` and complements
the repository-wide rules in `../DEVELOPMENT_GUIDELINES.md`. If code and this
document disagree, inspect the current implementation before changing either one;
then update both in the same work item so the discrepancy does not persist.

## Required workflow for UI changes

1. Read this document completely before editing frontend files.
2. Search for an existing token, base component, layout helper and comparable view.
   Extend a shared primitive only when the requirement is genuinely shared.
3. Check the result where it is mainly used first: the LAN desktop at 1920×1080 and 1440×900 and a
   half-screen window of about 960px beside the game. Then check phone width (390px, 320px for
   reflow). For interaction changes, exercise mouse and keyboard first, then a touch-sized
   viewport.
4. Verify loading, empty, error, disabled and long-content states that the component
   can actually reach. A happy-path screenshot alone is not sufficient.
5. Verify in proportion to the changed surface by following the matrix in
   `../DEVELOPMENT_GUIDELINES.md` and the commands in `TESTING.md`. Documentation-only changes need
   only link, path and command-name checks; frontend CSS or JS changes additionally require the
   token check and the relevant browser/E2E coverage. If a required command cannot run, report the
   exact reason and remaining risk.

The staged-diff token checker is a guardrail, not proof of design-system compliance.
Review still has to catch semantic token misuse, unnecessary component variants,
accessibility issues, responsive regressions, shadows and breakpoint decisions.

## Colors

| Token | Value | Purpose |
|---|---|---|
| `--bg` | `#0f1420` | Page background |
| `--bg-elevated` | `#171e2e` | Cards, topbar, bottom nav, modals |
| `--bg-elevated-2` | `#1e2740` | Inputs, chips, hover states, nested surfaces on top of `--bg-elevated` |
| `--border` | `rgba(122, 141, 195, 0.21)` | Hairlines/dividers everywhere (translucent so it picks up whatever's behind it) |
| `--text` | `#eef1f8` | Default text color |
| `--text-muted` | `#8b93a7` | Secondary text, captions, placeholders, "no color set" avatar fallback |
| `--accent` | `#5b8cff` | Primary brand blue — active nav, links, focus rings, primary CTAs |
| `--accent-2` | `#9163f5` | Brand gradient midpoint (violet) |
| `--accent-3` | `#ef5da8` | Brand gradient end (pink) |
| `--accent-gradient` | gradient of the three above | Wordmark, progress bars and non-text brand touches; never behind small text (white on it reaches only 3.1–4.0:1) |
| `--accent-gradient-strong` | gradient of `--accent-strong` `#3d6fe0`, `--accent-2-strong` `#6a3fd8`, `--accent-3-strong` `#c2357f` | Same brand hues, deep enough for small white text (≥ 4.6:1 along the whole gradient): the one primary action per view, navigation and bell counters |
| `--accent-text` | `#ffffff` | Text/icon color on top of `--accent-gradient` |
| `--accent-bg` | `rgba(91, 140, 255, 0.16)` | Tinted accent fill for selected/active chip-style controls |
| `--accent-bg-subtle` | `rgba(91, 140, 255, 0.07)` | Faint tint marking the signed-in player's own rows among equal siblings (tournament boards) |
| `--rank-1-gold` | `#ffd166` | #1 leaderboard rank only |
| `--danger` | `#ef4444` | Destructive actions, error text |
| `--danger-bg` | `rgba(239, 68, 68, 0.15)` | Background for danger badges/buttons |
| `--state-playing` | `#22c55e` | "Spielt" status |
| `--state-playing-bg` | `rgba(34, 197, 94, 0.16)` | Background for the "Spielt" badge |
| `--state-paused` | `#f59e0b` | "Pause" status |
| `--state-paused-bg` | `rgba(245, 158, 11, 0.16)` | Background for the "Pause" badge |
| `--state-offline` | `#9ca3af` | "Offline" status; sufficient contrast for small badge text |
| `--state-offline-bg` | `rgba(107, 114, 128, 0.16)` | Background for the "Offline" badge |
| `--media-letterbox` | `#000000` | Letterbox around full-page video (welcome trailer), so the video's black edges meet black |

**Avatar color palette** — a separate, server-side single source of truth
(`server/src/testUsers.ts`, `COLORS`), used for bulk test-player generation. The profile editor
accepts the full color space through its custom picker and presents no presets, so the frontend
no longer ships a palette module of its own. Six of the eight swatches
deliberately reuse the semantic colors above (so a generated avatar color never
introduces a hue that means something different elsewhere in the UI); the
remaining two (cyan `#06b6d4`, lime `#84cc16`) exist purely for swatch variety.

## Spacing

4px base scale. Every `gap`/`padding`/`margin` should land on one of these —
no in-between values (`6px`, `10px`, `14px`, ...).

| Token | Value |
|---|---|
| `--space-1` | 4px |
| `--space-2` | 8px |
| `--space-3` | 12px |
| `--space-4` | 16px |
| `--space-5` | 20px |
| `--space-6` | 24px |
| `--space-7` | 32px |
| `--space-8` | 48px |

`--card-padding` (`var(--space-4) var(--space-4)`) is the default `.card` padding.

## Typography

No native `<h1>`–`<h6>` scale is used — every size is explicit via one of these
tokens (there was no font-size scale at all before this pass; this consolidates
what had drifted into ~17 near-duplicate raw values).

| Token | Value | Typical use |
|---|---|---|
| `--font-size-2xs` | 0.7rem | Nav-label, bracket round captions |
| `--font-size-xs` | 0.78rem | Secondary/muted small text (the most common size in the app) |
| `--font-size-sm` | 0.85rem | Slightly larger secondary text, `.btn-sm` |
| `--font-size-md` | 0.95rem | Default UI text — buttons, inputs, section titles |
| `--font-size-lg` | 1.15rem | Subheadings, modal headers |
| `--font-size-xl` | 1.3rem | View titles |
| `--font-size-2xl` | 1.5rem | View titles (desktop, ≥ `--bp-sm`) |
| `--font-size-3xl` | 2rem | Large hero text (login-card wordmark) |
| `--font-weight-regular` | 400 | De-emphasized inline text |
| `--font-weight-medium` | 600 | Buttons, player names, badges |
| `--font-weight-bold` | 700 | Section titles, card headers |
| `--font-weight-black` | 800 | View titles, wordmark |
| `--line-height-tight` | 1 | Icons, badges, single-line chips |
| `--control-line-height` | 1.25 | Einzeilige Controls; Details: [Controls](frontend-contracts/components/controls.md) |

Font family is `--font` (system font stack) — set once on `body`, no need to
reference it elsewhere. All native form controls inherit that same stack. Use `.player-name` for a
player's standalone display name across cards, rankings and selection rows; technical keys may
remain monospace where the distinction carries meaning.

## Radius

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 8px | Buttons, inputs, small icons |
| `--radius` | 14px | Cards, toasts, bracket match boxes |
| `--radius-lg` | 20px | Modals, login card, login logo |
| `--radius-full` | 999px | Pills — badges, chips, nav active-pill, vote bars |

A handful of genuinely one-off radii are *not* tokenized on purpose — e.g. the
2px corner on the analytics concurrency-chart bars, which is tied to that
bar's own (very small) height, not a general "small radius" concept. Don't
reuse `--radius-sm` there just because it's "the smallest one".

## Shadows

| Token | Value | Use |
|---|---|---|
| `--shadow` | `0 4px 20px rgba(0, 0, 0, 0.35)` | Neutral elevation — cards, modals, toasts, login card |
| `--shadow-glow-accent` | `0 4px 20px rgba(91, 140, 255, 0.42)` | Primary-button hover glow |
| `--shadow-glow-brand` | `0 0 14px rgba(145, 99, 245, 0.5)` | Wordmark glow |

Note: a few brand-purple/accent-blue glows elsewhere (topbar logo icon, the
big login-screen logo splash, the active nav icon, the primary button's
resting-state shadow, the kiosk broadcast banner) are intentionally **not**
folded into the two tokens above — each is tuned to a different blur/alpha for
a different-sized element, and forcing them to match would either wash out a
small icon glow or under-power a full-screen splash effect. Only exact-value
duplicates were consolidated; deliberately distinct ones stay distinct.

## Layers

Stacking follows one fixed order, from bottom to top: page content, sticky shell (topbar, side
rail, bottom navigation, notification highlight), popovers and menus, dialogs with their backdrop,
toasts. Toasts stay visible above an open dialog but must not cover its content or actions; a
validation error that belongs to a dialog field is shown inline in the dialog, never only as a
toast.

The order and the `--layer-*` scale below apply to elements in the normal stacking context.
Native top-layer elements — today the floating ActionMenu panels (`.action-menu-panel[popover]`,
see [`action-menu.md`](frontend-contracts/components/action-menu.md) "Schwebende Menüs") of bet
and match actions and of the match filter — sit above every `z-index` value and are deliberately
outside the scale; no `z-index` is used to try to lift a toast or dialog over them. While such a
panel is open, it stays in front of a toast where the two overlap. That is accepted: the panel is
short-lived and closes on Escape, outside click, resize or when its trigger scrolls away, and the
toast's live region still announces the message. An action menu also closes when one of its
action buttons runs. A filter panel such as the match filter deliberately stays open while
filter chips are toggled, so several filters can be set in one go; an overlapping toast can then
stay covered until the panel is closed. Before a follow-up dialog opens, an action menu hides its
popover synchronously, as its contract requires, so a dialog is never covered by an open menu.

The current `z-index` values are still raw literals (see "Known deviations" below). The first
change that touches stacking introduces a `--layer-*` token scale for this order in the `:root`
block and migrates the shell, menu, dialog and toast layers to it. From then on, no new raw
`z-index` value is added; a purely local value inside one component (e.g. `1` to lift a focus ring
over its sibling) stays allowed with a `design-token-ok` reason.

## Motion

| Token | Value | Use |
|---|---|---|
| `--motion-fast` | `0.15s ease` | Short state transitions such as a tile changing shape |

All animations and transitions still require the global `prefers-reduced-motion`
override described below. The token only standardizes timing; it does not make
motion an acceptable substitute for a visible state change.

## Avatar sizes

| Token | Value |
|---|---|
| `--avatar-size-sm` | 24px |
| `--avatar-size-md` | 32px |
| `--avatar-size-lg` | 48px |

Defined for future use. `avatarHtml(player, size)` in `format.js` currently
takes a raw pixel number per call site, and existing call sites span a wider,
context-driven range (18px inline chips up to 64px on the profile hero) that
predates this token set and reflects real, intentional size differences
between contexts — not drift. Prefer one of the three tokens above for *new*
avatar UI; only introduce a new raw size if none of the three fits and the
context is genuinely distinct (and consider whether that's actually a 4th
scale step worth adding here instead).

`--row-icon-size` (36px) is a separate, unrelated token for the icon tile in
`.list-row` (players/games/tournaments/"Mehr" hub) — not an avatar.

`--tap-target-size` (44px) defines registered structural heights and the shared minimum width of
icon controls. The one registered exception is the contextual-help trigger, a
`--control-height` square so its glyph stays close to the text or control it explains
([InfoTooltip](frontend-contracts/components/info-tooltip.md#geometrie)).
`--control-height` (32px) defines the shared height of standard interactive controls
on desktop and mobile. Variants, ownership, normalized geometry and structure targets are specified in
the [Controls contract](frontend-contracts/components/controls.md).
`--info-popover-max-width` (320px) caps contextual-help popovers while their actual width remains
responsive on smaller screens.
`--area-tour-compact-width` (320px) keeps tour explanations beside their targets in shallow
landscape windows. Placement reserves the complete text and navigation; if no free area fits,
the explanation overlaps as little of the target as possible instead of shortening its text.
`--date-picker-width` (360px) gives the shared calendar's month and year selectors enough room on
laptop-sized layouts while the popover remains viewport-responsive on phones.
`--selection-card-min-width` (160px) controls when player checkbox cards reflow into additional
columns without making names or avatars too cramped.
`--seating-seat-width` / `--seating-seat-height` keep every place around the physical seating plan
the same size. The long sides shrink all their seats evenly instead of scrolling, and on phones the
plan turns upright so the long sides become two columns of full-width seats.
`--assignment-select-width` (112px) keeps repeated player-to-team selectors aligned independently
of player-name length.
`--payment-marker-width` (96px, 88px only below 360px) keeps the checkbox-like payment toggle of
food orders and Event participants stable while its state and the amount change. It is the toggle's
width wherever the row has room for it; on phones the action cluster fills whatever its row leaves
rather than shrinking to its own contents, so the marker may only give up the few pixels a narrow
row is short and never grows past the token. Its label is always `Bezahlt`; the empty or checked
box carries the state.
`--notification-panel-width` (360px) caps the header notification center while it remains
viewport-responsive on phones.
`--search-panel-width` (640px) gives the global search palette enough room for titles and short
descriptions while the shared modal remains full-width on phones.
`--wide-dialog-width` (880px) widens „Ergebnis eintragen“ from `--bp-lg` for two columns of players.
`--info-board-panel-width` (880px) widens the Info dialog from `--bp-lg` so its entries fit in two
columns; below that it keeps the shared modal width.
`--search-select-results-max-height` (320px) keeps a long searchable option list usable without
letting it cover the full page; additional results scroll inside the dark listbox.
`--shell-bottom-inset` reserves the phone/laptop bottom navigation plus safe area and becomes zero
for the wide desktop side rail. `--desktop-nav-width` (192px) keeps that rail compact while labels
remain visible, while `--desktop-supporting-pane-min-width` (320px) prevents supporting dashboard
cards from collapsing below a useful scan width. Wide-desktop content may grow to 1600px; its
centering calculation explicitly subtracts the rail so the navigation never narrows the usable
content column by accident. Mein Profil offers Automatic/Desktop/Laptop as one account-scoped shell
choice. Automatic follows `--bp-xl`; below that breakpoint every preference intentionally retains
compact geometry.
The desktop rail uses standard 32px rows for a hovering fine pointer, with compact group spacing.
Coarse-pointer navigation retains 44px targets. Labels and keyboard focus remain fully visible.
When the window is too short for the whole main list, Automatic uses the laptop shell instead of a
scrolling rail and returns to the rail once the window is tall enough; an explicit Desktop choice
keeps the rail and lets only its main list scroll.

## Breakpoints

CSS custom properties can't be evaluated inside an `@media` condition (a CSS
limitation, not something fixable without a build step) — so these are
documented here and referenced by a same-line comment at each `@media` rule,
not consumed via `var()`.

| Token | Value | Used for |
|---|---|---|
| `--bp-sm` | 480px | View-title size bump |
| `--bp-md` | 640px | Card grid columns, modal layout (sheet → centered dialog) |
| `--bp-lg` | 860px | Content max-width bump |
| `--bp-xl` | 1280px | Wide desktop side rail, adaptive page columns and content max-width bump |

The kiosk dashboard's own breakpoint (900px, `kiosk.css`) is intentionally
**not** `--bp-lg` — it's a different device class (TV/monitor) with its own
layout needs, not a phone/laptop breakpoint that happens to be slightly off.

## Core composition and content rules

These rules are the durable outcome of the general UI-polish pass. They apply to every existing
view and to new views unless a documented domain constraint requires a different presentation. Rules 10 to 13 were
established with the Match and Vote pass (PR #662), rule 14 with the Profile and personal stats pass, rule 15 and the one-gradient limit in rule 5 with
the decision that the LAN desktop is the main device; pages not reworked yet are brought in line when
they are next changed, and new work follows them right away.

1. **Build pages from three visible levels.** A page consists of full-width main groups, nested
   cards for repeated entities or independent subflows, and stable rows inside those cards. Main
   headings live inside their surface instead of floating between unrelated cards. Do not add a
   fourth enclosing card that repeats the same title or selected value. A page-level heading — the
   `.view-title` of a secondary or untabbed page header — is never repeated verbatim as the first
   card heading directly below it. Where that lead card would only restate the page title, it drops
   its own heading and lets the header be the single heading for that surface: the card's contextual
   info trigger moves onto the `.view-title` (a `title-with-info` header) and a refresh-style control
   moves into the header's trailing-action slot, as „Aktualisieren“ does on Nutzungsauswertung.
   Supporting sibling cards keep their own content-naming headings, so a page never mixes a
   restated title with a bare one.
2. **Use space deliberately.** Repeated players, games, rankings and comparable cards normally use
   one column on phones and two equal columns from `--bp-md`. Choose whether an odd final item spans
   the row based on meaning: summary/list rows may span; entity cards such as players, carpools,
   events and orders keep the same width as their siblings. Never let CSS auto-placement make that
   decision accidentally.
3. **Use accent rails only to distinguish siblings.** Blue and pink left rails separate adjacent
   workflows or datasets such as tournament-format/game counts. They are not
   generic decoration and are omitted where card hierarchy already communicates the structure:
   never around a whole card, a toolbar or a results board. Main cards keep the standard hairline
   border; an accent frame is reserved for a real state such as a drag target or the current step.
4. **Keep visible copy short.** Remove repeated titles, counts, status sentences and instructions
   that are already evident from controls or state. Only a genuinely non-obvious rule moves into the
   shared contextual help component, typically in a form where a choice has hidden consequences.
   Views that only display state (boards, results, running rounds) carry no info tooltips. An info
   trigger sits immediately to the right of the exact title or label it explains; it never lives in
   a detached help row or to the left of a checkbox.
5. **Keep controls aligned.** Controls sharing a row use the same visual height and baseline.
   Compact actions must not increase the height of data rows. A primary action uses the Respawn
   gradient; its placement follows rule 10. A view shows at most one gradient action at a time:
   the action the page exists for. Selected states — active tabs, segments, chips, filters and
   navigation entries — never use the gradient; like `.chip.is-active` they keep `--text` on
   `--accent-bg` and mark the selection with an accent border or inset outline (about 11.6:1 on
   `--bg-elevated`, 10.3:1 on `--bg-elevated-2`). `--accent` as label color on `--accent-bg` is
   not allowed for small text: it reaches only 4.1:1 and 3.7:1 there. A selection never looks like
   a button. Parallel secondary actions inside one footer share the
   available width. Actions for a repeated card belong in a separated, consistently positioned
   footer when variable content would otherwise make cards drift. See the
   [Controls contract](frontend-contracts/components/controls.md) for normative geometry and reflow.
6. **Prefer rectangular rows over pills for people and data.** Player selections, assigned players,
   lobby members and similar records use the shared avatar/name/metadata row. Avatar, name, status,
   role and trailing action remain vertically centered, and long user content may wrap or truncate
   without pushing controls outside the card.
7. **Use one history pattern.** Historical or completed datasets use the icon-free
   `.collapsible-section` header, start collapsed when they are secondary to the active workflow,
   and preserve their open state across live re-renders. Use the concise visible title „Historie“
   unless the domain requires a more specific active/completed label.
8. **Make states structural, not ornamental.** Empty states center one short, regular-weight text
   line in the available surface and stay free of decorative icons. Nearby headings and controls
   provide the context, so the line does not repeat a section or explain the next action. A titled
   card whose only content is its empty state collapses to one row as high as a closed collapsible
   card: the line is centered over the card on the title's line (on phones it follows as one compact
   line below the title), and an opened collapsible with nothing inside behaves the same way. The
   established mascot illustration on Home remains the explicit brand exception. Selection remains
   recognizable through its semantic
   control; winner, unread, running and error states use border/background plus text or accessible
   labeling rather than a redundant „Neu“ or result badge. Loading, disabled and long-content
   states must retain the same geometry as the populated state.
9. **Keep product rules separate.** Routes, roles, business flows, product copy and
   domain-state details live in [Product rules](../docs/product/README.md).
10. **Place actions compactly and predictably.** A card's primary action sits as a compact button
    at the right of the card heading, like „Starten“ or „Spiel vorschlagen“. Only the page's
    primary action (rule 5) is a gradient button (`.btn-primary.btn-sm` on
    `--accent-gradient-strong`); the primary actions of other cards on the same page use the
    neutral compact button (`.btn.btn-sm`) in the same position — for example „Stichwahl starten“
    in the result card while „Abstimmung starten“ stays the page action. The gradient label keeps
    4.5:1 in every state: hover and focus feedback on a gradient button comes from its shadow or
    outline, not from brightening the fill (`brightness(1.12)` drops the blue end of the strong
    gradient from 4.6:1 to 3.8:1). On wide layouts the card is sized by rule 15, so the action
    stays within one glance of its heading. A form's final submit sits right-aligned at the card's end at
    its natural width. Buttons spanning the full card width are avoided. Management actions such as
    „Beenden“ or „Abbrechen“ are compact neutral buttons in the card header; a destructive action
    keeps its danger meaning in the confirmation dialog instead of a large red button in the page.
    On phones, header actions may wrap below the title.
11. **Present results the same way everywhere.** A winner carries the green „Win“ chip (or a green
    winning score), the losers are muted and a draw reads „Remis“; gold frames or result badges are
    not used. Each result row or card has one fixed trailing action slot: „+“ for an open result,
    a pencil for a recorded one. Match cards carry too many actions for single buttons: their
    general actions, including recording or editing the result, share one „Aktion“ menu, while
    betting keeps its separate „Wetten“ menu beside it. Recording and editing open one compact dialog: choose a winner or enter point totals, then use the compact, right-aligned „Speichern“ action in either mode. Standings are real tables
    with column headers, not packed strings.
12. **Make selection lists quick to scan.** Selection lists are sorted alphabetically unless the
    order itself carries meaning (rankings, results). A list offers one bulk toggle that selects
    all visible rows or, when all are selected, deselects them; there are no separate select/
    deselect buttons and no red bulk action. Search is a visible field whose placeholder names its
    target („Spieler suchen“, „Spiel suchen“), not a magnifier that expands. One search field may
    filter several related lists. Dragging is a desktop affordance; touch layouts get an explicit
    alternative such as a native picker, never a tap-to-select mode that highlights other targets.
13. **Keep metadata dense and honest.** Secondary facts about an entity share one compact meta line
    and leave out empty or zero values („0× gewonnen“, „–“). Fields that share one form row have
    equal widths and aligned baselines; a row may use the full width for label/field pairs plus a
    search field instead of stacking them.
14. **Rank lists read top to bottom.** A list of entries with one value each (play time, points,
    counts) uses the shared RankedList: flat hairline rows, the value in a fixed right column, and
    from `--bp-md` two columns filled column by column (left the first half, right the rest). A
    ranking is sorted by its value, largest first, and carries its place number; a list without
    rank meaning is sorted alphabetically (numbers in natural order) and carries none. Both fill
    the left column first; multi-column card grids of like entries (Home's live status) do too. Details: [RankedList](frontend-contracts/components/ranked-list.md).
15. **Compose for the desktop first.** The LAN desktop is the main device, so wide layouts are
    designed, not merely stretched. From `--bp-xl` in Desktop mode a view uses the width for
    parallel content — the primary workflow beside a supporting pane of at least
    `--desktop-supporting-pane-min-width` (for example current vote beside the ranking, or open
    items beside live status) — instead of one column of cards growing toward 1600px. A view that
    genuinely has only one column keeps a readable width rather than spanning the whole content
    area, so a heading, its state and its action stay within one glance; the cap becomes a token
    with the first view reworked under this rule. Repeated records that people compare or rate
    (games, players, results) become dense table-like rows with aligned columns on desktop, not a
    stack of tall cards. A half-screen window of about 960px beside the game is a desktop case:
    with the Automatic layout, a hovering fine pointer and enough window height it gets desktop
    navigation instead of the phone shell. This default does not override the existing
    exceptions: an explicit Laptop choice in Mein Profil keeps the laptop shell, Automatic still
    falls back to it when the window is too short for the rail, and a coarse pointer keeps
    `--tap-target-size` targets (`registry:desktop-navigation` in the Controls contract,
    `layoutMode.test.js`).

## Components

Components are plain CSS classes (no JS component library) in `style.css`:

- **Button** — `.btn` composes meaning (`.btn-primary`, `.btn-danger`, `.btn-ready`), width
  (`.btn-block`, `.btn-equal`) and compact text (`.btn-sm`) without caller-owned inner geometry.
  Variants and status: [Controls](frontend-contracts/components/controls.md).
- **Action menu** — Shared disclosure, geometry, focus, dismissal and caller boundaries follow the
  [ActionMenu contract](frontend-contracts/components/action-menu.md).
- **No back buttons**: page headers carry no „Zurück“ action. The bottom navigation, the desktop
  rail, area tabs and the browser history lead back. A sub-view without any other exit names its
  exit as a compact header action instead (Arcade spectating: „Beenden“).
- **Empty state** — Safe text, structured content, illustration, recovery and Legacy boundaries
  follow the [EmptyState contract](frontend-contracts/components/empty-state.md).
- **Primary collection** — `.primary-collection-section` gives the current collection of Events,
  polls, food orders and tournaments one shared main-card treatment. The title and primary action
  stay together in the card header. The card keeps the standard hairline border (no accent frame);
  an empty collection collapses to the shared one-row empty card from rule 8.
- **Area tabs** — use real route navigation, an active aria-current page state and
  the established responsive tab layout. Product-specific areas, routes and labels live in
  [Product rules](../docs/product/README.md).
- **Secondary page header** — `.more-subpage-header` with `.more-subpage-title-row` is the shared
  header for destinations reached through „Mehr“ or Admin. It keeps the page title and an optional
  trailing action on one stable, compact row. Untabbed destinations share
  the same first-card top edge as the untabbed main areas. On phone and laptop layouts,
  `.more-subpage-header--tabs` reserves a lower row for LAN Orga's tabs; at phone widths that
  reservation covers the wrapped two-row tab layout. Desktop Orga uses the opened page's title
  and the compact single-row header. Long content or browser zoom may still grow either header
  rather than clipping controls.
- **Untabbed page header** — a direct `.view-title` or `.page-title-row` reserves one compact touch-
  target-height row plus the standard section gap. This keeps the first content surface on the
  same top edge at phone and laptop widths; a trailing page action may share `.page-title-row`.
- **Card headings** — headings inside cards use `--font-size-lg`, bold weight and the card's
  standard top/left inset. `.grouped-page-section-title` aligns heading text and trailing actions
  to the same top edge; collapsible headers use the shared vertical centering described below.
  Long user-authored page titles wrap even within an unbroken word; `.page-title-row .view-title`
  owns their zero minimum width and wrapping so trailing actions remain inside the content pane.
  A contextual-help trigger keeps its full touch target through negative outer margin, so adding
  help never shifts only that heading
  downward.
- **Mode / setting choice** — choose controls by the decision shape: a select for
  three or more mutually exclusive named options (native, or the non-searchable Searchable select
  where its popup must match the app's dropdowns, as for the answer kind of Umfragen),
  a toggle for an either/or choice, a segmented
  pill only beside a competing primary CTA, and a checkbox for an independent on/off flag.
  Product-specific choices live in [Product rules](../docs/product/README.md).
- **Input** — plain `<input>`/`<select>`/`<textarea>` are styled globally by
  type selector; no class needed.
- **Placeholders** — a placeholder shows a concrete example or a format, never an instruction or a
  repeated label: no „z. B.“, no end punctuation and no ellipsis („Samstagabend“, „Rocket League“,
  `https://`, `TT.MM.JJJJ`). Searches read „<Objekt> suchen“ in the singular („Spiel suchen“). A
  placeholder may name what an empty field means („Unbegrenzt“, „Leer lassen für automatische
  Suche“). Fields without a visible label (compact value rows) use their short label instead.
  Every `input`/`textarea` placeholder is set in italics so it never reads as a real value.
- **Required fields** — mark required labels with `class="field-label is-required"`; the shared
  CSS adds the visual `*`. Optional fields remain unmarked, so `(optional)` is not used as a
  default label suffix. Keep the native `required` attribute on inputs where browser validation
  is required; the visual marker is not a substitute for validation semantics.
- **Number stepper** — every `input[type="number"]` is enhanced app-wide by
  `numberStepper.js` (no per-view wiring, same auto-enhancement approach as
  `icons.js`'s emoji replacement): a compact `.number-stepper-btn` pair
  overlays the input's own right-hand padding for click/tap increment and
  decrement — the same spot the native spinner used to occupy before it was
  disabled for space (see the `input[type='number']` exception above) — so
  every already-tuned narrow number field keeps its existing width. Mouse-
  wheel scrolling over a focused field no longer silently changes its value
  (the field blurs on wheel instead, so the page keeps scrolling normally
  underneath the pointer).
- **Card** — `.card`.
- **Badge** (status pill) — `.badge` + one of `.badge-playing` /
  `.badge-online` / `.badge-paused` / `.badge-offline`. Online reuses the
  accent color pair so it stays distinct from the green active-game state.
- **Chip** — `.chip` (generic pill, works on `<span>`, `<button>`, `<a>`).
- **List row** — `.list-row` (+ `.list-row-icon`, `.list-row-desc`) for
  Spieler/Spiele/Turniere lists and the "Mehr" hub.
- **Contextual help** — `.info-tooltip` with `.info-tooltip-trigger` and
  `.info-tooltip-panel`, rendered/wired through `infoTooltip.js`; works with pointer, keyboard and
  touch instead of relying on the native `title` attribute. It reveals on hover and on focus and is
  deliberately not a click-to-pin control and keeps the normal cursor (`cursor: default`, no pointer
  or help cursor on hover): hovering is enough on a pointer device,
  while focus is what a keyboard Tab and a touch tap produce, so the text stays reachable where there
  is no hover (phones). It closes on mouse-leave, blur, Escape or an outside pointer press; inside a dialog that Escape closes only the panel, never the dialog around it. A tooltip
  trigger always follows
  directly to the right of the visible text — or of the control — it explains, as its sibling and
  never inside it; it does not precede a checkbox or float independently at the far edge of a row.
  Its square 32px target keeps the glyph 12px from that element's edge in every type size — placement, geometry and panel behavior
  are binding in [InfoTooltip](frontend-contracts/components/info-tooltip.md). The optional
  `.info-tooltip-trigger--warning` variant
  (red instead of muted) marks the reason beside a currently disabled action, e.g. „Teams
  auslosen“/„Draft starten“ in Team formation.
- **Notification center** — presents personal notification state with text as well as visual
  treatment. Product lifecycles, actions and expiry rules live in
  [Product rules](../docs/product/README.md).
- **Navigation counter** — `.nav-badge` puts the number of new notifications and open To-Dos of an
  area on its navigation icon and disappears once the area is opened; geometry and accessibility
  follow the [Navigationszähler](frontend-contracts/components/nav-badge.md) contract.
- **Connection status** — `.connection-status` is the single global technical-state strip below the
  topbar. A short initial Socket.IO connection stays hidden to avoid startup flicker; offline and
  reconnect states remain visible with explicit German text until a confirmed reconnect hides the
  strip. The state uses the shared paused color pair and a local Lucide icon, never color alone.
- **Global search** — `.global-search` with `.global-search-results` and
  `.global-search-result`, wired through `searchPalette.js`; opens from the topbar or with
  `Strg/Cmd + K`, searches both areas and current app content without an external service, and uses
  `.search-target-highlight` to expose a concrete result after navigation.
- **Searchable select** — `.search-select` combines a text input with an app-rendered popup
  (`.search-select-list`) holding a `.search-select-results`/`.search-select-option` listbox. It replaces the browser's native
  unthemeable `datalist` popup for long game catalogs, keeps the selected value in the existing
  hidden input contract, filters while typing, caps long result lists locally and supports
  pointer, touch, arrow keys, Enter, Escape and visible focus. A background re-render keeps its
  state: focus restored by `viewRenderState.js` does not count as a new focus, so a closed list
  stays closed with its selection and an open list keeps the typed query. Inside a modal, the listbox stays
  within the modal's visible scroll boundary, opens above the field when that side has more room
  and keeps longer results locally scrollable. An option may carry a leading
  status icon (`icon`, `iconLabel`, `iconState`); the component then renders it both inside the
  collapsed control (`.search-select-value-icon`/`.search-select-status`, seated in the field's own
  left padding, which `.has-status-icon` reserves) and on every row of the open list
  (`.search-select-option-icon`). That is the point of the icon: the state is readable *while*
  choosing, which a native `<select>` cannot do inside its options. `iconState` only colours the
  icon — each one also carries the German state as `aria-label` and `title`, so meaning is never
  colour alone. Option sets without icons render exactly the markup they did before.
  With `searchable: false` the same component is a plain select for a few fixed choices
  (`.search-select.is-readonly`): the field is read-only, a click, Enter, Space or an arrow key
  opens every option, Tab alone never opens it and nothing filters. The list opens below the field
  in the shared dark style instead of the browser's own popup that overlays the field.
  A picker may additionally carry one pinned `action` (`.search-select-action`) — a command that
  leaves the picker instead of selecting in it, such as the topbar switcher's „Events & Gruppen
  verwalten“. It must read as a different kind of thing than the rows above it, because an action
  rendered as an option reads as one more entry to pick: it sits in the popup's pinned footer
  outside the `role="listbox"` element (`.search-select-results` holds the options and is the only
  part that scrolls), keeps its own footer surface behind a full-bleed divider, uses accent text
  with a leading icon and a trailing chevron, and is reachable with Tab while the list is open.
  It is never filtered away by the query, never becomes the field's value and reports through its
  own `onAction` callback rather than `onChange`.

- **In-card footer actions** — card-footer-actions separates actions from a long preceding
  list with a hairline and scrolls with its card. Product-specific callers live in
  [Product rules](../docs/product/README.md).
- **Collapsible section** — `.collapsible-section` uses a native `details` element with
  `.collapsible-section-header`, a count/status badge and `.collapsible-section-chevron`. It is the
  standard presentation for collapsed histories, completed tournament lists and closed order
  cards: a full bordered card whose chevron rotates when opened. Disclosure chevrons are the first
  element on the left, followed by the title and metadata; separate actions remain on the right.
  This applies to native section summaries and card/row disclosure buttons. Navigation rows use
  pointer hover and keyboard focus feedback instead of disclosure chevrons. Section-specific content lives in
  `.collapsible-section-content`; decorative heading icons are omitted.
  Disclosure headers and their expanded content are separated by spacing, without a horizontal
  divider directly below the header. This includes the shared Vote and poll card content.
  The header-to-content gap is `--space-3` (12 px), supplied once; nested content must not add
  another top inset. A list row keeps its own symmetric row padding after that gap.
  Every collapsible header vertically centers its title or title/metadata block, count/status and
  chevron, both closed and open, on phones and laptops. Text stays left-aligned. The shared
  `.collapsible-section-header` owns this alignment without view-specific selector lists; its
  `--tap-target-size` minimum height may grow for wrapped content. Button-based card and person
  disclosures follow the same centering rule within their registered geometry.
  Card surfaces alternate by nesting depth, independent of open state: the outer card uses
  `--bg-elevated`, its child card uses `--bg-elevated-2`, the next card uses `--bg-elevated`,
  and so on. This includes native sections, participant disclosures and button-based Match,
  Event, food-order and poll cards. A lone entity card follows its nesting depth even when it
  needs no collapse toggle. Flat person/item rows and informational inset boxes retain their
  own presentation.
- **Grouped page sections** — `.grouped-page-sections` stacks the page's major areas with the
  shared vertical rhythm. Every `.grouped-page-section` is a full-width `.card`; its visible
  heading lives inside the surface through `.grouped-page-section-title`, while filters and
  subordinate rows remain part of that same group. This is the default hierarchy for overview
  pages with several related datasets instead of headings that float between unrelated cards.
  Nested `.card` surfaces alternate the two elevated backgrounds with each additional card level.
  `.two-column-card-grid` keeps repeated cards in one column on phones and exactly two columns from
  `--bp-md`; a lone or final odd card spans the full row instead of leaving an accidental hole.
  Profile, Meine Statistiken and Admin are one column of full-width cards on every width: their rows
  carry one action or value each in a fixed right column, so a second page column adds nothing.
  The one exception is a Datenschutz event row with stored game-tracking data: „Daten löschen“
  sits left of the consent toggle (`.profile-row.has-action-pair`), which keeps the shared right
  edge and width; on phones the pair stacks inside the action column.
  Inside a card, a longer list of short rows (Admin's tools, readiness checks, invitation links and
  accounts) may fill two columns from `--bp-lg` with `.profile-rows-columns`, left column first like
  a RankedList. Home uses explicit priority rows whose repeated participant collection becomes three
  columns only in Desktop mode.
  Product-specific navigation, routes and layouts live in
  [Product rules](../docs/product/README.md).

Prefer composition of these primitives over view-specific copies. A new component
class needs a distinct reusable purpose; a one-page selector that merely restates a
base component is not a new component. Keep repeated row heights stable even when
optional descriptions differ in length, using the established line-clamp or reserved-
space pattern rather than content-dependent card heights.

## Icons and visual language

- New or changed interface icons must use the local Lucide-style helper in
  `server/public/js/icons.js` (`icon(...)` or a suitable specialized helper).
- Repeated domain meanings use `server/public/js/domainIcons.js` as their semantic source of truth
  across navigation-adjacent cards, cross-links, kiosk content and notifications. Empty states stay
  icon-free.
  Bottom navigation and the entries under „Mehr“ define the canonical view symbols; other
  appearances of one of those views must request the icon by its view key instead of choosing an
  icon locally. In particular, crossed swords mean an active tournament, scales mean team
  balancing, the activity pulse means Skill, the hamburger means a Sammelbestellung, and the trophy
  is reserved for rankings, results and wins.
- Do not use emoji, Unicode pictograms or external icon CDNs in navigation, headings,
  buttons, status badges, chips, empty states or toasts. The Respawn logo and the mascot
  illustration (`img/mascot.svg`, Home's no-players empty state) are the intentional brand
  exceptions; user-authored content such as game names may contain emoji.
- Colorful buttons (`.btn-primary`, `.btn-danger`, `.btn-ready`) carry text only — no leading
  icon; the color treatment already marks them as the significant action.
- Decorative icons are hidden from assistive technology. Icon-only controls require
  a German accessible name (`aria-label` or visible equivalent) and a discoverable
  tooltip where the action would otherwise be ambiguous.
- Keep icon size, stroke and alignment consistent with the surrounding base component;
  do not create local SVG variants for visual novelty.

## Interaction and accessibility

- Use semantic elements: `<button>` for actions, `<a>` for navigation and associated
  `<label>` elements for form controls. Do not simulate controls with clickable `<div>`
  elements.
- Every interactive element must be usable by keyboard and show a visible focus state. Elements
  that are only focused by script (`tabindex="-1"`, e.g. the view heading after navigation) are
  not controls and show no focus ring. Focus order
  follows the visual and logical order. Shared dialog focus and calendar keyboard/reflow behavior
  follow the
  [Modal](frontend-contracts/components/modal.md) and
  [DateTimeField](frontend-contracts/components/date-time-field.md) contracts.
- Status, validation and selection cannot be communicated by color alone. Pair color
  with German text and, where helpful, an icon or shape.
- Text meets WCAG 2.2 AA contrast against its actual background: at least 4.5:1, or 3:1 for large
  text (≥ 24px, or ≥ 18.66px bold). This includes text on gradients (measured at its weakest
  point), badge and chip labels, placeholders, counters and muted captions. Placeholders get an
  explicit color instead of the browser default. Control boundaries, focus rings and status
  shapes that carry meaning reach 3:1 against their surroundings.
- Form errors identify the affected field and explain how to recover. Disabled actions
  should remain understandable; do not silently ignore a click that appears available.
- Hover styles belong inside `@media (hover: hover)`. The default/touch state must not
  depend on hover, and controls must have a comfortably tappable hit area.
- Every animation and transition must have an effective global override under
  `@media (prefers-reduced-motion: reduce)`. Motion must not be required to understand
  a state change.
- Dynamic announcements such as errors or completed background actions use the
  established toast/live-region mechanism without repeatedly interrupting screen readers.
- Layouts must tolerate longer German text, user-provided names and browser zoom without
  clipping essential controls or creating horizontal page scrolling. Intentional
  horizontal content such as the tournament bracket remains locally scrollable.

## Usage examples

```html
<!-- Button variants -->
<button class="btn btn-primary">Anlegen</button>
<button class="btn btn-danger btn-sm">Löschen</button>

<!-- Card with tokenized spacing/typography instead of inline magic numbers -->
<div class="card stack">
  <div class="section-title">Spieler</div>
  <div class="row" style="gap:var(--space-2);">
    <span class="badge badge-playing">Spielt</span>
  </div>
</div>
```

```js
// JS views build HTML as template strings — tokens still apply via var(),
// including inside inline style attributes:
return `<div class="muted" style="font-size:var(--font-size-xs);margin-top:var(--space-2);">
  ${escapeHtml(text)}
</div>`;
```

## Do / Don't

| Don't | Do |
|---|---|
| `style="color:#2563eb;"` | `style="color:var(--accent);"` |
| `style="padding:16px;"` | `style="padding:var(--space-4);"` |
| `style="font-size:0.8rem;"` | `style="font-size:var(--font-size-xs);"` |
| `style="border-radius:999px;"` | `style="border-radius:var(--radius-full);"` |
| `const PALETTE = ['#5b8cff', ...]` in a new view file | Reference the semantic tokens (`var(--accent)`, ...); generated-player swatches live server-side in `testUsers.ts` |
| A new one-off `.my-thing-btn { padding: 6px 10px; }` override | Use `.btn` + `.btn-sm` (or `.chip`) as-is; only add a new component class if the existing ones genuinely can't express it |
| Guessing a breakpoint (`@media (min-width: 700px)`) | Reuse `--bp-sm/md/lg/xl`'s literal value, with a `/* --bp-x */` comment |

## When a value genuinely doesn't fit

Not every raw number is a bug. A value stays as a documented one-off when it's
tied to something specific that a shared token would distort. When in doubt:
if reusing the nearest token would look wrong, leave a short comment
containing `design-token-ok` and a reason instead of forcing it (see
"Automated check" below — that comment is also what tells the pre-commit
check this line is intentional).

The current, complete list of such exceptions in `server/public`:

- **The compact control rhythm** — base inputs pad `5px var(--space-3)` and
  `.btn` pads `6px var(--space-5)` (`style.css`). Together with
  `--control-line-height: 1.25` and the 32px minimum, single-line fields and buttons
  measure 31–33px; real wrapping grows without clipping. Textareas use rows/content
  and a minimum height. Native selects reserve the custom chevron separately.
  Package 2 implements this rhythm; normative geometry and variants remain in
  [Controls](frontend-contracts/components/controls.md).
- **Avatar sizes at `avatarHtml()` call sites** — real, intentional variety
  (18px inline chips up to 64px on the profile hero); see "Avatar sizes"
  above.
- **Three glow shadows** (topbar logo icon, the login-screen logo splash, the
  active nav icon) — each tuned to a different blur/alpha for a
  different-sized element; see "Shadows" above.
- **`.countdown-num-wrap`'s `4.5rem` padding** — blur headroom sized to the
  glow's own 3-sigma radius so GPU compositing never clips it; a spacing
  token would couple it to the wrong scale.
- **`.field-label`'s 2px left margin** — optical indent aligning the label
  with the input's inset text.
- **Paper-white surfaces** — the Scribble drawing canvas and the QR modal
  keep literal `#ffffff` regardless of theme (drawing convention and QR
  scan contrast respectively).
- **`.scribble-word-mask`'s 2px letter-spacing** — spreads the monospace
  underscore blanks so single letters stay countable.
- **Bracket layout constants** (`--bracket-*` on `.bracket-tree-wrap`) —
  match-box geometry for the connector math, scoped to the bracket and
  deliberately not part of the global spacing scale.

Everything else that was off-scale (values like 6px, 10px, 14px sitting
between two spacing steps) has been rounded onto the scale.

## Known deviations being migrated

The rules above are binding for new and changed UI. The current implementation still deviates in
the following places; each is fixed in its own change and then removed from this list. Do not copy
these patterns into new work.

- **Primary-button contrast** — `.btn-primary` (`style.css`) still paints white text on
  `--accent-gradient` (about 3.4–3.7:1), and `.btn:hover` brightens every button including the
  primary one. Target: `--accent-gradient-strong` with shadow-only hover feedback on gradient
  buttons (rule 10).
- **Several gradient actions per view** — after a tie, `views/votes.js` shows „Abstimmung
  starten“ and „Stichwahl starten“ both as gradient buttons. Target: one page action with the
  gradient, the other as a neutral compact button (rule 10).
- **Notification banner on the gradient** — `.notification-highlight` (`style.css`,
  `notificationBanner.js`) paints the small direct-link title in `--text` on `--accent-gradient`,
  about 2.7–3.5:1 at the gradient stops, and on the vote page it appears next to the gradient
  page action „Abstimmung starten“. Target: a neutral, high-contrast banner — `--text` on
  `--bg-elevated` (about 14.7:1) with the brand gradient only as a narrow non-text edge, the
  non-text use that "Colors" allows for `--accent-gradient` — so it never reads as a second gradient action beside the page action (rule 5). The
  "brand-gradient direct link" wording in
  [`navigation-and-account-rules.md`](../docs/product/navigation-and-account-rules.md)
  "Benachrichtigungszentrum" is updated in the same change.
- **Gradient as selection** — about 16 call sites mark a selected tab, mode, tool or choice by
  adding `btn-primary` (for example the Katalog/Vorschläge/Alle tabs in `views/gameCatalog.js`
  and the Scribble tools). Target: `--text` on `--accent-bg` with an accent border or inset
  outline, as in `.chip.is-active` (rule 5).
- **Stretched desktop views** — at `--bp-xl` in Desktop mode most views are one column of cards up
  to 1600px wide, and the game catalog shows one tall card per game. Target: rule 15.
- **Phone shell in half-screen windows** — Automatic layout shows the side rail only from
  `--bp-xl`; between `--bp-lg` and `--bp-xl` the bottom navigation and „Mehr“ menu appear on the
  desktop. Target: desktop navigation for that range in Automatic mode with a fine pointer and
  enough height, keeping the Laptop choice, the short-window fallback and touch target sizes
  (rule 15).
- **Raw stacking values** — `z-index` uses about 19 raw literals; a toast (100) currently covers
  dialog content (50). Target: the layer scale in "Layers".
- **Placeholder color** — `::placeholder` sets only `font-style`, so placeholders use the browser
  default (about 3.2:1 on `--bg-elevated-2`). Target: an explicit token color (contrast rule).
- **Toast-only form validation** — the food-order item form reports missing fields only through
  toasts. Target: inline field errors ("Interaction and accessibility").

## Automated check (pre-commit)

`.githooks/pre-commit` runs the design-token check described here and the staged
[component-contract check](frontend-contracts/README.md#snapshot-komponentencheck-paket-5)
automatically on every commit (installed via `npm install` → the `prepare` script wires git to
the tracked hook). The component check requires the server dependencies to be installed. Color,
typography and radius rules in `server/scripts/check-design-tokens.js` look at the
**added lines** of the staged diff under `server/public/**/*.{css,js}`. The
cleaned spacing and responsive-breakpoint contracts additionally cover the
complete frontend snapshot, so a later edit cannot quietly reintroduce legacy
off-scale padding or remove a required breakpoint annotation elsewhere.

It checks the complete frontend snapshot for references to undefined CSS custom
properties, hardcoded `gap`/`padding`/`margin` values and unannotated
width/height media queries: the full staged Git index locally and the full committed `HEAD` tree
with `--base-ref` in CI. It never mixes either snapshot with unrelated unstaged
working-tree changes. A property set dynamically with `style.setProperty(...)`
counts as defined; a `var(--name, fallback)` reference is also valid without a
global definition because it has an explicit recovery value. This full-state
check also catches removal of a definition that is still referenced elsewhere.

For the added lines in the staged or branch diff, it additionally blocks:
- a hardcoded hex color outside a `--token: #...` definition itself,
- a hardcoded `font-size`/`font-weight`,
- a hardcoded `border-radius`,

unless the value already exists as a `var(--...)` reference.

For a genuine, deliberate exception (see above), add a comment containing
`design-token-ok` on the same line, e.g.:

```css
border-radius: 2px; /* design-token-ok: scaled to this bar's own height */
```

Run it manually any time with `npm run check:tokens` (from `server/`). It
does **not** check colors/spacing outside `server/public` (e.g. `agent/`),
and it does not check `box-shadow` values — glows legitimately need different
geometry for different elements. Media-query literals remain necessary because
CSS custom properties cannot be used in conditions; the checker requires the
matching `/* --bp-* */` reference, or a same-line `design-token-ok` reason for a
domain-specific device breakpoint such as the kiosk dashboard.

Because the local script reads the staged diff and full staged index, an unstaged
change produces no finding and cannot block an unrelated commit. Before relying on
the result, review the complete working diff as well. Do not stage unrelated user
changes merely to make the checker inspect them. CI or review should run the same
command on the intended change set; the same-line `design-token-ok` escape hatch
always requires a concrete reason, never a generic suppression.

GitHub Actions checks the full branch range with
`npm run check:tokens -- --base-ref <base-sha>`. The explicit base is required in CI:
a clean checkout has no staged diff, so the default pre-commit mode would otherwise inspect
nothing and produce a misleading success.

## UI review checklist

- [ ] Existing tokens, helpers and base components are reused where appropriate.
- [ ] Page hierarchy follows main group → nested card → stable row without repeated wrappers or
  detached headings.
- [ ] Repeated content uses the intended one-/two-column grid and an odd final entity has an
  explicit, domain-appropriate width.
- [ ] Explanations are either removed as redundant or placed in contextual help immediately to the
  right of the text they explain; display-only views carry no info tooltips.
- [ ] Primary actions are compact header buttons, submits are right-aligned, and no button or red
  action spans the full card width without a documented reason.
- [ ] Results use the „Win“ chip, muted losers and one trailing „+“/pencil slot (Match cards: an
  „Aktion“ menu entry) with the shared compact result dialog.
- [ ] Selection lists are alphabetical, offer one bulk toggle and a visible named search field,
  and touch layouts have an alternative to drag and drop.
- [ ] No accent rail or accent frame is used as decoration.
- [ ] Related controls share height and baseline; compact actions do not stretch their data rows.
- [ ] No new raw color, spacing, radius or font values exist without a documented
  `design-token-ok` reason.
- [ ] Icons come from `icons.js`; icon-only controls have accessible German names.
- [ ] Loading, empty, error, disabled and long-content states remain clear and stable.
- [ ] The flow works with keyboard, visible focus, pointer and touch interaction.
- [ ] Meaning is not color-only; reduced-motion and hover media rules are respected.
- [ ] Desktop layouts were checked first (1920 and 1440px, and a half-screen window of about
  960px), then phone width, including browser zoom and long German text.
- [ ] Wide layouts follow rule 15: parallel panes or a readable width instead of stretched single
  cards; headings, state and actions stay within one glance; compared or rated records are dense
  rows.
- [ ] At most one gradient action per view; other card actions are neutral compact buttons;
  selected states use `--text` on `--accent-bg` with an accent border or outline, never the
  gradient.
- [ ] Text contrast reaches 4.5:1 (large text 3:1) in every state, including hover and focus, text
  on gradients, badges and placeholders.
- [ ] Stacking follows the layer order; dialog validation errors appear inline at the field, not
  only as a toast.
- [ ] `check:tokens`, build, unit/integration tests and E2E tests are green, or the
  unexecuted check and its remaining risk are explicitly reported.
