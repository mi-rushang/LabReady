"use strict";
const $ = id => document.getElementById(id);
function selectionMode() { return $("mode-picker").querySelector("input:checked").value; }
const make = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
let worker, sequence = 0, pending = new Map(), pages = [], selected = new Set();
let filename, plan, downloadUrl, rangeStart = 0, countVersion = 0, sheetTarget = 1;
const images = new Map();
function stopWorker() {
  worker?.terminate();
  for (const {reject} of pending.values()) reject(new DOMException("Document closed", "AbortError"));
  pending.clear();
  for (const url of images.values()) URL.revokeObjectURL(url);
  images.clear();
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = null;
}
function call(action, args = {}, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, {resolve, reject});
    worker.postMessage({id, action, args}, transfer);
  });
}
function report(error) {
  if (error.name === "AbortError") return;
  $("error").textContent = error.message || String(error);
  $("error").hidden = false;
}
function clearError() { $("error").hidden = true; }
function status(message) { $("status").textContent = message; }
function showStep(step) {
  ["start", "review", "result"].forEach((id, index) => {
    $(id).hidden = index !== step;
    const item = document.querySelectorAll(".steps li")[index];
    if (index === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  document.title = ["Choose PDF", "Review pages", "Print copy"][step] + " · Smart PDF Print Organizer";
  $("main").focus({preventScroll:true});
  window.scrollTo(0, 0);
}
function busy(value) {
  for (const id of ["start","review","result"]) $(id).inert = value;
}
async function openFile(file) {
  clearError(); busy(true);
  status("Opening the PDF tools and reading your pages. The first visit takes a little longer.");
  try {
    stopWorker();
    worker = new Worker("pdf-worker.js");
    worker.onmessage = ({data}) => {
      const request = pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error)); else request.resolve(data.value);
    };
    worker.onerror = () => {
      const error = new Error("The PDF tools could not start. Reload the page and try again.");
      for (const request of pending.values()) request.reject(error);
      pending.clear();
    };
    const data = await file.arrayBuffer();
    pages = await call("open", {data}, [data]);
    filename = file.name;
    $("document-label").textContent = filename + " · " + pages.length + " original pages";
    const sparse = pages.filter(p => !p.blank && p.text_chars < 20).map(p => p.number);
    $("sparse").hidden = !sparse.length;
    $("sparse").textContent = "Little readable text on original pages " + sparse.slice(0,20).join(", ") +
      (sparse.length > 20 ? "…" : "") + ". Check these thumbnails and select title pages yourself.";
    $("mode-hybrid").checked = true; $("optimize").checked = true; $("view").value = "Thumbnails";
    rangeStart = 0; showStep(1); resetSelection();
  } catch (error) { stopWorker(); showStep(0); report(error); }
  finally { busy(false); status(""); $("file").value = ""; }
}
async function openSample(path, name) {
  clearError(); busy(true); status("Opening the sample manual…");
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error("The sample could not be opened. Choose a PDF or try again.");
    await openFile(new File([await response.blob()], name, {type:"application/pdf"}));
  } catch (error) { busy(false); status(""); report(error); }
}
$("choose").onclick = () => $("file").click();
$("file").onchange = () => { if ($("file").files.length) openFile($("file").files[0]); };
$("sample").onclick = () => openSample("sample.pdf","Sample lab manual.pdf");
fetch("local-manuals.json").then(response => response.json()).then(items => {
  for (const {name, path, title} of items) {
    const button = make("button",title,"text-btn");
    button.onclick = () => openSample(path,name); $("local-samples").append(button);
  }
}).catch(() => {});
for (const name of ["dragover","dragleave","drop"]) $("drop").addEventListener(name, event => {
  event.preventDefault(); $("drop").classList.toggle("dragging", name === "dragover");
  if (name === "drop" && !$("start").inert && event.dataTransfer.files.length) openFile(event.dataTransfer.files[0]);
});
document.querySelectorAll(".change").forEach(button => button.onclick = () => {
  stopWorker(); pages = []; plan = null; selected.clear(); $("gallery").replaceChildren();
  $("sides").replaceChildren(); $("mapping").replaceChildren(); $("modal-body").replaceChildren();
  clearError(); status(""); showStep(0);
});
function resetSelection() {
  const mode = selectionMode();
  selected = new Set(mode === "Manual" ? [] : pages.filter(p => p.detection).map(p => p.number));
  const automatic = mode === "Automatic";
  $("numbers").disabled = automatic; $("apply").disabled = automatic;
  updateCount(); drawGallery();
}
function choices() { return {selected: [...selected].sort((a,b) => a-b), optimize: $("optimize").checked}; }
async function updateCount() {
  const version = ++countVersion;
  clearError(); $("numbers").value = choices().selected.join(", ");
  $("selection-total").textContent = selected.size + (selected.size === 1 ? " page selected" : " pages selected");
  $("prepare").disabled = true;
  try {
    const count = await call("count",choices());
    if (version !== countVersion) return;
    $("plan-count").textContent = count ? "Your print copy will have " + count + " pages." :
      "All pages are removable blanks. Select a page or turn off blank optimization.";
    $("prepare").disabled = !count;
  } catch (error) { report(error); }
}
$("mode-picker").onchange = resetSelection; $("optimize").onchange = updateCount;
$("apply").onclick = () => {
  const next = new Set(), raw = $("numbers").value.trim();
  for (const part of raw ? raw.split(",") : []) {
    const range = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    const first = Number(range?.[1]), last = Number(range?.[2] || first);
    if (!range || first < 1 || last > pages.length || last < first) {
      report(new Error("Enter page numbers or ranges from 1 to " + pages.length + ", separated by commas."));
      $("numbers").focus(); return;
    }
    for (let number = first; number <= last; number++) next.add(number);
  }
  selected = next; updateCount(); drawGallery();
};
$("numbers").onkeydown = event => { if (event.key === "Enter") $("apply").click(); };
async function imageInto(image, number, size, output = false) {
  const key = [number,size,output].join("-");
  try {
    let url = images.get(key);
    if (!url) {
      const data = await call("image",{number,size,output});
      if (!image.isConnected) return;
      url = URL.createObjectURL(new Blob([data],{type:"image/png"}));
      if (images.size >= 60) {
        const first = images.keys().next().value;
        URL.revokeObjectURL(images.get(first)); images.delete(first);
      }
      images.set(key,url);
    }
    image.src = url;
  } catch (error) { if (image.isConnected) report(error); }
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
function drawGallery() {
  const box = $("gallery"); box.replaceChildren();
  if ($("view").value === "Detection results") {
    const rows = pages.filter(p => p.detection).map(p => [p.number,p.detection.kind,p.detection.reasons.join(" · "),selected.has(p.number) ? "Yes" : "No"]);
    box.append(rows.length ? table(["Original page","Suggestion","Matched evidence","Selected"],rows) :
      make("p","No cover, index, or experiment title matched the detection rules."));
    return;
  }
  if (pages.length > 8) {
    const bar = make("div",undefined,"pager"), label = make("label","Show originals "), select = make("select");
    for (let i = 0; i < pages.length; i += 8) select.add(new Option((i+1) + "–" + Math.min(i+8,pages.length) + " of " + pages.length,i));
    select.value = rangeStart;
    select.onchange = () => { rangeStart = Number(select.value); drawGallery(); box.querySelector("select").focus(); };
    label.append(select); bar.append(label); box.append(bar);
  }
  const grid = make("div",undefined,"grid"); box.append(grid);
  for (const page of pages.slice(rangeStart,rangeStart+8)) {
    const card = make("article",undefined,"card"), thumb = make("button",undefined,"thumb");
    thumb.setAttribute("aria-label","Enlarge original page " + page.number);
    thumb.onclick = () => inspect(page.number);
    const image = make("img"); image.alt = "Original page " + page.number;
    const info = make("div",undefined,"card-text");
    info.append(make("h3","Page " + page.number),make("small",page.detection?.kind || (page.blank ? "Confirmed blank" : "Ordinary page")));
    const check = make("input"); check.type = "checkbox"; check.checked = selected.has(page.number);
    check.disabled = selectionMode() === "Automatic"; check.setAttribute("aria-label","Select original page " + page.number);
    const label = make("label",undefined,"check"), caption = make("span",check.checked ? "Selected" : "Select page");
    check.onchange = () => {
      if (check.checked) selected.add(page.number); else selected.delete(page.number);
      caption.textContent = check.checked ? "Selected" : "Select page"; updateCount();
    };
    label.append(check,caption); info.append(label); thumb.append(image); card.append(thumb,info); grid.append(card);
    imageInto(image,page.number,320);
  }
}
$("view").onchange = drawGallery;
function dialog(title) {
  $("modal-title").textContent = title; $("modal-body").replaceChildren();
  $("modal").showModal(); return $("modal-body");
}
$("close").onclick = () => $("modal").close();
$("help").onclick = () => {
  const list = make("ol");
  for (const line of ["Choose your PDF or try the sample manual.",
    "Review the suggested cover, index and experiment title pages. Select any others that need a blank back.",
    "Preview both sides of each sheet, then download your separate print copy."]) list.append(make("li",line));
  const body = dialog("How it works"); body.append(list);
  const credits = make("details"); credits.append(make("summary","Software and licenses"));
  for (const [label,href] of [["PyMuPDF 1.28.2","https://github.com/pymupdf/PyMuPDF/tree/1.28.2"],
    ["PyMuPDF license","runtime/PyMuPDF-COPYING.txt"],["Pyodide 0.29.3","https://github.com/pyodide/pyodide/tree/0.29.3"],
    ["Pyodide license","runtime/Pyodide-LICENSE.txt"],["DM Sans license","fonts/DM-License.txt"],
    ["Instrument Serif license","fonts/Instrument-License.txt"]]) {
    const link = make("a",label); link.href = href; const p = make("p"); p.append(link); credits.append(p);
  }
  body.append(credits);
};
async function inspect(number) {
  const body = dialog("Original page " + number), details = make("details"), image = make("img");
  const text = make("pre"); details.append(make("summary","Read extracted text"),text);
  image.alt = "Original page " + number; body.append(details,image); imageInto(image,number,1450);
  try { text.textContent = (await call("text",{number})).trim() || "This page has no extractable text."; }
  catch (error) { report(error); }
}
$("prepare").onclick = async () => {
  clearError(); busy(true); status("Arranging the sheets and checking the finished PDF…");
  try {
    const result = await call("export",choices()); plan = result.plan;
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    for (const [key,url] of images) if (key.endsWith("-true")) { URL.revokeObjectURL(url); images.delete(key); }
    downloadUrl = URL.createObjectURL(new Blob([result.data],{type:"application/pdf"}));
    $("download").href = downloadUrl; $("download").download = filename.replace(/\.pdf$/i,"") + "_print.pdf";
    const total = plan.slots.length, sheets = Math.ceil(total/2);
    $("print-summary").textContent = total + " output pages · " + sheets + " double-sided " + (sheets === 1 ? "sheet" : "sheets");
    $("sheet").max = sheets; $("sheet").value = 1; $("lookup").max = pages.length; $("lookup").value = 1;
    const alignment = plan.slots.filter(s => s.role === "Alignment blank").length;
    $("stats").replaceChildren(table(["Measure","Pages"],[["Original pages",pages.length],["Selected pages",selected.size],
      ["Original blanks removed",plan.removed],["Blanks added for alignment",alignment],
      ["Blank backs added",plan.inserted-alignment],["Total blanks added",plan.inserted],["Final pages",total]]));
    $("mapping").replaceChildren(table(["Original page","Output page","Status"],pages.map(p => {
      const position = plan.mapping[p.number]; return [p.number,position ?? "—",position ? plan.slots[position-1].role : "Removed blank"];
    })));
    status(""); showStep(2); showSheet(); locate();
  } catch (error) { status(""); report(error); }
  finally { busy(false); }
};
function showSheet() {
  if (!$("sheet").value || !$("sheet").checkValidity()) return;
  const number = Number($("sheet").value); $("sides").replaceChildren();
  for (const [i,label] of ["Front of sheet","Back of sheet"].entries()) {
    const slot = plan.slots[(number-1)*2+i], figure = make("figure");
    figure.append(make("h3",label)); $("sides").append(figure);
    if (!slot) { figure.append(make("figcaption","Unused back of the final sheet")); continue; }
    let description = "Original page " + slot.source;
    if (slot.role === "Special") description = "Selected original page " + slot.source;
    if (slot.role === "Blank reverse") description = "Blank back for original page " + slot.associated_special;
    if (slot.role === "Alignment blank") description = "Blank to move original page " + slot.associated_special + " to a sheet front";
    figure.append(make("figcaption","Output page " + slot.output_position + " · " + description));
    const image = make("img"); image.alt = label + ", " + description; figure.append(image);
    imageInto(image,slot.output_position,720,true);
  }
}
function locate() {
  const input = $("lookup"), number = Number(input.value), valid = input.value && input.checkValidity();
  const pos = valid && plan.mapping[number]; sheetTarget = pos ? Math.ceil(pos/2) : null;
  $("location").textContent = !valid ? "Enter an original page from 1 to " + pages.length + "." :
    pos ? "Original page " + number + " is output page " + pos + ", on the " + (pos%2 ? "front" : "back") + " of sheet " + sheetTarget + "." :
    "Original page " + number + " was removed as a confirmed blank.";
  $("jump").hidden = !pos;
}
$("sheet").oninput = showSheet; $("lookup").oninput = locate;
$("jump").onclick = () => { $("sheet").value = sheetTarget; showSheet(); $("sheet").focus(); };
$("edit").onclick = () => { clearError(); showStep(1); };
