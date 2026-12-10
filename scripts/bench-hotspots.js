#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");
const { createHarness } = require("../tests/s1plus-test-helpers");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "S1Plus.js");
const staticDataPath = path.join(repoRoot, "S1Plus-static-data.json");
const src = fs.readFileSync(sourcePath, "utf8");

const { hooks } = createHarness({
  hookErrorMessage: "Failed to load S1Plus.js harness",
});

function benchPostAnchor() {
  const N = 5000;
  let computedStyleCalls = 0;
  const elements = [];
  const navBar = {
    id: "nv",
    __style: { position: "fixed", display: "block", visibility: "visible" },
    getBoundingClientRect: () => ({
      top: 0,
      bottom: 40,
      left: 0,
      right: 1200,
      width: 1200,
      height: 40,
    }),
  };
  elements.push(navBar);
  for (let i = 0; i < N; i += 1) {
    elements.push({
      __style: { position: "static", display: "block", visibility: "visible" },
      getBoundingClientRect: () => ({
        top: 100 + i * 20,
        bottom: 120 + i * 20,
        left: 0,
        right: 800,
        width: 800,
        height: 20,
      }),
    });
  }
  const doc = {
    documentElement: { clientWidth: 1200 },
    getElementById: (id) => (id === "nv" ? navBar : null),
    querySelectorAll: (sel) => (sel === "body *" ? elements : [navBar]),
    elementsFromPoint: (_x, y) => (y <= 40 ? [navBar] : [elements[10]]),
  };
  const win = {
    innerWidth: 1200,
    getComputedStyle: (el) => {
      computedStyleCalls += 1;
      const s = el.__style;
      return { position: s.position, display: s.display, visibility: s.visibility };
    },
  };

  hooks.getPostAnchorScrollOffsetForTest(doc, win);
  computedStyleCalls = 0;

  const ITERS = 50;
  const t0 = performance.now();
  let lastOffset = 0;
  for (let i = 0; i < ITERS; i += 1) {
    lastOffset = hooks.getPostAnchorScrollOffsetForTest(doc, win);
  }
  const elapsed = performance.now() - t0;
  return {
    name: "getPostAnchorScrollOffset (5000 DOM nodes x 50 runs)",
    elapsedMs: +elapsed.toFixed(3),
    computedStyleCalls,
    callsPerRun: computedStyleCalls / ITERS,
    lastOffset,
  };
}

function benchEquality() {
  const startIdx = src.indexOf("const isComparableObjectValue =");
  const endIdx = src.indexOf("const getCoreBusinessDataShardIndex =");
  const eqCode = src.slice(startIdx, endIdx);
  const fn = new Function(
    eqCode +
      "\nreturn { isComparableObjectValue, areComparableValuesEqual, hasComparableValueChanged };"
  )();

  // 保留改造前实现作为同机 A/B 对照组（shape signature + deep equal）。
  const computeLegacyShapeSignature = (value) => {
    if (value === null) return "null";
    const valueType = typeof value;
    if (valueType !== "object") return `${valueType}:${String(value)}`;
    if (Array.isArray(value)) {
      const length = value.length;
      const firstType = length > 0 ? typeof value[0] : "none";
      const lastType = length > 0 ? typeof value[length - 1] : "none";
      return `array:${length}:${firstType}:${lastType}`;
    }
    const keys = Object.keys(value).sort();
    let keyHash = 2166136261;
    for (const key of keys) {
      for (let i = 0; i < key.length; i += 1) {
        keyHash ^= key.charCodeAt(i);
        keyHash = Math.imul(keyHash, 16777619);
      }
      keyHash = Math.imul(keyHash ^ key.length, 16777619);
    }
    return `object:${keys.length}:${keyHash >>> 0}`;
  };
  const hasComparableValueChangedLegacy = (currentValue, nextValue) => {
    if (
      computeLegacyShapeSignature(currentValue) !==
      computeLegacyShapeSignature(nextValue)
    ) {
      return true;
    }
    return !fn.areComparableValuesEqual(currentValue, nextValue);
  };

  const objA = {};
  const objB = {};
  for (let i = 0; i < 1000; i += 1) {
    const entry = {
      page: 5,
      floor: 120,
      lastPostId: "69860" + i,
      updatedAt: 1700000000000 + i,
    };
    objA[String(2000000 + i)] = { ...entry };
    objB[String(2000000 + i)] = { ...entry };
  }
  const objC = {
    ...objB,
    2000500: {
      page: 6,
      floor: 150,
      lastPostId: "6986999",
      updatedAt: 1700009999999,
    },
  };

  hasComparableValueChangedLegacy(objA, objA);
  hasComparableValueChangedLegacy(objA, objC);
  fn.hasComparableValueChanged(objA, objA);
  fn.hasComparableValueChanged(objA, objC);

  const ITERS = 500;
  const tLegacy0 = performance.now();
  for (let i = 0; i < ITERS; i += 1) {
    hasComparableValueChangedLegacy(objA, objA);
    hasComparableValueChangedLegacy(objA, objC);
  }
  const legacyElapsed = performance.now() - tLegacy0;

  const tNew0 = performance.now();
  for (let i = 0; i < ITERS; i += 1) {
    fn.hasComparableValueChanged(objA, objA);
    fn.hasComparableValueChanged(objA, objC);
  }
  const newElapsed = performance.now() - tNew0;
  return {
    name: "hasComparableValueChanged (1000-entry object x 500 runs, same-machine A/B)",
    legacyElapsedMs: +legacyElapsed.toFixed(3),
    elapsedMs: +newElapsed.toFixed(3),
    speedup: `${(legacyElapsed / newElapsed).toFixed(2)}x`,
  };
}

function benchSanitizeIcon() {
  const staticData = JSON.parse(fs.readFileSync(staticDataPath, "utf8"));
  const icons = Object.values(staticData.icons.toolbar || {});

  let templateCreations = 0;
  const mockDoc = {
    createElement: (tag) => {
      templateCreations += 1;
      return {
        tagName: tag.toUpperCase(),
        content: {
          childNodes: [
            {
              nodeType: 1,
              tagName: "SVG",
              attributes: [
                { name: "viewBox", value: "0 0 24 24" },
                { name: "width", value: "16" },
                { name: "height", value: "16" },
                { name: "fill", value: "none" },
              ],
              childNodes: [
                {
                  nodeType: 1,
                  tagName: "PATH",
                  attributes: [{ name: "d", value: "M12 2L2 22h20L12 2z" }],
                  childNodes: [],
                  removeAttribute() {},
                  setAttribute() {},
                },
              ],
              removeAttribute() {},
              setAttribute() {},
            },
          ],
        },
        _html: "",
        get innerHTML() {
          return this._html;
        },
        set innerHTML(v) {
          this._html = v;
        },
      };
    },
    createTextNode: (t) => ({ nodeType: 3, textContent: t }),
  };

  const sStart = src.indexOf("const S1P_EMPTY_ATTR_SET =");
  const sEnd = src.indexOf("const sanitizeAdvancedModalHtml =");
  const sCode = src.slice(sStart, sEnd);
  const fn = new Function(
    "document",
    "Node",
    "getSafeUrlAttributeValue",
    sCode + "\nreturn { sanitizeInlineActionLabelHtml };"
  )(mockDoc, { ELEMENT_NODE: 1, COMMENT_NODE: 8 }, (v) => v);

  icons.forEach((svg) => fn.sanitizeInlineActionLabelHtml(svg));
  templateCreations = 0;

  const ITERS = 3600;
  const t0 = performance.now();
  for (let i = 0; i < ITERS; i += 1) {
    fn.sanitizeInlineActionLabelHtml(icons[i % icons.length]);
  }
  const elapsed = performance.now() - t0;
  return {
    name: "sanitizeInlineActionLabelHtml (3600 static SVG calls)",
    elapsedMs: +elapsed.toFixed(3),
    templateCreations,
  };
}

function benchDarkTextFix() {
  const colorStart = src.indexOf("const parseRgbaColor =");
  const blendStart = src.indexOf("const blendRgbaOver =", colorStart);
  let braceStart = src.indexOf("{", blendStart);
  let depth = 0;
  let colorEnd = -1;
  for (let i = braceStart; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        colorEnd = src[i + 1] === ";" ? i + 2 : i + 1;
        break;
      }
    }
  }
  const start = src.indexOf("const resolveNuxRenderedThemeEvidence =");
  const end = src.indexOf("const injectNuxCompatibilityStyles =");
  const code = src.slice(colorStart, colorEnd) + "\n" + src.slice(start, end);

  let computedStyleCalls = 0;
  let styleRecalcTriggers = 0;
  let styleDirty = false;

  class MockEl {
    constructor(
      tag,
      parent = null,
      bg = "rgba(0, 0, 0, 0)",
      color = "rgb(20, 20, 20)",
      styleAttr = ""
    ) {
      this.tagName = tag;
      this.parentElement = parent;
      this._bg = bg;
      this._color = color;
      this._attrs = new Map();
      if (styleAttr) this._attrs.set("style", styleAttr);
      this.textContent = "Sample post text";
      this._classes = new Set();
      this.classList = {
        add: (c) => {
          this._classes.add(c);
          styleDirty = true;
        },
        remove: (c) => {
          this._classes.delete(c);
          styleDirty = true;
        },
        toggle: (c, force) => {
          const had = this._classes.has(c);
          const next = force === undefined ? !had : Boolean(force);
          if (next) this._classes.add(c);
          else this._classes.delete(c);
          if (had !== next) styleDirty = true;
        },
        contains: (c) => this._classes.has(c),
      };
      this.style = {
        color,
        webkitTextFillColor: "",
        backgroundColor: "",
        background: "",
        setProperty: (k, v) => {
          styleDirty = true;
          if (k === "background-color") {
            this._bg = v === "transparent" ? "rgba(0, 0, 0, 0)" : v;
          }
        },
        removeProperty: () => {
          styleDirty = true;
        },
      };
    }
    hasAttribute(k) {
      return this._attrs.has(k);
    }
    getAttribute(k) {
      return this._attrs.get(k) ?? null;
    }
    setAttribute(k, v) {
      this._attrs.set(k, String(v));
      styleDirty = true;
    }
    removeAttribute(k) {
      this._attrs.delete(k);
      styleDirty = true;
    }
    matches(sel) {
      if (sel.includes("div.quote")) {
        return this.tagName === "DIV" && this._classes.has("quote");
      }
      if (sel.includes("td.t_f")) {
        return this.tagName === "TD" && this._classes.has("t_f");
      }
      return true;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === "td.t_f" && cur.tagName === "TD" && cur._classes.has("t_f")) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll() {
      return [];
    }
  }

  const root = new MockEl("HTML", null, "rgb(20, 20, 20)");
  const body = new MockEl("BODY", root, "rgb(20, 20, 20)");
  const lightBgNodes = [];
  const darkTextNodes = [];

  for (let p = 0; p < 30; p += 1) {
    const td = new MockEl("TD", body, "rgb(28, 28, 28)");
    td._classes.add("t_f");
    const wrapper1 = new MockEl("DIV", td);
    const wrapper2 = new MockEl("DIV", wrapper1);
    for (let k = 0; k < 5; k += 1) {
      const box = new MockEl(
        "DIV",
        wrapper2,
        "rgb(255, 255, 255)",
        "rgb(10, 10, 10)",
        "background-color: #ffffff; color: #111111"
      );
      lightBgNodes.push(box);
      const span = new MockEl(
        "SPAN",
        box,
        "rgba(0, 0, 0, 0)",
        "rgb(15, 15, 15)",
        "color: #0f0f0f"
      );
      darkTextNodes.push(span);
    }
  }

  const mockDoc = {
    documentElement: root,
    body,
    createElement: () => new MockEl("SPAN"),
    querySelectorAll: (sel) => {
      if (sel.includes("s1p-light-bg-content")) {
        return lightBgNodes.filter((n) => n._classes.has("s1p-light-bg-content"));
      }
      if (sel.includes("s1p-nux-dark-text-fixed")) {
        return darkTextNodes.filter((n) =>
          n._classes.has("s1p-nux-dark-text-fixed")
        );
      }
      if (sel.includes("bgcolor")) return lightBgNodes;
      return darkTextNodes;
    },
  };
  const mockWin = {
    getComputedStyle: (el) => {
      computedStyleCalls += 1;
      if (styleDirty) {
        styleRecalcTriggers += 1;
        styleDirty = false;
      }
      return {
        backgroundColor: el._bg,
        color: el._color,
        getPropertyValue: () => "",
      };
    },
  };

  const fn = new Function(
    "window",
    "document",
    "Element",
    "HTMLElement",
    "NUX_DARK_TEXT_MIN_CONTRAST_RATIO",
    "NUX_DARK_TEXT_FIX_CLASS",
    "NUX_LIGHT_BG_CONTENT_CLASS",
    "NUX_LIGHT_BG_MIN_LUMINANCE",
    "NUX_LIGHT_BG_REMOVED_ATTR",
    "NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR",
    "NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR",
    "NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR",
    "NUX_DARK_TEXT_CANDIDATE_SELECTOR",
    "NUX_LIGHT_BG_CANDIDATE_SELECTOR",
    "NUX_DARK_TEXT_IGNORED_TAGS",
    "NUX_SEGMENTED_CONTRAST_FIX_CLASS",
    "NUX_VINE_TAB_TONE_CLASS",
    "NUX_TRANSITION_ISOLATION_CLASS",
    "NUX_SEGMENTED_ACTIVE_TEXT_COLOR_VAR",
    "NUX_SETTINGS_SCROLLBAR_THUMB_VAR",
    "NUX_SETTINGS_SCROLLBAR_THUMB_HOVER_VAR",
    "NUX_SEGMENTED_LOW_CONTRAST_SEC_SIGNATURES",
    "NUX_VINE_SEC_SIGNATURE",
    "NUX_THEME_SEC_SIGNATURE_TOLERANCE",
    "S1P_THEME_DARK_CLASS",
    "S1P_THEME_LIGHT_CLASS",
    "S1P_NUX_ENABLED_CLASS",
    "S1P_THEME_SOURCE_ATTR",
    "S1P_NUX_MARKER_SELECTOR",
    "S1P_NUX_RENDERED_DARK_BG_MAX_LUMINANCE",
    "S1P_NUX_RENDERED_LIGHT_BG_MIN_LUMINANCE",
    "S1P_NUX_RENDERED_DIRECTIONAL_CONTRAST_MIN_RATIO",
    "S1P_NUX_RENDERED_OPAQUE_COLOR_MIN_ALPHA",
    "S1P_NUX_PALETTE_PROPERTIES",
    "currentS1pThemeState",
    "s1pSystemDarkMediaQuery",
    code + "\nreturn { applyNuxDarkTextContrastFix };"
  )(
    mockWin,
    mockDoc,
    MockEl,
    MockEl,
    2.8,
    "s1p-nux-dark-text-fixed",
    "s1p-light-bg-content",
    0.72,
    "data-s1p-light-bg-removed",
    "data-s1p-light-bg-original-style",
    "data-s1p-light-bg-original-bgcolor",
    "data-s1p-light-bg-original-color",
    "td.t_f [style*='color:']",
    "td.t_f [bgcolor]",
    new Set(["IMG", "VIDEO", "SVG"]),
    "s1p-nux-segmented-contrast-fix",
    "s1p-nux-vine-tab-tone",
    "s1p-nux-transition-isolation",
    "--s1p-segmented-active-contrast-text",
    "--s1p-settings-scrollbar-thumb",
    "--s1p-settings-scrollbar-thumb-hover",
    [],
    { r: 54, g: 255, b: 114 },
    3,
    "s1p-theme-dark",
    "s1p-theme-light",
    "s1p-nux-enabled",
    "data-s1p-theme-source",
    "#flk",
    0.28,
    0.62,
    4.5,
    0.9,
    [],
    { isDark: true, nuxEnabled: true, source: "nux-darktheme" },
    null
  );

  const t0 = performance.now();
  fn.applyNuxDarkTextContrastFix(null);
  const elapsed = performance.now() - t0;
  return {
    name: "applyNuxDarkTextContrastFix (30 posts, 150 light-bg + 150 dark-text nodes)",
    elapsedMs: +elapsed.toFixed(3),
    computedStyleCalls,
    styleRecalcTriggers,
  };
}

console.log(
  JSON.stringify(
    [
      benchPostAnchor(),
      benchEquality(),
      benchSanitizeIcon(),
      benchDarkTextFix(),
    ],
    null,
    2
  )
);
