---
name: userscript-release
description: Publish an S1Plus release by building the readable release source (`S1P_DEBUG_ENTRY_QUICK_ACCESS = false`) and pushing a commit to the `release` branch, which triggers the Greasy Fork webhook. Use when asked to release/发布/发版 S1Plus, when guarding release-source invariants before publishing (Greasy Fork's 2,097,152-character ceiling on both `S1Plus.js` and `S1Plus-UI.lib.js`, `@version`/`@require` pin alignment, `@resource` pin freshness), or when a published release never reached Greasy Fork. Metadata steps live in the `s1plus-release` skill.
---

# S1Plus Release — Readable Source (`release` branch + Greasy Fork Library)

`main` carries readable development source (`S1P_DEBUG_ENTRY_QUICK_ACCESS = true`);
`release` carries the published non-minified readable source (`S1P_DEBUG_ENTRY_QUICK_ACCESS = false`).
`S1Plus-UI.lib.js` is published separately as a Greasy Fork Library and loaded via a
version-pinned `@require` in `S1Plus.js`.

The **publish action** is:

```bash
scripts/publish-release-source.sh --version X.Y.Z
```

It verifies a clean tree and `dist/S1Plus.release.js` matching `S1Plus.js` `@version`,
pushes the readable release source as `S1Plus.js` to `release`, and GitHub notifies
Greasy Fork. No minifier is used (`release-min` and `terser` are retired).

Load `s1plus-release` for the metadata workflow, then run these steps on top of
it.

## Facts that drive the steps

- **Source-of-truth & build**: `S1Plus.js` and `S1Plus-UI.lib.js` are non-minified
  readable Rollup outputs generated from `src/` via `npm run build` (`scripts/build-src.mjs`).
  Always edit `src/main/header.txt`, `src/ui-lib/header.txt`, `src/main/index.js`, and
  `package.json`, then run `npm run build && npm run build:check` — never hand-edit the
  generated root files.
- **Publish order is strict**: `S1Plus-UI.lib.js` @version `X.Y.Z` MUST be published
  to Greasy Fork Library **before** `S1Plus.js` `X.Y.Z`. The Library is published
  automatically by pushing `S1Plus-UI.lib.js` to the `library-release` branch
  (`scripts/publish-release-lib.sh`), then Greasy Fork returns an immutable
  `code_url` with its numeric version id and that URL is pinned in `S1Plus.js`
  `@require` before the main script is published.
- **Four-way version lock**: `S1Plus-UI.lib.js` `@version` === `S1Plus.js` `@version`
  === `@require` pin version in `S1Plus.js` === `package.json` `version` (plus
  `SCRIPT_VERSION` in `src/main/index.js`).
- Greasy Fork matches a push by ref: it builds
  `https://raw.githubusercontent.com/moekyo/S1Plus-Manual/<ref>/S1Plus.js` and
  compares that against the script's `sync_identifier`
  (`.../release/S1Plus.js`). The Library follows the same rule on
  `.../library-release/S1Plus-UI.lib.js`. A `main` push cannot publish; a tag
  push never matches.
- `@version` must increase every release. The webhook saves with
  `do_lenient_saving`, which bypasses Greasy Fork's version guard: nothing warns
  you, and Tampermonkey users simply never receive the update.
- Both `S1Plus.js` and `S1Plus-UI.lib.js` must remain non-minified readable source
  and each stay `<= 2,097,152` Rails characters.
- GitHub Release objects are separate from git tags. Pushing a tag does not
  create or update the Releases page; create the release explicitly.

## Setup — Greasy Fork `sync_identifier`

1. Greasy Fork main script → Source Syncing → `sync_identifier` =
   `https://raw.githubusercontent.com/moekyo/S1Plus-Manual/release/S1Plus.js`,
   type `Manual`, saved.
2. Greasy Fork UI Library (`S1Plus-UI.lib.js`) → Source Syncing →
   `sync_identifier` =
   `https://raw.githubusercontent.com/moekyo/S1Plus-Manual/library-release/S1Plus-UI.lib.js`,
   with the GitHub webhook enabled. Its numeric ID (`611607`) and immutable
   version URL are pinned in `S1Plus.js` `@require` (never leave `<LIB_ID>`
   placeholder in a release).

## Workflow

1. Preflight. Run `npm run build:check` and read `src/main/header.txt`,
   `src/ui-lib/header.txt`, `src/main/index.js`, `package.json`, `CHANGELOG.md`,
   and `README.md`; confirm `// @version` in both headers equals `SCRIPT_VERSION`
   and `package.json` `version`, `@require` has a numeric `<LIB_ID>`, the target
   version differs, and the tree is clean. Stop and report on any mismatch or
   missing `<LIB_ID>`.

2. Guard the release invariants (after bumping `src/` + `package.json` and running `npm run build`, before publishing):
   ```bash
   npm run build:check
   node scripts/build-release-source.js
   node scripts/check-release-artifact.js
   node tests/test-release-artifact-size.js
   node tests/test-release-debug-entry-gate.js
   ```
   `check-release-artifact.js` automatically runs `scripts/build-src.mjs --check`,
   verifies both `S1Plus.js` and `S1Plus-UI.lib.js` stay within `2,097,152`
   characters/bytes, have zero top-level declaration collisions, match the 4-way
   `@version` + `@require` pin + `package.json` version, have valid `@resource`
   immutable commit URLs, and pass `node --check`. `build-release-source.js`
   flips `S1P_DEBUG_ENTRY_QUICK_ACCESS` to `false` in `dist/S1Plus.release.js`
   while preserving non-minified readable formatting.

   Every `@resource` pin must be an immutable pushed commit that serves the
   working-tree file:

   ```bash
   git log -1 --format=%H -- S1Plus.css
   git log -1 --format=%H -- S1Plus-static-data.json
   curl -sS https://raw.githubusercontent.com/moekyo/S1Plus-Manual/<pinned-sha>/S1Plus.css | cmp - S1Plus.css
   ```

   When an asset changed after its pinned commit, re-pin it to
   `git log -1 --format=%H -- <file>` and update the matching `assert.match(...)`
   SHA in `tests/test-release-artifact-size.js` in the same commit, then re-run
   the test and rebuild `dist/S1Plus.release.js`.

3. Prepare metadata — `s1plus-release` steps 2 through 6: popup draft and its
   approval gate (a hard gate), version/date bump (both `S1Plus.js` and
   `S1Plus-UI.lib.js` + `@require` pin), changelog roll, README calibration.

4. Validate. Review `git diff` for the release files plus any re-pinned
   assertion, then run the full sweep:

   ```bash
   for t in tests/test-*.js tests/settings-migration/test-*.js; do node "$t" >/dev/null || echo "FAIL $t"; done
   ```

5. Commit and tag. `git add` the release files, commit `release: vX.Y.Z`, tag
   `vX.Y.Z`, then confirm the tag points at that commit.

6. Push the readable source, after the user confirms: `git push origin main`,
   then `git push origin vX.Y.Z`. Neither publishes.

7. Publish Library first, then main script (after the user confirms):
   - Bump both headers/package and `npm run build` first. Publish the Library by
     pushing the linear `library-release` branch; the script waits for Greasy Fork
     JSON to report `vX.Y.Z`, pins the returned immutable `code_url` into
     `src/main/header.txt`, and rebuilds:
     ```bash
     scripts/publish-release-lib.sh --version X.Y.Z --dry-run
     scripts/publish-release-lib.sh --version X.Y.Z
     ```
     If the branch push already happened, recover the pin with
     `scripts/publish-release-lib.sh --version X.Y.Z --resolve-only`.
   - Run final gates after the `@require` pin is updated, then build and push
     `release` branch:
     ```bash
     node scripts/build-release-source.js
     node scripts/check-release-artifact.js
     node scripts/check-release-artifact.js --source dist/S1Plus.release.js
     scripts/publish-release-source.sh --version X.Y.Z
     ```
     A dry run is available with `--dry-run`.

8. Verify published. Fetch the published copy and read its `@version` / `@require`
   / `@resource` pins:

   ```bash
   curl -sS https://update.greasyfork.org/scripts/543685/S1Plus.user.js | grep -m4 -E '^// @(version|require|resource)'
   ```

   On this workstation that request needs the system proxy
   (`-x http://127.0.0.1:7890`); the download endpoint is not behind the
   Cloudflare challenge that blocks `greasyfork.org` HTML pages.

   Then confirm the delivery succeeded: GitHub → Settings → Webhooks → the hook
   → Recent Deliveries, whose push delivery returns `{"updated_scripts":[...]}`.

   ```bash
   gh api repos/moekyo/S1Plus-Manual/hooks --jq '.[] | {id, events, active, urlHasSecret: (.config.url | test("secret="))}'
   gh api repos/moekyo/S1Plus-Manual/hooks/<hook_id>/deliveries --jq '.[0] | {event, status_code, delivered_at}'
   ```

   Never print `.config.url` while inspecting a hook: it carries the secret in
   its query string.

9. Create the GitHub Release (separate from the tag), after the user confirms:

   ```bash
   gh auth switch -u moekyo   # active account needs write access to the repo
   gh release create vX.Y.Z --title "S1 Plus vX.Y.Z" --notes-file <notes.md> --latest
   gh release list -L 3
   gh auth switch -u <previous-account>
   ```

## Diagnosing a publish that did not land

- **403**: GitHub's secret and Greasy Fork's `webhook_secret` differ — regenerate
  on `/users/webhook-info` and update the hook with `config[url]`,
  `config[content_type]=json`, and `config[secret]` in the same PATCH request.
- **No delivery**: hook inactive, wrong event, or the push left `S1Plus.js`
  unmodified.
- **`No scripts found`**: the pushed ref does not match `sync_identifier`. A tag
  push (`refs/tags/...`) never matches; publish by pushing `release`.
- **`updated_failed`**: the delivery response message carries validation errors,
  often a stale `@version`, a non-numeric `@require` pin, or a file exceeding
  2,097,152 characters.
- **`No commits found in this push`**: keep `release` linear (never force-push)
  and rebuild after the version bump.
- **404 on `POST /repos/.../releases`**: switch `gh` to the repo owner (`gh auth switch -u moekyo`).
