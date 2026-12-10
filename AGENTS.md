# AGENTS.md

Compact entry guide for AI coding agents in this repository. Default to this file only; open linked docs only when the task matches their trigger.

## Project Snapshot

- S1 Plus is a non-minified Tampermonkey/Violentmonkey userscript (`S1Plus.js`) paired with a shared-lexical-scope UI library (`S1Plus-UI.lib.js`) for the Stage1st forum.
- **Source of truth**: ES modules under `src/` (`src/shared/`, `src/main/`, `src/ui-lib/`). Root `S1Plus.js` and `S1Plus-UI.lib.js` are **generated readable Rollup artifacts** (non-minified, scope-hoisted) committed alongside `src/`.
- Build pipeline: `npm run build` (`node scripts/build-src.mjs`), `npm run watch` (incremental local dev), and `npm run build:check` (byte-for-byte drift check). No minifier, lint, or typecheck.

## On-Demand Docs

Do not preload every document below. Pick the smallest relevant source after inspecting the task and nearby code.

- `docs/agents/repository-guide.md`: use when changing settings, sync, storage, initialization, UI shell/glass, S1 NUX compatibility, or release workflow.
- `DEVELOPMENT.md`: use for deep sync behavior, GM key catalogs, diagnostics, initialization phase details, or test matrices.
- `CHANGELOG.md`: use when documenting user-visible changes or preparing a release.
- `README.md`: use when changing user-facing behavior or public feature descriptions.
- `sync-across-multiple-tab/`: use only for multi-tab sync design, regression analysis, or related tests.

## Working Style

- Name assumptions before coding; ask when ambiguity would change the implementation.
- Prefer the smallest code that solves the requested problem; do not add speculative flexibility.
- Keep edits surgical: every changed line should trace to the request or to cleanup caused by your change.
- Define the verification target before or while implementing, then run the focused check that proves it.

## Essential Rules

- **Edit `src/`, never hand-edit generated `S1Plus.js` or `S1Plus-UI.lib.js` directly.** After editing `src/`, run `npm run build` and verify `npm run build:check` passes so root artifacts stay byte-for-byte synced with `src/`.
- Keep builds strictly Greasy Fork compliant: Rollup non-minified readable output only, zero bundler runtime wrappers, no `sourceMappingURL`/`sourceURL`, no inline Base64, and `<= 2,097,152` chars/bytes per output file.
- Use the `s1p` prefix for CSS classes, IDs, storage keys, and functions.
- Settings reads/writes must go through `getSettings()`, `getSettingsForWrite()`, and `saveSettings()`.
- When adding a setting, update both `defaultSettings` and `buildNormalizedSettings()`.
- User-generated content uses `textContent`; sanitize HTML with `sanitizeHtmlFragment()` when HTML is unavoidable.
- Links use `getSafeUrlAttributeValue()`.
- Stored/imported object keys use `sanitizeRecordObject()`.
- Sync changes are high-risk; run focused sync tests and consider multi-tab behavior.

## Common Commands

```bash
npm install            # 首次克隆/切分支后缺 rollup 时先跑这个（node_modules 已 gitignore）
npm run build
npm run build:check
node tests/test-src-artifact-sync.js
node tests/settings-migration/test-settings-migration.js
node tests/test-startup-sync-freshness.js
node tests/test-foreground-remote-probe.js
node tests/test-foreground-trigger-integration.js
node tests/test-background-sync-shared-debounce.js
node tests/test-safe-sync-execution.js
node tests/test-departed-sync-lock-retention.js
```
