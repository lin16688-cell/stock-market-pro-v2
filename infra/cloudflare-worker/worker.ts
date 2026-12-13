/**
 * Lightweight Cloudflare Worker Edge Proxy (Free Tier: 100,000 req/day)
 *
 * Purpose: When the user's local XQ host is powered OFF, this optional edge proxy supplies
 * CORS-restricted official JSON feeds (Yahoo Finance v8 intraday/global & TWSE OpenAPI v1)
 * with strict Origin allowlisting and Cloudflare Edge Caching (30-300s).
 * Never scrapes HTML pages or hits fragile TWSE rwd/zh endpoints.
 */

const ALLOWED_ORIGINS = new Set([
  'https://lin16688-cell.github.io',
  'http://127.0.0.1:8765',
  'http://127.0.0.1:8766',
  'http://localhost:5173',
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://lin16688-cell.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request: Request): Promise<Response> {
    const origin = request.headers.get('Origin');
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response('Forbidden Origin', { status: 403 });
    }

    const url = new URL(request.url);
    const route = url.pathname;
    let upstream = '';
    let ttlSec = 60;

    if (route === '/yahoo/chart') {
      const symbol = (url.searchParams.get('symbol') || '').trim();
      const range = url.searchParams.get('range') || '1y';
      const interval = url.searchParams.get('interval') || '1d';
      if (!/^[A-Za-z0-9.^=_-]{1,24}$/.test(symbol)) {
        return new Response('Invalid symbol', { status: 400, headers: corsHeaders(origin) });
      }
      upstream = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
      ttlSec = interval === '1d' ? 180 : 30;
    } else if (route === '/twse/openapi') {
      const dataset = url.searchParams.get('dataset') || 'STOCK_DAY_ALL';
      const allowed = new Set(['STOCK_DAY_ALL', 'BWIBBU_ALL', 'MI_INDEX']);
      if (!allowed.has(dataset)) {
        return new Response('Unsupported dataset', { status: 400, headers: corsHeaders(origin) });
      }
      upstream = `https://openapi.twse.com.tw/v1/exchangeReport/${dataset}`;
      ttlSec = 300;
    } else {
      return new Response(
        JSON.stringify({ ok: true, service: 'stock-market-pro-v2-edge-proxy', routes: ['/yahoo/chart', '/twse/openapi'] }),
        { headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) } },
      );
    }

    const res = await fetch(upstream, {
      headers: { 'User-Agent': 'Mozilla/5.0 (StockMarketPro-v2 Edge Proxy)' },
      cf: { cacheTtl: ttlSec, cacheEverything: true } as RequestInitCfProperties,
    });

    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${ttlSec}`,
        ...corsHeaders(origin),
      },
    });
  },
};
