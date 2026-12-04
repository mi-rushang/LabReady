// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

import {safeFields} from "./analytics-schema.js";
const config=document.getElementById("metrics-config").dataset;
const checkbox=document.getElementById("analytics-choice"), note=document.getElementById("analytics-state");
const totalsBox=document.getElementById("usage-totals");
const totalsPref="labready.usage-totals";
const pref="print-studio.metrics", internal="print-studio.internal";
function read(key){try{return localStorage.getItem(key)}catch{return null}}
function save(key,value){try{localStorage.setItem(key,value)}catch{/* Session-only preference. */}}
const internalVisit=new URLSearchParams(location.search).get("internal")==="1";
if(internalVisit) save(internal,"1");
function siteRestriction(){
  if(internalVisit || read(internal)==="1") return "This browser is marked for internal testing. Its activity is excluded.";
  if(navigator.webdriver) return "Usage sharing is off in automated browsers.";
  if(config.env!=="production" || config.origin!==location.origin || /^(localhost|127\.|\[::1\])/.test(location.hostname))
    return "Usage sharing is available on the production site only.";
  if(!/^phc_[A-Za-z0-9]+$/.test(config.key)) return "This site needs a PostHog project token to enable usage sharing.";
  return "";
}
function count(action){
  fetch("/api/count",{method:"POST",body:action,keepalive:true,credentials:"omit",referrerPolicy:"no-referrer"}).catch(()=>{});
}
function totalsPreference(){
  const choice=read(totalsPref);
  return choice===null ? read(pref)!=="no" && read("labready.cloudflare-usage")!=="no" : choice==="yes";
}
let frame,ready=false,queue=[];
function send(message){frame?.contentWindow?.postMessage(message,location.origin)}
function track(event,fields={}){
  try{
    const clean=safeFields(event,fields);
    if(!clean) return;
    if(totalsBox.checked) count(event);
    if(!frame || !checkbox.checked) return;
    const message={type:"event",event,fields:clean};
    if(ready) send(message); else if(queue.length<40) queue.push(message);
  }catch{/* Optional telemetry must never interrupt a print job. */}
}
let countedOpen=false;
function update(allow,totalsAllowed){
  const restriction=siteRestriction();
  totalsBox.disabled=Boolean(restriction);
  totalsBox.checked=totalsAllowed && !restriction;
  if(totalsBox.checked && !countedOpen){
    countedOpen=true;
    count("app_opened");
  }
  const signal=navigator.globalPrivacyControl?"Global Privacy Control":navigator.doNotTrack==="1"?"Do Not Track":"";
  checkbox.disabled=!totalsBox.checked || Boolean(signal);
  checkbox.checked=allow && !checkbox.disabled;
  note.textContent=restriction || (!totalsBox.checked?"Usage statistics are off.":signal?
    "Anonymous totals are on. "+signal+" keeps per-visit analytics off.":
    checkbox.checked?"Anonymous totals and per-visit analytics are on.":"Anonymous totals are on.");
  if(!checkbox.checked){frame?.remove();frame=null;ready=false;queue=[];return}
  if(frame) return;
  frame=document.createElement("iframe");frame.hidden=true;frame.title="Optional usage metrics";frame.src="analytics-frame.html";
  frame.onload=()=>send({type:"init",key:config.key,host:config.host,device:matchMedia("(pointer:coarse), (max-width:767px)").matches?"mobile":"desktop"});
  document.body.append(frame);
  queue.push({type:"event",event:"app_opened",fields:{}});
}
addEventListener("message",event=>{
  if(!frame || event.origin!==location.origin || event.source!==frame.contentWindow || event.data?.type!=="metrics-ready" || ready) return;
  ready=true;queue.forEach(send);queue=[];
});
checkbox.onchange=()=>{
  save(totalsPref,totalsBox.checked?"yes":"no");
  save(pref,checkbox.checked?"yes":"no");
  update(checkbox.checked,totalsBox.checked);
};
totalsBox.onchange=()=>{
  save(totalsPref,totalsBox.checked?"yes":"no");
  if(!totalsBox.checked) save(pref,"no");
  update(checkbox.checked,totalsBox.checked);
};
addEventListener("storage",e=>{if([null,pref,totalsPref,internal].includes(e.key)) update(read(pref)==="yes",totalsPreference())});
window.printMetrics={track};
update(read(pref)==="yes",totalsPreference());
