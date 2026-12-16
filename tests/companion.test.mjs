import {test} from "node:test";
import assert from "node:assert/strict";
import {fakeApi} from "./fixtures/myjd.mjs";
import {newJob} from "../src/core/runner.js";
import {preferences} from "../src/core/preferences.js";
import {login,logout,addPackage,packages,measure} from "../src/core/myjd.js";
import {emptyQueue,addGames,changeQueue,recoverQueue,nextGame,cacheResult} from "../src/core/queue.js";
import {coverURL,parseGame} from "../src/core/links.js";
import {createMonitor} from "../src/core/monitor.js";
import {verifySignature} from "../src/update/signature.js";

const game=n=>"https://fitgirl-repacks.site/game"+n+"/";
const names=[1,2,3,1].map(game).join("\n");
const marker="KORVI-123456";
function peer(t){
  const api=fakeApi();
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.redirect,"error");
    return new Response(api.respond(url,opts.body));
  });
  return api;
}

test("queue rejects invalid batches atomically, normalizes URLs and accepts only game pages",()=>{
  const line=emptyQueue();
  assert.throws(()=>addGames(line,names+" https://fuckingfast.co/demo"));
  assert.equal(line.games.length,0);
  assert.equal(addGames(line,names+" "+game(1)+"#comment"),3);
  assert.throws(()=>addGames(line,game(1)),{code:"duplicateGame"});
  assert.throws(()=>addGames(line,Array.from({length:41},(_,i)=>game(i+4)).join(" ")),{code:"queueFull"});
  assert.equal(line.games.length,3);
});

test("pause, reorder, skip terminal entries and refuse removal of a running job",()=>{
  const line=emptyQueue();
  addGames(line,names);
  const [a,b,c]=line.games;
  assert.equal(nextGame(line),a);
  a.phase="resolving";
  assert.throws(()=>changeQueue(line,{type:"queueRemove",id:a.id}),{code:"busy"});
  changeQueue(line,{type:"queuePause",paused:true});
  assert.ok(!nextGame(line));
  changeQueue(line,{type:"queueNext",id:c.id});
  changeQueue(line,{type:"queuePause",paused:false});
  a.phase="failed";
  assert.equal(nextGame(line),c);
  changeQueue(line,{type:"queueRemove",id:c.id});
  assert.equal(nextGame(line),b);
});

test("after restart an interrupted send is retained for review, never replayed",()=>{
  const line=emptyQueue();
  addGames(line,names);
  line.games[0].phase="sending";
  line.games[0].submitted=true;
  recoverQueue(line,null);
  assert.ok(line.paused);
  assert.equal(line.games[0].phase,"jdUnknown");
  line.paused=false;
  assert.equal(nextGame(line).url,game(2));
});

test("session cache keeps most recent results within its limit",()=>{
  const job=newJob(new URL(game(1)),preferences());
  let cache=cacheResult([],job);
  cache=cacheResult(cache,{...job,phase:"complete"});
  assert.equal(cache.length,1);
  assert.equal(cache[0].phase,"complete");
  const large={id:"huge",x:"x".repeat(1700000)};
  assert.equal(cacheResult(cache,large).length,1);
});

test("read release data from an article and reject unsafe covers",()=>{
  const data=parseGame('<article><h1 class="entry-title">Atlas – v2.11.4 + Extras</h1>'+
    '<time datetime="2026-01-17T14:05:00+03:00"></time><div class="entry-content"><h3>#4102 Atlas</h3>'+
    '<img class="alignleft" src="https://i3.imageban.ru/out/cover.jpg?t=x"></div></article>');
  assert.deepEqual(data.meta,{published:"2026-01-17",number:"#4102",version:"v2.11.4",cover:"https://i3.imageban.ru/out/cover.jpg"});
  for(const src of ["javascript:alert(1)","http://i3.imageban.ru/a.jpg","https://i3.imageban.ru.evil.example/a.png",
    "https://i3.imageban.ru/a.svg","https://evil.test/a.png","https://x@y.imageban.ru/x.jpg"]){
    assert.equal(coverURL(src),undefined);
  }
});

test("MyJDownloader uses authenticated requests, encrypted device calls and a unique package name",async t=>{
  const api=peer(t);
  const session=await login("Test@Example.org","example");
  assert.equal(session.selected,"mockdevice");
  assert.doesNotMatch(JSON.stringify(session),/example|password|loginSecret/i);
  await addPackage(session,"directhttp://https://example.org/file",marker+" Demo");
  assert.equal(api.posted[0].packageName,marker+" Demo");
  const result=measure({marker},await packages(session));
  assert.equal(result.loaded/result.total,0.375);
  assert.equal(result.eta,135);
  assert.equal(result.state,"downloading");
  assert.equal(result.started,true);
  api.finished=true;
  assert.equal(measure(result,await packages(session)).state,"downloadDone");
  await logout(session);
});

test("unrelated, ambiguous or missing packages never imply a start or ETA",()=>{
  const record={marker};
  const row={name:marker+" Game",running:false,bytesTotal:200,eta:-1};
  assert.equal(measure(record,[{name:"Another title",speed:100}]).state,"waiting");
  assert.equal(measure(record,[row,row]).state,"waiting");
  const idle=measure(record,[row]);
  assert.equal(idle.state,"idleJD");
  assert.equal(idle.started,false);
  assert.equal(idle.eta,null);
});

test("replayed API responses fail closed",async t=>{
  const api=peer(t);
  api.badId=true;
  await assert.rejects(login("test@example.org","example"),{code:"apiOffline"});
});

test("disabled alerts and repeated polling cannot duplicate a desktop notification",async t=>{
  peer(t);
  const saved=globalThis.chrome;
  const alerts=[];
  const session={};
  t.after(()=>{if(saved===undefined) delete globalThis.chrome; else globalThis.chrome=saved;});
  globalThis.chrome={runtime:{getURL:x=>x},notifications:{create:async(id,note)=>alerts.push(note)},
    storage:{session:{get:async()=>session,set:async patch=>Object.assign(session,structuredClone(patch))}}};
  const settings=preferences({notifyExtract:false,language:"en"});
  const monitor=createMonitor(()=>settings);
  await monitor.notify("notifyExtract","extractDone","Demo","testid");
  assert.equal(alerts.length,0);
  await monitor.account({type:"connect",email:"test@example.org",password:"example"});
  await monitor.submit({id:"job",title:"Demo"},"link",async()=>{});
  await monitor.poll(true);
  await monitor.poll(true);
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].title,"Download started");
  assert.equal(session.monitor.transfers[0].eta,135);
  assert.doesNotMatch(JSON.stringify(session.monitor),/sessiontoken|password/);
  await monitor.account({type:"disconnect"});
  assert.equal(session.myJD,null);
});

test("a valid signature from an untrusted key is not an update",async()=>{
  const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
  const bytes=new Uint8Array([3,2,1]);
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},pair.privateKey,bytes);
  await assert.rejects(verifySignature(bytes,signature),{code:"invalidSignature"});
});
