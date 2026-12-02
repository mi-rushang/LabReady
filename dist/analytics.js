import {safeFields} from "./analytics-schema.js";
const config=document.getElementById("metrics-config").dataset;
const checkbox=document.getElementById("analytics-choice"), note=document.getElementById("analytics-state");
const pref="print-studio.metrics", internal="print-studio.internal";
function read(key){try{return localStorage.getItem(key)}catch{return null}}
function save(key,value){try{localStorage.setItem(key,value)}catch{/* Session-only preference. */}}
const internalVisit=new URLSearchParams(location.search).get("internal")==="1";
if(internalVisit) save(internal,"1");
function sharingRestriction(){
  if(navigator.globalPrivacyControl) return "Usage sharing is off because this browser sends Global Privacy Control.";
  if(navigator.doNotTrack==="1") return "Usage sharing is off because this browser sends Do Not Track.";
  if(internalVisit || read(internal)==="1") return "This browser is marked for internal testing. Its activity is excluded.";
  if(navigator.webdriver) return "Usage sharing is off in automated browsers.";
  if(config.env!=="production" || config.origin!==location.origin || /^(localhost|127\.|\[::1\])/.test(location.hostname))
    return "Usage sharing is available on the production site only.";
  if(!/^phc_[A-Za-z0-9]+$/.test(config.key)) return "This site needs a PostHog project token to enable usage sharing.";
  return "";
}
let frame,ready=false,queue=[];
function send(message){frame?.contentWindow?.postMessage(message,location.origin)}
function track(event,fields={}){
  try{
    if(!frame || !checkbox.checked) return;
    const clean=safeFields(event,fields);
    if(!clean) return;
    const message={type:"event",event,fields:clean};
    if(ready) send(message); else if(queue.length<40) queue.push(message);
  }catch{/* Optional telemetry must never interrupt a print job. */}
}
function update(allow){
  const restriction=sharingRestriction();
  checkbox.disabled=Boolean(restriction);
  checkbox.checked=allow && !checkbox.disabled;
  note.textContent=restriction || (checkbox.checked?"Usage sharing is on.":"Usage sharing is off.");
  if(!checkbox.checked){frame?.remove();frame=null;ready=false;queue=[];return}
  if(frame) return;
  frame=document.createElement("iframe");frame.hidden=true;frame.title="Optional usage metrics";frame.src="analytics-frame.html";
  frame.onload=()=>send({type:"init",key:config.key,host:config.host,device:matchMedia("(pointer:coarse), (max-width:767px)").matches?"mobile":"desktop"});
  document.body.append(frame);
  track("app_opened");
}
addEventListener("message",event=>{
  if(!frame || event.origin!==location.origin || event.source!==frame.contentWindow || event.data?.type!=="metrics-ready" || ready) return;
  ready=true;queue.forEach(send);queue=[];
});
checkbox.onchange=()=>{save(pref,checkbox.checked?"yes":"no");update(checkbox.checked)};
addEventListener("storage",e=>{if([null,pref,internal].includes(e.key)) update(read(pref)==="yes")});
window.printMetrics={track};
update(read(pref)==="yes");
