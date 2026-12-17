import {MAX_BYTES,PRODUCT,REPO,newer,ensure,failure,unpack,json} from "./archive.js";

import {verifySignature} from "./signature.js";

const api="https://api.github.com/repos/"+REPO+"/releases";
export const releases="https://github.com/"+REPO+"/releases/latest";

export function selectRelease(metadata,current) {
  ensure(metadata?.draft===false && metadata.prerelease===false && metadata.tag_name?.startsWith("v"));
  const version=metadata.tag_name.slice(1);
  if (!newer(version,current)) return null;
  const name=PRODUCT+"-v"+version+".zip";
  const assets=metadata.assets?.filter(a=>a.name===name && a.state==="uploaded");
  if(assets?.length===0 && metadata.assets.some(a=>a.name===PRODUCT+"-Manager-v"+version+"-setup.exe" && a.state==="uploaded"))
    throw failure("manualUpdate");
  ensure(assets?.length===1);
  const {id,digest,size}=assets[0];
  ensure(Number.isSafeInteger(id) && id>0 && /^sha256:[a-f0-9]{64}$/.test(digest));
  ensure(Number.isSafeInteger(size) && size>0 && size<=MAX_BYTES);
  // Never follow a URL supplied in release notes or an external download field.
  const signatures=metadata.assets.filter(a=>a.name===name+".sig" && a.state==="uploaded");
  const signature=signatures[0];
  ensure(signatures.length===1 && signature.size===64 && Number.isSafeInteger(signature.id)
    && signature.id>0 && signature.id!==id,"invalidSignature");
  return {version,size,digest,id,signatureId:signature.id};
}

async function request(path,limit,binary=false) {
  const response=await fetch(api+path,{
    credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",
    redirect:binary ? "follow" : "error",signal:AbortSignal.timeout(30000),
    headers:{Accept:binary ? "application/octet-stream" : "application/vnd.github+json"}
  });
  if (!binary && response.status===404) throw failure("noRelease");
  if (!response.ok) throw failure("updateNetwork");
  const origin=new URL(response.url).origin;
  ensure(origin==="https://api.github.com" || (binary && origin==="https://release-assets.githubusercontent.com"));
  const reader=response.body.getReader();
  const bytes=new Uint8Array(limit);
  let offset=0;
  for (;;) {
    const {done,value}=await reader.read();
    if(done) break;
    if(offset+value.length>limit) {
      await reader.cancel();
      throw failure("invalidRelease");
    }
    bytes.set(value,offset);
    offset+=value.length;
  }
  return bytes.subarray(0,offset);
}

export async function latest(current) {
  return selectRelease(json(await request("/latest",512*1024)),current);
}

export async function download(release,installed) {
  const signature=await request("/assets/"+release.signatureId,64,true);
  const bytes=await request("/assets/"+release.id,release.size,true);
  await verifySignature(bytes,signature);
  return unpack(bytes,release,installed);
}
