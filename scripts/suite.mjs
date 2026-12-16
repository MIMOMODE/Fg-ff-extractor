import {readFile,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import assert from "node:assert/strict";
import {bundle,zip} from "./build.mjs";
import {sha256} from "../src/update/archive.js";
import {verifySignature} from "../src/update/signature.js";

const {entries,manifest}=await bundle();
const version=manifest.version;
assert.match(version,/^\d+\.\d+(?:\.\d+)?$/);
assert.equal(manifest.version_name,version);
const packageVersion=version.split(".").length===2?version+".0":version;
assert.equal(packageVersion,JSON.parse(await readFile("package.json")).version);
const verify=process.argv.includes("--verify");
const setup="Korvi-Manager-v"+version+"-setup.exe";
const suite="Korvi-Suite-v"+version+".zip";
const dist=resolve("dist");

async function artifact(name,bytes){
  const path=join(dist,name);
  const digest=await sha256(bytes)+"  "+name+"\n";
  if(verify){
    assert.ok((await readFile(path)).equals(bytes),name+" differs from the build");
    assert.equal(await readFile(path+".sha256","utf8"),digest);
    const sig=await readFile(path+".sig");
    await verifySignature(bytes,sig);
    await assert.rejects(verifySignature(bytes.subarray(1),sig),{code:"invalidSignature"});
    console.log("Verified",name);
  }else{
    await writeFile(path,bytes);
    await writeFile(path+".sha256",digest);
  }
}
const exe=await readFile("dist/desktop/Korvi.Manager.exe");
assert.equal(exe.subarray(0,2).toString(),"MZ");
await artifact(setup,exe);
const kit=new Map();
for(const [path,bytes] of entries)kit.set("extension/"+path,bytes);
kit.set(setup,exe);
for(const doc of ["README.txt","LIS-MOI.txt"])kit.set(doc,await readFile("docs/"+doc));
const assets=JSON.parse(await readFile("desktop/obj/project.assets.json"));
const cache=Object.keys(assets.packageFolders)[0];
const packages={"monotorrent":"LICENSE","mono.nat":"LICENSE.md","reusabletasks":"LICENSE.md",
  "sharpcompress":"README.md","microsoft.netcore.app.runtime.win-x64":"LICENSE.TXT",
  "microsoft.windowsdesktop.app.runtime.win-x64":"LICENSE"};
for(const [pkg,license] of Object.entries(packages)){
  const entry=Object.keys(assets.libraries).find(k=>k.toLowerCase().startsWith(pkg+"/"));
  const runtime=assets.project.frameworks[Object.keys(assets.project.frameworks)[0]].downloadDependencies;
  const version=entry?.split("/")[1] || runtime?.find(d=>d.name.toLowerCase()===pkg)?.version.match(/\d+\.\d+\.\d+/)?.[0];
  assert.ok(version,"Missing package version for "+pkg);
  kit.set("notices/"+pkg+"-"+version+".txt",await readFile(join(cache,pkg,version,license)));
}
kit.set("notices/dotnet.txt",await readFile(join(process.env.KORVI_SDK_HOME,"ThirdPartyNotices.txt")));
await artifact(suite,zip(kit));
