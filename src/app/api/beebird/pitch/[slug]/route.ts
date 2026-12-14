import { NextResponse } from 'next/server';
import { leadForSlug, okSlug } from '@/lib/beebird/store';
import { pitchViewed } from '@/lib/beebird/outreach';

/*
 * Pitch pages are shown on the agency website (brandtomandbrandter.com/for/<slug>);
 * it reads them from here. Public, but only for approved (published) pages, and
 * only what the page shows. POST counts a visit (the website forwards its beacon).
 */

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const found = okSlug(slug) ? await leadForSlug(slug) : null;
  const rec = found?.rec;
  if (!rec?.pitch?.published || rec.pitch.slug !== slug)
    return NextResponse.json({ ok: false }, { status: 404 });
  const p = rec.pitch;
  return NextResponse.json(
    {
      ok: true,
      pitch: {
        company: rec.company,
        owner: rec.owner,
        ownerName: rec.ownerName ?? '',
        headline: p.headline ?? '',
        intro: p.intro ?? '',
        ideas: p.ideas ?? [],
        proof: p.proof ?? '',
        closing: p.closing ?? '',
      },
    },
    { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } }
  );
}

// one count per visitor and page every half hour, so a reload isn't a new visit
const g = globalThis as unknown as { __bbViews?: Map<string, number> };
const seen = (g.__bbViews ??= new Map());

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  if (!okSlug(slug)) return NextResponse.json({ ok: false }, { status: 400 });
  // the website forwards its visitor's address; otherwise the caller's own
  const body = (await request.json().catch(() => ({}))) as {
    visitor?: unknown;
  };
  const ip = String(
    body.visitor ||
      request.headers.get('x-forwarded-for')?.split(',')[0] ||
      'unknown'
  )
    .trim()
    .slice(0, 64);
  const k = `${slug}|${ip}`;
  const now = Date.now();
  if (now - (seen.get(k) ?? 0) < 30 * 60 * 1000)
    return NextResponse.json({ ok: true });
  seen.set(k, now);
  if (seen.size > 5000)
    for (const [kk, at] of seen) if (now - at > 30 * 60 * 1000) seen.delete(kk);
  const found = await leadForSlug(slug);
  if (found)
    await pitchViewed(found.accountId, found.rec.key).catch((err) =>
      console.error('[beebird] counting a view failed:', (err as Error).message)
    );
  return NextResponse.json({ ok: true });
}
