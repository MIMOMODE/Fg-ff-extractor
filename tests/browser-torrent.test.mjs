import test from "node:test";
import assert from "node:assert/strict";
import {attachmentBatch,completedAttachment} from "../src/core/browser-torrent.js";
import {preferences} from "../src/core/preferences.js";
import {newJob,run} from "../src/core/runner.js";
import {reconcileTransfer} from "../src/core/native.js";

function example(){
  const page="https://www.up-4ever.net/aaaaaaaaaaaa";
  const name="Need for Speed Rivals - [DODI Repack].torrent";
  const source={url:page,kind:"Torrent",intermediate:"https://zovo.to/example",host:"Up-4ever",fileName:name};
  const now=Date.now();
  const job={...newJob(new URL("https://dodi-repacks.site/398-rivals/"),preferences({manager:true,auto:true})),
    phase:"partialJob",title:"Need for Speed Rivals",reviewLinks:[source],
    watchTorrent:{at:now-1000,url:page,batch:crypto.randomUUID()}};
  const record={state:"complete",exists:true,danger:"safe",filename:"C:\\Users\\test\\Downloads\\"+name,
    fileSize:18192,bytesReceived:18192,startTime:new Date(now-500).toISOString(),endTime:new Date(now-50).toISOString(),
    referrer:page,url:"https://cdn.example/temporary",finalUrl:"https://cdn.example/temporary?secret=123"};
  return {job,source,record,now};
}
test("a completed torrent gets one stable local request without a path, referrer or signed URL",async t=>{
  const {job,source,record}=example();
  const batch=attachmentBatch(job,source,record);
  assert.equal(batch.type,"addBrowserTorrent");
  assert.equal(batch.name,source.fileName);
  assert.equal(batch.batch,job.watchTorrent.batch);
  assert.doesNotMatch(JSON.stringify(batch),/secret|Users|up-4ever|temporary|Downloads/);
  const prior=globalThis.chrome;
  t.after(()=>{globalThis.chrome=prior;});
  let query;
  globalThis.chrome={downloads:{search:async q=>{query=q;return [record];}}};
  assert.deepEqual(await completedAttachment(job,source,43),batch);
  assert.equal(query.id,43);
  assert.ok(new RegExp(query.filenameRegex).test(record.filename));
  assert.equal(query.state,"complete");
  assert.equal(query.limit,1);
  const native={post:async(current,msg,commit)=>{
    current.nativeBatch=msg.batch;
    await commit();
    assert.equal(current.submitted,true);
  }};
  await run(job,{type:"browserTorrent",batch},{native,signal:new AbortController().signal},async()=>{},()=>{});
  assert.equal(job.phase,"sent");
  assert.equal(job.attachmentName,source.fileName);
  assert.equal(job.watchTorrent,undefined);
  assert.equal(attachmentBatch(job,source,record),undefined);
  assert.ok(reconcileTransfer(job,{progress:[],batches:[]}));
  assert.equal(job.attachmentName,undefined);
  assert.equal(job.phase,"partialJob");
});
test("unrelated, unsafe, old, incomplete and renamed browser downloads cannot launch the manager",()=>{
  const {job,source,record,now}=example();
  for(const patch of [
    {referrer:"https://ads.example/"},{danger:"dangerous"},{incognito:true},{byExtensionId:"other"},
    {state:"in_progress"},{bytesReceived:1},{exists:false},{fileSize:99999999,bytesReceived:99999999},
    {filename:record.filename+".exe"},{filename:record.filename.replace("Rivals","Other")},
    {startTime:new Date(now-100000).toISOString()},{endTime:"bad"},{finalUrl:"http://localhost/bait.torrent"},
    {url:"https://127.0.0.1/abc"},{url:"https://name:secret@cdn.example/"},
  ])assert.equal(attachmentBatch(job,source,{...record,...patch}),undefined);
  assert.equal(attachmentBatch(job,source,record,now+900001),undefined);
});
test("permission to import one torrent cannot be reused after settings, source or job changes",()=>{
  const {job,source,record}=example();
  for(const patch of [
    {watchTorrent:null},{review:true},{submitted:true},{restored:true},{settings:{manager:false,auto:true}},
    {settings:{manager:true,auto:false}},{items:[{}]},{phase:"sending"},{url:"https://example.com/game/"},
    {reviewLinks:[]},{watchTorrent:{...job.watchTorrent,url:"https://www.up-4ever.net/other"}}
  ])assert.equal(attachmentBatch({...job,...patch},source,record),undefined);
  assert.equal(attachmentBatch(job,{...source},record),undefined);
});

test("attachment event resumes only the opted-in host and duplicate notifications cannot post twice",async t=>{
  const prior=globalThis.chrome;
  t.after(()=>{globalThis.chrome=prior;});
  const {job,source,record}=example();
  delete job.watchTorrent;
  const local={settings:job.settings},session={current:job},calls=[];
  const area=data=>({get:async()=>structuredClone(data),set:async patch=>Object.assign(data,structuredClone(patch)),
    remove:async key=>{delete data[key];},setAccessLevel:async()=>{}});
  const event=()=>{
    const listeners=new Set();
    return {addListener:f=>listeners.add(f),hasListener:f=>listeners.has(f),removeListener:f=>listeners.delete(f),
      emit:v=>{for(const f of listeners)f(v);}};
  };
  const downloads=event(),extension="chrome-extension://mock/";
  let dispatch;
  const port={onMessage:event(),onDisconnect:event(),disconnect(){},postMessage(m){
    if(m.type==="addBrowserTorrent")calls.push(m);
    queueMicrotask(()=>port.onMessage.emit({ok:true,result:{browserTorrent:true,batches:calls.map(c=>c.batch),progress:calls.map(c=>({batch:c.batch,count:1,state:"Queued"})),renew:[]}}));
  }};
  const empty=()=>{};
  globalThis.chrome={
    runtime:{id:"mock",getURL:path=>extension+path,onInstalled:event(),onStartup:event(),
      onMessage:{addListener:fn=>{dispatch=fn;}},connectNative:()=>port},
    action:{setBadgeText:empty,setBadgeBackgroundColor:empty},
    storage:{local:area(local),session:area(session)},permissions:{contains:async()=>true},
    tabs:{create:async args=>{assert.equal(args.url,source.url);}},
    downloads:{onChanged:downloads,search:async options=>{
      assert.equal(options.id,41);
      return [{...record,startTime:new Date().toISOString(),endTime:new Date().toISOString()}];
    }}
  };
  await import("../src/launch.js?test-browser-torrent");
  const request=(url,watch)=>new Promise(resolve=>dispatch({type:"openTorrent",id:job.id,url,watch},
    {id:"mock",url:extension+"index.html"},resolve));
  assert.equal((await request("https://attacker.test/",true)).ok,false);
  assert.equal((await request(source.url,false)).ok,true);
  downloads.emit({id:45,state:{current:"complete"}});
  assert.equal((await request(source.url,true)).ok,true);
  assert.equal(calls.length,0);
  downloads.emit({id:43,state:{current:"interrupted"}});
  for(let i=0;i<2;i++)downloads.emit({id:41,state:{current:"complete"}});
  for(let i=0;i<100 && session.current.phase!=="sent";i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(calls.length,1);
  assert.equal(session.current.phase,"sent");
  assert.equal(session.current.attachmentName,source.fileName);
  assert.equal(session.current.nativeBatch,calls[0].batch);
  assert.doesNotMatch(JSON.stringify(local),/up-4ever|secret|temporary|Downloads/);
});
