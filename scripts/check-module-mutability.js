#!/usr/bin/env node
"use strict";

/**
 * Guards the「模块可变绑定必须走访问器」契约。
 *
 * 入口用 `const { a, b } = createXxxModule({...})` 接收模块出口。如果模块把内部
 * 可变 `let` 直接当值返回（而不是 get/set 访问器），入口这边就是一个 `const`
 * 绑定；任何 `a = next` 的 setter 都会抛
 *
 *   TypeError: Assignment to constant variable.
 *
 * 这类错误只在真机点击到那条路径时才炸，静态文本绊线与既有测试都看不见。
 * 本脚本静态扫描入口的解构结果与赋值目标，把交集判为违规。
 *
 * 用法：node scripts/check-module-mutability.js
 */

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const TARGETS = ["src/main/index.js", "src/ui-lib/index.js"];
// 入口自身解构 `createXxxModule(...)` / `createXxxFactory(...)` 的产物
const MODULE_FACTORY_RE = /^create[A-Za-z0-9]*(?:Module|Factory)$/;

const lineOf = (source, pos) => source.slice(0, pos).split("\n").length;

const createCollector = (source) => {
  const constBindings = new Map();
  const assigned = [];

  const isModuleFactoryCall = (init) =>
    Boolean(
      init &&
        init.type === "CallExpression" &&
        init.callee.type === "Identifier" &&
        MODULE_FACTORY_RE.test(init.callee.name)
    );

  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }

    if (node.type === "VariableDeclaration" && node.kind === "const") {
      for (const declarator of node.declarations) {
        if (declarator.id.type !== "ObjectPattern" || !isModuleFactoryCall(declarator.init)) {
          continue;
        }
        for (const property of declarator.id.properties) {
          const value = property.value;
          // 只处理简写解构 `{ a }`；`{ a: localName }` 不是模块出口名，另算。
          if (value && value.type === "Identifier" && property.key?.name === value.name) {
            constBindings.set(value.name, lineOf(source, value.start));
          }
        }
      }
    }

    if (node.type === "AssignmentExpression" && node.left?.type === "Identifier") {
      assigned.push({ name: node.left.name, line: lineOf(source, node.left.start), kind: "=" });
    }
    if (node.type === "UpdateExpression" && node.argument?.type === "Identifier") {
      assigned.push({ name: node.argument.name, line: lineOf(source, node.argument.start), kind: node.operator });
    }

    for (const key of Object.keys(node)) {
      if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
      walk(node[key]);
    }
  };

  return { constBindings, assigned, walk };
};

const main = async () => {
  let parseAst;
  try {
    ({ parseAst } = await import("rollup/parseAst"));
  } catch (error) {
    console.error(
      "[check-module-mutability] 缺少构建依赖 rollup。请在仓库根目录运行 `npm install` 后重试。"
    );
    console.error(`[check-module-mutability] 原始错误：${error.message}`);
    process.exit(1);
  }

  const violations = [];
  let checkedBindings = 0;

  for (const rel of TARGETS) {
    const file = path.join(repoRoot, rel);
    if (!fs.existsSync(file)) {
      console.error(`[check-module-mutability] 缺少入口文件：${rel}`);
      process.exit(1);
    }
    const source = fs.readFileSync(file, "utf8");
    const collector = createCollector(source);
    collector.walk(parseAst(source, { allowReturnOutsideFunction: true }));
    checkedBindings += collector.constBindings.size;

    const seen = new Set();
    for (const assignment of collector.assigned) {
      const declaredAt = collector.constBindings.get(assignment.name);
      if (declaredAt === undefined) continue;
      const key = `${assignment.name}@${assignment.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      violations.push(
        `${rel}: "${assignment.name}" 由模块解构为 const（第 ${declaredAt} 行）却被赋值（第 ${assignment.line} 行，${assignment.kind}）` +
          `；模块应导出 get 与 set 访问器，而不是直接返回值`
      );
    }
  }

  if (violations.length > 0) {
    console.error("[check-module-mutability] FAILED:");
    for (const line of violations) console.error(`  - ${line}`);
    process.exit(1);
  }

  console.log(
    `[check-module-mutability] OK: ${TARGETS.length} entry file(s), ${checkedBindings} module-bound const binding(s), 0 mutability violations`
  );
};

main().catch((error) => {
  console.error(`[check-module-mutability] ERROR: ${error.message}`);
  process.exit(1);
});
