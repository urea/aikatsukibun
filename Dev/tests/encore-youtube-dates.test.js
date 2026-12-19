import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { syncDates, readDates } from '../../Encore/cloudflare/youtube-dates.js';

test('public dates deduplicate clips, skip withdrawn, refresh and expire after failed sync', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../../Encore/cloudflare/youtube-dates.sql',import.meta.url),'utf8'));
  sql.exec("CREATE TABLE encore_shared_videos(source_id TEXT,withdrawn INTEGER); INSERT INTO encore_shared_videos VALUES ('abcdefghijk',0),('abcdefghijk',0),('blocked0000',1),('blocked0000',0)");
  for(let i=0;i<51;i++) sql.prepare('INSERT INTO encore_shared_videos VALUES(?,0)').run(String(i).padStart(11,'0'));
  const db = {
    prepare(query) {
      const stmt=sql.prepare(query);
      let args=[];
      return { bind(...a){args=[Object.fromEntries(a.map((v,i)=>['?'+(i+1),v]))];return this}, first:()=>stmt.get(...args), all:()=>({results:stmt.all(...args)}), run:()=>stmt.run(...args) };
    },
    batch:stmts=>stmts.map(s=>s.all()),
  };
  const env={ENCORE_DB:db,YOUTUBE_API_KEY:'test'};
  const now=Date.now(), day=86400000, date='2026-10-09T23:00:00Z';
  const batches=[];
  const fetchMock=async (url,opts)=>{
    assert.equal(opts.headers['X-Goog-Api-Key'],'test');
    const ids=new URL(url).searchParams.get('id').split(',');
    batches.push(ids);
    return Response.json({items:ids.filter(id=>id==='abcdefghijk').map(id=>({id,snippet:{publishedAt:date}}))});
  };
  await syncDates(env,now,fetchMock);
  assert.deepEqual(batches.map(b=>b.length),[50,4]);
  assert.ok(!batches.flat().includes('blocked0000'));
  assert.deepEqual((await readDates(db,now)).dates,{abcdefghijk:date});
  await syncDates(env,now+300000,fetchMock);
  assert.equal(batches.length,2);
  await syncDates(env,now+day,fetchMock);
  assert.equal(batches.length,4);
  assert.ok(!batches.slice(2).flat().includes('abcdefghijk'));
  await syncDates(env,now+28*day,fetchMock);
  assert.ok(batches.slice(4).flat().includes('abcdefghijk'));
  await assert.rejects(syncDates(env,now+56*day,async()=>new Response(null,{status:403})));
  assert.deepEqual((await readDates(db,now+56*day)).dates,{abcdefghijk:date});
  assert.deepEqual((await readDates(db,now+58*day)).dates,{});
  sql.exec("UPDATE encore_shared_videos SET withdrawn=1 WHERE source_id='abcdefghijk'");
  assert.deepEqual((await readDates(db,now+56*day)).dates,{});
  sql.close();
});
