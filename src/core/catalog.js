import {readLimited} from "./privatebin.js";
import {externalLink} from "./sources.js";
import {catalogTitle,dodiNameMatches,shareSearch} from "./release.js";

function audioRelease(title,name){
  const tags=s=>s.match(/\(([^()]*\b(?:multi\d+|update\s*\d+)\b[^()]*)\)/i)?.[1]
    .split("+").map(t=>t.trim().toLowerCase().replace(/\s+/g," ")).sort().join("|");
  const article=tags(title);
  return !!article && article===tags(name);
}

function fits(meta,bytes){
  if(!Number.isSafeInteger(bytes) || bytes<=0 || bytes>2**40)return false;
  if(meta.selection){
    const {minimumBytes,maximumBytes}=meta.selection;
    return minimumBytes<bytes && bytes<maximumBytes;
  }
  const delta=bytes/(2**30)-meta.repackGiB;
  const tolerance=meta.repackTolerance??0.055;
  return tolerance>0 && tolerance<=0.055 && (Math.abs(delta)<=tolerance ||
    meta.truncatedGiB===0.1 && delta>0 && bytes<Math.round((meta.repackGiB+0.1)*2**30));
}

// Prefer an exact host filename. A discontinued link can still have a
// matching publisher share heading. Require separate, numbered evidence
// from that page in addition to the original article and catalog.
export async function catalogMagnet(data,link,signal){
  if(link.kind!=="Torrent")return;
  const exact=link.fileName?.slice(0,-8);
  const game=exact?catalogTitle(data,link):shareSearch(data,link.sharedTitle);
  if(!game)return;
  const url="https://torrents-csv.com/service/search?q="+encodeURIComponent(game+" DODI")+"&size=10";
  const response=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",
    cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])});
  if(!response.ok || !/^application\/json\b/i.test(response.headers.get("content-type")||"")){
    await response.body?.cancel();
    return;
  }
  const rows=JSON.parse(await readLimited(response.body,96000)).torrents;
  if(!Array.isArray(rows) || rows.length>=10)return;
  const matches=new Map(),seen=new Map();
  for(const row of rows){
    if(typeof row?.name!=="string" || typeof row.infohash!=="string" ||
       !/^[a-f0-9]{40}$/i.test(row.infohash) || /^0+$/.test(row.infohash))continue;
    const name=row.name.normalize("NFC");
    if(exact?name.toLowerCase()!==exact.normalize("NFC").toLowerCase():
       !/^.{2,120}\s+\[DODI Repack\]$/i.test(name) ||
       /[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name) ||
       !dodiNameMatches(data.title,name))continue;
    if(data.meta.selection?.audioOnly && !audioRelease(data.title,name))continue;
    const hash=row.infohash.toLowerCase();
    const previous=seen.get(hash);
    if(previous && (previous.size_bytes!==row.size_bytes || previous.name!==row.name))return;
    seen.set(hash,row);
    if(!fits(data.meta,row.size_bytes))continue;
    matches.set(hash,{name,catalogBytes:row.size_bytes});
  }
  if(matches.size!==1)return;
  const [[infoHash,{name,catalogBytes}]]=matches;
  const direct=externalLink("magnet:?xt=urn:btih:"+infoHash+"&dn="+encodeURIComponent(name),true);
  if(!direct)return;
  return {name:name+".torrent",page:direct,id:direct,direct,infoHash,catalogBytes,
    selection:data.meta.selection,external:true,torrent:true,alternates:[],type:"Jeu",state:"ready"};
}
