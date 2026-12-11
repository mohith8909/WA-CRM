'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { MICROSOFT_SCOPES, microsoftRedirectTo } from '@/lib/auth/microsoft';

/**
 * "Sign in with Microsoft" — starts Supabase's `azure` OAuth flow.
 *
 * Supabase redirects the browser to Microsoft, Microsoft back to
 * Supabase, and Supabase to /auth/callback with a PKCE `?code=`, which
 * the existing callback route exchanges for a session before sending
 * the user on to /dashboard (or the pending invite).
 *
 * Which Microsoft accounts may sign in is decided by the Azure
 * provider's tenant URL in Supabase (single-tenant = your company
 * only) and, optionally, ALLOWED_EMAIL_DOMAINS at the callback.
 */
export function MicrosoftSignInButton({
  inviteToken,
}: {
  inviteToken: string | null;
}) {
  const t = useTranslations('MicrosoftSignIn');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: {
        scopes: MICROSOFT_SCOPES,
        redirectTo: microsoftRedirectTo(window.location.origin, inviteToken),
      },
    });
    // On success the browser is already navigating to Microsoft; only
    // a configuration problem (provider disabled, bad redirect) lands here.
    if (error) {
      setError(error.message || t('startFailed'));
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        onClick={handleClick}
        disabled={loading}
        className="border-border bg-muted text-foreground hover:bg-muted/80 h-10 w-full gap-2 disabled:opacity-50"
      >
        <Building2 className="h-4 w-4" aria-hidden="true" />
        {loading ? t('redirecting') : t('button')}
      </Button>
    </div>
  );
}

/** "or" rule between the Microsoft button and the email form. */
export function AuthDivider() {
  const t = useTranslations('MicrosoftSignIn');
  return (
    <div className="text-muted-foreground my-4 flex items-center gap-3 text-xs uppercase">
      <span className="bg-border h-px flex-1" />
      {t('or')}
      <span className="bg-border h-px flex-1" />
    </div>
  );
}
