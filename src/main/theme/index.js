import {
  parseRgbaColor,
  getRelativeLuminance,
  getContrastRatio,
  blendRgbaOver,
} from "../../shared/color.js";

let s1pThemeDeleteHoverIcon = "";
export const configureThemeAssets = ({ deleteHoverIcon } = {}) => {
  if (typeof deleteHoverIcon === "string") {
    s1pThemeDeleteHoverIcon = deleteHoverIcon;
  }
};

  // --- S1 NUX 兼容性检测 ---
  let isS1NuxEnabled = false;
  const NUX_DARK_TEXT_MIN_CONTRAST_RATIO = 2.8;
  const NUX_DARK_TEXT_FIX_CLASS = "s1p-nux-dark-text-fixed";
  const NUX_LIGHT_BG_CONTENT_CLASS = "s1p-light-bg-content";
  const NUX_LIGHT_BG_MIN_LUMINANCE = 0.72;
  const NUX_LIGHT_BG_REMOVED_ATTR = "data-s1p-light-bg-removed";
  const NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR = "data-s1p-light-bg-original-style";
  const NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR = "data-s1p-light-bg-original-bgcolor";
  const NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR = "data-s1p-light-bg-original-color";
  const NUX_DARK_TEXT_CANDIDATE_SELECTOR =
    [
      "td.t_f [style*='color:']",
      "td.t_f [style*='-webkit-text-fill-color']",
      "td.t_f font[color]",
      "td.t_f span[color]",
      "td.t_f a[color]",
      "td.t_f p[color]",
      "td.t_f div[color]",
      "td.t_f em[color]",
      "td.t_f strong[color]",
      "td.t_f b[color]",
      "td.t_f i[color]",
      "td.t_f u[color]",
      "td.t_f li[color]",
      "td.t_f blockquote[color]",
    ].join(", ");
  const NUX_LIGHT_BG_CANDIDATE_SELECTOR =
    [
      "td.t_f[style*='background']",
      "td.t_f[style*='Background']",
      "td.t_f[style*='BACKGROUND']",
      "td.t_f[bgcolor]",
      "td.t_f[data-s1p-light-bg-removed]",
      "td.t_f [style*='background']",
      "td.t_f [style*='Background']",
      "td.t_f [style*='BACKGROUND']",
      "td.t_f [bgcolor]",
      "td.t_f [data-s1p-light-bg-removed]",
      "td.t_f table",
      "td.t_f td",
      "td.t_f th",
      "td.t_f blockquote",
      "td.t_f div.quote",
      "td.t_f pre",
      "td.t_f code",
    ].join(", ");
  const NUX_DARK_TEXT_IGNORED_TAGS = new Set([
    "IMG",
    "VIDEO",
    "SVG",
    "PATH",
    "CODE",
    "PRE",
    "SCRIPT",
    "STYLE",
    "IFRAME",
    "INPUT",
    "TEXTAREA",
    "BUTTON",
  ]);
  const NUX_SEGMENTED_CONTRAST_FIX_CLASS = "s1p-nux-segmented-contrast-fix";
  const NUX_VINE_TAB_TONE_CLASS = "s1p-nux-vine-tab-tone";
  const NUX_TRANSITION_ISOLATION_CLASS = "s1p-nux-transition-isolation";
  const NUX_SEGMENTED_ACTIVE_TEXT_COLOR_VAR =
    "--s1p-segmented-active-contrast-text";
  const NUX_SETTINGS_SCROLLBAR_THUMB_VAR = "--s1p-settings-scrollbar-thumb";
  const NUX_SETTINGS_SCROLLBAR_THUMB_HOVER_VAR =
    "--s1p-settings-scrollbar-thumb-hover";
  const NUX_SEGMENTED_LOW_CONTRAST_SEC_SIGNATURES = [
    { r: 255, g: 182, b: 8 },   // blueprint
    { r: 54, g: 255, b: 114 },  // vine
    { r: 199, g: 232, b: 11 },  // jungle
  ];
  const NUX_VINE_SEC_SIGNATURE = { r: 54, g: 255, b: 114 };
  const NUX_THEME_SEC_SIGNATURE_TOLERANCE = 3;
  const S1P_THEME_DARK_CLASS = "s1p-theme-dark";
  const S1P_THEME_LIGHT_CLASS = "s1p-theme-light";
  const S1P_NUX_ENABLED_CLASS = "s1p-nux-enabled";
  const S1P_THEME_SOURCE_ATTR = "data-s1p-theme-source";
  const S1P_NUX_MARKER_SELECTOR = '#flk a[href="archiver/"]';
  const S1P_NUX_MARKER_NODE_SELECTOR = 'a[href="archiver/"]';
  const S1P_NUX_RENDERED_DARK_BG_MAX_LUMINANCE = 0.28;
  const S1P_NUX_RENDERED_LIGHT_BG_MIN_LUMINANCE = 0.62;
  const S1P_NUX_RENDERED_DIRECTIONAL_CONTRAST_MIN_RATIO = 4.5;
  const S1P_NUX_RENDERED_OPAQUE_COLOR_MIN_ALPHA = 0.9;
  const S1P_NUX_PALETTE_PROPERTIES = Object.freeze([
    "--darktheme",
    "--bg",
    "--pri",
    "--prid",
    "--pridb",
    "--sec",
    "--t",
    "--icl",
  ]);
  let isNuxCompatibilityStyleInjected = false;
  let currentS1pThemeState = Object.freeze({
    isDark: false,
    source: "default-light",
    nuxEnabled: false,
    renderedTheme: "unknown",
    renderedThemeEvidence: "none",
    paletteSignature: "",
  });
  let s1pThemeSynchronizationInitialized = false;
  let s1pThemeMutationObserver = null;
  let s1pSystemDarkMediaQuery = null;
  let s1pThemeMediaChangeHandler = null;
  let s1pThemeReconcileScheduled = false;
  let s1pThemeCompatibilityReconcileCount = 0;
  const NUX_DETECTION_RETRY_DELAYS = [80, 240, 700, 1500, 3000];


  const resolveNuxRenderedThemeEvidence = ({
    backgroundRaw = "",
    textRaw = "",
  } = {}) => {
    const backgroundColor = parseRgbaColor(backgroundRaw);
    if (!backgroundColor || backgroundColor.a <= 0.08) {
      return { theme: "unknown", evidence: "missing-background" };
    }

    if (backgroundColor.a < S1P_NUX_RENDERED_OPAQUE_COLOR_MIN_ALPHA) {
      return { theme: "unknown", evidence: "translucent-background" };
    }

    const backgroundLuminance = getRelativeLuminance(backgroundColor);
    if (backgroundLuminance <= S1P_NUX_RENDERED_DARK_BG_MAX_LUMINANCE) {
      return {
        theme: "dark",
        evidence: "background-luminance",
        backgroundLuminance,
      };
    }
    if (backgroundLuminance >= S1P_NUX_RENDERED_LIGHT_BG_MIN_LUMINANCE) {
      return {
        theme: "light",
        evidence: "background-luminance",
        backgroundLuminance,
      };
    }

    const textColor = parseRgbaColor(textRaw);
    if (!textColor || textColor.a <= 0.08) {
      return {
        theme: "unknown",
        evidence: "ambiguous-background",
        backgroundLuminance,
      };
    }
    if (textColor.a < S1P_NUX_RENDERED_OPAQUE_COLOR_MIN_ALPHA) {
      return {
        theme: "unknown",
        evidence: "translucent-foreground",
        backgroundLuminance,
      };
    }
    const textLuminance = getRelativeLuminance(textColor);
    const contrastRatio = getContrastRatio(backgroundColor, textColor);
    if (
      contrastRatio >= S1P_NUX_RENDERED_DIRECTIONAL_CONTRAST_MIN_RATIO &&
      textLuminance > backgroundLuminance &&
      backgroundLuminance < 0.5
    ) {
      return {
        theme: "dark",
        evidence: "foreground-background-contrast",
        backgroundLuminance,
        textLuminance,
        contrastRatio,
      };
    }
    if (
      contrastRatio >= S1P_NUX_RENDERED_DIRECTIONAL_CONTRAST_MIN_RATIO &&
      textLuminance < backgroundLuminance &&
      backgroundLuminance > 0.5
    ) {
      return {
        theme: "light",
        evidence: "foreground-background-contrast",
        backgroundLuminance,
        textLuminance,
        contrastRatio,
      };
    }
    return {
      theme: "unknown",
      evidence: "ambiguous-rendered-palette",
      backgroundLuminance,
      textLuminance,
      contrastRatio,
    };
  };

  const resolveS1pThemeState = ({
    nuxEnabled = false,
    nuxDarkThemeRaw = "",
    nuxRenderedTheme = "unknown",
    nuxRenderedThemeEvidence = "none",
    paletteSignature = "",
    systemPrefersDark = false,
    allowSystemFallback = false,
  } = {}) => {
    if (!nuxEnabled) {
      return {
        isDark: false,
        source: "default-light",
        nuxEnabled: false,
        renderedTheme: "unknown",
        renderedThemeEvidence: "none",
        paletteSignature: "",
      };
    }

    const normalizedNuxDarkTheme = String(nuxDarkThemeRaw ?? "").trim();
    const normalizedRenderedTheme =
      nuxRenderedTheme === "dark" || nuxRenderedTheme === "light"
        ? nuxRenderedTheme
        : "unknown";

    // --darktheme 只有 1 是权威深色。2026.11 起的 S1 NUX 给所有内置主题都输出 0
    // （深色实际由 palette / 媒体查询决定），因此 0 不能再直接当作“明确浅色”，
    // 否则整套深色覆盖会失效（典型症状：深色页面上浅色浮层配浅色文字）。
    if (normalizedNuxDarkTheme === "1") {
      return {
        isDark: true,
        source: "nux-darktheme",
        nuxEnabled: true,
        renderedTheme: "dark",
        renderedThemeEvidence: "darktheme-token",
        paletteSignature,
      };
    }

    if (normalizedRenderedTheme !== "unknown") {
      return {
        isDark: normalizedRenderedTheme === "dark",
        source: "nux-rendered-theme",
        nuxEnabled: true,
        renderedTheme: normalizedRenderedTheme,
        renderedThemeEvidence:
          String(nuxRenderedThemeEvidence || "").trim() || "rendered-palette",
        paletteSignature,
      };
    }

    // 0 只在没有任何其他证据时作为浅色兜底（旧版 NUX 的浅色主题行为）。
    if (normalizedNuxDarkTheme === "0") {
      return {
        isDark: false,
        source: "nux-darktheme",
        nuxEnabled: true,
        renderedTheme: "unknown",
        renderedThemeEvidence: "darktheme-token",
        paletteSignature,
      };
    }

    if (allowSystemFallback === true) {
      return {
        isDark: systemPrefersDark === true,
        source: "nux-system-fallback",
        nuxEnabled: true,
        renderedTheme: "unknown",
        renderedThemeEvidence:
          String(nuxRenderedThemeEvidence || "").trim() || "unknown",
        paletteSignature,
      };
    }

    return {
      isDark: false,
      source: "nux-rendered-unknown",
      nuxEnabled: true,
      renderedTheme: "unknown",
      renderedThemeEvidence:
        String(nuxRenderedThemeEvidence || "").trim() || "unknown",
      paletteSignature,
    };
  };

  const readS1NuxAvailability = () => {
    const marker = document.querySelector(S1P_NUX_MARKER_SELECTOR);
    if (!marker || typeof window.getComputedStyle !== "function") {
      return false;
    }
    try {
      const markerStyle = window.getComputedStyle(marker, "::before");
      return String(markerStyle?.content || "").includes("NUXISENABLED");
    } catch (_) {
      return false;
    }
  };

  const getS1pSystemDarkMediaQuery = () => {
    if (
      !s1pSystemDarkMediaQuery &&
      typeof window.matchMedia === "function"
    ) {
      s1pSystemDarkMediaQuery = window.matchMedia(
        "(prefers-color-scheme: dark)"
      );
    }
    return s1pSystemDarkMediaQuery;
  };

  // 主题可能只暴露 S1 Plus 的 --s1p-* palette，而不提供 --darktheme / --bg / --t；
  // 这时用实际生效的 --s1p-bg / --s1p-t 作为深色判定的兜底证据，避免整套深色覆盖失效。
  const readS1pThemePaletteEvidence = () => {
    try {
      if (typeof window.getComputedStyle !== "function") {
        return { theme: "unknown", evidence: "none" };
      }
      const candidates = [];
      if (document.body) candidates.push(document.body);
      if (document.documentElement) candidates.push(document.documentElement);
      for (const element of candidates) {
        const style = window.getComputedStyle(element);
        const backgroundRaw = String(
          style?.getPropertyValue("--s1p-bg") || ""
        ).trim();
        const textRaw = String(
          style?.getPropertyValue("--s1p-t") || ""
        ).trim();
        if (!backgroundRaw && !textRaw) continue;
        const evidence = resolveNuxRenderedThemeEvidence({
          backgroundRaw,
          textRaw,
        });
        if (evidence.theme !== "unknown") return evidence;
      }
    } catch (_) { }
    return { theme: "unknown", evidence: "none" };
  };

  const readS1pThemeState = () => {
    const nuxEnabled = readS1NuxAvailability();
    const rootElement = document.documentElement;
    const rootStyle =
      nuxEnabled &&
      rootElement &&
      typeof window.getComputedStyle === "function"
        ? window.getComputedStyle(rootElement)
        : null;
    const readRootProperty = (propertyName) =>
      String(rootStyle?.getPropertyValue(propertyName) || "").trim();
    const nuxDarkThemeRaw = readRootProperty("--darktheme");
    const rootRenderedThemeEvidence = resolveNuxRenderedThemeEvidence({
      backgroundRaw: readRootProperty("--bg"),
      textRaw: readRootProperty("--t"),
    });
    const renderedThemeEvidence =
      rootRenderedThemeEvidence.theme === "unknown" && nuxEnabled
        ? readS1pThemePaletteEvidence()
        : rootRenderedThemeEvidence;
    const paletteSignature = nuxEnabled
      ? S1P_NUX_PALETTE_PROPERTIES.map(
          (propertyName) => `${propertyName}=${readRootProperty(propertyName)}`
        ).join(";")
      : "";
    const systemPrefersDark =
      getS1pSystemDarkMediaQuery()?.matches === true;

    // S1 NUX does not expose whether @autotheme is enabled. Without that
    // independent evidence, system media is a change trigger only, never
    // the fallback authority for an ambiguous rendered palette.
    return resolveS1pThemeState({
      nuxEnabled,
      nuxDarkThemeRaw,
      nuxRenderedTheme: renderedThemeEvidence.theme,
      nuxRenderedThemeEvidence: renderedThemeEvidence.evidence,
      paletteSignature,
      systemPrefersDark,
      allowSystemFallback: false,
    });
  };

  const areS1pThemeStatesEquivalent = (left, right) =>
    Boolean(
      left &&
        right &&
        left.isDark === right.isDark &&
        left.source === right.source &&
        left.nuxEnabled === right.nuxEnabled &&
        left.renderedTheme === right.renderedTheme &&
        left.renderedThemeEvidence === right.renderedThemeEvidence &&
        left.paletteSignature === right.paletteSignature
    );

  const syncS1pThemeProjection = (
    themeState = currentS1pThemeState
  ) => {
    const rootElement = document.documentElement;
    if (!rootElement?.classList) {
      return themeState;
    }
    rootElement.classList.toggle(
      S1P_THEME_DARK_CLASS,
      themeState.isDark === true
    );
    rootElement.classList.toggle(
      S1P_THEME_LIGHT_CLASS,
      themeState.isDark !== true
    );
    rootElement.classList.toggle(
      S1P_NUX_ENABLED_CLASS,
      themeState.nuxEnabled === true
    );
    rootElement.setAttribute?.(S1P_THEME_SOURCE_ATTR, themeState.source);
    return themeState;
  };

  const getCurrentS1pThemeState = () => currentS1pThemeState;

  const isNuxDarkThemeActive = () =>
    currentS1pThemeState.nuxEnabled === true &&
    currentS1pThemeState.isDark === true;

  const isColorClose = (colorA, colorB, tolerance = 0) =>
    Math.abs(colorA.r - colorB.r) <= tolerance &&
    Math.abs(colorA.g - colorB.g) <= tolerance &&
    Math.abs(colorA.b - colorB.b) <= tolerance;

  const resolveNuxSecColor = () => {
    const rootStyle = window.getComputedStyle(document.documentElement);
    return parseRgbaColor(rootStyle.getPropertyValue("--sec"));
  };

  const shouldApplyNuxSegmentedContrastFix = () => {
    if (!isNuxDarkThemeActive()) {
      return false;
    }
    const secColor = resolveNuxSecColor();
    if (!secColor || secColor.a <= 0.08) {
      return false;
    }
    return NUX_SEGMENTED_LOW_CONTRAST_SEC_SIGNATURES.some((signature) =>
      isColorClose(secColor, signature, NUX_THEME_SEC_SIGNATURE_TOLERANCE)
    );
  };

  const applyNuxSegmentedContrastFix = (settingsModal = null) => {
    const targetModal = settingsModal || document.querySelector(".s1p-modal");
    if (!(targetModal instanceof HTMLElement)) {
      return;
    }
    const shouldApply = shouldApplyNuxSegmentedContrastFix();
    targetModal.classList.toggle(NUX_SEGMENTED_CONTRAST_FIX_CLASS, shouldApply);
    if (shouldApply) {
      const rootStyle = window.getComputedStyle(document.documentElement);
      const textColor = rootStyle.getPropertyValue("--icl").trim() || "#111827";
      targetModal.style.setProperty(NUX_SEGMENTED_ACTIVE_TEXT_COLOR_VAR, textColor);
    } else {
      targetModal.style.removeProperty(NUX_SEGMENTED_ACTIVE_TEXT_COLOR_VAR);
    }
  };

  const applyNuxVineTabToneFix = (settingsModal = null) => {
    const targetModal = settingsModal || document.querySelector(".s1p-modal");
    if (!(targetModal instanceof HTMLElement)) {
      return;
    }
    const secColor = resolveNuxSecColor();
    const isVineBySecColor =
      isNuxDarkThemeActive() &&
      !!secColor &&
      secColor.a > 0.08 &&
      isColorClose(
        secColor,
        NUX_VINE_SEC_SIGNATURE,
        NUX_THEME_SEC_SIGNATURE_TOLERANCE
      );
    targetModal.classList.toggle(NUX_VINE_TAB_TONE_CLASS, isVineBySecColor);
  };
  const applyNuxTransitionIsolationFix = (settingsModal = null) => {
    const targetModal = settingsModal || document.querySelector(".s1p-modal");
    if (!(targetModal instanceof HTMLElement)) {
      return;
    }
    targetModal.classList.toggle(
      NUX_TRANSITION_ISOLATION_CLASS,
      currentS1pThemeState.nuxEnabled === true
    );
  };

  const applyNuxSettingsScrollbarThemeFix = (settingsModal = null) => {
    const targetModal = settingsModal || document.querySelector(".s1p-modal");
    if (!(targetModal instanceof HTMLElement)) {
      return;
    }
    const modalContent = targetModal.querySelector(".s1p-modal-content");
    if (!(modalContent instanceof HTMLElement)) {
      return;
    }
    if (currentS1pThemeState.nuxEnabled === true) {
      modalContent.style.setProperty(
        NUX_SETTINGS_SCROLLBAR_THUMB_VAR,
        "var(--prid, rgba(37, 71, 122, 0.42))"
      );
      modalContent.style.setProperty(
        NUX_SETTINGS_SCROLLBAR_THUMB_HOVER_VAR,
        "var(--pridb, var(--prid, rgba(37, 71, 122, 0.58)))"
      );
      return;
    }
    modalContent.style.removeProperty(NUX_SETTINGS_SCROLLBAR_THUMB_VAR);
    modalContent.style.removeProperty(NUX_SETTINGS_SCROLLBAR_THUMB_HOVER_VAR);
  };

  const resolveFallbackBackgroundColor = () => {
    const bodyColor = parseRgbaColor(
      window.getComputedStyle(document.body || document.documentElement).backgroundColor
    );
    const rootColor = parseRgbaColor(
      window.getComputedStyle(document.documentElement).backgroundColor
    );
    const fallback =
      (bodyColor && bodyColor.a > 0.02 && bodyColor) ||
      (rootColor && rootColor.a > 0.02 && rootColor) ||
      { r: 22, g: 22, b: 22, a: 1 };
    return { r: fallback.r, g: fallback.g, b: fallback.b, a: 1 };
  };

  const resolveEffectiveBackgroundColor = (element, stopNode = null, ctx = null) => {
    const fallback = ctx?.fallback || resolveFallbackBackgroundColor();
    const computedBgCache = ctx?.bgCache || null;
    let current = element;
    while (current instanceof Element) {
      let bgColor;
      if (computedBgCache && computedBgCache.has(current)) {
        bgColor = computedBgCache.get(current);
      } else {
        bgColor = parseRgbaColor(
          window.getComputedStyle(current).backgroundColor
        );
        if (computedBgCache) {
          computedBgCache.set(current, bgColor);
        }
      }
      if (bgColor && bgColor.a > 0.02) {
        if (bgColor.a >= 0.995) {
          return { r: bgColor.r, g: bgColor.g, b: bgColor.b, a: 1 };
        }
        return blendRgbaOver(bgColor, fallback);
      }
      if (current === stopNode) {
        break;
      }
      current = current.parentElement;
    }
    return fallback;
  };

  const serializeRgbaColor = (color) => {
    if (!color) {
      return "";
    }
    const alpha = Math.max(0, Math.min(1, Number(color.a) || 0));
    const red = Math.max(0, Math.min(255, Math.round(color.r)));
    const green = Math.max(0, Math.min(255, Math.round(color.g)));
    const blue = Math.max(0, Math.min(255, Math.round(color.b)));
    if (alpha >= 0.995) {
      return `rgb(${red}, ${green}, ${blue})`;
    }
    return `rgba(${red}, ${green}, ${blue}, ${Number(alpha.toFixed(3))})`;
  };

  let s1pStyleColorProbeEl = null;
  const parseBackgroundColorFromStyleText = (styleText) => {
    if (!styleText) {
      return null;
    }
    if (!s1pStyleColorProbeEl) {
      s1pStyleColorProbeEl = document.createElement("span");
    }
    s1pStyleColorProbeEl.setAttribute("style", styleText);
    return (
      parseRgbaColor(s1pStyleColorProbeEl.style.backgroundColor) ||
      parseRgbaColor(s1pStyleColorProbeEl.style.background)
    );
  };

  const resolveStoredNuxLightBgOriginalColor = (node) => {
    if (!(node instanceof HTMLElement)) {
      return null;
    }
    const storedColor = parseRgbaColor(node.getAttribute(NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR));
    if (storedColor) {
      return storedColor;
    }
    const originalStyleColor = parseBackgroundColorFromStyleText(
      node.getAttribute(NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR)
    );
    if (originalStyleColor && originalStyleColor.a > 0.02) {
      return originalStyleColor;
    }
    return parseRgbaColor(node.getAttribute(NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR));
  };

  const resolveNuxLightBgOriginalColor = (node, postContent, ctx = null) => {
    const storedColor = resolveStoredNuxLightBgOriginalColor(node);
    if (storedColor) {
      return storedColor;
    }
    return resolveEffectiveBackgroundColor(node, postContent, ctx);
  };

  const isNuxLightBackgroundColor = (color) =>
    !!color && color.a > 0.02 && getRelativeLuminance(color) >= NUX_LIGHT_BG_MIN_LUMINANCE;

  const elementHasNuxLightBgHint = (node) => {
    if (!(node instanceof HTMLElement)) {
      return false;
    }
    if (node.hasAttribute("bgcolor")) {
      return true;
    }
    const styleText = String(node.getAttribute("style") || "");
    if (/\bbackground(?:-color)?\s*:/i.test(styleText)) {
      return true;
    }
    return ["TABLE", "TD", "TH", "BLOCKQUOTE", "PRE", "CODE"].includes(node.tagName) ||
      node.matches("div.quote");
  };

  const resolveNuxLightBgTargetColor = (node, ctx = null) => {
    if (!(node instanceof HTMLElement) || !elementHasNuxLightBgHint(node)) {
      return null;
    }
    const postContent = node.closest("td.t_f");
    if (!postContent) {
      return null;
    }
    const originalColor = resolveNuxLightBgOriginalColor(node, postContent, ctx);
    return isNuxLightBackgroundColor(originalColor) ? originalColor : null;
  };

  const applyNuxLightBgContentFixToNode = (
    node,
    precomputedOriginalBackgroundColor = null
  ) => {
    if (!(node instanceof HTMLElement)) {
      return;
    }
    const originalBackgroundColor =
      precomputedOriginalBackgroundColor ||
      resolveNuxLightBgOriginalColor(node, node.closest("td.t_f"));
    if (!node.hasAttribute(NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR)) {
      node.setAttribute(
        NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR,
        node.getAttribute("style") || ""
      );
    }
    if (!node.hasAttribute(NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR)) {
      node.setAttribute(
        NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR,
        node.getAttribute("bgcolor") || ""
      );
    }
    if (!node.hasAttribute(NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR)) {
      node.setAttribute(
        NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR,
        serializeRgbaColor(originalBackgroundColor)
      );
    }
    node.classList.add(NUX_LIGHT_BG_CONTENT_CLASS);
    node.setAttribute(NUX_LIGHT_BG_REMOVED_ATTR, "true");
    node.removeAttribute("bgcolor");
    node.style.setProperty("background-color", "transparent", "important");
    node.style.setProperty("background-image", "none", "important");
  };

  const restoreNuxLightBgContentNode = (node) => {
    if (!(node instanceof HTMLElement)) {
      return;
    }
    node.classList.remove(NUX_LIGHT_BG_CONTENT_CLASS);
    if (node.hasAttribute(NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR)) {
      const originalStyle = node.getAttribute(NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR);
      if (originalStyle) {
        node.setAttribute("style", originalStyle);
      } else {
        node.removeAttribute("style");
      }
      node.removeAttribute(NUX_LIGHT_BG_ORIGINAL_STYLE_ATTR);
    }
    if (node.hasAttribute(NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR)) {
      const originalBgcolor = node.getAttribute(NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR);
      if (originalBgcolor) {
        node.setAttribute("bgcolor", originalBgcolor);
      } else {
        node.removeAttribute("bgcolor");
      }
      node.removeAttribute(NUX_LIGHT_BG_ORIGINAL_BGCOLOR_ATTR);
    }
    node.removeAttribute(NUX_LIGHT_BG_ORIGINAL_COLOR_ATTR);
    node.removeAttribute(NUX_LIGHT_BG_REMOVED_ATTR);
  };

  const shouldApplyNuxDarkTextFix = (node, ctx = null) => {
    if (!(node instanceof HTMLElement)) {
      return false;
    }
    if (NUX_DARK_TEXT_IGNORED_TAGS.has(node.tagName)) {
      return false;
    }
    if (!/\S/.test(node.textContent || "")) {
      return false;
    }

    const inlineColorText = String(node.style.color || "").trim();
    const inlineTextFillColorText = String(node.style.webkitTextFillColor || "").trim();
    const hasInlineColor = inlineColorText.length > 0 || inlineTextFillColorText.length > 0;
    const hasLegacyColorAttr = node.hasAttribute("color");
    if (!hasInlineColor && !hasLegacyColorAttr) {
      return false;
    }

    const rawInlineColor = parseRgbaColor(node.style.color) ||
      parseRgbaColor(node.style.webkitTextFillColor) ||
      (hasLegacyColorAttr ? parseRgbaColor(node.getAttribute("color")) : null);
    const textColor = rawInlineColor || parseRgbaColor(window.getComputedStyle(node).color);
    if (!textColor || textColor.a <= 0.08) {
      return false;
    }

    const postContent = node.closest("td.t_f");
    const backgroundColor = resolveEffectiveBackgroundColor(node, postContent, ctx);
    const contrastRatio = getContrastRatio(textColor, backgroundColor);
    if (contrastRatio >= NUX_DARK_TEXT_MIN_CONTRAST_RATIO) {
      return false;
    }

    const backgroundLuminance = getRelativeLuminance(backgroundColor);
    if (backgroundLuminance > 0.55) {
      return false;
    }

    return true;
  };

  const applyNuxDarkTextContrastFix = (postTables = null) => {
    const targetPostTables = Array.isArray(postTables)
      ? postTables.filter((table) => table instanceof Element)
      : null;
    const collectBySelector = (selector) => {
      if (!targetPostTables) {
        return Array.from(document.querySelectorAll(selector));
      }
      const nodes = [];
      const seen = new Set();
      targetPostTables.forEach((table) => {
        if (!(table instanceof Element)) return;
        if (table.matches(selector) && !seen.has(table)) {
          seen.add(table);
          nodes.push(table);
        }
        table.querySelectorAll(selector).forEach((node) => {
          if (seen.has(node)) return;
          seen.add(node);
          nodes.push(node);
        });
      });
      return nodes;
    };
    if (!isNuxDarkThemeActive()) {
      collectBySelector(
        `.${NUX_LIGHT_BG_CONTENT_CLASS}, [${NUX_LIGHT_BG_REMOVED_ATTR}]`
      ).forEach((node) => restoreNuxLightBgContentNode(node));
      collectBySelector(`.${NUX_DARK_TEXT_FIX_CLASS}`).forEach((node) => {
        node.classList.remove(NUX_DARK_TEXT_FIX_CLASS);
      });
      return;
    }

    const lightBgCtx = {
      fallback: resolveFallbackBackgroundColor(),
      bgCache: new Map(),
    };

    // Phase 1 (reads): evaluate existing light-bg nodes & candidates before mutating DOM.
    const existingLightBgNodes = collectBySelector(
      `.${NUX_LIGHT_BG_CONTENT_CLASS}, [${NUX_LIGHT_BG_REMOVED_ATTR}]`
    );
    const lightBgToRestore = [];
    for (let i = 0; i < existingLightBgNodes.length; i += 1) {
      const node = existingLightBgNodes[i];
      if (!(node instanceof HTMLElement)) {
        continue;
      }
      if (!resolveNuxLightBgTargetColor(node, lightBgCtx)) {
        lightBgToRestore.push(node);
      }
    }

    const lightBgCandidates = collectBySelector(NUX_LIGHT_BG_CANDIDATE_SELECTOR);
    const lightBgToApply = [];
    for (let i = 0; i < lightBgCandidates.length; i += 1) {
      const node = lightBgCandidates[i];
      const originalColor = resolveNuxLightBgTargetColor(node, lightBgCtx);
      if (originalColor) {
        lightBgToApply.push({ node, originalColor });
      }
    }

    // Phase 2 (writes): batch all light-bg restorations and fixes together.
    for (let i = 0; i < lightBgToRestore.length; i += 1) {
      restoreNuxLightBgContentNode(lightBgToRestore[i]);
    }
    for (let i = 0; i < lightBgToApply.length; i += 1) {
      applyNuxLightBgContentFixToNode(
        lightBgToApply[i].node,
        lightBgToApply[i].originalColor
      );
    }

    // Phase 3 (reads): clear cache if light-bg changed, then evaluate dark-text candidates.
    const darkTextCtx =
      lightBgToRestore.length > 0 || lightBgToApply.length > 0
        ? { fallback: lightBgCtx.fallback, bgCache: new Map() }
        : lightBgCtx;

    const staleDarkTextNodes = [];
    const existingFixedNodes = collectBySelector(`.${NUX_DARK_TEXT_FIX_CLASS}`);
    for (let i = 0; i < existingFixedNodes.length; i += 1) {
      const node = existingFixedNodes[i];
      if (
        node instanceof HTMLElement &&
        !node.matches(NUX_DARK_TEXT_CANDIDATE_SELECTOR)
      ) {
        staleDarkTextNodes.push(node);
      }
    }

    const candidates = collectBySelector(NUX_DARK_TEXT_CANDIDATE_SELECTOR);
    const darkTextDecisions = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (!(node instanceof HTMLElement)) {
        continue;
      }
      darkTextDecisions.push({
        node,
        shouldFix: shouldApplyNuxDarkTextFix(node, darkTextCtx),
      });
    }

    // Phase 4 (writes): batch all dark-text class mutations.
    for (let i = 0; i < staleDarkTextNodes.length; i += 1) {
      staleDarkTextNodes[i].classList.remove(NUX_DARK_TEXT_FIX_CLASS);
    }
    for (let i = 0; i < darkTextDecisions.length; i += 1) {
      darkTextDecisions[i].node.classList.toggle(
        NUX_DARK_TEXT_FIX_CLASS,
        darkTextDecisions[i].shouldFix
      );
    }
  };

  const injectNuxCompatibilityStyles = () => {
    if (isNuxCompatibilityStyleInjected) {
      return;
    }
    isNuxCompatibilityStyleInjected = true;

    // 深色专用兼容样式只服从 S1 Plus 的统一主题投影；系统配色不再直接作为 UI authority。
    GM_addStyle(`
      html.${S1P_THEME_DARK_CLASS} {
        --s1p-list-item-status-bg: #3e3d3d;
        --s1p-list-item-status-text: #d1d5db;
      }
      html.${S1P_THEME_DARK_CLASS} .s1p-input:focus {
        background-color: #3e3d3d;
        border-color: var(--s1p-sec-h);
      }
      html.${S1P_THEME_DARK_CLASS} .s1p-editor-btn.s1p-delete-button {
        background-image: url("${s1pThemeDeleteHoverIcon}") !important;
      }
    `);
  };

  const reconcileS1pThemeCompatibility = () => {
    s1pThemeCompatibilityReconcileCount += 1;
    applyNuxDarkTextContrastFix();
    applyNuxTransitionIsolationFix();
    applyNuxSettingsScrollbarThemeFix();
    applyNuxSegmentedContrastFix();
    applyNuxVineTabToneFix();
  };

  const reconcileS1pThemeState = ({
    force = false,
    reconcileCompatibility = true,
  } = {}) => {
    const nextThemeState = Object.freeze(readS1pThemeState());
    const changed = !areS1pThemeStatesEquivalent(
      currentS1pThemeState,
      nextThemeState
    );

    // Keep the legacy availability flag as a compatibility mirror, not an
    // authority. It must converge in both directions.
    isS1NuxEnabled = nextThemeState.nuxEnabled === true;

    if (!changed && !force) {
      return {
        changed: false,
        compatibilityReconciled: false,
        state: currentS1pThemeState,
      };
    }

    currentS1pThemeState = nextThemeState;
    syncS1pThemeProjection(nextThemeState);
    if (reconcileCompatibility) {
      reconcileS1pThemeCompatibility();
    }
    return {
      changed,
      compatibilityReconciled: reconcileCompatibility,
      state: currentS1pThemeState,
    };
  };

  const isS1pThemeInfrastructureNode = (node) => {
    if (!node || typeof node !== "object") {
      return false;
    }
    if (typeof node.nodeType === "number" && node.nodeType !== 1) {
      return false;
    }
    const rawTag = node.tagName;
    if (!rawTag) {
      return false;
    }
    const tagName = String(rawTag).toUpperCase();
    if (tagName === "STYLE" || tagName === "LINK") {
      return true;
    }
    const rawId = typeof node.id === "string" ? node.id : "";
    if (rawId.startsWith("s1p-")) {
      return false;
    }
    try {
      if (tagName === "A") {
        if (
          node.matches?.(S1P_NUX_MARKER_SELECTOR) ||
          node.matches?.(S1P_NUX_MARKER_NODE_SELECTOR)
        ) {
          return true;
        }
      }
      if (node.childElementCount === 0) {
        return false;
      }
      return Boolean(
        node.querySelector?.(
          `style, link[rel~="stylesheet"], ${S1P_NUX_MARKER_SELECTOR}`
        )
      );
    } catch (_) {
      return false;
    }
  };

  const isS1pThemeRelevantMutation = (record) => {
    if (!record || typeof record !== "object") {
      return false;
    }
    const type = record.type;
    if (type === "characterData") {
      const parentTag = record.target?.parentElement?.tagName;
      return parentTag === "STYLE" || String(parentTag || "").toUpperCase() === "STYLE";
    }
    if (type === "attributes") {
      return isS1pThemeInfrastructureNode(record.target);
    }
    if (type !== "childList") {
      return false;
    }
    const targetTag = record.target?.tagName;
    if (targetTag === "STYLE" || String(targetTag || "").toUpperCase() === "STYLE") {
      return true;
    }
    const added = record.addedNodes;
    if (added && added.length) {
      for (let i = 0; i < added.length; i += 1) {
        if (isS1pThemeInfrastructureNode(added[i])) {
          return true;
        }
      }
    }
    const removed = record.removedNodes;
    if (removed && removed.length) {
      for (let i = 0; i < removed.length; i += 1) {
        if (isS1pThemeInfrastructureNode(removed[i])) {
          return true;
        }
      }
    }
    return false;
  };

  const scheduleS1pThemeReconcile = () => {
    if (s1pThemeReconcileScheduled) {
      return;
    }
    s1pThemeReconcileScheduled = true;
    Promise.resolve().then(() => {
      s1pThemeReconcileScheduled = false;
      if (!s1pThemeSynchronizationInitialized) {
        return;
      }
      reconcileS1pThemeState();
    });
  };

  const initializeS1pThemeSynchronization = () => {
    if (s1pThemeSynchronizationInitialized) {
      return reconcileS1pThemeState();
    }
    s1pThemeSynchronizationInitialized = true;
    injectNuxCompatibilityStyles();

    const mediaQuery = getS1pSystemDarkMediaQuery();
    s1pThemeMediaChangeHandler = () => scheduleS1pThemeReconcile();
    if (typeof mediaQuery?.addEventListener === "function") {
      mediaQuery.addEventListener("change", s1pThemeMediaChangeHandler);
    } else if (typeof mediaQuery?.addListener === "function") {
      mediaQuery.addListener(s1pThemeMediaChangeHandler);
    }

    if (
      typeof MutationObserver === "function" &&
      document.documentElement
    ) {
      s1pThemeMutationObserver = new MutationObserver((records) => {
        if (
          Array.isArray(records) &&
          records.some((record) => isS1pThemeRelevantMutation(record))
        ) {
          scheduleS1pThemeReconcile();
        }
      });
      s1pThemeMutationObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["href", "media", "disabled"],
      });
    }

    return reconcileS1pThemeState({ force: true });
  };

  const disposeS1pThemeSynchronization = () => {
    s1pThemeSynchronizationInitialized = false;
    s1pThemeReconcileScheduled = false;
    s1pThemeMutationObserver?.disconnect?.();
    s1pThemeMutationObserver = null;
    const mediaQuery = s1pSystemDarkMediaQuery;
    if (s1pThemeMediaChangeHandler) {
      if (typeof mediaQuery?.removeEventListener === "function") {
        mediaQuery.removeEventListener(
          "change",
          s1pThemeMediaChangeHandler
        );
      } else if (typeof mediaQuery?.removeListener === "function") {
        mediaQuery.removeListener(s1pThemeMediaChangeHandler);
      }
    }
    s1pThemeMediaChangeHandler = null;
    s1pSystemDarkMediaQuery = null;
  };

  const detectS1Nux = ({ logWhenMissing = true } = {}) => {
    const wasEnabled = currentS1pThemeState.nuxEnabled === true;
    const result = reconcileS1pThemeState();
    const isEnabled = result.state.nuxEnabled === true;
    if (isEnabled && !wasEnabled) {
      console.log("S1 Plus: S1 NUX is enabled");
    } else if (!isEnabled && logWhenMissing) {
      console.log("S1 Plus: S1 NUX is not enabled");
    }
    return isEnabled;
  };


export {
  isS1NuxEnabled,
  s1pThemeCompatibilityReconcileCount,
  NUX_DETECTION_RETRY_DELAYS,
  resolveNuxRenderedThemeEvidence,
  resolveS1pThemeState,
  readS1pThemeState,
  getCurrentS1pThemeState,
  applyNuxSegmentedContrastFix,
  applyNuxVineTabToneFix,
  applyNuxTransitionIsolationFix,
  applyNuxSettingsScrollbarThemeFix,
  applyNuxDarkTextContrastFix,
  reconcileS1pThemeState,
  initializeS1pThemeSynchronization,
  disposeS1pThemeSynchronization,
  detectS1Nux,
};
