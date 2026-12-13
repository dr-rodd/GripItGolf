---
name: green-dot-ui
description: "Use for any UI, styling, layout, component or copy change in Green Dot."
---

# Green Dot UI

The house rules for how Green Dot looks, moves and talks, cut down to what you
check before and after a UI change. This is a checklist, not the source:

- **The rules:** [`docs/style-guide.md`](../../../docs/style-guide.md) — wins
  over everything else, this file included. (`docs/design-system.md` only
  points there.)
- **The tokens in code:** [`app/globals.css`](../../../app/globals.css)
- **Why a rule exists:** [`docs/design-history.md`](../../../docs/design-history.md)
- **Ross's decisions (D-numbers):** [`docs/design-brief.md`](../../../docs/design-brief.md)
- **Wording, item by item:** [`docs/copy-review.md`](../../../docs/copy-review.md)
- **The parts:** `app/components/ui.tsx`

If a rule here and the style guide disagree, the style guide is right and this
file is stale — fix this file. If the style guide and the code disagree, one of
them is a bug.

## Two surfaces, two first screens

- **Members app = phone first.** Everything outside `/clubhouse` — trips,
  events, run challenges, `/home`, `/club/[slug]`. Design and check at
  **390×844** first: a phone, outdoors, one hand, daylight glare. Content
  columns sit around `max-w-md`/`max-w-lg`. Desktop just has to not break.
- **Clubhouse = desktop first.** `/clubhouse/[slug]/…` (`ClubhouseShell.tsx`).
  Check at **1440×900** first: a 240px sidebar (`lg:w-60`), content up to
  1200px (`max-w-[1200px]`), grids, hover and focus states (`.ch-*` classes).
  Below 1024 (`lg`) the sidebar folds to a bar and **every section still works
  on a phone** (D264 — nothing says "Open this on a computer"). House look; the
  club's colour and crest appear only at the sidebar head (D203), never its art.

## Off limits — do not change without Ross deciding it on purpose

1. **The emerald dot and the wordmark** (`app/components/Wordmark.tsx`,
   `MorphWordmark.tsx`, `.gd-mark`). Supplied artwork: never recoloured,
   redrawn, resized out of proportion or animated differently. A new logo is
   coming; until then it is frozen (D2).
2. **The cream background.** `cream` `#F6F4F0` / `#1B1510` dark, with the
   grain (`paper` utility, `--gd-grain`). No white or grey page, no flat
   `bg-cream` over the grain on a full-page wrapper, sticky bar or sheet.
3. **The scoring screen layout** — score entry (`app/scoring/LiveScoringFlow.tsx`),
   the match card (`match/[matchId]/card`). Used mid-round; changes last and
   least. Held by `test:scorecard`.
4. **The leaderboard layout** (`leaderboard/TripLeaderboardClient.tsx`, the
   board's columns and pinned total). Frozen by D2. Held by `test:leaderboard`
   and `test:golden`.

If a task seems to need one of these changed, stop and say so — don't do it.

## MUST rules, each with its check

### Colour

- **Tokens only.** Use `cream surface ink bark accent accent-deep rust
  rust-deep gold gold-deep side-a side-b` and the named mixes `line
  line-strong tint accent-tint disabled-bg disabled-fg gold-tint bark-tint`.
  *Check:* the diff has no hex colour, no `gray-*`/`slate-*`/`zinc-*`, no
  retyped opacity like `border-bark/12` or `bg-ink/5`, and never `#C9A84C`.
- **One emerald action per screen.** *Check:* at most one `Button
  variant="primary"` (or `shadow-cta`) visible per screen. `Segmented` is
  never emerald.
- **Results:** gold for winning only, emerald up/under par, bark down, solid
  bark lost — **never red/rust for over par**. Always through
  `lib/resultTone.ts`. *Check:* no `text-rust`/`bg-rust` on a score; rust is
  loss-and-errors only. Match play sides use `lib/matchSides.ts` (red/blue).
- **Emerald text under 24px is `accent-deep`.** *Check:* no `text-accent` on
  small text.
- **No gradients, no glows** (exceptions are listed in style guide §8).
  *Check:* no `bg-gradient-*`, `linear-gradient`, coloured `drop-shadow`.
- **Ink below 65% only on 24px+ text.** *Check:* no `text-ink/50` on body text.
- **Team-colour dots wear `ring-1 ring-line-strong`.**
- **Dark mode is the same tokens.** *Check:* screenshot both themes; no
  `dark:` overrides with literal colours.

### Type

- **Three fonts, three jobs.** Schibsted Grotesk 700 for titles via `t-h1`
  (32) / `t-h2` (23) / `t-card` (18); Archivo for every other word
  (`t-body` 17, `t-label` 15, `t-cap` 15); Bespoke Serif **only** for names
  and numbers on boards, cards and standings, asked for by name (`font-serif`
  or `t-data` 16). *Check:* no `font-[family-name:var(--font-display)]` at a
  hand-picked size; serif never inherited onto UI text.
- **Nothing under 13px.** *Check:* no `text-xs`, no `text-[11px]`/`[12px]`.
- **No uppercase, no letter-spacing** except `t-eyebrow` (table column
  heads only) and `t-code` / `.field-code`. *Check:* no `uppercase`,
  `tracking-*` elsewhere.
- **Sentence case** for labels, buttons, card titles. Title Case only for
  named screens (Trip Setup, Trip Settings, Event Hub, Green Dot Run).
- **Every page title is `PageTitle`** (D339) — never a bare `t-h1` page title.

### Shape and depth

- **Radius by name:** `rounded-card` 20 · `-button` 16 · `-field` 14 ·
  `-tile` 12 · `-tag` 6 · `-sheet` 24. **No fully round pills** (D338): chips
  are tiles, status pills tags. Only toggle tracks, dots and round icon
  buttons are `rounded-full`. *Check:* no `rounded-full` on a chip or pill;
  no `rounded-lg`/`-md`/`-xl` on new work.
- **Four shadows only:** `shadow-raised`, `shadow-floating`,
  `shadow-floating-up`, `shadow-cta` (+ `-pressed`). *Check:* no
  `shadow-md`/`-lg`/arbitrary `shadow-[…]`.
- **Raised cards keep their 1px `line` hairline** (sunlight eats shadows).
- **Use the parts; never restyle them from outside.** `Card`/`cardClass`,
  `Button`, `IconButton`, `BackButton`, `Field`/`FIELD`, `chipClass`,
  `optionClass`, `Segmented`, `Toggle`, `Pill`, `PageTitle`, `SectionHeader`,
  `ListGroup`/`ListRow`, `EmptyState`, `WizardShell`, `CourseName`. *Check:*
  no second `bg-`/`border-`/`p-`/`flex` stacked on a part's class — pass a
  parameter (`dense`, `compact`, `shape`, `variant`) instead. No card in a card.
- **Every create flow wears `WizardShell`.**

### Spacing and touch

- Page gutter **16** (`px-4`). Section gap **28**. Card padding **16**.
  Label→field **8**. Field→field **20**. *Check:* entry screens use these.
- List rows **≥ 56** tall (rich rows 64–72). Touch targets **48**; 44 only
  for an icon button inside a dense row. *Check:* measure tappables in the
  390 screenshot.
- Dense screens (leaderboard, scorecards, bracket, score entry) keep their
  own 4–16px.
- **Every bottom bar carries `hide-with-keyboard`.** Bottom bars are drawn by
  a layout, never a page (tab bar, club footer).

### Motion

- **Curve:** the putt curve `--gd-ease` / `ease-putt`
  (`cubic-bezier(0.16, 1, 0.3, 1)`); `ease-out` for fades and colour. **No
  springs, bounce or overshoot** — except the pop-out, played only through
  `app/components/popOut.ts`.
- **Durations** (style guide §6): press 120ms (`.press`, scale 0.97) · tab
  150 · toggle 160 · chip/segment 150 · page arrive 200 · sheet up 280 ·
  wizard step 340 · pop-out 720 open / 280 close. **Nothing answering a touch
  over 400ms**; repeating breaths 900ms–2s. *Check:* any new `duration-*` or
  `ms` value is in this list or ≤ 400.
- **Every animation has a Reduce Motion version.** *Check:* new keyframes
  have a `prefers-reduced-motion` rule saying what replaces them.
- **A number being read never moves** — a live score flashes colour only.
- `CountUp` and `DotBloom` only in the files `test:branding` allows.

### Copy

- **Calm errors:** "Could not X — try again", in `rust-deep`, right under the
  thing that failed. Never "Failed to…" or "Please…".
- **One line of help**, 12 words or fewer; a hint never repeats its heading.
- **Labels are nouns, buttons are verbs.** Facts, not explanations
  ("Stableford · Running total · 90% handicap").
- **Names:** a trip's *lead player*, an event's *event organiser*, a
  challenge's *organiser*; *Trip Setup* the screen, *Trip Settings* the drawer;
  a *leaderboard* (never "competition" for the object).
- Em-dashes, British spelling, exclamation marks and Title Case buttons are
  open with Ross (`copy-review.md` X-04/06/08/09) — don't apply them wholesale.

## Before you report done

1. `npm run test:branding` (and `test:scorecard` / `test:leaderboard` if
   anywhere near them), plus `npm test`, typecheck and build per
   `docs/testing-and-data.md`.
2. Invoke the **ux-reviewer** agent on the affected routes (members routes at
   390×844, Clubhouse routes at 1440×900; both get both). Fix every FAIL it
   reports, or say why not.
3. If you changed a rule on purpose, update `docs/style-guide.md` and the
   matching `test:branding` section in the same change.
