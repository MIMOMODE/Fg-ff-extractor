import {t} from "../core/i18n.js";
import {latest,download,releases} from "../update/github.js";
import {CATALOG,failure} from "../update/archive.js";
import {approvedFolder,install,rememberFolder} from "../update/install.js";

const $=id=>document.getElementById(id);
const current=chrome.runtime.getManifest().version;
const dialog=$("updateDialog");
let release, locked=false;

function status(message,{busy=false,select=false,manual=false,confirm=false}={}) {
  locked=busy;
  $("updateText").textContent=message;
  $("updateText").setAttribute("aria-busy",String(busy));
  $("updateClose").disabled=busy;
  $("chooseFolder").hidden=!select;
  $("installUpdate").hidden=!confirm;
  $("releasePage").hidden=!manual;
  $("updateMark").classList.toggle("working",busy);
}

function report(error) {
  const reason=error.name==="AbortError" ? "updateCancelled" :
    error.name==="NotAllowedError" || error.name==="SecurityError" ? "updatePermission" : error.code;
  const known=["invalidSignature","invalidRelease","manualUpdate","noRelease","folderChanged","wrongFolder",
    "writeFailed","rollbackFailed","updateCancelled","updatePermission","updateBusy"];
  const key=known.includes(reason) ? reason : "updateNetwork";
  status(t(key),{manual:true,select:!!release && ["wrongFolder","updatePermission","updateCancelled","folderChanged"].includes(key)});
}

async function apply(folder) {
  status(t("updateDownload",release.version),{busy:true});
  try {
    await navigator.locks.request("korvi-install",{ifAvailable:true},async lock=>{
      if (!lock) throw failure("updateBusy");
      const read=path=>fetch(chrome.runtime.getURL(path),{cache:"no-store"});
      const manifest=await (await read("manifest.json")).json();
      const previous=new Uint8Array(await (await read(CATALOG)).arrayBuffer());
      const files=await download(release,manifest);
      status(t("updateWriting"),{busy:true});
      try {
        await install(folder,previous,current,files);
      } catch(error) {
        if (typeof error.code==="string") throw error;
        throw failure("updatePermission");
      }
      await rememberFolder(folder);
      status(t("updateReload"),{busy:true});
      try {
        const tab=await chrome.tabs.getCurrent();
        await chrome.storage.local.set({reopenUpdate:{version:release.version,tabId:tab?.id,time:Date.now()}});
      } catch { /* The extension can still reload without reopening this tab. */ }
      chrome.runtime.reload();
    });
  } catch(error) {report(error);}
}

async function continueUpdate() {
  if (!window.showDirectoryPicker || !navigator.locks) return report(failure("manualUpdate"));
  status(t("updateChecking"),{busy:true});
  const folder=await approvedFolder();
  if (folder) return apply(folder);
  status(t("updateFolder",release.version),{select:true,manual:true});
}

export function setupUpdates() {
  $("version").textContent="v"+(chrome.runtime.getManifest().version_name || current);
  $("releasePage").href=releases;
  dialog.oncancel=event=>{if (locked) event.preventDefault();};
  $("updateClose").onclick=()=>dialog.close();
  $("updateCheck").onclick=async()=>{
    if (locked) return;
    release=null;
    status(t("updateChecking"),{busy:true});
    dialog.showModal();
    try {
      release=await latest(current);
      if (!release) return status(t("updateCurrent",current));
      if (location.search!=="?update") return status(t("updateResults",release.version),{confirm:true,manual:true});
      await continueUpdate();
    } catch(error) {report(error);}
  };
  // A toolbar popup is dismissed when a native folder picker gets focus.
  $("installUpdate").onclick=async()=>{
    try {
      await chrome.windows.create({type:"popup",width:470,height:440,
        url:chrome.runtime.getURL("index.html?update")});
      dialog.close();
    } catch(error) {report(error);}
  };
  $("chooseFolder").onclick=async()=>{
    try {
      const folder=await window.showDirectoryPicker({id:"korvi-extension",mode:"readwrite"});
      await apply(folder);
    } catch(error) {report(error);}
  };
}
