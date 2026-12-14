// ============================================================
// Checks an email address exists before BeeBird writes to it, with
// Reoon (REOON_API_KEY). Bounces hurt the reputation of all company
// email, so only addresses that pass are emailed. Results are kept
// for 30 days, so the same address never costs a second check.
// ============================================================

import { kvJson, kvSet } from './store';
import type { EmailCheck } from './types';

const KEEP_MS = 30 * 24 * 3600 * 1000;
export const reoonReady = () => Boolean(process.env.REOON_API_KEY);
export const okEmail = (e: unknown): e is string =>
  typeof e === 'string' &&
  e.length <= 200 &&
  /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(e);

const VERDICT: Record<string, EmailCheck['verdict']> = {
  safe: 'ok',
  valid: 'ok',
  catch_all: 'risky', // the company's server accepts any address
  role_account: 'risky', // info@, marketing@: real, but read by a team
  unknown: 'unknown',
  invalid: 'bad',
  disabled: 'bad',
  disposable: 'bad',
  spamtrap: 'bad',
  inbox_full: 'bad',
};
const TEXT: Record<EmailCheck['verdict'], string> = {
  ok: 'Address checked: it exists.',
  risky:
    'Can’t be fully proven (the company accepts any address, or it’s a shared inbox). Fine to send, but it may not reach a person.',
  unknown: 'The check couldn’t tell. Try again later, or use another address.',
  bad: 'This address doesn’t work or isn’t safe to email. BeeBird won’t send to it.',
};

/** Can BeeBird send to an address with this check? */
export const canSend = (check: EmailCheck | null | undefined) =>
  check?.verdict === 'ok' || check?.verdict === 'risky';

export async function checkEmail(
  accountId: string,
  email: string,
  { fresh = false } = {}
): Promise<EmailCheck> {
  const e = String(email || '')
    .trim()
    .toLowerCase();
  const now = Date.now();
  if (!okEmail(e))
    return {
      email: e,
      status: 'invalid',
      verdict: 'bad',
      text: 'That isn’t an email address.',
      at: now,
    };
  const cacheKey = `check:${e}`;
  if (!fresh) {
    const saved = await kvJson<EmailCheck>(accountId, cacheKey);
    if (saved && now - saved.at < KEEP_MS && saved.verdict !== 'unknown')
      return saved;
  }
  if (!reoonReady()) {
    return {
      email: e,
      status: 'not_set_up',
      verdict: 'unknown',
      text: 'Email checks aren’t set up (REOON_API_KEY).',
      at: now,
    };
  }
  const url = `https://emailverifier.reoon.com/api/v1/verify?email=${encodeURIComponent(e)}&key=${encodeURIComponent(process.env.REOON_API_KEY!)}&mode=power`;
  let data: Record<string, unknown>;
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(45_000),
    });
    data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok)
      throw new Error(
        String(data?.reason || data?.message || `Reoon ${res.status}`)
      );
  } catch (err) {
    return {
      email: e,
      status: 'error',
      verdict: 'unknown',
      text: `The check didn’t work: ${(err as Error).message}`,
      at: now,
    };
  }
  const status = String(data.status || 'unknown').toLowerCase();
  let verdict = VERDICT[status] ?? 'unknown';
  // Reoon's own "safe to send" overrides a vague status
  if (data.is_safe_to_send === true && verdict !== 'bad') verdict = 'ok';
  const out: EmailCheck = {
    email: e,
    status,
    verdict,
    text: TEXT[verdict],
    at: now,
  };
  await kvSet(accountId, cacheKey, JSON.stringify(out)).catch(() => {});
  return out;
}
