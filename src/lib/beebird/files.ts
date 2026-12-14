// ============================================================
// Files staff attach to BeeBird emails (a credentials deck, a case
// study, a rate card). Uploaded once, shared by the team. Only PDFs,
// images and macro-free Office files, checked by their contents; at
// most 3 MB each (what Outlook accepts this way).
// ============================================================

import crypto from 'node:crypto';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import { leadsInStages } from './store';

export const FILE_MAX = 3 * 1024 * 1024;
export const FILES_PER_EMAIL = 3;
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.docx,.pptx,.xlsx';

const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** What the file really is, from its first bytes */
export function sniff(
  buf: Buffer,
  name: string
): { ext: string; type: string } | null {
  const ext =
    String(name)
      .toLowerCase()
      .match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  const starts = (...b: number[]) => b.every((x, i) => buf[i] === x);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d))
    return { ext: 'pdf', type: 'application/pdf' };
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
    return { ext: 'png', type: 'image/png' };
  if (starts(0xff, 0xd8, 0xff))
    return { ext: ext === 'jpeg' ? 'jpeg' : 'jpg', type: 'image/jpeg' };
  // Office files are zip archives; only the macro-free formats, by their name
  if (starts(0x50, 0x4b, 0x03, 0x04) && OFFICE[ext])
    return { ext, type: OFFICE[ext] };
  return null;
}

export function cleanName(name: string, ext: string): string {
  let n = String(name || '')
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  n =
    n
      .replace(/\.[a-z0-9]+$/i, '')
      .slice(0, 100)
      .trim() || 'attachment';
  return `${n}.${ext}`;
}

export interface FileMeta {
  id: string;
  name: string;
  type: string;
  size: number;
  by: string;
  at: number;
}
export const okFileId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);

const META = 'id, name, type, size, added_by, created_at';
const meta = (r: Record<string, unknown>): FileMeta => ({
  id: r.id as string,
  name: r.name as string,
  type: r.type as string,
  size: r.size as number,
  by: r.added_by as string,
  at: Date.parse(r.created_at as string) || 0,
});

/** Saves an upload and returns its details. The same file uploaded twice is kept once. */
export async function saveFile(
  accountId: string,
  by: string,
  name: string,
  data: Buffer
): Promise<FileMeta> {
  if (!data.length) throw new Error('empty_file');
  if (data.length > FILE_MAX) throw new Error('file_too_big');
  const kind = sniff(data, name);
  if (!kind) throw new Error('file_type');
  const id = crypto
    .createHash('sha256')
    .update(data)
    .digest('hex')
    .slice(0, 32);
  const row = {
    account_id: accountId,
    id,
    name: cleanName(name, kind.ext),
    type: kind.type,
    size: data.length,
    data_b64: data.toString('base64'),
    added_by: by,
  };
  const { error } = await supabaseAdmin()
    .from('beebird_files')
    .upsert(row, { onConflict: 'account_id,id', ignoreDuplicates: true });
  if (error) throw new Error(`saving the file: ${error.message}`);
  const { data: saved } = await supabaseAdmin()
    .from('beebird_files')
    .select(META)
    .eq('account_id', accountId)
    .eq('id', id)
    .single();
  return meta(saved as Record<string, unknown>);
}

export async function listFiles(accountId: string): Promise<FileMeta[]> {
  const { data } = await supabaseAdmin()
    .from('beebird_files')
    .select(META)
    .eq('account_id', accountId)
    .order('created_at', { ascending: false });
  return (data ?? []).map((r) => meta(r as Record<string, unknown>));
}

/** A file with its contents, or null */
export async function readFile(
  accountId: string,
  id: string
): Promise<(FileMeta & { data: Buffer }) | null> {
  if (!okFileId(id)) return null;
  const { data } = await supabaseAdmin()
    .from('beebird_files')
    .select(`${META}, data_b64`)
    .eq('account_id', accountId)
    .eq('id', id)
    .maybeSingle();
  if (!data) return null;
  return {
    ...meta(data as Record<string, unknown>),
    data: Buffer.from(data.data_b64 as string, 'base64'),
  };
}

/** Removes a file, unless an email that hasn't gone yet still uses it */
export async function removeFile(accountId: string, id: string): Promise<void> {
  if (!okFileId(id)) throw new Error('not_found');
  const open = await leadsInStages(accountId, [
    'review',
    'approved',
    'running',
    'error',
  ]);
  const using = open.find(({ rec }) =>
    (rec.steps ?? []).some(
      (s) =>
        ['draft', 'approved'].includes(s.status) &&
        (s.attachments ?? []).some((a) => a.id === id)
    )
  );
  if (using)
    throw Object.assign(new Error('file_in_use'), {
      company: using.rec.company,
    });
  await supabaseAdmin()
    .from('beebird_files')
    .delete()
    .eq('account_id', accountId)
    .eq('id', id);
}
