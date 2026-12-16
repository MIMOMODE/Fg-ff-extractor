// In-memory protocol peer for integration tests. Only synthetic account data.
import {createCipheriv,createDecipheriv,createHash,createHmac} from "node:crypto";
import assert from "node:assert/strict";
const hash=(...blocks)=>blocks.reduce((digest,value)=>digest.update(value),createHash("sha256")).digest();
const login=hash("test@example.org","example","server");
const token=Buffer.alloc(32,58);
const server=hash(login,token);
const device=hash(hash("test@example.org","example","device"),token);

export function fakeApi(){
  const posted=[],requests=[];
  const state={posted,requests,loaded:768*1024*1024,speed:12*1024*1024,eta:135};
  state.respond=(raw,body)=>{
    const url=new URL(raw);
    assert.equal(url.origin,"https://api.jdownloader.org");
    let key,rid,answer;
    if(url.pathname.startsWith("/my/")){
      key=url.pathname.endsWith("connect") && !url.pathname.endsWith("disconnect") ? login : server;
      const path=(url.pathname+url.search).split("&signature=")[0];
      assert.equal(url.searchParams.get("signature"),createHmac("sha256",key).update(path).digest("hex"));
      rid=Number(url.searchParams.get("rid"));
      if(key===login) answer={sessiontoken:token.toString("hex")};
      else answer={list:[{id:"mockdevice",name:"Studio PC"}]};
    }else{
      key=device;
      const dec=createDecipheriv("aes-128-cbc",key.subarray(16),key.subarray(0,16));
      const json=dec.update(body,"base64","utf8")+dec.final("utf8");
      const req=JSON.parse(json);
      assert.equal(url.pathname,"/t_"+token.toString("hex")+"_mockdevice"+req.url);
      assert.equal(req.apiVer,1);
      rid=req.rid;
      const query=JSON.parse(req.params[0]);
      if(req.url==="/linkgrabberv2/addLinks"){
        assert.equal(query.autostart,true);
        assert.equal(query.overwritePackagizerRules,true);
        posted.push(query);
        answer={data:{id:posted.length}};
      }else {
        assert.equal(req.url,"/downloadsV2/queryPackages");
        assert.ok(query.bytesLoaded && query.bytesTotal && query.speed && query.eta);
        answer={data:posted.map(p=>({name:p.packageName,bytesTotal:2*1024*1024*1024,
          bytesLoaded:state.loaded,running:state.speed>0,speed:state.speed,eta:state.eta,finished:!!state.finished}))};
      }
    }
    assert.ok(!requests.includes(rid));
    requests.push(rid);
    const enc=createCipheriv("aes-128-cbc",key.subarray(16),key.subarray(0,16));
    return enc.update(JSON.stringify({...answer,rid:state.badId ? rid-1 : rid}),"utf8","base64")+enc.final("base64");
  };
  return state;
}
