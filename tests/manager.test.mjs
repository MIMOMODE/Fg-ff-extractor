import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {parseGame,sourceURL,extract} from "../src/core/links.js";
import {externalLink} from "../src/core/sources.js";
import {createNative,makeBatch,renewLink,reconcileTransfer,confirmsBatch} from "../src/core/native.js";
import {automaticReady,preferences} from "../src/core/preferences.js";
import {exportText} from "../src/core/jdownloader.js";

const dodi=sourceURL("https://dodi-repacks.site/100-demo?promo=1");
const online=sourceURL("online-fix.me/games/demo/123-test.html");
const post=body=>'<article><h1>Demo</h1><div class="entry-content">'+body+'</div></article>';
const job={title:"Test",settings:preferences({manager:true,auto:true})};
const id="0123456789abcdef0123456789abcdef01234567";
const magnet="magnet:?xt=urn:btih:"+id;
const sample='<a href="https://dodi-repacks.site/files/test.bin">Demo</a>';

test("native identity matches the public extension key",async()=>{
  const read=f=>readFile(new URL("../"+f,import.meta.url),"utf8");
  const manifest=JSON.parse(await read("manifest.json"));
  const identifier=createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest("hex")
    .slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  assert.ok((await read("native-messaging/Bridge.cs")).includes("chrome-extension://"+identifier+"/"));
  assert.ok(manifest.permissions.includes("nativeMessaging"));
  const version=JSON.parse(await read("package.json")).version;
  const project=await read("desktop/Korvi.Manager.csproj");
  assert.equal(manifest.version_name,manifest.version);
  assert.equal(manifest.version.split(".").length===2?manifest.version+".0":manifest.version,version);
  assert.ok(project.includes("<Version>"+version+"</Version>"));
  assert.ok(project.includes("<InformationalVersion>"+manifest.version_name+"</InformationalVersion>"));
});
test("Korvi Manager and the browser agree on the native host, executable and release identity",async()=>{
  const read=f=>readFile(new URL("../"+f,import.meta.url),"utf8");
  const manifest=JSON.parse(await read("manifest.json"));
  const bridge=await read("native-messaging/Bridge.cs");
  const client=await read("src/core/native.js");
  const project=await read("desktop/Korvi.Manager.csproj");
  const kit=await read("scripts/suite.mjs");
  const {PRODUCT,REPO}=await import("../src/update/archive.js");
  assert.equal(PRODUCT,"Korvi");
  assert.equal(manifest.name,PRODUCT);
  assert.equal(manifest.homepage_url,"https://github.com/"+REPO);
  assert.equal(manifest.action.default_title,PRODUCT);
  assert.ok(bridge.includes('Host="com.mimomode.korvi"') && client.includes('host="com.mimomode.korvi"'));
  assert.ok(project.includes("<AssemblyName>Korvi.Manager</AssemblyName>"));
  assert.ok(bridge.includes('"Korvi.Manager.exe"') && kit.includes('"dist/desktop/Korvi.Manager.exe"'));
  assert.ok(project.includes("<Product>Korvi Manager</Product>"));
});

test("article scope, HTTPS, no fake installers or offsite archive promotions",()=>{
  assert.equal(dodi.href,"https://dodi-repacks.site/100-demo/");
  for(const raw of ["dodi-repacks.site/category/news/","online-fix.me/","https://online-fix.me.example/games/123-test.html"])assert.throws(()=>sourceURL(raw));
  const html=post(sample+'<div class="ad"><a href="/fake.torrent">download</a></div>'+
    '<a href="/index.exe.zip">Torrent</a><a href="https://mirror.example/fake.rar">Download</a>'+
    '<a href="/setup.exe">demo.torrent</a><a href="/%2Fescape.bin">Download</a>')+
    '<a href="https://other.example/other.torrent">Sponsored</a>';
  assert.deepEqual(parseGame(html,dodi).items.map(i=>i.name),["test.bin"]);
  assert.throws(()=>parseGame(html,online),{code:"siteRestricted"});
  assert.equal(externalLink("https://127.0.0.1/test.torrent",true),undefined);
  assert.equal(externalLink("javascript:alert(1)",true),undefined);
});
test("public mirrors with matching names and a SHA-256 travel together",()=>{
  const sha="a".repeat(64);
  const html=post(sample.replace("<a ",'<a data-sha256="'+sha+'" ')+
    '<a href="https://cdn.dodi-repacks.site/data/test.bin">Mirror</a>');
  const {items}=parseGame(html,dodi);
  const payload=makeBatch(job,items,"direct");
  assert.equal(payload.files.length,1);
  assert.deepEqual(payload.files[0].sources,[items[0].direct,"https://cdn.dodi-repacks.site/data/test.bin"]);
  assert.equal(payload.files[0].sha256,sha);
  assert.throws(()=>makeBatch(job,[...items,...items],"direct"),{code:"invalidLink"});
  assert.throws(()=>makeBatch(job,items,"page"),{code:"nativeDirect"});
});
test("DODI shorteners stay separate and gated Online-Fix gives an actionable error",async()=>{
  const signal=new AbortController().signal;
  const result=await extract(dodi,signal,()=>{},post('<a href="https://zovo.to/demo">Torrent</a>'));
  assert.equal(result.items.length,0);
  assert.equal(result.reviewLinks.length,1);
  assert.equal(result.warnings[0].key,"reviewOnly");
  await assert.rejects(extract(online,signal,()=>{},'<div itemprop="articleBody">Sign in</div>'),{code:"siteRestricted"});
});
test("Online-Fix public folders are review-only and limited to the expected hosts and paths",async()=>{
  const urls=["hosters.online-fix.me:2053/Demo%20Game","drive.online-fix.me:2053/Demo%20Game",
    "uploads.online-fix.me:2053/uploads/Demo/","uploads.online-fix.me:2053/torrents/Demo/",
    "drive.online-fix.me:2222/Game","drive.online-fix.me.attacker.test:2053/Game",
    "uploads.online-fix.me:2053/torrents/Game/setup.exe","uploads.online-fix.me:2053/uploads/Game%2Fsetup.exe/",
    "drive.online-fix.me:2053/Setup.exe","user@drive.online-fix.me:2053/Game"];
  const html='<div itemprop="articleBody">'+urls.map(u=>'<a href="https://'+u+'">Скачать</a>').join("")+'</div>';
  const result=await extract(online,new AbortController().signal,()=>{},html);
  assert.deepEqual(result.reviewLinks.map(r=>r.kind),["Hosters","Drive","Fix","Torrent"]);
  assert.equal(result.items.length,0);
  assert.equal(result.warnings[0].key,"reviewOnly");
});
test("torrent alternatives stay separate from automatic batches and JDownloader",()=>{
  const html='<div itemprop="articleBody"><a href="/engine/download.php?id=12">Торрент</a>'+
    '<a href="'+magnet+'&amp;xs=file:///foo">Torrent</a></div>';
  const {items}=parseGame(html,online);
  assert.equal(items.length,2);
  assert.ok(items.every(i=>i.torrent));
  assert.ok(items.some(i=>i.page===magnet));
  assert.equal(externalLink("magnet:?xt=urn:btih:11",true),undefined);
  assert.equal(automaticReady({...job,items:items.map(i=>({...i,checked:true,preferred:true}))}),false);
  assert.throws(()=>exportText(items,"direct",{forJDownloader:true}),{code:"torrentOnly"});
  const fg=sourceURL("fitgirl-repacks.site/demo");
  assert.equal(parseGame(post('<a href="'+magnet+'">Torrent</a>'),fg).items[0].torrent,true);
});
test("freshly resolved links replace expired URLs",async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async u=>{
    assert.equal(new URL(u).hostname,"fuckingfast.co");
    const r=new Response("https://dl.fuckingfast.co/dl/new-token");
    Object.defineProperty(r,"url",{value:String(u)});
    return r;
  };
  assert.equal(await renewLink({name:"demo.rar",page:"https://fuckingfast.co/abcd#demo.rar",renewals:0}),
    "https://dl.fuckingfast.co/dl/new-token");
});
test("absent native manager does not commit a submission",async t=>{
  const old=globalThis.chrome;
  t.after(()=>{globalThis.chrome=old;});
  const event=()=>({addListener(fn){this.fn=fn;},removeListener(){this.fn=null;}});
  globalThis.chrome={runtime:{connectNative(){return {onDisconnect:event(),onMessage:event(),
    postMessage(){queueMicrotask(()=>this.onDisconnect.fn());}};}}};
  let committed=false;
  const {items}=parseGame(post(sample),dodi);
  await assert.rejects(createNative().submit(job,items,"direct",()=>{committed=true;}),{code:"managerOffline"});
  assert.equal(committed,false);
});

test("cancellation clears a stale handoff and preserves links for an explicit resend",()=>{
  for(const status of [
    {progress:[],batches:[]},
    {progress:[{batch:"demo",state:"Cancelled"}]},
    {progress:[]}
  ]){
    const current={...job,phase:"sent",submitted:true,nativeBatch:"demo",items:[{checked:true,direct:"signed"}]};
    assert.ok(reconcileTransfer(current,status));
    assert.equal(current.nativeBatch,undefined);
    assert.equal(current.phase,"complete");
    assert.equal(current.settings.auto,false);
    assert.equal(current.submitted,false);
    assert.equal(current.items[0].direct,"signed");
  }
});
test("a truncated page or active submission cannot imply deletion",()=>{
  const current={...job,phase:"sent",submitted:true,nativeBatch:"demo"};
  assert.equal(reconcileTransfer(current,{progress:[],batches:["demo"]}),false);
  assert.equal(reconcileTransfer(current,{progress:Array(80).fill({})}),false);
  assert.equal(reconcileTransfer({...current,phase:"sending"},{progress:[]}),false);
  assert.equal(current.submitted,true);
});
test("opening the popup refreshes stale progress and stops background polling after deletion",async t=>{
  const old=globalThis.chrome,session={nativeProgress:[{batch:"old"}]},calls=[];
  t.after(()=>{globalThis.chrome=old;});
  const event=()=>({addListener(fn){this.fn=fn;},removeListener(){this.fn=null;}});
  let disconnected=0;
  const notify=Promise.withResolvers();
  const client={onDisconnect:event()};
  globalThis.chrome={
    runtime:{connectNative(){return {onDisconnect:event(),onMessage:event(),
      disconnect(){disconnected++;},
      postMessage(request){calls.push(request);queueMicrotask(()=>this.onMessage.fn({ok:true,result:{
        progress:[],pending:false,renew:[],batches:[]
      }}));}};}},
    storage:{session:{set:async patch=>Object.assign(session,patch)},local:{remove:async()=>{}}},
    alarms:{clear:async()=>notify.resolve()}
  };
  createNative().watch(client);
  await notify.promise;
  client.onDisconnect.fn();
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(calls,[{type:"poll"}]);
  assert.deepEqual(session.nativeProgress,[]);
  assert.equal(disconnected,1);
});

for(const loss of ["while idle","before add","during add"]){
  test("native bridge handles a disconnect "+loss+" without duplicating a torrent",async t=>{
    const old=globalThis.chrome,ports=[],calls=[];
    t.after(()=>{globalThis.chrome=old;});
    const event=()=>({addListener(fn){this.fn=fn;},removeListener(){this.fn=null;}});
    const client={onDisconnect:event()},status={progress:[],pending:false,renew:[],batches:[]};
    const close=port=>{port.closed=true;port.onDisconnect.fn?.();};
    globalThis.chrome={
      runtime:{connectNative(){
        const port={onMessage:event(),onDisconnect:event(),disconnect(){this.closed=true;},
          postMessage(request){
            if(this.closed)throw Error("disconnected");
            calls.push(request.type);
            queueMicrotask(()=>{
              if(loss==="during add" && request.type==="add")close(this);
              else {
                if(request.type==="add"){
                  status.batches=[request.batch];
                  status.progress=[{batch:request.batch,count:1,state:"Queued"}];
                }
                this.onMessage.fn({ok:true,result:status});
              }
            });
          }};
        ports.push(port);
        return port;
      }},
      storage:{session:{set:async()=>{}},local:{set:async()=>{},remove:async()=>{}}}
    };
    const bridge=createNative();
    bridge.watch(client);
    await new Promise(r=>setImmediate(r));
    if(loss==="while idle")close(ports[0]);
    const current={...job,url:online.href};
    const item={direct:magnet,page:magnet,name:"Demo.torrent",torrent:true,external:true};
    const submission=bridge.submit(current,[item],"direct",async()=>{
      current.submitted=true;
      if(loss==="before add")close(ports.at(-1));
    });
    if(loss==="during add"){
      await assert.rejects(submission,{code:"handoffUnknown"});
      assert.equal(ports.length,2);
    }else{
      await submission;
      assert.equal(ports.length,2);
    }
    await new Promise(r=>setImmediate(r));
    client.onDisconnect.fn();
    assert.equal(current.submitted,true);
    assert.deepEqual(calls.filter(type=>type!=="poll"),["status","add"]);
  });
}

test("a receipt must confirm the exact batch and file count, even with a truncated queue",()=>{
  const request={batch:"abc",files:[{},{}]};
  const row={batch:"abc",count:2,state:"Queued"};
  for(const status of [null,{progress:[],batches:[]},{progress:[{...row,count:1}]},
      {progress:[{...row,batch:"other"}]},{progress:[row],batches:[]},
      {progress:[{...row,state:"Cancelled"}],batches:["abc"]}]){
    assert.equal(confirmsBatch(status,request),false);
  }
  assert.ok(confirmsBatch({progress:[row],batches:["abc"]},request));
  assert.ok(confirmsBatch({progress:Array(80).fill({...row,batch:"other"}),batches:["abc"]},request));
});

test("FitGirl only offers a matching, hash-bound torrent as a separate choice",()=>{
  const url=sourceURL("fitgirl-repacks.site/resident-evil-4-2023/");
  const title="Resident Evil 4 (2023): Gold Edition – v1.5.0.0 + DLCs";
  const dn="Resident Evil 4: Gold Edition (v1.5.0.0) [FitGirl Repack, Selective Download - from 46 GB]";
  const link=(hash,name)=>'<a href="magnet:?xt=urn:btih:'+hash+'&amp;dn='+encodeURIComponent(name)+'&amp;tr=http://ignored.test">magnet</a>';
  const parse=extra=>parseGame(post('<a href="https://fuckingfast.co/part0001#game.part001.rar">part</a>'+extra)
    .replace("<h1>Demo","<h1>"+title),url);
  const item=parse(link(id,dn)+link(id.toUpperCase(),"Mirror")).fitGirlTorrent;
  assert.equal(item.infoHash,id);
  assert.equal(item.direct,magnet);
  const game={...job,url:url.href,fitGirlTorrent:item};
  assert.equal(makeBatch(game,[item],"direct").files[0].automaticArticle,url.href);
  assert.equal(parse(link(id,dn)).items.some(i=>i.torrent),false);
  assert.equal(parse(link(id,dn)+link("b".repeat(40),dn)).fitGirlTorrent,undefined);
  assert.equal(parse(link(id,dn.replace("4:","5:"))).fitGirlTorrent,undefined);
  assert.equal(parse(link(id,dn.replace("1.5","1.6"))).fitGirlTorrent,undefined);
});

test("a positive native write with an empty queue remains unconfirmed and is never replayed",async t=>{
  const old=globalThis.chrome;
  t.after(()=>{globalThis.chrome=old;});
  const event=()=>({addListener(fn){this.fn=fn;},removeListener(){this.fn=null;}});
  let adds=0;
  const port={onMessage:event(),onDisconnect:event(),disconnect(){},postMessage(request){
    if(request.type==="add")adds++;
    const result=request.type==="add"?true:{batches:[],progress:[],renew:[]};
    queueMicrotask(()=>this.onMessage.fn({ok:true,result}));
  }};
  globalThis.chrome={runtime:{connectNative:()=>port},
    storage:{session:{set:async()=>{}},local:{set:async()=>{},remove:async()=>{}}}};
  const current={...job};
  const item={direct:"https://dl.fuckingfast.co/dl/test",page:"https://fuckingfast.co/part01",name:"game.part001.rar"};
  await assert.rejects(createNative().submit(current,[item],"direct",async()=>{current.submitted=true;}),
    {code:"handoffUnknown"});
  await new Promise(r=>setImmediate(r));
  assert.equal(adds,1);
  assert.equal(current.submitted,true);
});
