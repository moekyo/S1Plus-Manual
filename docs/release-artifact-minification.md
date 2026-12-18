# Release Artifact Minification (Retired)

> Status: **retired (P2, 2026-12-09)** — `release-min` and `terser` minification
> have been retired. Greasy Fork publishing now uses **non-minified readable
> source** split into `S1Plus.js` + `S1Plus-UI.lib.js` (Greasy Fork Library).
> Decision record: `docs/adr/0002-release-artifact-minification.md`.

## Current Readable-Source Publishing Flow

1. `S1Plus-UI.lib.js` is published as a non-minified Greasy Fork Library from the
   `library-release` branch (`scripts/publish-release-lib.sh`), then referenced
   from `S1Plus.js` via the immutable Greasy Fork `code_url` returned by the
   Library JSON API (`https://update.greasyfork.org/scripts/<LIB_ID>/<version_id>/S1Plus%20UI%20Library.js`).
2. `scripts/build-release-source.js` copies `S1Plus.js` with only a single-point
   replacement (`S1P_DEBUG_ENTRY_QUICK_ACCESS = true` → `false`) to
   `dist/S1Plus.release.js` (non-minified, `lines >= 1000`, `maxLineLen <= 2000`).
3. `scripts/check-release-artifact.js` verifies both `S1Plus.js` and
   `S1Plus-UI.lib.js` stay within `2,097,152` characters/bytes, share zero
   top-level declarations (`--check-libs-only` skips main/lib pin checks), keep
   matching `@version` across library, main script, and `@require` pin, and
   pass `node --check`.
4. `scripts/publish-release-source.sh --version X.Y.Z` pushes a linear commit
   containing the readable `dist/S1Plus.release.js` as `S1Plus.js` to the
   `release` branch (`https://raw.githubusercontent.com/moekyo/S1Plus-Manual/release/S1Plus.js`),
   triggering the Greasy Fork webhook.

The old `release-min` branch is preserved in git history only and is no longer
updated. `scripts/build-release-artifact.js` and `scripts/publish-release-min.sh`
have been removed.
