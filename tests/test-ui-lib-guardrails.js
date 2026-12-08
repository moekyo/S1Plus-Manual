#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {
  mainSourceCode,
  uiLibSource,
  composeUserscriptRuntimeSource,
  createHarness,
} = require("./s1plus-test-helpers");
const {
  extractTopLevelDeclarations,
  findTopLevelDeclarationCollisions,
  assertZeroTopLevelDeclarationIntersection,
} = require("../scripts/check-top-level-scope");

const repoRoot = path.resolve(__dirname, "..");

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("composeUserscriptRuntimeSource 按 @require 顺序拼接且支持自定义源", () => {
  const { requireFiles, combinedSource } = composeUserscriptRuntimeSource({
    requireSources: [
      { filename: "lib-a.js", code: "const LIB_A = 1;" },
      { filename: "lib-b.js", code: "const LIB_B = LIB_A + 1;" },
    ],
    mainSource: "const MAIN_VAL = LIB_B + 1;",
    injectHooks: false,
  });

  assert.deepStrictEqual(requireFiles, ["lib-a.js", "lib-b.js"]);
  const idxA = combinedSource.indexOf("LIB_A");
  const idxB = combinedSource.indexOf("LIB_B");
  const idxMain = combinedSource.indexOf("MAIN_VAL");
  assert.ok(idxA >= 0 && idxB > idxA && idxMain > idxB);
});

test("createHarness 在同一顶层词法作用域内按 @require 顺序求值（合法工厂可见）", () => {
  const { sandbox, requireFiles } = createHarness({
    requireSources: [
      {
        filename: "S1Plus-UI.mock.js",
        code: `
          function createS1pUiModule(deps) {
            return {
              greeting: () => "hello:" + deps.name,
            };
          }
        `,
      },
    ],
    mainSource: `
      (function () {
        "use strict";
        const ui = createS1pUiModule({ name: "stage1st" });
        globalThis.__SMOKE_RESULT__ = ui.greeting();
        globalThis.__S1P_TEST_HOOKS__ = { ok: true };
      })();
    `,
  });

  assert.deepStrictEqual(requireFiles, ["S1Plus-UI.mock.js"]);
  assert.strictEqual(sandbox.__SMOKE_RESULT__, "hello:stage1st");
});

test("createHarness 检测到 @require 与主脚本顶层声明冲突时立即抛出 SyntaxError", () => {
  assert.throws(
    () =>
      createHarness({
        requireSources: [
          { filename: "lib-a.js", code: "const S1P_COLLISION = 1;" },
        ],
        mainSource: "const S1P_COLLISION = 2;",
        skipHookCheck: true,
      }),
    (err) =>
      err &&
      err.name === "SyntaxError" &&
      /S1P_COLLISION/.test(String(err.message || ""))
  );
});

test("createHarness 加载真实 S1Plus.js + 额外 @require 脚本可正常启动并暴露测试钩子", () => {
  const extraRequires = uiLibSource
    ? [
        { filename: "S1Plus-UI.lib.js", code: uiLibSource },
        {
          filename: "S1Plus-UI.noop.js",
          code: "function s1pGuardrailNoopFactory() { return Object.freeze({}); }",
        },
      ]
    : [
        {
          filename: "S1Plus-UI.noop.js",
          code: "function s1pGuardrailNoopFactory() { return Object.freeze({}); }",
        },
      ];
  const { hooks, requireFiles } = createHarness({
    requireSources: extraRequires,
  });

  assert.ok(requireFiles.includes("S1Plus-UI.noop.js"));
  assert.strictEqual(typeof hooks.getSettings, "function");
});

test("extractTopLevelDeclarations 精确提取顶层声明并忽略块内/注释/字符串/正则/模板", () => {
  const sample = `
    // const IGNORED_LINE_COMMENT = 1;
    /* let IGNORED_BLOCK_COMMENT = 2; */
    const TOP_CONST = "let IGNORED_IN_STRING = 3;";
    let topLet = \`const IGNORED_IN_TEMPLATE = \${(() => { const INNER = 1; return INNER; })()};\`;
    var topVar = /const IGNORED_IN_REGEX = 4;/g;
    const { a, b: aliasedB, nested: [arrItem, ...arrRest], ...objRest } = sourceObj;
    let [firstElem, , secondElem = { x: 1 }] = sourceArr;
    function topFn() {
      const INSIDE_FN = 1;
      function nestedFn() {}
    }
    async function* topAsyncGen() {}
    class TopClass {
      method() {
        let insideMethod = 1;
      }
    }
    (function () {
      const INSIDE_IIFE = 1;
      function insideIifeFn() {}
    })();
  `;

  const decls = extractTopLevelDeclarations(sample);
  const names = decls.map((d) => `${d.kind}:${d.name}`);

  assert.deepStrictEqual(names, [
    "const:TOP_CONST",
    "let:topLet",
    "var:topVar",
    "const:a",
    "const:aliasedB",
    "const:arrItem",
    "const:arrRest",
    "const:objRest",
    "let:firstElem",
    "let:secondElem",
    "function:topFn",
    "function:topAsyncGen",
    "class:TopClass",
  ]);
});

test("S1Plus-UI.lib.js 顶层声明严格为 1 个（createS1pUiModule），且与 S1Plus.js 零交集", () => {
  assert.ok(
    typeof uiLibSource === "string" && uiLibSource.length > 0,
    "缺少真实 S1Plus-UI.lib.js 源码，无法执行顶层作用域护栏断言"
  );

  const uiLibDecls = extractTopLevelDeclarations(uiLibSource);
  assert.strictEqual(
    uiLibDecls.length,
    1,
    `预期 S1Plus-UI.lib.js 顶层声明数严格为 1，实际发现 ${uiLibDecls.length} 个: ${uiLibDecls
      .map((d) => `${d.kind} ${d.name}@L${d.line}`)
      .join(", ")}`
  );
  assert.strictEqual(
    uiLibDecls[0].name,
    "createS1pUiModule",
    `预期 S1Plus-UI.lib.js 唯一顶层声明为 createS1pUiModule，实际为: ${uiLibDecls[0].name}`
  );

  const mainDecls = extractTopLevelDeclarations(mainSourceCode);
  console.log(
    `  [info] S1Plus.js 顶层声明数 = ${mainDecls.length}（IIFE 封装，信息性输出）`
  );

  const collisions = findTopLevelDeclarationCollisions([
    { name: "S1Plus-UI.lib.js", source: uiLibSource },
    { name: "S1Plus.js", source: mainSourceCode },
  ]);
  assert.deepStrictEqual(collisions, []);
  assert.strictEqual(
    assertZeroTopLevelDeclarationIntersection([
      { name: "S1Plus-UI.lib.js", source: uiLibSource },
      { name: "S1Plus.js", source: mainSourceCode },
    ]),
    true
  );
});

test("assertZeroTopLevelDeclarationIntersection 捕获跨文件顶层声明冲突并给出位置", () => {
  assert.throws(
    () =>
      assertZeroTopLevelDeclarationIntersection([
        {
          name: "S1Plus-UI.lib.js",
          source: "const S1P_SHARED = 1;\nfunction createS1pUiModule() {}\n",
        },
        {
          name: "S1Plus.js",
          source: "let S1P_SHARED = 2;\nclass S1pOnlyMain {}\n",
        },
      ]),
    (err) =>
      /S1P_SHARED/.test(err.message) &&
      /S1Plus-UI\.lib\.js:1\[const\]/.test(err.message) &&
      /S1Plus\.js:1\[let\]/.test(err.message)
  );
});

test("真机 Tampermonkey 冒烟脚本存在且 @require 顺序正确", () => {
  const smokePath = path.join(repoRoot, "scripts", "smoke-tm-ui-lib.user.js");
  assert.ok(fs.existsSync(smokePath), "缺少 scripts/smoke-tm-ui-lib.user.js");
  const smokeSource = fs.readFileSync(smokePath, "utf8");
  const uiLibIdx = smokeSource.indexOf("@require      file:///Users/rexxin/Development/S1Plus-Manual/S1Plus-UI.lib.js");
  const mainIdx = smokeSource.indexOf("@require      file:///Users/rexxin/Development/S1Plus-Manual/S1Plus.js");
  assert.ok(uiLibIdx >= 0 && mainIdx > uiLibIdx, "@require 必须先加载 S1Plus-UI.lib.js 再加载 S1Plus.js");
  assert.ok(smokeSource.includes("createS1pUiModule"), "冒烟脚本需验证 createS1pUiModule 工厂可见");
  assert.ok(smokeSource.includes("__S1P_MODULES__"), "冒烟脚本需验证禁止 globalThis.__S1P_MODULES__ 泄漏");
});

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

if (failed > 0) {
  console.error(`\n${failed}/${tests.length} guardrail tests failed.`);
  process.exit(1);
}
console.log(`\nAll ${tests.length} UI Library guardrail tests passed.`);
