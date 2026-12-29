# Sheet

Options and secondary decisions open in a bottom sheet over a `scrim`.

- `paper` background, `radius-2xl` top corners, grabber, `title-s` title, at most one line of callout.
- Content: labelled chip groups, checklists or a search plus list.
- One primary button at the bottom, named after the outcome ("Lancer le deck", "Ajouter 10 articles"). Lists that only select confirm with "OK" in the title row instead.
- A second step inside a sheet has a round back button top left, above its title (`SheetHeader`'s `onBack`). The right of the title row is for ✕ and "OK" only.
- Steps change through `SheetSteps`: they slide, and the sheet's height follows. A step with a search passes `full`, so the sheet doesn’t jump as results come and go.
- A month grid is always six weeks tall, so the sheet doesn't change height from one month to the next.
- Used for: deck settings, envies, "Qu’avez-vous déjà ?", allergies, time, recipe details.
- Motion: slides up over a fading scrim; closes by sliding back down (Escape, a tap on the scrim, the close button, or a drag down from the top of its content), keeping its content until it is off screen.
