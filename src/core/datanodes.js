import {parseMarkup} from "./markup.js";
import {msg,problem,t} from "./i18n.js";
import {requestLocation} from "./redirect.js";
import {mirrorURL} from "./links.js";
import {readLimited} from "./privatebin.js";

const base = "https://datanodes.to";
// Only accept an ordinary download link identified by the host. Do not
// submit verification forms, evaluate remote scripts or fetch an archive.
export function inspectDataNodes(html,item) {
  const doc = parseMarkup(html);
  doc.querySelectorAll("script,style,template,noscript").forEach(e=>e.remove());
  const text = doc.textContent.replace(/\s+/g," ");
  if (/this server is in maintenance mode|ce serveur est en maintenance/i.test(text)) return {issue:"dnMaintenance"};
  if (/file (?:not found|has been (?:deleted|removed))|fichier introuvable/i.test(text)) return {issue:"dnMissing"};
  const page = mirrorURL(item,"datanodes");
  const code = doc.querySelector('input[name="id"]')?.value;
  const name = doc.querySelector('input[name="fname"]')?.value;
  const expected = item.name.normalize("NFC");
  if (!page || (code && code !== new URL(page).pathname.split("/")[1]) ||
      (name && name.normalize("NFC") !== expected)) return {issue:"dnMismatch"};
  if (doc.querySelector('[name*="captcha"],.cf-turnstile,.g-recaptcha,input[type=password]')) return {issue:"dnVerify"};
  for (const anchor of doc.querySelectorAll("a[download][href]")) {
    if (anchor.getAttribute("download").normalize("NFC") !== expected) continue;
    const direct = authorizedLocation(anchor.getAttribute("href"),item);
    if (direct) return {direct};
  }
  return {issue:"dnVerify"};
}

export function dataNodesStatus(html,item) {
  return t(inspectDataNodes(html,item).issue || "ready");
}

export function authorizedLocation(raw,item) {
  const direct = dataNodesDirect(raw);
  if (!direct || !mirrorURL(item,"datanodes")) return null;
  const url = new URL(direct);
  let last;
  try {last = decodeURIComponent(url.pathname.split("/").pop()).normalize("NFC");} catch {return null;}
  if (last === item.name.normalize("NFC")) return direct;
  if (/\.(?:rar|zip|7z|bin|exe|\d{3})$/i.test(last)) return null;
  if (/^\/d\/[\w-]{5,}$/i.test(url.pathname) && /\.datanodes\.(?:to|net)$/i.test(url.hostname)) return direct;
  if (/^\/f\/[\w-]+$/i.test(url.pathname) && url.searchParams.get("sig")) return direct;
  return null;
}

export async function resolveDataNodes(item,signal) {
  const page = mirrorURL(item,"datanodes");
  if (!page) return {issue:"dnMismatch"};
  try {
    return await navigator.locks.request("datanodes-download",{signal},async()=>{
      const options = {credentials:"include",referrerPolicy:"no-referrer",cache:"no-store",
        signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])};
      let url = page;
      // The public landing page may redirect to /download in this session.
      // A direct redirect is only useful if it comes from this exact request.
      for (let step=0;step<2;step++) {
        const {response:res,location} = await requestLocation(url,options);
        if (res.type === "opaqueredirect") {
          if (!location) return {issue:"dnVerify"};
          const target = new URL(location,url).href;
          if (step === 0 && target === base + "/download") {
            url = target;
            continue;
          }
          const direct = authorizedLocation(target,item);
          return direct ? {direct} : {issue:"dnVerify"};
        }
        if (res.ok && res.url === url && res.headers.get("content-type")?.includes("text/html")) {
          return inspectDataNodes(await readLimited(res.body,1800000),item);
        }
        await res.body?.cancel();
        if (res.status === 429) return {issue:"dnLimit"};
        if ([404,410].includes(res.status)) return {issue:"dnMissing"};
        return {issue:[401,403].includes(res.status) ? "dnVerify" : "dnConnect"};
      }
    });
  } catch {
    signal.throwIfAborted();
    return {issue:"dnConnect"};
  }
}

export async function recoverDataNodes(items,signal,update,onStatus,resolve=resolveDataNodes) {
  let recovered = 0, paused;
  for (const item of items) {
    signal.throwIfAborted();
    if (item.direct || item.checked === false || !mirrorURL(item,"datanodes")) continue;
    if (paused) {
      item.dnIssue = paused;
      update(item);
      continue;
    }
    onStatus(msg("dnCheck",item.name));
    const result = await resolve(item,signal);
    signal.throwIfAborted();
    const direct = authorizedLocation(result.direct,item);
    if (direct) {
      Object.assign(item,{direct,provider:"datanodes",state:"ready",status:undefined,stage:undefined,
        mirrorError:"",mirrorIssue:undefined,dnIssue:""});
      recovered++;
    } else {
      item.dnIssue = result.issue || "dnVerify";
      if (["dnLimit","dnVerify","dnConnect"].includes(item.dnIssue)) paused = item.dnIssue;
    }
    update(item);
  }
  return recovered;
}

export function dataNodesDirect(raw) {
  if (!raw || raw.length > 8192 || /[\s\\]/.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash) return null;
    if (!/^(?:[a-z0-9-]+\.)+(?:datanodes\.to|datanodes\.net|fetchio\.cc)$/i.test(u.hostname)) return null;
    if (u.pathname === "/" || /^\/(?:download|login|premium)\/?$/i.test(u.pathname)) return null;
    return u.href;
  } catch {return null;}
}

export function matchDownload(item,record) {
  const page = mirrorURL(item,"datanodes");
  if (!page || !item.dnStarted || !(Date.parse(record.startTime) >= item.dnStarted)) return null;
  if (!["in_progress","complete"].includes(record.state) ||
      (record.danger && !["safe","accepted","deepScannedSafe"].includes(record.danger))) return null;
  const basename = record.filename?.split(/[\\/]/).pop()?.normalize("NFC");
  if (basename !== item.name.normalize("NFC")) return null;
  const final = dataNodesDirect(record.finalUrl);
  if (!final || final === page) return null;
  const source = new URL(final).hostname;
  if (!/\.(?:datanodes\.to|datanodes\.net)$/i.test(source) &&
      !record.referrer?.startsWith(base + "/") && record.url !== page) return null;
  return final;
}

// Seul le bouton d’import demande ce droit. Aucun historique n’est enregistré.
export async function importDataNodes(item) {
  if (!item.dnStarted || !mirrorURL(item,"datanodes")) throw problem("dnVerify");
  const allowed = await chrome.permissions.request({permissions:["downloads"]});
  if (!allowed) throw problem("denied");
  const escaped = item.name.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&");
  const records = await chrome.downloads.search({
    filenameRegex:"(^|[\\\\/])" + escaped + "$",
    startedAfter:new Date(item.dnStarted - 1).toISOString(),limit:5,orderBy:["-startTime"]
  });
  for (const record of records) {
    const direct = matchDownload(item,record);
    if (direct) return direct;
  }
  throw problem("noDownload");
}
