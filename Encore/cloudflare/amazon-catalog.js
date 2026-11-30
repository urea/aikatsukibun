import { affiliateAsins } from '../affiliate-products.js';

const marketplace = 'www.amazon.co.jp';
const partnerTag = 'mczd-22';
const resources = ['itemInfo.title', 'itemInfo.byLineInfo', 'images.primary.medium',
  'offersV2.listings.availability', 'offersV2.listings.isBuyBoxWinner',
  'offersV2.listings.price', 'offersV2.listings.dealDetails', 'offersV2.listings.type'];
const availabilityLabels = new Map([
  ['PREORDER', 'preorder'], ['INSTOCK', 'in_stock'], ['INSTOCKSCARCE', 'in_stock'], ['LEADTIME', 'other'],
]);
const waitForQuota = () => new Promise(resolve => setTimeout(resolve, 1100));
let oauth;

function retryDelay(response, body) {
  const header = response.headers.get('retry-after');
  const time = header && !Number.isFinite(Number(header)) ? Date.parse(header) - Date.now() : Number(header) * 1000;
  return Math.max(0, time || 0, Number(body?.retryAfterSeconds) * 1000 || 0);
}

async function post(url, payload, headers = {}) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(7000), redirect: 'manual',
  });
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data;
  if (response.status === 404 && data?.type === 'ResourceNotFoundException') return null;
  throw Object.assign(new Error('Amazon request failed'), { status: response.status, retryDelay: retryDelay(response, data) });
}

async function accessToken(env) {
  const clientId = env.AMAZON_CREATORS_CLIENT_ID;
  if (oauth?.id === clientId && oauth.until > Date.now() + 45_000) return oauth.value;
  const result = await post('https://api.amazon.co.jp/auth/o2/token', {
    grant_type: 'client_credentials', scope: 'creatorsapi::default',
    client_id: clientId, client_secret: env.AMAZON_CREATORS_CLIENT_SECRET,
  });
  if (typeof result?.access_token !== 'string' || !result.access_token || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw new Error('Amazon token unavailable');
  }
  oauth = { id: clientId, value: result.access_token, until: Date.now() + Math.min(result.expires_in, 3600) * 1000 };
  return oauth.value;
}

async function requestItems(env, operation, parameters) {
  const request = async () => post(`https://creatorsapi.amazon/catalog/v1/${operation}`,
    { ...parameters, marketplace, partnerTag, condition: 'New', resources },
    { Authorization: `Bearer ${await accessToken(env)}`, 'x-marketplace': marketplace });
  let data;
  try {
    data = await request();
  } catch (error) {
    if (error.status !== 401) throw error;
    oauth = undefined;
    await waitForQuota();
    data = await request();
  }
  if (data === null) return [];
  const container = operation === 'searchItems' ? data.searchResult : data.itemsResult ?? data.itemResults;
  if (Array.isArray(container?.items)) return container.items;
  if (container?.totalResultCount === 0 && container.items == null) return [];
  throw new Error('Invalid Amazon catalog response');
}

function trustedUrl(value, validHost) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && validHost(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

function displayPrice(offer) {
  // Special offers can require a subscription or end before the shared cache expires.
  if (offer.violatesMAP || offer.type || offer.dealDetails?.accessType || offer.dealDetails?.endTime) return;
  const money = offer.price?.money;
  if (money?.currency === 'JPY' && Number.isFinite(money.amount) && money.amount > 0
    && typeof money.displayAmount === 'string' && money.displayAmount.trim()) {
    return money.displayAmount.trim();
  }
}

function productFrom(item, curated) {
  const asin = item?.asin;
  const title = item?.itemInfo?.title?.displayValue;
  if (typeof asin !== 'string' || !/^[A-Z0-9]{10}$/.test(asin) || typeof title !== 'string' || !title.trim()) return null;
  const normalized = title.normalize('NFKC');
  // The enrollment set was explicitly removed from the pool, including search results.
  if (/入学(?:準備|グッズ|用品|応援|お祝い)?[\s・]*セット/.test(normalized)) return null;
  if (!curated) {
    const byline = item.itemInfo.byLineInfo;
    const maker = [byline?.brand?.displayValue, byline?.manufacturer?.displayValue, normalized].join(' ').normalize('NFKC');
    if (!/アイカツ|aikatsu/i.test(normalized) || /まとめ売り|単品|非公式|バラ売り|ばら売り|中古/.test(normalized)
      || !/バンダイ|bandai|小学館|講談社|kadokawa|ムービック|movic|エンスカイ|ensky|ブシロード|bushiroad|サンスター文具/i.test(maker)) return null;
  }
  const href = item.detailPageURL;
  const imageUrl = item.images?.primary?.medium?.url;
  const url = trustedUrl(href, host => host === marketplace);
  if (url?.searchParams.get('tag') !== partnerTag ||
      !trustedUrl(imageUrl, host => ['.media-amazon.com', '.images-amazon.com', '.ssl-images-amazon.com'].some(suffix => host.endsWith(suffix)))) return null;

  const listings = item.offersV2?.listings;
  if (!Array.isArray(listings)) return null;
  const best = listings.find(listing => listing?.isBuyBoxWinner === true) ?? listings[0];
  const type = best?.availability?.type;
  const status = typeof type === 'string' ? type.replaceAll('_', '').toUpperCase() : '';
  const availability = availabilityLabels.get(status);
  if (!availability) return null;
  const price = displayPrice(best);
  return { asin, title, href, imageUrl, availability, ...(price ? { price } : {}) };
}

export function groupAmazonProducts(fixed, discovered) {
  const pinned = new Map(fixed.map(item => [item?.asin, item]));
  const unique = new Map();
  // A hand-picked lead, then new releases and remaining hand-picked products.
  const orderedAsins = ['B0HNJ5QK3D', ...affiliateAsins.filter(asin => asin !== 'B0HNJ5QK3D')];
  const known = orderedAsins.map(asin => productFrom(pinned.get(asin), true)).filter(Boolean);
  for (const p of [...known.slice(0, 1), ...discovered.map(item => productFrom(item, false)), ...known.slice(1)]) {
    if (p && !unique.has(p.asin)) unique.set(p.asin, p);
  }
  const sorted = [...unique.values()].sort((a, b) => Number(b.availability === 'preorder') - Number(a.availability === 'preorder'));
  const cards = p => /バインダー|カードファイル|スリーブ|カードホルダー|カードケース/.test(p.title.normalize('NFKC'));
  return [
    { id: 'new', items: sorted.filter(p => !cards(p)).slice(0, 3) },
    { id: 'cards', items: sorted.filter(cards).slice(0, 3) },
  ].filter(group => group.items.length > 0);
}

export async function fetchAmazonGroups(env) {
  const fixed = await requestItems(env, 'getItems', { itemIds: affiliateAsins, itemIdType: 'ASIN' });
  await waitForQuota();
  const discovered = await requestItems(env, 'searchItems', {
    keywords: 'アイカツ', searchIndex: 'All', sortBy: 'NewestArrivals', itemCount: 10,
  });
  return groupAmazonProducts(fixed, discovered);
}
