import test from "node:test";
import assert from "node:assert/strict";
import {exportText,sendToJD} from "../src/core/jdownloader.js";

const ready = {name:"Demo.part001.rar",state:"ready",
  page:"https://fuckingfast.co/test123#Demo.part001.rar",
  direct:"https://dl.fuckingfast.co/dl/test-token?sig=rt%2B%3D&n=1"};
const other = {name:"Demo.part002.rar",state:"missing",
  page:"https://fuckingfast.co/test234#Demo.part002.rar",
  mirrors:{filekeeper:"https://filekeeper.net/test234/Demo.part002.rar",
    datanodes:"https://datanodes.to/test234/Demo.part002.rar"}};
const cnl={forJDownloader:true};
const base="http://127.0.0.1:9666/flash/";
const probe=()=>new Response("JDownloader\r\n");

test("only signed direct links get the DirectHTTP marker for Click'n'Load",()=>{
  const marked="directhttp://"+ready.direct;
  assert.equal(exportText([ready],"direct",cnl),marked);
  assert.equal(exportText([ready],"readyOnly",cnl),marked);
  assert.equal(exportText([ready],"direct"),ready.direct);
  assert.equal(exportText([ready],"page",cnl),ready.page);
  for (const provider of ["filekeeper","datanodes"]) {
    const direct=provider==="filekeeper"?"https://edge01.fetchio.cc/f/sample?sig=abc":"https://cdn.datanodes.to/d/sample";
    const recovered={...other,direct,provider,state:"ready"};
    assert.equal(exportText([ready,recovered],"direct",cnl),marked+"\r\ndirecthttp://"+direct);
    assert.equal(exportText([ready,other],provider,cnl),marked+"\r\n"+other.mirrors[provider]);
    assert.equal(exportText([recovered],"direct"),direct);
  }
  assert.throws(()=>exportText([other],"direct",cnl));
  assert.throws(()=>exportText([{...ready,direct:"https://untrusted.invalid/dl/fake"}],"direct",cnl));
});

test("a complete list starts automatically in one Click'n'Load request",async t=>{
  const text=exportText([ready,{...other,state:"ready",provider:"filekeeper",
    direct:"https://edge01.fetchio.cc/f/sample?sig=abc%2B%3D&part=2"}],"direct",cnl);
  const requests=[];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    requests.push({url,body:opts.body?.toString()});
    return url===base ? probe() : new Response(null,{status:204});
  });
  await sendToJD(text);
  assert.deepEqual(requests.map(r=>r.url),[base,base+"add"]);
  assert.equal(requests[0].body,undefined);
  const form=new URLSearchParams(requests[1].body);
  assert.deepEqual(form.getAll("autostart"),["true"]);
  assert.equal(form.get("urls"),text);
  assert.equal(form.get("urls").split("\r\n").length,2);
});

test("an offline collector can recover with one POST, preserving encoding and accepting 204",async t=>{
  let checks=0, retries=0, posts=0, started=0;
  const text=exportText([ready,other],"filekeeper",cnl);
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if (url===base) {
      if (++checks<3) throw new TypeError("offline");
      return probe();
    }
    posts++;
    assert.equal(url,base+"add");
    assert.equal(opts.method,"POST");
    const form=new URLSearchParams(opts.body.toString());
    assert.equal(form.get("urls"),text);
    assert.deepEqual(form.getAll("autostart"),["true"]);
    assert.equal(opts.redirect,"error");
    return new Response(null,{status:204});
  });
  await sendToJD(text,{waitForRetry:async()=>{retries++;},onPosting:()=>{started++;}});
  assert.deepEqual([checks,retries,posts,started],[3,2,1,1]);
});

test("cancelling the pending batch prevents a later post",async t=>{
  const controller=new AbortController();
  const requests=[];
  t.mock.method(globalThis,"fetch",async url=>{requests.push(url);throw new TypeError("offline");});
  await assert.rejects(sendToJD("test",{signal:controller.signal,waitForRetry:async()=>controller.abort()}),{name:"AbortError"});
  assert.deepEqual(requests,[base]);
});

test("an unknown local service never receives the list",async t=>{
  const calls=t.mock.method(globalThis,"fetch",async()=>new Response("<html>Unknown server</html>"));
  await assert.rejects(sendToJD("test",{waitForRetry:()=>assert.fail()}),{code:"jdUnexpected"});
  assert.equal(calls.mock.callCount(),1);
});

test("legacy success is accepted and an unconfirmed POST is never retried automatically",async t=>{
  let posts=0;
  t.mock.method(globalThis,"fetch",async url=>{
    if (url===base) return probe();
    posts++;
    if (posts===1) return new Response("success\r\n");
    if (posts===2) return new Response("failed denied");
    throw new Error("lost response");
  });
  const options={waitForRetry:()=>assert.fail("repeated POST")};
  await sendToJD("test",options);
  await assert.rejects(sendToJD("test",options),{code:"jdFailed"});
  await assert.rejects(sendToJD("test",options),{code:"jdUnknown"});
  assert.equal(posts,3);
});
