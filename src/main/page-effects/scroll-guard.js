// Keep reloads from restoring a stale near-bottom scroll position when
// the previous page left from the top.
const RELOAD_SCROLL_GUARD_INITIAL_ACTIVE_MS = 8 * 1000;
const RELOAD_SCROLL_GUARD_STATE_KEY = "s1p_reload_scroll_guard_state";
const RELOAD_SCROLL_GUARD_TOP_THRESHOLD_PX = 80;
const RELOAD_SCROLL_GUARD_NEAR_BOTTOM_PX = 48;
const RELOAD_SCROLL_GUARD_ACTIVE_MS = 2500;
const RELOAD_SCROLL_GUARD_STATE_MAX_AGE_MS = 5 * 60 * 1000;
const POST_HASH_ANCHOR_SCROLL_MARGIN_FALLBACK_PX = 48;
const POST_HASH_ANCHOR_SCROLL_MARGIN_GAP_PX = 8;
const POST_HASH_ANCHOR_BOTTOM_GAP_PX = 80;
const POST_HASH_ANCHOR_TOP_OBSTRUCTION_SCAN_PX = 180;
const POST_HASH_ANCHOR_TOP_OBSTRUCTION_MIN_WIDTH_PX = 240;

export const getS1pLayoutViewportWidth = () =>
  document.documentElement?.clientWidth || window.innerWidth || 0;

export const getS1pLayoutViewportHeight = () =>
  document.documentElement?.clientHeight || window.innerHeight || 0;

let reloadScrollGuardState = null;
let reloadScrollGuardLifecycleBound = false;
let reloadScrollGuardReleaseTimer = null;

const normalizeReloadScrollGuardText = (value, maxLength = 240) => {
  const normalized = String(value ?? "").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxLength - 3))}...`;
};

const getS1pNavigationType = () => {
  try {
    const performanceObject =
      typeof performance !== "undefined" ? performance : null;
    const navigationEntry = performanceObject
      ?.getEntriesByType?.("navigation")
      ?.find((entry) => entry && entry.type);
    if (navigationEntry?.type) {
      return navigationEntry.type;
    }
    const legacyType = performanceObject?.navigation?.type;
    return legacyType === 1
      ? "reload"
      : legacyType === 2
        ? "back_forward"
        : legacyType === 0
          ? "navigate"
          : "";
  } catch (error) {
    return "";
  }
};

const getReloadScrollGuardPageKey = () => {
  try {
    return `${window.location?.origin || ""}${window.location?.pathname || ""}${
        window.location?.search || ""
      }`;
  } catch (error) {
    return "";
  }
};

const getReloadScrollGuardMetrics = () => {
  const docEl = document.documentElement;
  const body = document.body;
  const scrollingElement = document.scrollingElement || docEl || body;
  const innerHeight = Number(window.innerHeight) || 0;
  const scrollY = Math.max(
    0,
    Number(window.scrollY) ||
      Number(window.pageYOffset) ||
      Number(scrollingElement?.scrollTop) ||
      0
  );
  const scrollHeight = Math.max(
    Number(docEl?.scrollHeight) || 0,
    Number(body?.scrollHeight) || 0,
    Number(scrollingElement?.scrollHeight) || 0,
    innerHeight
  );
  const maxScrollY = Math.max(0, scrollHeight - innerHeight);
  const distanceToBottom = Math.max(0, maxScrollY - scrollY);
  return {
    pageKey: getReloadScrollGuardPageKey(),
    href: normalizeReloadScrollGuardText(window.location?.href || "", 500),
    hash: normalizeReloadScrollGuardText(window.location?.hash || "", 160),
    scrollY: Math.round(scrollY),
    maxScrollY: Math.round(maxScrollY),
    distanceToBottom: Math.round(distanceToBottom),
    scrollHeight: Math.round(scrollHeight),
    innerHeight: Math.round(innerHeight),
    nearTop: scrollY <= RELOAD_SCROLL_GUARD_TOP_THRESHOLD_PX,
    nearBottom:
      maxScrollY > 400 &&
      distanceToBottom <= RELOAD_SCROLL_GUARD_NEAR_BOTTOM_PX,
  };
};

const getReloadScrollGuardSessionStorage = () => {
  try {
    return window.sessionStorage || null;
  } catch (error) {
    return null;
  }
};

const readReloadScrollGuardSavedState = () => {
  const storage = getReloadScrollGuardSessionStorage();
  if (!storage) {
    return null;
  }
  try {
    const rawState = storage.getItem(RELOAD_SCROLL_GUARD_STATE_KEY);
    if (!rawState) {
      return null;
    }
    const savedState = JSON.parse(rawState);
    if (!savedState || typeof savedState !== "object") {
      return null;
    }
    if (savedState.pageKey !== getReloadScrollGuardPageKey()) {
      return null;
    }
    const savedAt = Number(savedState.ts) || 0;
    if (
      !savedAt ||
      Date.now() - savedAt > RELOAD_SCROLL_GUARD_STATE_MAX_AGE_MS
    ) {
      return null;
    }
    return savedState;
  } catch (error) {
    return null;
  }
};

const persistReloadScrollGuardState = () => {
  const storage = getReloadScrollGuardSessionStorage();
  if (!storage) {
    return null;
  }
  const savedState = {
    ...getReloadScrollGuardMetrics(),
    ts: Date.now(),
  };
  try {
    storage.setItem(
      RELOAD_SCROLL_GUARD_STATE_KEY,
      JSON.stringify(savedState)
    );
    return savedState;
  } catch (error) {
    return null;
  }
};

const releaseReloadScrollRestorationGuard = () => {
  const guard = reloadScrollGuardState;
  if (!guard?.active) {
    return;
  }
  guard.active = false;
  if (reloadScrollGuardReleaseTimer) {
    window.clearTimeout(reloadScrollGuardReleaseTimer);
    reloadScrollGuardReleaseTimer = null;
  }
  if (guard.restorationWasChanged && guard.originalScrollRestoration) {
    try {
      history.scrollRestoration = guard.originalScrollRestoration;
    } catch (error) {}
  }
};

const scheduleReloadScrollRestorationGuardRelease = (delayMs) => {
  if (reloadScrollGuardReleaseTimer) {
    window.clearTimeout(reloadScrollGuardReleaseTimer);
  }
  reloadScrollGuardReleaseTimer = window.setTimeout(() => {
    reloadScrollGuardReleaseTimer = null;
    releaseReloadScrollRestorationGuard();
  }, Math.max(0, Number(delayMs) || 0));
};

const checkReloadScrollRestorationGuard = () => {
  const guard = reloadScrollGuardState;
  if (!guard?.active) {
    return;
  }
  if (Date.now() > guard.activeUntil || guard.userInteracted) {
    releaseReloadScrollRestorationGuard();
    return;
  }
  const metrics = getReloadScrollGuardMetrics();
  const shouldCorrect =
    guard.savedState?.nearTop === true &&
    metrics.scrollY > RELOAD_SCROLL_GUARD_TOP_THRESHOLD_PX &&
    metrics.nearBottom === true;
  if (!shouldCorrect) {
    return;
  }

  const targetY = Math.max(0, Number(guard.savedState.scrollY) || 0);
  try {
    window.scrollTo({
      top: targetY,
      left: 0,
      behavior: "auto",
    });
  } catch (error) {
    window.scrollTo(0, targetY);
  }
};

const scheduleReloadScrollRestorationGuardChecks = () => {
  [0, 50, 250, 1000].forEach((delayMs) => {
    window.setTimeout(checkReloadScrollRestorationGuard, delayMs);
  });
};

const handleReloadScrollRestorationGuardUserInteraction = () => {
  const guard = reloadScrollGuardState;
  if (!guard?.active) {
    return;
  }
  guard.userInteracted = true;
  releaseReloadScrollRestorationGuard();
};

export const initializeReloadScrollRestorationGuard = () => {
  if (reloadScrollGuardLifecycleBound) {
    return;
  }
  reloadScrollGuardLifecycleBound = true;

  window.addEventListener(
    "pagehide",
    () => persistReloadScrollGuardState(),
    { capture: true }
  );
  window.addEventListener(
    "beforeunload",
    () => persistReloadScrollGuardState(),
    { capture: true }
  );

  const navigationType = getS1pNavigationType();
  const savedState = readReloadScrollGuardSavedState();
  const currentMetrics = getReloadScrollGuardMetrics();
  const shouldArm =
    navigationType === "reload" &&
    !currentMetrics.hash &&
    savedState?.nearTop === true;
  if (!shouldArm) {
    return;
  }

  const originalScrollRestoration =
    typeof history !== "undefined" ? history.scrollRestoration || "" : "";
  let restorationWasChanged = false;
  try {
    if (history.scrollRestoration !== "manual") {
      history.scrollRestoration = "manual";
      restorationWasChanged = true;
    }
  } catch (error) {}

  reloadScrollGuardState = {
    active: true,
    activeUntil: Date.now() + RELOAD_SCROLL_GUARD_INITIAL_ACTIVE_MS,
    savedState,
    originalScrollRestoration,
    restorationWasChanged,
    userInteracted: false,
  };

  window.addEventListener("scroll", checkReloadScrollRestorationGuard, {
    passive: true,
  });
  ["wheel", "touchstart", "pointerdown", "mousedown"].forEach((type) => {
    document.addEventListener(
      type,
      handleReloadScrollRestorationGuardUserInteraction,
      {
        capture: true,
        passive: true,
      }
    );
  });
  document.addEventListener(
    "keydown",
    handleReloadScrollRestorationGuardUserInteraction,
    true
  );
  window.addEventListener("load", scheduleReloadScrollRestorationGuardChecks, {
    once: true,
  });
  window.addEventListener(
    "pageshow",
    () => {
      const guard = reloadScrollGuardState;
      if (guard?.active) {
        guard.activeUntil = Date.now() + RELOAD_SCROLL_GUARD_ACTIVE_MS;
        scheduleReloadScrollRestorationGuardRelease(
          RELOAD_SCROLL_GUARD_ACTIVE_MS
        );
      }
      scheduleReloadScrollRestorationGuardChecks();
    },
    { once: true }
  );
  scheduleReloadScrollRestorationGuardChecks();
  scheduleReloadScrollRestorationGuardRelease(
    RELOAD_SCROLL_GUARD_INITIAL_ACTIVE_MS
  );
};

let postHashAnchorAlignmentBound = false;

export const getPostHashTargetCandidateIds = (hash = "") => {
  const rawHash = String(hash || "").trim();
  const rawTargetId = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  if (!rawTargetId) {
    return [];
  }

  let targetId = rawTargetId;
  try {
    targetId = decodeURIComponent(rawTargetId);
  } catch (error) {}

  const pidMatch = targetId.match(/^pid(\d+)$/);
  if (pidMatch && pidMatch[1]) {
    return [`pid${pidMatch[1]}`, `post_${pidMatch[1]}`];
  }

  const postWrapperMatch = targetId.match(/^post_(\d+)$/);
  if (postWrapperMatch && postWrapperMatch[1]) {
    return [`pid${postWrapperMatch[1]}`, `post_${postWrapperMatch[1]}`];
  }

  return [];
};

const getPostAnchorTopObstructionBottomPx = (
  doc = document,
  win = window
) => {
  const candidateElements = new Set();
  const knownTopIds = ["nv", "hd", "toptb"];
  for (const id of knownTopIds) {
    const el = doc?.getElementById?.(id);
    if (el) {
      candidateElements.add(el);
    }
  }

  const viewportWidth =
    Number(win?.innerWidth) || Number(doc?.documentElement?.clientWidth) || 0;
  const minObstructionWidth = viewportWidth
    ? Math.min(
        POST_HASH_ANCHOR_TOP_OBSTRUCTION_MIN_WIDTH_PX,
        viewportWidth * 0.25
      )
    : POST_HASH_ANCHOR_TOP_OBSTRUCTION_MIN_WIDTH_PX;

  if (typeof doc?.elementsFromPoint === "function" && viewportWidth > 0) {
    // Space X probes below minObstructionWidth so no qualifying bar can slip between columns.
    const stepX = Math.max(48, Math.floor(minObstructionWidth * 0.8));
    const probeXs = [];
    for (let x = Math.min(24, Math.floor(viewportWidth / 2)); x < viewportWidth; x += stepX) {
      probeXs.push(x);
    }
    const rightEdgeX = Math.max(0, viewportWidth - 24);
    if (probeXs[probeXs.length - 1] !== rightEdgeX) {
      probeXs.push(rightEdgeX);
    }
    const probeYs = [0, 20, 44, 72, 110, 145, POST_HASH_ANCHOR_TOP_OBSTRUCTION_SCAN_PX];
    for (const y of probeYs) {
      for (const x of probeXs) {
        try {
          const hitElements = doc.elementsFromPoint(x, y);
          if (hitElements) {
            for (let i = 0; i < hitElements.length; i += 1) {
              const hit = hitElements[i];
              if (hit) {
                candidateElements.add(hit);
              }
            }
          }
        } catch (error) {}
      }
    }
    // Best-effort 兜底：补充语义顶栏与内联 fixed/sticky 元素（部分覆盖 pointer-events: none；纯 class 驱动的透明顶栏由 knownTopIds 兜住本站核心节点，不做全页枚举）。
    if (typeof doc?.querySelectorAll === "function") {
      try {
        doc
          .querySelectorAll('header, nav, [style*="fixed"], [style*="sticky"]')
          .forEach((element) => {
            candidateElements.add(element);
          });
      } catch (error) {}
    }
  } else if (typeof doc?.querySelectorAll === "function") {
    try {
      doc.querySelectorAll("body *").forEach((element) => {
        candidateElements.add(element);
      });
    } catch (error) {}
  }
  let topObstructionBottom = 0;

  candidateElements.forEach((element) => {
    if (!element || typeof element.getBoundingClientRect !== "function") {
      return;
    }
    const computedStyle =
      typeof win?.getComputedStyle === "function"
        ? win.getComputedStyle(element)
        : null;
    const position = String(computedStyle?.position || "").trim();
    if (position !== "fixed" && position !== "sticky") {
      return;
    }
    if (
      computedStyle?.display === "none" ||
      computedStyle?.visibility === "hidden"
    ) {
      return;
    }

    const rect = element.getBoundingClientRect();
    const top = Number(rect?.top);
    const bottom = Number(rect?.bottom);
    const left = Number(rect?.left) || 0;
    const right = Number(rect?.right) || 0;
    const width = Number(rect?.width) || Math.max(0, right - left);
    const height = Number(rect?.height) || Math.max(0, bottom - top);
    if (
      !Number.isFinite(top) ||
      !Number.isFinite(bottom) ||
      bottom <= 0 ||
      top > POST_HASH_ANCHOR_TOP_OBSTRUCTION_SCAN_PX ||
      width < minObstructionWidth ||
      height <= 0
    ) {
      return;
    }
    if (viewportWidth && (right <= 0 || left >= viewportWidth)) {
      return;
    }

    topObstructionBottom = Math.max(topObstructionBottom, bottom);
  });

  return topObstructionBottom;
};

export const getPostAnchorScrollOffsetPx = (
  doc = document,
  win = window
) => {
  const fallbackOffset = POST_HASH_ANCHOR_SCROLL_MARGIN_FALLBACK_PX;
  const topObstructionBottom = getPostAnchorTopObstructionBottomPx(doc, win);
  if (!topObstructionBottom) {
    return fallbackOffset;
  }
  return Math.max(
    fallbackOffset,
    Math.ceil(topObstructionBottom + POST_HASH_ANCHOR_SCROLL_MARGIN_GAP_PX)
  );
};

export const getPostHashAnchorScrollTop = ({
  currentScrollY = 0,
  targetTop = 0,
  offsetPx = POST_HASH_ANCHOR_SCROLL_MARGIN_FALLBACK_PX,
} = {}) =>
  Math.max(
    0,
    Math.round(
      (Number(currentScrollY) || 0) +
        (Number(targetTop) || 0) -
        Math.max(0, Number(offsetPx) || 0)
    )
  );

const refreshPostAnchorScrollMargin = () => {
  const offsetPx = getPostAnchorScrollOffsetPx();
  document.documentElement?.style?.setProperty(
    "--s1p-post-anchor-scroll-margin-top",
    `${offsetPx}px`
  );
  return offsetPx;
};

const resolvePostHashTargetElement = (
  hash = window.location?.hash || "",
  doc = document
) => {
  const candidateIds = getPostHashTargetCandidateIds(hash);
  for (const candidateId of candidateIds) {
    const targetElement = doc?.getElementById?.(candidateId);
    if (targetElement) {
      return targetElement;
    }
  }
  return null;
};

const alignPostHashTargetBelowTopObstructions = () => {
  const targetElement = resolvePostHashTargetElement();
  if (
    !targetElement ||
    typeof targetElement.getBoundingClientRect !== "function"
  ) {
    refreshPostAnchorScrollMargin();
    return false;
  }

  const offsetPx = refreshPostAnchorScrollMargin();
  const targetRect = targetElement.getBoundingClientRect();
  const targetTop = Number(targetRect?.top);
  if (!Number.isFinite(targetTop)) {
    return false;
  }

  const viewportHeight = Number(window.innerHeight) || 0;
  const lowerVisibleEdge =
    viewportHeight > 0
      ? Math.max(offsetPx, viewportHeight - POST_HASH_ANCHOR_BOTTOM_GAP_PX)
      : Number.POSITIVE_INFINITY;
  if (targetTop >= offsetPx - 1 && targetTop <= lowerVisibleEdge) {
    return false;
  }

  const targetScrollTop = getPostHashAnchorScrollTop({
    currentScrollY: window.scrollY || window.pageYOffset || 0,
    targetTop,
    offsetPx,
  });
  try {
    window.scrollTo({
      top: targetScrollTop,
      left: 0,
      behavior: "auto",
    });
  } catch (error) {
    window.scrollTo(0, targetScrollTop);
  }
  return true;
};

const schedulePostHashTargetAlignment = () => {
  refreshPostAnchorScrollMargin();
  [0, 120].forEach((delayMs) => {
    window.setTimeout(alignPostHashTargetBelowTopObstructions, delayMs);
  });
};

export const initializePostHashAnchorAlignment = () => {
  if (postHashAnchorAlignmentBound) {
    return;
  }
  postHashAnchorAlignmentBound = true;
  refreshPostAnchorScrollMargin();
  window.addEventListener("hashchange", schedulePostHashTargetAlignment);
  window.addEventListener("load", schedulePostHashTargetAlignment, {
    once: true,
  });
  schedulePostHashTargetAlignment();
};
