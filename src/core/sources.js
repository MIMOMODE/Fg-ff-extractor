export const sites=["fitgirl-repacks.site","dodi-repacks.site","online-fix.me"];
export const gameURL=url=>sites.includes(url.hostname);
export function articleURL(url){
  const path=url.pathname;
  if(url.hostname==="dodi-repacks.site" && /^\/[a-z\d_-]+\/?$/i.test(path) &&
     !/^\/(?:feed|category|tag|author|wp-.+|page|contact|repacks-list)\/?$/i.test(path)){
    if(!path.endsWith("/")) url.pathname+="/";
  }else if(url.hostname!=="online-fix.me" || !/^\/(?:games\/)?(?:[\w%-]+\/){0,3}\d+-[\w%-]+\.html$/i.test(path)) return false;
  url.search=url.hash="";
  return true;
}

export function externalLink(raw,torrent=false){
  try{
    const u=new URL(raw);
    if(raw.length>8192 || u.username || u.password) return;
    if(u.port){
      if(torrent && u.origin==="https://uploads.online-fix.me:2053" && !u.search && !u.hash &&
         /^\/torrents\/[^/]+\/[^/]+\.torrent$/i.test(u.pathname) &&
         !/[\\\u0000-\u001f]/.test(decodeURIComponent(u.pathname)) && !/%2f/i.test(u.pathname))return u.href;
      return;
    }
    if(torrent && u.protocol==="magnet:" && /^urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(u.searchParams.get("xt"))){
      const clean=new URL("magnet:?");
      clean.searchParams.set("xt",u.searchParams.get("xt"));
      const name=u.searchParams.get("dn");
      if(name) clean.searchParams.set("dn",name.slice(0,160));
      for(const tr of u.searchParams.getAll("tr").slice(0,16)) if(/^(https?|udp):\/\//i.test(tr))clean.searchParams.append("tr",tr);
      return clean.href.replace("urn%3Abtih%3A","urn:btih:");
    }
    if(u.protocol!=="https:" || !u.hostname.includes(".") || /(?:^|\.)localhost$|^\d+\./.test(u.hostname)) return;
    if(torrent && /\.torrent$/i.test(u.pathname)) return u.href;
    if(!/^(?:(?:[a-z0-9-]+\.)*online-fix\.me|(?:[a-z0-9-]+\.)*dodi-repacks\.site|fitgirl-repacks\.site)$/.test(u.hostname)) return;
    if(torrent && /\/(?:engine\/download\.php|download\/torrent\/)/i.test(u.pathname))return u.href;
    if(!torrent && /\.(zip|rar|7z|bin|iso|\d{3})$/i.test(u.pathname))return u.href;
  }catch{}
}

// A directory is a source for discovery, never a downloadable payload.
export function onlineDirectory(url){
  if(url.port!=="2053" || url.protocol!=="https:" || url.username || url.password ||
      url.search || url.hash || url.href.length>1024) return;
  const parts=url.pathname.slice(1).replace(/\/$/,"").split("/");
  let kind;
  if(url.hostname==="uploads.online-fix.me" && parts.length===2){
    kind=parts[0]==="uploads"?"Fix":parts[0]==="torrents"?"Torrent":undefined;
  }else if(parts.length===1){
    if(url.hostname==="drive.online-fix.me")kind="Drive";
    if(url.hostname==="hosters.online-fix.me")kind="Hosters";
  }
  if(!kind)return;
  let folder;
  try{folder=decodeURIComponent(parts.at(-1));}catch{return;}
  if(!folder.trim() || /[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(folder) ||
      /\.(?:exe|msi|lnk|scr|zip|torrent|bat|cmd|ps1|js)$/i.test(folder))return;
  return kind;
}

// Examine only links in the post. Never interpret ads, scripts or a filename
// advertised in the label as a direct file URL.
export function articleDownloads(root,source){
  const links=new Map(),review=new Map();
  for(const a of root.querySelectorAll("a[href]")){
    if(a.closest("aside,nav,footer,.ad,.advertisement,.comments-area,[hidden],[aria-hidden=true],a[rel~=sponsored]"))continue;
    let url,name;
    try{
      url=new URL(a.getAttribute("href"),source);
      name=decodeURIComponent(url.pathname.split("/").pop());
    }catch{continue;}
    const row=source.hostname==="dodi-repacks.site"?a.closest("p,li"):null;
    const label=(a.textContent+" "+((row || a.closest("p,li,strong"))?.textContent || "")).slice(0,500);
    const torrent=/\.torrent$/i.test(name) || url.protocol==="magnet:" ||
      /torrent|торрент/i.test(label) && /\/(?:engine\/download\.php|download\/torrent\/)/i.test(url.pathname);
    const direct=externalLink(url.href,torrent);
    if(!direct){
      if(source.hostname==="online-fix.me" && review.size<16 && /download|скачать|torrent|торрент/i.test(label)){
        // Only the torrent button itself qualifies. Other buttons sharing a
        // paragraph can point to a launcher, store page or unrelated client.
        const text=a.textContent.trim().replace(/\s+/g," ");
        if(url.origin===source.origin && !url.username && !url.password && !url.search && !url.hash &&
           /^\/ext\/[a-z0-9_-]{16,512}={0,2}$/i.test(url.pathname) &&
           /^(?:(?:download|скачать)\s+)?(?:torrent|торрент)$/i.test(text))
          review.set(url.href,{url:url.href,kind:"Torrent",onlineShare:true});
        const kind=onlineDirectory(url);
        if(kind)review.set(url.href,{url:url.href,kind});
      }
      if(url.protocol==="https:" && !url.username && !url.password && !url.port &&
          /^(?:zovo\.to|datanodes\.to|filekeeper\.net|(?:www\.)?mediafire\.com|gofile\.io|qiwi\.gg)$/.test(url.hostname) &&
          /torrent|filekeeper|datanodes|торрент|download|скачать/i.test(label) && review.size<16)
        review.set(url.href,{url:url.href,kind:/torrent|торрент/i.test(label)?"Torrent":url.hostname});
      continue;
    }
    if(torrent && !/\.torrent$/i.test(name)) name="Source-"+(links.size+1)+".torrent";
    if(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name) || name.length>190 ||
      /\.(?:exe|cmd|scr|lnk|vbs|msi|bat|ps1|js)\./i.test(name))continue;
    const key=torrent?direct:name.toLowerCase();
    if(links.has(key)){
      const item=links.get(key);
      if(!torrent && direct!==item.direct && item.alternates.length<7) item.alternates.push(direct);
      continue;
    }
    const sha=a.getAttribute("data-sha256"),hash=a.getAttribute("data-infohash");
    links.set(key,{name,id:direct,page:direct,direct,torrent,external:true,state:"ready",type:"Jeu",alternates:[],
      sha256:/^[a-f0-9]{64}$/i.test(sha)?sha:undefined,
      infoHash:/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash)?hash:undefined});
  }
  return {files:[...links.values()],reviewLinks:[...review.values()]};
}
