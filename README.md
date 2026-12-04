# Labready

Developed by [Rushang Hajare](https://github.com/mi-rushang).

Labready prepares college lab manuals for double-sided printing. Choose the title or assessment pages that need a blank back, review a sheet-by-sheet preview, and download a separate print-ready PDF. The original file stays on the user's device. [Open Labready](https://labready.mailrushang-official.workers.dev/)

![Labready upload screen with a PDF drop zone and a diagram of a title page with a blank back](docs/screenshots/upload.png)

<details>
<summary>See page selection and the finished print preview</summary>

In this example, Labready suggests the cover and index of a three-page manual. You can change either selection before generating the print copy.

![Review screen showing the cover and index selected, the content page unselected, and two blank pages to add](docs/screenshots/review.png)

The resulting five-page PDF uses three double-sided sheets. The first sheet shows the cover on the front and its blank reverse on the back.

![Print preview of the first sheet, with the verified cover, blank back, and download button](docs/screenshots/print-preview.png)

</details>

### How it works

The browser runs the Python PDF engine in a Web Worker using Pyodide and PyMuPDF. The detector proposes pages and shows its evidence. The layout planner keeps original nonblank pages in order, places each selected page on an odd page number, and gives it a blank reverse, including the final selected page. The exporter validates the generated PDF before offering it for download.

The static frontend and PDF worker live in `dist/`. The Python planner, detector and exporter are in `dist/organizer/`. Cloudflare handles static hosting and batched usage counters. [Privacy](PRIVACY.md) · [Analytics](ANALYTICS.md)

### Run locally

With Node.js 24 and Python 3 installed, run these commands from the repository root. On Windows, use `npm.cmd` if PowerShell restricts `npm`.

```sh
npm ci
npm run build
python -m http.server 8765 --bind 127.0.0.1 --directory public
```

Open [the local app](http://127.0.0.1:8765). Use a small synthetic PDF to try a complete export. The local static server supports the PDF workflow. [Contribution and test instructions](CONTRIBUTING.md)

### License and developer credit

Copyright 2026 Rushang Hajare. The original Labready code is available under the Apache License, Version 2.0, which permits personal and commercial use, modification and redistribution under its terms. When redistributing, include the license, give modified files prominent notices that you changed them, retain applicable notices, and carry forward applicable NOTICE attribution as described in section 4. [LICENSE](LICENSE) · [NOTICE](NOTICE)

The bundled PyMuPDF/MuPDF engine is offered under GNU AGPL v3 or a separate Artifex commercial license. Anyone redistributing the runnable application should review the component terms and corresponding-source requirements. [Third-party licenses and compatibility](THIRD_PARTY_NOTICES.md)

If Labready helps your class or you build on it, a voluntary credit such as “Built with Labready by Rushang Hajare” and a link to the [original repository](https://github.com/mi-rushang/LabReady) would be appreciated.
