import assert from "node:assert/strict";
import {getPlatformProxy} from "wrangler";
import worker from "../usage-worker.js";
import {productionOrigin} from "../dist/analytics-schema.js";

const platform = await getPlatformProxy({persist:false});
try {
  async function post(event, fields, origin=productionOrigin) {
    const body = JSON.stringify({event,device:"mobile",fields});
    const request = new Request(productionOrigin+"/api/usage", {method:"POST",body,
      headers:{origin,"content-type":"application/json","content-length":String(Buffer.byteLength(body))}});
    return (await worker.fetch(request,platform.env)).status;
  }
  assert.equal(await post("app_opened",{},"https://preview.example"),403);
  assert.equal(await post("pdf_loaded",{filename:"private.pdf"}),400);
  assert.equal(await post("unknown",{}),400);
  assert.equal(await post("pdf_generated",{}),400);
  const result = {original_page_count:3,output_page_count:4,processing_time_ms:750,selected_page_count:1,
    physical_sheet_count:2,existing_blanks_removed:0,alignment_blanks_inserted:0,reverse_blanks_inserted:1};
  await Promise.all(Array.from({length:3}, async () => assert.equal(await post("pdf_generated",result),204)));
  assert.equal(await post("pdf_generation_failed",{sanitized_error_code:"generation_failed",processing_time_ms:200}),204);
  assert.equal(await post("review_completed",{manually_added_count:1,manually_removed_count:0,selected_page_count:1,
    automatically_detected_count:0,original_page_count:3}),204);
  const row = await platform.env.USAGE.prepare("SELECT * FROM daily_report").first();
  assert.equal(row.successful_exports,3);
  assert.equal(row.export_failure_pct,25);
  assert.equal(row.pages_processed,9);
  assert.equal(row.avg_export_seconds,0.75);
  assert.equal(row.corrected_review_pct,100);
  console.log("PASS: local D1 first write, concurrent counts, field and origin checks, private daily report.");
} finally {
  await platform.dispose();
}
