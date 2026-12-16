import test from "node:test";
import assert from "node:assert/strict";
import {attachMirrors,mirrorsFromText,mirrorURL} from "../src/core/links.js";
import {recoverFileKeeper,signedFileKeeperURL} from "../src/core/filekeeper.js";
import {matchDownload} from "../src/core/datanodes.js";
import {exportText} from "../src/core/jdownloader.js";

const name = n=>"Demo.part0"+n+".rar";
const url = (host,n)=>"https://"+host+"/sample"+n+"/"+name(n);
const part = n=>({name:name(n),page:"https://fuckingfast.co/example"+n+"#"+name(n),
  direct:n===26 ? null : "https://dl.fuckingfast.co/dl/test"+n,state:n===26?"missing":"ready",checked:true});
const signed = "https://edge01.fetchio.cc/f/demo?sig=example";
const paste = [25,26,27].flatMap(n=>["filekeeper.net","datanodes.to"].map(h=>"- "+url(h,n))).join("\r\n");
const signal = ()=>new AbortController().signal;

test("two mirror lists match the exact volume and leave successfully resolved files in order",async()=>{
  const items=[25,26,27].map(part);
  const mirrors=mirrorsFromText(paste);
  assert.equal(attachMirrors(items,mirrors,"filekeeper"),3);
  assert.equal(attachMirrors(items,mirrors,"datanodes"),3);
  const expected=[part(25).direct,url("datanodes.to",26),part(27).direct];
  assert.deepEqual(exportText(items,"datanodes").split("\r\n"),expected);
  assert.throws(()=>exportText(items,"direct"));
  const calls=[];
  const count=await recoverFileKeeper(items,signal(),()=>{},()=>{},async item=>{
    calls.push(item.name);
    return signed;
  });
  assert.equal(count,1);
  assert.deepEqual(calls,[name(26)]);
  assert.deepEqual(exportText(items,"direct").split("\r\n"),[expected[0],signed,expected[2]]);
  assert.equal(items[1].provider,"filekeeper");
  assert.equal(await recoverFileKeeper(items,signal(),()=>{},()=>{},async()=>assert.fail()),0);
});

test("different volumes, ambiguous duplicate URLs and forged hosts are rejected",()=>{
  const items=[part(26)];
  const text=[url("filekeeper.net",26),url("filekeeper.net",26).replace("sample","other"),
    url("filekeeper.net.evil.example",26),url("datanodes.to",25),url("datanodes.to",26).replace("Demo","Other")].join("\n");
  assert.equal(attachMirrors(items,mirrorsFromText(text),"filekeeper"),0);
  assert.equal(mirrorURL(items[0],"datanodes"),null);
  for(const invalid of ["https://edge01.fetchio.cc/f/x",signed.replace(".cc/",".cc.evil.example/"),signed.replace("https:","http:"),url("filekeeper.net",26)]){
    assert.equal(signedFileKeeperURL(invalid),null);
  }
});

test("an unavailable mirror or a stopped request never counts as a direct result",async()=>{
  const item=part(26);
  attachMirrors([item],mirrorsFromText(paste));
  const no=()=>{};
  await recoverFileKeeper([item],signal(),no,no,async()=>url("filekeeper.net",26));
  assert.equal(item.state,"missing");
  assert.match(item.mirrorError,/lien direct/);
  const controller=new AbortController();
  await assert.rejects(recoverFileKeeper([item],controller.signal,no,no,async()=>{
    controller.abort();
    return signed;
  }),{name:"AbortError"});
  assert.equal(item.direct,null);
  item.checked=false;
  assert.equal(await recoverFileKeeper([item],signal(),no,no,async()=>assert.fail()),0);
});

test("DataNodes imports require a recent exact browser filename and a recognized origin",()=>{
  const item=part(26);
  attachMirrors([item],mirrorsFromText(paste));
  item.dnStarted=Date.parse("2026-01-02T01:00:00.000Z");
  const record={filename:"D:\\Downloads\\"+item.name,startTime:"2026-01-02T01:01:00.000Z",
    finalUrl:"https://cdn.datanodes.to/d/ABC123",state:"in_progress",danger:"safe"};
  assert.equal(matchDownload(item,record),record.finalUrl);
  for(const change of [{filename:name(27)},{startTime:"2026-01-01"},{state:"interrupted"},{danger:"file"},
      {finalUrl:"https://untrusted.example/file"},{finalUrl:url("datanodes.to",26)},{finalUrl:signed}]) {
    assert.equal(matchDownload(item,{...record,...change}),null);
  }
  assert.equal(matchDownload(item,{...record,referrer:"https://datanodes.to/download",finalUrl:signed}),signed);
});
