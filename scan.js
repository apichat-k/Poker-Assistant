// Reads playing cards from a photo with Claude (vision + structured output).
// The SDK bundle is loaded only when a photo is scanned for the first time.
import { ranks } from './poker.js';

const MODEL = 'claude-opus-5-5';
// Same order as `suits` in poker.js (♠ ♥ ♣ ♦): card = rank + 13 * suit
const SUIT_NAMES = ['spades', 'hearts', 'clubs', 'diamonds'];
const STORE = 'river.scan';
// Claude Opus 5.5 reads images up to 2576 px on the long edge and ~3.7 MP;
// staying under both keeps the corner indices sharp without a server-side resize.
const MAX_EDGE = 2576,
  MAX_PIXELS = 3_600_000;

const SYSTEM = `You read playing cards from photos for a home Texas Hold'em assistant.

Report every face-up playing card in the photo with its rank and suit. Read each card from its corner index, then check it against the pips or the face picture. Order the cards left to right as the camera sees them; with several rows, finish the top row first.

Skip face-down cards, chips, and anything that is not the face of a standard playing card. Never report the same card twice. Cards may overlap, be rotated or upside down, or show only a corner: one visible corner index is enough to read a card.

Set "sure" to false when glare, blur, overlap or a cut-off corner leaves the rank or the suit in doubt, and still give your best reading. Use "note" for a short message in Thai only when the user should know something, such as a card you could not read or more cards than expected; otherwise leave it empty.`;

const SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rank: { type: 'string', enum: ranks },
          suit: { type: 'string', enum: SUIT_NAMES },
          sure: { type: 'boolean' },
        },
        required: ['rank', 'suit', 'sure'],
        additionalProperties: false,
      },
    },
    note: { type: 'string' },
  },
  required: ['cards', 'note'],
  additionalProperties: false,
};

const EXPECT = {
  board: 'These are the community cards on the table: expect 3 to 5 cards.',
  hand: "These are one player's two hole cards: expect 2 cards.",
};

export function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
}
export function saveSettings(s) {
  if (!s || (!s.key && !s.proxy)) localStorage.removeItem(STORE);
  else localStorage.setItem(STORE, JSON.stringify(s));
}
export const configured = () => {
  const s = loadSettings();
  return !!(s.key || s.proxy);
};

let Anthropic;
async function client() {
  const s = loadSettings();
  if (!s.key && !s.proxy) throw Error('ยังไม่ได้ตั้งค่าการสแกน ใส่ Claude API key หรือ Proxy URL ก่อน');
  Anthropic ||= (await import('./vendor/anthropic-sdk.js')).default;
  return new Anthropic({
    // Through a proxy the key lives on the server; the proxy replaces this placeholder.
    apiKey: s.proxy ? 'via-proxy' : s.key,
    baseURL: s.proxy || undefined,
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: 90_000,
  });
}

// Downscale and re-encode as JPEG: phone photos are 12+ MP and some are HEIC/PNG.
async function encode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw Error('เปิดรูปนี้ไม่ได้ ลองถ่ายใหม่หรือเลือกรูป JPG/PNG');
    });
    const w = img.naturalWidth,
      h = img.naturalHeight;
    const k = Math.min(1, MAX_EDGE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

function explain(e) {
  if (!Anthropic || !(e instanceof Anthropic.APIError)) return e;
  if (e instanceof Anthropic.APIUserAbortError) return Error('ยกเลิกแล้ว');
  if (e instanceof Anthropic.APIConnectionTimeoutError) return Error('รอนานเกินไป ลองใหม่อีกครั้ง');
  if (e instanceof Anthropic.APIConnectionError)
    return Error('ติดต่อ Claude ไม่ได้ ตรวจอินเทอร์เน็ต หรือ Proxy URL ในตั้งค่า');
  if (e instanceof Anthropic.AuthenticationError)
    return Error('API key ไม่ถูกต้อง ตรวจในตั้งค่าการสแกน');
  if (e instanceof Anthropic.PermissionDeniedError)
    return Error('ไม่มีสิทธิ์ใช้งาน (ตรวจ API key หรือ Proxy ที่อนุญาตเฉพาะบางเว็บ)');
  if (e instanceof Anthropic.RateLimitError) return Error('ใช้งานถี่เกินไป รอสักครู่แล้วลองใหม่');
  if (e instanceof Anthropic.BadRequestError) return Error('คำขอไม่ถูกต้อง: ' + e.message);
  if (e instanceof Anthropic.InternalServerError) return Error('Claude ไม่ว่างชั่วคราว ลองใหม่อีกครั้ง');
  return Error('สแกนไม่สำเร็จ (' + (e.status ?? 'error') + ')');
}

/**
 * Recognize the face-up cards in a photo.
 * @param {File} file image from the camera or the gallery
 * @param {'board'|'hand'} kind what the photo should contain
 * @param {AbortSignal} [signal]
 * @returns {Promise<{cards: {card: number, sure: boolean}[], note: string}>}
 */
export async function readCards(file, kind, signal) {
  const [api, data] = await Promise.all([client(), encode(file)]);
  let res;
  try {
    res = await api.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 8000,
        // Reading card corners is perception, not long reasoning: low effort keeps it fast.
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
              { type: 'text', text: EXPECT[kind] },
            ],
          },
        ],
      },
      { signal },
    );
  } catch (e) {
    throw explain(e);
  }
  if (res.stop_reason === 'refusal') throw Error('อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่ให้เห็นแต่ไพ่');
  if (res.stop_reason === 'max_tokens') throw Error('อ่านไม่จบ ลองถ่ายใหม่ให้เห็นไพ่น้อยลง');
  const text = res.content.find((b) => b.type === 'text')?.text;
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    throw Error('ผลที่ได้อ่านไม่ออก ลองใหม่อีกครั้ง');
  }
  const cards = [];
  for (const c of out.cards || []) {
    const r = ranks.indexOf(c.rank),
      s = SUIT_NAMES.indexOf(c.suit);
    if (r < 0 || s < 0) continue;
    const card = r + 13 * s;
    if (!cards.some((x) => x.card === card)) cards.push({ card, sure: c.sure !== false });
  }
  return { cards, note: String(out.note || '').trim() };
}
