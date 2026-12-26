// Agent workflow pre-flight: is DATA_PR_TOKEN usable? Runs before the agents (scout.yml, refresher.yml).
// Env: DATA_PR_TOKEN (the secret), REPO (owner/name), DRY ("true" for test runs, which only warn).
// Fails the job when the token can't open the data PR; warns in the run (annotation + summary) when it expires
// within two weeks. Needs only the token's Contents and Pull requests permissions. Never prints the token.
import { appendFileSync } from 'node:fs';
import { assessToken } from './lib/data-token.ts';

const token = process.env.DATA_PR_TOKEN ?? '';
const repo = process.env.REPO ?? '';
const dry = process.env.DRY === 'true';

function summary(line: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

async function main() {
  if (!repo) throw new Error('REPO is not set');
  let status = 0;
  let expiration: string | null = null;
  if (token) {
    const res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
      },
      signal: AbortSignal.timeout(20_000),
    });
    status = res.status;
    expiration = res.headers.get('github-authentication-token-expiration');
  }
  const v = assessToken({ status, expiration, now: new Date() });
  summary(`**Data token:** ${v.message}`);
  if (!v.ok) {
    console.log(dry ? `::warning::${v.message} (Test run: carrying on.)` : `::error::${v.message}`);
    if (!dry) process.exit(1);
    return;
  }
  console.log(v.message);
  if (v.expiringSoon) {
    console.log(`::warning title=Renew DATA_PR_TOKEN::${v.message}`);
  }
}

main().catch((e: Error) => {
  console.log(`::${dry ? 'warning' : 'error'}::Checking DATA_PR_TOKEN failed: ${e.message}`);
  if (!dry) process.exit(1);
});
