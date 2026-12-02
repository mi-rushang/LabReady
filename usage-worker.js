import {productionOrigin, safeFields} from "./dist/analytics-schema.js";

// Each row represents a day, event and device class shared by all visitors.
const table = `CREATE TABLE IF NOT EXISTS daily_events (
  day TEXT NOT NULL, event TEXT NOT NULL, device TEXT NOT NULL,
  occurrences INTEGER NOT NULL, input_pages INTEGER NOT NULL, output_pages INTEGER NOT NULL,
  blanks_inserted INTEGER NOT NULL, blanks_removed INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL, corrected_reviews INTEGER NOT NULL,
  PRIMARY KEY (day, event, device)
) WITHOUT ROWID`;

const report = `CREATE VIEW IF NOT EXISTS daily_report AS
  SELECT day,
    SUM(CASE WHEN event='app_opened' THEN occurrences ELSE 0 END) AS consenting_opens,
    SUM(CASE WHEN event='pdf_loaded' THEN occurrences ELSE 0 END) AS files_opened,
    SUM(CASE WHEN event='pdf_load_failed' THEN occurrences ELSE 0 END) AS load_failures,
    SUM(CASE WHEN event='pdf_generated' THEN occurrences ELSE 0 END) AS successful_exports,
    SUM(CASE WHEN event='pdf_generation_failed' THEN occurrences ELSE 0 END) AS export_failures,
    ROUND(100.0 * SUM(CASE WHEN event='pdf_generation_failed' THEN occurrences ELSE 0 END) /
      NULLIF(SUM(CASE WHEN event IN ('pdf_generated','pdf_generation_failed') THEN occurrences ELSE 0 END),0),1) AS export_failure_pct,
    SUM(CASE WHEN event='pdf_download_clicked' THEN occurrences ELSE 0 END) AS download_clicks,
    SUM(input_pages) AS pages_processed, SUM(output_pages) AS pages_generated,
    SUM(blanks_inserted) AS blanks_inserted, SUM(blanks_removed) AS blanks_removed,
    ROUND(SUM(CASE WHEN event='pdf_generated' THEN elapsed_ms ELSE 0 END) /
      NULLIF(1000.0 * SUM(CASE WHEN event='pdf_generated' THEN occurrences ELSE 0 END),0),2) AS avg_export_seconds,
    ROUND(100.0 * SUM(corrected_reviews) /
      NULLIF(SUM(CASE WHEN event='review_completed' THEN occurrences ELSE 0 END),0),1) AS corrected_review_pct,
    SUM(CASE WHEN event='app_opened' AND device='mobile' THEN occurrences ELSE 0 END) AS mobile_opens
  FROM daily_events GROUP BY day`;

const increment = `INSERT INTO daily_events VALUES (date('now'),?,?,1,?,?,?,?,?,?)
  ON CONFLICT(day,event,device) DO UPDATE SET
    occurrences=occurrences+1, input_pages=input_pages+excluded.input_pages,
    output_pages=output_pages+excluded.output_pages, blanks_inserted=blanks_inserted+excluded.blanks_inserted,
    blanks_removed=blanks_removed+excluded.blanks_removed, elapsed_ms=elapsed_ms+excluded.elapsed_ms,
    corrected_reviews=corrected_reviews+excluded.corrected_reviews`;

async function record(db, event, device, fields) {
  const result = event === "pdf_generated" ? fields : {};
  const corrected = event === "review_completed" && (fields.manually_added_count > 0 || fields.manually_removed_count > 0);
  const update = db.prepare(increment).bind(event, device, result.original_page_count ?? 0,
    result.output_page_count ?? 0, (result.alignment_blanks_inserted ?? 0) + (result.reverse_blanks_inserted ?? 0),
    result.existing_blanks_removed ?? 0, result.processing_time_ms ?? fields.detection_time_ms ?? 0, Number(corrected));
  try {
    await update.run();
  } catch (error) {
    if (!String(error).includes("no such table: daily_events")) throw error;
    await db.batch([db.prepare(table), db.prepare(report), update]);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== productionOrigin || url.pathname !== "/api/usage" || url.search) return new Response(null,{status:404});
    if (request.method !== "POST") return new Response(null,{status:405,headers:{Allow:"POST"}});
    if (request.headers.get("origin") !== productionOrigin || request.headers.get("sec-gpc") === "1" ||
        request.headers.get("dnt") === "1") return new Response(null,{status:403});
    if (request.headers.get("content-type") !== "application/json") return new Response(null,{status:415});
    const size = Number(request.headers.get("content-length"));
    if (size < 1 || size > 2048) return new Response(null,{status:413});
    let packet;
    try { packet = await request.json(); } catch { return new Response(null,{status:400}); }
    if (!packet || !["mobile","desktop"].includes(packet.device) || !packet.fields ||
        typeof packet.fields !== "object" || Array.isArray(packet.fields)) return new Response(null,{status:400});
    const fields = safeFields(packet.event, packet.fields, true);
    if (!fields || Object.keys(packet).length !== 3 || Object.keys(fields).length !== Object.keys(packet.fields).length ||
        Object.values(fields).some(value => typeof value === "number" && value > 1000000000))
      return new Response(null,{status:400});
    await record(env.USAGE, packet.event, packet.device, fields);
    return new Response(null,{status:204});
  }
};
