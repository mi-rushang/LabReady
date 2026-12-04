// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

"use strict";
const batchSize = 12;
const thumbnailQueue = new Set();
let rendering = false;
const nearViewport = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) thumbnailQueue.add(entry.target);
    else thumbnailQueue.delete(entry.target);
  }
  loadVisibleThumbnails();
}, {rootMargin:"160px"});

async function loadVisibleThumbnails() {
  if (rendering || currentStep !== 1) return;
  rendering = true;
  try {
    while (thumbnailQueue.size && currentStep === 1) {
      const image = thumbnailQueue.values().next().value;
      thumbnailQueue.delete(image);
      if (!image.isConnected) continue;
      nearViewport.unobserve(image);
      $("render-progress").textContent = "Preparing visible page previews…";
      await imageInto(image,Number(image.dataset.number),320);
    }
  } finally { rendering = false; $("render-progress").textContent = ""; }
}
const category = p => p.detection?.kind || (p.blank ? "Existing blank" : "Content page");
function updateCard(card, page) {
  const checked = selected.has(page.number);
  const input = card.querySelector("input");
  input.checked = checked;
  const label = checked ? "Blank back added" : "Add blank back";
  card.querySelector(".pick-state").textContent = label;
  input.setAttribute("aria-label", label + ", original page " + page.number + ", " + category(page));
  const note = page.blank ? (checked || !$("optimize").checked ? "Preserved" : "Will be removed") :
    page.detection ? "Suggested" : checked ? "Manual pick" : "";
  card.querySelector("small").textContent = [category(page),note].filter(Boolean).join(" · ");
}
function filteredPages() {
  if (activeFilter === "selected") return pages.filter(p => selected.has(p.number));
  if (activeFilter === "blank") return pages.filter(p => p.blank);
  return pages;
}
function drawGallery(focusPage) {
  nearViewport.disconnect(); thumbnailQueue.clear();
  const box = $("gallery"), shown = filteredPages();
  box.replaceChildren();
  rangeStart = Math.min(rangeStart, Math.max(0, Math.floor((shown.length-1)/batchSize)*batchSize));
  if (!shown.length) {
    box.append(make("p",activeFilter === "blank" ? "No confirmed blank pages in this manual." : "No blank backs added. Open All pages to add one.","empty"));
    return;
  }
  const grid = make("div",undefined,"grid"); box.append(grid);
  for (const page of shown.slice(rangeStart,rangeStart+batchSize)) {
    const card = make("article",undefined,"card"), number = page.number;
    card.id = "original-" + number; card.dataset.number = number;
    const preview = make("div",undefined,"thumb");
    const thumb = make("label"); thumb.htmlFor = "pick-"+number;
    const expand = make("button","Enlarge","expand-tag");
    expand.setAttribute("aria-label","Enlarge original page "+number); expand.onclick = () => inspect(number);
    const image = make("img"); image.alt = "Original page " + number; image.dataset.number = number;
    thumb.append(image); preview.append(thumb,expand);
    const info = make("div",undefined,"card-text");
    const checkbox = make("input"); checkbox.type = "checkbox"; checkbox.id = "pick-"+number;
    checkbox.onchange = () => togglePage(number);
    const label = make("label",undefined,"check");
    label.append(checkbox,make("span",undefined,"pick-state"));
    info.append(make("h3","Page " + number),make("small"),label);
    card.append(preview,info); grid.append(card); updateCard(card,page); nearViewport.observe(image);
  }
  if (shown.length > batchSize) {
    const bar = make("div",undefined,"pager"), label = make("label","Pages shown "), select = make("select");
    for (let i=0;i<shown.length;i+=batchSize) select.add(new Option((i+1)+"–"+Math.min(i+batchSize,shown.length)+" of "+shown.length,i));
    select.value = rangeStart;
    function showBatch(start) { rangeStart = start; drawGallery(); gridFocus(); }
    select.onchange = () => showBatch(Number(select.value));
    const previous = make("button","Previous","quiet"), next = make("button","Next","quiet");
    previous.disabled = rangeStart === 0;
    next.disabled = rangeStart + batchSize >= shown.length;
    previous.onclick = () => showBatch(rangeStart - batchSize);
    next.onclick = () => showBatch(rangeStart + batchSize);
    label.append(select); bar.append(previous,label,next); box.append(bar);
  }
  if (focusPage) $("original-"+focusPage)?.querySelector("input").focus();
}
function gridFocus() { $("gallery").querySelector("button")?.focus(); }
function refreshFilters() {
  const counts = [pages.length,selected.size,pages.filter(p=>p.blank).length];
  document.querySelectorAll("[data-filter]").forEach((button,i) => {
    button.textContent = ["All pages","Blank backs","Blanks"][i]+" ("+counts[i]+")";
    button.setAttribute("aria-pressed", String(button.dataset.filter === activeFilter));
  });
}
for (const button of document.querySelectorAll("[data-filter]")) button.onclick = () => {
  activeFilter = button.dataset.filter; rangeStart = 0; refreshFilters(); drawGallery();
};
$("page-go").onsubmit = event => {
  event.preventDefault(); const number = $("page-jump").valueAsNumber;
  let index = filteredPages().findIndex(p=>p.number === number);
  if (index < 0) { activeFilter = "all"; index = number-1; refreshFilters(); }
  rangeStart = Math.floor(index/batchSize)*batchSize; drawGallery(number);
  $("original-"+number)?.scrollIntoView({block:"center"});
};
function showEvidence() {
  if (!$("evidence").open) return;
  const rows = pages.filter(p=>p.detection).map(p=>[p.number,p.detection.kind,p.detection.reasons.join(" · ")]);
  $("reasons").replaceChildren(rows.length ? table(["Page","Suggestion","Evidence"],rows) : make("p","No automatic suggestions."));
}
$("evidence").ontoggle = showEvidence;
let countTimer;
matchMedia("(min-width:1024px)").addEventListener("change", event => { $("summary-details").open = event.matches; });
function updateCount() {
  const version = ++countVersion;
  invalidateOutput(); clearError(); refreshFilters();
  $("numbers").setCustomValidity(""); $("numbers").value = choices().selected.join(", ");
  $("undo").hidden = previousPicks === null;
  $("selection-total").textContent = selected.size + (selected.size === 1 ? " title page (blank back)" : " title pages (blank backs)");
  $("prepare").disabled = true; clearTimeout(countTimer);
  countTimer = setTimeout(async () => {
    try {
      const {count,removed,inserted} = await call("count",choices());
      if (version !== countVersion) return;
      const stats = $("live-stats"); stats.replaceChildren();
      for (const [label,value] of [["Original pages",pages.length],["Final pages",count],["Double-sided sheets",Math.ceil(count/2)],["Blanks removed",removed],["Blanks added",inserted]]) {
        stats.append(make("dt",label),make("dd",value));
      }
      $("plan-count").textContent = count ? "" : "Every page is a removable blank. Select a page or keep existing blanks.";
      $("prepare").disabled = !count;
    } catch (error) { if (version === countVersion) report(error); }
  },35);
}
function refreshSelection() {
  if (activeFilter === "selected") drawGallery();
  else for (const card of document.querySelectorAll("#gallery .card")) updateCard(card,pages[Number(card.dataset.number)-1]);
  updateCount();
}
function togglePage(number) {
  previousPicks = new Set(selected);
  if (selected.has(number)) selected.delete(number); else selected.add(number);
  const hadFocus = document.activeElement?.closest("#gallery");
  refreshSelection();
  status("Page " + number + (selected.has(number) ? " will have a blank back." : " no longer has a blank back.") + " Undo is available.");
  if (hadFocus && activeFilter === "selected") {
    $("undo").focus();
  }
}
function replacePicks(next, message) {
  if (next.size === selected.size && [...next].every(n=>selected.has(n))) return;
  previousPicks = selected; selected = next; refreshSelection(); status(message+" Undo is available.");
}
$("clear").onclick = () => replacePicks(new Set(),"Selection cleared.");
$("restore").onclick = () => replacePicks(new Set(suggestions),"Automatic suggestions restored.");
$("undo").onclick = () => {
  if (!previousPicks) return;
  selected = previousPicks; previousPicks = null; refreshSelection(); status("Selection restored."); $("clear").focus();
};
$("optimize").onchange = refreshSelection;
$("pick-numbers").onclick = () => { $("advanced").open = true; $("numbers").focus(); };
function applyNumbers(add) {
  const raw = $("numbers").value.trim(), values = new Set();
  for (const part of raw.split(",")) {
    const range = part.trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    const first = Number(range?.[1]), last = Number(range?.[2] || first);
    if (!range || first < 1 || last > pages.length || last < first) {
      $("numbers").setCustomValidity("Enter numbers or increasing ranges from 1 to "+pages.length+". Use Clear selection to remove every pick.");
      $("numbers").reportValidity(); return;
    }
    for (let number = first; number <= last; number++) values.add(number);
  }
  replacePicks(add ? new Set([...selected,...values]) : values,"Page numbers applied.");
  $("numbers").value = choices().selected.join(", ");
}
$("numbers").oninput = () => $("numbers").setCustomValidity("");
$("apply").onclick = () => applyNumbers(false); $("add").onclick = () => applyNumbers(true);
$("numbers").onkeydown = event => { if (event.key === "Enter") applyNumbers(false); };

function inspect(number, output = false) {
  const title = (output ? "Output page " : "Original page ") + number;
  const body = dialog(title), actions = make("div",undefined,"actions");
  const limit = output ? plan.slots.length : pages.length;
  for (const [label,offset] of [["Previous",-1],["Next",1]]) {
    const button = make("button",label,"quiet"); button.disabled = number+offset<1 || number+offset>limit;
    button.onclick = () => { inspect(number+offset,output); $("close").focus(); }; actions.append(button);
  }
  const zoom = make("button","Zoom in","quiet"); actions.append(zoom);
  const viewport = make("div",undefined,"zoom-view"), image = make("img"); image.alt = title; viewport.append(image);
  zoom.onclick = () => { const large = viewport.classList.toggle("zoomed"); zoom.textContent = large ? "Zoom out" : "Zoom in"; };
  body.append(actions);
  if (!output) {
    const pick = make("button",selected.has(number) ? "Remove blank back" : "Add blank back","quiet");
    pick.onclick = () => { togglePage(number); pick.textContent = selected.has(number) ? "Remove blank back" : "Add blank back"; };
    actions.append(pick);
    const details = make("details"), text = make("pre");
    details.append(make("summary","Read extracted text"),text); body.append(details);
    details.ontoggle = async () => {
      if (!details.open || text.textContent) return;
      try { text.textContent = (await call("text",{number})).trim() || "No extractable text."; }
      catch { text.textContent = "Text unavailable. Use the page image."; }
    };
  }
  body.append(viewport); imageInto(image,number,1450,output);
}
$("modal").onclose = () => {
  $("modal-body").replaceChildren();
  if (document.activeElement === document.body && currentStep === 1) gridFocus();
};
