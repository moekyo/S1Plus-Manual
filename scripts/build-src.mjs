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

// `rollup` 是 devDependency，且 `node_modules/` 已被 gitignore。新克隆或刚切分支时
// 没装依赖会报一条 15 行的 ESM 堆栈；这里先拦住它，直接告诉人该怎么办。
const loadRollup = async () => {
  try {
    const [rollupMod, parseAstMod] = await Promise.all([
      import("rollup"),
      import("rollup/parseAst"),
    ]);
    return {
      rollup: rollupMod.rollup,
      watch: rollupMod.watch,
      parseAst: parseAstMod.parseAst,
    };
  } catch (error) {
    console.error(
      "[build-src] 缺少构建依赖 rollup。请在仓库根目录运行 `npm install` 后重试。"
    );
    console.error(`[build-src] 原始错误：${error.message}`);
    process.exit(1);
  }
};

const { rollup, watch, parseAst } = await loadRollup();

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

const USERSCRIPT_METADATA_BLOCK_RE =
  /^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/;

const indentCodePreservingTemplates = (source, indent = "  ") => {
  const ast = parseAst(source);
  const templateRanges = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node.type === "TemplateElement") {
      templateRanges.push([node.start, node.end]);
      return;
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      walk(node[key]);
    }
  };
  walk(ast);
  templateRanges.sort((a, b) => a[0] - b[0]);

  const isInsideTemplate = (offset) => {
    let lo = 0;
    let hi = templateRanges.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const [start, end] = templateRanges[mid];
      if (offset <= start) hi = mid - 1;
      else if (offset > end) lo = mid + 1;
      else return true;
    }
    return false;
  };

  const lines = source.split("\n");
  let offset = 0;
  const out = lines.map((line) => {
    const lineStart = offset;
    offset += line.length + 1;
    if (line.length === 0 || isInsideTemplate(lineStart)) return line;
    return `${indent}${line}`;
  });
  return out.join("\n");
};

const createUiLibScopeWrapPlugin = () => ({
  name: "s1p-ui-lib-scope-wrap",
  renderChunk(code) {
    const fnAnchor = 'function createS1pUiModule(deps) {\n  "use strict";\n';
    const fnIdx = code.indexOf(fnAnchor);
    if (fnIdx === -1) {
      throw new Error(
        'S1Plus-UI.lib.js missing expected anchor: function createS1pUiModule(deps) { "use strict";'
      );
    }
    const headerDocAnchor = "/**\n * S1 Plus UI Library";
    const docIdx = code.indexOf(headerDocAnchor);
    const splitIdx = docIdx !== -1 && docIdx < fnIdx ? docIdx : fnIdx;
    const leading = code.slice(0, splitIdx);
    const bannerMatch = USERSCRIPT_METADATA_BLOCK_RE.exec(leading);
    const bannerBlock = bannerMatch ? bannerMatch[0] : "";
    const hoistedBody = leading.slice(bannerBlock.length).trim();
    if (!hoistedBody) return null;
    const indentedHoistedBody = indentCodePreservingTemplates(hoistedBody, "  ");
    const docAndSig = code.slice(splitIdx, fnIdx + fnAnchor.length);
    const rest = code.slice(fnIdx + fnAnchor.length);
    const wrapped = `${bannerBlock}${bannerBlock ? "\n" : ""}${docAndSig}\n${indentedHoistedBody}\n\n${rest}`;
    if (bannerBlock && !USERSCRIPT_METADATA_BLOCK_RE.test(wrapped)) {
      throw new Error("S1Plus-UI.lib.js output missing leading userscript metadata block");
    }
    return {
      code: wrapped,
      map: null,
    };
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
        plugins: [createWatchExtraFilesPlugin(this.extraWatchFiles)],
        onwarn(warning, warn) {
          if (warning.code === "THIS_IS_UNDEFINED") return;
          warn(warning);
        },
        output: {
          file: this.outputFile,
          format: "iife",
          strict: true,
          indent: "  ",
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
        plugins: [
          createWatchExtraFilesPlugin(this.extraWatchFiles),
          createUiLibScopeWrapPlugin(),
        ],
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
  if (!USERSCRIPT_METADATA_BLOCK_RE.test(code)) {
    throw new Error(`${name} must start with // ==UserScript== metadata block on line 1`);
  }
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
