import { NextResponse, type NextRequest } from 'next/server';
import { beebirdCaller, beebirdError } from '@/lib/beebird/request';
import { FILE_MAX, listFiles, removeFile, saveFile } from '@/lib/beebird/files';

const KNOWN = [
  'empty_file',
  'file_too_big',
  'file_type',
  'file_in_use',
  'not_found',
] as const;

export async function GET() {
  try {
    const { ctx } = await beebirdCaller();
    return NextResponse.json({
      ok: true,
      files: await listFiles(ctx.accountId),
    });
  } catch (err) {
    return beebirdError(err, KNOWN, 'listing files');
  }
}

// multipart "file": uploads one file
export async function POST(request: Request) {
  try {
    const { ctx, me } = await beebirdCaller();
    if (
      Number(request.headers.get('content-length') || 0) >
      FILE_MAX + 64 * 1024
    ) {
      return NextResponse.json(
        { ok: false, error: 'file_too_big' },
        { status: 413 }
      );
    }
    const file = (await request.formData().catch(() => null))?.get('file');
    if (!file || typeof file === 'string')
      return NextResponse.json(
        { ok: false, error: 'bad_request' },
        { status: 400 }
      );
    if (file.size > FILE_MAX)
      return NextResponse.json(
        { ok: false, error: 'file_too_big' },
        { status: 413 }
      );
    await saveFile(
      ctx.accountId,
      me.name,
      file.name,
      Buffer.from(await file.arrayBuffer())
    );
    return NextResponse.json({
      ok: true,
      files: await listFiles(ctx.accountId),
    });
  } catch (err) {
    return beebirdError(err, KNOWN, 'uploading a file');
  }
}

// ?id=: removes a file (not while an unsent email uses it)
export async function DELETE(request: NextRequest) {
  try {
    const { ctx } = await beebirdCaller();
    await removeFile(
      ctx.accountId,
      request.nextUrl.searchParams.get('id') ?? ''
    );
    return NextResponse.json({
      ok: true,
      files: await listFiles(ctx.accountId),
    });
  } catch (err) {
    return beebirdError(err, KNOWN, 'removing a file');
  }
}
