# Open-source release review

Reviewed on 3 December 2026 against commit `1ab73cf` and the local licensing changes.

| Area | Result |
| --- | --- |
| Original work | Rushang Hajare confirmed authority to license Labready's project-specific code, mark and interface artwork. The release includes the official Apache-2.0 license, developer NOTICE, source headers and separate third-party notices. |
| PDF runtime | The shipped PyMuPDF 1.28.2 wheel matches the upstream PyPI hash. Its metadata declares AGPL v3 or commercial terms, and one source file carries a GPL-3.0-only header. A permissive-only release of the integrated application requires further licensing work. See the [component inventory](THIRD_PARTY_NOTICES.md). |
| Git history | Gitleaks 8.30.1 reported zero secret matches. The review covered all 14 reachable commits, an additional local reflog commit, historical blobs, and unpacked archive contents. Historical author metadata includes a personal email. The deleted sample PDF contained synthetic exercises. |
| Development dependencies | npm reported three high-severity entries in the Wrangler → Miniflare → ws development chain, arising from one [ws advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). The shipped static assets exclude this toolchain. A compatible patched upgrade and regression test are pending. |
| Distribution checks | All 65 parent Python tests passed, along with the browser workflow tests, local D1 checks, Wrangler dry run and byte-for-byte distribution notice checks. From this checkout, run `npm run build` followed by `npm run test:notices` to repeat the notice checks. |

Before tagging a binary release, document the license basis for the bundled PDF engine and how recipients can obtain the applicable corresponding source and build materials. The public repository already contains the wheel, so this review also applies to its existing distribution.
