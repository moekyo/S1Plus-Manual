#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const path = require("path");
const { pathToFileURL } = require("url");

const run = async () => {
  const moduleUrl = pathToFileURL(
    path.join(__dirname, "..", "scripts", "test-hook-guard.mjs")
  ).href;
  const { validateTestHooksAcrossOutputs } = await import(moduleUrl);
  const expectedCount = 25;
  const completeSource = Array.from({ length: expectedCount }, (_, index) =>
    `/*__S1P_TEST_HOOK_${index}__*/`
  ).join("\n");

  validateTestHooksAcrossOutputs(
    { "S1Plus.js": completeSource },
    expectedCount
  );

  assert.throws(
    () =>
      validateTestHooksAcrossOutputs(
        { "S1Plus.js": "/*__S1P_TEST_HOOK_0__*/" },
        expectedCount
      ),
    /missing=\[1,/
  );

  assert.throws(
    () =>
      validateTestHooksAcrossOutputs(
        { "S1Plus.js": `${completeSource}\n/*__S1P_TEST_HOOK_25__*/` },
        expectedCount
      ),
    /unexpected=\[25\(S1Plus\.js\)\]/
  );

  assert.throws(
    () =>
      validateTestHooksAcrossOutputs(
        { "S1Plus.js": `${completeSource}\n/*__S1P_TEST_HOOK_0__*/` },
        expectedCount
      ),
    /duplicated=\[0\(S1Plus\.js,S1Plus\.js\)\]/
  );

  console.log("[test-hook-guard] missing/duplicate/unexpected hook guards verified.");
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
