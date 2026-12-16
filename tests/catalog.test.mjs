import test from "node:test";
import assert from "node:assert/strict";
import {releaseDetails,dodiNameMatches} from "../src/core/release.js";
import {resolveArticle} from "../src/core/article-resolver.js";
import {parseGame} from "../src/core/links.js";
import {catalogMagnet} from "../src/core/catalog.js";
import {newJob,run} from "../src/core/runner.js";
import {makeBatch} from "../src/core/native.js";
import {preferences} from "../src/core/preferences.js";

const title="398- Need for Speed: Rivals – Complete Edition (v1.4) [DODI Repack]";
const page=new URL("https://dodi-repacks.site/need-for-speed-rivals/");
const short="https://zovo.to/example";
const url="https://www.up-4ever.net/abcdefghijkl";
const row={name:"Need for Speed Rivals - [DODI Repack]",size_bytes:7295782944,infohash:"4".repeat(40)};
const host={url,kind:"Torrent",intermediate:short,host:"Up-4ever",fileName:row.name+".torrent"};
const catalog="https://torrents-csv.com/service/search?q=Need%20for%20Speed%20Rivals%20DODI&size=10";
const signal=new AbortController().signal;
const example={title,meta:{repackGiB:6.8}};

test("DODI public lookup matches the exact title, offered filename and rounded article size before one native handoff",async t=>{
  const requests=[],posts=[];
  const job=newJob(page,preferences({manager:true,auto:true}));
  const article='<h1 class="entry-title">'+title+'</h1><article><div class="entry-content">'+
    '<strong>Repack Size</strong>&nbsp;: 6.8 GB<br>Final Size : 10 GB<br><a href="'+short+'">Torrent</a>'+
    '<a href="https://zovo.to/extra">Download</a></div></article>';
  const html=body=>new Response(body,{headers:{"content-type":"text/html"}});
  t.mock.method(globalThis,"fetch",async(raw,opts)=>{
    requests.push(String(raw));
    if(String(raw)===page.href)return Object.defineProperty(html(article),"url",{value:page.href});
    if(String(raw)===short)return new Response(null,{status:302,headers:{location:url}});
    if(String(raw)===url){
      if(opts.method==="POST")return html('<div class="g-recaptcha"></div>');
      return html('<form method="post"><input type="hidden" name="op" value="download1">'+
        '<input type="hidden" name="id" value="abcdefghijkl"><input type="hidden" name="fname" value="'+host.fileName+'">'+
        '<button type="submit" name="method_free" value="Free Download">Free Download</button></form>');
    }
    assert.equal(raw,catalog);
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.referrerPolicy,"no-referrer");
    return Response.json({torrents:[{...row,name:"Wrong – [DODI Repack]"},row]});
  });
  await run(job,{type:"start"},{signal,native:{submit:async (j,list,mode,commit)=>{
    posts.push(makeBatch(j,list,mode));await commit();
  }}},async()=>{},()=>{});
  assert.equal(job.meta.repackGiB,6.8);
  assert.deepEqual(requests,[page.href,short,url,url,catalog]);
  assert.equal(posts.length,1);
  const [file]=posts[0].files;
  assert.equal(file.name,host.fileName);
  assert.equal(file.infoHash,row.infohash);
  assert.equal(file.catalogBytes,row.size_bytes);
  assert.equal(file.automaticArticle,page.href);
  assert.equal(new URL(file.sources[0]).searchParams.get("xt"),"urn:btih:"+row.infohash);
  assert.equal(job.phase,"sent");
  assert.deepEqual(job.reviewLinks,[]);
});

test("no public query for an unrelated title, missing size, non-torrent or generic file",async t=>{
  const requests=[];
  t.mock.method(globalThis,"fetch",async input=>{requests.push(input);return Response.json({torrents:[row]});});
  for(const [data,link] of [[{title},host],[{...example,title:title.replace("Rivals","Rivals 2")},host],
    [example,{...host,kind:"download"}],[example,{...host,fileName:"setup.torrent"}],[example,{...host,fileName:"wrong - [DODI Repack].torrent"}]]){
    assert.equal(await catalogMagnet(data,link,signal),undefined);
  }
  assert.equal(requests.length,0);
});

test("public lookup rejects ambiguous, truncated, misleading and invalid entries",async t=>{
  let torrents;
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents}));
  for(torrents of [[row,{...row,infohash:"5".repeat(40)}],Array(10).fill(row),[{...row,infohash:"0".repeat(40)}],
    [{...row,size_bytes:60000000}],[{...row,name:row.name+".exe"}],[{...row,infohash:"not a hash"}],[]])
    assert.equal(await catalogMagnet(example,host,signal),undefined);
});


const cases=[
  ["987- Need For Speed: Carbon – Remastered [DODI Repack]","Need For Speed Carbon Remastered - [DODI Repack]","3.2 GB",3430049103],
  ["397- Resident Evil 5: Gold Edition (Update 3 + All DLCs) [DODI Repack]","Resident Evil 5 Gold Edition - [DODI Repack]","2,8 GB",2971241197],
  ["2360- Bloodborne: Complete Edition (v1.09 + DLCs) [DODI Repack]","Bloodborne [DODI Repack]","24.9 GB",26691981776],
  ["2342- Blackwood: Supporter Edition (v20261111 + DLC) [DODI Repack]","Blackwood [DODI Repack]","6.5 GB",6945251099],
  ["231- Sniper: Ghost Warrior 3 – Season Pass Edition (v1.8.HF3) [DODI Repack]","Sniper Ghost Warrior 3 - [DODI Repack]","36.4 GB",39116473525],
  ["2310- Digimon Story Time Stranger: Ultimate Edition (Build 23514637)","Digimon Story Time Stranger [DODI Repack]","22 GB",23571424971],
  ["Arcade: Classic (v2.1) [DODI Repack]","Arcade Classic [DODI Repack]","750 MB",750*1024*1024],
];
for(const [title,name,size,bytes] of cases){
  test("matches one advertised DODI release for "+name,async t=>{
    const target={...row,name,size_bytes:bytes};
    const meta=releaseDetails("Repack Size : "+size,title);
    t.mock.method(globalThis,"fetch",async()=>Response.json({torrents:[
      {...target,name:name.replace(" [DODI"," 2 [DODI"),infohash:"b".repeat(40)},
      {...target,size_bytes:bytes+2**30,infohash:"c".repeat(40)},target
    ]}));
    const hit=await catalogMagnet({title,meta},{...host,fileName:name+".torrent"},signal);
    assert.equal(hit?.catalogBytes,bytes);
    assert.equal(hit?.infoHash,row.infohash);
  });
}

test("two-decimal repack sizes distinguish closely sized editions",async t=>{
  const title="2164- Stronghold Crusader: Definitive Edition (v2.8.2) [DODI Repack]";
  const name="Stronghold Crusader Definitive Edition [DODI Repack]";
  const meta=releaseDetails("Game Version: v2.8.2 Repack Size: 2.75 GB",title);
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents:[
    {...row,name,size_bytes:2895085325},{...row,name,size_bytes:2959237265,infohash:"a".repeat(40)}
  ]}));
  const hit=await catalogMagnet({title,meta},{...host,fileName:name+".torrent"},signal);
  assert.equal(hit?.catalogBytes,2959237265);
});

test("a minimum, range, conflicting size or conflicting game version cannot identify a torrent",async t=>{
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({torrents:[row]});});
  for(const text of ["Repack Size: From 6.8 GB","Repack Size: 6.8 - 8 GB","Repack Size: 6.8 GB – 8 GB",
    "Repack Size: 6.8 GB Repack Size: 9 GB","Game Version: v1.5 Repack Size: 6.8 GB"]){
    const meta=releaseDetails(text,title);
    assert.equal(await catalogMagnet({title,meta},host,signal),undefined,text);
  }
  assert.equal(calls,0);
});

test("subtitles, editions, versions, years and sequels cannot be matched by substring",()=>{
  for(const [first,second] of [["Watch Dogs","Watch Dogs 2"],["Game – Remastered","Game"],
    ["Game – Deluxe Edition","Game – Gold Edition"],["Game (2020)","Game (2024)"],["Game (v1.0) - Remastered","Game"],
    ["Demo – Chapter 1","Demo – Chapter 2"],["Demo (v1.2)","Demo (v2.0)"],
    ["Demo (Build 12345)","Demo (Build 23456)"],["Demo (v1.8.HF3)","Demo (v1.8.HF2)"]]){
    for(const [article,other] of [[first,second],[second,first]])
      assert.equal(dodiNameMatches("12- "+article+" [DODI Repack]",other+" - [DODI Repack]"),false,article);
  }
});

test("conflicting direct magnet identities stop auto-start before any native post",async t=>{
  const job=newJob(page,preferences({manager:true,auto:true}));
  const links=["1","2"].map(c=>'<a href="magnet:?xt=urn:btih:'+c.repeat(40)+'">Torrent</a>').join("");
  const reply=new Response('<h1>'+title+'</h1><article><div class="entry-content">'+links+'</div></article>',
    {headers:{"content-type":"text/html"}});
  t.mock.method(globalThis,"fetch",async()=>Object.defineProperty(reply,"url",{value:page.href}));
  await assert.rejects(run(job,{type:"start"},{signal,native:{submit:()=>assert.fail()}},async()=>{},()=>{}),{code:"releaseMismatch"});
});

test("conflicting DODI game versions stop direct magnet submission",async t=>{
  assert.equal(releaseDetails("Game Version: 1.4 Game Version: 1.5","Demo").versionConflict,true);
  const job=newJob(page,preferences({manager:true,auto:true}));
  const link='<a href="magnet:?xt=urn:btih:'+row.infohash+'">Torrent</a>';
  const reply=new Response('<h1>'+title+'</h1><article><div class="entry-content">Game Version: v1.5<br>'+link+'</div></article>',
    {headers:{"content-type":"text/html"}});
  t.mock.method(globalThis,"fetch",async()=>Object.defineProperty(reply,"url",{value:page.href}));
  await assert.rejects(run(job,{type:"start"},{signal,native:{submit:()=>assert.fail()}},async()=>{},()=>{}),{code:"releaseMismatch"});
});

test("numbered publisher shares corroborate the release without a live destination",async t=>{
  const data={title,meta:releaseDetails("Repack Size: 6.8 GB",title)};
  const share={kind:"Torrent",url:short,sharedTitle:title};
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({torrents:[row]});});
  for(const sharedTitle of ["",title.replace("398","399"),title.replace("v1.4","v1.5"),
    title.replace("Rivals","Rivals 2"),title.replace("Complete","Limited")]){
    assert.equal(await catalogMagnet(data,{...share,sharedTitle},signal),undefined);
  }
  assert.equal(calls,0);
  assert.equal((await catalogMagnet(data,share,signal)).infoHash,row.infohash);
});

test("optional packs need both a minimum and an explicit file list in the article",async t=>{
  const game="399- Need for Speed: The Run – Limited Edition[DLC + MULTi11] – [DODI Repack, From 4.2 GB]";
  const html='<h1>'+game+'</h1><article><div class="entry-content">'+
    '<p>Repack Size : From 4.2 GB<br>Final Size : 18 GB</p>'+
    '<p>List of selective items English.doi<br>German.doi<br>French.doi</p>'+
    '<p><strong>Torrent – <a href="https://zovo.to/one">Click Here</a></strong>'+
    '<strong> or <a href="https://zovo.to/two">Click Here</a></strong></p></div></article>';
  const data=parseGame(html,page);
  assert.deepEqual(data.reviewLinks.map(l=>l.kind),["Torrent","Torrent"]);
  const link={...data.reviewLinks[0],sharedTitle:game};
  const target={...row,name:"Need for Speed The Run - [DODI Repack]",size_bytes:5969797712};
  let torrents=[target];
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents}));
  const item=await catalogMagnet(data,link,signal);
  assert.deepEqual(item.selection.files,["english.doi","german.doi","french.doi"]);
  assert.equal(item.selection.minimumBytes,Math.round(4.2*2**30));
  const job=newJob(page,preferences({manager:true,auto:true}));
  assert.deepEqual(makeBatch(job,[item],"direct").files[0].selection,item.selection);
  torrents=[target,{...target,infohash:"e".repeat(40)}];
  assert.equal(await catalogMagnet(data,link,signal),undefined);
  assert.equal(releaseDetails("Repack size: From 4.2 GB Final Size: 18 GB",game).selection,undefined);
});

test("a separately linked patch does not change the base version sent to the manager",()=>{
  for(const [heading,base,patch] of [
    ["2164- Stronghold Crusader: Definitive Edition (v2.8.2 + All DLCs) [DODI Repack]","v2.8","v2.8.2"],
    ["847- The Sims 4: Deluxe Edition (+ Update v1.130.84 + All DLCs) [DODI Repack]","v1.121.361.1020","v1.130.84"]
  ]){
    const html='<h1>'+heading+'</h1><article><div class="entry-content"><p>Game Version: '+base+
      '<br>Repack Size: 2.75 GB</p><ul><li>Updates '+patch+' <a href="https://zovo.to/update">Click Here</a></li></ul></div></article>';
    const data=parseGame(html,page);
    assert.equal(data.meta.version,base);
    assert.equal(data.meta.separateUpdate,patch);
    assert.equal(data.title.includes(patch),false);
    assert.equal(data.title.includes("("+base+" +"),true);
    assert.equal(data.reviewLinks.length,0);
    assert.equal(parseGame(html.replace("Updates "+patch,"Updates v9.0"),page).meta.versionConflict,true);
  }
});

test("a single-decimal size can be truncated, but the next tenth and ambiguous results fail",async t=>{
  const game="361- Need for Speed: Payback – Deluxe Edition (v1.0.51.15364) [DODI Repack]";
  const data={title:game,meta:releaseDetails("Repack Size: 15.4 GB",game)};
  const share={kind:"Torrent",url:short,sharedTitle:game};
  const target={...row,name:"Need for Speed Payback - [DODI Repack]",size_bytes:16622701348};
  let torrents=[target];
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents}));
  assert.equal((await catalogMagnet(data,share,signal)).catalogBytes,target.size_bytes);
  torrents=[{...target,size_bytes:15.5*2**30}];
  assert.equal(await catalogMagnet(data,share,signal),undefined);
  torrents=[target,{...target,infohash:"a".repeat(40),size_bytes:Math.round(15.41*2**30)}];
  assert.equal(await catalogMagnet(data,share,signal),undefined);
});

test("unavailable destinations use corroborated shares, but conflicting releases stop the lookup",async t=>{
  const targets=[short,"https://zovo.to/other"];
  const article=()=>({title,meta:releaseDetails("Repack Size: 6.8 GB",title),items:[],warnings:[],
    reviewLinks:targets.map(url=>({url,kind:"Torrent"}))});
  const session={closed:false,dispose:async()=>{},resolve:async()=>new URL(url)};
  let conflict=true,calls=0;
  t.mock.method(globalThis,"fetch",async raw=>{
    if(raw===url || String(raw)===url)return new Response("",{status:403});
    if(targets.includes(String(raw))){
      const heading=conflict && String(raw)===targets[1]?title.replace("398-","305-"):title;
      return new Response('<main><h1>'+heading+'</h1><svg role="progressbar"></svg><span aria-label="Wait 5">Wait</span>'+
        '<footer>Shared by DODI Repacks</footer></main>',{headers:{"content-type":"text/html"}});
    }
    assert.equal(new URL(raw).hostname,"torrents-csv.com");
    calls++;
    return Response.json({torrents:[row]});
  });
  const bad=article();
  await resolveArticle(bad,page,signal,()=>{},session,true);
  assert.equal(bad.items.length,0);
  assert.equal(calls,0);
  conflict=false;
  const good=article();
  await resolveArticle(good,page,signal,()=>{},session,true);
  assert.equal(calls,1);
  assert.equal(good.items[0].infoHash,row.infohash);
});

test("a selective audio list needs matching update tags and a bounded voice set",async t=>{
  const game="205- FIFA 19 (Update 4 + CrackFix + Latest Squad + MULTi18) (From 28.9 GB) [DODI Repack]";
  const name="FIFA 19 (Update 4 + Latest Squad +  MULTi18 + CrackFix) - [DODI Repack]";
  const meta=releaseDetails("Game version: Update 4\nAudio: English, Spanish (Latin America), Dutch, Portuguese-Brazil\n"+
    "Selective Download Feature: you can skip language packs\nRepack Size: From 28.9 GB\nFinal Size: up to 45 GB",game);
  const share={url:short,kind:"Torrent",sharedTitle:game};
  const target={...row,name,size_bytes:44634350131};
  let torrents=[target];
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents}));
  const item=await catalogMagnet({title:game,meta},share,signal);
  assert.equal(item.selection.audioOnly,true);
  assert.deepEqual(item.selection.files,["english.doi","mexican.doi","dutch.doi","brazilian.doi"]);
  for(const other of [name.replace("19","20"),name.replace("4","5"),name.replace("18","12"),name.replace("CrackFix","Demo")]){
    torrents=[{...target,name:other}];
    assert.equal(await catalogMagnet({title:game,meta},share,signal),undefined);
  }
});

test("FileKeeper underscores do not mask a different numbered game",async()=>{
  const data={title:"205- Game 19 (Update 4) [DODI Repack]",items:[],reviewLinks:[],warnings:[]};
  const name="Game_20_(Update_4)_-_[DODI_Repack].torrent";
  data.items=[{torrent:true,direct:"https://filekeeper.net/abcdefgh/"+name,name}];
  await assert.rejects(resolveArticle(data,page,signal,()=>{},undefined,true),{code:"releaseMismatch"});
});

test("a separately linked dated update does not label an unknown DODI base build",async t=>{
  const heading="2342- Blackwood: Supporter Edition (v20261111 + DLC) [DODI Repack]";
  const html='<h1>'+heading+'</h1><article><div class="entry-content"><p>Repack Size: 6.5 GB</p>'+
    '<ul><li>AiO Update v20261111 – RUNE – <a href="https://zovo.to/update">Click Here</a></li></ul></div></article>';
  const data=parseGame(html,page);
  assert.equal(data.meta.version,undefined);
  assert.equal(data.meta.separateUpdate,"v20261111");
  assert.equal(data.meta.articleTitle,heading);
  assert.equal(data.title,"2342- Blackwood: Supporter Edition (DLC) [DODI Repack]");
  const target={...row,name:"Blackwood [DODI Repack]",size_bytes:6945251099};
  t.mock.method(globalThis,"fetch",async()=>Response.json({torrents:[target]}));
  const item=await catalogMagnet(data,{kind:"Torrent",sharedTitle:heading},signal);
  assert.equal(item.name,target.name+".torrent");
  assert.equal(parseGame(html.replace("AiO Update v20261111","AiO Update v20261212"),page).title,heading);
});
