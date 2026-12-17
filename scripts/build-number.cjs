// The build number the app shows at the bottom of Us › App settings
// (mobile/app.config.js): one more for each change merged into main (its
// first-parent commits), counted from 100 for the change that brought it in.
//
// In order:
// 1. BUILD_NUMBER, when set (letters, digits, ".", "-", "_"): taken as is, and
//    git isn't touched. CI sets it, so its bundles don't fetch the whole history.
// 2. The count from git. In a shallow clone (Cloudflare Pages) the rest of the
//    history is fetched once to count it, unless BUILD_NUMBER_NO_FETCH=1.
// 3. Without git history (EAS builds an archive, or a fetch that fails), the
//    commit (CF_PAGES_COMMIT_SHA, EAS_BUILD_GIT_COMMIT_HASH, GITHUB_SHA), or "dev".
const { execSync } = require('node:child_process');

const FIRST = { commits: 169, build: 100 };

let cached;

function fromGit() {
  const git = (args) => execSync(`git ${args}`, { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    if (git('rev-parse --is-shallow-repository') === 'true') {
      if (process.env.BUILD_NUMBER_NO_FETCH === '1') return null;
      git('fetch --quiet --unshallow');
    }
    const count = Number(git('rev-list --count --first-parent HEAD'));
    if (count >= FIRST.commits) return String(FIRST.build + count - FIRST.commits);
  } catch {
    // Below: the commit.
  }
  return null;
}

function buildNumber() {
  if (cached) return cached;
  const given = process.env.BUILD_NUMBER;
  if (given && /^[\w.-]{1,40}$/.test(given)) return (cached = given);
  const counted = fromGit();
  if (counted) return (cached = counted);
  const sha = process.env.CF_PAGES_COMMIT_SHA ?? process.env.EAS_BUILD_GIT_COMMIT_HASH ?? process.env.GITHUB_SHA;
  return (cached = sha ? sha.slice(0, 7) : 'dev');
}

module.exports = { buildNumber };
