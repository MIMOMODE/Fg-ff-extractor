export function isCountdown(root){
  return !!root.querySelector('main svg[role="progressbar"]') &&
    /shared by\s+DODI Repacks/i.test(root.querySelector("main footer")?.textContent || "") &&
    !!root.querySelector('main [aria-label^="Wait "]');
}

// This function runs in Chrome's isolated world. Observe the page's normal
// countdown and read its Visit anchor. Ignore buttons and ads.
export function observeVisit(expected){
  if(location.href!==expected || window!==top)return null;
  return new Promise(resolve=>{
    const observer=new MutationObserver(inspect);
    const timer=setTimeout(()=>finish(null),21000);
    function finish(result){
      clearTimeout(timer);
      observer.disconnect();
      resolve(result);
    }
    function inspect(){
      if(location.href!==expected)return finish(null);
      const main=document.querySelector("main");
      if(!main)return;
      if(main.querySelector('input[type="password"],.cf-turnstile,.g-recaptcha,[name*=captcha]'))return finish(null);
      const ring=main.querySelector('svg[role="progressbar"]')?.parentElement;
      if(!ring || !/shared by\s+DODI Repacks/i.test(main.querySelector("footer")?.textContent || ""))return;
      if(/^(?:Unavailable|Retry|Reload)$/i.test(ring.textContent.trim()))return finish(null);
      const links=[...ring.querySelectorAll("a[href]")].filter(a=>
        /^Visit\s*→?$/i.test(a.textContent.trim()) && !a.closest('[hidden],[aria-hidden="true"],.ad,.advertisement') &&
        a.relList.contains("nofollow") && a.relList.contains("noopener") && a.getClientRects().length>0);
      if(links.length===1)finish(links[0].href);
    }
    observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
      attributeFilter:["href","aria-label","aria-valuenow"]});
    inspect();
  });
}

function waitForVisit(id,expected,signal){
  return new Promise((resolve,reject)=>{
    let injected=false,finished=false;
    function clean(){
      finished=true;
      signal.removeEventListener("abort",aborted);
      chrome.tabs.onUpdated.removeListener(updated);
      chrome.tabs.onRemoved.removeListener(removed);
    }
    function done(href){clean();resolve(href);}
    function aborted(){clean();reject(signal.reason);}
    function removed(tabId){if(tabId===id)done(null);}
    function updated(tabId,change,tab){
      if(finished || tabId!==id || injected || tab.status!=="complete")return;
      if(tab.url!==expected){
        if(tab.url?.startsWith('https://zovo.to/') && !tab.pendingUrl && change.url)done(null);
        return;
      }
      injected=true;
      chrome.scripting.executeScript({target:{tabId:id},func:observeVisit,args:[expected]})
        .then(results=>done(results[0]?.result),()=>done(null));
    }
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
    signal.addEventListener("abort",aborted,{once:true});
    if(signal.aborted)return aborted();
    chrome.tabs.get(id).then(tab=>updated(id,{},tab),()=>done(null));
  });
}

// Zovo returns to the countdown on a worker fetch. Only the actual Visit
// anchor in its page leads to the host. The per-tab rule below prevents
// navigation away from Zovo, including a surprise attachment in Chrome.
function visitLink(expected,href){
  if(location.href!==expected || window!==top)return false;
  const ring=document.querySelector('main svg[role="progressbar"]')?.parentElement;
  if(!ring)return false;
  const matches=[...ring.querySelectorAll('a[rel~="noopener"][href]')].filter(a=>
    a.href===href && /^Visit\s*→?$/i.test(a.textContent.trim()) && a.getClientRects().length>0 &&
    !a.closest('[hidden],[aria-hidden="true"],.ad,.advertisement,[download]') &&
    (!a.target || a.target==="_self"));
  if(matches.length!==1)return false;
  matches[0].click();
  return true;
}

function destination(id,expected,href,signal){
  return new Promise((resolve,reject)=>{
    const event=chrome.webRequest.onBeforeRedirect;
    const timeout=setTimeout(()=>done(null),8000);
    function clean(){
      clearTimeout(timeout);
      signal.removeEventListener("abort",cancel);
      event.removeListener(redirect);
    }
    function done(value){clean();resolve(value);}
    function cancel(){clean();reject(signal.reason);}
    function redirect(info){
      if(info.tabId===id && info.frameId===0 && info.method==="GET" && info.url===href)
        done(info.redirectUrl);
    }
    event.addListener(redirect,{urls:["https://zovo.to/go/*"],types:["main_frame"],tabId:id});
    signal.addEventListener("abort",cancel,{once:true});
    if(signal.aborted)return cancel();
    chrome.scripting.executeScript({target:{tabId:id},func:visitLink,args:[expected,href]})
      .then(results=>{if(results[0]?.result===false)done(null);})
      .catch(()=>{/* A cross-document navigation may tear down the injected world. */});
  });
}

// Each extraction owns at most one temporary window. Never reuse an existing
// user tab. A closed helper ends this attempt without opening another window.
export function zovoSession(){
  let id,windowId,rule,closed=false;
  function removed(tabId){if(id===tabId)closed=true;}
  async function resolve(url,signal){
    if(closed || url.origin!=="https://zovo.to" || url.username || url.password || url.search || url.hash ||
       !/^\/[\w-]{1,120}\/?$/.test(url.pathname) || !globalThis.chrome?.windows?.create)return;
    signal.throwIfAborted();
    const expected=url.href;
    if(id===undefined){
      const helper=await chrome.windows.create({url:"about:blank",type:"popup",width:480,height:520,focused:true});
      id=helper.tabs[0].id;
      windowId=helper.id;
      chrome.tabs.onRemoved.addListener(removed);
      try{
        await chrome.declarativeNetRequest.updateSessionRules({addRules:[{
          id,priority:1,action:{type:"block"},
          condition:{tabIds:[id],excludedRequestDomains:["zovo.to"],resourceTypes:["main_frame"]}
        }]});
        rule=id;
      }catch(error){
        closed=true;
        throw error;
      }
    }
    const current=await chrome.tabs.get(id);
    if(current.windowId!==windowId || closed){closed=true;return;}
    signal.throwIfAborted();
    await chrome.tabs.update(id,{url:expected});
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
    const href=await waitForVisit(id,expected,timeout);
    if(!href || closed)return;
    const visit=new URL(href);
    if(visit.origin!==url.origin || visit.username || visit.password || visit.search || visit.hash ||
      !/^\/go\/[a-zA-Z0-9._~-]{1,4096}$/.test(visit.pathname))return;
    const target=await destination(id,expected,visit.href,timeout);
    if(target && target.length<=8192)return new URL(target);
  }
  async function dispose(){
    if(id===undefined)return;
    chrome.tabs.onRemoved.removeListener(removed);
    try{
      const current=await chrome.tabs.get(id).catch(()=>null);
      if(current?.windowId===windowId)await chrome.tabs.remove(id).catch(()=>{});
    }finally{
      if(rule)await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[rule]}).catch(()=>{});
    }
  }
  return {resolve,dispose,get closed(){return closed;}};
}
