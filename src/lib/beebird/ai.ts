// ============================================================
// BeeBird's AI: writes lead briefs, emails and pitch pages, and reads
// replies. Two providers, picked by BEEBIRD_AI (or by whichever key is
// set, Gemini first):
//
//   gemini  GEMINI_API_KEY (free tier: Google may learn from what's
//           sent, so BeeBird sends only public facts). BEEBIRD_GEMINI_MODEL
//           (default gemini-2.5-flash); when Google is overloaded it waits,
//           retries, then uses BEEBIRD_GEMINI_FALLBACK (default
//           gemini-2.5-flash-lite; "off" for none).
//   claude  ANTHROPIC_API_KEY, paid per use. BEEBIRD_CLAUDE_MODEL
//           (default claude-opus-5-5). A declined request is re-run on
//           Anthropic's recommended fallback ("fallbacks: default").
//
// BEEBIRD_AI_DAILY_LIMIT caps requests per day per account (default 200).
// ============================================================

import Anthropic from '@anthropic-ai/sdk';
import { kvGet, kvSet, today } from './store';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const g = globalThis as unknown as {
  __bbAI?: { geminiModel: string | null; claude: Anthropic | null };
};
const state = (g.__bbAI ??= { geminiModel: null, claude: null });

type Provider = 'gemini' | 'claude';
function provider(): Provider {
  const pick = String(process.env.BEEBIRD_AI || '').toLowerCase();
  if (pick === 'gemini' || pick === 'claude') return pick;
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.ANTHROPIC_API_KEY) return 'claude';
  return 'gemini';
}

const dailyLimit = () =>
  Math.max(1, Number(process.env.BEEBIRD_AI_DAILY_LIMIT) || 200);
const usageKey = () => `ai:${today()}`;
const claudeModel = () => process.env.BEEBIRD_CLAUDE_MODEL || 'claude-opus-5-5';

export interface AiStatus {
  provider: Provider;
  label: string;
  model: string;
  ready: boolean;
  reason: string;
  usedToday: number;
  limit: number;
}

export async function aiStatus(accountId: string): Promise<AiStatus> {
  const p = provider();
  const key =
    p === 'gemini' ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY;
  const model =
    p === 'gemini'
      ? state.geminiModel ||
        process.env.BEEBIRD_GEMINI_MODEL ||
        'gemini-2.5-flash'
      : claudeModel();
  const used = Number(await kvGet(accountId, usageKey()).catch(() => 0)) || 0;
  return {
    provider: p,
    label: p === 'gemini' ? 'Google Gemini' : 'Anthropic Claude',
    model,
    ready: Boolean(key),
    reason: key
      ? ''
      : p === 'gemini'
        ? 'GEMINI_API_KEY isn’t set on the server.'
        : 'ANTHROPIC_API_KEY isn’t set on the server.',
    usedToday: used,
    limit: dailyLimit(),
  };
}

export class AIError extends Error {
  constructor(
    readonly code: string,
    message?: string
  ) {
    super(message || code);
  }
}

async function countOne(accountId: string) {
  const used = Number(await kvGet(accountId, usageKey())) || 0;
  if (used >= dailyLimit())
    throw new AIError(
      'limit',
      `BeeBird’s AI limit for today (${dailyLimit()} requests) is used up. It resets at midnight.`
    );
  await kvSet(accountId, usageKey(), String(used + 1));
}

interface Req {
  system: string;
  prompt: string;
  schema: Record<string, unknown> | null;
  maxTokens: number;
}

/* ---------- Gemini ---------- */

async function geminiModel(force = false): Promise<string> {
  if (state.geminiModel && !force) return state.geminiModel;
  const wanted = process.env.BEEBIRD_GEMINI_MODEL || 'gemini-2.5-flash';
  if (!force) return wanted;
  // the configured model is gone: take the newest flash model that can write text
  const res = await fetch(`${GEMINI}/models?pageSize=200`, {
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY! },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    models?: { name: string; supportedGenerationMethods?: string[] }[];
  };
  const names = (data.models ?? [])
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes('generateContent') &&
        /flash/.test(m.name) &&
        !/lite|image|tts|live|exp|preview|audio/.test(m.name)
    )
    .map((m) => m.name.replace(/^models\//, ''))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  if (!names[0])
    throw new AIError(
      'model',
      `Gemini model ${wanted} isn’t available and no replacement was found.`
    );
  state.geminiModel = names[0];
  console.warn(
    `[beebird] Gemini model ${wanted} unavailable; using ${state.geminiModel}`
  );
  return state.geminiModel;
}

const PAUSES = [2000, 6000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fallbackModel = () => {
  const f = String(
    process.env.BEEBIRD_GEMINI_FALLBACK ?? 'gemini-2.5-flash-lite'
  ).trim();
  return /^(off|none|0)?$/i.test(f) ? '' : f;
};

interface GeminiAnswer {
  status: number;
  data: {
    error?: { message?: string };
    candidates?: {
      finishReason?: string;
      content?: { parts?: { text?: string }[] };
    }[];
  };
}

async function geminiOnce(
  model: string,
  { system, prompt, schema, maxTokens }: Req
): Promise<GeminiAnswer> {
  try {
    const res = await fetch(
      `${GEMINI}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': process.env.GEMINI_API_KEY!,
        },
        body: JSON.stringify({
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: schema
                    ? `${prompt}\n\nAnswer with JSON only, matching this JSON schema:\n${JSON.stringify(schema)}`
                    : prompt,
                },
              ],
            },
          ],
          // newer Gemini models think first, and that counts against this limit
          generationConfig: {
            maxOutputTokens: Math.max(maxTokens, 4096),
            ...(schema ? { responseMimeType: 'application/json' } : {}),
          },
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(90_000),
      }
    );
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (err) {
    const e = err as Error;
    return {
      status: 0,
      data: {
        error: {
          message:
            e.name === 'TimeoutError'
              ? 'no answer within 90 seconds'
              : e.message,
        },
      },
    };
  }
}

const busy = (status: number) =>
  status === 0 || status === 429 || status >= 500;

async function geminiCall(req: Req): Promise<{ text: string; model: string }> {
  let model = await geminiModel();
  let r = await geminiOnce(model, req);
  if (r.status === 404) {
    model = await geminiModel(true);
    r = await geminiOnce(model, req);
  }
  const daily = () =>
    r.status === 429 &&
    /per ?day|PerDay|daily/i.test(JSON.stringify(r.data?.error ?? ''));
  for (const ms of PAUSES) {
    if (!busy(r.status) || daily()) break;
    await sleep(ms);
    r = await geminiOnce(model, req);
  }
  const spare = fallbackModel();
  if (busy(r.status) && spare && spare !== model) {
    const first = r;
    r = await geminiOnce(spare, req);
    if (r.status === 200) {
      console.warn(
        `[beebird] Gemini ${model} busy (${first.status}); used ${spare}`
      );
      model = spare;
    } else if (r.status === 404) r = first;
  }
  const { status, data } = r;
  const detail = data?.error?.message || '';
  if (status === 429) {
    throw new AIError(
      'busy',
      daily()
        ? 'Gemini’s free quota for today is used up. It resets at 1:30 pm India time; or switch BeeBird to Claude.'
        : 'Gemini is getting too many requests right now. Wait a minute, then click Write again.'
    );
  }
  if (status === 400 || status === 403)
    throw new AIError('key', `Gemini refused the request: ${detail || status}`);
  if (busy(status)) {
    throw new AIError(
      'busy',
      `Google’s Gemini is overloaded right now (${status ? `error ${status}` : 'no answer'}). Wait a few minutes, then click Write again.`
    );
  }
  if (status !== 200)
    throw new AIError('provider', `Gemini error ${status}: ${detail}`);
  const cand = data.candidates?.[0];
  if (
    !cand ||
    cand.finishReason === 'SAFETY' ||
    cand.finishReason === 'PROHIBITED_CONTENT'
  )
    throw new AIError('declined', 'Gemini declined to write this.');
  return {
    text: (cand.content?.parts ?? []).map((p) => p.text ?? '').join(''),
    model,
  };
}

/* ---------- Claude ---------- */

async function claudeCall({
  system,
  prompt,
  schema,
  maxTokens,
}: Req): Promise<{ text: string; model: string }> {
  state.claude ??= new Anthropic();
  let response;
  try {
    response = await state.claude.beta.messages.create({
      model: claudeModel(),
      max_tokens: Math.max(maxTokens, 4000),
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: system || undefined,
      output_config: {
        effort: 'medium',
        ...(schema ? { format: { type: 'json_schema', schema } } : {}),
      },
      messages: [{ role: 'user', content: prompt }],
    });
  } catch (err) {
    if (
      err instanceof Anthropic.AuthenticationError ||
      err instanceof Anthropic.PermissionDeniedError
    ) {
      throw new AIError(
        'key',
        'The Claude API key was refused (ANTHROPIC_API_KEY).'
      );
    }
    if (err instanceof Anthropic.RateLimitError)
      throw new AIError(
        'busy',
        'Claude is busy or the account’s limit is reached. Try again shortly.'
      );
    if (err instanceof Anthropic.BadRequestError)
      throw new AIError(
        'provider',
        `Claude refused the request: ${err.message}`
      );
    if (err instanceof Anthropic.APIError)
      throw new AIError(
        'provider',
        `Claude error ${err.status ?? ''}: ${err.message}`
      );
    throw new AIError(
      'provider',
      `Couldn’t reach Claude: ${(err as Error).message}`
    );
  }
  if (response.stop_reason === 'refusal')
    throw new AIError('declined', 'Claude declined to write this.');
  const text = response.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('');
  return { text, model: response.model };
}

/* ---------- what the rest of BeeBird uses ---------- */

/**
 * Writes text, or JSON when a schema is given. A schema should list every
 * property in "required" and set additionalProperties: false.
 */
export async function aiGenerate(
  accountId: string,
  {
    system = '',
    prompt,
    schema = null,
    maxTokens = 2000,
  }: Partial<Req> & { prompt: string }
): Promise<{
  text: string;
  json: Record<string, unknown> | null;
  provider: Provider;
  model: string;
}> {
  const status = await aiStatus(accountId);
  if (!status.ready) throw new AIError('setup', status.reason);
  await countOne(accountId);
  const call = status.provider === 'claude' ? claudeCall : geminiCall;
  const { text, model } = await call({ system, prompt, schema, maxTokens });
  let json: Record<string, unknown> | null = null;
  if (schema) {
    const raw = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try {
      json = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new AIError(
        'format',
        'The AI’s answer wasn’t in the expected format. Please try again.'
      );
    }
  }
  return { text, json, provider: status.provider, model };
}

/** A tiny request to prove the AI works: one line in BeeBird's voice */
export async function aiTest(accountId: string) {
  const out = await aiGenerate(accountId, {
    system:
      'You are BeeBird, the sales assistant inside Brandtom & Brandter, a marketing and branding agency in Chennai, India.',
    prompt:
      'In one short, friendly sentence, tell the team you are ready to help them win new clients.',
    schema: {
      type: 'object',
      properties: { line: { type: 'string' } },
      required: ['line'],
      additionalProperties: false,
    },
    maxTokens: 300,
  });
  return {
    line: String(out.json?.line ?? '').slice(0, 300),
    provider: out.provider,
    model: out.model,
  };
}
