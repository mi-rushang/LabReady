// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

"use strict";
function sheetNumbers() {
  if ($("sheet-filter").value === "selected") return plan.slots.filter(s=>s.role === "Special").map(s=>Math.ceil(s.output_position/2));
  return Array.from({length:Math.ceil(plan.slots.length/2)},(_,i)=>i+1);
}
function describeSlot(slot) {
  if (!slot) return ["Unprinted back","The final sheet ends on its front. This side has no PDF page.","unused"];
  if (slot.role === "Alignment blank") return ["Alignment blank","Starts original page "+slot.associated_special+" on a fresh sheet.","alignment"];
  if (slot.role === "Blank reverse") return ["Blank back","Keeps the back of original page "+slot.associated_special+" empty.","reverse"];
  if (slot.role === "Original blank reverse") return ["Original blank back","Original page "+slot.source+" supplies the blank reverse.","reverse"];
  const page = pages[slot.source-1];
  const kind = page.blank ? "Original blank page" : category(page);
  return [kind,"Original page "+slot.source+(slot.role === "Special" ? " · Blank back added" : ""),slot.role === "Special" ? "special" : "ordinary"];
}
function showSheet() {
  if (!plan) return;
  const list = sheetNumbers(), total = Math.ceil(plan.slots.length/2);
  let sheet = Number($("sheet").value);
  if (!list.includes(sheet)) sheet = list[0];
  const index = list.indexOf(sheet);
  $("sheet").value = sheet ?? ""; $("sheet").max = total; $("sheet").disabled = !list.length;
  $("sheet-of").textContent = "of "+total;
  $("sheet-range").textContent = $("sheet-filter").value === "selected" ? "Showing "+list.length+" of "+total+" sheets with selected pages." : "";
  $("prev-sheet").disabled = index<=0; $("next-sheet").disabled = index<0 || index>=list.length-1;
  const sides = $("sides"); sides.replaceChildren();
  if (!sheet) { sides.append(make("p","No selected sheets. Choose All sheets to view this print copy.","empty")); return; }
  for (const [i,side] of ["Front","Back"].entries()) {
    const slot = plan.slots[(sheet-1)*2+i], [title,why,kind] = describeSlot(slot);
    const figure = make("figure",undefined,"side "+kind);
    const header = make("div",undefined,"side-head"); header.append(make("h3",side),make("small",slot ? "PDF page "+slot.output_position : "No PDF page"));
    const preview = make(slot ? "button" : "div",undefined,"sheet-image");
    if (slot) {
      preview.setAttribute("aria-label","Enlarge output page "+slot.output_position+", "+title);
      preview.onclick = () => inspect(slot.output_position,true);
    }
    figure.append(header,preview,make("strong",title),make("figcaption",why)); sides.append(figure);
    if (!slot || slot.source === null || pages[slot.source-1].blank) {
      const symbol = make("span",slot ? "▱" : "—","paper-symbol"); symbol.setAttribute("aria-hidden","true"); preview.append(symbol,make("span",title));
    } else {
      const image = make("img"); image.alt = side+" of sheet "+sheet+", original page "+slot.source;
      preview.append(image); imageInto(image,slot.output_position,720,true);
    }
  }
}
function shiftSheet(offset) {
  const list = sheetNumbers(); $("sheet").value = list[list.indexOf(Number($("sheet").value))+offset]; showSheet();
}
$("prev-sheet").onclick = () => shiftSheet(-1);
$("next-sheet").onclick = () => shiftSheet(1);
$("sheet-filter").onchange = showSheet;
$("sheet").oninput = () => $("sheet").setCustomValidity("");
$("sheet").onchange = () => {
  if (!$("sheet").reportValidity()) return;
  if (!sheetNumbers().includes(Number($("sheet").value))) $("sheet-filter").value = "all";
  showSheet();
};
function locate() {
  const input = $("lookup"), n = input.valueAsNumber, valid = input.value && input.checkValidity();
  const position = valid && plan.mapping[n]; sheetTarget = position ? Math.ceil(position/2) : null;
  $("location").textContent = !valid ? "Enter an original page from 1 to "+pages.length+"." :
    position ? "Original "+n+" is PDF page "+position+", "+(position%2?"front":"back")+" of sheet "+sheetTarget+(selected.has(n)?" · Selected.":".") :
      "Original "+n+" was removed as a confirmed blank.";
  $("jump").hidden = !position;
}
$("lookup").oninput = locate;
$("jump").onclick = () => {
  if (!sheetNumbers().includes(sheetTarget)) $("sheet-filter").value = "all";
  $("sheet").value = sheetTarget; showSheet(); $("sheet").focus();
};
function showMapping() {
  if (plan && $("mapping-panel").open) $("mapping").replaceChildren(table(["Original","PDF page","Status"],pages.map(p=>{
    const position = plan.mapping[p.number]; return [p.number,position ?? "—",position ? plan.slots[position-1].role : "Removed blank"];
  })));
}
$("mapping-panel").ontoggle = showMapping;
function showResult() {
  const total = plan.slots.length, metrics = $("print-summary");
  metrics.replaceChildren();
  for (const [number,label] of [[Math.ceil(total/2),"Double-sided sheets"],[total,"Final PDF pages"],[pages.length,"Original pages"]]) {
    const cell = make("div"); cell.append(make("strong",number),make("span",label)); metrics.append(cell);
  }
  $("ready-file").textContent = filename;
  $("verified").textContent = selected.size ? selected.size+(selected.size===1 ? " blank back verified" : " blank backs verified") : "Original content verified";
  document.querySelectorAll(".checks li").forEach((li,i)=>li.hidden = !selected.size && i<2);
  $("lookup").max = pages.length; $("sheet").max = Math.ceil(total/2);
  const alignment = plan.slots.filter(s=>s.role==="Alignment blank").length;
  $("stats").replaceChildren(table(["Measure","Pages"],[["Selected originals",selected.size],["Existing blanks removed",plan.removed],
    ["Alignment blanks added",alignment],["Blank backs added",plan.inserted-alignment],["Originals reused as blank backs",plan.slots.filter(s=>s.role==="Original blank reverse").length]]));
  showStep(2); showSheet(); locate(); showMapping();
}
$("prepare").onclick = async () => {
  if (processing || $("prepare").disabled) return;
  clearError(); if (plan && downloadUrl) { status(""); showResult(); return; }
  busy(true); status("Getting your print copy ready and checking each sheet…");
  const started = performance.now();
  const counts = {original_page_count:pages.length,selected_page_count:selected.size};
  const retained = suggestions.filter(n=>selected.has(n)).length;
  window.printMetrics?.track("review_completed",{...counts,automatically_detected_count:suggestions.length,
    manually_added_count:selected.size-retained,manually_removed_count:suggestions.length-retained});
  window.printMetrics?.track("pdf_generation_started",counts);
  try {
    const {plan:validated,data} = await call("export",choices());
    downloadUrl = URL.createObjectURL(new Blob([data],{type:"application/pdf"}));
    plan = validated;
    const totals = {output_page_count:plan.slots.length,physical_sheet_count:Math.ceil(plan.slots.length/2)};
    window.printMetrics?.track("pdf_generated",{...counts,...totals,processing_time_ms:Math.round(performance.now()-started),
      existing_blanks_removed:plan.removed,alignment_blanks_inserted:plan.slots.filter(s=>s.role==="Alignment blank").length,
      reverse_blanks_inserted:plan.slots.filter(s=>s.role==="Blank reverse").length});
    const base = filename.replace(/\.pdf$/i,"").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").trim().replace(/[. ]+$/,"") || "Manual";
    $("download").href = downloadUrl; $("download").download = base+" - Print Ready.pdf";
    status(""); showResult();
    window.printMetrics?.track("preview_generated",totals);
  } catch (error) {
    if (!plan) window.printMetrics?.track("pdf_generation_failed",{sanitized_error_code:"generation_failed",processing_time_ms:Math.round(performance.now()-started)});
    invalidateOutput(); status(""); console.warn(error);
    report(new Error("The print copy could not be verified. Review your pages and try again. If it fails again, try an unlocked copy of the original PDF."));
  } finally { busy(false); }
};
$("edit").onclick = () => { clearError(); status(""); showStep(1); };
$("download").onclick = event => {
  if (!plan || !downloadUrl) { event.preventDefault(); report(new Error("Preview the print copy again before downloading.")); return; }
  status("Download requested. Check your browser’s downloads. You can use the download button again.");
  if ($("feedback").hidden) {
    $("feedback").hidden = false;
    $("vote-options").hidden = !$("usage-totals").checked;
    for (const button of document.querySelectorAll("[data-vote]")) button.disabled = false;
  }
  window.printMetrics?.track("pdf_download_clicked",{output_page_count:plan.slots.length});
};
for (const button of document.querySelectorAll("[data-vote]")) button.onclick = async () => {
  if (!$("usage-totals").checked) {
    $("vote-options").hidden = true;
    $("vote-state").textContent = "You can leave feedback using the link below.";
    return;
  }
  const ratedPlan = plan;
  const buttons = document.querySelectorAll("[data-vote]");
  for (const option of buttons) option.disabled = true;
  try {
    const response = await fetch("/api/count",{method:"POST",body:"print_copy_" + button.dataset.vote,credentials:"omit",referrerPolicy:"no-referrer"});
    if (!response.ok) throw new Error("Feedback unavailable");
    if (ratedPlan !== plan) return;
    $("vote-options").hidden = true;
    $("vote-state").textContent = "Thank you for your feedback.";
  } catch {
    if (ratedPlan !== plan) return;
    $("vote-state").textContent = "Couldn’t send your answer. Try again or leave feedback on GitHub.";
    for (const option of buttons) option.disabled = false;
  }
};
