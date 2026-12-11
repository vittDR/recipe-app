// The build number both apps show at the bottom of Us › App settings
// (web/vite.config.ts, mobile/app.config.js): one more for each change merged
// into main (its first-parent commits), counted from 100 for the change that
// brought it in. Without git history (a copy, or a fetch that fails), the
// commit instead, or "dev".
const { execSync } = require('node:child_process');

const FIRST = { commits: 169, build: 100 };

function buildNumber() {
  const git = (args) => execSync(`git ${args}`, { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    // Cloudflare Pages and EAS may clone only the last commits: fetch the rest to count them.
    if (git('rev-parse --is-shallow-repository') === 'true') git('fetch --quiet --unshallow');
    const count = Number(git('rev-list --count --first-parent HEAD'));
    if (count >= FIRST.commits) return String(FIRST.build + count - FIRST.commits);
  } catch {
    // Below: the commit.
  }
  const sha = process.env.CF_PAGES_COMMIT_SHA ?? process.env.EAS_BUILD_GIT_COMMIT_HASH;
  return sha ? sha.slice(0, 7) : 'dev';
}

module.exports = { buildNumber };
