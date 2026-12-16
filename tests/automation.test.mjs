import {test} from "node:test";
import assert from "node:assert/strict";
import {mergeVolumes,mirrorsFromText,gaps,listFromText} from "../src/core/links.js";
import {resolveBatch} from "../src/core/host.js";
import {recoverFileKeeper} from "../src/core/filekeeper.js";
import {recoverDataNodes,authorizedLocation} from "../src/core/datanodes.js";
import {completeBatch,exportText} from "../src/core/jdownloader.js";
import {chooseLanguage,t} from "../src/core/i18n.js";

const filename = n=>"Example.part"+String(n).padStart(3,"0")+".rar";
const primary = (...numbers)=>listFromText(numbers.map(n=>"https://fuckingfast.co/file"+n+"#"+filename(n)).join("\n"));
const mirror = (host,n)=>"https://"+host+"/file"+n+"/"+filename(n);
const mirrors = (...numbers)=>mirrorsFromText(numbers.flatMap(n=>[
  mirror("filekeeper.net",n),mirror("datanodes.to",n)
]).join("\n"));
const signal = ()=>new AbortController().signal;
const noop = ()=>{};
const dn = n=>"https://cdn.datanodes.to/d/mock"+n;
const signed = "https://edge01.fetchio.cc/f/abc?sig=test";

test("the game URL can supply first, middle and last missing volumes without mixing releases",()=>{
  const map=mirrors(1,2,3,4,5);
  const alias="Example.part02.rar";
  map.set(alias,{filekeeper:"https://filekeeper.net/file2/"+alias});
  const other="Other.part003.rar";
  map.set(other,{filekeeper:"https://filekeeper.net/file3/"+other});
  const items=mergeVolumes(primary(2,4),map);
  assert.deepEqual(items.map(i=>i.name),[1,2,3,4,5].map(filename));
  assert.equal(items[0].onlyMirror,"filekeeper");
  assert.equal(items[1].onlyMirror,undefined);
  assert.equal(items[2].mirrors.datanodes,mirror("datanodes.to",3));
  assert.deepEqual(gaps(items),[]);
});

test("a mirror-only page uses each filename once and never requests it from FF",async context=>{
  const items=mergeVolumes([],mirrors(1,2));
  let calls=0;
  context.mock.method(globalThis,"fetch",async()=>{calls++;throw Error("unexpected fetch");});
  await resolveBatch(items,signal(),noop);
  assert.equal(calls,0);
  assert.equal(items.length,2);
  assert.deepEqual(exportText(items,"page").split("\r\n"),[1,2].map(n=>mirror("filekeeper.net",n)));
});

test("another provider can fill blocked and waiting entries while preserving ready links",async()=>{
  const items=mergeVolumes(primary(1,2,3),mirrors(1,2,3));
  Object.assign(items[0],{state:"ready",direct:"https://dl.fuckingfast.co/dl/mock1"});
  items[1].state="blocked";
  const requests=[];
  const fk=await recoverFileKeeper(items,signal(),noop,noop,async i=>{
    requests.push(i.name);
    if (i.name===filename(2)) throw Object.assign(new Error("Gone"),{status:410});
    return signed;
  });
  assert.equal(fk,1);
  assert.deepEqual(requests,[filename(2),filename(3)]);
  const count=await recoverDataNodes(items,signal(),noop,noop,async i=>{
    assert.equal(i.name,filename(2));
    return {direct:dn(2)};
  });
  assert.equal(count,1);
  assert.deepEqual(exportText(items,"direct").split("\r\n"),[items[0].direct,dn(2),signed]);
  assert.equal(items[1].mirrorError,"");
});

test("maintenance affects a single volume and a required verification pauses the host",async()=>{
  const items=mergeVolumes([],mirrors(1,2,3,4));
  let calls=0;
  const count=await recoverDataNodes(items,signal(),noop,noop,async()=>{
    calls++;
    return [{issue:"dnMaintenance"},{direct:dn(2)},{issue:"dnVerify"}][calls-1];
  });
  assert.equal(count,1);
  assert.equal(calls,3);
  assert.equal(items[0].dnIssue,"dnMaintenance");
  assert.equal(items[1].direct,dn(2));
  assert.equal(items[3].direct,null);
  assert.throws(()=>exportText(items,"direct"));
});

test("automatic DataNodes links must identify an allowed file or redirect",()=>{
  const [item]=mergeVolumes([],mirrors(1));
  assert.equal(authorizedLocation(dn(1),item),dn(1));
  for (const raw of ["https://cdn.datanodes.to/download","https://cdn.datanodes.to/captcha",
      "https://cdn.datanodes.to/d/"+filename(2),"https://cdn.datanodes.to.fake.example/d/mock1",
      "https://datanodes.to/file1/"+filename(1),"https://edge01.fetchio.cc/f/unsigned"]) {
    assert.equal(authorizedLocation(raw,item),null);
  }
});

test("stopping cancels an outstanding mirror result without marking it ready",async()=>{
  const items=mergeVolumes([],mirrors(1));
  const controller=new AbortController();
  await assert.rejects(recoverDataNodes(items,controller.signal,noop,noop,async()=>{
    controller.abort();
    return {direct:dn(1)};
  }),{name:"AbortError"});
  assert.equal(items[0].direct,null);
});

test("automatic sending only allows a nonempty complete selection with no warning",()=>{
  const items=mergeVolumes([],mirrors(1,2));
  for (const item of items) Object.assign(item,{checked:true,provider:"filekeeper",direct:signed});
  assert.equal(completeBatch([],false),false);
  assert.equal(completeBatch(items,"missing"),false);
  assert.equal(completeBatch(items,""),false); // Duplicate signed URL.
  items[1].direct = signed + "2";
  assert.equal(completeBatch(items,""),true);
  items[0].checked=false;
  assert.equal(completeBatch(items,""),false);
  Object.assign(items[0],{checked:true,direct:null});
  assert.equal(completeBatch(items,""),false);
});

test("language preferences support regional locales and leave filenames untouched",()=>{
  assert.deepEqual(["fr-FR","ar-DZ","en-GB","de-DE"].map(chooseLanguage),["fr","ar","en","en"]);
  assert.ok(t("firstMissing",1,filename(9)).includes(filename(9)));
});
