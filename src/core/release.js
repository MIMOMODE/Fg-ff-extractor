// Keep sequels, years and subtitles. Only known packaging annotations
// and a trailing edition label may be absent from a host filename.
const editions=/ (?:complete|limited|deluxe|gold|ultimate|premium|supporter|season pass|standard|collectors|definitive) edition$/u;
const metadata=/\s*[\[(]\s*(?:\+\s*update\s+)?(?:v(?:er(?:sion)?)?\.?\s*\d|build\s*#?\d|update\s*\d|multi\s*\d|all dlcs?|dlcs?\b|from\s*\d|fast install|bonus content)[^\])]*[\])]/gi;
const group=/\s*[-–—]?\s*\[DODI\s+Repack(?:\s*,[^\]]*)?\]\s*(?:[-–—]\s*DODI Repacks)?$/i;
const normalized=s=>s.replace(/[™®©]/g,"").normalize("NFKC").toLowerCase()
  .replace(/[’'‘]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const base=s=>normalized(s.replace(group,"").replace(metadata," "));
const versionKey=s=>s.toLowerCase().replace(/(?:^v(?:er(?:sion)?)?\.?|[\s#])/gi,"").replace(/(?:\.0)+$/,"");
const versionOf=s=>s.match(/\b(?:v(?:er(?:sion)?)?\.?\s*(?:\d+(?:\.\d+){1,6}(?:\.?(?:hf|hotfix)\d+)?|\d{6,})|build\s*#?\d{3,}|update\s*\d+(?:\.\d+)*)\b/i)?.[0];
const family=s=>s.match(/^(?:build|update)/i)?.[0].toLowerCase() || "version";

// Some selective repacks describe supported audio rather than publishing a
// file manifest. This bounds the allowed voices, not a promise of every pack.
function audioPacks(text){
  if(!/selective download feature\s*:[^\n]{0,170}(?:language|voice)/i.test(text))return;
  const audio=text.match(/\baudio\s*:\s*([^\n]{1,450})\s+selective download feature/i)?.[1];
  if(!audio)return;
  const aliases=new Map([["spanish (latin america)","mexican"],["portuguese-brazil","brazilian"]]);
  const packs=audio.toLowerCase().split(",").map(s=>s.trim()).map(s=>aliases.get(s) || s);
  if(packs.some(s=>!/^[a-z]{3,25}$/.test(s)))return;
  return packs.map(s=>s+".doi");
}

export function releaseDetails(text,title,updates=[]){
  const info={};
  const heading=versionOf(title);
  const bodies=text.matchAll(/game\s*version\s*:\s*((?:build\s*#?|update\s*|v\s*)?\d+(?:\.\d+){0,6}(?:\.?(?:hf|hotfix)\d+)?)/gi);
  const versions=new Map();
  if(heading)versions.set(family(heading),versionKey(heading));
  for(const [,body] of bodies){
    const kind=family(body),key=versionKey(body);
    if(versions.has(kind) && versions.get(kind)!==key)info.versionConflict=true;
    versions.set(kind,key);
  }
  // A separately linked patch is not part of the base torrent.
  const linkedUpdate=heading && /^v\d/i.test(heading) &&
    updates.some(label=>versionOf(label)?.toLowerCase()===heading.toLowerCase());
  if(linkedUpdate && !/game\s*version\s*:/i.test(text)){
    // Some pages advertise a dated AiO update and never state the base build.
    // Keep the original title for share matching without claiming that update.
    info.articleTitle=title;
    info.separateUpdate=heading;
  }
  if(info.versionConflict && linkedUpdate){
    const bodyVersions=[...text.matchAll(/game\s*version\s*:\s*(v\d+(?:\.\d+)+)\b/gi)];
    if(bodyVersions.length===1 && [...text.matchAll(/game\s*version\s*:/gi)].length===1){
      delete info.versionConflict;
      info.articleTitle=title;
      info.baseVersion=bodyVersions[0][1];
      info.separateUpdate=heading;
    }
  }
  const sizes=[...text.matchAll(/repack\s+size\s*[:：]\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*([GM])i?B(?!\s*[-–—/]\s*\d)/gi)];
  // From/minimum sizes do not describe the complete torrent. Conflicting
  // figures (for example, two separate releases on one page) are ambiguous.
  const minimum=text.match(/repack\s+size\s*[:：]\s*from\s+(\d{1,4}(?:[.,]\d{1,3})?)\s*Gi?B\b/i);
  if(minimum && [...text.matchAll(/repack\s+size\s*[:：]/gi)].length!==1)return info;
  if(minimum){
    const section=text.split(/list of selective (?:items|files)\s*:?\s*/i)[1]?.split(/downloads?\b/i)[0];
    const maximum=text.match(/final\s+size\s*:\s*(?:up to\s+)?(\d{1,4}(?:[.,]\d+)?)\s*Gi?B\b/i);
    if(!maximum || section?.length>1500)return info;
    const files=section?[...section.matchAll(/(?:Ultra Textures|[a-z]{3,25})\.doi/gi)].map(m=>m[0].toLowerCase()):audioPacks(text);
    if(!files)return info;
    const minimumBytes=Math.round(Number(minimum[1].replace(",","."))*2**30);
    const maximumBytes=Math.round(Number(maximum[1].replace(",","."))*2**30);
    if(files.length>=2 && files.length<=32 && new Set(files).size===files.length &&
       (!section || files.length===section.match(/\.doi/gi)?.length) && files.includes("english.doi") &&
       minimumBytes>0 && minimumBytes<maximumBytes)
      info.selection={minimumBytes,maximumBytes,files,...(!section && {audioOnly:true})};
    return info;
  }
  if(!sizes.length)return info;
  const values=sizes.map(([,n,unit])=>Number(n.replace(",","."))/(unit.toUpperCase()==="M"?1024:1));
  if(!values.every(v=>v>0 && v===values[0]))return info;
  info.repackGiB=values[0];
  const digits=sizes[0][1].split(/[.,]/)[1]?.length || 0;
  const scale=sizes[0][2].toUpperCase()==="M"?1024:1;
  info.repackTolerance=Math.min(0.055,10**(-digits))/scale;
  // One-decimal figures can be truncated instead of rounded.
  if(digits===1 && scale===1)info.truncatedGiB=0.1;
  return info;
}

export function dodiNameMatches(title,name){
  const article=base(title.replace(/^\s*#?\d{1,6}\s*[-–—]\s*/,""));
  const file=base(name);
  if(!article || file.length<2)return false;
  const a=versionOf(title),b=versionOf(name);
  if(b && (!a || family(a)!==family(b) || versionKey(a)!==versionKey(b)))return false;
  return file===article || file===article.replace(editions,"");
}

export function catalogTitle(data,link){
  const title=data.title || "";
  if(link.kind!=="Torrent" || !link.fileName || !link.host ||
      !(group.test(title) || /^\s*#?\d{1,6}\s*[-–—]/.test(title)) ||
      data.meta?.versionConflict || !(data.meta?.repackGiB>0 || data.meta?.selection))return;
  const file=link.fileName.match(/^(.{2,120}?)\s*(?:[-–—]\s*|\s+)\[DODI\s+Repack\]\.torrent$/i);
  if(!file || /[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(file[1]) ||
     !dodiNameMatches(title,file[1]))return;
  return file[1].replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

// The share page must corroborate the numbered article. It never supplies
// a magnet or a trusted hash. The catalog and native checks still apply.
export function shareSearch(data,shared){
  const {title,meta}=data;
  const original=meta?.articleTitle || title;
  const id=/^\s*#?(\d{1,6})\s*[-–—]\s*/;
  if(!id.test(original) || !group.test(original) || meta?.versionConflict ||
     !(meta?.repackGiB>0 || meta?.selection) || !shared || shared.length>350 ||
     original.match(id)[1]!==shared.match(id)?.[1])return;
  // Some share pages truncate their heading inside the final DODI label.
  const clean=shared.replace(/\s*[-–—]?\s*\[DODI?(?:\s+Repa?c?k?)?$/i,"");
  if(base(original)!==base(clean))return;
  if(versionKey(versionOf(original)||"")!==versionKey(versionOf(clean)||"") &&
     !(meta.separateUpdate && /\(\+\s*update\s+v\d/i.test(original) &&
       /\(\+\s*update\s+v\d/i.test(clean)))return;
  const key=base(title.replace(id,"")).replace(editions,"");
  return key.length>=3 && key.length<=120?key:undefined;
}

export function baseTitle(title,meta){
  if(!meta.separateUpdate)return title;
  const base=title.replace(/\(\+\s*update\s+/i,"(");
  if(meta.baseVersion)return base.replace(meta.separateUpdate,meta.baseVersion);
  return base.replace(meta.separateUpdate,"").replace(/\(\s*\+\s*/,"(")
    .replace(/\s*\(\s*\)/,"").replace(/\s{2,}/g," ").trim();
}
