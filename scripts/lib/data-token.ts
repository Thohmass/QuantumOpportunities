// Health of the DATA_PR_TOKEN secret (a fine-grained personal access token), checked before the agents run so an
// expired token fails in seconds instead of after a whole agent run (docs/03-dev-pipeline.md §6).

export const WARN_DAYS = 14;

export interface TokenCheck {
  /** HTTP status of GET /repos/<repo> with the token, or 0 when the secret is empty. */
  status: number;
  /** The `github-authentication-token-expiration` response header, e.g. "2027-12-14 10:00:00 UTC". */
  expiration?: string | null;
  now: Date;
}

export interface TokenVerdict {
  ok: boolean;
  /** Days until the token expires (rounded down), when GitHub says. */
  daysLeft?: number;
  expiresOn?: string;
  /** True when the token works but expires within WARN_DAYS. */
  expiringSoon: boolean;
  message: string;
}

const RENEW =
  'Renew it: github.com → Settings → Developer settings → Fine-grained tokens → Regenerate, then update the repository secret DATA_PR_TOKEN (docs/03-dev-pipeline.md §6).';

/** "2027-12-14 10:00:00 UTC" (GitHub's format) or an ISO date → Date; undefined when absent or unreadable. */
export function parseExpiration(header: string | null | undefined): Date | undefined {
  if (!header) return undefined;
  const iso = header
    .trim()
    .replace(' UTC', 'Z')
    .replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function assessToken({ status, expiration, now }: TokenCheck): TokenVerdict {
  if (status === 0) {
    return { ok: false, expiringSoon: false, message: `Secret DATA_PR_TOKEN is missing. ${RENEW}` };
  }
  if (status === 401) {
    return {
      ok: false,
      expiringSoon: false,
      message: `DATA_PR_TOKEN is expired or revoked (GitHub answered 401): the run would fail at its last step, so it stops now. ${RENEW}`,
    };
  }
  if (status !== 200) {
    return {
      ok: false,
      expiringSoon: false,
      message: `DATA_PR_TOKEN cannot read this repository (GitHub answered ${status}): give it access to QuantumOpportunities with Contents and Pull requests read/write. ${RENEW}`,
    };
  }
  const expires = parseExpiration(expiration);
  if (!expires)
    return { ok: true, expiringSoon: false, message: 'DATA_PR_TOKEN works (no expiry date).' };
  const daysLeft = Math.floor((expires.getTime() - now.getTime()) / 86_400_000);
  const expiresOn = expires.toISOString().slice(0, 10);
  const expiringSoon = daysLeft < WARN_DAYS;
  return {
    ok: true,
    daysLeft,
    expiresOn,
    expiringSoon,
    message: expiringSoon
      ? `DATA_PR_TOKEN expires on ${expiresOn} (in ${daysLeft} days): after that, agent runs fail at the end. ${RENEW}`
      : `DATA_PR_TOKEN works; it expires on ${expiresOn} (in ${daysLeft} days).`,
  };
}

/** Title of the reminder issue; one open issue per expiry date. */
export function reminderTitle(expiresOn: string): string {
  return `Renew DATA_PR_TOKEN: it expires on ${expiresOn}`;
}
