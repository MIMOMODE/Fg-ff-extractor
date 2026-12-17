import {t} from "../core/i18n.js";
import {mirrorURL} from "../core/links.js";
import {outputLink} from "../core/jdownloader.js";
import {active} from "../core/preferences.js";

const $=id=>document.getElementById(id);
export const translate=x=>x?.key ? t(x.key,...(x.args || []).map(translate)) : String(x ?? "");
export const label=(phase,native=false)=>native && phase==="sent"?t("managerSent"):t(({sent:"sentTitle",recovering:"recoveryTitle",failed:"jobFailed",
  jdWait:"jdTitle",jdUnknown:"unconfirmed"})[phase] || phase);

const provider={filekeeper:"FileKeeper",datanodes:"DataNodes"};
const missing=["missing","blocked","failed","network","redirect","limited"];
export const selected=(items,mode)=>items.filter(i=>i.checked && (i.direct || mode!=="readyOnly"));

function shorten(name) {
  return name.length>39 ? name.slice(0,17)+"…"+name.slice(-20) : name;
}

function refreshRow(row,item,mode,busy) {
  const q=selector=>row.querySelector(selector);
  const out=outputLink(item,mode);
  const failed=!item.direct && (missing.includes(item.state) || !!item.dnIssue || !!item.mirrorError);
  const state=item.direct ? "ready" : item.state;
  row.dataset.tone=!item.checked ? "" : item.direct ? "ok" : failed ? "error" : ["loading","recovering","retrying"].includes(state) ? "busy" : "";
  q(".state").textContent=t(item.checked ? state : "skipped");
  q(".host").textContent=item.external?(item.catalogBytes?"Magnet · Torrents CSV":item.torrent?"BitTorrent":new URL(item.page).hostname):(provider[item.provider || item.onlyMirror] || "FuckingFast")+(item.status ? " · HTTP "+item.status : "");
  q(".pick").checked=item.checked;
  q(".pick").disabled=busy;
  q(".pick").setAttribute("aria-label",t("selectFile",item.name));
  const file=q(".file");
  file.textContent=shorten(item.name);
  file.title=item.name+"\n"+(out || item.page);
  if(item.torrent) file.removeAttribute("href");
  else file.href=out || item.page;
  q(".copyOne").disabled=!out;
  q(".copyOne").title=out ? t("copy") : t("unavailable");
  q(".fix").hidden=busy || !!item.direct || !item.checked;
  if(!q(".fix").hidden) {
    const fk=mirrorURL(item,"filekeeper"),dn=mirrorURL(item,"datanodes");
    q(".fk").hidden=!fk;
    q(".dn").hidden=!dn;
    if(fk) q(".fk").href=fk;
    if(dn) q(".dn").href=dn;
    q(".importDN").hidden=!item.dnStarted;
    q(".reason").textContent=[translate(item.mirrorIssue),item.dnStarted?t("finishDN"):
      item.dnIssue?t(item.dnIssue):state==="blocked"?t("ffVerify"):state==="limited"?t("ffLimited"):""].filter(Boolean).join(" ");
  }
}

export function renderFiles(job,lang) {
  const busy=active(job.phase);
  const mode=$("mode").value;
  const rows=$("rows");
  if(rows.dataset.id!==job.id || rows.childElementCount!==job.items.length){
    rows.dataset.id=job.id;
    const fragment=document.createDocumentFragment();
    job.items.forEach((_,i)=>{
      const row=$("row").content.firstElementChild.cloneNode(true);
      row.dataset.index=i;
      fragment.append(row);
    });
    rows.replaceChildren(fragment);
  }
  const kind=$("kind").value,search=$("searchFile").value.trim().toLowerCase();
  let visible=0, checked=0;
  job.items.forEach((item,i)=>{
    const row=rows.children[i];
    const matches=!kind || item.type===kind || (kind==="ready" && item.direct) || (kind==="todo" && !item.direct);
    row.hidden=!(matches && item.name.toLowerCase().includes(search));
    if(row.hidden) return;
    visible++;
    if(item.checked) checked++;
    const key=[lang,mode,item.checked,item.state,item.direct,item.status,item.provider,item.mirrorError,item.dnIssue,item.dnStarted,
      item.mirrors?.filekeeper,item.mirrors?.datanodes,busy].join("|");
    if(row.lastKey===key) return;
    refreshRow(row,item,mode,busy);
    row.lastKey=key;
  });
  $("all").disabled=busy || !visible;
  $("all").checked=visible>0 && checked===visible;
  $("all").indeterminate=checked>0 && checked<visible;
  $("empty").hidden=!!visible || !job.items.length;
}

export function renderActions(job,list,pending,busy,manager) {
  $("actions").hidden=!job.items.length || busy;
  $("chosen").textContent=t("chosen",list.length,job.items.length);
  const mode=$("mode");
  for(const choice of mode.options){
    const key=choice.value;
    if(key==="readyOnly") choice.hidden=!pending || pending===list.length;
    if(provider[key]) choice.hidden=!pending || !list.every(i=>outputLink(i,key));
  }
  if(mode.selectedOptions[0]?.hidden) mode.value="direct";
  const value=mode.value;
  const unavailable=manager && !["readyOnly","direct"].includes(value);
  const unsupported=!manager && list.some(i=>i.torrent);
  const available=list.length-pending;
  $("modeHint").textContent=!list.length ? t("choose") :
    unavailable ? t("nativeDirect") : unsupported ? t("torrentOnly") :
    job.submitted ? t("tried") :
    value==="page" ? t("pagesHint") :
    value==="readyOnly" ? t("partial",available,list.length) :
    provider[value] ? t("mixed",available,pending,provider[value]) :
    pending ? t("pending",pending) : "";
  for(const id of ["copyAll","save","send"]) $(id).disabled=busy || !list.length || !!(pending && value==="direct");
  if(unavailable || unsupported) $("send").disabled=true;
}

export function renderHistory(recent,current,lang) {
  $("none").hidden=!!recent.length;
  $("clearHistory").hidden=!recent.length;
  const fragment=document.createDocumentFragment();
  for(const record of recent){
    const row=document.createElement("div");
    row.className="history-row";
    row.dataset.id=record.id;
    const info=document.createElement("div");
    info.className="info";
    const title=document.createElement("strong");
    title.dir="auto";
    title.textContent=title.title=record.title;
    const meta=document.createElement("div");
    meta.className="date";
    const date=new Date(record.time).toLocaleDateString(lang,{day:"numeric",month:"short"});
    meta.textContent=[date,active(record.phase)&&record.id!==current?.id?t("paused"):label(record.phase,record.native),record.ready+"/"+record.total].join(" · ");
    info.append(title,meta);
    const restore=document.createElement("button");
    restore.className="mini restore";
    restore.disabled=active(current?.phase);
    restore.textContent=t("restore");
    const remove=document.createElement("button");
    remove.className="icon remove";
    remove.setAttribute("aria-label",t("remove")+" "+record.title);
    remove.append($("clear").querySelector("svg").cloneNode(true));
    row.append(info,restore,remove);
    fragment.append(row);
  }
  $("recent").replaceChildren(fragment);
}
