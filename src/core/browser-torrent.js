import {autoTorrents} from "./preferences.js";
import {knownHost} from "./article-resolver.js";
import {articleURL} from "./sources.js";

const windowMs=15*60*1000;

export function fileHost(link){
  return !!link && link.kind==="Torrent" && knownHost(link) &&
    typeof link.fileName==="string" && link.fileName.length<=190 &&
    /^[^\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]+\.torrent$/i.test(link.fileName);
}

// Derive everything except file size and timestamps from the pending job.
// Do not send a browser path, a personal URL, cookies or download history.
export function attachmentBatch(job,source,record,now=Date.now()){
  const watch=job?.watchTorrent;
  if(!watch || !fileHost(source) || watch.url!==source.url || !job.reviewLinks?.includes(source) ||
    !autoTorrents(job.settings) || job.submitted || job.restored || job.review ||
    job.items.length || job.phase!=="partialJob" || !record || record.state!=="complete" ||
    !record.exists || record.incognito || record.byExtensionId || record.error ||
    !["safe","deepScannedSafe"].includes(record.danger) ||
    !Number.isSafeInteger(record.fileSize) || record.fileSize<1 || record.fileSize>8*1024*1024 ||
    record.bytesReceived!==record.fileSize || !record.filename?.replaceAll("/","\\").endsWith("\\Downloads\\"+source.fileName))return;
  const start=Date.parse(record.startTime),end=Date.parse(record.endTime);
  if(!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(watch.at) ||
     start<watch.at || end<start || end>now+1000 || now-watch.at>windowMs)return;
  try{
    const article=new URL(job.url);
    if(article.hostname!=="dodi-repacks.site" || article.protocol!=="https:" || article.username ||
      article.password || article.port || !articleURL(article))return;
    const page=new URL(source.url);
    for(const raw of [record.url,record.finalUrl]){
      const u=new URL(raw);
      if(u.protocol!=="https:" || u.port || u.username || u.password || !u.hostname.includes(".") ||
        /(^|\.)localhost$|^\d+\./i.test(u.hostname))return;
    }
    const sameSite=new URL(record.url).origin===page.origin;
    if(record.url!==source.url && record.referrer!==source.url &&
      !(record.referrer===page.origin+"/" && sameSite))return;
    return {type:"addBrowserTorrent",batch:watch.batch,title:job.title,article:article.href,
      name:source.fileName,size:record.fileSize,finished:end,notify:job.settings.notifyStart};
  }catch{return;}
}

export async function completedAttachment(job,source,id){
  if(!fileHost(source) || !Number.isSafeInteger(id))return;
  const escaped=source.fileName.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&");
  const [record]=await chrome.downloads.search({id,state:"complete",exists:true,
    startedAfter:new Date(job.watchTorrent.at-1).toISOString(),filenameRegex:"(^|[\\\\/])"+escaped+"$",limit:1});
  return attachmentBatch(job,source,record);
}
