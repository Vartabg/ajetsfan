import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PUSH_ATTEMPTS = 4;
// About two minutes, against eleven for the browser suite, so the next push has a much
// smaller window to be overtaken. Each side of the merge already passed the browser suite.
const RECHECKS = [['ci', '--no-audit', '--no-fund'], ['run', 'test:data'], ['run', 'lint'], ['run', 'build'], ['run', 'test:performance']];

/**
 * Commit the staged snapshot and push it. If another change landed on the branch meanwhile,
 * replay the snapshot on top of it, run the quick checks on the result and push again.
 * Never forces a push. A change to the same data files conflicts and leaves the run unpublished.
 * Discards other uncommitted edits when it replays, so run it only in a disposable checkout.
 */
export function publishSnapshot({ branch, message, cwd = process.cwd(), attempts = PUSH_ATTEMPTS, log = console.log,
  recheck = () => { for (const args of RECHECKS) execFileSync('npm', args, { cwd, stdio: 'inherit' }); } }) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  let base = git('rev-parse', 'HEAD');
  git('commit', '-m', message);
  const snapshot = git('rev-parse', 'HEAD');
  for (let attempt = 1; ; attempt++) {
    try {
      git('push', 'origin', `HEAD:refs/heads/${branch}`);
      return { commit: git('rev-parse', 'HEAD'), attempts: attempt };
    } catch (error) {
      git('fetch', 'origin', `refs/heads/${branch}`);
      const latest = git('rev-parse', 'FETCH_HEAD');
      // Nothing new landed, so the push failed for another reason, such as access.
      if (latest === base) throw error;
      if (attempt === attempts) throw new Error(`${branch} kept moving; the snapshot was not published after ${attempts} attempts.`);
      log(`${branch} moved to ${latest} during the checks. Replaying the snapshot on top of it.`);
      git('reset', '--hard', latest);
      try { git('cherry-pick', snapshot); }
      catch {
        git('cherry-pick', '--abort');
        throw new Error(`The snapshot conflicts with ${latest} and was not published. The next run starts from the new ${branch}.`);
      }
      recheck();
      base = latest;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [branch, message] = process.argv.slice(2);
  if (!branch || !message) throw new Error('Usage: publish-snapshot.mjs <branch> <commit message>');
  try {
    const { commit, attempts } = publishSnapshot({ branch, message });
    console.log(`Published ${commit} on push attempt ${attempts}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
