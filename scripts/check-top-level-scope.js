#!/usr/bin/env node
"use strict";

/**
 * Static top-level declaration zero-intersection checker for Greasy Fork
 * @require libraries (e.g. S1Plus-UI.lib.js) + main userscript (S1Plus.js).
 *
 * Tampermonkey and Violentmonkey >= 2.21 evaluate @require scripts and the
 * main script in one shared top-level lexical scope. Duplicate top-level
 * const/let/class/function declarations fail at runtime with SyntaxError.
 */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const MAX_CHARACTERS = 2 * 1024 * 1024;
const DEFAULT_LIB_FILES = ["S1Plus-UI.lib.js"];

const REGEX_PREFIX_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "in",
  "instanceof",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "of",
  "else",
  "do",
]);

const REGEX_PREFIX_PUNCTS = new Set([
  "(",
  "[",
  "{",
  ",",
  ";",
  "=",
  ":",
  "!",
  "&",
  "|",
  "?",
  "+",
  "-",
  "*",
  "%",
  "^",
  "~",
  "<",
  ">",
  "=>",
  "&&",
  "||",
  "??",
  "==",
  "===",
  "!=",
  "!==",
  "<=",
  ">=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
  "...",
]);

const CONTINUATION_INFIX_PUNCTS = new Set([
  "=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "**",
  "&",
  "|",
  "^",
  "&&",
  "||",
  "??",
  "?",
  ":",
  ".",
  "?.",
  "=>",
  "==",
  "===",
  "!=",
  "!==",
  "<",
  "<=",
  ">",
  ">=",
  "<<",
  ">>",
  ">>>",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&&=",
  "||=",
  "??=",
]);

const isIdentStart = (ch) =>
  (ch >= "a" && ch <= "z") ||
  (ch >= "A" && ch <= "Z") ||
  ch === "_" ||
  ch === "$";

const isIdentPart = (ch) =>
  isIdentStart(ch) || (ch >= "0" && ch <= "9");

const canPrecedingTokenAllowRegex = (prevToken) => {
  if (!prevToken) return true;
  if (prevToken.type === "punct") {
    return REGEX_PREFIX_PUNCTS.has(prevToken.value);
  }
  if (prevToken.type === "ident") {
    return REGEX_PREFIX_KEYWORDS.has(prevToken.value);
  }
  return false;
};

const tokenizeJs = (source) => {
  const text = String(source || "");
  const tokens = [];
  const templateBraceStack = [];
  const len = text.length;
  let i = 0;
  let line = 1;
  let newlineBefore = false;

  const pushToken = (type, value, tokenLine) => {
    tokens.push({ type, value, line: tokenLine, newlineBefore });
    newlineBefore = false;
  };

  const scanTemplateChunk = (startLine) => {
    const chunkLine = startLine;
    while (i < len) {
      const ch = text[i];
      if (ch === "\\") {
        if (text[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (ch === "`") {
        i += 1;
        pushToken("template", "`", chunkLine);
        return;
      }
      if (ch === "$" && text[i + 1] === "{") {
        i += 2;
        pushToken("punct", "${", chunkLine);
        templateBraceStack.push(0);
        return;
      }
      if (ch === "\n") line += 1;
      i += 1;
    }
  };

  while (i < len) {
    const ch = text[i];

    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      i += 1;
      continue;
    }
    if (ch === "\n") {
      line += 1;
      newlineBefore = true;
      i += 1;
      continue;
    }

    if (ch === "/" && text[i + 1] === "/") {
      i += 2;
      while (i < len && text[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < len && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") {
          line += 1;
          newlineBefore = true;
        }
        i += 1;
      }
      i += 2;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      const tokenLine = line;
      i += 1;
      while (i < len) {
        const c = text[i];
        if (c === "\\") {
          if (text[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        if (c === "\n") line += 1;
        i += 1;
      }
      pushToken("string", quote, tokenLine);
      continue;
    }

    if (ch === "`") {
      const tokenLine = line;
      i += 1;
      scanTemplateChunk(tokenLine);
      continue;
    }

    if (templateBraceStack.length > 0) {
      if (ch === "{") {
        templateBraceStack[templateBraceStack.length - 1] += 1;
        pushToken("punct", "{", line);
        i += 1;
        continue;
      }
      if (ch === "}") {
        const top = templateBraceStack[templateBraceStack.length - 1];
        if (top === 0) {
          templateBraceStack.pop();
          const tokenLine = line;
          pushToken("punct", "}", tokenLine);
          i += 1;
          scanTemplateChunk(line);
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = top - 1;
        pushToken("punct", "}", line);
        i += 1;
        continue;
      }
    }

    if (ch === "/") {
      const prev = tokens.length > 0 ? tokens[tokens.length - 1] : null;
      if (canPrecedingTokenAllowRegex(prev)) {
        const tokenLine = line;
        i += 1;
        let inCharClass = false;
        while (i < len) {
          const c = text[i];
          if (c === "\\") {
            i += 2;
            continue;
          }
          if (c === "[") {
            inCharClass = true;
            i += 1;
            continue;
          }
          if (c === "]") {
            inCharClass = false;
            i += 1;
            continue;
          }
          if (c === "/" && !inCharClass) {
            i += 1;
            while (i < len && isIdentStart(text[i])) i += 1;
            break;
          }
          if (c === "\n") {
            line += 1;
            break;
          }
          i += 1;
        }
        pushToken("regex", "/regex/", tokenLine);
        continue;
      }
    }

    if (isIdentStart(ch)) {
      const tokenLine = line;
      const start = i;
      i += 1;
      while (i < len && isIdentPart(text[i])) i += 1;
      pushToken("ident", text.slice(start, i), tokenLine);
      continue;
    }

    if (ch >= "0" && ch <= "9") {
      const tokenLine = line;
      const start = i;
      i += 1;
      while (i < len && (isIdentPart(text[i]) || text[i] === ".")) i += 1;
      pushToken("number", text.slice(start, i), tokenLine);
      continue;
    }

    const tokenLine = line;
    const three = text.slice(i, i + 3);
    if (
      three === "..." ||
      three === "===" ||
      three === "!==" ||
      three === ">>>" ||
      three === "&&=" ||
      three === "||=" ||
      three === "??="
    ) {
      pushToken("punct", three, tokenLine);
      i += 3;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (
      two === "=>" ||
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||" ||
      two === "??" ||
      two === "?." ||
      two === "**" ||
      two === "++" ||
      two === "--" ||
      two === "<<" ||
      two === ">>" ||
      two === "+=" ||
      two === "-=" ||
      two === "*=" ||
      two === "/=" ||
      two === "%=" ||
      two === "&=" ||
      two === "|=" ||
      two === "^="
    ) {
      pushToken("punct", two, tokenLine);
      i += 2;
      continue;
    }

    pushToken("punct", ch, tokenLine);
    i += 1;
  }

  return tokens;
};

const extractTopLevelDeclarations = (source) => {
  const tokens = tokenizeJs(source);
  const declarations = [];
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let i = 0;

  const updateDepthForToken = (tok) => {
    if (tok.type !== "punct") return;
    if (tok.value === "{" || tok.value === "${") braceDepth += 1;
    else if (tok.value === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (tok.value === "(") parenDepth += 1;
    else if (tok.value === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (tok.value === "[") bracketDepth += 1;
    else if (tok.value === "]") bracketDepth = Math.max(0, bracketDepth - 1);
  };

  const skipBalanced = (openVal, closeVal) => {
    let depth = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok.type === "punct") {
        if (tok.value === openVal || (openVal === "{" && tok.value === "${")) {
          depth += 1;
        } else if (tok.value === closeVal) {
          depth -= 1;
          i += 1;
          if (depth <= 0) return;
          continue;
        }
      }
      i += 1;
    }
  };

  const skipDefaultValue = (stopPuncts) => {
    let b = 0;
    let p = 0;
    let k = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (
        b === 0 &&
        p === 0 &&
        k === 0 &&
        tok.type === "punct" &&
        stopPuncts.has(tok.value)
      ) {
        return;
      }
      if (tok.type === "punct") {
        if (tok.value === "{" || tok.value === "${") b += 1;
        else if (tok.value === "}") b = Math.max(0, b - 1);
        else if (tok.value === "(") p += 1;
        else if (tok.value === ")") p = Math.max(0, p - 1);
        else if (tok.value === "[") k += 1;
        else if (tok.value === "]") k = Math.max(0, k - 1);
      }
      i += 1;
    }
  };

  const parseBindingPattern = (kind) => {
    if (i >= tokens.length) return;
    const tok = tokens[i];
    if (tok.type === "ident") {
      declarations.push({ name: tok.value, kind, line: tok.line });
      i += 1;
      return;
    }
    if (tok.type === "punct" && tok.value === "{") {
      i += 1;
      while (i < tokens.length) {
        const cur = tokens[i];
        if (cur.type === "punct" && cur.value === "}") {
          i += 1;
          return;
        }
        if (cur.type === "punct" && cur.value === ",") {
          i += 1;
          continue;
        }
        if (cur.type === "punct" && cur.value === "...") {
          i += 1;
          parseBindingPattern(kind);
          continue;
        }
        if (cur.type === "punct" && cur.value === "[") {
          skipBalanced("[", "]");
          if (tokens[i]?.type === "punct" && tokens[i].value === ":") {
            i += 1;
            parseBindingPattern(kind);
          }
        } else if (
          cur.type === "ident" ||
          cur.type === "string" ||
          cur.type === "number"
        ) {
          const next = tokens[i + 1];
          if (next && next.type === "punct" && next.value === ":") {
            i += 2;
            parseBindingPattern(kind);
          } else if (cur.type === "ident") {
            declarations.push({ name: cur.value, kind, line: cur.line });
            i += 1;
          } else {
            i += 1;
          }
        } else {
          i += 1;
        }
        if (tokens[i]?.type === "punct" && tokens[i].value === "=") {
          i += 1;
          skipDefaultValue(new Set([",", "}"]));
        }
      }
      return;
    }
    if (tok.type === "punct" && tok.value === "[") {
      i += 1;
      while (i < tokens.length) {
        const cur = tokens[i];
        if (cur.type === "punct" && cur.value === "]") {
          i += 1;
          return;
        }
        if (cur.type === "punct" && cur.value === ",") {
          i += 1;
          continue;
        }
        if (cur.type === "punct" && cur.value === "...") {
          i += 1;
          parseBindingPattern(kind);
          continue;
        }
        parseBindingPattern(kind);
        if (tokens[i]?.type === "punct" && tokens[i].value === "=") {
          i += 1;
          skipDefaultValue(new Set([",", "]"]));
        }
      }
    }
  };

  const skipInitializerExpression = () => {
    let b = 0;
    let p = 0;
    let k = 0;
    let prev = null;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (b === 0 && p === 0 && k === 0) {
        if (tok.type === "punct" && (tok.value === "," || tok.value === ";")) {
          return;
        }
        if (
          prev &&
          tok.newlineBefore &&
          !(prev.type === "punct" && CONTINUATION_INFIX_PUNCTS.has(prev.value)) &&
          !(tok.type === "punct" && CONTINUATION_INFIX_PUNCTS.has(tok.value)) &&
          !(tok.type === "punct" && (tok.value === "(" || tok.value === "["))
        ) {
          return;
        }
      }
      if (tok.type === "punct") {
        if (tok.value === "{" || tok.value === "${") b += 1;
        else if (tok.value === "}") b = Math.max(0, b - 1);
        else if (tok.value === "(") p += 1;
        else if (tok.value === ")") p = Math.max(0, p - 1);
        else if (tok.value === "[") k += 1;
        else if (tok.value === "]") k = Math.max(0, k - 1);
      }
      prev = tok;
      i += 1;
    }
  };

  while (i < tokens.length) {
    const tok = tokens[i];
    const atTopLevel = braceDepth === 0 && parenDepth === 0 && bracketDepth === 0;
    const prev = i > 0 ? tokens[i - 1] : null;
    const isPropertyAccess =
      prev && prev.type === "punct" && (prev.value === "." || prev.value === "?.");

    if (atTopLevel && !isPropertyAccess && tok.type === "ident") {
      if (tok.value === "function") {
        let j = i + 1;
        if (tokens[j]?.type === "punct" && tokens[j].value === "*") j += 1;
        if (tokens[j]?.type === "ident") {
          declarations.push({
            name: tokens[j].value,
            kind: "function",
            line: tokens[j].line,
          });
        }
        i += 1;
        continue;
      }

      if (tok.value === "class") {
        if (tokens[i + 1]?.type === "ident") {
          declarations.push({
            name: tokens[i + 1].value,
            kind: "class",
            line: tokens[i + 1].line,
          });
        }
        i += 1;
        continue;
      }

      if (tok.value === "const" || tok.value === "let" || tok.value === "var") {
        const kind = tok.value;
        i += 1;
        while (i < tokens.length) {
          parseBindingPattern(kind);
          if (tokens[i]?.type === "punct" && tokens[i].value === "=") {
            i += 1;
            skipInitializerExpression();
          }
          if (tokens[i]?.type === "punct" && tokens[i].value === ",") {
            i += 1;
            continue;
          }
          if (tokens[i]?.type === "punct" && tokens[i].value === ";") {
            i += 1;
          }
          break;
        }
        continue;
      }
    }

    updateDepthForToken(tok);
    i += 1;
  }

  return declarations;
};

const findTopLevelDeclarationCollisions = (files) => {
  const byName = new Map();
  for (const entry of files) {
    const fileName = String(entry.name || "<anonymous>");
    const decls = extractTopLevelDeclarations(entry.source);
    const seenInFile = new Map();
    for (const decl of decls) {
      if (!seenInFile.has(decl.name)) {
        seenInFile.set(decl.name, decl);
      }
    }
    for (const [name, decl] of seenInFile.entries()) {
      if (!byName.has(name)) {
        byName.set(name, []);
      }
      byName.get(name).push({
        file: fileName,
        kind: decl.kind,
        line: decl.line,
      });
    }
  }

  const collisions = [];
  for (const [identifier, occurrences] of byName.entries()) {
    if (occurrences.length > 1) {
      collisions.push({ identifier, occurrences });
    }
  }
  collisions.sort((a, b) => a.identifier.localeCompare(b.identifier));
  return collisions;
};

const assertZeroTopLevelDeclarationIntersection = (files) => {
  const collisions = findTopLevelDeclarationCollisions(files);
  if (collisions.length > 0) {
    const detail = collisions
      .map(
        ({ identifier, occurrences }) =>
          `${identifier} (${occurrences
            .map((o) => `${o.file}:${o.line}[${o.kind}]`)
            .join(" vs ")})`
      )
      .join("; ");
    throw new Error(
      `top-level declaration collision across @require scope (${collisions.length}): ${detail}`
    );
  }
  return true;
};

const resolveLibPaths = (explicitLibs = [], rootDir = repoRoot) => {
  if (explicitLibs.length > 0) {
    return explicitLibs.map((p) => path.resolve(rootDir, p));
  }
  return DEFAULT_LIB_FILES.map((f) => path.join(rootDir, f)).filter((p) =>
    fs.existsSync(p)
  );
};

const checkLibsAndMainScope = ({
  sourcePath = path.join(repoRoot, "S1Plus.js"),
  libPaths = [],
  runSyntax = true,
  rootDir = repoRoot,
} = {}) => {
  const effectiveLibPaths = resolveLibPaths(libPaths, rootDir);
  const scopeFiles = [];

  for (const libPath of effectiveLibPaths) {
    if (!fs.existsSync(libPath)) {
      throw new Error(`library file not found: ${path.relative(rootDir, libPath)}`);
    }
    const libSource = fs.readFileSync(libPath, "utf8");
    const libCharacters = Array.from(libSource).length;
    if (libCharacters > MAX_CHARACTERS) {
      throw new Error(
        `library ${path.relative(rootDir, libPath)} is ${libCharacters} characters > ${MAX_CHARACTERS} Greasy Fork ceiling`
      );
    }
    if (runSyntax) {
      const rel = path.relative(rootDir, libPath);
      const res = spawnSync(process.execPath, ["--check", rel], {
        cwd: rootDir,
        encoding: "utf8",
      });
      if (res.status !== 0) {
        throw new Error(`${rel} failed node --check: ${res.stderr || ""}`.trim());
      }
    }
    scopeFiles.push({
      name: path.relative(rootDir, libPath),
      source: libSource,
      characters: libCharacters,
    });
  }

  const mainSource = fs.readFileSync(sourcePath, "utf8");
  const mainCharacters = Array.from(mainSource).length;
  scopeFiles.push({
    name: path.relative(rootDir, sourcePath),
    source: mainSource,
    characters: mainCharacters,
  });

  if (scopeFiles.length > 1) {
    assertZeroTopLevelDeclarationIntersection(scopeFiles);
  }

  return {
    effectiveLibPaths,
    scopeFiles,
    mainCharacters,
  };
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const readSingle = (name, fallback) => {
    const idx = argv.indexOf(name);
    return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const libs = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--lib" && argv[i + 1]) {
      libs.push(argv[i + 1]);
      i += 1;
    }
  }
  const sourcePath = path.resolve(repoRoot, readSingle("--source", "S1Plus.js"));
  try {
    const result = checkLibsAndMainScope({ sourcePath, libPaths: libs });
    console.log(
      `[check-top-level-scope] OK: ${path.relative(repoRoot, sourcePath)} ` +
        `(${result.mainCharacters} chars) + ${result.effectiveLibPaths.length} lib(s), ` +
        `0 top-level declaration collisions`
    );
  } catch (err) {
    console.error(`[check-top-level-scope] FAIL: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  MAX_CHARACTERS,
  DEFAULT_LIB_FILES,
  extractTopLevelDeclarations,
  findTopLevelDeclarationCollisions,
  assertZeroTopLevelDeclarationIntersection,
  checkLibsAndMainScope,
};
