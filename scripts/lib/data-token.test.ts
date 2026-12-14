import { describe, expect, it } from 'vitest';
import { assessToken, parseExpiration, reminderTitle, WARN_DAYS } from './data-token.ts';

const now = new Date('2026-12-14T22:00:00Z');

describe('assessToken', () => {
  it('fails with renewal steps when the secret is missing, expired or has no access', () => {
    const missing = assessToken({ status: 0, now });
    expect(missing.ok).toBe(false);
    expect(missing.message).toMatch(/missing.*Regenerate/);
    const expired = assessToken({ status: 401, now });
    expect(expired.ok).toBe(false);
    expect(expired.message).toMatch(/expired or revoked.*401.*DATA_PR_TOKEN/);
    const noAccess = assessToken({ status: 404, now });
    expect(noAccess.ok).toBe(false);
    expect(noAccess.message).toMatch(/cannot read this repository.*404/);
  });

  it('passes a working token and says when it expires', () => {
    const v = assessToken({ status: 200, expiration: '2027-12-14 10:00:00 UTC', now });
    expect(v).toMatchObject({
      ok: true,
      expiringSoon: false,
      expiresOn: '2027-12-14',
      daysLeft: 364,
    });
    expect(assessToken({ status: 200, expiration: null, now })).toMatchObject({
      ok: true,
      expiringSoon: false,
    });
  });

  it(`warns when the token expires within ${WARN_DAYS} days`, () => {
    const v = assessToken({ status: 200, expiration: '2026-12-20 10:00:00 UTC', now });
    expect(v).toMatchObject({ ok: true, expiringSoon: true, daysLeft: 5, expiresOn: '2026-12-20' });
    expect(v.message).toMatch(/expires on 2026-12-20 \(in 5 days\)/);
    expect(
      assessToken({ status: 200, expiration: '2026-12-29 23:00:00 UTC', now }).expiringSoon,
    ).toBe(false);
  });
});

describe('parseExpiration', () => {
  it("reads GitHub's header format and ISO dates, and ignores rubbish", () => {
    expect(parseExpiration('2027-12-14 10:00:00 UTC')?.toISOString()).toBe(
      '2027-12-14T10:00:00.000Z',
    );
    expect(parseExpiration('2027-12-14T10:00:00Z')?.toISOString()).toBe('2027-12-14T10:00:00.000Z');
    expect(parseExpiration('soon')).toBeUndefined();
    expect(parseExpiration(undefined)).toBeUndefined();
  });
});

describe('reminderTitle', () => {
  it('names the expiry day, so there is one reminder per token', () => {
    expect(reminderTitle('2027-12-14')).toBe('Renew DATA_PR_TOKEN: it expires on 2027-12-14');
  });
});
