# ListRow

Rows live inside a card, separated by `line` hairlines.

- **Ingredient**: quantity in a fixed 84px column (semibold, no wrap), name, optional sage home icon for "probably at home". No tags per row on recipe pages; the legend sits once under the card.
- **Checklist** ("Qu’avez-vous déjà ?", allergies, days): 24px round check on the left. Unchecked = `line-strong` ring. Checked = `sage` when it means "I have it", `accent` when it means "selected". Owned items turn `muted`.
- **Settings**: 34px icon tile in the section's soft colour, title 15px semibold, value in `muted` (a count, "12/12 possédés", never the list of what's inside), chevron in `faint`.
- Long names wrap to two lines; controls on the right never shrink.

## Rule: card titles are bold

A settings row (an icon tile) and any row with a meta line under its title are card headings. Its title is **semibold (600)**, the meta `muted` under it. This is enforced by `ListRow`, not left to each screen:

- Pass the title as a **string**; `ListRow` applies the weight (mobile: `weight="600"` when `tile` or `meta` is set; web: `.list-row__title--heading`).
- Need a tag beside the title ("Le plus rapide")? Use the `badge` prop. Never build the title as custom JSX to fit a tag in — that drops the heading weight.
- Rows with neither (checklists, groceries, ingredients) keep the regular body weight.
