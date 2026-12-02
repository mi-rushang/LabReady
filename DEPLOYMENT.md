# Deploy the browser app

## Architecture audit

| Question | Evidence and result |
| --- | --- |
| Frontend | The markup and deferred browser scripts in `dist/index.html` implement Upload, Review and Download. The app uses browser history state on one URL. No SPA rewrite or frontend framework is required. |
| PDF transport | `openFile` in `dist/studio.js` reads a File into an ArrayBuffer and transfers it to a dedicated Web Worker using postMessage. The filename is used on the page and to name the local download. |
| Engine | `startPython` in `dist/pdf-worker.js` fetches same-origin runtime files, the PyMuPDF wheel and the Python organizer. `Workspace.prepare` in `dist/bridge.py` constructs the plan and calls the validated exporter. PNG previews and print-ready PDF bytes return via worker messages. `dist/sheets.js` creates a browser Blob URL. |
| External traffic | Fonts, artwork, Python and the PDF engine are included. On the shared production URL, consented metrics go to the site's own `/api/usage` endpoint. Help includes outbound license links. |
| Backend and build | Static hosting suffices. From the directory containing this guide run `npm ci` then `npm run build`. Publish only `public/`. The build uses an explicit list of distribution assets plus the locked SDK and license. It rejects unlisted files left in its output. PDFs, sample manuals, environments, QA scripts and repository credentials are outside that list. |
| Source model | `dist/` is the tracked, standalone browser source. The older Python `build.py` synchronizes shared engine files from the parent workspace after engine changes. Cloudflare uses the tracked engine and Node build and can build the standalone print-studio repository without the parent directory. |

## Verify locally

Use Node 24 and npm. In PowerShell:

```powershell
cd E:\Smart_PDF_Organizer\print-studio
npm.cmd ci
npm.cmd run build
npm.cmd run check:deploy
npm.cmd run test:privacy
```

The last command uses installed Edge on Windows. Set `BROWSER_PATH` to your Chromium executable on another machine. The test synthesizes a PDF, intercepts every HTTP(S) request, and gives the test browser a fake configured production origin. No account is required. Run the core regression tests from the parent directory with `.\.venv\Scripts\python.exe -m pytest -q`. For a static preview from print-studio run `..\.venv\Scripts\python.exe -m http.server 8770 --bind 127.0.0.1 --directory public`, then open localhost on port 8770. Production does not require that server.

## Configure a free-subdomain release

1. When ready to authorize publication, use a **private** GitHub repository named `Labready` containing the contents of `print-studio/` including the tracked `dist/`, package and lock files, build script, and Wrangler configuration. If embedding it as a normal directory in a larger repository, check that GitHub shows its actual files. The current workspace uses a nested Git checkout. The older Streamlit deployment branch has different files.
2. In Cloudflare choose **Workers & Pages → Create application → Import a repository** (the Git integration). Connect GitHub, grant the Cloudflare GitHub App access to that repository only, then select the production branch. A push to the connected branch can publish automatically.
3. Use Worker name `labready`, matching `wrangler.jsonc`. Set root to the repository root for a standalone checkout or `print-studio` in a monorepo. Leave the dashboard build command empty and use `npx wrangler deploy` as the deploy command. Wrangler runs `npm run build` to generate `public/` on every deployment. The build system installs locked dependencies. Leave preview branch builds disabled if unnecessary.
4. Wrangler provisions or reuses the `labready-usage` D1 database on deploy. The deployment token needs D1 write permission to provision it. The shared production hostname is defined in `dist/analytics-schema.js`, which the browser and Worker both import. Visitors start with usage sharing off.
5. Leave the PostHog variables empty for this installation. The optional `SITE_ORIGIN` build variable sets the canonical URL.
6. Test with `?internal=1` on your browser before opening a PDF. Run `node qa/privacy.mjs --cloudflare` for an intercepted browser test and `node qa/usage.mjs` for a temporary local D1 report. The owner can view real opt-in activity in D1 using the query in [Analytics](ANALYTICS.md).

The static-files configuration supports the free subdomain. Mutable HTML, scripts and configuration revalidate on navigation. Fonts and engine assets may be cached for a day. Change asset names when shipping an incompatible runtime upgrade. Keep the prior deployment available for rollback. [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/get-started/) · [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/) · [Static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)

## Connect a custom domain later

Use a hostname you already own in an active Cloudflare DNS zone. If necessary add the zone and complete its registrar nameserver setup first. In the Worker choose **Settings → Domains & Routes → Add → Custom Domain**. Enter the hostname and confirm. Cloudflare provisions the DNS record and HTTPS certificate. Resolve any conflicting existing DNS record before switching traffic. Verify HTTPS and the complete PDF workflow, then set `SITE_ORIGIN` to the new origin and rebuild. Only the configured origin sends metrics. Browser preferences are origin-specific. [Custom domain setup](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
