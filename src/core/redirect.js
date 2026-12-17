// Fetch with redirect:manual so the browser never follows a signed archive URL.
// Only observe the exact worker or extension tab request during the call.
export async function requestLocation(url,options) {
  const tabId = typeof document === "undefined" ? -1 : (await chrome.tabs.getCurrent())?.id ?? -1;
  const event = chrome.webRequest.onHeadersReceived;
  let receive;
  const observed = new Promise(resolve=>{receive = resolve;});
  const listener = details=>{
    // Firefox reports the event page URL in originUrl. Only our own extension may supply this redirect.
    const own=details.initiator===location.origin ||
      (details.initiator==null && location.protocol==="moz-extension:" && details.originUrl?.startsWith(location.origin+"/"));
    if (!own || details.tabId !== tabId || details.url !== url ||
        details.method !== (options.method || "GET") || ![301,302,303,307,308].includes(details.statusCode)) return;
    receive(details.responseHeaders?.find(h=>h.name.toLowerCase() === "location")?.value);
  };
  let timer;
  event.addListener(listener,{urls:[url],types:["xmlhttprequest"]},["responseHeaders"]);
  try {
    const response = await fetch(url,{...options,redirect:"manual"});
    if (response.type !== "opaqueredirect") return {response};
    const target = await Promise.race([observed,new Promise(resolve=>{timer = setTimeout(resolve,500);})]);
    options.signal.throwIfAborted();
    return {response,location:target};
  } finally {
    clearTimeout(timer);
    event.removeListener(listener);
  }
}
