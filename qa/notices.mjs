// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile, readdir} from "node:fs/promises";

const repository = new URL("../", import.meta.url);
const output = new URL("public/", repository);
async function checkCopy(source, destination = source) {
  const expected = await readFile(new URL(source, repository));
  const actual = await readFile(new URL(destination, output));
  assert.deepEqual(actual, expected, destination);
}

for (const name of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]) await checkCopy(name);
for (const name of await readdir(new URL("licenses/", repository))) await checkCopy("licenses/" + name);
for (const name of ["fonts/DM-License.txt", "fonts/Instrument-License.txt",
  "runtime/PyMuPDF-COPYING.txt", "runtime/Pyodide-LICENSE.txt"]) await checkCopy("dist/" + name, name);
await checkCopy("node_modules/posthog-js/LICENSE", "vendor/PostHog-LICENSE");
const license = await readFile(new URL("LICENSE", output));
assert.equal(createHash("sha256").update(license).digest("hex"),
  "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30");
console.log("Verified the official Apache license and byte-identical attribution files in public/.");
