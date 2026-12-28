#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { createHarness, toPlainObject } = require("./s1plus-test-helpers");

const { hooks, sandbox } = createHarness({
  themeRuntime: true,
  hookErrorMessage:
    "未能从 S1Plus.js 暴露低战斗力楼层屏蔽测试 seam。",
});
const {
  extractCombatPowerFromStatHeader,
  extractCombatPowerFromUserInfoText,
  getPostAuthorCombatPower,
  buildNormalizedSettings,
  defaultSettings,
  s1pSettingsSemantics,
  getSettings,
  saveSettings,
  hideLowCombatPowerPostsInTables,
  restoreManagedVisibilityAfterDataImport,
  s1pPageEnhancementProjectionEffects,
  LOW_COMBAT_POWER_THRESHOLD_MIN,
  LOW_COMBAT_POWER_THRESHOLD_MAX,
  LOW_COMBAT_POWER_THRESHOLD_DEFAULT,
  LOW_COMBAT_POWER_HIDDEN_CLASS,
  normalizeLowCombatPowerThreshold,
} = hooks;

const cssSource = fs.readFileSync(
  path.resolve(__dirname, "../S1Plus.css"),
  "utf8"
);
const settingsModalSource = fs.readFileSync(
  path.resolve(__dirname, "../src/ui-lib/settings-modal/index.js"),
  "utf8"
);
const mainSource = fs.readFileSync(
  path.resolve(__dirname, "../src/main/index.js"),
  "utf8"
);

assert.equal(typeof extractCombatPowerFromStatHeader, "function");
assert.equal(typeof extractCombatPowerFromUserInfoText, "function");
assert.equal(typeof getPostAuthorCombatPower, "function");
assert.equal(typeof buildNormalizedSettings, "function");
assert.equal(typeof hideLowCombatPowerPostsInTables, "function");
assert.equal(typeof restoreManagedVisibilityAfterDataImport, "function");
assert.equal(typeof normalizeLowCombatPowerThreshold, "function");
assert.ok(s1pSettingsSemantics, "缺少 Settings Semantics 模块。");

const testSharedThresholdConstantsAndCssContract = () => {
  assert.equal(LOW_COMBAT_POWER_THRESHOLD_DEFAULT, 0);
  assert.ok(LOW_COMBAT_POWER_THRESHOLD_MIN < LOW_COMBAT_POWER_THRESHOLD_DEFAULT);
  assert.ok(LOW_COMBAT_POWER_THRESHOLD_MAX > LOW_COMBAT_POWER_THRESHOLD_DEFAULT);
  assert.equal(defaultSettings.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_DEFAULT);
  assert.equal(
    normalizeLowCombatPowerThreshold(LOW_COMBAT_POWER_THRESHOLD_MIN - 1),
    LOW_COMBAT_POWER_THRESHOLD_MIN
  );
  assert.equal(
    normalizeLowCombatPowerThreshold(LOW_COMBAT_POWER_THRESHOLD_MAX + 1),
    LOW_COMBAT_POWER_THRESHOLD_MAX
  );
  assert.equal(normalizeLowCombatPowerThreshold("invalid"), LOW_COMBAT_POWER_THRESHOLD_DEFAULT);
  const hiddenRulePattern = new RegExp(
    `table\\.plhin\\.${LOW_COMBAT_POWER_HIDDEN_CLASS}\\s*\\{[^}]*display:\\s*none\\s*!important`,
    "s"
  );
  assert.ok(
    hiddenRulePattern.test(cssSource),
    "S1Plus.css 缺少 table.plhin 专属隐藏类规则，或未使用 display: none !important。"
  );
  assert.ok(
    settingsModalSource.includes('min="${LOW_COMBAT_POWER_THRESHOLD_MIN}"') &&
      settingsModalSource.includes('max="${LOW_COMBAT_POWER_THRESHOLD_MAX}"'),
    "设置面板阈值输入框必须绑定共享阈值范围常量。"
  );
  assert.ok(
    settingsModalSource.includes('data-setting="hideLowCombatPowerPosts"') &&
      settingsModalSource.includes('data-setting="lowCombatPowerThreshold"'),
    "设置面板必须绑定两个新设置键。"
  );
  assert.ok(
    settingsModalSource.includes(
      "restoreManagedVisibilityAfterDataImport(currentSettingsSnapshot)"
    ),
    "清除本地数据路径必须触发托管可见性收敛。"
  );
  assert.ok(
    mainSource.includes(
      "restoreManagedVisibilityAfterDataImport(importedSettingsSnapshot)"
    ),
    "导入数据路径必须触发托管可见性收敛。"
  );
  assert.equal(
    typeof s1pPageEnhancementProjectionEffects.hideLowCombatPowerPosts,
    "function"
  );
  assert.equal(
    typeof s1pPageEnhancementProjectionEffects.hideLowCombatPowerPostsInTables,
    "function"
  );
};

const testCombatPowerParsing = () => {
  assert.equal(extractCombatPowerFromStatHeader("75战斗力"), 75);
  assert.equal(extractCombatPowerFromStatHeader("战斗力 75 鹅"), 75);
  assert.equal(extractCombatPowerFromStatHeader("1,234战斗力"), 1234);
  assert.equal(extractCombatPowerFromStatHeader("战斗力 -5"), -5);
  assert.equal(extractCombatPowerFromStatHeader("-5战斗力"), -5);
  assert.equal(extractCombatPowerFromStatHeader("精华 0 战斗力 75"), 75);
  assert.equal(extractCombatPowerFromStatHeader("精华 0 战斗力 -5"), -5);
  assert.equal(extractCombatPowerFromStatHeader("威望 10 / 战斗力 75"), 75);
  assert.equal(extractCombatPowerFromStatHeader("战斗力：７５"), 75);
  assert.equal(extractCombatPowerFromStatHeader("战斗力 - 5"), -5);
  assert.equal(extractCombatPowerFromStatHeader("战斗力 −5"), -5);
  assert.equal(extractCombatPowerFromStatHeader("精华 0 战斗力"), null);
  assert.equal(extractCombatPowerFromStatHeader("精华 0 战斗力 不详"), null);
  assert.equal(extractCombatPowerFromStatHeader("UID 12345 战斗力"), null);
  assert.equal(extractCombatPowerFromStatHeader("精华 0"), null);
  assert.equal(extractCombatPowerFromStatHeader("战斗力"), null);
  assert.equal(extractCombatPowerFromStatHeader(""), null);
  assert.equal(extractCombatPowerFromStatHeader(null), null);

  assert.equal(extractCombatPowerFromUserInfoText("精华 0 | 战斗力 75 鹅"), 75);
  assert.equal(extractCombatPowerFromUserInfoText("精华  0\n战斗力  -12 鹅"), -12);
  assert.equal(extractCombatPowerFromUserInfoText("战斗力：1,234 鹅"), 1234);
  assert.equal(extractCombatPowerFromUserInfoText("战斗力 +75"), 75);
  assert.equal(extractCombatPowerFromUserInfoText("战斗力 1，234 鹅"), 1234);
  assert.equal(extractCombatPowerFromUserInfoText("精华 8 | 回帖 100"), null);
  assert.equal(extractCombatPowerFromUserInfoText(""), null);
};

const testSettingsDefaultsAndNormalization = () => {
  assert.equal(defaultSettings.hideLowCombatPowerPosts, false);
  assert.equal(defaultSettings.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_DEFAULT);

  const defaults = buildNormalizedSettings({}).settings;
  assert.equal(defaults.hideLowCombatPowerPosts, false);
  assert.equal(defaults.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_DEFAULT);

  const normalized = buildNormalizedSettings({
    hideLowCombatPowerPosts: "yes",
    lowCombatPowerThreshold: " 25 ",
  }).settings;
  assert.equal(normalized.hideLowCombatPowerPosts, false);
  assert.equal(normalized.lowCombatPowerThreshold, 25);

  const invalidThreshold = buildNormalizedSettings({
    hideLowCombatPowerPosts: true,
    lowCombatPowerThreshold: "not-a-number",
  }).settings;
  assert.equal(invalidThreshold.hideLowCombatPowerPosts, true);
  assert.equal(invalidThreshold.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_DEFAULT);

  const clampedHigh = buildNormalizedSettings({
    lowCombatPowerThreshold: LOW_COMBAT_POWER_THRESHOLD_MAX + 100,
  }).settings;
  assert.equal(clampedHigh.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_MAX);

  const clampedLow = buildNormalizedSettings({
    lowCombatPowerThreshold: LOW_COMBAT_POWER_THRESHOLD_MIN - 100,
  }).settings;
  assert.equal(clampedLow.lowCombatPowerThreshold, LOW_COMBAT_POWER_THRESHOLD_MIN);

  [
    LOW_COMBAT_POWER_THRESHOLD_MIN - 1,
    LOW_COMBAT_POWER_THRESHOLD_MIN,
    -5,
    0,
    5,
    LOW_COMBAT_POWER_THRESHOLD_MAX,
    LOW_COMBAT_POWER_THRESHOLD_MAX + 1,
  ].forEach((value) => {
    assert.equal(
      buildNormalizedSettings({ lowCombatPowerThreshold: value }).settings
        .lowCombatPowerThreshold,
      normalizeLowCombatPowerThreshold(value),
      `设置归一化应与共享阈值归一化一致: ${value}`
    );
  });
};

const setFeatureSettings = (overrides = {}) => {
  const settings = getSettings();
  settings.enablePostBlocking = true;
  settings.hideLowCombatPowerPosts = true;
  settings.lowCombatPowerThreshold = 10;
  Object.assign(settings, overrides);
  saveSettings(settings);
};

const createPostTable = (selectorMap = {}) => {
  const table = new sandbox.Element("TABLE");
  table.querySelectorAll = (selector) =>
    Array.isArray(selectorMap)
      ? selector === ".pls .tns.xg2 th"
        ? selectorMap.map((textContent) => ({ textContent }))
        : []
      : (selectorMap[selector] || []).map((textContent) => ({ textContent }));
  return table;
};

const matchFixtureCompound = (node, compound) => {
  const parsed = compound.match(/^([a-zA-Z0-9]+)?((?:\.[a-zA-Z0-9_-]+)*)$/);
  if (!parsed) return false;
  const tagName = parsed[1];
  if (tagName && node.tagName.toLowerCase() !== tagName.toLowerCase()) {
    return false;
  }
  return (parsed[2] || "")
    .split(".")
    .filter(Boolean)
    .every((className) => node._classes.has(className));
};

const queryFixtureAll = (root, selector) => {
  const tokens = String(selector || "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const results = [];
  const visit = (node) => {
    node._children.forEach((child) => {
      if (matchFixtureCompound(child, tokens[tokens.length - 1])) {
        let current = child._parent;
        let matched = true;
        for (let index = tokens.length - 2; index >= 0; index -= 1) {
          let found = false;
          while (current) {
            if (matchFixtureCompound(current, tokens[index])) {
              found = true;
              current = current._parent;
              break;
            }
            current = current._parent;
          }
          if (!found) {
            matched = false;
            break;
          }
        }
        if (matched) results.push(child);
      }
      visit(child);
    });
  };
  visit(root);
  return results;
};

const parseFixtureDom = (html) => {
  const createNode = (tagName) => {
    const node = new sandbox.Element(tagName.toUpperCase());
    node._children = [];
    node._parent = null;
    node._classes = new Set();
    node._directText = "";
    node.querySelectorAll = (selector) => queryFixtureAll(node, selector);
    return node;
  };
  const root = createNode("div");
  const stack = [root];
  const tokenRe =
    /<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  let match;
  while ((match = tokenRe.exec(String(html || "")))) {
    if (match[1]) {
      const closingTag = match[1].toUpperCase();
      for (let index = stack.length - 1; index > 0; index -= 1) {
        if (stack[index].tagName === closingTag) {
          stack.length = index;
          break;
        }
      }
      continue;
    }
    if (match[2]) {
      const tagName = match[2];
      const attrs = match[3] || "";
      const node = createNode(tagName);
      const classAttr = attrs.match(/class\s*=\s*["']([^"']*)["']/i);
      if (classAttr) {
        classAttr[1]
          .split(/\s+/)
          .filter(Boolean)
          .forEach((className) => node._classes.add(className));
      }
      const parent = stack[stack.length - 1];
      node._parent = parent;
      parent._children.push(node);
      const isVoidTag = Boolean(match[4]) || /^(?:img|br|hr|input)$/i.test(tagName);
      if (!isVoidTag) stack.push(node);
      continue;
    }
    if (match[5]) {
      stack[stack.length - 1]._directText += match[5];
    }
  }
  const finalize = (node) => {
    node._children.forEach(finalize);
    node.textContent =
      node._directText + node._children.map((child) => child.textContent).join("");
  };
  finalize(root);
  return root;
};

const createFixturePostTable = (html) =>
  queryFixtureAll(parseFixtureDom(html), "table.plhin")[0];

const hidden = (table) =>
  table.classList.contains(LOW_COMBAT_POWER_HIDDEN_CLASS);

const testCombatPowerLookupWithAndWithoutNuxMarkup = () => {
  const nuxStatTable = createPostTable({
    ".pls .tns.xg2 th": ["0精华", "75战斗力"],
  });
  assert.equal(getPostAuthorCombatPower(nuxStatTable), 75);

  const userInfoFallbackTable = createPostTable({
    ".pls .tns.xg2 th": [],
    ".pls .p_pop p": [
      "精华 0 | 战斗力  42 鹅 | 回帖 100",
      "注册时间 2025-11-5",
    ],
  });
  assert.equal(getPostAuthorCombatPower(userInfoFallbackTable), 42);

  const numericOnlyStatTable = createPostTable({
    ".pls .tns.xg2 th": ["0精华", "75"],
  });
  assert.equal(getPostAuthorCombatPower(numericOnlyStatTable), 75);

  const noCombatPowerTable = createPostTable({
    ".pls .tns.xg2 th": ["0精华"],
    ".pls .p_pop p": ["精华 0 | 回帖 100"],
  });
  assert.equal(getPostAuthorCombatPower(noCombatPowerTable), null);

  const statFixtureTable = createFixturePostTable(`
    <table class="plhin" id="pid101" summary="pid101">
      <tbody><tr>
        <td class="pls" rowspan="2">
          <div id="favatar101" class="pls cl favatar">
            <div class="pi"><div class="authi"><a class="xw1">2035年</a></div></div>
            <div class="p_pop blk bui" id="userinfo101">
              <div class="i y"><div class="cl">
                <p>精华 0 <span class="pipe">|</span> 战斗力 75 鹅 <span class="pipe">|</span> 回帖 1978</p>
              </div></div>
            </div>
            <div class="tns xg2"><table><tbody><tr>
              <th><p><a class="xi2">0</a></p>精华</th>
              <th><p><a class="xi2">75</a></p>战斗力</th>
              <td><p><a class="xi2">1978</a></p>回帖</td>
            </tr></tbody></table></div>
          </div>
        </td>
      </tr></tbody>
    </table>
  `);
  assert.equal(getPostAuthorCombatPower(statFixtureTable), 75);

  const popupOnlyFixtureTable = createFixturePostTable(`
    <table class="plhin" id="pid102" summary="pid102">
      <tbody><tr>
        <td class="pls" rowspan="2">
          <div class="p_pop blk bui" id="userinfo102">
            <div class="i y"><div class="cl">
              <p>精华 0 <span class="pipe">|</span> 战斗力 -12 鹅 <span class="pipe">|</span> 回帖 8</p>
            </div></div>
          </div>
        </td>
      </tr></tbody>
    </table>
  `);
  assert.equal(getPostAuthorCombatPower(popupOnlyFixtureTable), -12);

  const numericOnlyFixtureTable = createFixturePostTable(`
    <table class="plhin" id="pid103" summary="pid103">
      <tbody><tr>
        <td class="pls" rowspan="2">
          <div class="tns xg2"><table><tbody><tr>
            <th><p><a class="xi2">0</a></p></th>
            <th><p><a class="xi2">75</a></p></th>
            <td><p><a class="xi2">1978</a></p></td>
          </tr></tbody></table></div>
        </td>
      </tr></tbody>
    </table>
  `);
  assert.equal(getPostAuthorCombatPower(numericOnlyFixtureTable), 75);
};

const testActualHidingAndRestore = () => {
  setFeatureSettings();
  const lowTable = createPostTable(["0精华", "9战斗力"]);
  const equalTable = createPostTable(["0精华", "10战斗力"]);
  const highTable = createPostTable(["0精华", "11战斗力"]);
  const missingTable = createPostTable(["0精华", "12"]);
  const popupFallbackTable = createPostTable({
    ".pls .tns.xg2 th": [],
    ".pls .p_pop p": ["精华 0 | 战斗力 9 鹅 | 回帖 100"],
  });
  const tables = [
    lowTable,
    equalTable,
    highTable,
    missingTable,
    popupFallbackTable,
  ];

  hideLowCombatPowerPostsInTables(tables);
  assert.equal(hidden(lowTable), true, "低于阈值的楼层应隐藏。");
  assert.equal(hidden(equalTable), false, "等于阈值的楼层不应隐藏。");
  assert.equal(hidden(highTable), false, "高于阈值的楼层不应隐藏。");
  assert.equal(hidden(missingTable), false, "缺少战斗力数据的楼层不应隐藏。");
  assert.equal(hidden(popupFallbackTable), true, "仅用户信息浮层含战斗力时也应正常隐藏。");

  setFeatureSettings({ lowCombatPowerThreshold: -5 });
  const negativeEqualTable = createPostTable(["0精华", "-5战斗力"]);
  const negativeLowTable = createPostTable(["0精华", "-6战斗力"]);
  hideLowCombatPowerPostsInTables([negativeEqualTable, negativeLowTable]);
  assert.equal(hidden(negativeEqualTable), false);
  assert.equal(hidden(negativeLowTable), true);

  setFeatureSettings({ hideLowCombatPowerPosts: false });
  hideLowCombatPowerPostsInTables([lowTable, negativeLowTable, popupFallbackTable]);
  assert.equal(hidden(lowTable), false, "关闭功能后应移除隐藏状态。");
  assert.equal(hidden(negativeLowTable), false, "关闭功能后应移除隐藏状态。");
  assert.equal(hidden(popupFallbackTable), false, "关闭功能后应移除隐藏状态。");

  setFeatureSettings({ enablePostBlocking: false });
  hideLowCombatPowerPostsInTables([lowTable]);
  assert.equal(hidden(lowTable), false, "关闭帖子屏蔽后应移除隐藏状态。");

  setFeatureSettings({
    enablePostBlocking: true,
    hideLowCombatPowerPosts: true,
    lowCombatPowerThreshold: 0,
  });
  const zeroTable = createPostTable(["0精华", "0战斗力"]);
  const negativeTable = createPostTable(["0精华", "-1战斗力"]);
  hideLowCombatPowerPostsInTables([zeroTable, negativeTable]);
  assert.equal(hidden(zeroTable), false, "战斗力为 0 且阈值 0 时不应隐藏。");
  assert.equal(hidden(negativeTable), true, "阈值为 0 时应隐藏负数战斗力楼层。");
};

const testRestoreManagedVisibilityConvergesLowCombatPowerState = () => {
  const table = createPostTable(["0精华", "5战斗力"]);
  const originalQuerySelectorAll = sandbox.document.querySelectorAll;
  sandbox.document.querySelectorAll = (selector) =>
    selector === "table.plhin" ? [table] : [];
  try {
    setFeatureSettings({
      enablePostBlocking: true,
      hideLowCombatPowerPosts: true,
      lowCombatPowerThreshold: 10,
    });
    restoreManagedVisibilityAfterDataImport();
    assert.equal(hidden(table), true, "导入/清除后仍满足条件时应保持隐藏。");

    setFeatureSettings({
      enablePostBlocking: true,
      hideLowCombatPowerPosts: false,
      lowCombatPowerThreshold: 10,
    });
    restoreManagedVisibilityAfterDataImport();
    assert.equal(hidden(table), false, "关闭功能后恢复可见性。");

    setFeatureSettings({
      enablePostBlocking: true,
      hideLowCombatPowerPosts: true,
      lowCombatPowerThreshold: 5,
    });
    restoreManagedVisibilityAfterDataImport();
    assert.equal(hidden(table), false, "阈值等于战斗力时应恢复可见性。");

    setFeatureSettings({
      enablePostBlocking: true,
      hideLowCombatPowerPosts: true,
      lowCombatPowerThreshold: 6,
    });
    restoreManagedVisibilityAfterDataImport();
    assert.equal(hidden(table), true, "阈值高于战斗力时应重新隐藏。");

    restoreManagedVisibilityAfterDataImport({
      ...getSettings(),
      enablePostBlocking: true,
      hideLowCombatPowerPosts: false,
      lowCombatPowerThreshold: 10,
    });
    assert.equal(
      hidden(table),
      false,
      "restore 应使用传入的 settings 快照，而非缓存中的旧值。"
    );
  } finally {
    sandbox.document.querySelectorAll = originalQuerySelectorAll;
  }
};

const testFullEffectsPath = () => {
  const table = createPostTable(["0精华", "3战斗力"]);
  const originalQuerySelectorAll = sandbox.document.querySelectorAll;
  sandbox.document.querySelectorAll = (selector) =>
    selector === "table.plhin" ? [table] : [];
  try {
    setFeatureSettings({
      enablePostBlocking: true,
      hideLowCombatPowerPosts: true,
      lowCombatPowerThreshold: 10,
    });
    s1pPageEnhancementProjectionEffects.hideLowCombatPowerPosts();
    assert.equal(hidden(table), true, "全量效果入口应隐藏低战斗力楼层。");

    setFeatureSettings({ hideLowCombatPowerPosts: false });
    s1pPageEnhancementProjectionEffects.hideLowCombatPowerPosts();
    assert.equal(hidden(table), false, "全量效果入口应在关闭后恢复楼层。");
  } finally {
    sandbox.document.querySelectorAll = originalQuerySelectorAll;
  }
};

const testSettingsSemantics = () => {
  ["hideLowCombatPowerPosts", "lowCombatPowerThreshold"].forEach((key) => {
    assert.deepStrictEqual(
      toPlainObject(s1pSettingsSemantics.resolveChangedPaths([key])),
      {
        effectClass: "lightweight",
        runtimeIntents: ["low_combat_power_posts"],
        modalTabs: ["threads"],
      },
      `${key} 应触发低战斗力楼层刷新。`
    );
  });
};

testSharedThresholdConstantsAndCssContract();
testCombatPowerParsing();
testSettingsDefaultsAndNormalization();
testCombatPowerLookupWithAndWithoutNuxMarkup();
testActualHidingAndRestore();
testRestoreManagedVisibilityConvergesLowCombatPowerState();
testFullEffectsPath();
testSettingsSemantics();

console.log("Low combat power post blocking tests passed.");
