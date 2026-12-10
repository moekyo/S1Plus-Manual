#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const mainPath = path.join(repoRoot, "S1Plus.js");
const uiLibPath = path.join(repoRoot, "S1Plus-UI.lib.js");

const mainSource = fs.readFileSync(mainPath, "utf8");
const uiLibSource = fs.readFileSync(uiLibPath, "utf8");

const FIXED_DEP_GROUPS = Object.freeze([
  "imageViewer",
  "settings",
  "coreData",
  "syncLocksAndScheduler",
  "syncIndicatorAndManual",
  "syncTransport",
  "themeAndNux",
  "tooltipsAndModals",
  "iconsAndTemplates",
  "domAndSanitize",
  "pageEffects",
  "runtimeAndDiagnostics",
]);

const MUTABLE_LET_BINDINGS = Object.freeze([
  "defaultManualSyncIntentCoordinator",
  "dynamicallyHiddenThreads",
  "forceSyncInFlight",
  "isAutoSignInFlight",
  "isInitialSyncInProgress",
  "isS1NuxEnabled",
  "manualSyncInFlightPromise",
  "manualSyncIntentBoundaryDeferred",
  "manualSyncIntentBoundaryHandler",
  "manualSyncPriorityGateEvaluator",
  "pendingReadProgressDataForRefresh",
  "readProgressListRefreshTimer",
  "readProgressSyncDebounceDueAt",
  "readProgressSyncDebounceReason",
  "s1pAutoSignRetryTimer",
  "s1pVerboseUntil",
  "settingsModalCrossTabSyncController",
  "settingsModalEscKeydownHandler",
  "syncExecutionSettlementDepth",
]);

const JS_KEYWORDS_AND_LITERALS = new Set([
  "await", "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "enum", "export", "extends", "false",
  "finally", "for", "function", "if", "import", "in", "instanceof", "let",
  "new", "null", "of", "return", "static", "super", "switch", "this", "throw",
  "true", "try", "typeof", "undefined", "var", "void", "while", "with", "yield",
  "async", "from", "as", "get", "set", "arguments", "NaN", "Infinity",
]);

const STANDARD_GLOBALS = new Set([
  // ECMAScript built-ins
  "Object", "Function", "Boolean", "Symbol", "Error", "EvalError", "RangeError",
  "ReferenceError", "SyntaxError", "TypeError", "URIError", "AggregateError",
  "Number", "BigInt", "Math", "Date", "String", "RegExp", "Array",
  "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
  "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array",
  "BigUint64Array", "Map", "Set", "WeakMap", "WeakSet", "ArrayBuffer",
  "SharedArrayBuffer", "DataView", "Promise", "Proxy", "Reflect", "JSON",
  "Intl", "Atomics", "WeakRef", "FinalizationRegistry",
  "eval", "isFinite", "isNaN", "parseFloat", "parseInt",
  "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent",
  "escape", "unescape", "globalThis", "structuredClone", "queueMicrotask",
  // Browser / DOM / Web APIs
  "window", "self", "document", "location", "history", "navigator", "screen",
  "console", "performance", "crypto", "localStorage", "sessionStorage",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval",
  "requestAnimationFrame", "cancelAnimationFrame",
  "requestIdleCallback", "cancelIdleCallback",
  "fetch", "Headers", "Request", "Response", "URL", "URLSearchParams",
  "Blob", "File", "FileReader", "FormData", "TextEncoder", "TextDecoder",
  "AbortController", "AbortSignal", "atob", "btoa", "alert", "confirm", "prompt",
  "getComputedStyle", "matchMedia", "scrollTo", "scrollBy", "open", "close",
  "Event", "CustomEvent", "MouseEvent", "KeyboardEvent", "PointerEvent",
  "FocusEvent", "InputEvent", "WheelEvent", "UIEvent", "EventTarget",
  "Node", "Element", "HTMLElement", "HTMLAnchorElement", "HTMLButtonElement",
  "HTMLDivElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement",
  "HTMLImageElement", "HTMLUListElement", "HTMLLIElement", "HTMLTableElement",
  "HTMLTableRowElement", "HTMLFormElement", "HTMLSpanElement", "SVGElement",
  "DocumentFragment", "DOMParser", "XMLSerializer", "NodeFilter", "TreeWalker",
  "Range", "Selection", "MutationObserver", "ResizeObserver", "IntersectionObserver",
  "CSS", "CSSStyleDeclaration", "DOMRect", "DOMMatrix", "DOMMatrixReadOnly", "Image", "Audio", "Option",
  "ClipboardEvent", "DataTransfer", "MediaQueryList", "TouchEvent", "createImageBitmap",
  // Userscript GM_* APIs
  "GM_getValue", "GM_setValue", "GM_deleteValue", "GM_listValues",
  "GM_addValueChangeListener", "GM_removeValueChangeListener",
  "GM_xmlhttpRequest", "GM_openInTab", "GM_addStyle", "GM_getResourceText",
  "GM_getResourceURL", "GM_download", "GM_notification", "GM_setClipboard",
  "GM_registerMenuCommand", "GM_unregisterMenuCommand", "GM_info", "GM",
  "unsafeWindow",
]);

const isIdStart = (ch) =>
  (ch >= "a" && ch <= "z") ||
  (ch >= "A" && ch <= "Z") ||
  ch === "_" ||
  ch === "$";
const isIdPart = (ch) => isIdStart(ch) || (ch >= "0" && ch <= "9");

/**
 * Tokenizes JS source while accurately skipping line/block comments, strings,
 * regex literals, and template literal text chunks (scanning `${...}` expressions).
 */
function tokenizeJs(code) {
  const tokens = [];
  const len = code.length;
  let i = 0;
  let line = 1;
  let prevType = "";
  let prevValue = "";
  const templateBraceStack = [];

  const canStartRegex = () => {
    if (!prevType) return true;
    if (prevType === "ID") {
      return (
        prevValue === "return" ||
        prevValue === "case" ||
        prevValue === "throw" ||
        prevValue === "in" ||
        prevValue === "of" ||
        prevValue === "typeof" ||
        prevValue === "void" ||
        prevValue === "delete" ||
        prevValue === "new" ||
        prevValue === "yield" ||
        prevValue === "await"
      );
    }
    if (prevType === "NUM" || prevType === "STR" || prevType === "TEMPLATE_END") {
      return false;
    }
    if (prevType === "PUNC") {
      return prevValue !== ")" && prevValue !== "]" && prevValue !== "}";
    }
    return true;
  };

  const skipQuoted = (quote) => {
    const startLine = line;
    const start = i;
    i += 1;
    while (i < len) {
      const c = code[i];
      if (c === "\\") {
        if (code[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (c === "\n") line += 1;
      if (c === quote) {
        i += 1;
        break;
      }
      i += 1;
    }
    tokens.push({ type: "STR", value: code.slice(start, i), line: startLine, pos: start });
    prevType = "STR";
    prevValue = "";
  };

  const skipTemplateChunk = () => {
    while (i < len) {
      const c = code[i];
      if (c === "\\") {
        if (code[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (c === "\n") {
        line += 1;
        i += 1;
        continue;
      }
      if (c === "`") {
        const pos = i;
        i += 1;
        tokens.push({ type: "TEMPLATE_END", value: "`", line, pos });
        prevType = "TEMPLATE_END";
        prevValue = "`";
        return;
      }
      if (c === "$" && code[i + 1] === "{") {
        const pos = i;
        i += 2;
        templateBraceStack.push(0);
        tokens.push({ type: "PUNC", value: "${", line, pos });
        prevType = "PUNC";
        prevValue = "${";
        return;
      }
      i += 1;
    }
  };

  while (i < len) {
    const c = code[i];
    const next = code[i + 1];

    if (c === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r" || c === "\f" || c === "\v") {
      i += 1;
      continue;
    }
    if (c === "/" && next === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && next === "*") {
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) {
        if (code[i] === "\n") line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      skipQuoted(c);
      continue;
    }
    if (c === "`") {
      i += 1;
      skipTemplateChunk();
      continue;
    }
    if (c === "/" && canStartRegex()) {
      const start = i;
      const startLine = line;
      i += 1;
      let inClass = false;
      while (i < len) {
        const rc = code[i];
        if (rc === "\\") {
          i += 2;
          continue;
        }
        if (rc === "[") inClass = true;
        else if (rc === "]") inClass = false;
        else if (rc === "/" && !inClass) {
          i += 1;
          while (i < len && isIdPart(code[i])) i += 1;
          break;
        } else if (rc === "\n") {
          line += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ type: "REGEX", value: code.slice(start, i), line: startLine, pos: start });
      prevType = "REGEX";
      prevValue = "";
      continue;
    }

    if (templateBraceStack.length > 0) {
      if (c === "{") {
        templateBraceStack[templateBraceStack.length - 1] += 1;
        tokens.push({ type: "PUNC", value: "{", line, pos: i });
        prevType = "PUNC";
        prevValue = "{";
        i += 1;
        continue;
      }
      if (c === "}") {
        const top = templateBraceStack[templateBraceStack.length - 1];
        if (top === 0) {
          templateBraceStack.pop();
          tokens.push({ type: "PUNC", value: "}", line, pos: i });
          prevType = "PUNC";
          prevValue = "}";
          i += 1;
          skipTemplateChunk();
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = top - 1;
        tokens.push({ type: "PUNC", value: "}", line, pos: i });
        prevType = "PUNC";
        prevValue = "}";
        i += 1;
        continue;
      }
    }

    if (isIdStart(c)) {
      const start = i;
      i += 1;
      while (i < len && isIdPart(code[i])) i += 1;
      const val = code.slice(start, i);
      tokens.push({ type: "ID", value: val, line, pos: start });
      prevType = "ID";
      prevValue = val;
      continue;
    }

    if (c >= "0" && c <= "9") {
      const start = i;
      while (i < len && (isIdPart(code[i]) || code[i] === ".")) i += 1;
      const val = code.slice(start, i);
      tokens.push({ type: "NUM", value: val, line, pos: start });
      prevType = "NUM";
      prevValue = val;
      continue;
    }

    // Multi-char punctuation relevant to parsing (`=>`, `...`, `?.`)
    if (c === "=" && next === ">") {
      tokens.push({ type: "PUNC", value: "=>", line, pos: i });
      prevType = "PUNC";
      prevValue = "=>";
      i += 2;
      continue;
    }
    if (c === "." && next === "." && code[i + 2] === ".") {
      tokens.push({ type: "PUNC", value: "...", line, pos: i });
      prevType = "PUNC";
      prevValue = "...";
      i += 3;
      continue;
    }
    if (c === "?" && next === ".") {
      tokens.push({ type: "PUNC", value: "?.", line, pos: i });
      prevType = "PUNC";
      prevValue = "?.";
      i += 2;
      continue;
    }

    tokens.push({ type: "PUNC", value: c, line, pos: i });
    prevType = "PUNC";
    prevValue = c;
    i += 1;
  }

  return tokens;
}

const isOpenBraceToken = (t) =>
  Boolean(t && t.type === "PUNC" && (t.value === "{" || t.value === "${"));

/**
 * Given tokens and the index of an opening `{`, returns the index of the matching `}`.
 */
function findMatchingBrace(tokens, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (isOpenBraceToken(t)) depth += 1;
    else if (t.type === "PUNC" && t.value === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Extracts depth-1 property keys from an object literal or destructuring block `{ ... }`.
 * Returns an array of `{ key, valueStartIdx, isShorthand, line }`.
 */
function extractDepth1ObjectProperties(tokens, openBraceIdx, closeBraceIdx) {
  const props = [];
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let expectingKey = true;

  for (let i = openBraceIdx + 1; i < closeBraceIdx; i += 1) {
    const t = tokens[i];
    const atTop = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;

    if (atTop && expectingKey) {
      if (t.type === "PUNC" && t.value === ",") {
        continue;
      }
      if (t.type === "PUNC" && t.value === "...") {
        expectingKey = false;
        continue;
      }
      if (t.type === "ID") {
        const next = tokens[i + 1];
        const isColon = next && next.type === "PUNC" && next.value === ":";
        props.push({
          key: t.value,
          isShorthand: !isColon,
          valueStartIdx: isColon ? i + 2 : i,
          line: t.line,
        });
        expectingKey = false;
        if (isColon) {
          i += 1;
        }
        continue;
      }
    }

    if (t.type === "PUNC") {
      if (t.value === "{" || t.value === "${") braceDepth += 1;
      else if (t.value === "}") braceDepth -= 1;
      else if (t.value === "(") parenDepth += 1;
      else if (t.value === ")") parenDepth -= 1;
      else if (t.value === "[") bracketDepth += 1;
      else if (t.value === "]") bracketDepth -= 1;
      else if (t.value === "," && braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        expectingKey = true;
      }
    }
  }

  return props;
}

/**
 * Locates `} = <targetIdent>;` first, then walks backward to the nearest matching `const {`.
 * Prevents cross-group greedy matching bugs.
 */
function extractDestructuredKeysFromTarget(tokens, targetIdent) {
  for (let i = 0; i < tokens.length - 3; i += 1) {
    if (
      tokens[i].type === "PUNC" && tokens[i].value === "}" &&
      tokens[i + 1].type === "PUNC" && tokens[i + 1].value === "=" &&
      tokens[i + 2].type === "ID" && tokens[i + 2].value === targetIdent &&
      tokens[i + 3].type === "PUNC" && tokens[i + 3].value === ";"
    ) {
      // Walk backward to find the matching `{`
      let depth = 0;
      let openIdx = -1;
      for (let j = i; j >= 0; j -= 1) {
        if (tokens[j].type === "PUNC" && tokens[j].value === "}") depth += 1;
        else if (isOpenBraceToken(tokens[j])) {
          depth -= 1;
          if (depth === 0) {
            openIdx = j;
            break;
          }
        }
      }
      if (openIdx > 0 && tokens[openIdx - 1].type === "ID" && tokens[openIdx - 1].value === "const") {
        const props = extractDepth1ObjectProperties(tokens, openIdx, i);
        return {
          openIdx,
          closeIdx: i,
          keys: props.map((p) => p.key),
        };
      }
    }
  }
  return null;
}

/**
 * Extracts all 12 group objects and their depth-1 property keys from `createS1pUiModule({ ... })` in S1Plus.js.
 */
function extractMainAssemblyGroups(tokens) {
  for (let i = 0; i < tokens.length - 2; i += 1) {
    if (
      tokens[i].type === "ID" && tokens[i].value === "createS1pUiModule" &&
      tokens[i + 1].type === "PUNC" && tokens[i + 1].value === "(" &&
      tokens[i + 2].type === "PUNC" && tokens[i + 2].value === "{"
    ) {
      const rootOpen = i + 2;
      const rootClose = findMatchingBrace(tokens, rootOpen);
      assert.ok(rootClose > rootOpen, "无法匹配 createS1pUiModule({ ... }) 的闭合大括号");

      const groupProps = extractDepth1ObjectProperties(tokens, rootOpen, rootClose);
      const groups = new Map();
      for (const gp of groupProps) {
        const groupOpen = gp.valueStartIdx;
        assert.ok(
          tokens[groupOpen] && tokens[groupOpen].type === "PUNC" && tokens[groupOpen].value === "{",
          `createS1pUiModule 分组 ${gp.key} 不是对象字面量`
        );
        const groupClose = findMatchingBrace(tokens, groupOpen);
        assert.ok(groupClose > groupOpen, `无法匹配分组 ${gp.key} 的闭合大括号`);
        const entries = extractDepth1ObjectProperties(tokens, groupOpen, groupClose);
        groups.set(gp.key, entries);
      }
      return groups;
    }
  }
  throw new Error("未在 S1Plus.js 中找到 createS1pUiModule({ ... }) 调用");
}

/**
 * Extracts the final `return { ... };` object keys from `createS1pUiModule` in S1Plus-UI.lib.js.
 */
function extractUiLibReturnKeys(tokens) {
  // Find the last `return {` at factory body depth (depth === 1 inside createS1pUiModule)
  let fnOpenIdx = -1;
  for (let i = 0; i < tokens.length - 2; i += 1) {
    if (
      tokens[i].type === "ID" && tokens[i].value === "function" &&
      tokens[i + 1].type === "ID" && tokens[i + 1].value === "createS1pUiModule"
    ) {
      for (let j = i + 2; j < tokens.length; j += 1) {
        if (tokens[j].type === "PUNC" && tokens[j].value === "{") {
          fnOpenIdx = j;
          break;
        }
      }
      break;
    }
  }
  assert.ok(fnOpenIdx >= 0, "未在 S1Plus-UI.lib.js 中找到 function createS1pUiModule");
  const fnCloseIdx = findMatchingBrace(tokens, fnOpenIdx);
  assert.ok(fnCloseIdx > fnOpenIdx, "无法匹配 createS1pUiModule 函数体闭合大括号");

  let depth = 0;
  let lastReturnOpen = -1;
  for (let i = fnOpenIdx + 1; i < fnCloseIdx; i += 1) {
    const t = tokens[i];
    if (isOpenBraceToken(t)) {
      depth += 1;
      continue;
    }
    if (t.type === "PUNC" && t.value === "}") {
      depth -= 1;
      continue;
    }
    if (
      depth === 0 &&
      t.type === "ID" && t.value === "return" &&
      tokens[i + 1] && tokens[i + 1].type === "PUNC" && tokens[i + 1].value === "{"
    ) {
      lastReturnOpen = i + 1;
    }
  }
  assert.ok(lastReturnOpen >= 0, "未在 createS1pUiModule 末尾找到 return { ... }");
  const lastReturnClose = findMatchingBrace(tokens, lastReturnOpen);
  const props = extractDepth1ObjectProperties(tokens, lastReturnOpen, lastReturnClose);
  return props.map((p) => p.key);
}

/**
 * Collects indent-2 declarations (`const`/`let`/`var`/`function`/`async function`/`class`).
 */
function collectIndent2Declarations(source, { startAfterLine = 0 } = {}) {
  const lines = source.split("\n");
  const decls = new Set();
  for (let idx = startAfterLine; idx < lines.length; idx += 1) {
    const line = lines[idx];
    let m = line.match(/^  (?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
    if (m) {
      decls.add(m[1]);
      continue;
    }
    m = line.match(/^  (?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    if (m) {
      decls.add(m[1]);
      continue;
    }
    m = line.match(/^  class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
    if (m) {
      decls.add(m[1]);
    }
  }
  return decls;
}

/**
 * Collects all bare identifier references in a token stream, excluding:
 * - property accesses (`.ident` / `?.ident`)
 * - object literal property keys (`{ ident: ... }` / `, ident: ...`)
 * - label names (`ident: while/for/...`)
 */
function collectBareIdentifierRefs(tokens) {
  const refs = new Set();
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type !== "ID") continue;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];

    if (prev && prev.type === "PUNC" && (prev.value === "." || prev.value === "?.")) {
      continue;
    }
    const isColonAfter = next && next.type === "PUNC" && next.value === ":";
    const isObjKey =
      isColonAfter &&
      prev &&
      prev.type === "PUNC" &&
      (prev.value === "{" || prev.value === ",");
    if (isObjKey) {
      continue;
    }
    refs.add(t.value);
  }
  return refs;
}

/**
 * Collects all locally declared identifiers inside a JS token stream (including
 * `const`/`let`/`var` bindings with destructuring, `function`/`class` names,
 * function/arrow parameters, `catch (err)` bindings, and `for (...)` bindings).
 */
function collectAllDeclaredIdentifiers(tokens) {
  const declared = new Set();

  const collectPatternIdents = (startIdx, endIdx) => {
    let i = startIdx;
    while (i < endIdx) {
      const t = tokens[i];
      if (!t) break;
      if (t.type === "PUNC" && t.value === "{") {
        const close = findMatchingBrace(tokens, i);
        if (close < 0 || close >= endIdx) break;
        const props = extractDepth1ObjectProperties(tokens, i, close);
        for (const prop of props) {
          if (prop.isShorthand) {
            declared.add(prop.key);
          } else {
            // Find end of this property pattern (next top-level `,` or `=` or `close`)
            let b = 0, p = 0, k = 0;
            let propEnd = close;
            for (let j = prop.valueStartIdx; j < close; j += 1) {
              const tk = tokens[j];
              if (tk.type === "PUNC") {
                if (tk.value === "{") b += 1;
                else if (tk.value === "}") b -= 1;
                else if (tk.value === "(") p += 1;
                else if (tk.value === ")") p -= 1;
                else if (tk.value === "[") k += 1;
                else if (tk.value === "]") k -= 1;
                else if (b === 0 && p === 0 && k === 0 && (tk.value === "," || tk.value === "=")) {
                  propEnd = j;
                  break;
                }
              }
            }
            collectPatternIdents(prop.valueStartIdx, propEnd);
          }
        }
        // Handle rest element `...rest` inside `{ ... }`
        let b = 0, p = 0, k = 0;
        for (let j = i + 1; j < close; j += 1) {
          const tk = tokens[j];
          if (tk.type === "PUNC") {
            if (tk.value === "{") b += 1;
            else if (tk.value === "}") b -= 1;
            else if (tk.value === "(") p += 1;
            else if (tk.value === ")") p -= 1;
            else if (tk.value === "[") k += 1;
            else if (tk.value === "]") k -= 1;
            else if (b === 0 && p === 0 && k === 0 && tk.value === "..." && tokens[j + 1]?.type === "ID") {
              declared.add(tokens[j + 1].value);
            }
          }
        }
        i = close + 1;
        continue;
      }
      if (t.type === "PUNC" && t.value === "[") {
        let k = 1;
        let close = i + 1;
        while (close < endIdx && k > 0) {
          if (tokens[close].type === "PUNC" && tokens[close].value === "[") k += 1;
          else if (tokens[close].type === "PUNC" && tokens[close].value === "]") k -= 1;
          if (k === 0) break;
          close += 1;
        }
        // Walk top-level elements inside `[ ... ]`
        let elemStart = i + 1;
        let bd = 0, pd = 0, kd = 0;
        for (let j = i + 1; j <= close; j += 1) {
          const tk = tokens[j];
          const atEnd = j === close;
          const isComma = !atEnd && bd === 0 && pd === 0 && kd === 0 && tk.type === "PUNC" && tk.value === ",";
          if (atEnd || isComma) {
            // Strip default value `= ...`
            let patEnd = j;
            let b2 = 0, p2 = 0, k2 = 0;
            for (let m = elemStart; m < j; m += 1) {
              const tm = tokens[m];
              if (tm.type === "PUNC") {
                if (tm.value === "{") b2 += 1;
                else if (tm.value === "}") b2 -= 1;
                else if (tm.value === "(") p2 += 1;
                else if (tm.value === ")") p2 -= 1;
                else if (tm.value === "[") k2 += 1;
                else if (tm.value === "]") k2 -= 1;
                else if (b2 === 0 && p2 === 0 && k2 === 0 && tm.value === "=") {
                  patEnd = m;
                  break;
                }
              }
            }
            collectPatternIdents(elemStart, patEnd);
            elemStart = j + 1;
            continue;
          }
          if (tk.type === "PUNC") {
            if (tk.value === "{") bd += 1;
            else if (tk.value === "}") bd -= 1;
            else if (tk.value === "(") pd += 1;
            else if (tk.value === ")") pd -= 1;
            else if (tk.value === "[") kd += 1;
            else if (tk.value === "]") kd -= 1;
          }
        }
        i = close + 1;
        continue;
      }
      if (t.type === "PUNC" && t.value === "...") {
        i += 1;
        continue;
      }
      if (t.type === "ID" && !JS_KEYWORDS_AND_LITERALS.has(t.value)) {
        declared.add(t.value);
      }
      i += 1;
    }
  };

  const collectParamList = (openParenIdx) => {
    let depth = 0;
    let closeParenIdx = -1;
    for (let j = openParenIdx; j < tokens.length; j += 1) {
      if (tokens[j].type === "PUNC" && tokens[j].value === "(") depth += 1;
      else if (tokens[j].type === "PUNC" && tokens[j].value === ")") {
        depth -= 1;
        if (depth === 0) {
          closeParenIdx = j;
          break;
        }
      }
    }
    if (closeParenIdx < 0) return -1;
    let paramStart = openParenIdx + 1;
    let b = 0, p = 0, k = 0;
    for (let j = openParenIdx + 1; j <= closeParenIdx; j += 1) {
      const tk = tokens[j];
      const atEnd = j === closeParenIdx;
      const isComma = !atEnd && b === 0 && p === 0 && k === 0 && tk.type === "PUNC" && tk.value === ",";
      if (atEnd || isComma) {
        let patEnd = j;
        let b2 = 0, p2 = 0, k2 = 0;
        for (let m = paramStart; m < j; m += 1) {
          const tm = tokens[m];
          if (tm.type === "PUNC") {
            if (tm.value === "{") b2 += 1;
            else if (tm.value === "}") b2 -= 1;
            else if (tm.value === "(") p2 += 1;
            else if (tm.value === ")") p2 -= 1;
            else if (tm.value === "[") k2 += 1;
            else if (tm.value === "]") k2 -= 1;
            else if (b2 === 0 && p2 === 0 && k2 === 0 && tm.value === "=") {
              patEnd = m;
              break;
            }
          }
        }
        collectPatternIdents(paramStart, patEnd);
        paramStart = j + 1;
        continue;
      }
      if (tk.type === "PUNC") {
        if (tk.value === "{") b += 1;
        else if (tk.value === "}") b -= 1;
        else if (tk.value === "(") p += 1;
        else if (tk.value === ")") p -= 1;
        else if (tk.value === "[") k += 1;
        else if (tk.value === "]") k -= 1;
      }
    }
    return closeParenIdx;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    const prev = tokens[i - 1];
    if (prev && prev.type === "PUNC" && (prev.value === "." || prev.value === "?.")) {
      continue;
    }

    // `const` / `let` / `var`
    if (t.type === "ID" && (t.value === "const" || t.value === "let" || t.value === "var")) {
      let j = i + 1;
      while (j < tokens.length) {
        let patEnd = j;
        let b = 0, p = 0, k = 0;
        while (patEnd < tokens.length) {
          const tk = tokens[patEnd];
          if (tk.type === "PUNC") {
            if (tk.value === "{") b += 1;
            else if (tk.value === "}") b -= 1;
            else if (tk.value === "(") p += 1;
            else if (tk.value === ")") p -= 1;
            else if (tk.value === "[") k += 1;
            else if (tk.value === "]") k -= 1;
            else if (b === 0 && p === 0 && k === 0 && (tk.value === "=" || tk.value === "," || tk.value === ";")) {
              break;
            }
          } else if (b === 0 && p === 0 && k === 0 && tk.type === "ID" && (tk.value === "in" || tk.value === "of")) {
            break;
          }
          patEnd += 1;
        }
        collectPatternIdents(j, patEnd);
        if (!tokens[patEnd] || (tokens[patEnd].type === "PUNC" && tokens[patEnd].value === ";")) {
          break;
        }
        if (tokens[patEnd].type === "ID" && (tokens[patEnd].value === "in" || tokens[patEnd].value === "of")) {
          break;
        }
        if (tokens[patEnd].type === "PUNC" && tokens[patEnd].value === "=") {
          // Skip initializer until `,` or `;` at depth 0
          let m = patEnd + 1;
          let bi = 0, pi = 0, ki = 0;
          while (m < tokens.length) {
            const tm = tokens[m];
            if (tm.type === "PUNC") {
              if (tm.value === "{") bi += 1;
              else if (tm.value === "}") {
                if (bi === 0) break;
                bi -= 1;
              } else if (tm.value === "(") pi += 1;
              else if (tm.value === ")") {
                if (pi === 0) break;
                pi -= 1;
              } else if (tm.value === "[") ki += 1;
              else if (tm.value === "]") ki -= 1;
              else if (bi === 0 && pi === 0 && ki === 0 && (tm.value === "," || tm.value === ";")) {
                break;
              }
            }
            m += 1;
          }
          if (tokens[m] && tokens[m].type === "PUNC" && tokens[m].value === ",") {
            j = m + 1;
            continue;
          }
          break;
        }
        if (tokens[patEnd].type === "PUNC" && tokens[patEnd].value === ",") {
          j = patEnd + 1;
          continue;
        }
        break;
      }
      continue;
    }

    // `function name(params)` or `function(params)`
    if (t.type === "ID" && t.value === "function") {
      let j = i + 1;
      if (tokens[j] && tokens[j].type === "PUNC" && tokens[j].value === "*") j += 1;
      if (tokens[j] && tokens[j].type === "ID") {
        declared.add(tokens[j].value);
        j += 1;
      }
      if (tokens[j] && tokens[j].type === "PUNC" && tokens[j].value === "(") {
        collectParamList(j);
      }
      continue;
    }

    // `class Name`
    if (t.type === "ID" && t.value === "class" && tokens[i + 1]?.type === "ID") {
      declared.add(tokens[i + 1].value);
      continue;
    }

    // `catch (err)`
    if (t.type === "ID" && t.value === "catch" && tokens[i + 1]?.type === "PUNC" && tokens[i + 1].value === "(") {
      collectParamList(i + 1);
      continue;
    }

    // Arrow functions: `ident =>` or `(params) =>`
    if (t.type === "PUNC" && t.value === "=>") {
      if (prev && prev.type === "ID" && !JS_KEYWORDS_AND_LITERALS.has(prev.value)) {
        declared.add(prev.value);
      } else if (prev && prev.type === "PUNC" && prev.value === ")") {
        // Walk back to matching `(`
        let depth = 0;
        for (let j = i - 1; j >= 0; j -= 1) {
          if (tokens[j].type === "PUNC" && tokens[j].value === ")") depth += 1;
          else if (tokens[j].type === "PUNC" && tokens[j].value === "(") {
            depth -= 1;
            if (depth === 0) {
              collectParamList(j);
              break;
            }
          }
        }
      }
    }
  }

  return declared;
}

const mainTokens = tokenizeJs(mainSource);
const uiLibTokens = tokenizeJs(uiLibSource);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("A1: S1Plus-UI.lib.js 各分组解构名 ⊆ S1Plus.js 装配中对应分组的键（0 缺失）", () => {
  const mainGroups = extractMainAssemblyGroups(mainTokens);
  assert.deepStrictEqual(
    Array.from(mainGroups.keys()).sort(),
    [...FIXED_DEP_GROUPS].sort(),
    "S1Plus.js createS1pUiModule 装配分组与 12 个固定分组不一致"
  );

  let totalDestructured = 0;
  const missing = [];
  for (const group of FIXED_DEP_GROUPS) {
    const destructured = extractDestructuredKeysFromTarget(uiLibTokens, group);
    assert.ok(destructured, `S1Plus-UI.lib.js 中未找到 const { ... } = ${group};`);
    const assembledKeys = new Set(mainGroups.get(group).map((entry) => entry.key));
    for (const key of destructured.keys) {
      totalDestructured += 1;
      if (!assembledKeys.has(key)) {
        missing.push(`${group}.${key}`);
      }
    }
  }

  assert.strictEqual(
    missing.length,
    0,
    `S1Plus.js 装配缺少库解构所需的键 (${missing.length}): ${missing.join(", ")}`
  );
  console.log(`  [A1] 12 组共校验 ${totalDestructured} 项解构键，缺失 0`);
});

test("A2: S1Plus.js 解构 s1pUiModule 的键 ⊆ S1Plus-UI.lib.js 末尾 return 导出的键（0 缺失）", () => {
  const destructured = extractDestructuredKeysFromTarget(mainTokens, "s1pUiModule");
  assert.ok(destructured, "S1Plus.js 中未找到 const { ... } = s1pUiModule;");
  const returnedKeys = new Set(extractUiLibReturnKeys(uiLibTokens));

  const missing = [];
  for (const key of destructured.keys) {
    if (!returnedKeys.has(key)) {
      missing.push(`s1pUiModule.${key}`);
    }
  }

  assert.strictEqual(
    missing.length,
    0,
    `S1Plus-UI.lib.js 末尾 return 缺少主脚本解构的出口 (${missing.length}): ${missing.join(", ")}`
  );
  console.log(`  [A2] 共校验 ${destructured.keys.length} 项出口键（库导出 ${returnedKeys.size} 项），缺失 0`);
});

test("A3: S1Plus.js 不裸引用 S1Plus-UI.lib.js 内部（未导出）indent-2 声明（0 泄漏）", () => {
  const uiLibLines = uiLibSource.split("\n");
  const fnStartIdx = uiLibLines.findIndex((line) =>
    /^function createS1pUiModule\b/.test(line)
  );
  assert.ok(fnStartIdx >= 0, "未在 S1Plus-UI.lib.js 中找到 function createS1pUiModule");

  const uiLibInternalDecls = collectIndent2Declarations(uiLibSource, {
    startAfterLine: fnStartIdx + 1,
  });
  const exportedKeys = new Set(extractUiLibReturnKeys(uiLibTokens));
  const mainDeclaredAll = collectAllDeclaredIdentifiers(mainTokens);
  const mainBareRefs = collectBareIdentifierRefs(mainTokens);

  const privateSymbols = [];
  const leaked = [];
  for (const name of uiLibInternalDecls) {
    if (exportedKeys.has(name)) continue;
    if (mainDeclaredAll.has(name)) continue;
    privateSymbols.push(name);
    if (mainBareRefs.has(name)) {
      leaked.push(name);
    }
  }

  assert.ok(
    privateSymbols.length > 0,
    "A3 未采集到任何库内部私有符号，检查扫描基线是否失效"
  );
  assert.strictEqual(
    leaked.length,
    0,
    `S1Plus.js 裸引用了 S1Plus-UI.lib.js 内部未导出符号 (${leaked.length}): ${leaked.join(", ")}`
  );
  console.log(`  [A3] 共校验 ${privateSymbols.length} 个库内部符号，主脚本泄漏 0`);
});

test("A4: S1Plus-UI.lib.js 不裸引用未声明/未解构的外部符号（0 ReferenceError 风险）", () => {
  const uiLibDeclaredAll = collectAllDeclaredIdentifiers(uiLibTokens);
  const uiLibBareRefs = collectBareIdentifierRefs(uiLibTokens);

  const undeclared = [];
  for (const ident of uiLibBareRefs) {
    if (JS_KEYWORDS_AND_LITERALS.has(ident)) continue;
    if (STANDARD_GLOBALS.has(ident)) continue;
    if (uiLibDeclaredAll.has(ident)) continue;
    undeclared.push(ident);
  }
  undeclared.sort();

  assert.strictEqual(
    undeclared.length,
    0,
    `S1Plus-UI.lib.js 存在未声明/未解构的外部裸引用 (${undeclared.length}): ${undeclared.join(", ")}`
  );
  console.log(`  [A4] 库内裸标识符全量静态核对完成（已声明 ${uiLibDeclaredAll.size} 个），未声明外部引用 0`);
});

test("B1: 19 个可变 let 绑定禁止以裸属性键传入 createS1pUiModule 装配对象", () => {
  const mainGroups = extractMainAssemblyGroups(mainTokens);
  const mutableSet = new Set(MUTABLE_LET_BINDINGS);
  const bareMutableKeys = [];

  for (const [groupName, entries] of mainGroups.entries()) {
    for (const entry of entries) {
      if (mutableSet.has(entry.key)) {
        bareMutableKeys.push(`${groupName}.${entry.key}@L${entry.line}`);
      }
    }
  }

  assert.strictEqual(
    bareMutableKeys.length,
    0,
    `检测到可变 let 绑定以裸键传入 createS1pUiModule（会造成快照过期，必须改用 getXxx/setXxx 访问器）: ${bareMutableKeys.join(", ")}`
  );
  console.log(`  [B1] 已核对 ${MUTABLE_LET_BINDINGS.length} 个可变 let 绑定，装配中裸键 0`);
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
  console.error(`\n${failed}/${tests.length} UI Library contract tests failed.`);
  process.exit(1);
}
console.log(`\nAll ${tests.length} UI Library contract tests passed.`);
