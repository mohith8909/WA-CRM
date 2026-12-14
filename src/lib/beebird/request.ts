import { NextResponse } from 'next/server';
import {
  requireRole,
  toErrorResponse,
  ForbiddenError,
  type AccountContext,
} from '@/lib/auth/account';
import type { Actor } from './types';

/**
 * Who is calling a BeeBird route: at least an agent, and able to open the
 * BeeBird screen (the same rule the database uses, migration 076).
 */
export async function beebirdCaller(): Promise<{
  ctx: AccountContext;
  me: Actor;
}> {
  const ctx = await requireRole('agent');
  const { data: allowed } = await ctx.supabase.rpc('can_open_screen', {
    p_account_id: ctx.accountId,
    p_screen: 'beebird',
  });
  if (allowed !== true)
    throw new ForbiddenError('BeeBird isn’t one of your department’s screens.');
  const { data: p } = await ctx.supabase
    .from('profiles')
    .select('id, full_name, email')
    .eq('user_id', ctx.userId)
    .maybeSingle();
  if (!p?.email) throw new ForbiddenError('Your profile has no email address.');
  return {
    ctx,
    me: {
      email: String(p.email).toLowerCase(),
      name: String(p.full_name || p.email),
      profileId: p.id as string,
    },
  };
}

/** Known BeeBird errors are short codes the page explains; anything else is logged */
export function beebirdError(
  err: unknown,
  known: readonly string[],
  where: string
) {
  const m = (err as Error)?.message;
  // file_in_use says which company still needs the file
  const company = (err as { company?: string })?.company;
  if (known.includes(m))
    return NextResponse.json(
      { ok: false, error: m, ...(company ? { company } : {}) },
      { status: 409 }
    );
  if (
    err instanceof ForbiddenError ||
    (err as Error)?.name === 'UnauthorizedError'
  )
    return toErrorResponse(err);
  console.error(`[beebird] ${where} failed:`, m || err);
  return NextResponse.json(
    { ok: false, error: 'failed', message: String(m || '').slice(0, 300) },
    { status: 500 }
  );
}
