export const productionOrigin = "https://labready.mailrushang-official.workers.dev";
// Apply the same typed contract in the browser and the metrics receiver.
const pages = ["original_page_count","document_type"];
const selection = ["selected_page_count","automatically_detected_count","manually_added_count","manually_removed_count"];
const result = ["original_page_count","output_page_count","selected_page_count","physical_sheet_count","existing_blanks_removed","alignment_blanks_inserted","reverse_blanks_inserted"];
const schema = new Map(Object.entries({
  app_opened:[], pdf_loaded:pages, pdf_load_failed:["sanitized_error_code"],
  detection_completed:[...pages,"automatically_detected_count","existing_blanks_detected","detection_time_ms"],
  review_completed:["original_page_count",...selection], pdf_generation_started:["original_page_count","selected_page_count"],
  pdf_generated:[...result,"processing_time_ms"], pdf_generation_failed:["sanitized_error_code","processing_time_ms"],
  preview_generated:["output_page_count","physical_sheet_count"], pdf_download_clicked:["output_page_count"]
}));
export function safeFields(event, fields={}, requireComplete=false) {
  if (!schema.has(event)) return null;
  const out={};
  for(const name of schema.get(event)){
    const value=fields[name];
    if(name==="document_type") { if(["text-based","image-based","mixed","unknown"].includes(value)) out[name]=value; }
    else if(name==="sanitized_error_code") { if(["locked_or_empty","unreadable","generation_failed"].includes(value)) out[name]=value; }
    else if(Number.isSafeInteger(value) && value>=0) out[name]=value;
  }
  if(requireComplete && Object.keys(out).length!==schema.get(event).length) return null;
  return out;
}
