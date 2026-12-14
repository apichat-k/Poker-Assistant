// Cloudflare Worker that keeps the Claude API key off players' phones.
// The web app sends card photos here instead of to api.anthropic.com; the worker
// adds the key and forwards only card-scan requests.
//
// Settings (Cloudflare dashboard -> Worker -> Settings -> Variables and Secrets):
//   ANTHROPIC_API_KEY  (Secret)  your Claude API key
//   ALLOWED_ORIGINS    (Text)    sites allowed to use it, comma-separated,
//                                e.g. https://your-name.github.io
// An Origin header can be faked outside a browser, so also set a monthly spend
// limit for the key in the Claude Console.

const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 8000;
const MAX_BODY = 8_000_000; // bytes; one downscaled photo is ~1-2 MB

function error(status, message, cors) {
  return new Response(
    JSON.stringify({ type: 'error', error: { type: 'proxy_error', message } }),
    { status, headers: { 'content-type': 'application/json', ...cors } },
  );
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (!allowed.includes(origin)) return error(403, 'origin not allowed', {});
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

    if (request.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') || '*',
          'Access-Control-Max-Age': '86400',
        },
      });

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/v1/messages')
      return error(404, 'not found', cors);
    if (!env.ANTHROPIC_API_KEY) return error(500, 'ANTHROPIC_API_KEY is not set', cors);

    const text = await request.text();
    if (text.length > MAX_BODY) return error(413, 'photo too large', cors);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return error(400, 'invalid JSON', cors);
    }
    // Only the card-scan request shape: no other models, tools, streaming or huge outputs.
    if (
      body.model !== MODEL ||
      !(body.max_tokens <= MAX_TOKENS) ||
      body.stream ||
      body.tools ||
      body.mcp_servers ||
      !Array.isArray(body.messages) ||
      body.messages.length !== 1
    )
      return error(400, 'request not allowed by this proxy', cors);

    const headers = new Headers({
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': request.headers.get('anthropic-version') || '2023-06-01',
    });
    const beta = request.headers.get('anthropic-beta');
    if (beta) headers.set('anthropic-beta', beta);

    const upstream = await fetch('https://api.anthropic.com/v1/messages' + url.search, {
      method: 'POST',
      headers,
      body: text,
    });
    const response = new Response(upstream.body, upstream);
    for (const [k, v] of Object.entries(cors)) response.headers.set(k, v);
    return response;
  },
};
