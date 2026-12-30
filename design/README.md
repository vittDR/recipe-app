# Household Warm v2

The design system for our household dinner app: decide tonight's dinner together by swiping, then get the groceries sorted. The app is in French. It should feel warm and a little playful, like a good kitchen, never like a form.

v2 replaces v1. It adds colour by meaning, the decided/waiting states, sheets, chips with a softer selected state, and the rules we learned from review.

## Principles

1. **One main action per screen.** It is the terracotta button (`accent`). Everything else is secondary: a white button, a text link, or a compact button inside its card.
2. **Cut copy that explains.** No sentence that describes how the app works ("puisque…", "on exclut aussi…", "un seul deck à la fois"). If a label needs a paragraph, the design is wrong. Empty states can be empty.
3. **Smart defaults, silently.** Prefill from habits and the catalog (deck settings, units, tags, "probably at home") and never announce it ("Préréglé d’après vos mardis" was cut).
4. **Colour means something.** Paper and white carry the screen. Each colour has one job (below) and is used as a soft surface for a whole block, never as a random tint per icon.
5. **Fewer kinds of UI per screen.** If a screen mixes thumbnails, pills, date tiles and buttons in every row, it is a "Christmas tree": strip it to text, one control per row.

## Colour = meaning

| Colour | Tokens | Means |
| --- | --- | --- |
| Terracotta | `accent`, `accent-soft`, `accent-wash`, `accent-dash` | Ce soir, the main action, selection, switches on, reminders (dashed `accent-wash` block) |
| Sage | `sage`, `sage-strong`, `sage-soft` | Courses, "à la maison", done / cooked |
| Iris | `iris`, `iris-strong`, `iris-soft` | P, the partner: her avatar, her progress, her allergies |
| Star | `star`, `star-soft`, `star-text` | The "indispensable" star only. Never a background block |
| Paper & ink | `paper`, `surface`, `sunken`, `ink`, `ink-2`, `muted` | Everything else |

You (V) are `person-1`. Grey-only screens feel sad: a home screen should carry at least one coloured block (a hero in `accent`, groceries in `sage-soft`).

## Type

The system font (SF Pro). Titles bold with tight tracking (`title-l` 32, `title-m` 28, `title-s` 22, `section` 20), body 16, labels 13 semibold in `muted`. Sentence case everywhere, no capitals for labels. Numbers in tabular figures where they line up.

## Layout

- 390pt frame, `space-7` (20px) side gutter, blocks separated by `space-5` (14px).
- Tab screens: overline + `title-l` header, content, then the floating glass tab bar 26px from the bottom. Four tabs: Ce soir (steaming bowl), Recettes (book), Courses (basket), Nous (people).
- Detail pages: full-bleed photo (300px) with glass round buttons; the content sheet overlaps it by 28px with `radius-2xl` corners. One vertical scroll, no tabs: ingredients, then steps.
- A tab screen's main action floats just above the tab bar, the content fading out under it (`Screen`'s `floating`), rather than sitting at the end of a list.
- Back is always top left, above the title: on a screen and on a sheet's inner step alike.
- Choices and options live in bottom sheets: grabber, `title-s`, optional one-line callout, content, one primary button at the bottom.

## Content

- French, `vous`, short. Buttons say what happens: "Lancer le deck", "Ajouter les ingrédients aux courses", "Commencer à cuisiner".
- Labels are questions or nouns: "Qui mange ?", "Temps", "Envie", "Vos oui · 4".
- People are named. Before anyone joins, name the household.
- Quantities: number + unit, French units (g, ml, c. à s., gousses, pcs).

## Iconography

Line icons, 24px grid, 2–2.2px stroke, round caps and joins, drawn in `ink-2` (or the meaning colour on a tinted block). Filled glyphs only for heart (like), star (indispensable) and sparkle (smart suggestion). No emoji. Icon tiles are 34px, `radius-md`, filled with the soft colour of their section (all Courses rows sage, all Notifications rows accent): never one colour per icon.

## Motion & feedback

Every interaction answers the touch. Nothing changes on screen without a visible response.

- **Every tappable thing has a pressed state:** buttons, icon buttons, chips, rows, tabs, toggles, links and photos that open something. The default is `Press` (mobile `components/ui.tsx`): it dims to 70% and shrinks to 97% while held. A raw `Pressable` that can't use it takes `PRESSED`, or for a row or tab a `sunken` background. A selected item still reacts when pressed.
- **Every change of screen or state is animated:** screens slide in and out, sheets rise, items appear and leave. No hard cuts.
  - Steps of one flow (onboarding up to the taste quiz) slide in from the right and back out to the right.
  - A new flow (the taste quiz, the end of onboarding) and landing screens (welcome, the app after onboarding) fade.
  - Signing out (or deleting the account) shows a loader in its button, then goes back to welcome: the screen slides out to the right.
  - Back always looks like back: the screen leaves to the right, even when the step before wasn't in the history.
  - The app's own screens slide in from the right, on phones and on the web alike.
  - A running deck grows out of its card on Ce soir: Ce soir fades to paper around the card, which grows into the top card while the rest of the deck rises in. Its × puts it back: the card shrinks into its place and Ce soir fades in around it. A deck just dealt opens with the deal loader's reveal instead, and its × slides it out to the right.
  - The steps of a sheet (a list, then the calendar for one of its rows) slide like screens, in from the right and back out to the right, while the sheet's height follows (`SheetSteps`). Content never swaps in place.
  - Opening a deck's picks (or a shared deck's matches) from Ce soir, and closing them, pushes the two screens sideways; the tab bar leaves and comes back with Ce soir.
  - The tab bar shows on the four tabs only. Everything else opens in front of it (dealing, swiping, picks, matches, the results) and has its own way back. When a deck is dealt or opens from its card, the bar sinks off the bottom, and rises on the way back.
  - The calendar's month comes in from the side of the arrow; a day's selection fades in.
  - A selection moves or fades, never jumps: the tab bar's pill and a segmented control's thumb slide to the new choice, a chip's soft fill fades in, a checkbox fills from the middle (`useOn`, `useSlidingThumb`).
  - A screen that is ready doesn't wait for the server: a deck for one shows its picks as the last card leaves, and saves behind.
  - An item added to a list or a row of chips fades in while the others make room; a removed one fades out while they close up (`List` does it for its rows, `ChipRow` for chips). Not when the screen first opens.
- **When the right animation isn't obvious, ask** before picking one (slide, fade, rise from the bottom, none).

## Components

Button, Chip, Card, ListRow, Controls, Avatar, WeekStrip, SwipeCard, Sheet, TabBar. Each has a preview and a README with its rules.
