import {MAX_BYTES,CATALOG,allowed,ensure,failure,json,sha256,validateCatalog} from "./archive.js";

async function parent(root,path,create=false) {
  const parts=path.split("/");
  const name=parts.pop();
  let directory=root;
  for (const part of parts) directory=await directory.getDirectoryHandle(part,{create});
  return {directory,name};
}

async function read(root,path,limit) {
  try {
    const {directory,name}=await parent(root,path);
    const file=await (await directory.getFileHandle(name)).getFile();
    ensure(file.size<=limit,"folderChanged");
    return new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    if(error.name==="NotFoundError") return null;
    throw error;
  }
}

async function write(root,path,data) {
  const {directory,name}=await parent(root,path,data!==null);
  if (data===null) {
    try {await directory.removeEntry(name);}
    catch(error) {if(error.name!=="NotFoundError") throw error;}
    return;
  }
  const handle=await directory.getFileHandle(name,{create:true});
  const stream=await handle.createWritable();
  try {
    await stream.write(data);
    await stream.close();
  } catch(error) {
    await stream.abort().catch(()=>{});
    throw error;
  }
}

// The trusted catalog is read from the running extension, never from the
// selected folder. Only files tracked by a release can enter the transaction.
export async function install(root,previous,version,next) {
  const expected=validateCatalog(json(previous),version);
  const old=await read(root,CATALOG,MAX_BYTES);
  ensure(old && await sha256(old)===await sha256(previous),"wrongFolder");
  const paths=new Set([...Object.keys(expected),...next.keys()]);
  const backups=new Map();
  let remaining=MAX_BYTES;
  for (const path of paths) {
    if (path===CATALOG) continue;
    ensure(allowed(path));
    const data=await read(root,path,remaining);
    const tracked=Object.hasOwn(expected,path);
    ensure(tracked ? data && await sha256(data)===expected[path] : data===null,"folderChanged");
    remaining-=data?.length || 0;
    if (tracked && next.has(path) && await sha256(next.get(path))===expected[path]) continue;
    backups.set(path,data);
  }
  backups.set(CATALOG,old);
  // Commit the manifest last. Per-file changes are committed on stream.close().
  const order=[...backups.keys()].filter(p=>p!=="manifest.json").concat("manifest.json");
  const touched=[];
  try {
    for (const path of order) {
      const current=await read(root,path,MAX_BYTES);
      const original=backups.get(path);
      ensure(original ? current && await sha256(current)===await sha256(original) : current===null,"folderChanged");
      touched.push(path);
      const data=next.get(path) ?? null;
      await write(root,path,data);
      const actual=await read(root,path,MAX_BYTES);
      ensure(data ? actual && await sha256(actual)===await sha256(data) : actual===null,"writeFailed");
    }
  } catch(error) {
    let restored=true;
    for(const path of touched.reverse()) {
      try {
        const before=backups.get(path), now=await read(root,path,MAX_BYTES);
        if (before && now && await sha256(before)===await sha256(now)) continue;
        if (!before && !now) continue;
        await write(root,path,before);
      } catch {restored=false;}
    }
    if (!restored) throw failure("rollbackFailed");
    throw failure(error.code==="folderChanged" ? error.code : "writeFailed");
  }
}

// IndexedDB can persist a directory handle, but only the browser can grant
// access. No directory or filename is sent to the release service.
function directoryStore(handle) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("korvi-updates",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("folders");
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(failure("updateBusy"));
    request.onsuccess=()=>{
      const db=request.result;
      try {
        const tx=db.transaction("folders",handle ? "readwrite" : "readonly");
        const store=tx.objectStore("folders");
        const op=handle ? store.put(handle,"extension") : store.get("extension");
        tx.oncomplete=()=>{db.close();resolve(op.result);};
        tx.onabort=()=>{db.close();reject(tx.error);};
      } catch(error) {
        db.close();
        reject(error);
      }
    };
  });
}

export const rememberFolder=handle=>directoryStore(handle).catch(()=>{});

export async function approvedFolder() {
  try {
    const handle=await directoryStore();
    if (await handle?.queryPermission({mode:"readwrite"})==="granted") return handle;
  } catch { /* Ask via the visible directory picker on the next click. */ }
  return null;
}
