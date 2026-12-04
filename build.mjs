// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

// Build from the standalone, tracked browser distribution; Python is not needed on CI.
import {readFile,writeFile,copyFile,mkdir,readdir} from "node:fs/promises";
import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));

const labreadyRelease = process.env.WORKERS_CI === "1" && process.env.WORKERS_CI_BRANCH === "main";
const env = process.env.APP_ENV || (labreadyRelease ? "production" : "development");
if (!["production","development","test"].includes(env)) throw Error("Invalid APP_ENV");
const labreadyOrigin = "https://labready.mailrushang-official.workers.dev";
const origin = process.env.SITE_ORIGIN || (labreadyRelease ? labreadyOrigin : "");
// Browsers use this public ingestion token only on Labready's production origin.
const useLabreadyProject = labreadyRelease && env === "production" && origin === labreadyOrigin;
const key = process.env.POSTHOG_KEY ?? (useLabreadyProject ? "phc_z6zBC3bVkSSocCC7T6awHQGQA5q5nweZCgC7s3bWgDHH" : "");
if (key && !/^phc_[a-zA-Z0-9]+$/.test(key)) throw Error("Expected a public phc_ project ingestion key.");
const host = process.env.POSTHOG_HOST || "https://us.i.posthog.com";
if (!["https://us.i.posthog.com","https://eu.i.posthog.com"].includes(host)) throw Error("Choose the US or EU PostHog ingestion host.");
if (origin && (new URL(origin).origin !== origin || !origin.startsWith("https://"))) throw Error("SITE_ORIGIN must be a bare HTTPS origin.");
if (key && env === "production" && !origin) throw Error("Set SITE_ORIGIN to restrict production analytics.");
const files = ["index.html","mark.svg","studio.css","studio.js","review.js","sheets.js","pdf-worker.js","bridge.py",
  "analytics.js","analytics-frame.html","analytics-frame.js","analytics-schema.js","robots.txt","_headers",
  ...["__init__","detection","layout","pdf"].map(n=>"organizer/"+n+".py"),
  ...["DM-License.txt","DM-Sans.ttf","Instrument-Italic.ttf","Instrument-License.txt","Instrument-Regular.ttf"].map(n=>"fonts/"+n),
  ...["PyMuPDF-COPYING.txt","Pyodide-LICENSE.txt","pyodide-lock.json","pyodide.asm.js","pyodide.asm.wasm","pyodide.js","python_stdlib.zip",
    "pymupdf-1.28.2-cp313-abi3-pyemscripten_2025_0_wasm32.whl"].map(n=>"runtime/"+n)];
const vendor = {"vendor/posthog.js":"node_modules/posthog-js/dist/module.slim.no-external.js",
  "vendor/PostHog-LICENSE":"node_modules/posthog-js/LICENSE"};
// Only these repository notices may enter the public build.
const notices = ["LICENSE","NOTICE","THIRD_PARTY_NOTICES.md",
  ...["AGPL-3.0.txt","GPL-3.0.txt","CPython-3.13.2.txt","CPython-incorporated-software.rst",
    "Emscripten-4.0.9.txt","Emscripten-AUTHORS.txt","Pyodide-stackframe.txt","MuPDF-COPYING.txt",
    "MuPDF-third-party.rst","MuPDF-component-notices.txt","MuPDF-Droid-NOTICE.txt","MuPDF-Han-LICENSE.txt",
    "MuPDF-Noto-COPYING.txt","pdfplumber.txt","PostHog-packages.txt","fflate-0.4.8.txt"].map(name=>"licenses/"+name)];
const allowed = new Set([...files,...Object.keys(vendor),...notices]);
// Refuse stray files in an existing output folder, including credentials or test PDFs.
async function audit(dir,prefix="") {
  for (const f of await readdir(dir,{withFileTypes:true})) {
    const name=prefix+f.name;
    if (f.isDirectory()) await audit(join(dir,f.name),name+"/");
    else if (!f.isFile() || !allowed.has(name)) throw Error("Unexpected entry in build output: "+name);
  }
}
await mkdir("public",{recursive:true}); await audit("public");
for (const name of allowed) {
  await mkdir(dirname(join("public",name)),{recursive:true});
  const source = notices.includes(name) ? name : vendor[name] || join("dist",name);
  await copyFile(source,join("public",name));
}
let html = await readFile("public/index.html","utf8");
const revision = process.env.WORKERS_CI_COMMIT_SHA;
if (/^[a-f0-9]{40}$/i.test(revision || "")) {
  html = html.replace('LabReady/tree/main" id="release-source"', 'LabReady/tree/'+revision+'" id="release-source"');
}
const escape = v=>v.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;");
html=html.replace('id="metrics-config"', 'id="metrics-config" data-env="'+env+'" data-key="'+key+'" data-host="'+host+'" data-origin="'+escape(origin)+'"');
if(origin) html=html.replace("</head>",'<link rel="canonical" href="'+escape(origin)+'/"><meta property="og:url" content="'+escape(origin)+'/"></head>');
await writeFile("public/index.html",html);
await mkdir(".wrangler",{recursive:true});
await writeFile(".wrangler/totals-config.json",JSON.stringify({env,key,host,origin}));
console.log("Built "+allowed.size+" static files. Usage analytics "+(key && env==="production"?"configured":"disabled")+".");
