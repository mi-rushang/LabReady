/*!
 * SPDX-FileCopyrightText: 2026 Rushang Hajare
 * SPDX-License-Identifier: Apache-2.0
 */

import config from "./.wrangler/totals-config.json" with {type:"json"};
import {safeFields} from "./dist/analytics-schema.js";

const createTable = `CREATE TABLE IF NOT EXISTS pending_usage_totals (
  bucket INTEGER NOT NULL, action TEXT NOT NULL, total INTEGER NOT NULL,
  batch_id TEXT NOT NULL, PRIMARY KEY(bucket, action)
) WITHOUT ROWID`;

async function addCount(db, action) {
  // The database clock assigns the bucket at execution time. Closed buckets stay immutable.
  const update = db.prepare(`INSERT INTO pending_usage_totals VALUES (
    (unixepoch()/300)*300, ?, 1, ?)
    ON CONFLICT(bucket,action) DO UPDATE SET total=total+1`).bind(action,crypto.randomUUID());
  try {
    await update.run();
  } catch (error) {
    if (!String(error).includes("no such table: pending_usage_totals")) throw error;
    await db.batch([db.prepare(createTable),update]);
  }
}

export async function flushTotals(db, settings, send=fetch) {
  await db.prepare(createTable).run();
  const {results} = await db.prepare(`SELECT * FROM pending_usage_totals
    WHERE bucket < (unixepoch()/300)*300 ORDER BY bucket,action LIMIT 100`).all();
  if (!results.length) return;
  const batch = results.map(row => ({
    event:"labready_usage_total", uuid:row.batch_id,
    timestamp:new Date(row.bucket*1000).toISOString(),
    properties:{distinct_id:"labready-aggregate", $process_person_profile:false, $geoip_disable:true,
      $insert_id:row.batch_id, action:row.action, count:row.total, environment:"production"}
  }));
  const response = await send(settings.host+"/batch/", {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({api_key:settings.key,batch})});
  if (!response.ok) throw Error("PostHog batch returned HTTP "+response.status);
  await db.batch(results.map(row=>db.prepare(
    "DELETE FROM pending_usage_totals WHERE bucket=? AND action=? AND batch_id=?"
  ).bind(row.bucket,row.action,row.batch_id)));
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    if(config.env!=="production" || !config.key || url.origin!==config.origin ||
       url.pathname!=="/api/count" || url.search) return new Response(null,{status:404});
    if(request.method!=="POST") return new Response(null,{status:405,headers:{Allow:"POST"}});
    if(request.headers.get("origin")!==url.origin) return new Response(null,{status:403});
    if(request.headers.get("content-type")!=="text/plain;charset=UTF-8") return new Response(null,{status:415});
    const length=Number(request.headers.get("content-length"));
    if(length<1 || length>32) return new Response(null,{status:413});
    const action=await request.text();
    if(!safeFields(action)) return new Response(null,{status:400});
    await addCount(env.TOTALS,action);
    return new Response(null,{status:204});
  },
  async scheduled(controller,env) {
    if(config.env==="production" && config.key) await flushTotals(env.TOTALS,config);
  }
};
