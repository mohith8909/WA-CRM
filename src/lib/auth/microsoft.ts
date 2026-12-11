// ============================================================
// Microsoft 365 (Entra ID) sign-in helpers.
//
// Sign-in itself goes through Supabase Auth's built-in `azure` OAuth
// provider, so no Microsoft SDK is needed here. These are pure
// functions (no Next or browser plumbing) so they can be unit tested
// under vitest's node environment.
//
// Configuration (all optional; the defaults keep upstream behaviour):
//
//   NEXT_PUBLIC_AUTH_PROVIDERS  comma list of `password`, `microsoft`.
//                               Default `password`. `microsoft` alone
//                               hides the email/password forms.
//   ALLOWED_EMAIL_DOMAINS       comma list of email domains allowed to
//                               finish a sign-in at /auth/callback,
//                               e.g. `youragency.in,youragency.com`.
//                               Empty = no domain check.
// ============================================================

export type AuthProvider = 'password' | 'microsoft';

export interface AuthProviders {
  password: boolean;
  microsoft: boolean;
}

/**
 * Parse `NEXT_PUBLIC_AUTH_PROVIDERS`. Unknown entries are ignored; an
 * empty or fully unknown value falls back to password-only so a typo
 * can never lock everyone out of the login page.
 */
export function parseAuthProviders(
  raw: string | null | undefined
): AuthProviders {
  const entries = (raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const providers: AuthProviders = {
    password: entries.includes('password'),
    microsoft: entries.includes('microsoft') || entries.includes('azure'),
  };
  if (!providers.password && !providers.microsoft) {
    return { password: true, microsoft: false };
  }
  return providers;
}

/**
 * Read the providers from the build-time public env. Referenced as a
 * literal `process.env.NEXT_PUBLIC_…` so Next inlines it into the
 * client bundle.
 */
export function getAuthProviders(): AuthProviders {
  return parseAuthProviders(process.env.NEXT_PUBLIC_AUTH_PROVIDERS);
}

/** Where to land after sign-in: the invite page when one is pending. */
export function postSignInPath(inviteToken: string | null | undefined): string {
  return inviteToken
    ? `/join/${encodeURIComponent(inviteToken)}`
    : '/dashboard';
}

/**
 * The OAuth `redirectTo` for Supabase: our own /auth/callback, which
 * already exchanges a PKCE `?code=` for a session and forwards to the
 * validated `next` path. The origin must be listed under Supabase Auth
 * → Redirect URLs (see docs/microsoft-365-login.md).
 */
export function microsoftRedirectTo(
  origin: string,
  inviteToken: string | null | undefined
): string {
  const next = postSignInPath(inviteToken);
  return `${origin.replace(/\/+$/, '')}/auth/callback?next=${encodeURIComponent(next)}`;
}

/**
 * Scopes requested from Microsoft. `email` is what makes Entra ID
 * include the address Supabase keys the user on; `offline_access` is
 * not needed because Supabase issues its own refresh tokens.
 */
export const MICROSOFT_SCOPES = 'openid profile email';

/** Parse `ALLOWED_EMAIL_DOMAINS` into a lowercase set (no leading @). */
export function parseAllowedDomains(
  raw: string | null | undefined
): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean)
  );
}

/** Lowercased domain part of an email, or null when it has none. */
export function emailDomain(email: string | null | undefined): string | null {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  return (
    email
      .slice(at + 1)
      .trim()
      .toLowerCase() || null
  );
}

/**
 * True when the email may sign in. An empty allow-list allows
 * everyone (the check is opt-in). A missing email is refused whenever
 * a list is configured.
 */
export function isEmailDomainAllowed(
  email: string | null | undefined,
  allowed: Set<string>
): boolean {
  if (allowed.size === 0) return true;
  const domain = emailDomain(email);
  return domain !== null && allowed.has(domain);
}
