// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

// Run after a production build with a synthetic origin and token.
import assert from "node:assert/strict";
import {getPlatformProxy} from "wrangler";
import worker,{flushTotals} from "../totals-worker.js";

const origin="https://studio.example.test";
const platform=await getPlatformProxy({persist:false});
try {
  const db=platform.env.TOTALS;
  async function post(action,requestOrigin=origin){
    const request=new Request(origin+"/api/count",{method:"POST",body:action,
      headers:{origin:requestOrigin,"sec-gpc":"1","content-length":String(action.length)}});
    return (await worker.fetch(request,platform.env)).status;
  }
  assert.equal(await post("private.pdf"),400);
  assert.equal(await post("pdf_loaded","https://preview.example"),403);
  await Promise.all([1,2,3].map(async ()=>assert.equal(await post("app_opened"),204)));
  const result=await db.prepare("SELECT SUM(total) AS n FROM pending_usage_totals").first();
  assert.equal(result.n,3);
  // Consolidate even if this test straddles a five-minute boundary.
  await db.exec("DELETE FROM pending_usage_totals");
  assert.equal(await post("pdf_generated"),204);
  await db.exec("UPDATE pending_usage_totals SET bucket=300,total=3");
  const packets=[];
  const settings={host:"https://us.i.posthog.com",key:"phc_QAonly"};
  const fakeSend=async(url,options)=>{
    assert.equal(url,settings.host+"/batch/");
    packets.push(JSON.parse(options.body));
    return new Response(null,{status:packets.length===1?503:200});
  };
  await assert.rejects(flushTotals(db,settings,fakeSend),/503/);
  await flushTotals(db,settings,fakeSend);
  assert.deepEqual(packets[1],packets[0]);
  const [event]=packets[1].batch;
  assert.equal(event.event,"labready_usage_total");
  assert.equal(event.properties.action,"pdf_generated");
  assert.equal(event.properties.count,3);
  assert.equal(event.properties.distinct_id,"labready-aggregate");
  assert.equal(event.timestamp,"1970-01-01T00:05:00.000Z");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM pending_usage_totals").first()).n,0);
  console.log("PASS: automatic counters, bounded inputs, concurrent writes and retryable PostHog totals.");
} finally {await platform.dispose()}
