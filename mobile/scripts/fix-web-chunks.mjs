// Run after `expo export --platform web`. The chunks of dynamic routes are
// named after their file ("[id]-<hash>.js", "[code]-<hash>.js"). Browsers
// request them as "%5Bid%5D-…", and EAS Hosting doesn't decode that: it answers
// with index.html, so opening a deck or a recipe fails ("Unexpected token '<'").
// This renames those chunks without brackets and rewrites the references.

import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.argv[2] ?? 'dist', '_expo/static/js/web');
const files = readdirSync(dir);
const renames = files
  .filter((f) => /[[\]]/.test(f))
  .map((f) => [f, f.replace(/\[/g, '_').replace(/]/g, '_')]);

for (const [from, to] of renames) renameSync(join(dir, from), join(dir, to));

for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const path = join(dir, f);
  const before = readFileSync(path, 'utf8');
  let after = before;
  for (const [from, to] of renames) after = after.split(`/${from}`).join(`/${to}`);
  if (after !== before) writeFileSync(path, after);
}

console.log(`Renamed ${renames.length} chunk(s): ${renames.map(([, to]) => to).join(', ') || 'none'}`);
