// Agent workflow pre-flight: is DATA_PR_TOKEN usable? Runs before the agents (scout.yml, refresher.yml).
// Env: DATA_PR_TOKEN (the secret), REPO (owner/name), DRY ("true" for test runs, which only warn).
// Fails the job when the token can't open the data PR; opens one reminder issue when it expires within two weeks
// (needs the token's Issues permission; without it, a warning only). Never prints the token.
import { appendFileSync } from 'node:fs';
import { assessToken, reminderTitle } from './lib/data-token.ts';

const token = process.env.DATA_PR_TOKEN ?? '';
const repo = process.env.REPO ?? '';
const dry = process.env.DRY === 'true';
const api = (path: string, init: RequestInit = {}) =>
  fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });

function summary(line: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

async function remind(expiresOn: string, body: string) {
  const title = reminderTitle(expiresOn);
  const open = await api(`/issues?state=open&per_page=100`);
  if (!open.ok) throw new Error(`listing issues: HTTP ${open.status}`);
  const issues = (await open.json()) as { title: string; pull_request?: unknown }[];
  if (issues.some((i) => !i.pull_request && i.title === title)) return 'already open';
  const res = await api('/issues', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, body }),
  });
  if (!res.ok) throw new Error(`opening the issue: HTTP ${res.status}`);
  return 'opened';
}

async function main() {
  if (!repo) throw new Error('REPO is not set');
  let status = 0;
  let expiration: string | null = null;
  if (token) {
    const res = await api('');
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
  if (v.expiringSoon && v.expiresOn) {
    console.log(`::warning::${v.message}`);
    try {
      const done = await remind(
        v.expiresOn,
        `${v.message}\n\nThe Scout and the Refresher push their data branch and open their PR with this token. Close this issue once the secret is renewed.`,
      );
      console.log(`Reminder issue: ${done}.`);
    } catch (e) {
      console.log(
        `::warning::Could not open the reminder issue (${(e as Error).message}); give the token Issues read/write.`,
      );
    }
  }
}

main().catch((e: Error) => {
  console.log(`::${dry ? 'warning' : 'error'}::Checking DATA_PR_TOKEN failed: ${e.message}`);
  if (!dry) process.exit(1);
});
