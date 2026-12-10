#!/usr/bin/env node
"use strict";

/**
 * Pure-move refactor verifier for S1Plus.js / S1Plus-UI.lib.js.
 *
 * Compares the normalized line multiset (trimmed, blank lines removed,
 * top-level import/export lines stripped) between two git refs (or a git ref
 * and the current working tree) so large code-move commits can prove that no
 * unintended logic edits slipped into the generated artifact.
 *
 * Known blind spot: because every line is trimmed before comparison, leading
 * or trailing whitespace changes inside multi-line template literals are
 * invisible to this script. Do not use text/regex post-processing on chunks;
 * rely on Rollup's AST-aware `output.indent`.
 *
 * Usage:
 *   node scripts/verify-pure-move.js <baseRef> [headRef] [--file S1Plus.js] [--strict] [--max-delta N]
 *
 * If [headRef] is omitted, compares <baseRef> against the working tree file.
 * With --strict, exits with code 1 if total multiset delta exceeds --max-delta (default 0).
 */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const argv = process.argv.slice(2);

let targetFile = "S1Plus.js";
let strict = false;
let maxDelta = 0;
const positional = [];
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === "--file" && argv[i + 1]) {
    targetFile = argv[i + 1];
    i += 1;
  } else if (argv[i] === "--strict") {
    strict = true;
  } else if (argv[i] === "--max-delta" && argv[i + 1]) {
    maxDelta = Number.parseInt(argv[i + 1], 10);
    if (!Number.isFinite(maxDelta) || maxDelta < 0) maxDelta = 0;
    i += 1;
  } else {
    positional.push(argv[i]);
  }
}

const baseRef = positional[0] || "HEAD~1";
const headRef = positional[1] || null;

const readAtRef = (ref, file) => {
  if (!ref) {
    return fs.readFileSync(path.join(repoRoot, file), "utf8");
  }
  const res = spawnSync("git", ["show", `${ref}:${file}`], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  if (res.status !== 0) {
    console.error(`[verify-pure-move] Failed to read ${ref}:${file}: ${res.stderr}`);
    process.exit(2);
  }
  return res.stdout;
};

const normalizeToMultiset = (source) => {
  const counts = new Map();
  let total = 0;
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(import|export)\s*[{*]/.test(line)) continue;
    if (/^export\s+(?:const|let|var|function|async\s+function|class)\b/.test(line)) {
      const stripped = line.replace(/^export\s+/, "");
      counts.set(stripped, (counts.get(stripped) || 0) + 1);
      total += 1;
      continue;
    }
    counts.set(line, (counts.get(line) || 0) + 1);
    total += 1;
  }
  return { counts, total };
};

const before = normalizeToMultiset(readAtRef(baseRef, targetFile));
const after = normalizeToMultiset(readAtRef(headRef, targetFile));

const removed = [];
const added = [];
const allLines = new Set([...before.counts.keys(), ...after.counts.keys()]);
for (const line of allLines) {
  const b = before.counts.get(line) || 0;
  const a = after.counts.get(line) || 0;
  if (b > a) {
    for (let i = 0; i < b - a; i += 1) removed.push(line);
  } else if (a > b) {
    for (let i = 0; i < a - b; i += 1) added.push(line);
  }
}

removed.sort();
added.sort();

console.log(
  `[verify-pure-move] ${targetFile}: ${baseRef} (${before.total} lines) -> ` +
    `${headRef || "working-tree"} (${after.total} lines)`
);
console.log(
  `[verify-pure-move] multiset delta: -${removed.length} / +${added.length} (total ${removed.length + added.length})`
);
if (removed.length > 0) {
  console.log("\n--- Removed lines ---");
  removed.forEach((l) => console.log(`- ${l}`));
}
if (added.length > 0) {
  console.log("\n+++ Added lines +++");
  added.forEach((l) => console.log(`+ ${l}`));
}

const totalDelta = removed.length + added.length;
if (strict && totalDelta > maxDelta) {
  console.error(
    `[verify-pure-move] FAIL: multiset delta ${totalDelta} exceeds --max-delta ${maxDelta}`
  );
  process.exit(1);
}
