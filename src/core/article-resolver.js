import {dodiNameMatches,shareSearch} from "./release.js";
import {catalogMagnet} from "./catalog.js";
import {isCountdown,zovoSession} from "./zovo.js";
import {parseMarkup} from "./markup.js";
import {readLimited} from "./privatebin.js";
import {externalLink,onlineDirectory} from "./sources.js";
import {requestLocation} from "./redirect.js";
import {gaps} from "./links.js";
import {msg,problem} from "./i18n.js";

const indexOrigin="https://uploads.online-fix.me:2053";
const maxPage=800000;
const unsafe=/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]|\.(?:exe|scr|msi|bat|cmd|ps1|js|lnk|vbs|hta|dll)\./i;
const auxiliary=/(?:^|[ ._-])(?:fix|crack|trainer|patch|update|hotfix|repair|soundtrack)(?:[ ._-]|$)/i;
const compact=text=>text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu,"");
const options=signal=>({signal:AbortSignal.any([signal,AbortSignal.timeout(11000)]),
  cache:"no-store",credentials:"omit",redirect:"manual",referrerPolicy:"no-referrer"});

function itemFrom(raw){
  try{
    const url=new URL(raw);
    const magnet=url.protocol==="magnet:";
    const torrent=magnet || /\.torrent$/i.test(url.pathname);
    const direct=externalLink(url.href,torrent);
    if(!direct)return;
    const name=magnet?"Source.torrent":decodeURIComponent(url.pathname.split("/").pop());
    if(!name || name!==name.trim() || name.length>190 || unsafe.test(name) || auxiliary.test(name))return;
    return {name,page:direct,id:direct,direct,external:true,torrent,alternates:[],type:"Jeu",state:"ready"};
  }catch{}
}

async function readPage(response){
  if(!response.ok || !/^text\/html\b/i.test(response.headers.get("content-type") || "") ||
    Number(response.headers.get("content-length"))>maxPage){
    await response.body?.cancel();
    return;
  }
  const root=parseMarkup(await readLimited(response.body,maxPage));
  for(const node of root.querySelectorAll("[style]")){
    if(/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0)\s*(?:!important)?\s*(?:;|$)/i.test(node.getAttribute("style")))node.remove();
  }
  root.querySelectorAll("script,style,iframe,template,noscript,aside,nav,footer a,.ad,.advertisement,[hidden],[aria-hidden=true],a[rel~=sponsored]").forEach(e=>e.remove());
  if(!root.querySelector("input[type=password],.cf-turnstile,.g-recaptcha,.h-captcha,[name*=captcha],[data-sitekey]") &&
     !/^(?:just a moment|attention required)/i.test(root.querySelector("title")?.textContent?.trim() || ""))return root;
}

function onlineRelease(files,expected){
  if(!expected)return files;
  const version=file=>{
    const match=file.name.match(/(?:^|[ ._-])(build|v)[ ._-]?(\d+(?:\.\d+)*(?:\.[\da-f]{7,40})?)(?=[ _-]|\.torrent$)/i);
    return match && (match[1].toLowerCase()==="build"?"Build ":"v")+match[2].toLowerCase();
  };
  // Prefer a named exact version over an unversioned link. If the host
  // lists only conflicting releases, never substitute a newer build.
  const tagged=files.filter(version);
  if(tagged.length)return tagged.filter(file=>version(file)===expected);
  // A revision such as 0.10.0.8.10.dd411cfd distinguishes builds with the
  // same numeric prefix. An untagged filename can't confirm that revision.
  const revision=expected.split(".").at(-1);
  if(expected.includes(".") && /[a-f]/i.test(revision))return [];
  return files.length===1?files:[];
}

async function onlineTorrent(url,signal,expected){
  if(url.origin!==indexOrigin || onlineDirectory(url)!=="Torrent")return;
  if(!url.pathname.endsWith("/"))url.pathname+="/";
  const base=decodeURIComponent(url.pathname);
  const folder=compact(base.split("/")[2]);
  if(!folder)return;
  const root=await readPage(await fetch(url,options(signal)));
  if(!root)return;
  // Only real children of this game's torrent directory qualify. Parent,
  // patch, ad and sibling links must never become transfer candidates.
  const candidates=[];
  for(const a of root.querySelectorAll("a[href]")){
    try{
      const child=new URL(a.getAttribute("href"),url);
      if(child.origin!==indexOrigin || decodeURIComponent(child.pathname).split("/").slice(0,-1).join("/")+"/"!==base)continue;
      const file=itemFrom(child.href);
      if(!file?.torrent)continue;
      const stem=compact(file.name.slice(0,-8));
      if(!stem.startsWith(folder) || !/^(?:$|ofme|v\d|build\d|steam|onlinefix)/.test(stem.slice(folder.length)))continue;
      candidates.push(file);
    }catch{}
  }
  return onlineRelease(candidates,expected).sort((a,b)=>Number(/-OFME\.torrent$/i.test(b.name))-Number(/-OFME\.torrent$/i.test(a.name)) ||
    b.name.localeCompare(a.name,"en",{numeric:true}))[0];
}

function shortPage(url){
  return url.origin==="https://zovo.to" && !url.username && !url.password &&
    url.href.length<1024 && /^\/[\w-]{1,120}\/?$/.test(url.pathname);
}

// A verified host page is useful to the user even when its free-download
// flow requires a login or CAPTCHA. Never guess file URLs.
function hostPage(url){
  if(url.protocol!=="https:" || url.username || url.password || url.port || url.hash || url.search)return;
  if(url.hostname==="www.swiftuploads.com" && /^\/[a-z0-9]{12}\/file\/?$/i.test(url.pathname))return "SwiftUploads";
  if(url.hostname==="www.up-4ever.net" && /^\/[a-z0-9]{12}\/?$/i.test(url.pathname))return "Up-4ever";
  if(url.hostname==="www.filecrypt.cc" && /^\/Container\/[a-z0-9]{6,30}\.html$/i.test(url.pathname))return "FileCrypt";
}

function uniqueTorrent(hrefs){
  const choices=new Map();
  for(const href of hrefs){
    const file=itemFrom(href);
    if(file?.torrent)choices.set(file.direct,file);
  }
  if(choices.size===1)return [...choices.values()][0];
}

function pageTorrents(root,url){
  const hrefs=[];
  for(const anchor of root.querySelectorAll("a[href]")){
    if(anchor.closest("[rel~=sponsored],.ads,[role=banner]"))continue;
    if(!anchor.hasAttribute("download") && !/download|torrent|magnet/i.test(anchor.textContent))continue;
    try{
      const href=new URL(anchor.getAttribute("href"),url).href;
      if(itemFrom(href)?.torrent)hrefs.push(href);
    }catch{}
  }
  return hrefs;
}

// Run in the isolated world of the exact host page. Only visible torrent
// URLs are returned. Never read cookies or form values from a signed-in tab.
export function exposedTorrents(expected,wait){
  function scan(){
    if(location.href!==expected || window!==top || document.querySelector(
      'input[type=password],.cf-turnstile,.g-recaptcha,.h-captcha,[name*=captcha],[data-sitekey]'))return [];
    const hrefs=new Set();
    for(const a of document.querySelectorAll("a[href]")){
      if(a.closest('aside,nav,footer,.ad,.ads,.advertisement,[hidden],[aria-hidden=true],[role=banner],[rel~=sponsored]') ||
        !a.getClientRects().length || !a.checkVisibility({visibilityProperty:true,opacityProperty:true}) ||
        !(a.hasAttribute("download") || /download|torrent|magnet/i.test(a.textContent)))continue;
      if(a.href.length<=8192 && (a.protocol==="magnet:" || (a.protocol==="https:" && /\.torrent$/i.test(a.pathname))))hrefs.add(a.href);
      if(hrefs.size>20)return [];
    }
    return [...hrefs];
  }
  const initial=scan();
  if(!wait || initial.length)return initial;
  return new Promise(resolve=>{
    let pending;
    function finish(hrefs){
      clearTimeout(timer);
      clearTimeout(pending);
      observer.disconnect();
      resolve(hrefs);
    }
    const observer=new MutationObserver(()=>{
      if(pending)return;
      pending=setTimeout(()=>{
        pending=null;
        const hrefs=scan();
        if(hrefs.length || location.href!==expected)finish(hrefs);
      },350);
    });
    const timer=setTimeout(()=>finish([]),90000);
    observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
      attributeFilter:["href","hidden","style","class","aria-hidden"]});
  });
}

export function knownHost(link){
  try{
    return !!link.host && hostPage(new URL(link.url))===link.host && shortPage(new URL(link.intermediate));
  }catch{return false;}
}

export async function fromHostTab(link,tab,wait=false){
  if(!knownHost(link) || tab?.status!=="complete" || tab.url!==link.url || tab.discarded || tab.pendingUrl)return;
  const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:exposedTorrents,args:[link.url,wait]});
  if(Array.isArray(result?.result))return uniqueTorrent(result.result);
}

async function openHost(link){
  if(!globalThis.chrome?.tabs?.query)return;
  const tabs=await chrome.tabs.query({url:new URL(link.url).origin+"/*"});
  for(const tab of tabs){
    const file=await fromHostTab(link,tab).catch(()=>null);
    if(file)return file;
  }
}

// Only the initial public free-file choice for the same host and file ID
// is eligible. Never replay arbitrary fields, payment or verification forms.
function freeChoice(root,url,offered){
  const forms=root.querySelectorAll("form");
  if(forms.length!==1)return;
  const form=forms[0];
  const value=key=>form.querySelector('input[name="'+key+'"]')?.getAttribute("value") || "";
  const free=form.querySelector('button[type="submit"][name="method_free"]');
  if(!free || free.getAttribute("value")!=="Free Download" || free.hasAttribute("disabled") ||
     free.hasAttribute("formaction") || form.getAttribute("method")?.toLowerCase()!=="post" ||
     form.getAttribute("action") || value("op")!=="download1" || value("usr_login") || value("referer") ||
     value("id")!==url.pathname.slice(1) || value("fname")!==offered ||
     form.querySelector('input:not([type="hidden"]),textarea,select'))return;
  return new URLSearchParams({op:"download1",usr_login:"",id:value("id"),fname:offered,
    referer:"",method_free:"Free Download"});
}

async function landing(url,link,signal,auto){
  const host=hostPage(url);
  if(!host)return;
  link.intermediate??=link.url;
  link.url=url.href;
  link.host=host;
  const file=await openHost(link).catch(()=>null);
  if(file)return file;
  const root=await readPage(await fetch(url,options(signal)));
  if(!root){link.restricted=true;return;}
  const hrefs=pageTorrents(root,url);
  if(hrefs.length)return uniqueTorrent(hrefs);
  const offered=root.querySelector('form input[name="fname"]')?.getAttribute("value");
  if(!offered || offered.length>190 || unsafe.test(offered) || !/\.torrent$/i.test(offered) || auxiliary.test(offered))return;
  link.fileName=offered;
  if(!auto || host!=="Up-4ever" || link.kind!=="Torrent")return;
  const body=freeChoice(root,url,offered);
  if(!body)return;
  const opts={...options(signal),method:"POST",body};
  const {response,location}=globalThis.chrome?.webRequest?.onHeadersReceived
    ? await requestLocation(url.href,opts) : {response:await fetch(url.href,opts)};
  const redirect=location || ([301,302,303].includes(response.status) && response.headers.get("location"));
  if(redirect){
    await response.body?.cancel();
    return uniqueTorrent([new URL(redirect,url).href]);
  }
  const next=await readPage(response);
  if(!next){link.restricted=true;return;}
  return uniqueTorrent(pageTorrents(next,url));
}

async function dodiDestination(start,signal,session,link,onWait,auto){
  let url=start;
  const seen=new Set();
  for(let hop=0;hop<4 && shortPage(url) && !seen.has(url.href);hop++){
    url.hash="";
    seen.add(url.href);
    const opts=options(signal);
    // A worker observes only the Location of its own request. Tests and
    // non-Chromium fetch implementations can read a manual redirect directly.
    const {response,location}=globalThis.chrome?.webRequest?.onHeadersReceived
      ? await requestLocation(url.href,opts) : {response:await fetch(url.href,opts)};
    const redirect=location || ([301,302,303,307,308].includes(response.status) && response.headers.get("location"));
    if(redirect){
      await response.body?.cancel();
      url=new URL(redirect,url);
      const item=itemFrom(url.href);
      if(item && (link.kind!=="Torrent" || item.torrent))return item;
      if(hostPage(url))return landing(url,link,signal,auto);
      continue;
    }
    const root=await readPage(response);
    if(!root)return;
    if(isCountdown(root)){
      const shared=root.querySelector("main h1")?.textContent?.trim();
      if(auto && link.kind==="Torrent" && shared && shared.length<=350)link.sharedTitle=shared;
      onWait();
      const target=await session.resolve(url,signal);
      if(!target)return;
      const item=itemFrom(target.href);
      return item && (link.kind!=="Torrent" || item.torrent)?item:landing(target,link,signal,auto);
    }
    const targets=new Set();
    for(const a of root.querySelectorAll("a[href]")){
      if(!/^(?:get link|continue|go to link|download(?: torrent)?|torrent)$/i.test(a.textContent.trim()) &&
         !a.hasAttribute("download"))continue;
      try{
        const next=new URL(a.getAttribute("href"),url);
        if(shortPage(next) || hostPage(next) || itemFrom(next.href))targets.add(next.href);
      }catch{}
    }
    // Do not select from ambiguous links or press a page button.
    if(targets.size!==1)return;
    url=new URL([...targets][0]);
    const item=itemFrom(url.href);
    if(item && (link.kind!=="Torrent" || item.torrent))return item;
    if(hostPage(url))return landing(url,link,signal,auto);
  }
}

// Refuse unresolved alternatives even if one result appears first on the page.
// Bare magnets have no reliable title until the manager checks the metadata.
function checkDodiSources(data,items){
  if(data.meta?.versionConflict)throw problem("releaseMismatch");
  const hashes=new Set(),digests=new Set(),files=new Set();
  for(const item of items){
    const url=new URL(item.direct);
    const magnet=url.protocol==="magnet:";
    const raw=magnet?url.searchParams.get("dn"):item.name?.replace(/\.torrent$/i,"");
    const name=url.hostname==="filekeeper.net"?raw?.replaceAll("_"," "):raw;
    if(name && /\[DODI\s+Repack/i.test(name) && !dodiNameMatches(data.title || "",name))
      throw problem("releaseMismatch");
    if(magnet)hashes.add(url.searchParams.get("xt")?.split(":").at(-1)?.toLowerCase());
    else files.add(item.name?.toLowerCase());
    if(item.infoHash)hashes.add(item.infoHash.toLowerCase());
    if(item.sha256)digests.add(item.sha256.toLowerCase());
  }
  if(hashes.size>1 || files.size>1 || digests.size>1)throw problem("releaseMismatch");
}

export async function resolveArticle(data,source,signal,status,session=zovoSession(),auto=false,resolveOnline){
  if(!["online-fix.me","dodi-repacks.site"].includes(source.hostname))return;
  const online=source.hostname==="online-fix.me";
  const archives=data.items.filter(i=>!i.torrent && !auxiliary.test(i.name));
  // Prefer one torrent for DODI auto-start. Keep a complete direct set
  // available if every torrent host fails or requires verification.
  const available=data.items.filter(i=>i.torrent && !auxiliary.test(i.name));
  const torrents=online?onlineRelease(available,data.meta?.onlineVersion):available;
  if(online && auto && (data.meta?.versionConflict || (available.length && !torrents.length)))
    throw problem("releaseMismatch");
  const complete=archives.length && !gaps(archives).length && !data.listFailure && archives.every(i=>i.direct);
  const preferTorrent=auto && !online && (torrents.length || data.reviewLinks.some(l=>l.kind==="Torrent"));
  if(complete && !preferTorrent){
    data.items=archives;
    data.reviewLinks=[];
    return;
  }
  if(auto && !online && torrents.length)checkDodiSources(data,torrents);
  const files=torrents.filter(i=>!i.direct.startsWith("magnet:"));
  let chosen=files.find(i=>i.infoHash || i.sha256) || files[0] || torrents[0];
  if(!chosen && data.reviewLinks.length){
    status(msg("findingSource"));
    const searched=new Set();
    const shares=online?data.reviewLinks.filter(l=>l.kind==="Torrent" && l.onlineShare):[];
    const budget=AbortSignal.any([signal,AbortSignal.timeout(online?26000:115000)]);
    const links=data.reviewLinks.filter(link=>online ? link.kind==="Torrent" && !link.onlineShare : (knownHost(link) || shortPage(new URL(link.url))))
      .sort((a,b)=>Number(b.kind==="Torrent")-Number(a.kind==="Torrent")).slice(0,5);
    try{
      for(const [i,link] of links.entries()){
        signal.throwIfAborted();
        if(budget.aborted || session.closed)break;
        try{
          const url=new URL(link.url);
          if(!online && knownHost(link)){
            delete link.restricted;
            chosen=await landing(url,link,budget,auto);
          }else chosen=online?await onlineTorrent(url,budget,data.meta?.onlineVersion):
            await dodiDestination(url,budget,session,link,()=>status(msg("zovoWait",i+1,links.length)),auto);
        }catch{signal.throwIfAborted();}
        if(!chosen && auto && !online && knownHost(link) && link.fileName && !searched.has(link.fileName)){
          searched.add(link.fileName);
          try{
            status(msg("catalogSearch"));
            chosen=await catalogMagnet(data,link,budget);
          }catch{signal.throwIfAborted();}
        }
        if(chosen)break;
      }
      if(!chosen && shares.length){
        if(shares.length!==1)throw problem("releaseMismatch");
        if(!resolveOnline)throw problem("torrentOnly");
        signal.throwIfAborted();
        status(msg("onlineShare"));
        const result=await resolveOnline({article:source.href,link:shares[0].url,title:data.title,
          version:data.meta?.onlineVersion},signal);
        signal.throwIfAborted();
        if(!result || !/^[a-f0-9]{40}$/i.test(result.infoHash) ||
           !Number.isSafeInteger(result.bytes) || result.bytes<1 ||
           typeof result.name!=="string" || unsafe.test(result.name) ||
           !/^.{3,170}_Torrent\.torrent$/i.test(result.name))throw problem("onlineFailed");
        const direct=externalLink("magnet:?xt=urn:btih:"+result.infoHash+
          "&dn="+encodeURIComponent(result.name.slice(0,-8)),true);
        if(!direct)throw problem("onlineFailed");
        chosen={name:result.name,page:direct,id:direct,direct,infoHash:result.infoHash,onlineShare:true,
          torrent:true,external:true,alternates:[],state:"ready",type:"Jeu"};
      }
      if(!chosen && auto && !online && !budget.aborted && !session.closed &&
         !links.some(l=>l.fileName)){
        const shares=links.filter(l=>l.kind==="Torrent" && l.sharedTitle);
        if(shares.length && shares.every(l=>shareSearch(data,l.sharedTitle))){
          const share=shares[0];
          status(msg("catalogSearch"));
          try{chosen=await catalogMagnet(data,share,budget);}catch{signal.throwIfAborted();}
        }
      }
    }finally{await session.dispose();}
  }
  signal.throwIfAborted();
  if(chosen){
    if(auto && !online && chosen.torrent)checkDodiSources(data,[chosen]);
    data.items=[chosen];
    data.reviewLinks=[];
    data.warnings=data.warnings.filter(w=>!["reviewOnly","gaps"].includes(w.key));
  }else if(complete){
    data.items=archives;
    data.reviewLinks=[];
  }else if(!archives.length){
    const resolved=data.reviewLinks.filter(link=>link.host);
    if(!resolved.length)throw problem("sourceUnavailable");
    data.warnings=data.warnings.filter(w=>w.key!=="reviewOnly");
    data.warnings.push(msg("hostsOnly",resolved.length));
  }
}
