#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");

const ALLOWED_GLOBALS = new Set([
  // JS built-ins
  "undefined", "NaN", "Infinity", "globalThis", "eval", "isFinite", "isNaN",
  "parseFloat", "parseInt", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent",
  "Object", "Function", "Boolean", "Symbol", "Error", "EvalError", "RangeError",
  "ReferenceError", "SyntaxError", "TypeError", "URIError", "AggregateError",
  "Number", "BigInt", "Math", "Date", "String", "RegExp", "Array", "Int8Array",
  "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array",
  "Uint32Array", "Float32Array", "Float64Array", "Map", "Set", "WeakMap", "WeakSet",
  "ArrayBuffer", "SharedArrayBuffer", "DataView", "Promise", "Proxy", "Reflect",
  "JSON", "Intl", "structuredClone", "queueMicrotask", "atob", "btoa",
  // Browser / DOM / Web APIs
  "window", "document", "navigator", "location", "history", "screen", "performance",
  "console", "crypto", "fetch", "Headers", "Request", "Response", "URL", "URLSearchParams",
  "Blob", "File", "FileReader", "FormData", "DOMParser", "XMLSerializer", "TextEncoder", "TextDecoder",
  "Element", "HTMLElement", "HTMLImageElement", "HTMLInputElement", "HTMLTextAreaElement",
  "HTMLSelectElement", "HTMLButtonElement", "HTMLAnchorElement", "HTMLFormElement",
  "HTMLIFrameElement", "HTMLStyleElement", "HTMLUListElement", "HTMLLIElement",
  "SVGElement", "Node", "NodeFilter", "Text",
  "Document", "DocumentFragment", "ShadowRoot", "Event", "CustomEvent", "MouseEvent",
  "KeyboardEvent", "PointerEvent", "TouchEvent", "ClipboardEvent", "DragEvent", "InputEvent", "FocusEvent",
  "DOMMatrix", "DOMMatrixReadOnly", "createImageBitmap",
  "MutationObserver", "ResizeObserver", "IntersectionObserver", "PerformanceObserver",
  "AbortController", "AbortSignal", "BroadcastChannel", "MessageChannel", "Storage",
  "localStorage", "sessionStorage", "CSS", "CSSStyleSheet", "Range", "Selection", "Image",
  "getComputedStyle", "matchMedia", "requestAnimationFrame", "cancelAnimationFrame",
  "requestIdleCallback", "cancelIdleCallback", "setTimeout", "clearTimeout",
  "setInterval", "clearInterval", "alert", "confirm", "prompt", "open", "close",
  // Userscript / Tampermonkey / Violentmonkey APIs
  "unsafeWindow", "GM", "GM_info", "GM_getValue", "GM_setValue", "GM_deleteValue",
  "GM_listValues", "GM_addValueChangeListener", "GM_removeValueChangeListener",
  "GM_addStyle", "GM_xmlhttpRequest", "GM_getResourceText", "GM_getResourceURL",
  "GM_registerMenuCommand", "GM_unregisterMenuCommand", "GM_openInTab",
  "GM_setClipboard", "GM_download", "GM_notification",
  // JS runtime special keyword-like identifiers
  "arguments",
]);

const collectJsFiles = (dir) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) out.push(full);
  }
  return out;
};

const collectPatternNames = (pattern, target) => {
  if (!pattern) return;
  if (pattern.type === "Identifier") {
    target.add(pattern.name);
  } else if (pattern.type === "ObjectPattern") {
    for (const prop of pattern.properties) {
      collectPatternNames(prop.type === "RestElement" ? prop.argument : prop.value, target);
    }
  } else if (pattern.type === "ArrayPattern") {
    for (const el of pattern.elements) collectPatternNames(el, target);
  } else if (pattern.type === "AssignmentPattern") {
    collectPatternNames(pattern.left, target);
  } else if (pattern.type === "RestElement") {
    collectPatternNames(pattern.argument, target);
  }
};

const collectBlockDecls = (node, target, includeVar) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectBlockDecls(item, target, includeVar);
    return;
  }
  const t = node.type;
  if (t === "VariableDeclaration") {
    if (includeVar || node.kind !== "var") {
      for (const decl of node.declarations) collectPatternNames(decl.id, target);
    }
    return;
  }
  if ((t === "FunctionDeclaration" || t === "ClassDeclaration") && node.id) {
    target.add(node.id.name);
    return;
  }
  if (
    t === "FunctionExpression" ||
    t === "ArrowFunctionExpression" ||
    t === "ClassExpression"
  ) {
    return;
  }
  if (!includeVar && t === "BlockStatement") return;
  for (const key of Object.keys(node)) {
    if (key === "type" || key === "start" || key === "end") continue;
    collectBlockDecls(node[key], target, includeVar);
  }
};

const findFreeIdentifiers = (ast, source) => {
  const lines = source.split("\n");
  const lineStarts = [0];
  for (let i = 0; i < lines.length; i++) {
    lineStarts.push(lineStarts[i] + lines[i].length + 1);
  }
  const toLine = (offset) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const moduleScope = new Set();
  for (const stmt of ast.body) {
    if (stmt.type === "ImportDeclaration") {
      for (const spec of stmt.specifiers) moduleScope.add(spec.local.name);
    } else if (stmt.type === "ExportNamedDeclaration" && stmt.declaration) {
      collectBlockDecls(stmt.declaration, moduleScope, true);
    } else if (stmt.type === "ExportDefaultDeclaration" && stmt.declaration) {
      if (stmt.declaration.id) moduleScope.add(stmt.declaration.id.name);
    } else {
      collectBlockDecls(stmt, moduleScope, true);
    }
  }

  const free = new Map(); // name -> Set<line>

  const walk = (node, scope) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, scope);
      return;
    }
    const t = node.type;
    if (t === "Identifier") {
      if (!scope.has(node.name) && !ALLOWED_GLOBALS.has(node.name)) {
        if (!free.has(node.name)) free.set(node.name, new Set());
        free.get(node.name).add(toLine(node.start));
      }
      return;
    }
    if (t === "ImportDeclaration" || t === "ExportAllDeclaration") return;
    if (t === "ExportSpecifier") return;
    if (t === "LabeledStatement") {
      walk(node.body, scope);
      return;
    }
    if (t === "BreakStatement" || t === "ContinueStatement") return;
    if (t === "MemberExpression") {
      walk(node.object, scope);
      if (node.computed) walk(node.property, scope);
      return;
    }
    if (t === "Property") {
      if (node.computed) walk(node.key, scope);
      walk(node.value, scope);
      return;
    }
    if (t === "MethodDefinition" || t === "PropertyDefinition") {
      if (node.computed) walk(node.key, scope);
      walk(node.value, scope);
      return;
    }
    if (t === "VariableDeclaration") {
      for (const decl of node.declarations) {
        if (decl.init) walk(decl.init, scope);
      }
      return;
    }
    if (t === "BlockStatement") {
      const next = new Set(scope);
      for (const stmt of node.body) {
        if (stmt.type === "VariableDeclaration" && stmt.kind !== "var") {
          for (const d of stmt.declarations) collectPatternNames(d.id, next);
        } else if ((stmt.type === "FunctionDeclaration" || stmt.type === "ClassDeclaration") && stmt.id) {
          next.add(stmt.id.name);
        }
      }
      for (const stmt of node.body) walk(stmt, next);
      return;
    }
    if (t === "ForStatement" || t === "ForInStatement" || t === "ForOfStatement") {
      const next = new Set(scope);
      const initNode = node.init || node.left;
      if (initNode && initNode.type === "VariableDeclaration") {
        for (const d of initNode.declarations) collectPatternNames(d.id, next);
      }
      if (node.init) walk(node.init, next);
      if (node.left) walk(node.left, next);
      if (node.right) walk(node.right, next);
      if (node.test) walk(node.test, next);
      if (node.update) walk(node.update, next);
      walk(node.body, next);
      return;
    }
    if (t === "CatchClause") {
      const next = new Set(scope);
      if (node.param) collectPatternNames(node.param, next);
      walk(node.body, next);
      return;
    }
    if (
      t === "FunctionDeclaration" ||
      t === "FunctionExpression" ||
      t === "ArrowFunctionExpression"
    ) {
      const next = new Set(scope);
      if (node.id) next.add(node.id.name);
      for (const param of node.params) {
        collectPatternNames(param, next);
      }
      // Walk default parameter initializers
      const walkParamDefaults = (p) => {
        if (!p) return;
        if (p.type === "AssignmentPattern") {
          walk(p.right, next);
          walkParamDefaults(p.left);
        } else if (p.type === "ObjectPattern") {
          for (const prop of p.properties) walkParamDefaults(prop.type === "RestElement" ? prop.argument : prop.value);
        } else if (p.type === "ArrayPattern") {
          for (const el of p.elements) walkParamDefaults(el);
        }
      };
      for (const param of node.params) walkParamDefaults(param);
      // Hoist var/function decls inside function body
      collectBlockDecls(node.body, next, true);
      walk(node.body, next);
      return;
    }
    if (t === "ClassDeclaration" || t === "ClassExpression") {
      const next = new Set(scope);
      if (node.id) next.add(node.id.name);
      if (node.superClass) walk(node.superClass, scope);
      walk(node.body, next);
      return;
    }
    for (const key of Object.keys(node)) {
      if (key === "type" || key === "start" || key === "end") continue;
      walk(node[key], scope);
    }
  };

  for (const stmt of ast.body) walk(stmt, moduleScope);
  return free;
};

const main = async () => {
  let parseAst;
  try {
    ({ parseAst } = await import("rollup/parseAst"));
  } catch (error) {
    console.error(
      "[check-module-boundaries] 缺少构建依赖 rollup。请在仓库根目录运行 `npm install` 后重试。"
    );
    console.error(`[check-module-boundaries] 原始错误：${error.message}`);
    process.exit(1);
  }
  const targets = [
    ...collectJsFiles(path.join(repoRoot, "src/shared")),
    ...collectJsFiles(path.join(repoRoot, "src/main")).filter(
      (file) => path.relative(repoRoot, file) !== path.join("src", "main", "index.js")
    ),
    ...collectJsFiles(path.join(repoRoot, "src/ui-lib")).filter(
      (file) => path.relative(repoRoot, file) !== path.join("src", "ui-lib", "index.js")
    ),
  ].sort();

  const violations = [];
  for (const file of targets) {
    const source = fs.readFileSync(file, "utf8");
    const ast = parseAst(source);
    const free = findFreeIdentifiers(ast, source);
    if (free.size > 0) {
      const rel = path.relative(repoRoot, file);
      for (const [name, lineSet] of free.entries()) {
        const lineList = [...lineSet].sort((a, b) => a - b).slice(0, 5).join(",");
        violations.push(`${rel}: undeclared free identifier "${name}" (line ${lineList})`);
      }
    }
  }

  if (violations.length > 0) {
    console.error("[check-module-boundaries] FAILED:");
    for (const v of violations) console.error("  - " + v);
    process.exit(1);
  }

  console.log(
    `[check-module-boundaries] OK: ${targets.length} extracted module(s) checked, 0 undeclared free identifiers`
  );
};

main().catch((error) => {
  console.error("[check-module-boundaries] ERROR:", error);
  process.exit(1);
});
