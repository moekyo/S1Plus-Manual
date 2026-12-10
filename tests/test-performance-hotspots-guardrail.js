#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { createHarness } = require("./s1plus-test-helpers");

const repoRoot = path.resolve(__dirname, "..");
const src = fs.readFileSync(path.join(repoRoot, "S1Plus.js"), "utf8");
const staticData = JSON.parse(
  fs.readFileSync(path.join(repoRoot, "S1Plus-static-data.json"), "utf8")
);

const { hooks } = createHarness({
  hookErrorMessage: "未能从 S1Plus.js 加载性能热点栅栏测试钩子。",
});

// 1. Guardrail: getPostAnchorScrollOffset must NOT fall back to O(N) body * scan when elementsFromPoint exists.
{
  let computedStyleCalls = 0;
  const queriedSelectors = [];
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
  const bodyNodes = [navBar];
  for (let i = 0; i < 5000; i += 1) {
    bodyNodes.push({
      __style: { position: "static", display: "block", visibility: "visible" },
      getBoundingClientRect: () => ({
        top: 200 + i * 20,
        bottom: 220 + i * 20,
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
    elementsFromPoint: (_x, y) => (y <= 40 ? [navBar] : [bodyNodes[10]]),
    // 只记录，不在这里断言：生产代码把 querySelectorAll 包在空 catch 里，
    // 在 stub 内抛断言会被吞掉，导致「回退到全页扫描」也照样通过。
    querySelectorAll: (sel) => {
      queriedSelectors.push(sel);
      return [navBar];
    },
  };
  const win = {
    innerWidth: 1200,
    getComputedStyle: (el) => {
      computedStyleCalls += 1;
      return el.__style;
    },
  };
  const offset = hooks.getPostAnchorScrollOffsetForTest(doc, win);
  assert.deepEqual(
    queriedSelectors.filter((sel) => sel.includes("body *")),
    [],
    "存在 elementsFromPoint 时不得触发全页 body * 扫描。"
  );
  assert.ok(
    queriedSelectors.length > 0,
    "elementsFromPoint 路径仍应执行语义兜底查询（header/nav/内联 fixed|sticky）。"
  );
  assert.equal(offset, 48);
  assert.ok(
    computedStyleCalls <= 2,
    `elementsFromPoint 路径下 getComputedStyle 调用次数过高（基线 2）：${computedStyleCalls}`
  );
}

// 2. Guardrail: sanitizeInlineActionLabelHtml must memoize static SVG icons (0 template creations on warm hit).
{
  const icons = Object.values(staticData.icons.toolbar || {});
  assert.ok(icons.length > 0, "工具栏静态图标列表不应为空。");
  let templateCreations = 0;
  const mockDoc = {
    createElement: (tag) => {
      templateCreations += 1;
      return {
        tagName: tag.toUpperCase(),
        content: { childNodes: [] },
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
  assert.ok(sStart > 0 && sEnd > sStart, "未能定位 HTML 清洗策略代码块。");
  const fn = new Function(
    "document",
    "Node",
    "getSafeUrlAttributeValue",
    src.slice(sStart, sEnd) + "\nreturn { sanitizeInlineActionLabelHtml };"
  )(mockDoc, { ELEMENT_NODE: 1, COMMENT_NODE: 8 }, (v) => v);

  icons.forEach((svg) => fn.sanitizeInlineActionLabelHtml(svg));
  templateCreations = 0;
  for (let i = 0; i < 200; i += 1) {
    fn.sanitizeInlineActionLabelHtml(icons[i % icons.length]);
  }
  assert.equal(
    templateCreations,
    0,
    "重复清洗静态 SVG 图标时应 100% 命中缓存，不应创建新的 <template>。"
  );
}

// 3. Guardrail: applyNuxDarkTextContrastFix must batch reads before writes (<= 1 forced style recalc).
{
  const extractBalancedBlock = (source, startMarker, endFnMarker) => {
    const startIdx = source.indexOf(startMarker);
    const fnIdx = startIdx >= 0 ? source.indexOf(endFnMarker, startIdx) : -1;
    if (startIdx < 0 || fnIdx < 0) return "";
    const braceStart = source.indexOf("{", fnIdx);
    if (braceStart < 0) return "";
    let depth = 0;
    for (let i = braceStart; i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          const semi = source[i + 1] === ";" ? i + 2 : i + 1;
          return source.slice(startIdx, semi);
        }
      }
    }
    return "";
  };
  const colorCode = extractBalancedBlock(src, "const parseRgbaColor =", "const blendRgbaOver =");
  const start = src.indexOf("const resolveNuxRenderedThemeEvidence =");
  const end = src.indexOf("const injectNuxCompatibilityStyles =");
  assert.ok(
    colorCode.length > 0 &&
      colorCode.endsWith("};") &&
      colorCode.includes("parseRgbaColor") &&
      colorCode.includes("blendRgbaOver") &&
      start > 0 &&
      end > start,
    "未能定位深色对比度修复代码块。"
  );
  const contrastFixCode = colorCode + "\n" + src.slice(start, end);

  let styleRecalcTriggers = 0;
  let styleDirty = false;
  class MockEl {
    constructor(tag, parent = null, bg = "rgba(0, 0, 0, 0)", color = "rgb(20, 20, 20)", styleAttr = "") {
      this.tagName = tag;
      this.parentElement = parent;
      this._bg = bg;
      this._color = color;
      this._attrs = new Map();
      if (styleAttr) this._attrs.set("style", styleAttr);
      this.textContent = "Post text";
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
      if (sel.includes("div.quote")) return this.tagName === "DIV" && this._classes.has("quote");
      if (sel.includes("td.t_f")) return this.tagName === "TD" && this._classes.has("t_f");
      return true;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === "td.t_f" && cur.tagName === "TD" && cur._classes.has("t_f")) return cur;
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
    for (let k = 0; k < 5; k += 1) {
      const box = new MockEl("DIV", td, "rgb(255, 255, 255)", "rgb(10, 10, 10)", "background-color: #fff");
      lightBgNodes.push(box);
      const span = new MockEl("SPAN", box, "rgba(0, 0, 0, 0)", "rgb(15, 15, 15)", "color: #0f0f0f");
      darkTextNodes.push(span);
    }
  }

  const mockDoc = {
    documentElement: root,
    body,
    createElement: () => new MockEl("SPAN"),
    querySelectorAll: (sel) => {
      if (sel.includes("s1p-light-bg-content")) return lightBgNodes.filter((n) => n._classes.has("s1p-light-bg-content"));
      if (sel.includes("s1p-nux-dark-text-fixed")) return darkTextNodes.filter((n) => n._classes.has("s1p-nux-dark-text-fixed"));
      if (sel.includes("bgcolor")) return lightBgNodes;
      return darkTextNodes;
    },
  };
  const mockWin = {
    getComputedStyle: (el) => {
      if (styleDirty) {
        styleRecalcTriggers += 1;
        styleDirty = false;
      }
      return { backgroundColor: el._bg, color: el._color, getPropertyValue: () => "" };
    },
  };

  const fn = new Function(
    "window", "document", "Element", "HTMLElement",
    "NUX_DARK_TEXT_MIN_CONTRAST_RATIO", "NUX_DARK_TEXT_FIX_CLASS", "NUX_LIGHT_BG_CONTENT_CLASS",
    "NUX_LIGHT_BG_MIN_LUMINANCE", "NUX_LIGHT_BG_REMOVED_ATTR", "NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR",
    "NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR", "NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR",
    "NUX_DARK_TEXT_CANDIDATE_SELECTOR", "NUX_LIGHT_BG_CANDIDATE_SELECTOR",
    "NUX_DARK_TEXT_IGNORED_TAGS", "NUX_SEGMENTED_CONTRAST_FIX_CLASS", "NUX_VINE_TAB_TONE_CLASS",
    "NUX_TRANSITION_ISOLATION_CLASS", "NUX_SEGMENTED_ACTIVE_TEXT_COLOR_VAR",
    "NUX_SETTINGS_SCROLLBAR_THUMB_VAR", "NUX_SETTINGS_SCROLLBAR_THUMB_HOVER_VAR",
    "NUX_SEGMENTED_LOW_CONTRAST_SEC_SIGNATURES", "NUX_VINE_SEC_SIGNATURE",
    "NUX_THEME_SEC_SIGNATURE_TOLERANCE", "S1P_THEME_DARK_CLASS", "S1P_THEME_LIGHT_CLASS",
    "S1P_NUX_ENABLED_CLASS", "S1P_THEME_SOURCE_ATTR", "S1P_NUX_MARKER_SELECTOR",
    "S1P_NUX_RENDERED_DARK_BG_MAX_LUMINANCE", "S1P_NUX_RENDERED_LIGHT_BG_MIN_LUMINANCE",
    "S1P_NUX_RENDERED_DIRECTIONAL_CONTRAST_MIN_RATIO", "S1P_NUX_RENDERED_OPAQUE_COLOR_MIN_ALPHA",
    "S1P_NUX_PALETTE_PROPERTIES", "currentS1pThemeState", "s1pSystemDarkMediaQuery",
    contrastFixCode + "\nreturn { applyNuxDarkTextContrastFix };"
  )(
    mockWin, mockDoc, MockEl, MockEl,
    2.8, "s1p-nux-dark-text-fixed", "s1p-light-bg-content",
    0.72, "data-s1p-light-bg-removed", "data-s1p-light-bg-original-style",
    "data-s1p-light-bg-original-bgcolor", "data-s1p-light-bg-original-color",
    "td.t_f [style*='color:']", "td.t_f [bgcolor]",
    new Set(["IMG", "VIDEO", "SVG"]), "s1p-nux-segmented-contrast-fix", "s1p-nux-vine-tab-tone",
    "s1p-nux-transition-isolation", "--s1p-segmented-active-contrast-text",
    "--s1p-settings-scrollbar-thumb", "--s1p-settings-scrollbar-thumb-hover",
    [], { r: 54, g: 255, b: 114 }, 3, "s1p-theme-dark", "s1p-theme-light",
    "s1p-nux-enabled", "data-s1p-theme-source", "#flk", 0.28, 0.62, 4.5, 0.9, [],
    { isDark: true, nuxEnabled: true, source: "nux-darktheme" }, null
  );

  fn.applyNuxDarkTextContrastFix(null);
  assert.ok(
    styleRecalcTriggers <= 1,
    `深色对比度修复应分相位读写，强制样式重算次数不得超过 1，实测：${styleRecalcTriggers}`
  );
}

// 4. Guardrail: collectPlainUrlAutolinkCandidateTextNodes must reject skipped root elements.
{
  const aStart = src.indexOf("const S1P_PLAIN_URL_AUTOLINK_SKIP_TAGS =");
  const aEnd = src.indexOf("const buildPlainUrlAutolinkFragment =");
  assert.ok(aStart > 0 && aEnd > aStart, "未能定位自动补链遍历代码块。");
  let walkerCreated = false;
  class MockElement {
    constructor(tagName, matchesSkip = false) {
      this.tagName = tagName;
      this._matchesSkip = matchesSkip;
    }
    matches() {
      return this._matchesSkip;
    }
    closest() {
      return this._matchesSkip ? this : null;
    }
  }
  const fn = new Function(
    "Element", "document", "NodeFilter", "PLAIN_URL_AUTOLINK_SKIP_SELECTOR", "URL_DETECTOR_REGEX",
    src.slice(aStart, aEnd) + "\nreturn { collectPlainUrlAutolinkCandidateTextNodes };"
  )(
    MockElement,
    {
      createTreeWalker: () => {
        walkerCreated = true;
        return { nextNode: () => false };
      },
    },
    { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
    ".s1p-modal, code",
    /(?:https?:\/\/|www\.)/i
  );

  assert.deepEqual(
    fn.collectPlainUrlAutolinkCandidateTextNodes(new MockElement("DIV", true)),
    []
  );
  assert.deepEqual(
    fn.collectPlainUrlAutolinkCandidateTextNodes(new MockElement("CODE", false)),
    []
  );
  assert.equal(walkerCreated, false, "命中 skip 规则的根节点不应创建 TreeWalker。");
}

console.log("[performance-hotspots-guardrail] all hotspot regression guardrails verified.");
