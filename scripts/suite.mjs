import {readFile,writeFile,mkdir} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {resolve,join,dirname} from "node:path";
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
const embed=process.argv[2]==="--embed";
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
const kit=new Map();
for(const [path,bytes] of entries)kit.set("extension/"+path,bytes);
const firefox=await bundle({firefox:true});
for(const [path,bytes] of firefox.entries)kit.set("firefox/"+path,bytes);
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
const sdk=embed?process.argv[4]:process.env.KORVI_SDK_HOME;
kit.set("notices/dotnet.txt",await readFile(join(sdk,"ThirdPartyNotices.txt")));
const payload=zip(kit);
if(embed){
  const target=resolve(process.argv[3]);
  await mkdir(dirname(target),{recursive:true});
  const old=await readFile(target).catch(e=>{if(e.code!=="ENOENT")throw e});
  if(!old?.equals(payload))await writeFile(target,payload);
}else{
  const exe=await readFile("dist/desktop/Korvi.Manager.exe");
  assert.equal(exe.subarray(0,2).toString(),"MZ");
  // Never ship a stale binary with a different embedded browser build.
  execFileSync(resolve("dist/desktop/Korvi.Manager.exe"),["--verify-package",await sha256(payload)],
    {windowsHide:true,timeout:30000});
  await artifact(setup,exe);
  kit.set(setup,exe);
  await artifact(suite,zip(kit));
}
