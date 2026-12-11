// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

"use strict";
const $ = id => document.getElementById(id);
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
let worker, sequence = 0, pending = new Map(), pages = [], selected = new Set();
let filename, plan, downloadUrl, rangeStart = 0, countVersion = 0, sheetTarget = 1;
const images = new Map();
let documentVersion = 0, currentStep = 0, processing = false;
let suggestions = [], previousPicks = null, activeFilter = "all";
history.replaceState({step:0, doc:0}, "");
function invalidateOutput() {
  plan = null;
  $("feedback").hidden = true;
  $("vote-options").hidden = true;
  $("vote-state").textContent = "";
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = null;
  $("download").removeAttribute("href");
  for (const [key,url] of images) {
    if (key.endsWith("-true")) { URL.revokeObjectURL(url); images.delete(key); }
  }
  syncSteps();
}
function syncSteps() {
  const enabled = [true, pages.length > 0, !!plan];
  for (const button of document.querySelectorAll("[data-step]")) {
    const step = Number(button.dataset.step);
    button.disabled = !enabled[step] || processing;
    button.parentElement.classList.toggle("completed", step < currentStep);
  }
  $("resume").hidden = !pages.length;
  $("resume").textContent = "Resume review · " + (filename || "");
}
for (const button of document.querySelectorAll("[data-step]")) {
  button.onclick = () => showStep(Number(button.dataset.step));
}
$("resume").onclick = () => showStep(1);
window.onpopstate = event => {
  const wanted = event.state?.doc === documentVersion ? event.state.step : 0;
  const next = processing ? currentStep : wanted === 2 && !plan ? 1 : wanted;
  showStep(pages.length ? next : 0, false);
  history.replaceState({step:currentStep, doc:documentVersion},"");
};
function stopWorker() {
  worker?.terminate();
  for (const {reject} of pending.values()) reject(new DOMException("Document closed", "AbortError"));
  pending.clear();
  for (const url of images.values()) URL.revokeObjectURL(url);
  images.clear();
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = null;
}
function call(action, args = {}, transfer = [], target = worker) {
  return new Promise((resolve, reject) => {
    if (target.failure) { reject(target.failure); return; }
    const id = ++sequence;
    pending.set(id, {resolve, reject, target});
    try { target.postMessage({id, action, args}, transfer); }
    catch (error) { pending.delete(id); reject(error); }
  });
}
function failWorker(target, error) {
  target.failure = error;
  target.terminate();
  for (const [id, request] of pending) if (request.target === target) {
    pending.delete(id); request.reject(error);
  }
}
function report(error) {
  if (error.name === "AbortError") return;
  $("error").textContent = error.message || String(error);
  $("error").hidden = false;
}
function clearError() { $("error").hidden = true; }
function status(message) { $("status").textContent = message; }
function showStep(step, push = true) {
  if (push && (step !== currentStep || history.state?.doc !== documentVersion)) {
    history.pushState({step,doc:documentVersion},"");
  }
  currentStep = step;
  syncSteps();
  if (step === 1) queueMicrotask(loadVisibleThumbnails);
  ["start", "review", "result"].forEach((id, index) => {
    $(id).hidden = index !== step;
    const item = document.querySelectorAll(".steps li")[index];
    if (index === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  document.title = ["Choose PDF", "Review pages", "Print copy"][step] + " · Labready";
  const heading = $(["start","review","result"][step]).querySelector("h1");
  heading.tabIndex = -1; heading.focus({preventScroll:true});
  window.scrollTo(0, 0);
}
function busy(value) {
  processing = value; syncSteps();
  for (const id of ["start","review","result"]) $(id).inert = value;
}
async function openFile(file) {
  if (processing) return;
  if (pages.length && !confirm("Replace " + filename + " and its current page selections?")) {
    busy(false); status(""); $("file").value = ""; return;
  }
  clearError(); busy(true);
  status("Starting PDF tools on this device. The first visit downloads the engine and may take a moment.");
  let candidate;
  let detectionStart;
  let startupTimer;
  const cancel = $("cancel-open");
  try {
    candidate = new Worker("pdf-worker.js");
    candidate.onmessage = ({data}) => {
      const request = pending.get(data.id);
      if (!request || request.target !== candidate) return;
      if (data.phase) {
        if (data.engineReady || data.detecting) clearTimeout(startupTimer);
        if (data.detecting) detectionStart=performance.now();
        status(data.phase); return;
      }
      pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error)); else request.resolve(data.value);
    };
    candidate.onmessageerror = candidate.onerror = () => failWorker(candidate,
      new Error("The PDF tools stopped. Close other tabs and choose the PDF again."));
    cancel.hidden = false;
    cancel.onclick = () => failWorker(candidate,new DOMException("Opening cancelled", "AbortError"));
    // A stalled engine download may never emit a browser error. Only time out startup.
    startupTimer = setTimeout(() => failWorker(candidate,
      new Error("The PDF tools took too long to start. Check your connection, then choose the PDF again.")), 5 * 60 * 1000);
    const analyzed = await call("open", {file}, [], candidate);
    stopWorker();
    worker = candidate;
    pages = analyzed;
    documentVersion++; invalidateOutput();
    filename = file.name;
    $("document-label").textContent = filename + " · " + pages.length + " original pages";
    const sparse = pages.filter(p => !p.blank && p.text_chars < 20).map(p => p.number);
    $("sparse").hidden = !sparse.length;
    $("sparse").textContent = "Little readable text on original pages " + sparse.slice(0,20).join(", ") +
      (sparse.length > 20 ? "…" : "") + ". Check these thumbnails and select title pages yourself.";
    suggestions = pages.filter(p => p.detection).map(p => p.number);
    const content = pages.filter(p => !p.blank);
    const readable = content.filter(p => p.text_chars > 0).length;
    const document_type = !content.length ? "unknown" : !readable ? "image-based" : readable === content.length ? "text-based" : "mixed";
    const facts = {original_page_count:pages.length, document_type};
    window.printMetrics?.track("pdf_loaded",facts);
    window.printMetrics?.track("detection_completed",{...facts, automatically_detected_count:suggestions.length,
      existing_blanks_detected:pages.length-content.length, detection_time_ms:Math.round(performance.now()-detectionStart)});
    $("suggested").textContent = suggestions.length ? suggestions.length + " " + (suggestions.length === 1 ? "page suggested" : "pages suggested") + " automatically." : "No automatic suggestions. Choose the pages that need blank backs.";
    $("optimize").checked = true; $("page-jump").max = pages.length; $("page-jump").value = "";
    $("advanced").open = false; $("summary-details").open = innerWidth >= 1024;
    $("evidence").open = false; $("sheet-filter").value = "all"; $("sheet").value = 1;
    $("lookup").value = 1;
    activeFilter = "all"; rangeStart = 0; previousPicks = null; selected = new Set(suggestions);
    showStep(1); drawGallery(); updateCount();
  } catch (error) {
    if (candidate !== worker) candidate?.terminate();
    if (error.name === "AbortError") return;
    window.printMetrics?.track("pdf_load_failed",{sanitized_error_code:/unlocked|empty/i.test(error.message)?"locked_or_empty":"unreadable"});
    console.warn(error);
    const known = /unlocked|file is empty|valid PDF|PDF tools/.test(error.message);
    report(new Error(known ? error.message : "Could not read this PDF. Try an unlocked copy or free up memory and try again."));
  }
  finally {
    clearTimeout(startupTimer);
    cancel.hidden = true; cancel.onclick = null;
    busy(false); status(""); $("file").value = "";
    if (currentStep === 0) $("choose").focus();
  }
}
$("choose").onclick = () => $("file").click();
$("file").onchange = () => { if ($("file").files.length) openFile($("file").files[0]); };
for (const name of ["dragover","dragleave","drop"]) $("drop").addEventListener(name, event => {
  event.preventDefault(); $("drop").classList.toggle("dragging", name === "dragover");
  if (name === "drop" && !$("start").inert && event.dataTransfer.files.length) openFile(event.dataTransfer.files[0]);
});
document.querySelectorAll(".change").forEach(button => button.onclick = () => showStep(0));
function choices() { return {selected: [...selected].sort((a,b) => a-b), optimize: $("optimize").checked}; }
async function imageInto(image, number, size, output = false) {
  const key = [number,size,output].join("-");
  try {
    let url = images.get(key);
    if (!url) {
      const data = await call("image",{number,size,output});
      if (!image.isConnected) return;
      if (images.has(key)) { image.src = images.get(key); return; }
      url = URL.createObjectURL(new Blob([data],{type:"image/png"}));
      if (images.size >= 60) {
        const first = images.keys().next().value;
        URL.revokeObjectURL(images.get(first)); images.delete(first);
      }
      images.set(key,url);
    }
    image.src = url;
  } catch (error) { if (image.isConnected && error.name !== "AbortError") { image.alt = "Preview unavailable. You can still select this page."; image.classList.add("failed"); console.warn(error); } }
}
function table(headers, rows) {
  const wrapper = make("div",undefined,"scroll-table"), table = make("table");
  const head = table.createTHead().insertRow();
  for (const title of headers) { const th = make("th",title); th.scope = "col"; head.append(th); }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow(); for (const value of row) tr.insertCell().textContent = value;
  }
  wrapper.append(table); return wrapper;
}
function dialog(title) {
  $("privacy-settings").hidden = true;
  $("privacy-settings").open = false;
  $("modal-title").textContent = title; $("modal-body").replaceChildren();
  if (!$("modal").open) $("modal").showModal(); return $("modal-body");
}
$("close").onclick = () => $("modal").close();
$("help").onclick = $("footer-help").onclick = () => {
  const list = make("ol");
  for (const line of ["Choose a PDF from your device.",
    "Review the suggested cover, index and experiment title pages. Select any others that need a blank back.",
    "Preview both sides of each sheet, then download your separate print copy."]) list.append(make("li",line));
  const body = dialog("Help & FAQ"); body.append(list);
  for (const [question,answer] of [
    ["Which pages need a blank back?", "Choose covers, indexes and standalone title sheets you want to print on the front of a new sheet. Leave lesson pages unchecked to print their content continuously."],
    ["How do I fix a suggestion?", "Use Add blank back or uncheck Blank back added on the page card. Undo restores your last change. Page numbers in Review refer to the original PDF."],
    ["Where is my print copy?", "Choose Download print-ready PDF and look in your browser’s downloads. Open the new file and print double-sided with skip blank pages turned off."]
  ]) {
    const item = make("details"); item.append(make("summary",question),make("p",answer)); body.append(item);
  }
  const contact = make("a","Ask for help on GitHub");
  contact.href = "https://github.com/mi-rushang/LabReady/issues/new";
  contact.target = "_blank"; contact.rel = "noopener noreferrer"; body.append(contact);
  const credits = make("details"); credits.append(make("summary","Software and licenses"));
  if (document.getElementById("metrics-config").hasAttribute("data-env")) {
    const attribution = make("p","Labready was developed by Rushang Hajare. ");
    for (const [label,href] of [["Apache License 2.0","LICENSE"],["Developer notice","NOTICE"],["Third-party notices","THIRD_PARTY_NOTICES.md"]]) {
      const link = make("a",label); link.href = href; attribution.append(link," ");
    }
    credits.append(attribution);
  }
  for (const [label,href] of [["PyMuPDF 1.28.2","https://github.com/pymupdf/PyMuPDF/tree/1.28.2"],
    ["PyMuPDF license","runtime/PyMuPDF-COPYING.txt"],["Pyodide 0.29.3","https://github.com/pyodide/pyodide/tree/0.29.3"],
    ["Pyodide license","runtime/Pyodide-LICENSE.txt"],["DM Sans license","fonts/DM-License.txt"],
    ["Instrument Serif license","fonts/Instrument-License.txt"]]) {
    const link = make("a",label); link.href = href; const p = make("p"); p.append(link); credits.append(p);
  }
  body.append(credits);
  $("privacy-settings").hidden = false;
};
