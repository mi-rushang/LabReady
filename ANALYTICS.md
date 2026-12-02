# Labready usage analytics

## View the production report in Cloudflare

Open **Storage & databases → D1 SQL Database → labready-usage → Console** in your Cloudflare account. Run this query to see daily totals (UTC). The first accepted opt-in event creates the tables. Dates without events have no row.

```sql
SELECT * FROM daily_report ORDER BY day DESC LIMIT 30;
```

For a device breakdown and the number of events at each workflow step, run the following query.

```sql
SELECT device, event, SUM(occurrences) AS total
FROM daily_events WHERE day >= date('now','-29 days')
GROUP BY device, event ORDER BY device, event;
```

Opens count consenting visits, including refreshes. The export failure percentage uses completed attempts (successes plus failures). Average export seconds and page totals use validated exports. The corrected review percentage counts reviews with a manual addition or removal. Download clicks measure a button press. These totals cannot identify unique students or link several steps to one person. Blocked and interrupted requests can reduce the totals.

The shared production URL uses Cloudflare only. Its write-only endpoint updates daily counters. The report is private to people with D1 access in your account. Mark your browser with `?internal=1` before using the app to exclude your own activity. [Cloudflare D1 dashboard](https://developers.cloudflare.com/d1/get-started/)

## Optional PostHog on separately configured installations

### Create the project

1. Create a PostHog Cloud account, choose the US or EU region, and create a project for this app. Start with Product Analytics. Keep replay, surveys, automatic event collection and exception tracking off. Use a project accessible only to you or explicitly authorized collaborators.
2. In **Settings → Project** copy the **project token** (public ingestion key beginning with `phc_`). Use `https://us.i.posthog.com` or `https://eu.i.posthog.com` to match your account. The frontend needs no personal API token, administrative credentials or Cloudflare access token.
3. Put the public token in the production **build** variable `POSTHOG_KEY`, region in `POSTHOG_HOST`, `APP_ENV=production`, and the exact production HTTPS origin in `SITE_ORIGIN`. The local template is `.env.example`. Rebuild after changing values. An empty key or a mismatched origin disables analytics. Set usage/billing limits in your account before enabling traffic. [SDK configuration](https://posthog.com/docs/libraries/js/config) · [Pricing](https://posthog.com/pricing)
4. For developer or demonstration sessions, open the production URL with `?internal=1` **before** using the app. This marks that origin in local storage until site data is cleared. Do not opt in from an unmarked developer browser. Test instrumentation with the isolated browser suite or a separate staging PostHog project. Real visitors opt in through **Privacy and usage sharing**.
5. In PostHog **Activity → Live events**, check the event sequence after your first authorized, consenting release test in a staging project. Check the event properties. The local test uses a fake token and never sends events to your account.

## Event contract

All events include `app_version`, `environment`, `device_category` (mobile-like or desktop-like viewport/input) and `sample_document=false`. These are app-provided values. The public app has no sample workflow or feedback submission, so `sample_pdf_used` and `feedback_submitted` are intentionally absent. User-uploaded files cannot reliably be distinguished from personal test fixtures without inspecting identity; mark test browsers internal. There is no evidence that every consenting visitor is a student.

| Event | Trigger and allowed workflow properties |
| --- | --- |
| app_opened | Once per active analytics frame after consent; no document properties |
| pdf_loaded | Successful local open; original_page_count, document_type |
| pdf_load_failed | Rejected open; sanitized_error_code (locked_or_empty or unreadable) |
| detection_completed | Metadata available; original_page_count, document_type, automatically_detected_count, existing_blanks_detected, detection_time_ms |
| review_completed | User commits a new export; original_page_count, selected_page_count, automatically_detected_count, manually_added_count, manually_removed_count |
| pdf_generation_started | Fresh export request; original_page_count, selected_page_count |
| pdf_generated | Validated bytes returned and download Blob created; original_page_count, output_page_count, selected_page_count, existing_blanks_removed, alignment_blanks_inserted, reverse_blanks_inserted, physical_sheet_count, processing_time_ms |
| pdf_generation_failed | Fresh generation did not produce a usable validated result; processing_time_ms and sanitized_error_code=generation_failed |
| preview_generated | New validated output displayed; output_page_count, physical_sheet_count |
| pdf_download_clicked | Each valid click on the download link; output_page_count |

Detection time runs from the worker’s analysis notification to receipt and handling of page metadata, excluding engine initialization. Processing time measures a new export request through availability of its validated Blob. Document type is a coarse text-layer heuristic over nonblank pages: all readable, none readable, some readable, or unknown for an all-blank file. There is no OCR or scan identification guarantee. Manual counts are the final set difference from suggestions. Preview-only navigation and page-plan updates do not count as exports. Re-editing and generating a different copy legitimately counts again.

## Build a private dashboard

Open **Dashboards → New dashboard → Blank**, name it **Labready adoption**, and restrict project or dashboard access to the intended viewers. In **Share**, leave public sharing and embedding disabled. Verify a signed-out visitor cannot open it. Use **New insight → Trends** for counts, **Funnels** for conversion, and **SQL** for ratios or percentiles. Save each insight to this dashboard. Set the same date range and timezone on all cards. Apply event property filters `environment = production` and `sample_document = false` to all series and funnel steps. SQL insights need their own WHERE clause. [Dashboards](https://posthog.com/docs/product-analytics/dashboards) · [Dashboard sharing](https://posthog.com/docs/product-analytics/sharing)

| Card | Configuration / calculation |
| --- | --- |
| Estimated visitors | Trends → app_opened → Unique users. Label it **Consenting page visits (estimated visitors)**. Refreshes or consent cycles create fresh IDs; blocked and opted-out users are absent. |
| PDF load attempts | Trends → totals of pdf_loaded and pdf_load_failed, formula A+B. Abandoned loads can be missing. |
| Processing attempts / successful PDFs | Two total-event series: pdf_generation_started and pdf_generated. |
| Failure rate | Trends → A = pdf_generation_failed totals; B = pdf_generation_started totals; formula 100*A/B. Omit periods with B=0. A closed tab can leave an unmatched start. |
| Original pages processed | pdf_generated → aggregation **sum of event property** original_page_count. Counts work per successful export. |
| Blank pages inserted | Two pdf_generated property sums: alignment_blanks_inserted and reverse_blanks_inserted; formula A+B. |
| Existing blanks removed | pdf_generated → sum of existing_blanks_removed. |
| Export time | SQL query below for median and p95 in milliseconds. |
| Mobile vs desktop | app_opened unique users or pdf_generated totals, broken down by device_category. Label the unit. |
| Automatic suggestion use | review_completed totals. For reviews accepting at least one suggestion, filter via SQL expression automatically_detected_count > manually_removed_count. Divide by all completed reviews for a percentage. |
| Manual correction rate | Count reviews with manually_added_count > 0 OR manually_removed_count > 0, divided by all review_completed events. |
| Daily and weekly usage | app_opened unique users and pdf_generated totals. Save two time-series insights with day and week intervals. |
| Visit → validated generation | Ordered funnel app_opened → pdf_generated, unique users, 24-hour window. |
| Generation → download request | Ordered funnel pdf_generated → pdf_download_clicked, unique users, same window. |

For SQL insights paste these examples into **New insight → SQL**. Adjust the 30-day interval when comparing time periods.

```sql
SELECT count() AS exports,
       quantile(0.5)(toFloat64(properties.processing_time_ms)) AS median_ms,
       quantile(0.95)(toFloat64(properties.processing_time_ms)) AS p95_ms
FROM events
WHERE event = 'pdf_generated' AND timestamp >= now() - INTERVAL 30 DAY
  AND properties.environment = 'production' AND properties.sample_document = false
```

```sql
SELECT count() AS reviews,
       100.0 * countIf(toInt64(properties.manually_added_count) > 0 OR
                       toInt64(properties.manually_removed_count) > 0) / nullIf(count(),0) AS corrected_percent,
       100.0 * countIf(toInt64(properties.automatically_detected_count) >
                       toInt64(properties.manually_removed_count)) / nullIf(count(),0) AS suggestion_use_percent
FROM events
WHERE event = 'review_completed' AND timestamp >= now() - INTERVAL 30 DAY
  AND properties.environment = 'production' AND properties.sample_document = false
```

Use funnels as an estimate across ephemeral browser IDs. They cannot tie a particular click to a particular PDF, establish physical printing, or measure repeat people across visits. Publish results with the date range, opt-in basis and denominator. Manual corrections can reflect preference; evaluating detector precision and recall requires independently labelled ground-truth manuals. [PostHog funnels](https://posthog.com/docs/product-analytics/funnels)
