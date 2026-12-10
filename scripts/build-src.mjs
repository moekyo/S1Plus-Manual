#!/usr/bin/env node
/**
 * Rollup non-minified readable bundler for S1Plus.js and S1Plus-UI.lib.js.
 *
 * Modes:
 *   node scripts/build-src.mjs          Build S1Plus.js & S1Plus-UI.lib.js
 *   node scripts/build-src.mjs --check  Verify disk artifacts match src/ byte-for-byte
 *   node scripts/build-src.mjs --watch  Watch src/ and rebuild on change
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rollup, watch } from "rollup";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const MAX_GREASYFORK_LIMIT = 2 * 1024 * 1024; // 2,097,152 chars & UTF-8 bytes
const EXPECTED_TEST_HOOK_COUNT = 23; // /*__S1P_TEST_HOOK_0__*/ .. /*__S1P_TEST_HOOK_22__*/

const readText = (relPath) =>
  fs.readFileSync(path.join(repoRoot, relPath), "utf8");

const createWatchExtraFilesPlugin = (extraRelPaths) => ({
  name: "s1p-watch-extra-files",
  buildStart() {
    for (const relPath of extraRelPaths) {
      this.addWatchFile(path.join(repoRoot, relPath));
    }
  },
});

const indentNonEmptyLines = (code, prefix = "  ") =>
  code
    .split("\n")
    .map((line) => (line.length > 0 ? prefix + line : line))
    .join("\n");

const createMainIifeFormattingPlugin = () => ({
  name: "s1p-main-iife-formatting",
  transform(code, id) {
    const rel = path.relative(repoRoot, id).replace(/\\/g, "/");
    if (rel === "src/main/index.js") return null;
    // Pure 0-indent ES modules: shift every non-empty line by 2 spaces so the IIFE body is uniformly indented.
    if (rel.startsWith("src/shared/") || rel === "src/main/floating-controls/index.js") {
      return { code: indentNonEmptyLines(code, "  "), map: null };
    }
    // Modules migrated from the original IIFE whose bodies are already at 2-space indent:
    // align only col-0 wrapper lines (excluding import/export specifiers stripped by Rollup).
    if (rel.startsWith("src/main/")) {
      const aligned = code
        .split("\n")
        .map((line) => {
          if (line.length === 0 || line.startsWith(" ")) return line;
          if (/^(import|export)\s*\{/.test(line)) return line;
          return "  " + line;
        })
        .join("\n");
      return { code: aligned, map: null };
    }
    return null;
  },
  renderChunk(code) {
    const iifeMarker = "(function () {\n";
    const iifeIdx = code.indexOf(iifeMarker);
    if (iifeIdx < 0) return code;
    const head = code.slice(0, iifeIdx + iifeMarker.length);
    let body = code.slice(iifeIdx + iifeMarker.length);
    body = body
      .replace(/^'use strict';\n/, '  "use strict";\n')
      .replace(/^(const |let |function |async function |\/\/ |\/\*\*)/gm, "  $1");
    return head + body;
  },
});

const getBuildTargets = () => [
  {
    name: "S1Plus.js",
    outputFile: path.join(repoRoot, "S1Plus.js"),
    extraWatchFiles: ["src/main/header.txt", "src/main/bootstrap-guard.txt"],
    createRollupOptions() {
      const banner = readText("src/main/header.txt").trimEnd() + "\n";
      const intro = readText("src/main/bootstrap-guard.txt").trimEnd();
      return {
        input: path.join(repoRoot, "src/main/index.js"),
        treeshake: false,
        plugins: [
          createWatchExtraFilesPlugin(this.extraWatchFiles),
          createMainIifeFormattingPlugin(),
        ],
        onwarn(warning, warn) {
          if (warning.code === "THIS_IS_UNDEFINED") return;
          warn(warning);
        },
        output: {
          file: this.outputFile,
          format: "iife",
          strict: true,
          indent: false,
          sourcemap: false,
          banner,
          intro,
          generatedCode: { constBindings: true },
        },
      };
    },
  },
  {
    name: "S1Plus-UI.lib.js",
    outputFile: path.join(repoRoot, "S1Plus-UI.lib.js"),
    extraWatchFiles: ["src/ui-lib/header.txt"],
    createRollupOptions() {
      const banner = readText("src/ui-lib/header.txt").trimEnd() + "\n";
      return {
        input: path.join(repoRoot, "src/ui-lib/index.js"),
        treeshake: false,
        plugins: [createWatchExtraFilesPlugin(this.extraWatchFiles)],
        onwarn(warning, warn) {
          if (warning.code === "THIS_IS_UNDEFINED") return;
          warn(warning);
        },
        output: {
          file: this.outputFile,
          format: "es",
          strict: false,
          indent: false,
          sourcemap: false,
          banner,
          generatedCode: { constBindings: true },
        },
      };
    },
  },
];

const validateOutputCode = (name, code) => {
  if (/sourceMappingURL|sourceURL/.test(code)) {
    throw new Error(`${name} contains forbidden sourceMappingURL/sourceURL directive`);
  }
  const chars = Array.from(code).length;
  const bytes = Buffer.byteLength(code, "utf8");
  if (chars > MAX_GREASYFORK_LIMIT) {
    throw new Error(`${name} exceeds Greasy Fork char ceiling: ${chars} > ${MAX_GREASYFORK_LIMIT}`);
  }
  if (bytes > MAX_GREASYFORK_LIMIT) {
    throw new Error(`${name} exceeds Greasy Fork byte ceiling: ${bytes} > ${MAX_GREASYFORK_LIMIT}`);
  }
  return { chars, bytes };
};

const validateTestHooksAcrossOutputs = (outputsByName) => {
  const counts = new Map();
  for (const [name, code] of Object.entries(outputsByName)) {
    const matches = code.matchAll(/\/\*__S1P_TEST_HOOK_(\d+)__\*\//g);
    for (const m of matches) {
      const idx = Number(m[1]);
      if (!counts.has(idx)) counts.set(idx, []);
      counts.get(idx).push(name);
    }
  }
  const missing = [];
  const duplicated = [];
  for (let i = 0; i < EXPECTED_TEST_HOOK_COUNT; i += 1) {
    const hits = counts.get(i) || [];
    if (hits.length === 0) missing.push(i);
    else if (hits.length > 1) duplicated.push(`${i}(${hits.join(",")})`);
  }
  if (missing.length > 0 || duplicated.length > 0) {
    throw new Error(
      `Test hook integrity check failed: missing=[${missing.join(",")}], duplicated=[${duplicated.join(",")}]`
    );
  }
};

const buildAll = async ({ checkOnly = false } = {}) => {
  const startedAt = Date.now();
  const targets = getBuildTargets();
  const generated = {};
  const stats = {};

  for (const target of targets) {
    const options = target.createRollupOptions();
    const bundle = await rollup(options);
    try {
      const { output } = await bundle.generate(options.output);
      if (output.length !== 1) {
        throw new Error(`${target.name} expected 1 chunk, got ${output.length}`);
      }
      const code = output[0].code;
      stats[target.name] = validateOutputCode(target.name, code);
      generated[target.name] = { file: target.outputFile, code };
    } finally {
      await bundle.close();
    }
  }

  validateTestHooksAcrossOutputs(
    Object.fromEntries(
      Object.entries(generated).map(([name, entry]) => [name, entry.code])
    )
  );

  if (checkOnly) {
    const drifted = [];
    for (const [name, { file, code }] of Object.entries(generated)) {
      if (!fs.existsSync(file)) {
        drifted.push(`${name} (missing on disk)`);
        continue;
      }
      const onDisk = fs.readFileSync(file, "utf8");
      if (onDisk !== code) {
        drifted.push(`${name} (differs from src/ build output)`);
      }
    }
    if (drifted.length > 0) {
      throw new Error(
        `Artifact drift detected: ${drifted.join("; ")}. Run "npm run build" to regenerate.`
      );
    }
    const elapsed = Date.now() - startedAt;
    console.log(
      `[build-src] --check OK (${elapsed}ms): ` +
        Object.entries(stats)
          .map(([k, v]) => `${k}=${v.chars} chars/${v.bytes}B`)
          .join(", ") +
        `, ${EXPECTED_TEST_HOOK_COUNT}/${EXPECTED_TEST_HOOK_COUNT} hooks intact`
    );
    return;
  }

  for (const { file, code } of Object.values(generated)) {
    fs.writeFileSync(file, code, "utf8");
  }

  const elapsed = Date.now() - startedAt;
  console.log(
    `[build-src] Built (${elapsed}ms): ` +
      Object.entries(stats)
        .map(([k, v]) => `${k}=${v.chars} chars/${v.bytes}B`)
        .join(", ") +
      `, ${EXPECTED_TEST_HOOK_COUNT}/${EXPECTED_TEST_HOOK_COUNT} hooks intact`
  );
};

const startWatch = () => {
  const targets = getBuildTargets();
  const watchConfigs = targets.map((target) => {
    const options = target.createRollupOptions();
    return {
      ...options,
      watch: {
        clearScreen: false,
      },
    };
  });

  const watcher = watch(watchConfigs);
  watcher.on("event", (event) => {
    if (event.code === "BUNDLE_START") {
      console.log(`[build-src:watch] Rebuilding ${path.basename(event.output[0])}...`);
    } else if (event.code === "BUNDLE_END") {
      const outFile = event.output[0];
      const name = path.basename(outFile);
      try {
        const code = fs.readFileSync(outFile, "utf8");
        const { chars, bytes } = validateOutputCode(name, code);
        console.log(
          `[build-src:watch] Built ${name} (${event.duration}ms, ${chars} chars / ${bytes}B)`
        );
      } catch (err) {
        console.error(`[build-src:watch] Validation error for ${name}: ${err.message}`);
      }
      if (event.result) {
        event.result.close();
      }
    } else if (event.code === "ERROR") {
      console.error(`[build-src:watch] Error: ${event.error?.message || event.error}`);
    }
  });

  const shutdown = () => {
    watcher.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.log("[build-src:watch] Watching src/main/ and src/ui-lib/...");
};

const main = async () => {
  const args = new Set(process.argv.slice(2));
  if (args.has("--watch")) {
    startWatch();
    return;
  }
  await buildAll({ checkOnly: args.has("--check") });
};

main().catch((err) => {
  console.error(`[build-src] FAIL: ${err.message}`);
  process.exit(1);
});
