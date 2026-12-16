import {createHash} from "node:crypto";
import {attachmentBatch} from "../../src/core/browser-torrent.js";
// Generate a real extension handoff for the offline Windows seeder test.
// Network requests in this fixture never leave the process.
import {writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {preferences} from "../../src/core/preferences.js";
import {newJob,run} from "../../src/core/runner.js";
import {makeBatch} from "../../src/core/native.js";

const article="https://dodi-repacks.site/123-demo/";
const short="https://zovo.to/demo";
const host="https://www.up-4ever.net/aaaaaaaaaaaa";
const file="https://mirror.test/demo.torrent";
const job=newJob(new URL(article),preferences({manager:true,auto:true}));
const source=globalThis.fetch;
globalThis.fetch=async url=>{
  const value=String(url);
  if(value===short)return new Response(null,{status:302,headers:{location:host}});
  const html=value===article?'<h1>Demo</h1><article><div class="entry-content"><a href="'+short+'">Torrent</a></div></article>':
    value===host?'<a href="'+file+'">Download torrent</a>':assert.fail("Unexpected request");
  return Object.defineProperty(new Response(html,{headers:{"content-type":"text/html"}}),"url",{value});
};
const batches=[];
try{
  await run(job,{type:"start"},{signal:new AbortController().signal,native:{
    async submit(current,items,mode,commit){
      batches.push(makeBatch(current,items,mode));
      await commit();
    }
  }},async()=>{},()=>{});
}finally{globalThis.fetch=source;}
assert.equal(job.phase,"sent");
assert.equal(batches.length,1);
assert.deepEqual(batches[0].files[0].sources,[file]);
assert.equal(batches[0].files[0].automaticArticle,article);
await writeFile(process.argv[2],JSON.stringify(batches[0]),{flag:"wx"});

const name="demo.torrent";
const sourcePage={host:"Up-4ever",kind:"Torrent",url:host,intermediate:short,fileName:name};
const now=Date.now();
const pending={...newJob(new URL(article),preferences({manager:true,auto:true})),title:"Demo",
  phase:"partialJob",reviewLinks:[sourcePage],watchTorrent:{url:host,at:now-500,batch:crypto.randomUUID()}};
const bytes=Buffer.concat([Buffer.from("d4:infod6:lengthi4e4:name8:demo.bin12:piece lengthi16384e6:pieces20:"),
  createHash("sha1").update("test").digest(),Buffer.from("ee")]);
const saved=attachmentBatch(pending,sourcePage,{filename:"C:\\Downloads\\"+name,state:"complete",exists:true,
  danger:"safe",fileSize:bytes.length,bytesReceived:bytes.length,startTime:new Date(now-250).toISOString(),
  endTime:new Date(now).toISOString(),referrer:host,url:file,finalUrl:file});
assert.equal(saved.type,"addBrowserTorrent");
await writeFile(process.argv[2]+".attachment",JSON.stringify(saved),{flag:"wx"});
