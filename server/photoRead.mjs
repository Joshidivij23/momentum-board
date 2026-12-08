/**
 * Phase 3: read a photo of handwritten notes with Claude (vision) and return deadline lines.
 *
 *   GET  /api/read-photo -> { ready, reason, model, estimate }   (is a key set, and may this client use it?)
 *   POST /api/read-photo -> { text, model, usage, costUsd }      body: { image: base64, mediaType, glossary }
 *
 * Only this PC may use it (loopback client, same-origin page), so nobody else on the Wi-Fi can spend
 * the API credit. The key comes from .env (ANTHROPIC_API_KEY) and never leaves the server. The photo is
 * held in memory for the one request: never written to disk, never logged.
 */
import Anthropic from '@anthropic-ai/sdk';
import { photoPrompt } from '../src/deadlines.js';

export const PHOTO_PATH = '/api/read-photo';

const MODEL = process.env.PHOTO_MODEL || 'claude-opus-5-5';
// USD per million tokens (input, output). Unknown models get no cost figure, only token counts.
const PRICES = {
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
const ESTIMATE = {
  'claude-opus-5-5': 'about 2-4 cents per photo',
  'claude-sonnet-5-5': 'about 1-2 cents per photo',
  'claude-haiku-5-5': 'well under 1 cent per photo',
};
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE_BYTES = 3.75 * 1024 * 1024; // the API's 5 MB limit applies to the base64 text

const SYSTEM = `You transcribe photos of a student's handwritten notes into deadline lines for their planner.
Follow the user's rules exactly. Reply with only the lines (and a PHOTO: line if needed), no other text.`;

let client = null;
const apiKey = () => (process.env.ANTHROPIC_API_KEY || '').trim();

const isLoopback = (raw = '') => {
  const ip = raw.replace(/^::ffff:/, '');
  return ip === '::1' || ip.startsWith('127.');
};

function status(req) {
  if (!apiKey()) return { ready: false, reason: 'no-key' };
  if (!isLoopback(req.socket.remoteAddress)) return { ready: false, reason: 'this-pc-only' };
  return { ready: true, reason: null };
}

function costOf(model, usage) {
  const p = PRICES[model] ?? PRICES[MODEL];
  if (!p || !usage) return null;
  const input = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  return (input * p[0] + (usage.output_tokens ?? 0) * p[1]) / 1e6;
}

/** `send(res, status, body)` and `readBody(req)` come from index.mjs so limits and headers stay the same. */
export async function handlePhoto(req, res, { send, readBody, isSameOrigin }) {
  const st = status(req);
  if (req.method === 'GET') {
    return send(res, 200, { ...st, model: MODEL, estimate: ESTIMATE[MODEL] ?? null });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST only' }, { Allow: 'GET, POST' });
  if (!st.ready) {
    return send(res, 403, {
      error: st.reason === 'no-key' ? 'No API key set on the server (.env).' : 'Photo reading works only on this PC.',
    });
  }
  // Must come from the board's own page: a POST from a browser always carries Origin.
  if (!req.headers.origin || !isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin request refused' });
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'JSON only' });

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    return send(res, err.status ?? 400, { error: err.status ? 'Photo too large' : 'Invalid JSON' });
  }
  const image = typeof body?.image === 'string' ? body.image.replace(/^data:[^,]*,/, '') : '';
  const mediaType = String(body?.mediaType ?? '');
  if (!image || !/^[A-Za-z0-9+/=]+$/.test(image)) return send(res, 400, { error: 'No image in the request' });
  if (!MEDIA_TYPES.includes(mediaType)) return send(res, 400, { error: 'Use a JPEG, PNG, WebP or GIF photo' });
  if ((image.length * 3) / 4 > MAX_IMAGE_BYTES) return send(res, 413, { error: 'Photo too large' });
  const glossary = typeof body?.glossary === 'string' ? body.glossary.slice(0, 2000) : '';

  client ??= new Anthropic({ apiKey: apiKey() });
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'medium' },
      // If the main model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: photoPrompt(glossary) },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') {
      return send(res, 502, { error: 'Claude declined to read this photo. Use the copy-and-paste steps instead.' });
    }
    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (!text) return send(res, 502, { error: 'Claude returned no lines. Try again or use the copy-and-paste steps.' });
    const usage = { input_tokens: response.usage?.input_tokens ?? 0, output_tokens: response.usage?.output_tokens ?? 0 };
    return send(res, 200, {
      text,
      model: response.model,
      usage,
      costUsd: costOf(response.model, response.usage),
      truncated: response.stop_reason === 'max_tokens',
    });
  } catch (err) {
    // Never log the request body (it holds the photo); status + message only.
    console.error(`read-photo failed: ${err?.status ?? ''} ${err?.message ?? err}`);
    if (err instanceof Anthropic.AuthenticationError) return send(res, 502, { error: 'The API key was rejected. Check .env.' });
    if (err instanceof Anthropic.RateLimitError) return send(res, 503, { error: 'Rate limited by the API. Wait a minute and try again.' });
    if (err instanceof Anthropic.BadRequestError) return send(res, 502, { error: `The API refused the request: ${err.message}` });
    if (err instanceof Anthropic.APIError) return send(res, 502, { error: `API error ${err.status ?? ''}. Try again shortly.` });
    return send(res, 502, { error: 'Could not reach the Claude API. Check your internet connection.' });
  }
}
