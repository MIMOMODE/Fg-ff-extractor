import {resolveArticle} from "../src/core/article-resolver.js";
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {sourceURL} from "../src/core/links.js";
import {newJob,run} from "../src/core/runner.js";
import {preferences} from "../src/core/preferences.js";
import {makeBatch} from "../src/core/native.js";
import {externalLink} from "../src/core/sources.js";

const dodi="https://dodi-repacks.site/123-demo/";
const online="https://online-fix.me/games/demo/123-demo.html";
const index="https://uploads.online-fix.me:2053/torrents/Demo/";
const short="https://zovo.to/abc";
const torrent="https://mirror.test/demo.torrent";
const directory='<a href="'+index+'">Скачать Torrent</a>';
const intermediary='<a href="'+short+'">Torrent</a>';
const html=body=>new Response(body,{headers:{"Content-Type":"text/html; charset=UTF-8"}});
const redirect=location=>new Response(null,{status:302,headers:{location}});

async function execute(t,article,links,resolve,settings={},restore=false,resolveOnline){
  const saved=globalThis.fetch,requests=[],batches=[];
  t.after(()=>{globalThis.fetch=saved;});
  globalThis.fetch=async (url,options)=>{
    requests.push(String(url));
    if(String(url)===article){
      const articleBody=article===online?'<div itemprop="articleBody">'+links+'</div>':
        '<article><div class="entry-content">'+links+'</div></article>';
      const response=html("<h1>Demo</h1>"+articleBody);
      Object.defineProperty(response,"url",{value:article});
      return response;
    }
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"manual");
    assert.equal(options.referrerPolicy,"no-referrer");
    return resolve(String(url),options.signal);
  };
  const job=newJob(sourceURL(article),preferences({auto:true,manager:true,...settings}),restore?{id:"old"}:undefined);
  const native={resolveOnline,submit:async(j,items,mode,commit)=>{
    batches.push(makeBatch(j,items,mode));
    await commit();
  }};
  const signal=new AbortController().signal;
  await run(job,{type:"start"},{signal,native},async()=>{},()=>{});
  return {job,batches,requests};
}

test("Online-Fix follows only the game torrent directory and selects one release",async t=>{
  const list='<a href="../">Parent</a><a href="Demo.v2-OFME.torrent">v2</a>'+
    '<a href="Demo.v12-OFME.torrent">v12</a><a href="Demo.patch.torrent">Patch</a>'+
    '<a href="Demo2.v500-OFME.torrent">Different game</a>'+
    '<a href="Demo.exe.torrent">Wrong</a><a href="Wrong.torrent">Wrong</a>'+
    '<a href="https://evil.test/Demo.torrent">Sponsored</a><a href="../Other/Demo.torrent">Sibling</a>';
  const {job,requests,batches}=await execute(t,online,
    '<a href="https://uploads.online-fix.me:2053/uploads/Demo/">Download Fix</a>'+directory,()=>html(list));
  assert.deepEqual(requests,[online,index]);
  assert.equal(job.phase,"sent");
  assert.deepEqual(job.reviewLinks,[]);
  assert.equal(batches.length,1);
  assert.equal(batches[0].files.length,1);
  const [file]=batches[0].files;
  assert.equal(file.automaticArticle,online);
  assert.deepEqual(file.sources,[index+"Demo.v12-OFME.torrent"]);
});
test("DODI follows a bounded manual HTTP redirect without requesting the payload",async t=>{
  const {job,requests,batches}=await execute(t,dodi,intermediary,u=>redirect(u===short?"/second":torrent));
  assert.equal(job.phase,"sent");
  assert.deepEqual(requests,[dodi,short,"https://zovo.to/second"]);
  assert.deepEqual(batches[0].files[0].sources,[torrent]);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
});
test("DODI resolves a single visible static torrent without clicking ads or running scripts",async t=>{
  const {requests,batches}=await execute(t,dodi,intermediary,()=>html(
    '<script>location="https://evil.test/game"</script><a class="ad" href="https://ads.test/bait.torrent">Torrent</a>'+
    '<a href="https://mirror.test/fake.exe.torrent">Torrent</a><a href="'+torrent+'">Download torrent</a>'));
  assert.deepEqual(requests,[dodi,short]);
  assert.equal(batches[0].files[0].sources[0],torrent);
});
test("DODI selects one torrent file ahead of magnets and complete archive sets",async t=>{
  const {job,requests,batches}=await execute(t,dodi,intermediary+'<a href="magnet:?xt=urn:btih:'+"1".repeat(40)+'">Magnet</a><a href="'+torrent+'">Torrent</a>'+
    '<a href="/Demo.part1.rar">1</a><a href="/Demo.part2.rar">2</a>',()=>assert.fail());
  assert.deepEqual(requests,[dodi]);
  assert.equal(job.phase,"sent");
  assert.deepEqual(batches[0].files.map(x=>x.name),["demo.torrent"]);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
});
test("DODI falls back to one complete archive set if the torrent host is blocked",async t=>{
  const {job,requests,batches}=await execute(t,dodi,intermediary+
    '<a href="/Demo.part1.rar">1</a><a href="/Demo.part2.rar">2</a>',()=>new Response(null,{status:403}));
  assert.deepEqual(requests,[dodi,short]);
  assert.equal(job.phase,"sent");
  assert.deepEqual(batches[0].files.map(x=>x.name),["Demo.part1.rar","Demo.part2.rar"]);
  assert.ok(batches[0].files.every(f=>!f.automaticArticle && !f.torrent));
});
test("Missing archive volumes fall back to one torrent and never submit both",async t=>{
  const {batches}=await execute(t,dodi,intermediary+'<a href="/Demo.part2.rar">2</a>',()=>redirect(torrent));
  assert.equal(batches[0].files.length,1);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
});
test("A magnet is eligible for automatic transfer only from an opted-in native article",async t=>{
  const magnet="magnet:?xt=urn:btih:"+"1".repeat(40);
  const {batches}=await execute(t,dodi,'<a href="'+magnet+'">Torrent</a>',()=>assert.fail());
  assert.equal(batches[0].files[0].automaticArticle,dodi);
  assert.equal(batches[0].files[0].sources[0],magnet);
});
for(const [name,settings] of [["disabled",{auto:false,autoTorrents:false}],["JDownloader",{manager:false}]]){
  test(name+" can discover a source without automatically sending a torrent",async t=>{
    const {requests,batches,job}=await execute(t,online,directory,()=>html('<a href="Demo.torrent">Download</a>'),settings);
    assert.deepEqual(requests,[online,index]);
    assert.equal(job.items[0].direct,index+"Demo.torrent");
    assert.deepEqual(batches,[]);
  });
}
test("restoring a result does not start a countdown or contact peers",async t=>{
  const {requests,batches}=await execute(t,online,directory,()=>assert.fail(),{},true);
  assert.deepEqual(requests,[online]);
  assert.deepEqual(batches,[]);
});
for(const [name,reply] of [
  ["captcha",()=>html('<input name="captcha"><a href="'+torrent+'">torrent</a>')],
  ["ambiguous",()=>html('<a href="'+torrent+'">Torrent</a><a href="https://mirror.test/other.torrent">Torrent</a>')],
  ["loop",()=>redirect(short)],["arbitrary host",()=>redirect("https://attacker.test/phishing")],
  ["login",()=>new Response(null,{status:403})],["oversized",()=>html("a".repeat(800001))]
]){
  test("DODI "+name+" cannot trigger an automatic submission",async t=>{
    await assert.rejects(execute(t,dodi,intermediary,reply),{code:"sourceUnavailable"});
  });
}
test("Only a first-party torrent in an exact folder can use the exceptional port",async()=>{
  for(const url of [index+"Demo.exe",index+"bad%2Fname.torrent",index+"file.torrent?redirect=1",
    index.replace(":2053",":2054")+"test.torrent",index.replace("uploads.","drive.")+"test.torrent",
    index.replace("/torrents/","/uploads/")+"test.torrent"]) assert.equal(externalLink(url,true),undefined);
  const manifest=JSON.parse(await readFile(new URL("../manifest.json",import.meta.url),"utf8"));
  for(const origin of ["https://uploads.online-fix.me:2053","https://zovo.to"]){
    assert.ok(manifest.host_permissions.includes("https://"+new URL(origin).hostname+"/*"));
    assert.ok(manifest.content_security_policy.extension_pages.includes(origin));
  }
});

test("Chrome opaque redirects use only matching extension requests and detach listeners",async t=>{
  const previousChrome=globalThis.chrome,previousLocation=globalThis.location;
  let listener,removed=false;
  globalThis.location={origin:"chrome-extension://test"};
  globalThis.chrome={webRequest:{onHeadersReceived:{
    addListener(fn){listener=fn;},
    removeListener(fn){assert.equal(listener,fn);removed=true;}
  }}};
  t.after(()=>{globalThis.chrome=previousChrome;globalThis.location=previousLocation;});
  const {batches}=await execute(t,dodi,intermediary,url=>{
    const event={initiator:location.origin,url,method:"GET",tabId:-1,statusCode:302};
    listener({...event,tabId:2,responseHeaders:[{name:"Location",value:"https://wrong.test/decoy.torrent"}]});
    listener({...event,responseHeaders:[{name:"Location",value:torrent}]});
    return {type:"opaqueredirect",status:0};
  });
  assert.equal(batches[0].files[0].sources[0],torrent);
  assert.ok(removed);
});
test("Firefox event-page redirects require the exact extension origin",async t=>{
  const prior={chrome:globalThis.chrome,location:globalThis.location,document:globalThis.document};
  t.after(()=>{for(const [key,v] of Object.entries(prior)){if(v===undefined)delete globalThis[key];else globalThis[key]=v;}});
  let listener;
  globalThis.document={};
  globalThis.location={protocol:"moz-extension:",origin:"moz-extension://korvi-test"};
  globalThis.chrome={tabs:{getCurrent:async()=>undefined},webRequest:{onHeadersReceived:{
    addListener(fn){listener=fn;},removeListener(){listener=null;}
  }}};
  t.mock.method(globalThis,"fetch",async url=>{
    const emit=(originUrl,value)=>listener({tabId:-1,statusCode:302,url,method:"GET",originUrl,
      responseHeaders:[{name:"Location",value}]});
    emit("moz-extension://korvi-test.bad/_generated_background_page.html","wrong");
    emit("moz-extension://korvi-test/_generated_background_page.html","expected");
    return {type:"opaqueredirect"};
  });
  const {requestLocation}=await import("../src/core/redirect.js");
  const result=await requestLocation("https://example.com/demo",{signal:new AbortController().signal});
  assert.equal(result.location,"expected");
  assert.equal(listener,null);
});
test("An unavailable DODI intermediary falls through to a working alternative",async t=>{
  const {requests,batches}=await execute(t,dodi,intermediary+'<a href="https://zovo.to/fallback">Torrent</a>',
    u=>u===short?new Response(null,{status:404}):redirect(torrent));
  assert.deepEqual(requests,[dodi,short,"https://zovo.to/fallback"]);
  assert.equal(batches[0].files.length,1);
});
test("An Online-Fix folder containing only other games cannot start a transfer",async t=>{
  await assert.rejects(execute(t,online,directory,()=>html('<a href="Demo2.v1-OFME.torrent">Sequel</a>')),{code:"sourceUnavailable"});
});

const countdown='<main><h1>Sample Game</h1><div><svg role="progressbar"></svg>'+
  '<span aria-label="Wait 8 seconds">Wait</span></div><footer>Shared by <span>DODI Repacks</span></footer></main>';
const pages=["https://www.swiftuploads.com/aaaaaaaaaaaa/file","https://www.up-4ever.net/bbbbbbbbbbbb",
  "https://www.filecrypt.cc/Container/ABCDEF1234.html","https://www.filecrypt.cc/Container/CDEF123456.html"];

test("Zovo countdown discovery retains the publisher and exposes all four real host pages on verification",async t=>{
  const calls=[],results=[];
  const links=pages.map((_,i)=>({url:short+i,kind:i<2?"Torrent":"zovo.to"}));
  const sample={items:[],reviewLinks:links,warnings:[{key:"reviewOnly"}]};
  let closed=false;
  const session={
    resolve:async url=>new URL(pages[Number(url.pathname.at(-1))]),
    dispose:async()=>{closed=true;}
  };
  t.mock.method(globalThis,"fetch",async raw=>{
    const url=String(raw);calls.push(url);
    if(url.startsWith(short))return html(countdown);
    if(url===pages[1])return html('<form method="POST"><input name="fname" value="Demo.torrent"></form>');
    return new Response("Verification required",{status:403});
  });
  await resolveArticle(sample,new URL(dodi),new AbortController().signal,m=>results.push(m.key),session);
  assert.ok(closed);
  assert.equal(calls.length,8);
  assert.deepEqual(sample.reviewLinks.map(l=>l.url),pages);
  assert.deepEqual(sample.reviewLinks.map(l=>l.host),["SwiftUploads","Up-4ever","FileCrypt","FileCrypt"]);
  assert.equal(sample.reviewLinks[1].fileName,"Demo.torrent");
  assert.equal(sample.reviewLinks[0].restricted,true);
  assert.equal(sample.items.length,0);
  assert.deepEqual(sample.warnings.map(m=>m.key),["hostsOnly"]);
  assert.equal(results.filter(x=>x==="zovoWait").length,4);
});
test("Zovo tries the alternate host, accepts one visible torrent and clears old intermediaries",async t=>{
  const sample={items:[],reviewLinks:[{kind:"Torrent",url:short},{kind:"Torrent",url:short+"2"}],warnings:[{key:"reviewOnly"}]};
  const session={resolve:async url=>new URL(pages[Number(url.href!==short)]),dispose:async()=>{}};
  t.mock.method(globalThis,"fetch",async raw=>{
    if(String(raw).startsWith(short))return html(countdown);
    if(String(raw)===pages[0])return html('<title>Just a moment...</title><a href="https://fake.test/test.torrent">Download</a>');
    return html('<footer><a href="https://wrong.test/fake.torrent">Download</a></footer><a href="'+torrent+'">Download torrent</a>');
  });
  await resolveArticle(sample,new URL(dodi),new AbortController().signal,()=>{},session);
  assert.deepEqual(sample.items.map(x=>x.direct),[torrent]);
  assert.deepEqual(sample.reviewLinks,[]);
  assert.deepEqual(sample.warnings,[]);
});
test("A Zovo-like page from a different publisher cannot trigger a browser window",async t=>{
  const sample={items:[],reviewLinks:[{kind:"Torrent",url:short}],warnings:[]};
  let called=false;
  const session={resolve:async()=>{called=true;},dispose:async()=>{}};
  t.mock.method(globalThis,"fetch",async()=>html(countdown.replace("DODI Repacks","Somebody")));
  await assert.rejects(resolveArticle(sample,new URL(dodi),new AbortController().signal,()=>{},session),{code:"sourceUnavailable"});
  assert.equal(called,false);
});

const freePage='<form method="POST" action=""><input type="hidden" name="op" value="download1">'+
  '<input type="hidden" name="id" value="bbbbbbbbbbbb"><input type="hidden" name="fname" value="demo.torrent">'+
  '<button type="submit" name="method_free" value="Free Download">Free Download</button></form>';

test("the free step uses only a matching public file form and sends the released torrent once",async t=>{
  let count=0;
  const {batches,requests}=await execute(t,dodi,intermediary,(url,signal)=>{
    if(url===short)return redirect(pages[1]);
    assert.equal(url,pages[1]);
    return ++count===1?html(freePage):redirect(torrent);
  });
  assert.deepEqual(requests,[dodi,short,pages[1],pages[1]]);
  assert.equal(batches.length,1);
  assert.deepEqual(batches[0].files[0].sources,[torrent]);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
});
for(const [name,page,auto] of [
  ["auto-start off",freePage,false],
  ["wrong ID",freePage.replace("bbbbbbbbbbbb","aaaaaaaaaaaa"),true],
  ["third party",freePage.replace('action=""','action="https://another.test"'),true],
  ["challenge",freePage+'<div data-sitekey="hidden"></div>',true],
  ["premium",freePage.replace("method_free","method_premium"),true]
]){
  test("the public free form is not submitted for "+name,async t=>{
    const {job,requests,batches}=await execute(t,dodi,intermediary,u=>u===short?redirect(pages[1]):html(page),{auto,autoTorrents:auto});
    assert.deepEqual(requests,[dodi,short,pages[1]]);
    assert.equal(job.phase,"partialJob");
    assert.equal(job.reviewLinks[0].host,"Up-4ever");
    assert.equal(job.reviewLinks[0].intermediate,short);
    assert.deepEqual(batches,[]);
  });
}
test("retry after a gated free step reads the exact open page and skips the article and countdown",async t=>{
  let count=0;
  const {job,requests,batches}=await execute(t,dodi,intermediary,u=>u===short?redirect(pages[1]):
    html(++count===1?freePage:'<div class="h-captcha"></div><a href="'+torrent+'">Download</a>'));
  assert.equal(job.reviewLinks[0].restricted,true);
  assert.equal(job.reviewLinks[0].fileName,"demo.torrent");
  assert.equal(job.phase,"partialJob");
  assert.equal(batches.length,0);
  const saved=globalThis.chrome;
  t.after(()=>{globalThis.chrome=saved;});
  const calls=[];
  globalThis.chrome={tabs:{query:async()=>[
    {status:"complete",id:77,url:pages[1]+"?wrong"},
    {status:"loading",id:78,url:pages[1]},
    {status:"complete",id:79,url:pages[1]}
  ]},scripting:{executeScript:async opts=>{
    calls.push([opts.target.tabId,...opts.args]);
    return [{result:[torrent,torrent]}];
  }}};
  const native={submit:async(j,items,mode,commit)=>{batches.push(makeBatch(j,items,mode));await commit();}};
  await run(job,{type:"retry"},{native,signal:new AbortController().signal},async()=>{},()=>{});
  assert.deepEqual(calls,[[79,pages[1],false]]);
  assert.deepEqual(requests,[dodi,short,pages[1],pages[1]]);
  assert.deepEqual(batches[0].files[0].sources,[torrent]);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
  assert.equal(job.phase,"sent");
});
test("closing the countdown prevents later attempts if Chrome cannot install the tab guard",async t=>{
  const {zovoSession}=await import("../src/core/zovo.js");
  const saved=globalThis.chrome,calls=[];
  t.after(()=>{globalThis.chrome=saved;});
  globalThis.chrome={
    windows:{create:async()=>({id:12,tabs:[{id:41}]})},
    tabs:{onRemoved:{addListener(){},removeListener(){}},get:async()=>({windowId:12}),remove:async id=>calls.push(id),
      update:async()=>calls.push("unexpected navigation")},
    declarativeNetRequest:{updateSessionRules:async()=>{throw new Error("guard failed");}}
  };
  const session=zovoSession();
  const attempt=()=>session.resolve(new URL(short),new AbortController().signal);
  await assert.rejects(attempt(),/guard failed/);
  assert.equal(session.closed,true);
  await attempt();
  await session.dispose();
  assert.deepEqual(calls,[41]);
});

test("fresh manager torrents start by default when ordinary archive auto-send is off",async t=>{
  const settings=preferences({manager:true,auto:false});
  const {job,batches}=await execute(t,dodi,'<a href="'+torrent+'">Torrent</a>',()=>assert.fail(),settings);
  assert.equal(job.phase,"sent");
  assert.equal(batches.length,1);
  assert.equal(batches[0].files[0].automaticArticle,dodi);
});

test("turning torrent auto-start off leaves the explicit Start action as a single confirmation",async t=>{
  const {job,batches}=await execute(t,dodi,'<a href="'+torrent+'">Torrent</a>',()=>assert.fail(),
    {manager:true,auto:true,autoTorrents:false});
  assert.equal(batches.length,0);
  assert.equal(makeBatch(job,job.items,"direct").files[0].automaticArticle,dodi);
  for(const patch of [{restored:true},{submitted:true},{review:true},{warnings:[{key:"torrentChoice"}]}]){
    assert.equal(makeBatch({...job,...patch},job.items,"direct").files[0].automaticArticle,undefined);
  }
});

test("torrent auto-start never enables automatic archive transfers",async t=>{
  const {batches}=await execute(t,dodi,'<a href="/Demo.part1.rar">Download</a>',()=>assert.fail(),
    {manager:true,auto:false,autoTorrents:true});
  assert.deepEqual(batches,[]);
});

for(const [language,label] of [["English","Game version: 1.03<br>Modification version: 0.0.3"],
  ["Russian","Версия игры: 1.03"]]){
  test("Online-Fix selects the advertised game version in "+language+" before a higher number",async t=>{
    const list='<a href="Demo.v2.0-OFME.torrent">newer</a><a href="Demo.v1.03-OFME.torrent">current</a>'+
      '<a href="Demo.torrent">untagged</a><a href="Demo.v1.03.1-OFME.torrent">patch</a>';
    const {job,batches}=await execute(t,online,"<b>"+label+"</b><br>"+directory,()=>html(list),{auto:false});
    assert.equal(job.meta.version,"v1.03");
    assert.equal(job.phase,"sent");
    assert.deepEqual(batches[0].files[0].sources,[index+"Demo.v1.03-OFME.torrent"]);
  });
}

test("Online-Fix never substitutes another version when the matching torrent is missing",async t=>{
  await assert.rejects(execute(t,online,"Game version: 1.03<br>"+directory,
    ()=>html('<a href="Demo.v1.030-OFME.torrent">wrong</a>')),{code:"sourceUnavailable"});
});

test("conflicting Online-Fix article versions stop auto-start",async t=>{
  await assert.rejects(execute(t,online,"Game version: 1.03<br>Game version: 1.04<br>"+directory,
    ()=>assert.fail("unexpected request")),{code:"releaseMismatch"});
});

for(const [label,tag] of [["Build 26092026","Build.26092026"],["192","v192"]]){
  test("Online-Fix recognizes "+label+" as the requested game release",async t=>{
    const list='<a href="Demo.Build.99999999-OFME.torrent">wrong</a>'+
      '<a href="Demo.v999-OFME.torrent">wrong</a><a href="Demo.'+tag+'-OFME.torrent">correct</a>';
    const {batches}=await execute(t,online,"Версия игры: "+label+"<br>"+directory,()=>html(list),{auto:false});
    assert.deepEqual(batches[0].files[0].sources,[index+"Demo."+tag+"-OFME.torrent"]);
  });
}

test("Online-Fix keeps the full hexadecimal revision when choosing among related builds",async t=>{
  const list='<a href="Demo.v0.10.0.8.10.ef012345-OFME.torrent">other revision</a>'+
    '<a href="Demo.v0.10.0.8.10-OFME.torrent">base</a>'+
    '<a href="Demo.v0.10.0.8.10.dd411cfd-OFME.torrent">requested</a>';
  const {job,batches}=await execute(t,online,"Версия игры: 0.10.0.8.10.DD411CFD<br>"+directory,()=>html(list),{auto:false});
  assert.equal(job.meta.version,"v0.10.0.8.10.dd411cfd");
  assert.equal(job.phase,"sent");
  assert.deepEqual(batches[0].files[0].sources,[index+"Demo.v0.10.0.8.10.dd411cfd-OFME.torrent"]);
});

for(const name of ["Demo.v0.10.0.8.10.ef012345-OFME.torrent","Demo.v0.10.0.8.10-OFME.torrent","Demo.torrent"]){
  test("Online-Fix does not replace a requested hexadecimal revision with "+name,async t=>{
    await assert.rejects(execute(t,online,"Game version: 0.10.0.8.10.dd411cfd<br>"+directory,
      ()=>html('<a href="'+name+'">other</a>')),{code:"sourceUnavailable"});
  });
}

// The Online-Fix article's torrent, launcher and store buttons can use
// identical-looking /ext/ addresses. Only the button label distinguishes them.
const wrapped="https://online-fix.me/ext/abcDEF1234__-5678==";
const articleButtons='<p><a href="/ext/launcherExample00">Скачать лаунчер с Mega.Nz</a> '+
  '<a href="'+wrapped+'">Скачать торрент</a> <a href="/ext/storeDemoExample1">Steam</a></p>';
const shareResult={name:"Client_Torrent.torrent",bytes:1234,infoHash:"a".repeat(40)};

test("Online-Fix resolves the torrent button alone and auto-submits its verified magnet",async t=>{
  const calls=[];
  const {job,batches,requests}=await execute(t,online,"Версия игры: 1.30.164289<br>"+articleButtons,
    ()=>assert.fail("unexpected page fetch"),{auto:false},false,async input=>{calls.push(input);return shareResult;});
  assert.deepEqual(requests,[online]);
  assert.deepEqual(calls,[{article:online,link:wrapped,title:"Demo",version:"v1.30.164289"}]);
  assert.equal(job.phase,"sent");
  assert.equal(batches.length,1);
  const [file]=batches[0].files;
  assert.equal(file.automaticArticle,online);
  assert.equal(file.infoHash,shareResult.infoHash);
  assert.equal(new URL(file.sources[0]).searchParams.get("xt"),"urn:btih:"+shareResult.infoHash);
  assert.equal(file.name,shareResult.name);
  assert.equal(JSON.stringify(batches).includes("/ext/"),false);
});
test("Online-Fix ignores other sites, login redirects, hidden links and non-torrent buttons",async t=>{
  const examples=['<a href="'+wrapped+'">Download launcher</a>',
    '<a href="'+wrapped+'?next=1">Torrent</a>',
    '<a href="'+wrapped.replace("online-fix.me","online-fix.me.example")+'">Torrent</a>',
    '<span hidden><a href="'+wrapped+'">Torrent</a></span>'];
  await assert.rejects(execute(t,online,examples.join(""),()=>assert.fail()),{code:"siteRestricted"});
});
test("two different external torrent buttons are ambiguous",async t=>{
  await assert.rejects(execute(t,online,articleButtons+articleButtons.replace("abcDEF","bbbDDD"),
    ()=>assert.fail(),{},false,()=>assert.fail()),{code:"releaseMismatch"});
});
test("an external torrent is discoverable with auto-start off and never sent implicitly",async t=>{
  const {job,batches}=await execute(t,online,articleButtons.replace("Скачать торрент","Download torrent"),
    ()=>assert.fail(),{autoTorrents:false},false,async()=>shareResult);
  assert.equal(job.items[0].name,shareResult.name);
  assert.equal(job.submitted,false);
  assert.equal(batches.length,0);
});
test("invalid share identity never reaches the native queue",async t=>{
  await assert.rejects(execute(t,online,articleButtons,()=>assert.fail(),{},false,
    async()=>({...shareResult,infoHash:"bad"})),{code:"onlineFailed"});
});
