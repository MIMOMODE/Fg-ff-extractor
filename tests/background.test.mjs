import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as pause} from "node:timers/promises";

// Run the actual worker dispatcher with in-memory browser APIs. All requests
// are mocked, including the JDownloader probe and the single batch POST.
test("the article can only start its own job and a repeated click cannot submit it twice",async context=>{
  const extensionId="test-extension";
  const base="chrome-extension://"+extensionId+"/";
  const game="https://fitgirl-repacks.site/demo/";
  const popup={id:extensionId,url:base+"index.html"};
  const article={id:extensionId,frameId:0,tab:{id:7,windowId:2},url:game};
  const page='<article><div class="entry-content"><a href="https://fuckingfast.co/vol1#Test.part1.rar">file</a></div></article>';
  const noop=()=>{};
  const local={},session={},requests=[];
  const store=data=>({
    get:async()=>structuredClone(data),
    set:async patch=>Object.assign(data,structuredClone(patch)),
    setAccessLevel:async()=>{}
  });
  let receive,opened=0;
  const savedChrome=globalThis.chrome;
  context.after(()=>{
    if(savedChrome===undefined) delete globalThis.chrome;
    else globalThis.chrome=savedChrome;
  });
  globalThis.chrome={
    runtime:{id:extensionId,getURL:path=>base+path,onMessage:{addListener:fn=>{receive=fn;}},
      onInstalled:{addListener:noop},onStartup:{addListener:noop}},
    storage:{local:store(local),session:store(session)},
    tabs:{get:async()=>({url:game,status:"complete"}),query:async()=>[]},
    scripting:{executeScript:async()=>[{result:{url:game,html:page}}]},
    action:{setBadgeText:noop,setBadgeBackgroundColor:noop,openPopup:async()=>{opened++;}}
  };
  context.mock.method(globalThis,"fetch",async(input,opts)=>{
    const url=String(input);
    requests.push([url,opts.method || "GET"]);
    if(url.endsWith("/flash/")) return new Response("JDownloader");
    if(url.endsWith("/flash/add")) return new Response("ok");
    if(url===game) {
      const response=new Response(page);
      Object.defineProperty(response,"url",{value:game});
      return response;
    }
    if(url==="https://fuckingfast.co/vol1")return new Response("https://dl.fuckingfast.co/dl/mock");
    throw new Error("Unexpected request");
  });
  await import("../src/launch.js");
  const request=(type,sender=popup,data={})=>new Promise(resolve=>receive({type,...data},sender,resolve));
  const until=async phase=>{
    for(let i=0;i<100;i++){
      if(session.current?.phase===phase && local.recent?.[0].phase===phase) return;
      await pause(5);
    }
    assert.fail("Worker did not reach "+phase);
  };
  assert.equal((await request("init",popup,{legacy:{auto:true,language:"ar"}})).data.settings.auto,true);
  assert.equal((await request("prefs",article,{patch:{history:false}})).ok,false);
  assert.equal((await request("pageStart",{...article,frameId:1})).ok,false);
  assert.equal((await request("pageStart",{...article,url:"https://example.org/demo/"})).ok,false);
  assert.equal((await request("pageStart",{...article,id:"other"})).ok,false);
  assert.equal(requests.length,0);
  assert.equal((await request("pageStart",article,{url:"https://fitgirl-repacks.site/other/"})).ok,true);
  await until("sent");
  const {id,url}=session.current;
  assert.equal(url,game);
  assert.equal(local.recent.length,1);
  assert.doesNotMatch(JSON.stringify(local),/dl\.fuckingfast/);
  const second=await request("pageStart",article);
  assert.equal(second.data.submitted,true);
  assert.equal(opened,2);
  assert.equal((await request("send",popup,{id,mode:"direct"})).ok,false);
  assert.equal((await request("reset")).ok,true);
  assert.equal((await request("restore",popup,{id})).ok,true);
  await until("complete");
  assert.equal(requests.filter(([,method])=>method==="POST").length,1);
  assert.equal((await request("remove",popup,{id:null})).ok,true);
  assert.deepEqual(local.recent,[]);
  assert.equal((await request("select",popup,{id,indices:[0],value:false})).ok,true);
  assert.deepEqual(local.recent,[]);
});

test("a verified host can resume the active article exactly once and never a cleared job",async t=>{
  const original=globalThis.chrome;
  t.after(()=>{globalThis.chrome=original;});
  const {newJob}=await import("../src/core/runner.js");
  const {preferences}=await import("../src/core/preferences.js");
  const game="https://dodi-repacks.site/123-demo/";
  const host="https://www.up-4ever.net/bbbbbbbbbbbb";
  const torrent="https://mirror.test/demo.torrent";
  const settings=preferences({manager:true,auto:true});
  const session={current:{...newJob(new URL(game),settings),phase:"partialJob",title:"Demo",
    reviewLinks:[{kind:"Torrent",host:"Up-4ever",url:host,intermediate:"https://zovo.to/abc"}]}};
  const local={settings},store=data=>({
    get:async()=>structuredClone(data),set:async patch=>Object.assign(data,structuredClone(patch)),
    setAccessLevel:async()=>{},remove:async name=>{delete data[name];}
  });
  const extension="chrome-extension://test-extension/";
  let receive,updated,inspections=0,links=[],batch;
  const added=[];
  const tab={id:111,status:"complete",url:host};
  const noop=()=>{};
  const event=()=>{
    const listeners=new Set();
    return {addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),
      fire:data=>{for(const f of listeners)f(data);}};
  };
  const port={onMessage:event(),onDisconnect:event(),disconnect:noop,
    postMessage(payload){
      if(payload.type==="add"){added.push(payload);batch=payload.batch;}
      const status={progress:batch?[{batch,count:1,state:"Queued"}]:[],renew:[],batches:batch?[batch]:[],pending:false};
      queueMicrotask(()=>port.onMessage.fire({ok:true,result:status}));
    }};
  globalThis.chrome={
    runtime:{id:"test-extension",getURL:path=>extension+path,onMessage:{addListener:fn=>{receive=fn;}},
      onInstalled:{addListener:noop},onStartup:{addListener:noop},connectNative:()=>port},
    storage:{local:store(local),session:store(session)},
    tabs:{get:async()=>tab,onUpdated:{addListener:fn=>{updated=fn;}}},
    action:{setBadgeText:noop,setBadgeBackgroundColor:noop},
    scripting:{executeScript:async opts=>{
      inspections++;
      assert.deepEqual(opts.args,[host,true]);
      return [{result:links}];
    }}
  };
  await import("../src/launch.js?host-recovery");
  const request=(type,data={})=>new Promise(resolve=>receive({type,...data},
    {id:"test-extension",url:extension+"index.html"},resolve));
  await request("init");
  const loaded=(url=host)=>updated(tab.id,{status:"complete"},{...tab,url});
  await loaded(host+"?other");
  assert.equal(inspections,0);
  links=[torrent,"https://mirror.test/bait.torrent"];
  await loaded();
  assert.equal(inspections,1);
  assert.equal(added.length,0);
  links=[torrent];
  await Promise.all([loaded(),loaded()]);
  for(let i=0;i<100 && session.current?.phase!=="sent";i++)await pause(5);
  assert.equal(session.current.phase,"sent");
  assert.equal(added.length,1);
  assert.equal(added[0].files[0].automaticArticle,game);
  assert.deepEqual(added[0].files[0].sources,[torrent]);
  await loaded();
  assert.equal(added.length,1);
  assert.doesNotMatch(JSON.stringify(local),/up-4ever|demo\.torrent|zovo\.to/);
  await request("reset");
  await loaded();
  assert.equal(added.length,1);
});
