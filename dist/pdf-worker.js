// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

// One worker owns one document. Terminating it releases its files and Python heap.
importScripts("runtime/pyodide.js");
const runtime = new URL("runtime/", self.location.href).href;
const wheel = "pymupdf-1.28.2-cp313-abi3-pyemscripten_2025_0_wasm32.whl";
let initialization;
async function startPython() {
  const py = await loadPyodide({indexURL: runtime});
  await py.loadPackage(runtime + wheel);
  py.FS.mkdirTree("/home/pyodide/organizer");
  await Promise.all(["organizer/__init__.py", "organizer/detection.py", "organizer/layout.py",
    "organizer/pdf.py", "bridge.py"].map(async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error("Could not load the PDF engine. Reload the page and try again.");
    py.FS.writeFile("/home/pyodide/" + path, await response.text());
  }));
  py.runPython("from bridge import Workspace");
  return py;
}
function takeBytes(proxy) {
  try { return proxy.toJs().slice().buffer; }
  finally { proxy.destroy(); }
}
async function handle({id, action, args}) {
  try {
    initialization ??= startPython();
    const py = await initialization;
    let value;
    if (action === "open") {
      self.postMessage({id,phase:"Finding covers, indexes and experiment titles"});
      py.globals.set("upload", new Uint8Array(args.data));
      try { value = JSON.parse(py.runPython("doc = Workspace(bytes(upload))\ndoc.describe()")); }
      finally { py.globals.delete("upload"); }
    } else if (action === "count" || action === "export") {
      py.globals.set("selection", args.selected);
      py.globals.set("optimize", args.optimize);
      if (action === "count") {
        value = JSON.parse(py.runPython("doc.summary(selection.to_py(), optimize)"));
      } else {
        const plan = JSON.parse(py.runPython("doc.prepare(selection.to_py(), optimize)"));
        const data = takeBytes(py.runPython("doc.output"));
        self.postMessage({id, value: {plan, data}}, [data]);
        return;
      }
    } else if (action === "text") {
      py.globals.set("number", args.number);
      value = py.runPython("doc.evidence[number - 1].text");
    } else if (action === "image") {
      py.globals.set("number", args.number);
      py.globals.set("size", args.size);
      py.globals.set("output", Boolean(args.output));
      value = takeBytes(py.runPython("doc.image(number, size, output)"));
      self.postMessage({id, value}, [value]);
      return;
    } else throw new Error("Unknown document action.");
    self.postMessage({id, value});
  } catch (error) {
    const lines = String(error.message || error).trim().split("\n");
    self.postMessage({id, error: lines.at(-1).replace(/^ValueError: /, "")});
  }
}
self.onmessage = event => handle(event.data);
