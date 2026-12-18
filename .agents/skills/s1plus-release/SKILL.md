---
name: s1plus-release
description: Prepare an S1Plus version for release — preflight, first-run welcome popup approval gate, version/date bump in `src/` + `package.json` followed by `npm run build` to regenerate `S1Plus.js` and `S1Plus-UI.lib.js`, changelog rollout from `## [Unreleased]`, README calibration, release commit and tag. Use when preparing or editing S1Plus release metadata, refreshing the first-run update popup, or rolling the changelog. Publishing is owned by the `userscript-release` skill.
---

# S1Plus Release

Run this workflow when the user gives a target version (for example `6.4.0`).

## Inputs

- Require a target version in `X.Y.Z` format.
- Use today's local date in `YYYY-MM-DD` format as the release date.

## Workflow

1. Perform preflight checks.
   - Read `src/main/header.txt`, `src/ui-lib/header.txt`, `src/main/index.js`, `package.json`, `CHANGELOG.md`, and `README.md`.
   - Extract current version from `src/main/header.txt` (`// @version` and `@require` pin), `src/ui-lib/header.txt` (`// @version`), `src/main/index.js` (`SCRIPT_VERSION`), and `package.json` (`version`).
   - Confirm all current versions match and `npm run build:check` passes before editing; if they do not, stop and report.
   - Confirm target version is different from current version.
2. Draft release popup highlights first (preview only, no commit/tag yet).
   - Use the current `## [Unreleased]` content as source material.
   - Produce a candidate `bodyHtml` highlights draft for `showFirstTimeWelcomeIfNeeded` (in `src/main/index.js`).
   - Keep wording concise and user-facing: summarize outcomes/benefits, avoid deep implementation detail.
   - Prefer 3 to 5 short highlight paragraphs, grouped by theme (for example security, sync, UX/features).
   - Keep the modal title format unchanged (`S1 Plus v${SCRIPT_VERSION} 更新亮点`).
3. Human checkpoint (mandatory).
   - Show the generated popup highlights draft to the user for review.
   - Explicitly ask for confirmation before continuing.
   - If user requests changes, iterate only this popup draft until approved.
   - Do not proceed to version bump, changelog roll, commit, or tag until approval is received.
4. Update source-of-truth files and rebuild generated artifacts after popup draft is approved (NEVER hand-edit `S1Plus.js` or `S1Plus-UI.lib.js` directly — they are generated from `src/`).
   - Set `// @version` in `src/ui-lib/header.txt` to the target version.
   - Set `// @version` and the `@require` pin URL version segment in `src/main/header.txt` to the target version.
   - Set `const SCRIPT_VERSION` and `const SCRIPT_RELEASE_DATE` in `src/main/index.js` to the target version and today's date.
   - Write the approved popup highlights into `showFirstTimeWelcomeIfNeeded` in `src/main/index.js`.
   - Set `"version"` in `package.json` to the target version.
   - Run `npm run build && npm run build:check` to regenerate `S1Plus.js` and `S1Plus-UI.lib.js`.
   - Re-read and verify all updated fields across both `src/` and generated artifacts.
5. Roll `CHANGELOG.md` for release.
   - Keep `## [Unreleased]` at the top and leave it empty after release.
   - Move all content currently under `## [Unreleased]` into a new section directly below it: `## [vX.Y.Z] - YYYY-MM-DD`.
   - Preserve existing subsection structure and content order.
   - Ensure `---` is present between adjacent version sections.
6. Calibrate `README.md`.
   - Use current `S1Plus.js` behavior as source of truth.
   - Update README to reflect complete current capabilities, not only incremental changes in this release.
7. Validate local changes.
   - Run `npm run build:check` and `node tests/test-src-artifact-sync.js`.
   - Review `git diff -- src/ package.json S1Plus.js S1Plus-UI.lib.js CHANGELOG.md README.md`.
   - Verify versions and release date are consistent across `src/`, `package.json`, `S1Plus.js`, `S1Plus-UI.lib.js`, and `CHANGELOG.md`.
   - Verify approved `showFirstTimeWelcomeIfNeeded` highlights align with the released changelog and are written for general users.
8. Create release commit and tag.
   - Stage release files: `git add src/ package.json S1Plus.js S1Plus-UI.lib.js CHANGELOG.md README.md`.
   - Check recent commit style with `git log -n 3 --oneline`.
   - Commit with exact message: `release: vX.Y.Z`.
   - Create tag with exact name: `vX.Y.Z`.
9. Report completion.
   - Summarize changed files, commit hash, and tag.
   - Ask whether to push with `git push` and `git push --tags`.
   - Publishing `S1Plus-UI.lib.js` to Greasy Fork Library via
     `scripts/publish-release-lib.sh` (`library-release` branch), pushing the
     `release` branch via `scripts/publish-release-source.sh`, and creating the
     GitHub Release are owned by `userscript-release`. A pushed tag alone does not update the Releases page.

## Guardrails

- Execute steps in strict order and confirm each step before continuing.
- Popup draft approval is a hard gate; no release commit/tag steps before user confirmation.
- Re-read target files before editing when content may have changed.
- Preserve changelog conventions (`Unreleased` on top, version sections below, `---` separators).
- Do not push commits or tags unless the user explicitly confirms.
- Do not report the release as complete until `userscript-release` has published `S1Plus-UI.lib.js`, updated the `release` branch, and created the GitHub Release (or the user explicitly waives them).
