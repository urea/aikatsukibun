import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { LibraryTotals } from '../../Encore/cloudflare/metrics.js';

function fixture() {
  const storage = new Map();
  storage.put = storage.set.bind(storage);
  const state = { storage };
  const calls = { count: 0, offline: false };
  const db = {
    prepare(sql) { return { bind: () => sql }; },
    async batch() {
      calls.count++;
      if (calls.offline) throw new Error('D1 offline');
      return [{results:[{key:'abcdefghijk',plays:42}]}, {results:[{key:'all',plays:42,visits:14,first_day:'2026-12-19'}]}];
    },
  };
  const env = { ENCORE_DB: db };
  const totals = new LibraryTotals(state, env);
  env.TOTALS = {idFromName: s=>s, get: () => totals};
  return { calls, env, totals, state };
}
test('100 simultaneous library views and repeated GETs share one D1 list read', async () => {
  const {calls,env} = fixture();
  const get = async () => (await worker.fetch(new Request('https://example.org/metrics'),env)).json();
  const all = await Promise.all(Array.from({length:100}, get));
  assert.ok(all.every(r=>r.byVideo.abcdefghijk===42 && !r.stale));
  assert.equal((await get()).total,14);
  assert.equal(calls.count,1);
});
test('15 minute refresh, persistent fallback across restart, retry and recovery', async () => {
  const {calls,totals,state,env} = fixture();
  const now = Date.now();
  const a = await totals.snapshot(now);
  calls.offline = true;
  const restarted = new LibraryTotals(state,env);
  assert.deepEqual(await restarted.snapshot(now+899999),a);
  assert.equal(calls.count,1);
  assert.deepEqual(await restarted.snapshot(now+900000),{...a,stale:true});
  assert.deepEqual(await restarted.snapshot(now+1199999),{...a,stale:true});
  assert.equal(calls.count,2);
  calls.offline = false;
  const b = await restarted.snapshot(now+1200000);
  assert.equal(b.stale,false);
  assert.notEqual(a.asOf,b.asOf);
  assert.equal(calls.count,3);
});
test('no saved counts gives 503 and POST failure never looks successful', async ()=>{
  const {calls,env} = fixture();
  calls.offline=true;
  const url='https://example.org/metrics';
  for(let i=0;i<2;i++) assert.equal((await worker.fetch(new Request(url),env)).status,503);
  assert.equal(calls.count,1);
  const body=JSON.stringify({type:'visit'});
  const headers={Origin:'https://aikatsu-encore-kibun.vercel.app','Content-Type':'text/plain','Content-Length':String(body.length)};
  assert.equal((await worker.fetch(new Request(url,{headers,method:'POST',body}),env)).status,503);
  assert.equal(calls.count,2);
});
