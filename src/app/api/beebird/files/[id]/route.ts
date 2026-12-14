import { beebirdCaller } from '@/lib/beebird/request';
import { readFile } from '@/lib/beebird/files';

// GET: downloads an attachment, for staff checking what will be sent
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let accountId: string;
  try {
    accountId = (await beebirdCaller()).ctx.accountId;
  } catch {
    return new Response('Sign in first', { status: 401 });
  }
  const f = await readFile(accountId, (await params).id);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: {
      'content-type': f.type,
      'content-length': String(f.data.length),
      'content-disposition': `attachment; filename="${f.name.replace(/[^\w .()-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
