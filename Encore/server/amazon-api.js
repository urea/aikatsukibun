import { createD1Client } from './d1-client.js';

export async function productListResponse(config) {
  try {
    const store = createD1Client(config.ENCORE_D1_URL, config.ENCORE_D1_TOKEN);
    const snapshot = await store.getAmazonProducts();
    const remaining = Math.floor(((snapshot?.expiresAt ?? 0) - Date.now()) / 1000);
    if (remaining > 0) {
      return Response.json(snapshot, { headers: {
        'Cache-Control': `public, max-age=${Math.min(60, remaining)}, must-revalidate`,
        'Vercel-CDN-Cache-Control': `public, s-maxage=${Math.min(300, remaining)}, must-revalidate`,
      } });
    }
  } catch { /* Product service is independent of song browsing. */ }
  return Response.json({ groups: [], expiresAt: null }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

export async function productClickResponse(request, config, { localOnly = false } = {}) {
  const headers = { 'Cache-Control': 'no-store' };
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (origin !== new URL(request.url).origin || (site && site !== 'same-origin')) {
    return new Response(null, { status: 403, headers });
  }
  try {
    // Local browsing of live data must not put developer clicks into production.
    if (localOnly && (!config.ENCORE_D1_URL ||
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.ENCORE_D1_URL).hostname))) {
      return new Response(null, { status: 204, headers });
    }
    const store = createD1Client(config.ENCORE_D1_URL, config.ENCORE_D1_TOKEN);
    await store.recordAmazonClick();
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
