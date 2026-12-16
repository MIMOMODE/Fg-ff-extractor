import {gameURL} from "./sources.js";
import {sourceURL} from "./links.js";
import {problem} from "./i18n.js";
import {active,record} from "./preferences.js";

export const emptyQueue=()=>({paused:false,games:[]});
export const isPending=game=>game.phase==="queued";
export const nextGame=line=>!line.paused && line.games.find(isPending);

export function addGames(line,raw,current){
  const urls=raw.trim().split(/\s+/).map(value=>{
    const url=sourceURL(value);
    if(!gameURL(url) || url.href.length>2048) throw problem("oneGame");
    return url;
  });
  const known=new Set([...line.games.map(g=>g.url),current?.url]);
  const added=[];
  for(const url of urls){
    if(known.has(url.href)) continue;
    known.add(url.href);
    const title=url.pathname.replace(/\/$/,"").split("/").pop().replaceAll("-"," ") || "FitGirl "+url.search;
    added.push({id:crypto.randomUUID(),url:url.href,title:title.slice(0,180),phase:"queued"});
  }
  if(!added.length) throw problem("duplicateGame");
  const includeCurrent=current && active(current.phase) && !line.games.some(g=>g.id===current.id)
    && gameURL(new URL(current.url));
  if(line.games.length+added.length+Number(!!includeCurrent)>40) throw problem("queueFull");
  if(includeCurrent) line.games.unshift(record(current));
  line.games.push(...added);
  return added.length;
}

export function changeQueue(line,action){
  if(action.type==="queuePause") {
    line.paused=!!action.paused;
    return;
  }
  const i=line.games.findIndex(g=>g.id===action.id);
  if(i<0 || active(line.games[i].phase)) throw problem("busy");
  if(action.type==="queueRemove"){
    line.games.splice(i,1);
    if(!line.games.length) line.paused=false;
  } else if(action.type==="queueNext" && isPending(line.games[i])){
    const first=line.games.findIndex(isPending);
    const [game]=line.games.splice(i,1);
    line.games.splice(first,0,game);
  } else throw problem("badUrl");
}

// If Chrome stopped between checkpoints, pause the line. Resuming the
// remaining queue can never replay an uncertain or accepted submission.
export function recoverQueue(line,current){
  for(const game of line.games){
    if(!active(game.phase)) continue;
    if(current?.id===game.id) Object.assign(game,record(current));
    else game.phase=game.phase==="sending" || game.submitted ? "jdUnknown" : "paused";
    line.paused=true;
  }
}

export function cacheResult(previous,job){
  // Keep bounded signed results entirely in session storage. Older entries
  // still reopen via fresh extraction using the durable filename choices.
  const saved=[];
  let chars=0;
  for(const entry of [job,...previous.filter(p=>p.id!==job.id)]){
    const size=JSON.stringify(entry).length;
    if(size+chars>1600000) continue;
    chars+=size;
    saved.push(entry);
  }
  return saved;
}
