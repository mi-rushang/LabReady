import {productionOrigin,safeFields} from "./analytics-schema.js";
const config=document.getElementById("metrics-config").dataset;
const checkbox=document.getElementById("analytics-choice"), note=document.getElementById("analytics-state");
const native=location.origin===productionOrigin;
const pref=native?"labready.cloudflare-usage":"print-studio.metrics", internal="print-studio.internal";
const device=matchMedia("(pointer:coarse), (max-width:767px)").matches?"mobile":"desktop";
document.getElementById("metrics-recipient").textContent=native?"Cloudflare":"PostHog";
function read(key){try{return localStorage.getItem(key)}catch{return null}}
function save(key,value){try{localStorage.setItem(key,value)}catch{/* Session-only preference. */}}
const internalVisit=new URLSearchParams(location.search).get("internal")==="1";
if(internalVisit) save(internal,"1");
function available(){
  return (native || (config.env==="production" && config.origin===location.origin && /^phc_[A-Za-z0-9]+$/.test(config.key)))
    && !/^(localhost|127\.|\[::1\])/.test(location.hostname) && !internalVisit && read(internal)!=="1"
    && !navigator.webdriver && !navigator.globalPrivacyControl && navigator.doNotTrack!=="1";
}
let frame,ready=false,queue=[];
function send(message){frame?.contentWindow?.postMessage(message,location.origin)}
function track(event,fields={}){
  try{
    if(!checkbox.checked || (!native && !frame)) return;
    const clean=safeFields(event,fields);
    if(!clean) return;
    if(native){
      fetch("/api/usage",{method:"POST", credentials:"omit", referrerPolicy:"no-referrer", keepalive:true,
        headers:{"Content-Type":"application/json"}, body:JSON.stringify({event,device,fields:clean})}).catch(()=>{});
      return;
    }
    const message={type:"event",event,fields:clean};
    if(ready) send(message); else if(queue.length<40) queue.push(message);
  }catch{/* Optional telemetry must never interrupt a print job. */}
}
let sharing=false;
function update(allow){
  checkbox.disabled=!available();
  checkbox.checked=allow && !checkbox.disabled;
  note.textContent=checkbox.disabled?"Optional analytics are unavailable for this visit.":checkbox.checked?"Usage sharing is on.":"Usage sharing is off.";
  if(native){
    if(checkbox.checked && !sharing) track("app_opened");
    sharing=checkbox.checked;
    return;
  }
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
