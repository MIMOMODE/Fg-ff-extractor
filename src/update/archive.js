// Release archives use a small, deterministic subset of ZIP (stored files,
// no encryption, no descriptors, no links). Nothing is executed from the ZIP.
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 160;
export const PRODUCT = "Korvi";
export const CATALOG = "release-files.json";
export const REPO = "MIMOMODE/korvi";

export function failure(code) {
  return Object.assign(new Error(code),{code});
}

export function ensure(ok,code="invalidRelease") {
  if (!ok) throw failure(code);
}

export function versionParts(value) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){1,3}$/.test(value)) return null;
  const parts=value.split(".").map(Number);
  return parts.every(n=>n<=65535) && parts.some(Boolean) ? parts : null;
}

export function newer(next,current) {
  const a=versionParts(next), b=versionParts(current);
  ensure(a && b);
  for (let i=0;i<4;i++) {
    const diff=(a[i] || 0)-(b[i] || 0);
    if (diff) return diff>0;
  }
  return false;
}

export function allowed(path) {
  if (typeof path!=="string" || path.length>150 || /[^\x21-\x7e]/.test(path)) return false;
  if (/^(?:manifest\.json|index\.html|_locales\/(?:ar|fr|en)\/messages\.json)$/.test(path)) return true;
  if (path.split("/").some(p=>/^(?:con|nul|prn|aux|lpt\d|com\d)(?:\.|$)/i.test(p))) return false;
  return /^(?:src\/(?:[a-z][\w-]*\/){0,2}[a-z][\w-]*\.(?:js|css)|assets\/(?:icons\/)?[a-z][\w-]*\.(?:svg|png))$/.test(path) && path===path.toLowerCase();
}

export async function sha256(bytes) {
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}

const decoder=new TextDecoder("utf-8",{fatal:true});
export function json(bytes) {
  try {return JSON.parse(decoder.decode(bytes));}
  catch {throw failure("invalidRelease");}
}

export function readZip(bytes) {
  ensure(bytes.length>=22 && bytes.length<=MAX_BYTES);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=p=>view.getUint16(p,true);
  const u32=p=>view.getUint32(p,true);
  const end=bytes.length-22;
  ensure(u32(end)===0x06054b50 && u16(end+20)===0 && u32(end+4)===0);
  const count=u16(end+10), start=u32(end+16);
  ensure(count>0 && count<=MAX_FILES && count===u16(end+8) && start+u32(end+12)===end);
  const result=new Map();
  let pos=0, dir=start;
  for(let i=0;i<count;i++){
    ensure(pos+30<=start && dir+46<=end && u32(pos)===0x04034b50 && u32(dir)===0x02014b50);
    const size=u32(pos+18), n=u16(pos+26), body=pos+30+n;
    ensure(u32(pos+6)===0 && u32(pos+22)===size && u16(pos+28)===0 && body+size<=start);
    ensure(n>0 && n<=150 && dir+46+n<=end && u16(dir+28)===n && u32(dir+30)===0);
    ensure(u32(dir+8)===0 && u32(dir+20)===size && u32(dir+24)===size && u32(dir+42)===pos);
    ensure(u32(dir+16)===u32(pos+14) && u32(dir+38)===0 && u16(dir+34)===0);
    const path=decoder.decode(bytes.subarray(pos+30,body));
    ensure(path.length===n && path===decoder.decode(bytes.subarray(dir+46,dir+46+n)));
    ensure((allowed(path) || path===CATALOG) && !result.has(path));
    result.set(path,bytes.subarray(body,body+size));
    pos=body+size;
    dir+=46+n;
  }
  ensure(pos===start && dir===end);
  return result;
}

export function validateCatalog(catalog,version) {
  ensure(catalog?.name===PRODUCT && catalog.version===version && versionParts(version));
  const files=Object.entries(catalog.files || {});
  ensure(files.length<MAX_FILES && files.every(([path,digest])=>allowed(path) && /^[0-9a-f]{64}$/.test(digest)));
  for (const path of ["manifest.json","index.html","src/launch.js","src/ui/app.js","src/ui/style.css","_locales/en/messages.json"]) {
    ensure(Object.hasOwn(catalog.files,path));
  }
  return catalog.files;
}

export async function unpack(bytes,release,installed) {
  ensure(bytes.length===release.size && "sha256:"+await sha256(bytes)===release.digest);
  const files=readZip(bytes);
  const index=validateCatalog(json(files.get(CATALOG)),release.version);
  ensure(files.size===Object.keys(index).length+1);
  for(const [path,digest] of Object.entries(index)){
    ensure(files.has(path) && await sha256(files.get(path))===digest);
  }
  const manifest=json(files.get("manifest.json"));
  ensure(newer(manifest.version,installed.version) && manifest.version===release.version &&
    manifest.name===PRODUCT && manifest.manifest_version===3);
  // Additional privileges require an explicit manual install.
  for (const key of ["permissions","host_permissions","optional_permissions","optional_host_permissions",
    "externally_connectable","content_scripts","content_security_policy","web_accessible_resources","key","update_url"]) {
    ensure(JSON.stringify(manifest[key])===JSON.stringify(installed[key]),"manualUpdate");
  }
  ensure(files.has(manifest.background?.service_worker) && Object.values(manifest.icons || {}).every(p=>files.has(p)));
  return files;
}
