import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { affiliateAsins } from '../../Encore/affiliate-products.js';
import { fetchAmazonGroups, groupAmazonProducts } from '../../Encore/cloudflare/amazon-catalog.js';
import { getAmazonProducts, recordAmazonClick } from '../../Encore/cloudflare/amazon-store.js';
import { POST as click } from '../../Encore/api/amazon-product-click.js';
import { productClickResponse } from '../../Encore/server/amazon-api.js';

function item(asin, title, availability = 'IN_STOCK', overrides = {}) {
  return {
    asin, detailPageURL: `https://www.amazon.co.jp/dp/${asin}?tag=mczd-22&linkCode=own`,
    images: { primary: { medium: { url: 'https://m.media-amazon.com/images/I/sample.jpg' } } },
    itemInfo: { title: { displayValue: title }, byLineInfo: { brand: { displayValue: 'BANDAI' } } },
    offersV2: { listings: [{ isBuyBoxWinner: true, availability: { type: availability } }] }, ...overrides,
  };
}

function memoryDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../Encore/cloudflare/amazon-products.sql', import.meta.url), 'utf8'));
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let args = [];
      return {
        bind(...params) {
          args = /\?\d+/.test(sql) ? [Object.fromEntries(params.map((p, i) => [String(i + 1), p]))] : params;
          return this;
        },
        async first() { return statement.get(...args) ?? null; },
        async run() { return { meta: statement.run(...args) }; },
      };
    },
  };
  return { sqlite, env: { ENCORE_DB: db, AMAZON_CREATORS_CLIENT_ID: 'test-id', AMAZON_CREATORS_CLIENT_SECRET: 'test-secret' } };
}

test('商品候補は6件を基に予約・在庫と正しい画像とタグを確認、入学セットや同一ASINを除外', () => {
  assert.equal(affiliateAsins.length, 6);
  const camera = item('B0HNJ5QK3D', 'アイカツフォン');
  const file = item('B0H8BX5WRF', 'アンコール カードファイル');
  const preorder = item('B000000001', 'アイカツ！ 新作', 'PRE_ORDER');
  const groups = groupAmazonProducts([file, camera], [
    camera, preorder, item('B000000002', 'アイカツ！ 入学セット'), item('B000000003', 'アイカツ！', 'AVAILABLE_DATE'),
    item('B000000004', 'アイカツ！バインダー', 'IN_STOCK', { detailPageURL: 'https://www.amazon.co.jp/dp/B000000004?tag=other-22' }),
    item('B000000005', 'アイカツ！グッズ', 'IN_STOCK', { images: { primary: { medium: { url: 'https://other.example/foo.jpg' } } } }),
    item('B000000006', 'アイカツ！単品カード'),
  ]);
  assert.deepEqual(groups.map(group => [group.id, group.items.map(p => p.asin)]),
    [['new', [preorder.asin, camera.asin]], ['cards', [file.asin]]]);
  assert.equal(groups[0].items[0].href, preorder.detailPageURL);
  assert.equal(groups[0].items[0].availability, 'preorder');
});

test('D1キャッシュは同時更新を一本化し、期限内だけ旧データを提供、期限切れ・失敗後は再試行を抑制', async () => {
  const { sqlite, env } = memoryDatabase();
  const groups = groupAmazonProducts([item('B0HNJ5QK3D', 'アイカツフォン')], []);
  let release;
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const work = getAmazonProducts(env, () => { started(); return new Promise(resolve => { release = resolve; }); });
  await ready;
  const avoid = () => { assert.fail('second caller attempted a refresh'); };
  assert.equal(await getAmazonProducts(env, avoid), null);
  release(groups);
  const saved = await work;
  assert.deepEqual(saved.groups, groups);
  assert.equal(saved.expiresAt - saved.fetchedAt, 60 * 60_000);
  assert.deepEqual(await getAmazonProducts(env, avoid), saved);
  sqlite.exec('UPDATE encore_amazon_cache SET fetched_at=fetched_at-51*60*1000');
  const failed = async () => { throw Object.assign(new Error('busy'), { status: 429, retryDelay: 5000 }); };
  const stale = await getAmazonProducts(env, failed);
  assert.deepEqual(stale.groups, groups);
  assert.equal(stale.fetchedAt, saved.fetchedAt - 51 * 60_000);
  sqlite.exec('UPDATE encore_amazon_cache SET fetched_at=fetched_at-15*60*1000');
  assert.equal(await getAmazonProducts(env, avoid), null);
  sqlite.exec('UPDATE encore_amazon_cache SET retry_at=0');
  assert.deepEqual((await getAmazonProducts(env, async () => [])).groups, []);
  assert.deepEqual((await getAmazonProducts(env, avoid)).groups, []);
  sqlite.close();
});

test('価格は選んだ販売条件の表示用円価格を使い、掲載制限や特別な条件があれば商品情報だけ返す', () => {
  const preferred = { isBuyBoxWinner: true, availability: { type: 'PREORDER' },
    price: { money: { amount: 13200, displayAmount: '￥13,200', currency: 'JPY' } } };
  const secondary = { availability: { type: 'IN_STOCK' },
    price: { money: { amount: 999, displayAmount: '￥999', currency: 'JPY' } } };
  const withOffers = changes => groupAmazonProducts([item('B0HNJ5QK3D', 'アイカツフォン', 'PREORDER', {
    offersV2: { listings: [secondary, { ...preferred, ...changes }] },
  })], [])[0].items[0];

  assert.equal(withOffers({}).price, '￥13,200');
  assert.equal(withOffers({}).availability, 'preorder');
  for (const changes of [
    { violatesMAP: true },
    { type: 'SUBSCRIBEAND_SAVE' },
    { type: 'LIGHTNINGDEAL' },
    { dealDetails: { accessType: 'PRIME_EXCLUSIVE' } },
    { dealDetails: { endTime: '2026-12-02T03:00:00Z' } },
    { price: { money: { ...preferred.price.money, currency: 'USD' } } },
    { price: { money: { ...preferred.price.money, amount: null } } },
    { price: { money: { ...preferred.price.money, displayAmount: '' } } },
    { price: undefined },
  ]) {
    assert.equal(withOffers(changes).price, undefined);
    assert.equal(withOffers(changes).availability, 'preorder');
  }
});

test('商品取得は公式の日本向けエンドポイントで既存ASIN全件を一括取得し、認証を使い回して新着を検索する', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers, redirect: init.redirect });
    if (url.endsWith('/token')) return Response.json({ access_token: 'unit-test-only', expires_in: 3600 });
    if (url.endsWith('/getItems')) return Response.json({ itemResults: { items: [item('B0HNJ5QK3D', 'アイカツフォン')] } });
    return Response.json({ searchResult: { totalResultCount: 0 } });
  });
  const groups = await fetchAmazonGroups({ AMAZON_CREATORS_CLIENT_ID: 'fixture-user', AMAZON_CREATORS_CLIENT_SECRET: 'fixture-secret' });
  assert.deepEqual(calls.map(call => call.url), ['https://api.amazon.co.jp/auth/o2/token',
    'https://creatorsapi.amazon/catalog/v1/getItems', 'https://creatorsapi.amazon/catalog/v1/searchItems']);
  assert.deepEqual(calls[1].body.itemIds, affiliateAsins);
  assert.equal(calls[1].body.condition, 'New');
  assert.equal(calls[2].body.sortBy, 'NewestArrivals');
  assert.ok(calls[1].body.resources.includes('offersV2.listings.price'));
  assert.deepEqual(calls[2].body.resources, calls[1].body.resources);
  assert.equal(calls[1].body.partnerTag, 'mczd-22');
  assert.equal(calls[1].headers['x-marketplace'], 'www.amazon.co.jp');
  assert.equal(calls[2].headers.Authorization, 'Bearer unit-test-only');
  assert.ok(calls.every(call => call.redirect === 'manual'));
  assert.equal(groups[0].items[0].asin, 'B0HNJ5QK3D');
});

test('広告クリックは日本時間の日付と回数だけを保存し、サイトをまたぐPOSTでは集計しない', async () => {
  const { sqlite, env } = memoryDatabase();
  await Promise.all([recordAmazonClick(env.ENCORE_DB), recordAmazonClick(env.ENCORE_DB)]);
  const rows = sqlite.prepare('SELECT * FROM encore_amazon_clicks_daily').all();
  assert.equal(rows.length, 1);
  assert.deepEqual({ ...rows[0] }, { date_jst: new Date(Date.now() + 9*3600_000).toISOString().slice(0, 10), clicks: 2 });
  const url = 'https://encore.example/api/amazon-product-click';
  assert.equal((await click(new Request(url, { method: 'POST', headers: { origin: 'https://other.example' } }))).status, 403);
  sqlite.close();
});

test('ローカルからの確認クリックは本番Workerに届かず、ループバックの試験Workerだけが受け取る', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, JSON.parse(init.body).method]);
    return Response.json({ result: true });
  });
  const origin = 'http://localhost:18743';
  const req = new Request(origin + '/api/amazon-product-click', { method: 'POST', headers: { origin } });
  const config = { ENCORE_D1_URL: 'https://production.example', ENCORE_D1_TOKEN: 'fixture' };
  assert.equal((await productClickResponse(req, config, { localOnly: true })).status, 204);
  assert.deepEqual(calls, []);
  config.ENCORE_D1_URL = 'http://127.0.0.1:18745';
  assert.equal((await productClickResponse(req, config, { localOnly: true })).status, 204);
  assert.deepEqual(calls, [['http://127.0.0.1:18745/store', 'recordAmazonClick']]);
});
