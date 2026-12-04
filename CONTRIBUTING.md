# Contributing to Labready

Issues and pull requests are welcome. For a detection problem, describe the expected page, the proposed page and the visible evidence that distinguishes them. For an interface issue, include browser, viewport size and steps to reproduce. Use invented examples that you have permission to share. Keep student names, roll numbers, real manuals and credentials out of issues, commits and screenshots.

1. Fork the repository and create a topic branch. Follow the [local setup](README.md#run-locally).
2. Keep user-facing page numbers one-based. Preserve original nonblank pages and their order. Check each selected page has an odd position and blank reverse. Keep detection and layout independent of the interface.
3. Use synthetic inputs to exercise a fresh export, a final selected page, an existing blank and any edge case your change affects. For browser changes run `npm run build` and `npm run test:privacy`. The browser test uses Edge on Windows. Set `BROWSER_PATH` to an installed Chromium executable elsewhere. `npm run check:deploy` runs a local packaging dry run.
4. Describe what changed, why and how you tested it in your pull request. The standalone checkout builds from `dist/`. If working in the larger Python workspace, edit shared modules in the parent `organizer/`, run `python build.py` from this checkout and run the parent pytest suite.

Apache-2.0 section 5 covers contributions intentionally submitted for inclusion unless you explicitly state otherwise. Retain existing copyright and license notices. Identify third-party code, assets, upstream versions and terms in your pull request. If adding a bundled dependency, update the component notices and distribution build. For redistributed modifications, follow section 4, including its changed-file notice. [License](LICENSE)

After a production build, run `npm run test:notices` to verify the exact Apache text and byte-for-byte attribution copies in `public/`.
