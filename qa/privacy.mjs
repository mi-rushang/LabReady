// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

// Run after npm run build. Only the test browser sees this synthetic origin/key.
import assert from "node:assert/strict";
import {readFile,access} from "node:fs/promises";
import {resolve,extname} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
const pub=fileURLToPath(new URL("../public/",import.meta.url));
const origin="https://studio.example.test", ingest="https://eu.i.posthog.com", key="phc_QAonly";
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH ||
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,
  userAgent:"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"});
const page=await context.newPage(), events=[],unexpected=[], requests=[];
page.on("pageerror",error=>console.error(error.message));
if(process.env.QA_DEBUG)page.on("console",message=>console.log(message.text()));
let blocked=false, blockModule=false, blockSdk=false;
let workerFixture;
const totals=[];
const sentinel="SENSITIVE-manual-771", title="PRIVATE-STUDENT-992";
function fixture(extraPages=0){
  const stream="BT /F1 16 Tf 72 700 Td (Lab Manual "+title+") Tj ET";
  const items=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 2 /Kids [3 0 R 6 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>"];
  const kids=["3 0 R","6 0 R"];
  for(let i=0;i<extraPages;i++){
    items.push(items[5]);
    kids.push(items.length+" 0 R");
  }
  items[1]="<< /Type /Pages /Count "+kids.length+" /Kids ["+kids.join(" ")+"] >>";
  let pdf="%PDF-1.4\n", offsets=[];
  items.forEach((obj,i)=>{offsets.push(pdf.length); pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n"});
  const start=pdf.length;
  pdf+="xref\n0 7\n0000000000 65535 f \n"+offsets.map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF";
  return Buffer.from(pdf);
}
const mime={".js":"application/javascript",".html":"text/html",".css":"text/css",".wasm":"application/wasm",".svg":"image/svg+xml",".json":"application/json"};
await context.addInitScript(()=>Object.defineProperty(navigator,"webdriver",{get:()=>false}));
await context.route("**/*",async route=>{
  const req=route.request(), url=new URL(req.url());
  if(!["http:","https:"].includes(url.protocol)) return route.continue();
  const body=req.postData() || "";
  requests.push([url.href,req.method(),body]);
  if(url.origin===origin && url.pathname==="/api/count"){
    assert.equal(req.method(),"POST");
    assert.match(body,/^[a-z_]{1,32}$/);
    totals.push(body);
    return route.fulfill({status:204});
  }
  if(url.origin===ingest){
    if(blocked)return route.abort();
    const cors={"access-control-allow-origin":origin,"access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"};
    if(req.method()==="POST"){
      try{
        const packet=JSON.parse(body);
        assert.equal(packet.api_key,key);
        assert.ok(Object.keys(packet).every(k=>["api_key","batch","sent_at"].includes(k)));
        events.push(...packet.batch);
      }catch{unexpected.push("unexpected analytics envelope")}
    } else if(req.method()!=="OPTIONS") unexpected.push(req.url());
    return route.fulfill({status:200,headers:cors,contentType:"application/json",body:"{}"});
  }
  if(url.origin!==origin || req.method()!=="GET"){unexpected.push(url.href);return route.abort()}
  if (url.pathname==="/pdf-worker.js" && workerFixture)
    return route.fulfill({contentType:"application/javascript",body:workerFixture});
  if(blockModule && url.pathname==="/analytics.js")return route.abort();
  if(blockSdk && url.pathname==="/vendor/posthog.js")return route.abort();
  const name=url.pathname.slice(1)||"index.html";
  try{
    let bytes=await readFile(resolve(pub,name));
    if(name==="index.html") bytes=Buffer.from(bytes.toString().replace(/id="metrics-config"[^>]*>/,'id="metrics-config" data-env="production" data-key="'+key+'" data-host="'+ingest+'" data-origin="'+origin+'">'));
    return route.fulfill({body:bytes,contentType:mime[extname(name)]||"application/octet-stream"});
  }catch{return route.fulfill({status:404,body:""})}
});
const click=id=>page.locator("#"+id).click();
async function openPrivacy(){
  assert.equal(await page.locator(".metrics-pref summary").isVisible(),false);
  await click("help");
  await page.locator(".metrics-pref summary").click();
}
const upload=async()=>{await page.locator("#file").setInputFiles({name:sentinel+".pdf",mimeType:"application/pdf",buffer:fixture()});await page.locator("#review").waitFor()};
const prepare=async()=>{await click("prepare");await page.locator("#result").waitFor()};
const count=name=>events.filter(e=>e.event===name).length;
async function eventually(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,50))}assert.ok(fn(),JSON.stringify(requests.slice(-5)).slice(-1500))}
try{
  await access(resolve(pub,"runtime/pyodide.asm.wasm"));
  await page.goto(origin);await openPrivacy();
  assert.equal(await page.locator("#analytics-choice").isChecked(),false);
  assert.equal(await page.locator("#usage-totals").isChecked(),true);
  await eventually(()=>totals.includes("app_opened"));
  assert.equal(requests.filter(([u])=>u.startsWith(ingest)).length,0);
  await click("analytics-choice");await eventually(()=>count("app_opened")===1);
  await click("close");
  await page.locator("#file").setInputFiles({name:sentinel+".pdf",mimeType:"application/pdf",buffer:Buffer.from("invalid:"+title)});
  await page.locator("#error").waitFor();await upload();
  await click("footer-help");
  assert.equal(await page.locator("#modal-title").textContent(),"Help & FAQ");
  await click("close");
  await page.locator('[data-filter="selected"]').click();
  await page.locator("#pick-1").click();
  assert.equal(await page.locator("#gallery .card").count(),0);
  await click("undo");
  assert.equal(await page.locator("#pick-1").isChecked(),true);
  await page.locator('[data-filter="all"]').click();
  // Explicitly add, then remove, a blank. Restore the suggestion and keep optimization enabled.
  await click("clear");await click("restore");await prepare();
  assert.equal(await page.locator("#sheet").getAttribute("max"),"1");
  const saved=page.waitForEvent("download");await click("download");const download=await saved;
  assert.equal(await download.failure(),null);
  assert.ok(download.suggestedFilename().includes(sentinel));
  await page.locator('[data-vote="helpful"]').click();
  await eventually(()=>totals.includes("print_copy_helpful"));
  await page.getByText("Thank you for your feedback.").waitFor();
  assert.equal(await page.locator("#vote-options").isVisible(),false);
  await click("edit");await prepare();await eventually(()=>count("pdf_download_clicked")===1);
  const wanted=["app_opened","pdf_load_failed","pdf_loaded","detection_completed","review_completed","pdf_generation_started","pdf_generated","preview_generated","pdf_download_clicked"];
  for(const event of wanted){
    assert.equal(count(event),1,event);
    assert.equal(totals.filter(action=>action===event).length,1,event);
  }
  const props=events.find(e=>e.event==="pdf_generated").properties;
  assert.equal(props.output_page_count,2);assert.equal(props.existing_blanks_removed,1);assert.equal(props.reverse_blanks_inserted,1);
  const global=["token","distinct_id","$process_person_profile","$geoip_disable","environment","sample_document","app_version","device_category"];
  const {safeFields}=await import("../dist/analytics-schema.js");
  for(const event of events){
    assert.deepEqual(Object.keys(event.properties).filter(k=>!global.includes(k)).sort(),Object.keys(safeFields(event.event,event.properties)).sort());
    assert.ok(Object.keys(event).every(k=>["event","properties","timestamp","uuid"].includes(k)),Object.keys(event).join(","));
  }
  await click("edit");await click("clear");await page.evaluate(()=>{const real=call;call=(action,...args)=>action==="export"?Promise.reject(new Error("sensitive error")):real(action,...args)});
  await click("prepare");await eventually(()=>count("pdf_generation_failed")===1);
  assert.equal(count("pdf_generated"),1);
  const corrections=events.filter(e=>e.event==="review_completed").at(-1).properties;
  assert.equal(corrections.manually_removed_count,1);
  assert.equal(corrections.manually_added_count,0);
  await openPrivacy();await click("analytics-choice");const hits=requests.filter(([u])=>u.startsWith(ingest)).length;
  await page.reload();await upload();await prepare();
  assert.equal(requests.filter(([u])=>u.startsWith(ingest)).length,hits);
  blocked=true;await openPrivacy();await click("analytics-choice");
  await page.reload();await upload();await prepare();blockSdk=true;
  await page.reload();await upload();await prepare();blockModule=true;
  await page.reload();await upload();await prepare();
  assert.deepEqual(unexpected,[]);
  for (const request of requests) for(const secret of [sentinel,title,"%PDF-","sensitive error"])assert.ok(!JSON.stringify(request).includes(secret),secret);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  blocked=blockModule=blockSdk=false;
  const beforeInternal=events.length;
  await page.goto(origin+"/?internal=1");await openPrivacy();
  assert.ok(await page.locator("#analytics-choice").isDisabled());
  assert.match(await page.locator("#analytics-state").textContent(),/internal testing/);
  await click("close");
  await upload();await prepare();assert.equal(events.length,beforeInternal);
  await page.evaluate(()=>localStorage.clear());
  for (const [signal,value,label] of [
    ["doNotTrack","1","Do Not Track"],["globalPrivacyControl",true,"Global Privacy Control"]
  ]) {
    const tab=await context.newPage();
    const hits=totals.length;
    await tab.addInitScript(([signal,value])=>Object.defineProperty(navigator,signal,{value}),[signal,value]);
    await tab.goto(origin);
    assert.ok(await tab.locator("#analytics-choice").isDisabled());
    assert.ok((await tab.locator("#analytics-state").textContent()).includes(label));
    assert.equal(await tab.locator('iframe[src="analytics-frame.html"]').count(),0);
    await eventually(()=>totals.length===hits+1);
    assert.equal(totals.at(-1),"app_opened");
    await tab.close();
  }
  await page.evaluate(()=>localStorage.setItem("print-studio.metrics","no"));
  const beforeOptOut=totals.length;
  await page.goto(origin);
  assert.equal(await page.locator("#usage-totals").isChecked(),false);
  await upload();await prepare();
  assert.equal(totals.length,beforeOptOut);
  await openPrivacy();
  await click("usage-totals");
  await eventually(()=>totals.length===beforeOptOut+1);
  await click("usage-totals");
  await page.reload();
  assert.equal(await page.locator("#usage-totals").isChecked(),false);
  assert.equal(totals.length,beforeOptOut+1);
  await page.locator("#file").setInputFiles({name:"batches.pdf",mimeType:"application/pdf",buffer:fixture(24)});
  const pager=page.locator(".pager");
  const prev=pager.getByRole("button",{name:"Previous"}), next=pager.getByRole("button",{name:"Next"});
  await pager.waitFor();
  assert.ok(await prev.isDisabled());
  await next.click();
  assert.ok(await page.locator("#original-13").isVisible());
  await pager.locator("select").selectOption("24");
  assert.ok(await next.isDisabled());
  await prev.click();
  assert.ok(await page.locator("#original-13").isVisible());
  await click("prepare"); await page.locator("#result").waitFor();
  const previousDownload=await page.locator("#download").getAttribute("href");
  await page.locator("#result .change").click();
  page.on("dialog",dialog=>dialog.accept());
  const replacement={name:"replacement.pdf",mimeType:"application/pdf",buffer:fixture()};
  // A worker can fail before the window has finished reading a slow file.
  await page.evaluate(()=>{
    const original=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      await new Promise(resolve=>setTimeout(resolve,300));
      return original.call(this);
    };
  });
  workerFixture='throw new Error("Simulated startup failure")';
  await page.locator("#file").setInputFiles(replacement);
  await page.getByRole("alert").filter({hasText:"PDF tools"}).waitFor({timeout:5000});
  workerFixture="self.onmessage=()=>{}";
  await page.clock.install();
  await page.locator("#file").setInputFiles(replacement);
  await page.locator("#cancel-open").waitFor();
  await page.clock.fastForward("05:01");
  await page.getByRole("alert").filter({hasText:"too long to start"}).waitFor();
  assert.ok(await page.locator("#choose").isEnabled());
  workerFixture='self.onmessage=({data})=>self.postMessage({id:data.id,phase:"Reading your PDF on this device…",engineReady:true})';
  await page.locator("#file").setInputFiles(replacement);
  await page.locator("#status").filter({hasText:"Reading your PDF"}).waitFor();
  await page.clock.fastForward("05:01");
  await click("cancel-open");
  assert.equal(await page.locator("#error").isVisible(),false);
  await click("resume");
  assert.equal(await page.locator("#document-label").textContent(),"batches.pdf · 26 original pages");
  assert.equal(await page.locator("#download").getAttribute("href"),previousDownload);
  workerFixture=undefined;
  await page.locator("#review .change").click();
  await page.locator("#file").setInputFiles(replacement);
  await page.locator("#review").waitFor();
  assert.equal(await page.locator("#document-label").textContent(),"replacement.pdf · 2 original pages");
  console.log("PASS: privacy, analytics, local PDF upload/export/download, mobile layout, startup error, stalled startup, cancellation, document retention and retry.");
}finally{await browser.close()}
