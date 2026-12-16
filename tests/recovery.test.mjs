// Run with Node 22+ using node --test tests/recovery.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {sourceURL, extract} from "../src/core/links.js";
import {resolveBatch} from "../src/core/host.js";
import {exportText} from "../src/core/jdownloader.js";

const name = n => "Demo.part0" + n + ".rar";
const part = n => ({
  name:name(n), page:"https://fuckingfast.co/example" + n + "#" + name(n),
  direct:null, state:"waiting"
});
const direct = n => "https://dl.fuckingfast.co/dl/example" + n;
const ready = n => ({...part(n),direct:direct(n),state:"ready"});
const redirect = n => new Response("",{headers:{"HX-Redirect":direct(n)}});

test("follow real landing redirects and never guess an alternate /f/ path", async t => {
  const item = part(26);
  const requests = [];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    requests.push([String(url),options.redirect]);
    const response = redirect(26);
    Object.defineProperty(response,"url",{value:"https://fuckingfast.co/example26/?locale=fr"});
    return response;
  });
  await resolveBatch([item],new AbortController().signal,()=>{});
  assert.deepEqual(requests,[["https://fuckingfast.co/example26","follow"]]);
  assert.equal(item.direct,direct(26));
});

test("do not use the link of a different part after a redirect",async t=>{
  const item = part(26);
  t.mock.method(globalThis,"fetch",async ()=>{
    const response = redirect(27);
    Object.defineProperty(response,"url",{value:part(27).page});
    return response;
  });
  await resolveBatch([item],new AbortController().signal,()=>{});
  assert.equal(item.state,"redirect");
  assert.equal(item.direct,null);
});

test("a manually opened matching tab supplies the missing part without refetching it",async t=>{
  const supported = {id:26,url:"https://fuckingfast.co/f/example26?show=1",status:"complete"};
  const calls = [];
  let fetched = 0;
  const old = globalThis.chrome;
  t.after(()=>{if (old === undefined) delete globalThis.chrome; else globalThis.chrome = old;});
  globalThis.chrome = {
    tabs:{query:async()=>[
      {id:1,url:part(27).page,status:"complete"},
      {id:2,url:part(26).page,status:"loading"},
      {id:3,url:"https://fuckingfast.co.example.org/example26",status:"complete"},
      supported
    ]},
    scripting:{executeScript:async ({target,args})=>{
      calls.push([target.tabId,args[0],args[3]]);
      return [{result:{link:direct(26)}}];
    }}
  };
  t.mock.method(globalThis,"fetch",async()=>{fetched++; return new Response("",{status:404});});
  const items=[ready(25),part(26),ready(27)];
  await resolveBatch(items,new AbortController().signal,()=>{});
  assert.equal(fetched,0);
  assert.deepEqual(calls,[[26,part(26).page,true]]);
  assert.equal(exportText(items,"direct"),[25,26,27].map(direct).join("\r\n"));
});

test("a single pasted volume does not trigger a game-page request", async () => {
  const source = sourceURL(part(26).page);
  const {items,warning} = await extract(source,new AbortController().signal,()=>{});
  assert.deepEqual(items.map(i=>i.name),[name(26)]);
  assert.equal(warning,"");
  assert.throws(()=>sourceURL("https://fuckingfast.co.example.net/example26"));
});

test("retry a temporary 404 once and leave the adjacent resolved links untouched", async t => {
  const items = [ready(25),part(26),ready(27)];
  let calls = 0;
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(String(url),part(26).page.split("#")[0]);
    calls++;
    return calls === 1 ? new Response("",{status:404}) : redirect(26);
  });
  await resolveBatch(items,new AbortController().signal,()=>{});
  assert.equal(calls,2);
  assert.equal(items[1].status,undefined);
  assert.deepEqual(exportText(items,"direct").split("\r\n"),[25,26,27].map(direct));
});

test("do not retry a verification request, a rate limit or a 410",async t=>{
  for(const [status,state] of [[403,"blocked"],[429,"limited"],[410,"missing"]]){
    const fn = t.mock.method(globalThis,"fetch",async()=>new Response("",{status}));
    const item = part(26);
    await resolveBatch([item],new AbortController().signal,()=>{});
    assert.equal(item.state,state);
    assert.equal(fn.mock.callCount(),1);
    fn.mock.restore();
  }
});

test("only explicitly selected, matching mirror pages fill a failed volume",()=>{
  const alternate = "https://filekeeper.net/examplefile/" + name(26);
  const missing = {...part(26),state:"missing",mirrors:{filekeeper:alternate}};
  const items = [ready(25),missing,ready(27)];
  assert.throws(()=>exportText(items,"direct"));
  assert.equal(exportText(items,"filekeeper"),[direct(25),alternate,direct(27)].join("\r\n"));
  for(const url of [
    alternate.replace("026","027"),
    alternate.replace("filekeeper.net","filekeeper.net.example.org"),
    alternate.replace("filekeeper.net","user@filekeeper.net"),
    alternate.replace("https:","http:")
  ]){
    missing.mirrors.filekeeper = url;
    assert.throws(()=>exportText(items,"filekeeper"));
  }
});
