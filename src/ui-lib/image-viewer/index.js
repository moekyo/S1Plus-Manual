export const createUiImageViewerModule = ({
  getS1pStaticIcon,
  IS_S1P_TEST_MODE,
  isSafeUrlAttributeValue,
  blurFocusAfterEscClose,
  buildModalCloseButtonHtml,
  S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS,
  S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS,
  normalizeBoundedIntegerValue,
  normalizeS1pImageViewerWheelMode,
  normalizeS1pImageViewerDefaultZoomScalePercent,
  S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
  S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS,
  S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
  S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS,
  S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS,
  buildS1pFullscreenModalClassName,
  buildSettingsSecondaryModalClassName,
  sleep,
  getSettings,
  showMessage,
}) => {
  const S1P_IMAGE_VIEWER_IMAGE_SELECTOR = "img.zoom, img[id^='aimg_']";
  const S1P_IMAGE_VIEWER_MIN_SCALE = 0.08;
  const S1P_IMAGE_VIEWER_MAX_SCALE = 8;
  const S1P_IMAGE_VIEWER_ZOOM_STEP = 0.16;
  const S1P_IMAGE_VIEWER_WHEEL_DELTA_REFERENCE_PX = 100;
  const S1P_IMAGE_VIEWER_WHEEL_DELTA_MAX_UNITS = 4;
  const S1P_IMAGE_VIEWER_SCROLL_STEP_RATIO = 0.24;
  const S1P_IMAGE_VIEWER_SCROLL_STEP_MIN_PX = 56;
  const S1P_IMAGE_VIEWER_SCROLL_STEP_MAX_PX = 360;
  const S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS = 160;
  const S1P_IMAGE_VIEWER_BUTTON_SCROLL_ANIMATION_MS = 220;
  const S1P_IMAGE_VIEWER_BUTTON_HOLD_DELAY_MS = 260;
  const S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS =
    S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS;
  const S1P_IMAGE_VIEWER_BUTTON_SCROLL_REPEAT_INTERVAL_MS =
    S1P_IMAGE_VIEWER_BUTTON_SCROLL_ANIMATION_MS;
  const S1P_IMAGE_VIEWER_OPEN_PANEL_DELAY_MS =
    S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS;
  const S1P_IMAGE_VIEWER_CLOSE_OVERLAY_DELAY_MS =
    S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS;
  const S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MS = 6500;
  const S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MIN_MS = 2200;
  const S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MAX_MS = 15000;
  const S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_EWMA_FACTOR = 3.4;
  const S1P_IMAGE_VIEWER_SWITCH_RETRY_MAX = 2;
  const S1P_IMAGE_VIEWER_SWITCH_RETRY_BASE_DELAY_MS = 260;
  const S1P_IMAGE_DOWNLOAD_RETRY_MAX = 2;
  const S1P_IMAGE_DOWNLOAD_RETRY_BASE_DELAY_MS = 360;
  const S1P_IMAGE_VIEWER_NAV_AUTO_HIDE_MS = 1400;
  const S1P_IMAGE_VIEWER_NAV_LEAVE_HIDE_MS = 220;
  const S1P_IMAGE_VIEWER_NAV_MOVE_THROTTLE_MS = 120;
  const S1P_LAYERED_MODAL_OPENING_CLASS = "s1p-modal-opening";
  const S1P_LAYERED_MODAL_CLOSING_CLASS = "s1p-modal-closing";
  const S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS = 60;
  // --- 图片查看器图标 ---
  const SVG_ICON_ZOOM_OUT = getS1pStaticIcon("SVG_ICON_ZOOM_OUT");
  const SVG_ICON_ZOOM_IN = getS1pStaticIcon("SVG_ICON_ZOOM_IN");
  const SVG_ICON_CHEVRON_UP = getS1pStaticIcon("SVG_ICON_CHEVRON_UP");
  const SVG_ICON_CHEVRON_DOWN = getS1pStaticIcon("SVG_ICON_CHEVRON_DOWN");
  const SVG_ICON_CHEVRON_LEFT = getS1pStaticIcon("SVG_ICON_CHEVRON_LEFT");
  const SVG_ICON_CHEVRON_RIGHT = getS1pStaticIcon("SVG_ICON_CHEVRON_RIGHT");
  const clampS1pImageViewerScale = (value) =>
    Math.min(
      S1P_IMAGE_VIEWER_MAX_SCALE,
      Math.max(S1P_IMAGE_VIEWER_MIN_SCALE, Number(value) || 1)
    );
  const normalizeS1pImageViewerSourceUrl = (rawUrl) => {
    const candidate = String(rawUrl || "").trim();
    if (!candidate || !isSafeUrlAttributeValue(candidate, { allowEmpty: false })) {
      return "";
    }
    try {
      return new URL(candidate, window.location.href).href;
    } catch (error) {
      return "";
    }
  };
  const normalizeS1pImageViewerComparableSourceUrl = (rawUrl) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(rawUrl);
    if (!normalizedSourceUrl) {
      return "";
    }
    try {
      const parsedUrl = new URL(normalizedSourceUrl, window.location.href);
      parsedUrl.searchParams.delete("s1p_retry");
      parsedUrl.searchParams.delete("s1p_retry_ts");
      return parsedUrl.href;
    } catch (error) {
      return normalizedSourceUrl;
    }
  };
  const buildS1pImageViewerRetryRequestUrl = (sourceUrl, retryCount = 0) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return "";
    }
    const safeRetryCount = Math.max(0, Number.parseInt(String(retryCount), 10) || 0);
    if (safeRetryCount <= 0) {
      return normalizedSourceUrl;
    }
    try {
      const parsedUrl = new URL(normalizedSourceUrl, window.location.href);
      parsedUrl.searchParams.set("s1p_retry", String(safeRetryCount));
      parsedUrl.searchParams.set("s1p_retry_ts", String(Date.now()));
      return parsedUrl.href;
    } catch (error) {
      const separator = normalizedSourceUrl.includes("?") ? "&" : "?";
      return `${normalizedSourceUrl}${separator}s1p_retry=${safeRetryCount}&s1p_retry_ts=${Date.now()}`;
    }
  };
  const resolveS1pImageViewerSourceUrl = (img) => {
    if (!(img instanceof HTMLImageElement)) {
      return "";
    }
    const anchor = img.closest("a[href]");
    const candidates = [
      img.getAttribute("file"),
      img.getAttribute("zoomfile"),
      anchor ? anchor.getAttribute("href") : "",
      anchor ? anchor.href : "",
      img.currentSrc,
      img.getAttribute("src"),
      img.src,
    ];
    for (const candidate of candidates) {
      const normalized = normalizeS1pImageViewerSourceUrl(candidate);
      if (normalized) {
        return normalized;
      }
    }
    return "";
  };
  const s1pImageViewerState = {
    overlay: null,
    viewport: null,
    image: null,
    ghostImage: null,
    zoomLabel: null,
    indexLabel: null,
    zoomOutBtn: null,
    zoomInBtn: null,
    scrollUpBtn: null,
    scrollDownBtn: null,
    fitBtn: null,
    saveBtn: null,
    saveAllBtn: null,
    openBtn: null,
    switchCancelBtn: null,
    switchLoadingText: null,
    saveStatusOverlay: null,
    saveStatusText: null,
    saveCancelBtn: null,
    prevBtn: null,
    nextBtn: null,
    toolbarContinuousActionStops: [],
    toolbarContinuousActionDisposers: [],
    sourceUrl: "",
    galleryItems: [],
    currentIndex: -1,
    pendingIndex: -1,
    pendingSourceUrl: "",
    pendingRequestStartedAt: 0,
    pendingSwitchDirection: 0,
    pendingRawFallbackAttempt: false,
    pendingRawFallbackTried: false,
    hasPreparedSwitchTransform: false,
    switchRequestId: 0,
    switchLoadDurationEwmaMs: 0,
    switchAnimationFrameId: 0,
    switchAnimationTimer: 0,
    switchLoadTimeoutTimer: 0,
    switchRetryTimer: 0,
    pendingRetryCount: 0,
    transformAnimationTimer: 0,
    closeOverlayTimer: 0,
    closeAnimationTimer: 0,
    closeTransitionTarget: null,
    closeTransitionEndHandler: null,
    openPanelTimer: 0,
    openAnimationFrameId: 0,
    navHideTimer: 0,
    lastNavMoveAt: 0,
    scale: 1,
    translateX: 0,
    translateY: 0,
    isOpen: false,
    isClosing: false,
    isDragging: false,
    dragStartX: 0,
    dragStartY: 0,
    dragOriginX: 0,
    dragOriginY: 0,
    bodyOverflowBeforeOpen: "",
    previouslyFocusedElement: null,
    lastZoomPercent: null,
    isSingleSaving: false,
    isBatchSaving: false,
    saveAbortRequested: false,
    activeSaveAbortController: null,
    prefetchedSources: new Set(),
    prefetchingSources: new Set(),
    prefetchImagePool: [],
    prefetchInFlightImages: new Map(),
    prefetchSessionId: 0,
  };
  const isS1pReducedMotionPreferred = () => {
    if (typeof window.matchMedia !== "function") {
      return false;
    }
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (error) {
      return false;
    }
  };
  const resolveS1pImageViewerAnimationDuration = (durationMs) => {
    if (isS1pReducedMotionPreferred()) {
      return 0;
    }
    return Math.max(0, Number(durationMs) || 0);
  };
  const resolveS1pLayeredModalAnimationDuration = (durationMs) => {
    if (isS1pReducedMotionPreferred()) {
      return 0;
    }
    return Math.max(0, Number(durationMs) || 0);
  };
  const runS1pLayeredModalOpenSequence = (
    modal,
    {
      content = null,
      contentAnimationMs = 250,
      fallbackGapMs = S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS,
      onContentOpened = null,
    } = {}
  ) => {
    if (!(modal instanceof Element)) {
      return;
    }
    const contentEl = content instanceof Element ? content : null;
    const safeContentDuration =
      resolveS1pLayeredModalAnimationDuration(
        S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS + contentAnimationMs
      );
    const safeFallbackGap = Math.max(0, Number(fallbackGapMs) || 0);
    let contentAnimationEndHandler = null;
    let fallbackTimer = 0;
    let settled = false;
    const unbindContentAnimationEnd = () => {
      if (!contentEl || !contentAnimationEndHandler) {
        return;
      }
      contentEl.removeEventListener("animationend", contentAnimationEndHandler);
      contentEl.removeEventListener("animationcancel", contentAnimationEndHandler);
      contentAnimationEndHandler = null;
    };

    const finalizeContentOpen = () => {
      if (settled || !modal.isConnected) {
        return;
      }
      settled = true;
      unbindContentAnimationEnd();
      if (fallbackTimer) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = 0;
      }
      if (modal.classList.contains(S1P_LAYERED_MODAL_CLOSING_CLASS)) {
        return;
      }
      modal.classList.remove(S1P_LAYERED_MODAL_OPENING_CLASS);
      modal.classList.add(S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS);
      if (typeof onContentOpened === "function") {
        onContentOpened();
      }
    };

    modal.classList.remove(
      S1P_LAYERED_MODAL_CLOSING_CLASS,
      S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS
    );

    window.requestAnimationFrame(() => {
      if (!modal.isConnected) {
        return;
      }
      modal.classList.add(S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS);
      modal.classList.add(S1P_LAYERED_MODAL_OPENING_CLASS);
      if (!contentEl || safeContentDuration <= 0) {
        finalizeContentOpen();
        return;
      }
      contentAnimationEndHandler = (event) => {
        if (event.target === contentEl) {
          finalizeContentOpen();
        }
      };
      contentEl.addEventListener("animationend", contentAnimationEndHandler);
      contentEl.addEventListener("animationcancel", contentAnimationEndHandler);
      fallbackTimer = window.setTimeout(
        finalizeContentOpen,
        safeContentDuration + safeFallbackGap
      );
    });
  };
  const closeS1pLayeredModalWithSequence = (
    modal,
    {
      content = null,
      immediate = false,
      contentAnimationMs = 250,
      backdropAnimationMs = S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
      fallbackGapMs = S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS,
      onRemove = null,
    } = {}
  ) => {
    if (!(modal instanceof Element)) {
      return;
    }
    const contentEl = content instanceof Element ? content : null;
    const safeContentDuration =
      resolveS1pLayeredModalAnimationDuration(contentAnimationMs);
    const safeBackdropDuration =
      resolveS1pLayeredModalAnimationDuration(backdropAnimationMs);
    const safeFallbackGap = Math.max(0, Number(fallbackGapMs) || 0);
    let contentTimer = 0;
    let backdropTimer = 0;
    let contentAnimationEndHandler = null;
    let contentClosed = false;
    let removed = false;
    const unbindContentAnimationEnd = () => {
      if (!contentEl || !contentAnimationEndHandler) {
        return;
      }
      contentEl.removeEventListener("animationend", contentAnimationEndHandler);
      contentEl.removeEventListener("animationcancel", contentAnimationEndHandler);
      contentAnimationEndHandler = null;
    };

    const removeModal = () => {
      if (removed) {
        return;
      }
      removed = true;
      if (contentTimer) {
        window.clearTimeout(contentTimer);
        contentTimer = 0;
      }
      unbindContentAnimationEnd();
      if (backdropTimer) {
        window.clearTimeout(backdropTimer);
        backdropTimer = 0;
      }
      if (modal.isConnected) {
        modal.remove();
      }
      if (typeof onRemove === "function") {
        onRemove();
      }
    };

    if (immediate) {
      removeModal();
      return;
    }

    const closeBackdrop = () => {
      if (contentClosed || removed || !modal.isConnected) {
        return;
      }
      contentClosed = true;
      if (contentTimer) {
        window.clearTimeout(contentTimer);
        contentTimer = 0;
      }
      unbindContentAnimationEnd();
      modal.classList.remove(S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS);
      if (safeBackdropDuration <= 0) {
        removeModal();
        return;
      }
      backdropTimer = window.setTimeout(
        removeModal,
        safeBackdropDuration + safeFallbackGap
      );
    };

    modal.classList.remove(
      S1P_LAYERED_MODAL_OPENING_CLASS,
      S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS
    );
    modal.classList.add(S1P_LAYERED_MODAL_CLOSING_CLASS);

    if (!contentEl || safeContentDuration <= 0) {
      closeBackdrop();
      return;
    }
    contentAnimationEndHandler = (event) => {
      if (event.target === contentEl) {
        closeBackdrop();
      }
    };
    contentEl.addEventListener("animationend", contentAnimationEndHandler);
    contentEl.addEventListener("animationcancel", contentAnimationEndHandler);
    contentTimer = window.setTimeout(
      closeBackdrop,
      safeContentDuration + safeFallbackGap
    );
  };
  const resolveS1pModalSurfaceContext = (
    useSettingsSecondaryModal = false
  ) => {
    const settingsSecondaryHost = useSettingsSecondaryModal
      ? document.querySelector(".s1p-modal > .s1p-modal-content")
      : null;
    return {
      host: settingsSecondaryHost || document.body,
      isSettingsSecondaryModal: Boolean(settingsSecondaryHost),
    };
  };
  const buildS1pModalSurfaceClassName = (surfaceContext, ...classNames) =>
    surfaceContext?.isSettingsSecondaryModal
      ? buildSettingsSecondaryModalClassName(...classNames)
      : buildS1pFullscreenModalClassName(...classNames);
  const mountS1pModalSurface = (
    modal,
    {
      content = null,
      surfaceContext = resolveS1pModalSurfaceContext(false),
      contentAnimationMs = 250,
      fallbackGapMs = S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS,
      onContentOpened = null,
    } = {}
  ) => {
    if (
      !(modal instanceof Element) ||
      !(surfaceContext?.host instanceof Element)
    ) {
      return false;
    }
    surfaceContext.host.appendChild(modal);
    runS1pLayeredModalOpenSequence(modal, {
      content,
      contentAnimationMs,
      fallbackGapMs,
      onContentOpened,
    });
    return true;
  };
  // 记录手势起点，避免内容区拖选结束在全屏表面时被误判为蒙版点击。
  const createS1pModalBackdropClickGuard = (modal) => {
    let pointerDownTarget = null;
    const resetPointerDownState = () => {
      pointerDownTarget = null;
    };

    modal.addEventListener(
      "pointerdown",
      (event) => {
        pointerDownTarget = event.target;
      },
      true
    );
    modal.addEventListener("pointercancel", resetPointerDownState, true);

    return (event) => {
      const shouldClose =
        event.target === modal &&
        (pointerDownTarget === null || pointerDownTarget === modal);
      resetPointerDownState();
      return shouldClose;
    };
  };
  /*__S1P_TEST_HOOK_2__*/
  const closeS1pModalSurface = (
    modal,
    {
      content = null,
      surfaceContext = resolveS1pModalSurfaceContext(false),
      immediate = false,
      contentAnimationMs = 250,
      backdropAnimationMs = surfaceContext?.isSettingsSecondaryModal
        ? S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS
        : S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
      fallbackGapMs = S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS,
      onRemove = null,
    } = {}
  ) =>
    closeS1pLayeredModalWithSequence(modal, {
      content,
      immediate,
      contentAnimationMs,
      backdropAnimationMs,
      fallbackGapMs,
      onRemove,
    });
  const hideS1pGenericDisplayPopoverImmediately = () => {
    const popover = document.getElementById("s1p-generic-display-popover");
    if (popover && popover.s1p_api && typeof popover.s1p_api.hide === "function") {
      popover.s1p_api.hide();
    }
  };
  const clearS1pImageViewerOpenTransitionState = () => {
    const state = s1pImageViewerState;
    if (state.openAnimationFrameId) {
      window.cancelAnimationFrame(state.openAnimationFrameId);
      state.openAnimationFrameId = 0;
    }
    if (state.openPanelTimer) {
      window.clearTimeout(state.openPanelTimer);
      state.openPanelTimer = 0;
    }
  };
  const detachS1pImageViewerCloseTransitionListener = () => {
    const state = s1pImageViewerState;
    if (
      state.closeTransitionTarget instanceof Element &&
      typeof state.closeTransitionEndHandler === "function"
    ) {
      state.closeTransitionTarget.removeEventListener(
        "transitionend",
        state.closeTransitionEndHandler
      );
    }
    state.closeTransitionTarget = null;
    state.closeTransitionEndHandler = null;
  };
  const clearS1pImageViewerCloseTransitionState = () => {
    const state = s1pImageViewerState;
    if (state.closeOverlayTimer) {
      window.clearTimeout(state.closeOverlayTimer);
      state.closeOverlayTimer = 0;
    }
    if (state.closeAnimationTimer) {
      window.clearTimeout(state.closeAnimationTimer);
      state.closeAnimationTimer = 0;
    }
    detachS1pImageViewerCloseTransitionListener();
  };
  const clearS1pImageViewerSwitchLoadTimeout = () => {
    const state = s1pImageViewerState;
    if (state.switchLoadTimeoutTimer) {
      window.clearTimeout(state.switchLoadTimeoutTimer);
      state.switchLoadTimeoutTimer = 0;
    }
  };
  const clearS1pImageViewerSwitchRetryTimer = () => {
    const state = s1pImageViewerState;
    if (state.switchRetryTimer) {
      window.clearTimeout(state.switchRetryTimer);
      state.switchRetryTimer = 0;
    }
  };
  const clearS1pImageViewerSwitchTimers = () => {
    clearS1pImageViewerSwitchRetryTimer();
    clearS1pImageViewerSwitchLoadTimeout();
  };
  const resetS1pImageViewerPendingSwitchState = (
    state = s1pImageViewerState,
    { resetDirection = true } = {}
  ) => {
    state.pendingIndex = -1;
    state.pendingSourceUrl = "";
    state.pendingRequestStartedAt = 0;
    state.pendingRetryCount = 0;
    state.pendingRawFallbackAttempt = false;
    state.pendingRawFallbackTried = false;
    if (resetDirection) {
      state.pendingSwitchDirection = 0;
    }
    state.hasPreparedSwitchTransform = false;
  };
  const cancelS1pImageViewerPrefetchRequests = () => {
    const state = s1pImageViewerState;
    state.prefetchSessionId += 1;
    if (state.prefetchInFlightImages instanceof Map) {
      state.prefetchInFlightImages.forEach((preloadImage) => {
        if (preloadImage instanceof HTMLImageElement) {
          try {
            preloadImage.removeAttribute("src");
          } catch (error) {
            // ignore
          }
        }
      });
      state.prefetchInFlightImages.clear();
    }
    state.prefetchingSources.clear();
  };
  const isS1pImageViewerSwitchPending = () => {
    const state = s1pImageViewerState;
    const normalizedPendingSource = normalizeS1pImageViewerSourceUrl(
      state.pendingSourceUrl
    );
    return state.pendingIndex >= 0 && Boolean(normalizedPendingSource);
  };
  const resolveS1pImageViewerSwitchBaseIndex = () => {
    const state = s1pImageViewerState;
    if (isS1pImageViewerSwitchPending()) {
      return Math.max(0, Number(state.pendingIndex) || 0);
    }
    if (state.currentIndex >= 0) {
      return state.currentIndex;
    }
    return -1;
  };
  const cancelS1pImageViewerPendingSwitch = ({
    notify = false,
    reason = "",
  } = {}) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !isS1pImageViewerSwitchPending()) {
      return false;
    }
    clearS1pImageViewerSwitchTimers();
    state.switchRequestId += 1;
    const fallbackSourceUrl = normalizeS1pImageViewerSourceUrl(state.sourceUrl);
    resetS1pImageViewerPendingSwitchState(state);
    if (state.overlay) {
      state.overlay.classList.remove("is-preparing-switch");
    }
    clearS1pImageViewerSwitchAnimation();
    if (fallbackSourceUrl) {
      if (state.image instanceof HTMLImageElement && state.image.src !== fallbackSourceUrl) {
        state.image.src = fallbackSourceUrl;
      }
    } else {
      state.currentIndex = -1;
      state.sourceUrl = "";
      if (state.image instanceof HTMLImageElement) {
        state.image.removeAttribute("src");
      }
      applyS1pImageViewerIdentityTransform();
    }
    syncS1pImageViewerNavigationState();
    syncS1pImageViewerDownloadButtonState();
    if (notify) {
      const message =
        reason === "timeout"
          ? "图片加载超时，请重试。"
          : reason === "error"
            ? "图片加载失败，请重试。"
            : "已取消图片切换。";
      showMessage(message, false);
    }
    return true;
  };
  const resetS1pImageViewerOverlayVisibilityClasses = () => {
    const state = s1pImageViewerState;
    if (!state.overlay) {
      return;
    }
    state.overlay.classList.remove("is-visible");
    state.overlay.classList.remove("is-panel-open");
    state.overlay.classList.remove("is-overlay-open");
    state.overlay.classList.remove(S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS);
    state.overlay.classList.remove(S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS);
    state.overlay.classList.remove(S1P_LAYERED_MODAL_OPENING_CLASS);
    state.overlay.classList.remove(S1P_LAYERED_MODAL_CLOSING_CLASS);
    state.overlay.classList.remove("is-nav-visible");
    state.overlay.classList.remove("has-gallery");
    state.overlay.classList.remove("is-switch-loading");
    state.overlay.classList.remove("is-preparing-switch");
    state.overlay.classList.remove("is-switching");
    state.overlay.classList.remove("is-switching-prev");
    state.overlay.classList.remove("is-switching-next");
    state.overlay.classList.remove("has-switch-ghost");
  };
  const canContinueS1pImageViewerClosing = () => {
    const state = s1pImageViewerState;
    return Boolean(!state.isOpen && state.isClosing && state.overlay);
  };
  const finalizeS1pImageViewerCloseState = () => {
    const state = s1pImageViewerState;
    if (state.isOpen) {
      return false;
    }
    clearS1pImageViewerCloseTransitionState();
    clearS1pImageViewerSwitchTimers();
    state.isClosing = false;
    resetS1pImageViewerOverlayVisibilityClasses();
    if (document.body) {
      document.body.style.overflow = state.bodyOverflowBeforeOpen || "";
    }
    state.sourceUrl = "";
    state.galleryItems = [];
    state.currentIndex = -1;
    resetS1pImageViewerPendingSwitchState(state);
    state.lastZoomPercent = null;
    if (state.image instanceof HTMLImageElement) {
      state.image.removeAttribute("src");
      state.image.style.transform = "";
    }
    if (state.ghostImage instanceof HTMLImageElement) {
      state.ghostImage.removeAttribute("src");
      state.ghostImage.style.transform = "";
    }
    state.saveAbortRequested = false;
    state.activeSaveAbortController = null;
    state.prefetchedSources.clear();
    cancelS1pImageViewerPrefetchRequests();
    state.prefetchImagePool = [];
    syncS1pImageViewerBatchSaveStatusBar({ visible: false });
    syncS1pImageViewerNavigationState();
    return true;
  };
  const restoreFocusAfterS1pImageViewerClose = () => {
    const state = s1pImageViewerState;
    const overlay = state.overlay;
    const activeElement = document.activeElement;
    const restoreTarget = state.previouslyFocusedElement;
    state.previouslyFocusedElement = null;
    if (
      !(overlay instanceof HTMLElement) ||
      !(activeElement instanceof HTMLElement) ||
      !overlay.contains(activeElement)
    ) {
      return;
    }
    if (
      restoreTarget instanceof HTMLElement &&
      restoreTarget.isConnected &&
      !overlay.contains(restoreTarget)
    ) {
      try {
        restoreTarget.focus({ preventScroll: true });
      } catch (error) {
        restoreTarget.focus();
      }
    }
    const focusedElement = document.activeElement;
    if (focusedElement instanceof HTMLElement && overlay.contains(focusedElement)) {
      focusedElement.blur();
    }
  };
  const clearS1pImageViewerNavHideTimer = () => {
    const state = s1pImageViewerState;
    if (state.navHideTimer) {
      window.clearTimeout(state.navHideTimer);
      state.navHideTimer = 0;
    }
  };
  const clearS1pImageViewerSwitchGhost = () => {
    const state = s1pImageViewerState;
    if (!state.overlay) {
      return;
    }
    state.overlay.classList.remove("has-switch-ghost");
    if (state.ghostImage instanceof HTMLImageElement) {
      state.ghostImage.removeAttribute("src");
      state.ghostImage.style.transform = "";
    }
  };
  const resolveS1pImageViewerSwitchDirection = (previousIndex, nextIndex) => {
    if (previousIndex < 0 || nextIndex === previousIndex) {
      return 0;
    }
    return nextIndex > previousIndex ? 1 : -1;
  };
  const setS1pImageViewerImageTransition = (durationMs = 0) => {
    const state = s1pImageViewerState;
    if (!(state.image instanceof HTMLImageElement)) {
      return;
    }
    const resolvedDuration = resolveS1pImageViewerAnimationDuration(durationMs);
    if (resolvedDuration <= 0) {
      state.image.style.setProperty("transition", "none", "important");
      return;
    }
    const safeDuration = Math.max(60, resolvedDuration);
    state.image.style.setProperty(
      "transition",
      `transform ${safeDuration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      "important"
    );
  };
  const clearS1pImageViewerTransformButtonAnimation = () => {
    const state = s1pImageViewerState;
    if (state.transformAnimationTimer) {
      window.clearTimeout(state.transformAnimationTimer);
      state.transformAnimationTimer = 0;
    }
    setS1pImageViewerImageTransition(0);
  };
  const syncS1pImageViewerTransformStateFromRendered = () => {
    const state = s1pImageViewerState;
    if (!(state.image instanceof HTMLImageElement)) {
      return false;
    }
    let transformValue = "";
    try {
      transformValue = String(window.getComputedStyle(state.image).transform || "");
    } catch (error) {
      return false;
    }
    if (!transformValue || transformValue === "none") {
      return false;
    }
    const MatrixCtor =
      typeof DOMMatrixReadOnly === "function"
        ? DOMMatrixReadOnly
        : typeof DOMMatrix === "function"
          ? DOMMatrix
          : null;
    if (!MatrixCtor) {
      return false;
    }
    try {
      const matrix = new MatrixCtor(transformValue);
      const scaleX = Number(matrix.m11);
      const scaleY = Number(matrix.m22);
      const translateX = Number(matrix.m41);
      const translateY = Number(matrix.m42);
      const resolvedScale = Number.isFinite(scaleX) && Number.isFinite(scaleY)
        ? (Math.abs(scaleX) + Math.abs(scaleY)) / 2
        : Number.isFinite(scaleX)
          ? Math.abs(scaleX)
          : Number.isFinite(scaleY)
            ? Math.abs(scaleY)
            : NaN;
      let hasSynced = false;
      if (Number.isFinite(resolvedScale) && resolvedScale > 0) {
        state.scale = clampS1pImageViewerScale(resolvedScale);
        hasSynced = true;
      }
      if (Number.isFinite(translateX)) {
        state.translateX = translateX;
        hasSynced = true;
      }
      if (Number.isFinite(translateY)) {
        state.translateY = translateY;
        hasSynced = true;
      }
      return hasSynced;
    } catch (error) {
      return false;
    }
  };
  const clearS1pImageViewerSwitchAnimation = ({ keepGhost = false } = {}) => {
    const state = s1pImageViewerState;
    if (!state.overlay) {
      return;
    }
    if (state.switchAnimationFrameId) {
      window.cancelAnimationFrame(state.switchAnimationFrameId);
      state.switchAnimationFrameId = 0;
    }
    if (state.switchAnimationTimer) {
      window.clearTimeout(state.switchAnimationTimer);
      state.switchAnimationTimer = 0;
    }
    state.overlay.classList.remove(
      "is-switching",
      "is-switching-prev",
      "is-switching-next",
      "is-preparing-switch"
    );
    if (!keepGhost) {
      clearS1pImageViewerSwitchGhost();
    }
  };
  const playS1pImageViewerSwitchAnimation = (direction) => {
    const state = s1pImageViewerState;
    if (!state.overlay || !state.isOpen) {
      return;
    }
    const normalizedDirection = Number(direction);
    if (!Number.isFinite(normalizedDirection) || normalizedDirection === 0) {
      clearS1pImageViewerSwitchAnimation();
      return;
    }
    const switchAnimationDurationMs = resolveS1pImageViewerAnimationDuration(
      S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS
    );
    if (switchAnimationDurationMs <= 0) {
      clearS1pImageViewerSwitchAnimation();
      return;
    }
    clearS1pImageViewerSwitchAnimation({ keepGhost: true });
    const directionClass =
      normalizedDirection > 0 ? "is-switching-next" : "is-switching-prev";
    state.switchAnimationFrameId = window.requestAnimationFrame(() => {
      const latestState = s1pImageViewerState;
      latestState.switchAnimationFrameId = 0;
      if (!latestState.overlay || !latestState.isOpen) {
        return;
      }
      latestState.overlay.classList.add("is-switching", directionClass);
      latestState.switchAnimationTimer = window.setTimeout(() => {
        const syncedState = s1pImageViewerState;
        syncedState.switchAnimationTimer = 0;
        if (!syncedState.overlay) {
          return;
        }
        clearS1pImageViewerSwitchAnimation();
      }, switchAnimationDurationMs + 40);
    });
  };
  const rememberS1pImageViewerPrefetchedSource = (sourceUrl) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return;
    }
    const state = s1pImageViewerState;
    if (state.prefetchedSources.has(normalizedSourceUrl)) {
      return;
    }
    state.prefetchedSources.add(normalizedSourceUrl);
    state.prefetchImagePool.push(normalizedSourceUrl);
    while (state.prefetchImagePool.length > 120) {
      const expiredSource = state.prefetchImagePool.shift();
      if (expiredSource) {
        state.prefetchedSources.delete(expiredSource);
      }
    }
  };
  const prefetchS1pImageViewerSource = (sourceUrl) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return;
    }
    const state = s1pImageViewerState;
    if (
      state.prefetchedSources.has(normalizedSourceUrl) ||
      state.prefetchingSources.has(normalizedSourceUrl)
    ) {
      return;
    }
    state.prefetchingSources.add(normalizedSourceUrl);
    const prefetchSessionId = state.prefetchSessionId;
    const preloadImage = new Image();
    if (state.prefetchInFlightImages instanceof Map) {
      state.prefetchInFlightImages.set(normalizedSourceUrl, preloadImage);
    }
    const finish = (shouldRemember) => {
      const latestState = s1pImageViewerState;
      if (latestState.prefetchSessionId !== prefetchSessionId) {
        return;
      }
      latestState.prefetchingSources.delete(normalizedSourceUrl);
      if (latestState.prefetchInFlightImages instanceof Map) {
        latestState.prefetchInFlightImages.delete(normalizedSourceUrl);
      }
      if (shouldRemember && latestState.isOpen) {
        rememberS1pImageViewerPrefetchedSource(normalizedSourceUrl);
      }
    };
    preloadImage.addEventListener("load", () => {
      finish(true);
    });
    preloadImage.addEventListener("error", () => {
      finish(false);
    });
    preloadImage.decoding = "async";
    preloadImage.src = normalizedSourceUrl;
  };
  const prefetchS1pImageViewerNeighborSources = (centerIndex) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || state.galleryItems.length <= 1) {
      return;
    }
    const parsedCenterIndex = Number.parseInt(String(centerIndex), 10);
    const normalizedCenterIndex = Number.isFinite(parsedCenterIndex)
      ? Math.min(state.galleryItems.length - 1, Math.max(0, parsedCenterIndex))
      : 0;
    [1, -1, 2, -2].forEach((offset) => {
      const nextIndex = normalizedCenterIndex + offset;
      if (nextIndex < 0 || nextIndex >= state.galleryItems.length) {
        return;
      }
      const sourceUrl = state.galleryItems[nextIndex];
      prefetchS1pImageViewerSource(sourceUrl);
    });
  };
  const isS1pImageViewerViewportHovered = () => {
    const state = s1pImageViewerState;
    if (!(state.viewport instanceof HTMLElement)) {
      return false;
    }
    try {
      return state.viewport.matches(":hover");
    } catch (error) {
      return false;
    }
  };
  const syncS1pImageViewerSwitchLoadingState = () => {
    const state = s1pImageViewerState;
    if (!state.overlay) {
      return;
    }
    const isSwitchLoading = isS1pImageViewerSwitchPending();
    state.overlay.classList.toggle("is-switch-loading", isSwitchLoading);
    if (state.switchLoadingText instanceof HTMLElement) {
      let loadingText = "加载中...";
      if (isSwitchLoading) {
        const totalCount = Math.max(1, state.galleryItems.length);
        const pendingIndex = Number.parseInt(String(state.pendingIndex), 10);
        const pendingRetryCount = Math.max(0, Number(state.pendingRetryCount) || 0);
        const isRawFallbackAttempt = state.pendingRawFallbackAttempt === true;
        if (
          totalCount > 1 &&
          Number.isFinite(pendingIndex) &&
          pendingIndex >= 0 &&
          pendingIndex < totalCount
        ) {
          loadingText =
            isRawFallbackAttempt
              ? `回退 ${pendingIndex + 1}/${totalCount}...`
              : pendingRetryCount > 0
              ? `重试${pendingRetryCount} ${pendingIndex + 1}/${totalCount}...`
              : `加载 ${pendingIndex + 1}/${totalCount}...`;
        }
      }
      state.switchLoadingText.textContent = loadingText;
    }
    if (state.switchCancelBtn instanceof HTMLButtonElement) {
      state.switchCancelBtn.disabled = !isSwitchLoading;
    }
  };
  const retryS1pImageViewerPendingSwitch = (reason = "error") => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !(state.image instanceof HTMLImageElement)) {
      return false;
    }
    if (!isS1pImageViewerSwitchPending()) {
      return false;
    }
    const currentRetryCount = Math.max(0, Number(state.pendingRetryCount) || 0);
    const hasRemainingRetry = currentRetryCount < S1P_IMAGE_VIEWER_SWITCH_RETRY_MAX;
    const shouldUseRawFallbackAttempt =
      !hasRemainingRetry && state.pendingRawFallbackTried !== true;
    if (!hasRemainingRetry && !shouldUseRawFallbackAttempt) {
      return false;
    }
    const pendingSourceUrl = normalizeS1pImageViewerSourceUrl(state.pendingSourceUrl);
    if (!pendingSourceUrl) {
      return false;
    }
    const nextRetryCount = hasRemainingRetry ? currentRetryCount + 1 : currentRetryCount;
    state.pendingRetryCount = nextRetryCount;
    state.pendingRawFallbackAttempt = shouldUseRawFallbackAttempt;
    if (shouldUseRawFallbackAttempt) {
      state.pendingRawFallbackTried = true;
    }
    state.hasPreparedSwitchTransform = false;
    state.pendingRequestStartedAt = Date.now();
    state.switchRequestId += 1;
    const retryRequestId = state.switchRequestId;
    clearS1pImageViewerSwitchRetryTimer();
    if (state.overlay) {
      state.overlay.classList.remove("is-preparing-switch");
    }
    const retryOrdinal = shouldUseRawFallbackAttempt ? currentRetryCount + 1 : nextRetryCount;
    const retryDelayMs = Math.min(
      1400,
      Math.max(
        100,
        Number(S1P_IMAGE_VIEWER_SWITCH_RETRY_BASE_DELAY_MS) *
          2 ** Math.max(0, retryOrdinal - 1)
      )
    );
    scheduleS1pImageViewerSwitchLoadTimeout(retryRequestId, pendingSourceUrl);
    state.switchRetryTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.switchRetryTimer = 0;
      if (
        !latestState.isOpen ||
        !(latestState.image instanceof HTMLImageElement) ||
        !isS1pImageViewerSwitchPending() ||
        latestState.switchRequestId !== retryRequestId ||
        normalizeS1pImageViewerSourceUrl(latestState.pendingSourceUrl) !== pendingSourceUrl
      ) {
        return;
      }
      requestS1pImageViewerSourceSwitch(pendingSourceUrl, retryRequestId, {
        retryCount: shouldUseRawFallbackAttempt ? 0 : nextRetryCount,
      });
    }, retryDelayMs);
    console.warn("S1 Plus: 图片加载失败，自动重试。", {
      reason,
      retry: retryOrdinal,
      maxRetry: S1P_IMAGE_VIEWER_SWITCH_RETRY_MAX,
      fallbackToRawUrl: shouldUseRawFallbackAttempt,
      source: pendingSourceUrl,
    });
    return true;
  };
  const resolveS1pImageViewerSwitchLoadTimeoutMs = (sourceUrl) => {
    const state = s1pImageViewerState;
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    let timeoutMs = Number(S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MS) || 0;
    if (timeoutMs <= 0) {
      timeoutMs = 6500;
    }
    const ewmaDuration = Number(state.switchLoadDurationEwmaMs || 0);
    if (ewmaDuration > 0) {
      const adaptiveTimeout = Math.round(
        ewmaDuration * S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_EWMA_FACTOR + 900
      );
      timeoutMs = Math.max(timeoutMs, adaptiveTimeout);
    }
    if (normalizedSourceUrl) {
      if (
        state.prefetchedSources.has(normalizedSourceUrl) ||
        state.prefetchingSources.has(normalizedSourceUrl)
      ) {
        timeoutMs = Math.round(timeoutMs * 0.86);
      }
      try {
        const targetUrl = new URL(normalizedSourceUrl, window.location.href);
        if (targetUrl.origin !== window.location.origin) {
          timeoutMs = Math.round(timeoutMs * 1.2);
        }
      } catch (error) {
        // ignore
      }
    }
    return Math.min(
      S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MAX_MS,
      Math.max(S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MIN_MS, timeoutMs)
    );
  };
  const scheduleS1pImageViewerSwitchLoadTimeout = (requestId, sourceUrl) => {
    clearS1pImageViewerSwitchLoadTimeout();
    const safeRequestId = Number(requestId) || 0;
    if (safeRequestId <= 0) {
      return;
    }
    const normalizedExpectedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    const timeoutMs = resolveS1pImageViewerSwitchLoadTimeoutMs(normalizedExpectedSourceUrl);
    s1pImageViewerState.switchLoadTimeoutTimer = window.setTimeout(() => {
      const state = s1pImageViewerState;
      state.switchLoadTimeoutTimer = 0;
      if (
        !state.isOpen ||
        !isS1pImageViewerSwitchPending() ||
        state.switchRequestId !== safeRequestId
      ) {
        return;
      }
      if (
        normalizedExpectedSourceUrl &&
        normalizeS1pImageViewerSourceUrl(state.pendingSourceUrl) !==
          normalizedExpectedSourceUrl
      ) {
        return;
      }
      if (retryS1pImageViewerPendingSwitch("timeout")) {
        return;
      }
      cancelS1pImageViewerPendingSwitch({ notify: true, reason: "timeout" });
    }, timeoutMs);
  };
  const showS1pImageViewerNavTemporarily = (
    durationMs = S1P_IMAGE_VIEWER_NAV_AUTO_HIDE_MS
  ) => {
    const state = s1pImageViewerState;
    if (!state.overlay || !state.isOpen || state.galleryItems.length <= 1) {
      return;
    }
    state.overlay.classList.add("is-nav-visible");
    clearS1pImageViewerNavHideTimer();
    const safeDuration = Math.max(
      120,
      Number(durationMs) || S1P_IMAGE_VIEWER_NAV_AUTO_HIDE_MS
    );
    state.navHideTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.navHideTimer = 0;
      if (!latestState.overlay || !latestState.isOpen || latestState.isDragging) {
        return;
      }
      if (isS1pImageViewerViewportHovered()) {
        latestState.overlay.classList.add("is-nav-visible");
        return;
      }
      latestState.overlay.classList.remove("is-nav-visible");
    }, safeDuration);
  };
  const hideS1pImageViewerNavSoon = (
    durationMs = S1P_IMAGE_VIEWER_NAV_LEAVE_HIDE_MS
  ) => {
    const state = s1pImageViewerState;
    if (!state.overlay || !state.isOpen || state.galleryItems.length <= 1) {
      return;
    }
    clearS1pImageViewerNavHideTimer();
    state.navHideTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.navHideTimer = 0;
      if (!latestState.overlay || !latestState.isOpen || latestState.isDragging) {
        return;
      }
      if (isS1pImageViewerViewportHovered()) {
        latestState.overlay.classList.add("is-nav-visible");
        return;
      }
      latestState.overlay.classList.remove("is-nav-visible");
    }, Math.max(80, Number(durationMs) || S1P_IMAGE_VIEWER_NAV_LEAVE_HIDE_MS));
  };
  const handleS1pImageViewerViewportMouseMove = () => {
    const state = s1pImageViewerState;
    if (!state.isOpen) {
      return;
    }
    const now = Date.now();
    if (now - state.lastNavMoveAt < S1P_IMAGE_VIEWER_NAV_MOVE_THROTTLE_MS) {
      return;
    }
    state.lastNavMoveAt = now;
    showS1pImageViewerNavTemporarily();
  };
  const handleS1pImageViewerViewportMouseLeave = () => {
    hideS1pImageViewerNavSoon();
  };
  const collectS1pImageViewerGalleryFromTarget = (targetImage) => {
    if (!(targetImage instanceof HTMLImageElement)) {
      return { items: [], initialIndex: 0 };
    }
    const root =
      targetImage.closest("td.t_f") ||
      targetImage.closest("div.t_fsz") ||
      targetImage.closest("table.plhin") ||
      document;
    const galleryItems = [];
    let initialIndex = -1;
    Array.from(root.querySelectorAll(S1P_IMAGE_VIEWER_IMAGE_SELECTOR)).forEach((img) => {
      const sourceUrl = resolveS1pImageViewerSourceUrl(img);
      if (!sourceUrl) {
        return;
      }
      galleryItems.push(sourceUrl);
      if (img === targetImage) {
        initialIndex = galleryItems.length - 1;
      }
    });
    const targetSourceUrl = resolveS1pImageViewerSourceUrl(targetImage);
    if (targetSourceUrl && initialIndex < 0) {
      galleryItems.push(targetSourceUrl);
      initialIndex = galleryItems.length - 1;
    }
    if (initialIndex < 0 || initialIndex >= galleryItems.length) {
      initialIndex = 0;
    }
    return { items: galleryItems, initialIndex };
  };
  const getS1pImageViewerViewportSize = () => {
    const state = s1pImageViewerState;
    if (!(state.viewport instanceof HTMLElement)) {
      return { width: 0, height: 0 };
    }
    const width = Number(state.viewport.clientWidth || 0);
    const height = Number(state.viewport.clientHeight || 0);
    if (width > 0 && height > 0) {
      return { width, height };
    }
    const viewportRect = state.viewport.getBoundingClientRect();
    return {
      width: Number(viewportRect.width || 0),
      height: Number(viewportRect.height || 0),
    };
  };
  const syncS1pImageViewerNavigationState = () => {
    const state = s1pImageViewerState;
    const count = state.galleryItems.length;
    const hasGallery = count > 1;
    const isSwitchLoading = isS1pImageViewerSwitchPending();
    const normalizedCurrentSourceUrl = normalizeS1pImageViewerSourceUrl(state.sourceUrl);
    if (state.overlay) {
      state.overlay.classList.toggle("has-gallery", hasGallery);
      if (!hasGallery) {
        state.overlay.classList.remove("is-nav-visible");
      }
    }
    syncS1pImageViewerSwitchLoadingState();
    if (!hasGallery) {
      clearS1pImageViewerNavHideTimer();
    }
    const safeCount = Math.max(1, count);
    let safeIndex = 0;
    if (count > 0) {
      safeIndex = Math.min(count - 1, Math.max(0, Number(state.currentIndex) || 0));
    }
    let displayIndex = safeIndex;
    const pendingIndex = Number.parseInt(String(state.pendingIndex), 10);
    if (
      isSwitchLoading &&
      Number.isFinite(pendingIndex) &&
      pendingIndex >= 0 &&
      pendingIndex < count
    ) {
      displayIndex = pendingIndex;
    }
    if (state.indexLabel) {
      if (!isSwitchLoading && count > 0 && !normalizedCurrentSourceUrl && state.currentIndex < 0) {
        state.indexLabel.textContent = `-/${safeCount}`;
      } else {
        state.indexLabel.textContent = `${displayIndex + 1}/${safeCount}`;
      }
    }
    const disablePrev = isSwitchLoading || count <= 1 || safeIndex <= 0;
    const disableNext = isSwitchLoading || count <= 1 || safeIndex >= count - 1;
    if (state.prevBtn) {
      state.prevBtn.disabled = disablePrev;
    }
    if (state.nextBtn) {
      state.nextBtn.disabled = disableNext;
    }
    syncS1pImageViewerDownloadButtonState();
  };
  const requestS1pImageViewerSourceSwitch = (
    sourceUrl,
    requestId,
    { retryCount = 0 } = {}
  ) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return;
    }
    const state = s1pImageViewerState;
    if (
      !state.isOpen ||
      !state.image ||
      state.switchRequestId !== requestId ||
      normalizeS1pImageViewerSourceUrl(state.pendingSourceUrl) !== normalizedSourceUrl
    ) {
      return;
    }
    if (state.overlay) {
      state.overlay.classList.remove("is-preparing-switch");
    }
    state.hasPreparedSwitchTransform = false;
    const requestSourceUrl = buildS1pImageViewerRetryRequestUrl(
      normalizedSourceUrl,
      retryCount
    );
    if (requestSourceUrl && state.image.src !== requestSourceUrl) {
      state.image.src = requestSourceUrl;
    }
  };
  const setS1pImageViewerActiveIndex = (
    nextIndex,
    { allowSameIndexReset = false } = {}
  ) => {
    const state = s1pImageViewerState;
    const count = state.galleryItems.length;
    if (count <= 0) {
      state.currentIndex = -1;
      state.sourceUrl = "";
      clearS1pImageViewerSwitchTimers();
      resetS1pImageViewerPendingSwitchState(state);
      syncS1pImageViewerNavigationState();
      syncS1pImageViewerDownloadButtonState();
      return false;
    }
    const parsedIndex = Number.parseInt(String(nextIndex), 10);
    const normalizedIndex = Number.isFinite(parsedIndex)
      ? Math.min(count - 1, Math.max(0, parsedIndex))
      : 0;
    const nextSourceUrl = normalizeS1pImageViewerSourceUrl(
      state.galleryItems[normalizedIndex]
    );
    if (!nextSourceUrl) {
      return false;
    }
    if (!state.image) {
      return false;
    }
    const normalizedCurrentSourceUrl = normalizeS1pImageViewerSourceUrl(state.sourceUrl);
    const comparableRenderedSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
      state.image.currentSrc || state.image.src
    );
    const comparableNextSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
      nextSourceUrl
    );
    const hasRenderedImage =
      state.image.complete === true && Number(state.image.naturalWidth || 0) > 0;
    const hasPendingSwitch = isS1pImageViewerSwitchPending();
    const normalizedPendingSourceUrl = normalizeS1pImageViewerSourceUrl(
      state.pendingSourceUrl
    );
    const isSameAsPending =
      hasPendingSwitch &&
      state.pendingIndex === normalizedIndex &&
      normalizedPendingSourceUrl === nextSourceUrl;
    const isSameAsCurrent =
      state.currentIndex === normalizedIndex &&
      normalizedCurrentSourceUrl === nextSourceUrl;
    if (!allowSameIndexReset && (isSameAsPending || isSameAsCurrent)) {
      return false;
    }
    if (hasPendingSwitch && isSameAsCurrent) {
      clearS1pImageViewerSwitchTimers();
      resetS1pImageViewerPendingSwitchState(state);
      state.switchRequestId += 1;
      if (state.overlay) {
        state.overlay.classList.remove("is-preparing-switch");
      }
      clearS1pImageViewerSwitchAnimation();
      if (
        normalizedCurrentSourceUrl &&
        state.image.src !== normalizedCurrentSourceUrl
      ) {
        state.image.src = normalizedCurrentSourceUrl;
      }
      syncS1pImageViewerNavigationState();
      syncS1pImageViewerDownloadButtonState();
      return true;
    }
    const canReuseRenderedSourceDirectly =
      hasRenderedImage &&
      Boolean(comparableRenderedSourceUrl) &&
      comparableRenderedSourceUrl === comparableNextSourceUrl &&
      state.currentIndex !== normalizedIndex;
    if (canReuseRenderedSourceDirectly) {
      clearS1pImageViewerSwitchTimers();
      state.currentIndex = normalizedIndex;
      state.sourceUrl = nextSourceUrl;
      resetS1pImageViewerPendingSwitchState(state);
      state.switchRequestId += 1;
      if (state.overlay) {
        state.overlay.classList.remove("is-preparing-switch");
      }
      clearS1pImageViewerSwitchAnimation();
      syncS1pImageViewerNavigationState();
      syncS1pImageViewerDownloadButtonState();
      prefetchS1pImageViewerNeighborSources(normalizedIndex);
      return true;
    }
    stopS1pImageViewerDragging();
    clearS1pImageViewerTransformButtonAnimation();
    clearS1pImageViewerSwitchRetryTimer();
    const previousSwitchBaseIndex = resolveS1pImageViewerSwitchBaseIndex();
    resetS1pImageViewerPendingSwitchState(state, { resetDirection: false });
    state.pendingIndex = normalizedIndex;
    state.pendingSourceUrl = nextSourceUrl;
    state.pendingRequestStartedAt = Date.now();
    state.pendingSwitchDirection = resolveS1pImageViewerSwitchDirection(
      previousSwitchBaseIndex,
      normalizedIndex
    );
    state.hasPreparedSwitchTransform = false;
    clearS1pImageViewerSwitchAnimation();
    state.switchRequestId += 1;
    const switchRequestId = state.switchRequestId;
    // 切换请求阶段不再挂旧图 ghost 层，避免不同尺寸图片叠影/残影。
    clearS1pImageViewerSwitchGhost();
    syncS1pImageViewerNavigationState();
    syncS1pImageViewerDownloadButtonState();
    prefetchS1pImageViewerNeighborSources(normalizedIndex);
    scheduleS1pImageViewerSwitchLoadTimeout(switchRequestId, nextSourceUrl);
    requestS1pImageViewerSourceSwitch(nextSourceUrl, switchRequestId);
    return true;
  };
  const stepS1pImageViewerActiveIndex = (delta) => {
    const state = s1pImageViewerState;
    if (state.galleryItems.length <= 1) {
      return false;
    }
    showS1pImageViewerNavTemporarily();
    const baseIndex = Math.max(0, resolveS1pImageViewerSwitchBaseIndex());
    return setS1pImageViewerActiveIndex(baseIndex + delta);
  };
  const applyS1pImageViewerTransform = () => {
    const state = s1pImageViewerState;
    if (!state.image) {
      return;
    }
    state.image.style.transform = `translate3d(${state.translateX}px, ${state.translateY}px, 0) scale(${state.scale})`;
    if (state.zoomLabel) {
      const zoomPercent = Math.round(state.scale * 100);
      if (zoomPercent !== state.lastZoomPercent) {
        state.lastZoomPercent = zoomPercent;
        state.zoomLabel.textContent = `${zoomPercent}%`;
      }
    }
  };
  const applyS1pImageViewerIdentityTransform = () => {
    const state = s1pImageViewerState;
    state.scale = 1;
    state.translateX = 0;
    state.translateY = 0;
    applyS1pImageViewerTransform();
  };
  const applyS1pImageViewerFitBySize = (
    naturalWidth,
    naturalHeight,
    { contain = false, allowUpscale = false, scaleRatio = 1 } = {}
  ) => {
    const state = s1pImageViewerState;
    if (!state.viewport) {
      return false;
    }
    clearS1pImageViewerTransformButtonAnimation();
    const width = Number(naturalWidth || 0);
    const height = Number(naturalHeight || 0);
    if (width <= 0 || height <= 0) {
      return false;
    }
    const viewportSize = getS1pImageViewerViewportSize();
    const viewportWidth = Math.max(1, Number(viewportSize.width || 0));
    const viewportHeight = Math.max(1, Number(viewportSize.height || 0));
    const widthScale = viewportWidth / width;
    const containScale = Math.min(viewportWidth / width, viewportHeight / height);
    let baseScale = widthScale;
    if (contain) {
      baseScale = containScale;
    } else {
      const safeScaleRatio = Math.min(
        1,
        Math.max(0.01, Number(scaleRatio) || 1)
      );
      baseScale *= safeScaleRatio;
    }
    if (!allowUpscale) {
      baseScale = Math.min(1, baseScale);
    }
    const targetScale = clampS1pImageViewerScale(baseScale);
    const fittedWidth = width * targetScale;
    const fittedHeight = height * targetScale;
    state.scale = targetScale;
    state.translateX = (viewportWidth - fittedWidth) / 2;
    state.translateY = contain
      ? (viewportHeight - fittedHeight) / 2
      : fittedHeight > viewportHeight
        ? 0
        : (viewportHeight - fittedHeight) / 2;
    applyS1pImageViewerTransform();
    return true;
  };
  const applyS1pImageViewerDefaultFitBySize = (naturalWidth, naturalHeight) => {
    const settings = getSettings();
    const defaultMode = settings.imageViewerDefaultMode;
    const shouldContain = defaultMode === "full";
    const shouldShowOriginalSize = defaultMode === "original";
    return applyS1pImageViewerFitBySize(naturalWidth, naturalHeight, {
      contain: shouldContain,
      allowUpscale: !shouldContain && !shouldShowOriginalSize,
      scaleRatio:
        shouldContain || shouldShowOriginalSize
          ? 1
          : normalizeS1pImageViewerDefaultZoomScalePercent(
              settings.imageViewerDefaultZoomScalePercent
            ) / 100,
    });
  };
  const applyS1pImageViewerDefaultTransform = () => {
    const state = s1pImageViewerState;
    if (!state.image || !state.viewport) {
      return;
    }
    const naturalWidth = Number(state.image.naturalWidth || 0);
    const naturalHeight = Number(state.image.naturalHeight || 0);
    if (applyS1pImageViewerDefaultFitBySize(naturalWidth, naturalHeight)) {
      return;
    }
    applyS1pImageViewerIdentityTransform();
  };
  const fitS1pImageViewerToViewport = () => {
    const state = s1pImageViewerState;
    if (!state.image || !state.viewport) {
      return false;
    }
    const naturalWidth = Number(state.image.naturalWidth || 0);
    const naturalHeight = Number(state.image.naturalHeight || 0);
    return applyS1pImageViewerFitBySize(naturalWidth, naturalHeight, {
      contain: false,
      allowUpscale: true,
      scaleRatio:
        normalizeS1pImageViewerDefaultZoomScalePercent(
          getSettings().imageViewerDefaultZoomScalePercent
        ) / 100,
    });
  };
  const fitS1pImageViewerContainToViewport = () => {
    const state = s1pImageViewerState;
    if (!state.image || !state.viewport) {
      return false;
    }
    const naturalWidth = Number(state.image.naturalWidth || 0);
    const naturalHeight = Number(state.image.naturalHeight || 0);
    return applyS1pImageViewerFitBySize(naturalWidth, naturalHeight, {
      contain: true,
      allowUpscale: false,
    });
  };
  const fitS1pImageViewerOriginalToViewport = () => {
    const state = s1pImageViewerState;
    if (!state.image || !state.viewport) {
      return false;
    }
    const naturalWidth = Number(state.image.naturalWidth || 0);
    const naturalHeight = Number(state.image.naturalHeight || 0);
    return applyS1pImageViewerFitBySize(naturalWidth, naturalHeight, {
      contain: false,
      allowUpscale: false,
      scaleRatio: 1,
    });
  };
  const applyS1pImageViewerZoomDisplayTransform = () => {
    if (fitS1pImageViewerToViewport()) {
      return;
    }
    applyS1pImageViewerIdentityTransform();
  };
  const handleS1pImageViewerMouseMove = (event) => {
    const state = s1pImageViewerState;
    if (!state.isDragging) {
      return;
    }
    if ((event.buttons & 1) !== 1) {
      stopS1pImageViewerDragging();
      return;
    }
    state.translateX = state.dragOriginX + (event.clientX - state.dragStartX);
    state.translateY = state.dragOriginY + (event.clientY - state.dragStartY);
    applyS1pImageViewerTransform();
  };
  const stopS1pImageViewerDragging = () => {
    const state = s1pImageViewerState;
    if (!state.isDragging) {
      return;
    }
    state.isDragging = false;
    if (state.overlay) {
      state.overlay.classList.remove("is-dragging");
    }
    window.removeEventListener("mousemove", handleS1pImageViewerMouseMove, true);
    window.removeEventListener("mouseup", stopS1pImageViewerDragging, true);
    window.removeEventListener("blur", stopS1pImageViewerDragging, true);
  };
  const handleS1pImageViewerKeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeS1pImageViewer();
      blurFocusAfterEscClose(S1P_IMAGE_VIEWER_CLOSE_OVERLAY_DELAY_MS);
      return;
    }
    if (event.key === "ArrowLeft") {
      if (isS1pImageViewerSwitchPending()) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      stepS1pImageViewerActiveIndex(-1);
      return;
    }
    if (event.key === "ArrowRight") {
      if (isS1pImageViewerSwitchPending()) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      stepS1pImageViewerActiveIndex(1);
    }
  };
  const closeS1pImageViewer = () => {
    const state = s1pImageViewerState;
    stopS1pImageViewerDragging();
    clearS1pImageViewerTransformButtonAnimation();
    stopS1pImageViewerToolbarContinuousActions();
    hideS1pGenericDisplayPopoverImmediately();
    requestS1pImageViewerSaveAbort();
    cancelS1pImageViewerPrefetchRequests();
    if (!state.overlay || !state.isOpen) {
      return;
    }
    clearS1pImageViewerOpenTransitionState();
    clearS1pImageViewerCloseTransitionState();
    clearS1pImageViewerSwitchRetryTimer();
    const closeOverlayDelayMs = resolveS1pImageViewerAnimationDuration(
      S1P_IMAGE_VIEWER_CLOSE_OVERLAY_DELAY_MS
    );
    const closeAnimationDurationMs = resolveS1pImageViewerAnimationDuration(
      S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS
    );
    state.overlay.classList.remove("is-panel-open");
    clearS1pImageViewerSwitchTimers();
    clearS1pImageViewerSwitchAnimation();
    restoreFocusAfterS1pImageViewerClose();
    state.overlay.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", handleS1pImageViewerKeydown, true);
    state.isOpen = false;
    state.isClosing = true;
    resetS1pImageViewerPendingSwitchState(state);
    state.switchRequestId += 1;
    state.lastNavMoveAt = 0;
    clearS1pImageViewerNavHideTimer();
    const handleCloseTransitionEnd = (event) => {
      const latestState = s1pImageViewerState;
      if (
        !canContinueS1pImageViewerClosing() ||
        event.target !== latestState.overlay ||
        event.propertyName !== "opacity"
      ) {
        return;
      }
      finalizeS1pImageViewerCloseState();
    };
    state.closeTransitionTarget = state.overlay;
    state.closeTransitionEndHandler = handleCloseTransitionEnd;
    state.overlay.addEventListener("transitionend", handleCloseTransitionEnd);
    state.closeOverlayTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.closeOverlayTimer = 0;
      if (!canContinueS1pImageViewerClosing()) {
        return;
      }
      latestState.overlay.classList.remove(S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS);
      latestState.overlay.classList.remove("is-overlay-open");
      if (closeAnimationDurationMs <= 0) {
        finalizeS1pImageViewerCloseState();
      }
    }, closeOverlayDelayMs);
    state.closeAnimationTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.closeAnimationTimer = 0;
      if (!canContinueS1pImageViewerClosing()) {
        return;
      }
      finalizeS1pImageViewerCloseState();
    }, closeOverlayDelayMs + Math.max(80, closeAnimationDurationMs) + 120);
  };
  const openS1pImageInNewTab = () => {
    const sourceUrl = String(s1pImageViewerState.sourceUrl || "");
    if (!sourceUrl) {
      return;
    }
    try {
      GM_openInTab(sourceUrl, { active: true });
    } catch (error) {
      window.open(sourceUrl, "_blank", "noopener,noreferrer");
    }
  };
  const triggerS1pImageViewerBlobDownload = (blob, fileName) => {
    if (!(blob instanceof Blob) || blob.size <= 0) {
      return false;
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 3000);
    return true;
  };
  const sanitizeS1pImageViewerDownloadFileName = (fileName) => {
    const safeName = String(fileName || "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "");
    return safeName;
  };
  const resolveS1pImageViewerDownloadFileName = (sourceUrl) => {
    const fallbackName = `s1plus-image-${new Date()
        .toISOString()
        .replace(/[^0-9]/g, "")
        .slice(0, 14)}.jpg`;
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return fallbackName;
    }
    try {
      const parsedUrl = new URL(normalizedSourceUrl, window.location.href);
      const queryFilenameKeys = ["filename", "file", "name", "attname"];
      for (const key of queryFilenameKeys) {
        const queryFileName = sanitizeS1pImageViewerDownloadFileName(
          parsedUrl.searchParams.get(key)
        );
        if (queryFileName) {
          return queryFileName;
        }
      }
      const rawFileName = parsedUrl.pathname.split("/").pop() || "";
      let decodedFileName = rawFileName;
      try {
        decodedFileName = decodeURIComponent(rawFileName);
      } catch (error) {
        decodedFileName = rawFileName;
      }
      const safeFileName = sanitizeS1pImageViewerDownloadFileName(decodedFileName);
      if (safeFileName) {
        return safeFileName;
      }
    } catch (error) {
      return fallbackName;
    }
    return fallbackName;
  };
  const resolveS1pHostConnectPermission = (host) => {
    const normalizedHost = String(host || "")
      .trim()
      .toLowerCase();
    if (!normalizedHost) {
      return { known: false, allowed: false };
    }
    const hasScriptConnects =
      typeof GM_info !== "undefined" &&
      GM_info &&
      GM_info.script &&
      Array.isArray(GM_info.script.connects);
    if (!hasScriptConnects) {
      return { known: false, allowed: false };
    }
    const connects = GM_info.script.connects;
    if (connects.length === 0) {
      return { known: false, allowed: false };
    }
    const allowed = connects.some((rule) => {
      const normalizedRule = String(rule || "")
        .trim()
        .toLowerCase();
      if (!normalizedRule) {
        return false;
      }
      if (normalizedRule === "*" || normalizedRule === "<all_urls>") {
        return true;
      }
      if (normalizedRule === normalizedHost) {
        return true;
      }
      if (normalizedRule.startsWith("*.")) {
        const suffix = normalizedRule.slice(2);
        return normalizedHost === suffix || normalizedHost.endsWith(`.${suffix}`);
      }
      return false;
    });
    return { known: true, allowed };
  };
  const buildS1pImageDownloadRequestHeaders = () => {
    const headers = {};
    const referrer = String(window.location.href || "").trim();
    const origin = String(window.location.origin || "").trim();
    if (referrer) {
      headers.Referer = referrer;
    }
    if (origin) {
      headers.Origin = origin;
    }
    return headers;
  };
  const resolveS1pDownloadErrorMessage = (errorLike, fallbackMessage = "下载失败") => {
    if (!errorLike) {
      return fallbackMessage;
    }
    if (errorLike instanceof Error) {
      return String(errorLike.message || fallbackMessage);
    }
    if (typeof errorLike === "string") {
      return errorLike;
    }
    if (typeof errorLike === "object") {
      const code = String(errorLike.error || errorLike.code || "").trim();
      const details = String(errorLike.details || errorLike.message || "").trim();
      if (code && details && details !== code) {
        return `${code}: ${details}`;
      }
      if (code) {
        return code;
      }
      if (details) {
        return details;
      }
    }
    return fallbackMessage;
  };
  const createS1pImageDownloadResult = (success, errorMessage = "") => {
    return {
      success: success === true,
      errorMessage: String(errorMessage || ""),
    };
  };
  const isRetryableS1pImageDownloadErrorMessage = (errorMessage) => {
    const normalizedMessage = String(errorMessage || "").trim().toLowerCase();
    if (!normalizedMessage) {
      return false;
    }
    if (normalizedMessage === "已取消" || /abort|aborted|已取消/.test(normalizedMessage)) {
      return false;
    }
    return (
      /err_http2_protocol_error/.test(normalizedMessage) ||
      /err_connection_closed|err_network_changed|err_internet_disconnected/.test(
        normalizedMessage
      ) ||
      /failed to fetch|network request failed|网络请求失败/.test(normalizedMessage) ||
      /timeout|timed out|请求超时|下载超时/.test(normalizedMessage) ||
      /http\s*(5\d{2}|429)\b/.test(normalizedMessage)
    );
  };
  const downloadS1pImageByUrlWithRetry = async (
    sourceUrl,
    {
      fileName = "",
      timeoutMs = 20000,
      abortSignal = null,
      maxRetries = S1P_IMAGE_DOWNLOAD_RETRY_MAX,
      retryBaseDelayMs = S1P_IMAGE_DOWNLOAD_RETRY_BASE_DELAY_MS,
      onRetryAttempt = null,
    } = {}
  ) => {
    const safeMaxRetries = Math.max(0, Number.parseInt(String(maxRetries), 10) || 0);
    const maxAttempts = safeMaxRetries + 1;
    let lastResult = createS1pImageDownloadResult(false, "下载失败");
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (abortSignal && abortSignal.aborted) {
        return createS1pImageDownloadResult(false, "已取消");
      }
      lastResult = await downloadS1pImageByUrl(sourceUrl, {
        fileName,
        timeoutMs,
        abortSignal,
      });
      if (lastResult.success) {
        return lastResult;
      }
      const errorMessage = String(lastResult.errorMessage || "");
      if (errorMessage.trim() === "已取消") {
        return lastResult;
      }
      const hasNextAttempt = attempt < maxAttempts;
      if (!hasNextAttempt || !isRetryableS1pImageDownloadErrorMessage(errorMessage)) {
        return lastResult;
      }
      const nextAttempt = attempt + 1;
      if (typeof onRetryAttempt === "function") {
        try {
          onRetryAttempt({
            nextAttempt,
            maxAttempts,
            lastErrorMessage: errorMessage,
          });
        } catch (error) {
          // ignore
        }
      }
      const retryDelayMs = Math.min(
        2000,
        Math.max(
          120,
          Number(retryBaseDelayMs || S1P_IMAGE_DOWNLOAD_RETRY_BASE_DELAY_MS) *
            2 ** Math.max(0, attempt - 1)
        )
      );
      await sleep(retryDelayMs);
    }
    return lastResult;
  };
  const downloadS1pImageByUrl = async (
    sourceUrl,
    { fileName = "", timeoutMs = 20000, abortSignal = null } = {}
  ) => {
    const createAbortError = () => {
      const abortError = new Error("已取消");
      abortError.name = "AbortError";
      return abortError;
    };
    const isAbortError = (errorLike) => {
      if (!errorLike) {
        return false;
      }
      const errorName = String(errorLike.name || "").trim();
      const errorMessage = resolveS1pDownloadErrorMessage(errorLike, "").trim();
      return (
        errorName === "AbortError" ||
        errorMessage === "已取消" ||
        /abort|aborted|已取消/i.test(errorMessage)
      );
    };
    const bindAbortSignal = (onAbort) => {
      if (
        !abortSignal ||
        typeof abortSignal.addEventListener !== "function" ||
        typeof onAbort !== "function"
      ) {
        return () => {};
      }
      abortSignal.addEventListener("abort", onAbort, { once: true });
      return () => {
        try {
          abortSignal.removeEventListener("abort", onAbort);
        } catch (error) {
          // ignore
        }
      };
    };
    if (abortSignal && abortSignal.aborted) {
      return createS1pImageDownloadResult(false, "已取消");
    }
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return createS1pImageDownloadResult(false, "图片地址无效");
    }
    const resolvedFileName =
      sanitizeS1pImageViewerDownloadFileName(fileName) ||
      resolveS1pImageViewerDownloadFileName(normalizedSourceUrl);
    const targetHost = (() => {
      try {
        return new URL(normalizedSourceUrl, window.location.href).hostname || "";
      } catch (error) {
        return "";
      }
    })();
    const requestHeaders = buildS1pImageDownloadRequestHeaders();
    let gmDownloadErrorMessage = "";

    const hasLegacyGMDownload = typeof GM_download === "function";
    const hasPromiseGMDownload =
      typeof GM === "object" && GM && typeof GM.download === "function";
    const connectPermission = resolveS1pHostConnectPermission(targetHost);
    let preflightPermissionErrorMessage = "";

    if (connectPermission.known && !connectPermission.allowed) {
      preflightPermissionErrorMessage = `Tampermonkey 未授权连接 ${targetHost || "目标域名"}（@connect）`;
      console.warn(
        "S1 Plus: 图片保存被 @connect 策略拦截。",
        normalizedSourceUrl,
        preflightPermissionErrorMessage,
        "继续尝试运行时下载与回退方案。"
      );
    }

    if (hasLegacyGMDownload || hasPromiseGMDownload) {
      try {
        const downloadOptions = {
          url: normalizedSourceUrl,
          name: resolvedFileName,
          saveAs: false,
          headers: requestHeaders,
        };
        if (hasLegacyGMDownload) {
          await new Promise((resolve, reject) => {
            let settled = false;
            let downloadRequest = null;
            let unbindAbortSignal = () => {};
            const resolveOnce = () => {
              if (settled) {
                return;
              }
              settled = true;
              unbindAbortSignal();
              resolve(true);
            };
            const rejectOnce = (error) => {
              if (settled) {
                return;
              }
              settled = true;
              unbindAbortSignal();
              reject(
                error instanceof Error
                  ? error
                  : new Error(resolveS1pDownloadErrorMessage(error))
              );
            };
            const handleAbort = () => {
              if (downloadRequest && typeof downloadRequest.abort === "function") {
                try {
                  downloadRequest.abort();
                } catch (error) {
                  // ignore
                }
              }
              rejectOnce(createAbortError());
            };
            if (abortSignal && abortSignal.aborted) {
              rejectOnce(createAbortError());
              return;
            }
            unbindAbortSignal = bindAbortSignal(handleAbort);
            try {
              downloadRequest = GM_download({
                ...downloadOptions,
                onload: resolveOnce,
                ontimeout: () => rejectOnce(new Error("下载超时")),
                onerror: (error) => rejectOnce(error),
              });
            } catch (error) {
              rejectOnce(error);
            }
          });
        } else {
          await GM.download(downloadOptions);
        }
        if (abortSignal && abortSignal.aborted) {
          return createS1pImageDownloadResult(false, "已取消");
        }
        return createS1pImageDownloadResult(true);
      } catch (downloadError) {
        if (isAbortError(downloadError) || (abortSignal && abortSignal.aborted)) {
          return createS1pImageDownloadResult(false, "已取消");
        }
        gmDownloadErrorMessage = resolveS1pDownloadErrorMessage(downloadError);
        console.warn(
          "S1 Plus: GM_download 失败，尝试回退方案。",
          normalizedSourceUrl,
          gmDownloadErrorMessage,
          downloadError
        );
      }
    }
    if (abortSignal && abortSignal.aborted) {
      return createS1pImageDownloadResult(false, "已取消");
    }

    try {
      const response = await new Promise((resolve, reject) => {
        let settled = false;
        let requestHandle = null;
        let unbindAbortSignal = () => {};
        const resolveOnce = (value) => {
          if (settled) {
            return;
          }
          settled = true;
          unbindAbortSignal();
          resolve(value);
        };
        const rejectOnce = (error) => {
          if (settled) {
            return;
          }
          settled = true;
          unbindAbortSignal();
          reject(error);
        };
        const handleAbort = () => {
          if (requestHandle && typeof requestHandle.abort === "function") {
            try {
              requestHandle.abort();
            } catch (error) {
              // ignore
            }
          }
          rejectOnce(createAbortError());
        };
        if (abortSignal && abortSignal.aborted) {
          rejectOnce(createAbortError());
          return;
        }
        unbindAbortSignal = bindAbortSignal(handleAbort);
        const requestOptions = {
          method: "GET",
          url: normalizedSourceUrl,
          responseType: "blob",
          timeout: Math.max(2000, Number(timeoutMs) || 20000),
          headers: requestHeaders,
          anonymous: false,
          onload: (rawResponse) => resolveOnce(rawResponse),
          ontimeout: () => rejectOnce(new Error("请求超时")),
          onerror: (errorDetails) =>
            rejectOnce(
              new Error(
                `网络请求失败（${resolveS1pDownloadErrorMessage(errorDetails, "未知错误")}）`
              )
            ),
        };
        const cookieText = String(document.cookie || "").trim();
        if (cookieText) {
          requestOptions.cookie = cookieText;
        }
        requestHandle = GM_xmlhttpRequest({
          ...requestOptions,
        });
      });
      const statusCode = Number(response.status || 0);
      const responsePayload = response.response;
      if (statusCode !== 0 && (statusCode < 200 || statusCode >= 300)) {
        throw new Error(`HTTP ${statusCode}`);
      }
      let imageBlob = null;
      if (responsePayload instanceof Blob) {
        imageBlob = responsePayload;
      } else if (responsePayload instanceof ArrayBuffer) {
        imageBlob = new Blob([responsePayload]);
      } else if (ArrayBuffer.isView(responsePayload)) {
        imageBlob = new Blob([
          new Uint8Array(
            responsePayload.buffer,
            responsePayload.byteOffset,
            responsePayload.byteLength
          ),
        ]);
      }
      if (!(imageBlob instanceof Blob) || imageBlob.size <= 0) {
        throw new Error("图片响应格式不受支持");
      }
      if (triggerS1pImageViewerBlobDownload(imageBlob, resolvedFileName)) {
        return createS1pImageDownloadResult(true);
      }
      return createS1pImageDownloadResult(false, "浏览器触发下载失败");
    } catch (gmRequestError) {
      if (isAbortError(gmRequestError) || (abortSignal && abortSignal.aborted)) {
        return createS1pImageDownloadResult(false, "已取消");
      }
      try {
        const fetchAbortController =
          typeof AbortController === "function" ? new AbortController() : null;
        const unbindFetchAbortSignal = bindAbortSignal(() => {
          if (fetchAbortController) {
            fetchAbortController.abort();
          }
        });
        let fetchResponse = null;
        try {
          fetchResponse = await fetch(normalizedSourceUrl, {
            method: "GET",
            credentials: "include",
            mode: "cors",
            signal: fetchAbortController ? fetchAbortController.signal : undefined,
          });
        } finally {
          unbindFetchAbortSignal();
        }
        if (!fetchResponse.ok) {
          throw new Error(`HTTP ${fetchResponse.status}`);
        }
        const imageBlob = await fetchResponse.blob();
        if (triggerS1pImageViewerBlobDownload(imageBlob, resolvedFileName)) {
          return createS1pImageDownloadResult(true);
        }
        return createS1pImageDownloadResult(false, "浏览器触发下载失败");
      } catch (fetchError) {
        if (isAbortError(fetchError) || (abortSignal && abortSignal.aborted)) {
          return createS1pImageDownloadResult(false, "已取消");
        }
        const gmRequestErrorMessage = resolveS1pDownloadErrorMessage(gmRequestError);
        const fetchErrorMessage = resolveS1pDownloadErrorMessage(fetchError);
        const errorFragments = [
          preflightPermissionErrorMessage
            ? `${preflightPermissionErrorMessage}（请更新本地加载器并重新授予权限）`
            : "",
          gmDownloadErrorMessage,
          gmRequestErrorMessage,
          fetchErrorMessage,
        ].filter(Boolean);
        const combinedErrorMessage = errorFragments.join("；");
        console.warn(
          "S1 Plus: 图片保存失败。",
          normalizedSourceUrl,
          combinedErrorMessage,
          gmRequestError,
          fetchError
        );
        return createS1pImageDownloadResult(
          false,
          combinedErrorMessage || "网络请求失败"
        );
      }
    }
  };
  const buildS1pImageViewerBatchDownloadFileName = (sourceUrl, index, totalCount) => {
    const baseFileName = resolveS1pImageViewerDownloadFileName(sourceUrl);
    const safeIndex = Math.max(1, Number(index) || 1);
    const safeTotalCount = Math.max(1, Number(totalCount) || 1);
    const padLength = Math.max(2, String(safeTotalCount).length);
    const indexPrefix = String(safeIndex).padStart(padLength, "0");
    return `${indexPrefix}-${baseFileName}`;
  };
  const syncS1pImageViewerBatchSaveStatusBar = ({
    visible = false,
    message = "",
    showCancel = false,
  } = {}) => {
    const state = s1pImageViewerState;
    if (
      !(state.saveStatusOverlay instanceof HTMLElement) ||
      !(state.saveStatusText instanceof HTMLElement) ||
      !(state.saveCancelBtn instanceof HTMLButtonElement)
    ) {
      return;
    }
    if (!visible) {
      state.saveStatusOverlay.classList.remove("is-visible");
      state.saveStatusText.textContent = "";
      state.saveCancelBtn.classList.remove("is-visible");
      state.saveCancelBtn.disabled = false;
      return;
    }
    state.saveStatusOverlay.classList.add("is-visible");
    state.saveStatusText.textContent = String(message || "");
    state.saveCancelBtn.classList.toggle("is-visible", showCancel);
    state.saveCancelBtn.disabled = !showCancel;
  };
  const isS1pImageViewerSaveTaskRunning = () => {
    const state = s1pImageViewerState;
    return state.isSingleSaving === true || state.isBatchSaving === true;
  };
  const requestS1pImageViewerSaveAbort = () => {
    const state = s1pImageViewerState;
    if (!isS1pImageViewerSaveTaskRunning() || state.saveAbortRequested) {
      return false;
    }
    state.saveAbortRequested = true;
    syncS1pImageViewerBatchSaveStatusBar({
      visible: true,
      message: "正在取消保存...",
      showCancel: false,
    });
    const abortController = state.activeSaveAbortController;
    if (
      abortController &&
      typeof abortController === "object" &&
      typeof abortController.abort === "function"
    ) {
      try {
        abortController.abort();
      } catch (error) {
        // ignore
      }
    }
    return true;
  };
  const syncS1pImageViewerDownloadButtonState = () => {
    const state = s1pImageViewerState;
    const hasSourceUrl = Boolean(String(state.sourceUrl || "").trim());
    const isSwitchLoading = isS1pImageViewerSwitchPending();
    if (state.saveBtn) {
      state.saveBtn.disabled =
        !hasSourceUrl || state.isBatchSaving || state.isSingleSaving || isSwitchLoading;
      state.saveBtn.textContent = state.isSingleSaving ? "正在保存..." : "保存图片";
    }
    if (state.saveAllBtn) {
      const shouldShowSaveAllBtn = state.galleryItems.length > 1;
      state.saveAllBtn.style.display = shouldShowSaveAllBtn ? "" : "none";
      state.saveAllBtn.disabled =
        !shouldShowSaveAllBtn ||
        state.isBatchSaving ||
        state.isSingleSaving ||
        isSwitchLoading;
      state.saveAllBtn.textContent = state.isBatchSaving
        ? "正在保存..."
        : "保存全部图片";
    }
    if (state.openBtn) {
      state.openBtn.disabled = !hasSourceUrl || isSwitchLoading;
    }
    if (!isS1pImageViewerSaveTaskRunning()) {
      syncS1pImageViewerBatchSaveStatusBar({ visible: false });
    }
  };
  const saveS1pImageToLocal = async () => {
    const state = s1pImageViewerState;
    if (state.isSingleSaving || state.isBatchSaving) {
      showMessage("正在保存图片，请稍候...", null);
      return false;
    }
    const sourceUrl = String(state.sourceUrl || "");
    if (!sourceUrl) {
      showMessage("当前没有可保存的图片。", false);
      return false;
    }
    state.isSingleSaving = true;
    state.saveAbortRequested = false;
    const taskAbortController =
      typeof AbortController === "function" ? new AbortController() : null;
    state.activeSaveAbortController = taskAbortController;
    syncS1pImageViewerDownloadButtonState();
    syncS1pImageViewerBatchSaveStatusBar({
      visible: true,
      message: "正在保存图片...",
      showCancel: true,
    });
    let result = null;
    let wasAbortRequested = false;
    try {
      result = await downloadS1pImageByUrlWithRetry(sourceUrl, {
        abortSignal: taskAbortController ? taskAbortController.signal : null,
        onRetryAttempt: ({ nextAttempt, maxAttempts }) => {
          syncS1pImageViewerBatchSaveStatusBar({
            visible: true,
            message: `网络不稳，重试 ${nextAttempt}/${maxAttempts}...`,
            showCancel: true,
          });
        },
      });
    } finally {
      wasAbortRequested =
        state.saveAbortRequested === true ||
        Boolean(taskAbortController && taskAbortController.signal.aborted);
      state.isSingleSaving = false;
      state.saveAbortRequested = false;
      state.activeSaveAbortController = null;
      syncS1pImageViewerBatchSaveStatusBar({ visible: false });
      syncS1pImageViewerDownloadButtonState();
    }
    if (wasAbortRequested) {
      if (result && result.success) {
        showMessage("已取消：当前图片可能已提交保存。", null);
        return true;
      }
      showMessage("已取消保存。", null);
      return false;
    }
    if (!result.success) {
      console.warn("S1 Plus: 单图保存失败。", {
        sourceUrl,
        error: String(result.errorMessage || ""),
      });
      showMessage("保存失败。", false);
      return false;
    }
    showMessage("图片已开始保存。", true);
    return true;
  };
  const saveAllS1pImagesToLocal = async () => {
    const state = s1pImageViewerState;
    if (state.isBatchSaving || state.isSingleSaving) {
      showMessage("正在保存图片，请稍候...", null);
      return false;
    }
    const imageUrls = Array.isArray(state.galleryItems)
      ? state.galleryItems.filter((url) => normalizeS1pImageViewerSourceUrl(url))
      : [];
    if (imageUrls.length <= 1) {
      showMessage("当前没有多图可批量保存。", false);
      return false;
    }

    state.isBatchSaving = true;
    state.saveAbortRequested = false;
    const taskAbortController =
      typeof AbortController === "function" ? new AbortController() : null;
    state.activeSaveAbortController = taskAbortController;
    syncS1pImageViewerDownloadButtonState();
    const total = imageUrls.length;
    let successCount = 0;
    let firstFailureMessage = "";
    let stopReason = "";
    try {
      for (let index = 0; index < total; index += 1) {
        if (!state.isOpen) {
          stopReason = "viewer_closed";
          break;
        }
        if (state.saveAbortRequested) {
          stopReason = "user_cancel";
          break;
        }
        syncS1pImageViewerBatchSaveStatusBar({
          visible: true,
          message: `正在保存第 ${index + 1}/${total} 张图片...`,
          showCancel: true,
        });
        const imageUrl = imageUrls[index];
        const fileName = buildS1pImageViewerBatchDownloadFileName(
          imageUrl,
          index + 1,
          total
        );
        // 逐张下载，减少浏览器对并发下载的拦截概率。
        const result = await downloadS1pImageByUrlWithRetry(imageUrl, {
          fileName,
          abortSignal: taskAbortController ? taskAbortController.signal : null,
          onRetryAttempt: ({ nextAttempt, maxAttempts }) => {
            syncS1pImageViewerBatchSaveStatusBar({
              visible: true,
              message: `第 ${index + 1}/${total} 张重试 ${nextAttempt}/${maxAttempts}...`,
              showCancel: true,
            });
          },
        });
        const wasCanceledDuringCurrentItem =
          String(result.errorMessage || "").trim() === "已取消";
        if (result.success) {
          successCount += 1;
        }
        if (state.saveAbortRequested || wasCanceledDuringCurrentItem) {
          stopReason = "user_cancel";
          break;
        }
        if (!result.success && !firstFailureMessage) {
          firstFailureMessage = String(result.errorMessage || "");
        }
        if (!result.success) {
          console.warn("S1 Plus: 批量保存失败项。", {
            imageUrl,
            error: String(result.errorMessage || ""),
          });
        }
        await sleep(180);
      }
    } finally {
      state.isBatchSaving = false;
      state.saveAbortRequested = false;
      state.activeSaveAbortController = null;
      syncS1pImageViewerBatchSaveStatusBar({ visible: false });
      syncS1pImageViewerDownloadButtonState();
    }

    if (stopReason === "user_cancel") {
      if (successCount > 0) {
        showMessage(`已取消：${successCount}/${total} 张图片已提交保存。`, false);
        return true;
      }
      showMessage("已取消批量保存。", null);
      return false;
    }
    if (stopReason === "viewer_closed") {
      if (successCount > 0) {
        showMessage(`已停止：查看器关闭前已提交 ${successCount}/${total} 张图片。`, null);
        return true;
      }
      showMessage("图片查看器已关闭，批量保存已停止。", null);
      return false;
    }
    if (successCount === total) {
      showMessage(
        `批量保存已提交：${successCount} 张图片（请在浏览器下载列表查看进度）。`,
        true
      );
      return true;
    }
    if (successCount > 0) {
      if (firstFailureMessage) {
        console.warn("S1 Plus: 批量保存部分失败。", {
          successCount,
          total,
          firstError: firstFailureMessage,
        });
      }
      showMessage(
        `批量保存部分成功：${successCount}/${total} 张图片已提交，其余失败。`,
        false
      );
      return true;
    }
    console.warn("S1 Plus: 批量保存全部失败。", {
      total,
      firstError: firstFailureMessage,
    });
    showMessage("保存失败。", false);
    return false;
  };
  const handleS1pImageViewerMouseDown = (event) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || event.button !== 0) {
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest(
        ".s1p-image-viewer__nav-btn, .s1p-image-viewer__switch-loading"
      )
    ) {
      return;
    }
    showS1pImageViewerNavTemporarily();
    clearS1pImageViewerTransformButtonAnimation();
    event.preventDefault();
    state.isDragging = true;
    state.dragStartX = event.clientX;
    state.dragStartY = event.clientY;
    state.dragOriginX = state.translateX;
    state.dragOriginY = state.translateY;
    if (state.overlay) {
      state.overlay.classList.add("is-dragging");
    }
    window.addEventListener("mousemove", handleS1pImageViewerMouseMove, true);
    window.addEventListener("mouseup", stopS1pImageViewerDragging, true);
    window.addEventListener("blur", stopS1pImageViewerDragging, true);
  };
  const handleS1pImageViewerWheel = (event) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return;
    }
    showS1pImageViewerNavTemporarily();
    if (state.isDragging) {
      stopS1pImageViewerDragging();
    }
    clearS1pImageViewerTransformButtonAnimation();
    event.preventDefault();
    const deltaY = Number(event.deltaY || 0);
    if (deltaY === 0) {
      return;
    }
    const wheelMode = normalizeS1pImageViewerWheelMode(
      getSettings().imageViewerWheelMode
    );
    const wheelDeltaUnits = resolveS1pImageViewerWheelDeltaUnits(event);
    if (wheelDeltaUnits === 0) {
      return;
    }
    if (wheelMode === S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL) {
      scrollS1pImageViewerByWheelDelta(wheelDeltaUnits, {
        stepRatio: resolveS1pImageViewerWheelScrollStepRatio(),
      });
      return;
    }
    zoomS1pImageViewerByWheelDelta(wheelDeltaUnits, {
      stepRatio: resolveS1pImageViewerWheelZoomStepRatio(),
    });
  };
  const resolveS1pImageViewerWheelDeltaUnits = (event) => {
    const rawDeltaY = Number(event?.deltaY || 0);
    if (!Number.isFinite(rawDeltaY) || rawDeltaY === 0) {
      return 0;
    }
    let pixelDeltaY = rawDeltaY;
    const deltaMode = Number(event?.deltaMode || 0);
    if (deltaMode === 1) {
      pixelDeltaY *= 16;
    } else if (deltaMode === 2) {
      const viewportSize = getS1pImageViewerViewportSize();
      pixelDeltaY *= Math.max(
        1,
        Number(viewportSize.height || window.innerHeight || 1)
      );
    }
    if (!Number.isFinite(pixelDeltaY) || pixelDeltaY === 0) {
      return 0;
    }
    const rawUnits = pixelDeltaY / S1P_IMAGE_VIEWER_WHEEL_DELTA_REFERENCE_PX;
    if (!Number.isFinite(rawUnits) || rawUnits === 0) {
      return 0;
    }
    const units = Math.min(
      S1P_IMAGE_VIEWER_WHEEL_DELTA_MAX_UNITS,
      Math.abs(rawUnits)
    );
    return rawUnits < 0 ? -units : units;
  };
  const resolveS1pImageViewerWheelZoomStepRatio = () => {
    const settings = getSettings();
    return (
      normalizeBoundedIntegerValue(
        settings.imageViewerWheelZoomStepPercent,
        S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
        S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
        S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT
      ) / 100
    );
  };
  const resolveS1pImageViewerWheelScrollStepRatio = () => {
    const settings = getSettings();
    return (
      normalizeBoundedIntegerValue(
        settings.imageViewerWheelScrollStepPercent,
        S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
        S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
        S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT
      ) / 100
    );
  };
  const zoomS1pImageViewerByWheelDelta = (
    deltaUnits,
    { stepRatio = resolveS1pImageViewerWheelZoomStepRatio() } = {}
  ) => {
    const normalizedDeltaUnits = Number(deltaUnits);
    if (!Number.isFinite(normalizedDeltaUnits) || normalizedDeltaUnits === 0) {
      return false;
    }
    const safeStepRatio = Math.max(
      0.001,
      Math.min(1, Number(stepRatio) || resolveS1pImageViewerWheelZoomStepRatio())
    );
    const zoomBase = 1 + safeStepRatio;
    const zoomFactor =
      normalizedDeltaUnits > 0
        ? 1 / Math.pow(zoomBase, normalizedDeltaUnits)
        : Math.pow(zoomBase, Math.abs(normalizedDeltaUnits));
    return applyS1pImageViewerZoomFactor(zoomFactor);
  };
  const zoomS1pImageViewerByStep = (
    direction,
    { stepRatio = S1P_IMAGE_VIEWER_ZOOM_STEP } = {}
  ) => {
    const safeStepRatio = Math.max(
      0.01,
      Math.min(2, Number(stepRatio) || S1P_IMAGE_VIEWER_ZOOM_STEP)
    );
    const zoomFactor =
      Number(direction) >= 0
        ? 1 + safeStepRatio
        : 1 / (1 + safeStepRatio);
    return applyS1pImageViewerZoomFactor(zoomFactor);
  };
  const applyS1pImageViewerZoomFactor = (zoomFactor) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return false;
    }
    const safeZoomFactor =
      Number.isFinite(Number(zoomFactor)) && Number(zoomFactor) > 0
        ? Number(zoomFactor)
        : NaN;
    if (!Number.isFinite(safeZoomFactor) || safeZoomFactor <= 0) {
      return false;
    }
    const previousScale = state.scale;
    if (!Number.isFinite(previousScale) || previousScale <= 0) {
      return false;
    }
    const nextScale = clampS1pImageViewerScale(previousScale * safeZoomFactor);
    if (Math.abs(nextScale - previousScale) < 0.0001) {
      return false;
    }
    const viewportSize = getS1pImageViewerViewportSize();
    const centerX = Number(viewportSize.width || 0) / 2;
    const centerY = Number(viewportSize.height || 0) / 2;
    const imageX = (centerX - state.translateX) / previousScale;
    const imageY = (centerY - state.translateY) / previousScale;
    state.translateX = centerX - imageX * nextScale;
    state.translateY = centerY - imageY * nextScale;
    state.scale = nextScale;
    applyS1pImageViewerTransform();
    return true;
  };
  const zoomS1pImageViewerByContinuousDelta = (direction, deltaMs) => {
    const normalizedDirection = Number(direction);
    const safeDirection = normalizedDirection >= 0 ? 1 : -1;
    const safeDeltaMs = Math.max(1, Math.min(48, Number(deltaMs) || 0));
    const baselineDurationSec =
      Math.max(60, S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS) / 1000;
    const stepScalePerBaseline =
      safeDirection > 0
        ? 1 + S1P_IMAGE_VIEWER_ZOOM_STEP
        : 1 / (1 + S1P_IMAGE_VIEWER_ZOOM_STEP);
    const normalizedProgress = safeDeltaMs / (baselineDurationSec * 1000);
    const zoomFactor = Math.pow(stepScalePerBaseline, normalizedProgress);
    return applyS1pImageViewerZoomFactor(zoomFactor);
  };
  const resolveS1pImageViewerScrollStepPx = (
    stepRatio = S1P_IMAGE_VIEWER_SCROLL_STEP_RATIO
  ) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return 0;
    }
    const viewportSize = getS1pImageViewerViewportSize();
    const viewportHeight = Number(viewportSize.height || 0);
    const safeStepRatio = Math.max(
      0.01,
      Math.min(2, Number(stepRatio) || S1P_IMAGE_VIEWER_SCROLL_STEP_RATIO)
    );
    const scrollStepPx = Math.min(
      S1P_IMAGE_VIEWER_SCROLL_STEP_MAX_PX,
      Math.max(
        S1P_IMAGE_VIEWER_SCROLL_STEP_MIN_PX,
        viewportHeight * safeStepRatio
      )
    );
    if (!Number.isFinite(scrollStepPx) || scrollStepPx <= 0) {
      return 0;
    }
    return scrollStepPx;
  };
  const scrollS1pImageViewerByStep = (
    direction,
    { stepRatio = S1P_IMAGE_VIEWER_SCROLL_STEP_RATIO } = {}
  ) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return false;
    }
    const scrollStepPx = resolveS1pImageViewerScrollStepPx(stepRatio);
    if (scrollStepPx <= 0) {
      return false;
    }
    const normalizedDirection = Number(direction);
    const deltaY = normalizedDirection >= 0 ? -scrollStepPx : scrollStepPx;
    state.translateY += deltaY;
    applyS1pImageViewerTransform();
    return true;
  };
  const scrollS1pImageViewerByWheelDelta = (
    deltaUnits,
    { stepRatio = resolveS1pImageViewerWheelScrollStepRatio() } = {}
  ) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return false;
    }
    const normalizedDeltaUnits = Number(deltaUnits);
    if (!Number.isFinite(normalizedDeltaUnits) || normalizedDeltaUnits === 0) {
      return false;
    }
    const viewportSize = getS1pImageViewerViewportSize();
    const viewportHeight = Math.max(1, Number(viewportSize.height || 0));
    const safeStepRatio = Math.max(
      0.001,
      Math.min(1, Number(stepRatio) || resolveS1pImageViewerWheelScrollStepRatio())
    );
    const distance = viewportHeight * safeStepRatio * Math.abs(normalizedDeltaUnits);
    if (!Number.isFinite(distance) || distance <= 0) {
      return false;
    }
    state.translateY += normalizedDeltaUnits > 0 ? -distance : distance;
    applyS1pImageViewerTransform();
    return true;
  };
  const scrollS1pImageViewerByContinuousDelta = (direction, deltaMs) => {
    const state = s1pImageViewerState;
    if (!state.isOpen || !state.viewport) {
      return false;
    }
    const baseStepPx = resolveS1pImageViewerScrollStepPx();
    if (baseStepPx <= 0) {
      return false;
    }
    const safeDeltaMs = Math.max(1, Math.min(48, Number(deltaMs) || 0));
    const baselineDurationSec =
      Math.max(80, S1P_IMAGE_VIEWER_BUTTON_SCROLL_ANIMATION_MS) / 1000;
    const distance = (baseStepPx * safeDeltaMs) / (baselineDurationSec * 1000);
    if (!Number.isFinite(distance) || distance <= 0) {
      return false;
    }
    const normalizedDirection = Number(direction);
    const deltaY = normalizedDirection >= 0 ? -distance : distance;
    state.translateY += deltaY;
    applyS1pImageViewerTransform();
    return true;
  };
  const animateS1pImageViewerTransformAction = (
    applyTransformChange,
    { syncFromRendered = false, durationMs = S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS } = {}
  ) => {
    const state = s1pImageViewerState;
    if (
      !state.isOpen ||
      !(state.image instanceof HTMLImageElement) ||
      typeof applyTransformChange !== "function"
    ) {
      return false;
    }
    if (syncFromRendered) {
      syncS1pImageViewerTransformStateFromRendered();
    }
    if (state.transformAnimationTimer) {
      window.clearTimeout(state.transformAnimationTimer);
      state.transformAnimationTimer = 0;
    }
    const safeDuration = resolveS1pImageViewerAnimationDuration(
      Math.max(60, Number(durationMs) || 0)
    );
    setS1pImageViewerImageTransition(safeDuration);
    const didApplyChange = applyTransformChange();
    if (!didApplyChange) {
      clearS1pImageViewerTransformButtonAnimation();
      return false;
    }
    if (safeDuration <= 0) {
      return true;
    }
    state.transformAnimationTimer = window.setTimeout(() => {
      const latestState = s1pImageViewerState;
      latestState.transformAnimationTimer = 0;
      setS1pImageViewerImageTransition(0);
    }, safeDuration + 24);
    return true;
  };
  const runS1pImageViewerToolbarTransformAction = (action) => {
    showS1pImageViewerNavTemporarily();
    if (s1pImageViewerState.isDragging) {
      stopS1pImageViewerDragging();
    }
    return action();
  };
  const animateS1pImageViewerZoomStep = (direction) => {
    return animateS1pImageViewerTransformAction(() =>
      zoomS1pImageViewerByStep(direction),
      {
        syncFromRendered: true,
        durationMs: S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS,
      }
    );
  };
  const animateS1pImageViewerScrollStep = (direction) => {
    return animateS1pImageViewerTransformAction(() =>
      scrollS1pImageViewerByStep(direction),
      {
        syncFromRendered: false,
        durationMs: S1P_IMAGE_VIEWER_BUTTON_SCROLL_ANIMATION_MS,
      }
    );
  };
  const stopS1pImageViewerToolbarContinuousActions = () => {
    const state = s1pImageViewerState;
    const stopHandlers = Array.isArray(state.toolbarContinuousActionStops)
      ? state.toolbarContinuousActionStops
      : [];
    stopHandlers.forEach((stop) => {
      if (typeof stop === "function") {
        stop();
      }
    });
  };
  const disposeS1pImageViewerToolbarContinuousActions = () => {
    const state = s1pImageViewerState;
    const disposeHandlers = Array.isArray(state.toolbarContinuousActionDisposers)
      ? state.toolbarContinuousActionDisposers
      : [];
    disposeHandlers.forEach((dispose) => {
      if (typeof dispose === "function") {
        dispose();
      }
    });
    state.toolbarContinuousActionStops = [];
    state.toolbarContinuousActionDisposers = [];
  };
  const bindS1pImageViewerToolbarContinuousAction = (
    button,
    action,
    {
      holdDelayMs = S1P_IMAGE_VIEWER_BUTTON_HOLD_DELAY_MS,
      repeatIntervalMs = S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS,
      continuousAction = null,
    } = {}
  ) => {
    if (!(button instanceof HTMLButtonElement) || typeof action !== "function") {
      return { stop: () => {}, dispose: () => {} };
    }

    const safeHoldDelay = Math.max(
      120,
      Number(holdDelayMs) || S1P_IMAGE_VIEWER_BUTTON_HOLD_DELAY_MS
    );
    const safeRepeatInterval = Math.max(
      48,
      Number(repeatIntervalMs) || S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS
    );
    let holdDelayTimer = 0;
    let repeatTimer = 0;
    let repeatRafId = 0;
    let repeatRafLastTime = 0;
    let activePointerId = null;
    let isPressing = false;
    let hasTriggeredContinuousAction = false;
    let suppressNextClick = false;
    let ignoreSyntheticMouseUntil = 0;
    const removeListeners = [];

    const clearTimers = () => {
      if (holdDelayTimer) {
        window.clearTimeout(holdDelayTimer);
        holdDelayTimer = 0;
      }
      if (repeatTimer) {
        window.clearInterval(repeatTimer);
        repeatTimer = 0;
      }
      if (repeatRafId) {
        window.cancelAnimationFrame(repeatRafId);
        repeatRafId = 0;
      }
      repeatRafLastTime = 0;
    };
    const stopPress = ({ resetClickSuppression = false } = {}) => {
      clearTimers();
      isPressing = false;
      if (
        activePointerId !== null &&
        typeof button.hasPointerCapture === "function" &&
        button.hasPointerCapture(activePointerId)
      ) {
        try {
          button.releasePointerCapture(activePointerId);
        } catch (error) {
          // Ignore browser-level pointer capture release failures.
        }
      }
      activePointerId = null;
      if (resetClickSuppression) {
        hasTriggeredContinuousAction = false;
        suppressNextClick = false;
      }
    };
    const addManagedListener = (target, type, listener, options) => {
      if (
        !target ||
        typeof target.addEventListener !== "function" ||
        typeof target.removeEventListener !== "function"
      ) {
        return;
      }
      target.addEventListener(type, listener, options);
      const capture =
        typeof options === "boolean"
          ? options
          : Boolean(options && typeof options === "object" && options.capture);
      removeListeners.push(() => {
        target.removeEventListener(type, listener, capture);
      });
    };
    const runContinuousActionStep = () => {
      if (!isPressing) {
        return;
      }
      if (button.disabled) {
        clearTimers();
        return;
      }
      const didApply = runS1pImageViewerToolbarTransformAction(action);
      if (didApply === false) {
        clearTimers();
      }
    };
    const runContinuousActionFrame = (now) => {
      if (!isPressing) {
        repeatRafId = 0;
        repeatRafLastTime = 0;
        return;
      }
      if (button.disabled) {
        clearTimers();
        return;
      }
      const safeNow = Number(now) || 0;
      const safeDeltaMs = Math.max(
        1,
        Math.min(
          48,
          repeatRafLastTime > 0 ? safeNow - repeatRafLastTime : 16
        )
      );
      repeatRafLastTime = safeNow;
      const didApply =
        typeof continuousAction === "function"
          ? continuousAction(safeDeltaMs)
          : false;
      if (didApply === false) {
        clearTimers();
        return;
      }
      repeatRafId = window.requestAnimationFrame(runContinuousActionFrame);
    };
    const beginPress = () => {
      if (button.disabled) {
        return false;
      }
      stopPress({ resetClickSuppression: true });
      isPressing = true;
      activePointerId = null;
      hasTriggeredContinuousAction = false;
      suppressNextClick = false;
      holdDelayTimer = window.setTimeout(() => {
        holdDelayTimer = 0;
        if (!isPressing || button.disabled) {
          return;
        }
        hasTriggeredContinuousAction = true;
        if (typeof continuousAction === "function") {
          showS1pImageViewerNavTemporarily();
          if (s1pImageViewerState.isDragging) {
            stopS1pImageViewerDragging();
          }
          clearS1pImageViewerTransformButtonAnimation();
          syncS1pImageViewerTransformStateFromRendered();
          repeatRafLastTime = 0;
          repeatRafId = window.requestAnimationFrame(runContinuousActionFrame);
          return;
        }
        runContinuousActionStep();
        repeatTimer = window.setInterval(runContinuousActionStep, safeRepeatInterval);
      }, safeHoldDelay);
      return true;
    };
    const handlePressStart = (event) => {
      if (!(event instanceof PointerEvent)) {
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      if (!beginPress()) {
        return;
      }
      activePointerId = event.pointerId;
      if (typeof button.setPointerCapture === "function") {
        try {
          button.setPointerCapture(event.pointerId);
        } catch (error) {
          // Ignore browser-level pointer capture failures.
        }
      }
    };
    const isPointerIdMatched = (event) => {
      if (
        event instanceof PointerEvent &&
        activePointerId !== null &&
        event.pointerId !== activePointerId
      ) {
        return false;
      }
      return true;
    };
    const handlePressEnd = (event) => {
      if (!isPointerIdMatched(event)) {
        return;
      }
      const shouldSuppressClick = hasTriggeredContinuousAction;
      stopPress();
      hasTriggeredContinuousAction = false;
      suppressNextClick = shouldSuppressClick;
    };
    const handlePressCancel = (event) => {
      if (!isPointerIdMatched(event) || !isPressing) {
        return;
      }
      stopPress({ resetClickSuppression: true });
    };
    const handleMouseDown = (event) => {
      if (!(event instanceof MouseEvent) || event.button !== 0) {
        return;
      }
      if (Date.now() < ignoreSyntheticMouseUntil) {
        return;
      }
      beginPress();
    };
    const handleMouseUp = () => {
      handlePressEnd();
    };
    const handleTouchStart = (event) => {
      if (!(event instanceof TouchEvent) || event.touches.length > 1) {
        return;
      }
      ignoreSyntheticMouseUntil = Date.now() + 800;
      beginPress();
    };
    const handleTouchEnd = () => {
      handlePressEnd();
    };
    const handleSuppressedClick = (event) => {
      if (!suppressNextClick) {
        return;
      }
      suppressNextClick = false;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
    };
    const handleWindowBlur = () => {
      if (!isPressing) {
        return;
      }
      stopPress({ resetClickSuppression: true });
    };

    if (typeof window.PointerEvent === "function") {
      addManagedListener(button, "pointerdown", handlePressStart);
      addManagedListener(button, "pointerup", handlePressEnd);
      addManagedListener(button, "pointercancel", handlePressCancel);
      addManagedListener(button, "lostpointercapture", handlePressCancel);
    } else {
      addManagedListener(button, "mousedown", handleMouseDown);
      addManagedListener(window, "mouseup", handleMouseUp, true);
      addManagedListener(button, "touchstart", handleTouchStart, { passive: true });
      addManagedListener(button, "touchend", handleTouchEnd);
      addManagedListener(button, "touchcancel", handlePressCancel);
    }
    addManagedListener(button, "click", handleSuppressedClick, { capture: true });
    addManagedListener(window, "blur", handleWindowBlur);

    const stop = () => {
      stopPress({ resetClickSuppression: true });
    };
    const dispose = () => {
      stop();
      removeListeners.forEach((remove) => {
        remove();
      });
      removeListeners.length = 0;
    };
    return { stop, dispose };
  };
  const ensureS1pImageViewer = () => {
    const state = s1pImageViewerState;
    if (state.overlay && state.overlay.isConnected) {
      return;
    }
    disposeS1pImageViewerToolbarContinuousActions();
    const overlay = document.createElement("div");
    overlay.className = buildS1pFullscreenModalClassName("s1p-image-viewer");
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <div class="s1p-image-viewer__panel" role="dialog" aria-modal="true" aria-label="S1 Plus \u56fe\u7247\u67e5\u770b\u5668">
        <div class="s1p-image-viewer__toolbar">
          <span class="s1p-image-viewer__title">S1 Plus \u56fe\u7247\u67e5\u770b\u5668</span>
          <div class="s1p-image-viewer__save-status-overlay" aria-live="polite">
            <span class="s1p-image-viewer__save-status"></span>
            <button type="button" class="s1p-btn s1p-image-viewer__save-cancel-btn">取消</button>
          </div>
          <span class="s1p-image-viewer__index">1/1</span>
          <span class="s1p-image-viewer__zoom">100%</span>
          <button
            type="button"
            class="s1p-btn s1p-image-viewer__icon-btn s1p-has-tooltip"
            data-action="zoom-out"
            data-full-tag="\u7f29\u5c0f\uff08\u957f\u6309\u53ef\u8fde\u7eed\u7f29\u653e\uff09"
            aria-label="\u7f29\u5c0f\uff08\u957f\u6309\u53ef\u8fde\u7eed\u7f29\u653e\uff09"
          >
            ${SVG_ICON_ZOOM_OUT}
          </button>
          <button
            type="button"
            class="s1p-btn s1p-image-viewer__icon-btn s1p-has-tooltip"
            data-action="zoom-in"
            data-full-tag="\u653e\u5927\uff08\u957f\u6309\u53ef\u8fde\u7eed\u7f29\u653e\uff09"
            aria-label="\u653e\u5927\uff08\u957f\u6309\u53ef\u8fde\u7eed\u7f29\u653e\uff09"
          >
            ${SVG_ICON_ZOOM_IN}
          </button>
          <button
            type="button"
            class="s1p-btn s1p-image-viewer__icon-btn s1p-has-tooltip"
            data-action="scroll-up"
            data-full-tag="\u5411\u4e0a\u6eda\u52a8\uff08\u957f\u6309\u53ef\u8fde\u7eed\u6eda\u52a8\uff09"
            aria-label="\u5411\u4e0a\u6eda\u52a8\uff08\u957f\u6309\u53ef\u8fde\u7eed\u6eda\u52a8\uff09"
          >
            ${SVG_ICON_CHEVRON_UP}
          </button>
          <button
            type="button"
            class="s1p-btn s1p-image-viewer__icon-btn s1p-has-tooltip"
            data-action="scroll-down"
            data-full-tag="\u5411\u4e0b\u6eda\u52a8\uff08\u957f\u6309\u53ef\u8fde\u7eed\u6eda\u52a8\uff09"
            aria-label="\u5411\u4e0b\u6eda\u52a8\uff08\u957f\u6309\u53ef\u8fde\u7eed\u6eda\u52a8\uff09"
          >
            ${SVG_ICON_CHEVRON_DOWN}
          </button>
          <button type="button" class="s1p-btn" data-action="fit">\u5b8c\u6574\u663e\u793a</button>
          <button type="button" class="s1p-btn" data-action="original">\u539f\u59cb\u5927\u5c0f</button>
          <button type="button" class="s1p-btn" data-action="reset">\u653e\u5927\u663e\u793a</button>
          <button type="button" class="s1p-btn" data-action="save">\u4fdd\u5b58\u56fe\u7247</button>
          <button type="button" class="s1p-btn" data-action="save-all">\u4fdd\u5b58\u5168\u90e8\u56fe\u7247</button>
          <button type="button" class="s1p-btn" data-action="open">\u65b0\u6807\u7b7e\u6253\u5f00\u539f\u56fe</button>
          ${buildModalCloseButtonHtml({
              ariaLabel: "\u5173\u95ed (Esc)",
              tooltipText: "\u5173\u95ed (Esc)",
              extraClassName: "s1p-image-viewer__close-btn",
              dataAction: "close",
            })}
        </div>
        <div class="s1p-image-viewer__viewport">
          <button type="button" class="s1p-image-viewer__nav-btn" data-action="prev" aria-label="\u4e0a\u4e00\u5f20">
            ${SVG_ICON_CHEVRON_LEFT}
          </button>
          <div class="s1p-image-viewer__image-stage s1p-image-viewer__image-stage--ghost">
            <img class="s1p-image-viewer__image s1p-image-viewer__image-ghost" alt="" />
          </div>
          <div class="s1p-image-viewer__image-stage s1p-image-viewer__image-stage--main">
            <img class="s1p-image-viewer__image s1p-image-viewer__image-main" alt="S1 Plus \u56fe\u7247\u67e5\u770b\u5668" />
          </div>
          <div class="s1p-image-viewer__switch-loading" aria-live="polite" aria-atomic="true">
            <span class="s1p-image-viewer__switch-loading-spinner" aria-hidden="true"></span>
            <span class="s1p-image-viewer__switch-loading-text">\u56fe\u7247\u52a0\u8f7d\u4e2d...</span>
            <button type="button" class="s1p-btn s1p-image-viewer__switch-cancel-btn" data-action="cancel-switch">\u53d6\u6d88</button>
          </div>
          <button type="button" class="s1p-image-viewer__nav-btn" data-action="next" aria-label="\u4e0b\u4e00\u5f20">
            ${SVG_ICON_CHEVRON_RIGHT}
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const panel = overlay.querySelector(".s1p-image-viewer__panel");
    const viewport = overlay.querySelector(".s1p-image-viewer__viewport");
    const imageStage = overlay.querySelector(".s1p-image-viewer__image-stage--main");
    const switchLoading = overlay.querySelector(".s1p-image-viewer__switch-loading");
    const switchLoadingText = overlay.querySelector(".s1p-image-viewer__switch-loading-text");
    const switchCancelBtn = overlay.querySelector(
      '.s1p-image-viewer__switch-cancel-btn[data-action="cancel-switch"]'
    );
    const ghostImage = overlay.querySelector(".s1p-image-viewer__image-ghost");
    const image = overlay.querySelector(".s1p-image-viewer__image-main");
    const saveStatusOverlay = overlay.querySelector(
      ".s1p-image-viewer__save-status-overlay"
    );
    const saveStatusText = overlay.querySelector(".s1p-image-viewer__save-status");
    const saveCancelBtn = overlay.querySelector(".s1p-image-viewer__save-cancel-btn");
    const indexLabel = overlay.querySelector(".s1p-image-viewer__index");
    const zoomLabel = overlay.querySelector(".s1p-image-viewer__zoom");
    const zoomOutBtn = overlay.querySelector('button[data-action="zoom-out"]');
    const zoomInBtn = overlay.querySelector('button[data-action="zoom-in"]');
    const scrollUpBtn = overlay.querySelector('button[data-action="scroll-up"]');
    const scrollDownBtn = overlay.querySelector('button[data-action="scroll-down"]');
    const fitBtn = overlay.querySelector('button[data-action="fit"]');
    const originalBtn = overlay.querySelector('button[data-action="original"]');
    const prevBtn = overlay.querySelector('button[data-action="prev"]');
    const nextBtn = overlay.querySelector('button[data-action="next"]');
    const resetBtn = overlay.querySelector('button[data-action="reset"]');
    const saveBtn = overlay.querySelector('button[data-action="save"]');
    const saveAllBtn = overlay.querySelector('button[data-action="save-all"]');
    const openBtn = overlay.querySelector('button[data-action="open"]');
    const closeBtn = overlay.querySelector('button[data-action="close"]');

    if (
      !(panel instanceof HTMLElement) ||
      !(viewport instanceof HTMLElement) ||
      !(imageStage instanceof HTMLElement) ||
      !(switchLoading instanceof HTMLElement) ||
      !(switchLoadingText instanceof HTMLElement) ||
      !(switchCancelBtn instanceof HTMLButtonElement) ||
      !(ghostImage instanceof HTMLImageElement) ||
      !(image instanceof HTMLImageElement) ||
      !(saveStatusOverlay instanceof HTMLElement) ||
      !(saveStatusText instanceof HTMLElement) ||
      !(saveCancelBtn instanceof HTMLButtonElement) ||
      !(indexLabel instanceof HTMLElement) ||
      !(zoomLabel instanceof HTMLElement) ||
      !(zoomOutBtn instanceof HTMLButtonElement) ||
      !(zoomInBtn instanceof HTMLButtonElement) ||
      !(scrollUpBtn instanceof HTMLButtonElement) ||
      !(scrollDownBtn instanceof HTMLButtonElement) ||
      !(fitBtn instanceof HTMLButtonElement) ||
      !(originalBtn instanceof HTMLButtonElement) ||
      !(prevBtn instanceof HTMLButtonElement) ||
      !(nextBtn instanceof HTMLButtonElement) ||
      !(resetBtn instanceof HTMLButtonElement) ||
      !(saveBtn instanceof HTMLButtonElement) ||
      !(saveAllBtn instanceof HTMLButtonElement) ||
      !(openBtn instanceof HTMLButtonElement) ||
      !(closeBtn instanceof HTMLButtonElement)
    ) {
      overlay.remove();
      return;
    }

    image.style.setProperty("transition", "none", "important");
    image.style.transformOrigin = "0 0";
    ghostImage.style.setProperty("transition", "none", "important");
    ghostImage.style.transformOrigin = "0 0";

    image.addEventListener("dragstart", (event) => {
      event.preventDefault();
    });
    image.addEventListener("load", () => {
      const latestState = s1pImageViewerState;
      if (!latestState.isOpen || !latestState.image) {
        return;
      }
      const expectedSourceUrl = normalizeS1pImageViewerSourceUrl(
        latestState.pendingSourceUrl
      );
      const expectedComparableSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
        expectedSourceUrl
      );
      const renderedComparableSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
        latestState.image.currentSrc || latestState.image.src
      );
      if (
        !expectedComparableSourceUrl ||
        renderedComparableSourceUrl !== expectedComparableSourceUrl
      ) {
        return;
      }
      clearS1pImageViewerSwitchTimers();
      const pendingRequestStartedAt = Number(latestState.pendingRequestStartedAt || 0);
      if (pendingRequestStartedAt > 0) {
        const elapsedMs = Math.max(0, Date.now() - pendingRequestStartedAt);
        if (elapsedMs > 0) {
          const previousEwma = Number(latestState.switchLoadDurationEwmaMs || 0);
          latestState.switchLoadDurationEwmaMs =
            previousEwma > 0
              ? Math.round(previousEwma * 0.72 + elapsedMs * 0.28)
              : elapsedMs;
        }
      }
      if (
        latestState.pendingIndex >= 0 &&
        latestState.pendingIndex < latestState.galleryItems.length
      ) {
        latestState.currentIndex = latestState.pendingIndex;
      } else {
        latestState.currentIndex = Math.max(
          0,
          latestState.galleryItems.indexOf(expectedSourceUrl)
        );
      }
      latestState.sourceUrl = expectedSourceUrl;
      resetS1pImageViewerPendingSwitchState(latestState, {
        resetDirection: false,
      });
      rememberS1pImageViewerPrefetchedSource(expectedSourceUrl);
      const hasPreparedTransform = latestState.hasPreparedSwitchTransform === true;
      latestState.hasPreparedSwitchTransform = false;
      if (!hasPreparedTransform) {
        applyS1pImageViewerDefaultTransform();
      }
      if (latestState.overlay) {
        latestState.overlay.classList.remove("is-preparing-switch");
      }
      syncS1pImageViewerNavigationState();
      syncS1pImageViewerDownloadButtonState();
      requestAnimationFrame(() => {
        const syncedState = s1pImageViewerState;
        if (!syncedState.isOpen || !syncedState.image) {
          return;
        }
        const direction = Number(syncedState.pendingSwitchDirection) || 0;
        syncedState.pendingSwitchDirection = 0;
        playS1pImageViewerSwitchAnimation(direction);
        prefetchS1pImageViewerNeighborSources(syncedState.currentIndex);
      });
    });
    image.addEventListener("error", () => {
      const latestState = s1pImageViewerState;
      const expectedSourceUrl = normalizeS1pImageViewerSourceUrl(
        latestState.pendingSourceUrl
      );
      const expectedComparableSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
        expectedSourceUrl
      );
      const renderedComparableSourceUrl = normalizeS1pImageViewerComparableSourceUrl(
        latestState.image
          ? latestState.image.currentSrc || latestState.image.src
          : ""
      );
      if (
        !expectedComparableSourceUrl ||
        renderedComparableSourceUrl !== expectedComparableSourceUrl
      ) {
        return;
      }
      if (retryS1pImageViewerPendingSwitch("error")) {
        return;
      }
      cancelS1pImageViewerPendingSwitch({ notify: true, reason: "error" });
    });
    viewport.addEventListener("mouseenter", showS1pImageViewerNavTemporarily);
    viewport.addEventListener("mousemove", handleS1pImageViewerViewportMouseMove);
    viewport.addEventListener("mouseleave", handleS1pImageViewerViewportMouseLeave);
    viewport.addEventListener("mousedown", handleS1pImageViewerMouseDown);
    viewport.addEventListener("wheel", handleS1pImageViewerWheel, {
      passive: false,
    });
    const toolbarTransformControls = [
      {
        button: zoomOutBtn,
        action: () => animateS1pImageViewerZoomStep(-1),
        continuousAction: (deltaMs) =>
          zoomS1pImageViewerByContinuousDelta(-1, deltaMs),
        repeatIntervalMs: S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS,
      },
      {
        button: zoomInBtn,
        action: () => animateS1pImageViewerZoomStep(1),
        continuousAction: (deltaMs) =>
          zoomS1pImageViewerByContinuousDelta(1, deltaMs),
        repeatIntervalMs: S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS,
      },
      {
        button: scrollUpBtn,
        action: () => animateS1pImageViewerScrollStep(-1),
        continuousAction: (deltaMs) =>
          scrollS1pImageViewerByContinuousDelta(-1, deltaMs),
        repeatIntervalMs: S1P_IMAGE_VIEWER_BUTTON_SCROLL_REPEAT_INTERVAL_MS,
      },
      {
        button: scrollDownBtn,
        action: () => animateS1pImageViewerScrollStep(1),
        continuousAction: (deltaMs) =>
          scrollS1pImageViewerByContinuousDelta(1, deltaMs),
        repeatIntervalMs: S1P_IMAGE_VIEWER_BUTTON_SCROLL_REPEAT_INTERVAL_MS,
      },
    ];
    const toolbarContinuousActionStops = [];
    const toolbarContinuousActionDisposers = [];
    toolbarTransformControls.forEach((control) => {
      const runAction = () => runS1pImageViewerToolbarTransformAction(control.action);
      control.button.addEventListener("click", runAction);
      const binding = bindS1pImageViewerToolbarContinuousAction(
        control.button,
        control.action,
        {
          repeatIntervalMs: control.repeatIntervalMs,
          continuousAction: control.continuousAction,
        }
      );
      if (binding && typeof binding.stop === "function") {
        toolbarContinuousActionStops.push(binding.stop);
      }
      if (binding && typeof binding.dispose === "function") {
        toolbarContinuousActionDisposers.push(binding.dispose);
      }
    });
    fitBtn.addEventListener("click", () => {
      fitS1pImageViewerContainToViewport();
    });
    originalBtn.addEventListener("click", () => {
      fitS1pImageViewerOriginalToViewport();
    });
    prevBtn.addEventListener("click", () => {
      stepS1pImageViewerActiveIndex(-1);
    });
    nextBtn.addEventListener("click", () => {
      stepS1pImageViewerActiveIndex(1);
    });
    resetBtn.addEventListener("click", () => {
      applyS1pImageViewerZoomDisplayTransform();
    });
    saveBtn.addEventListener("click", () => {
      void saveS1pImageToLocal();
    });
    saveAllBtn.addEventListener("click", () => {
      void saveAllS1pImagesToLocal();
    });
    saveCancelBtn.addEventListener("click", () => {
      requestS1pImageViewerSaveAbort();
    });
    switchCancelBtn.addEventListener("click", () => {
      cancelS1pImageViewerPendingSwitch({ notify: true });
    });
    openBtn.addEventListener("click", () => {
      openS1pImageInNewTab();
    });
    closeBtn.addEventListener("click", () => {
      closeS1pImageViewer();
    });
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        closeS1pImageViewer();
      }
    });

    state.overlay = overlay;
    state.viewport = viewport;
    state.image = image;
    state.ghostImage = ghostImage;
    state.saveStatusOverlay = saveStatusOverlay;
    state.saveStatusText = saveStatusText;
    state.saveCancelBtn = saveCancelBtn;
    state.indexLabel = indexLabel;
    state.zoomLabel = zoomLabel;
    state.zoomOutBtn = zoomOutBtn;
    state.zoomInBtn = zoomInBtn;
    state.scrollUpBtn = scrollUpBtn;
    state.scrollDownBtn = scrollDownBtn;
    state.fitBtn = fitBtn;
    state.saveBtn = saveBtn;
    state.saveAllBtn = saveAllBtn;
    state.openBtn = openBtn;
    state.switchCancelBtn = switchCancelBtn;
    state.switchLoadingText = switchLoadingText;
    state.prevBtn = prevBtn;
    state.nextBtn = nextBtn;
    state.toolbarContinuousActionStops = toolbarContinuousActionStops;
    state.toolbarContinuousActionDisposers = toolbarContinuousActionDisposers;
    syncS1pImageViewerBatchSaveStatusBar({ visible: false });
    syncS1pImageViewerNavigationState();
  };
  const openS1pImageViewer = (sourceUrl, options = {}) => {
    const normalizedSourceUrl = normalizeS1pImageViewerSourceUrl(sourceUrl);
    if (!normalizedSourceUrl) {
      return false;
    }
    ensureS1pImageViewer();
    const state = s1pImageViewerState;
    if (!state.overlay || !state.image) {
      return false;
    }
    const wasClosing = state.isClosing === true;
    clearS1pImageViewerCloseTransitionState();
    state.isClosing = false;
    clearS1pImageViewerOpenTransitionState();
    if (!state.isOpen && !wasClosing) {
      const activeElement = document.activeElement;
      state.previouslyFocusedElement =
        activeElement instanceof HTMLElement ? activeElement : null;
      state.bodyOverflowBeforeOpen = document.body ? document.body.style.overflow : "";
    }
    if ((!state.isOpen || wasClosing) && state.image instanceof HTMLImageElement) {
      state.image.removeAttribute("src");
      state.image.style.transform = "";
    }
    if ((!state.isOpen || wasClosing) && state.ghostImage instanceof HTMLImageElement) {
      state.ghostImage.removeAttribute("src");
      state.ghostImage.style.transform = "";
    }
    if (document.body) {
      document.body.style.overflow = "hidden";
    }
    const rawGalleryItems = Array.isArray(options.galleryItems)
      ? options.galleryItems
      : [normalizedSourceUrl];
    const galleryItems = rawGalleryItems
      .map((url) => normalizeS1pImageViewerSourceUrl(url))
      .filter(Boolean);
    if (galleryItems.length === 0) {
      galleryItems.push(normalizedSourceUrl);
    }
    if (!galleryItems.includes(normalizedSourceUrl)) {
      galleryItems.push(normalizedSourceUrl);
    }
    const requestedInitialIndex = Number.parseInt(String(options.initialIndex), 10);
    const initialIndex = Number.isFinite(requestedInitialIndex)
      ? Math.min(galleryItems.length - 1, Math.max(0, requestedInitialIndex))
      : Math.max(0, galleryItems.indexOf(normalizedSourceUrl));
    state.galleryItems = galleryItems;
    state.sourceUrl = "";
    state.currentIndex = -1;
    clearS1pImageViewerSwitchTimers();
    resetS1pImageViewerPendingSwitchState(state);
    state.switchRequestId += 1;
    state.lastNavMoveAt = 0;
    state.lastZoomPercent = null;
    syncS1pImageViewerNavigationState();
    state.isOpen = true;
    setS1pImageViewerActiveIndex(initialIndex, { allowSameIndexReset: true });
    const openPanelDelayMs = resolveS1pImageViewerAnimationDuration(
      S1P_IMAGE_VIEWER_OPEN_PANEL_DELAY_MS
    );
    state.overlay.classList.add("is-visible");
    state.overlay.classList.remove("is-overlay-open");
    state.overlay.classList.remove("is-panel-open");
    state.overlay.setAttribute("aria-hidden", "false");
    state.openAnimationFrameId = window.requestAnimationFrame(() => {
      const latestState = s1pImageViewerState;
      latestState.openAnimationFrameId = 0;
      if (!latestState.isOpen || !latestState.overlay) {
        return;
      }
      latestState.overlay.classList.add(S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS);
      latestState.overlay.classList.add("is-overlay-open");
      if (openPanelDelayMs <= 0) {
        latestState.overlay.classList.add("is-panel-open");
        return;
      }
      latestState.openPanelTimer = window.setTimeout(() => {
        const delayedState = s1pImageViewerState;
        delayedState.openPanelTimer = 0;
        if (!delayedState.isOpen || !delayedState.overlay) {
          return;
        }
        delayedState.overlay.classList.add("is-panel-open");
      }, openPanelDelayMs);
    });
    document.removeEventListener("keydown", handleS1pImageViewerKeydown, true);
    document.addEventListener("keydown", handleS1pImageViewerKeydown, true);
    requestAnimationFrame(() => {
      if (!state.isOpen) {
        return;
      }
      if (state.image.complete && Number(state.image.naturalWidth || 0) > 0) {
        applyS1pImageViewerDefaultTransform();
        clearS1pImageViewerSwitchAnimation();
      } else {
        state.scale = 1;
        state.translateX = 0;
        state.translateY = 0;
        applyS1pImageViewerTransform();
      }
      showS1pImageViewerNavTemporarily();
    });
    return true;
  };
  const s1pCreateImageViewerInterface = ({
    readInternalState,
    applyDefaultTransform,
    close,
    finalizeClose,
  }) => {
    const readState = () => {
      const state = readInternalState();
      const phase = state?.isOpen === true
        ? "open"
        : state?.isClosing === true
          ? "closing"
          : "closed";
      return Object.freeze({ phase });
    };
    const refreshDefaultTransform = () => {
      if (readState().phase !== "open") {
        return false;
      }
      applyDefaultTransform();
      return true;
    };
    const closeImmediately = () => {
      const phase = readState().phase;
      if (phase === "closed") {
        return false;
      }
      if (phase === "open") {
        close();
      }
      return finalizeClose() === true;
    };

    return Object.freeze({
      closeImmediately,
      readState,
      refreshDefaultTransform,
    });
  };
  const s1pImageViewer = s1pCreateImageViewerInterface({
    readInternalState: () => s1pImageViewerState,
    applyDefaultTransform: applyS1pImageViewerDefaultTransform,
    close: closeS1pImageViewer,
    finalizeClose: finalizeS1pImageViewerCloseState,
  });

  /*__S1P_TEST_HOOK_3__*/
  const getS1pImageViewerTargetImage = (eventTarget) => {
    if (!(eventTarget instanceof Element)) {
      return null;
    }
    const directMatch = eventTarget.closest(S1P_IMAGE_VIEWER_IMAGE_SELECTOR);
    if (directMatch && directMatch.closest("div.t_fsz")) {
      return directMatch;
    }
    const anchor = eventTarget.closest("a[href]");
    if (!anchor || !anchor.closest("div.t_fsz")) {
      return null;
    }
    return anchor.querySelector(S1P_IMAGE_VIEWER_IMAGE_SELECTOR);
  };
  const isPrimaryUnmodifiedClick = (event) => {
    if (!event || event.defaultPrevented) {
      return false;
    }
    if (event.button !== 0) {
      return false;
    }
    return !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey);
  };
  const s1pImageViewerClickHandler = (event) => {
    if (!isPrimaryUnmodifiedClick(event)) {
      return;
    }
    const settings = getSettings();
    const shouldUseS1pImageViewer =
      settings.enableGeneralSettings === true &&
      settings.useS1PlusImageViewer === true;
    if (!shouldUseS1pImageViewer) {
      return;
    }
    const viewerState = s1pImageViewerState;
    if (viewerState.isOpen || viewerState.isClosing) {
      return;
    }
    const targetImage = getS1pImageViewerTargetImage(event.target);
    if (!(targetImage instanceof HTMLImageElement)) {
      return;
    }
    const sourceUrl = resolveS1pImageViewerSourceUrl(targetImage);
    if (!sourceUrl) {
      return;
    }
    const galleryContext = collectS1pImageViewerGalleryFromTarget(targetImage);
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    openS1pImageViewer(sourceUrl, {
      galleryItems: galleryContext.items,
      initialIndex: galleryContext.initialIndex,
    });
  };
  let isS1pImageViewerBehaviorBound = false;
  let s1pImageViewerBehaviorBoundTarget = null;
  const applyS1pImageViewerBehavior = (_scopeRoots = null) => {
    const settings = getSettings();
    const shouldEnableS1pImageViewer =
      settings.enableGeneralSettings === true &&
      settings.useS1PlusImageViewer === true;
    const target = document;

    if (
      isS1pImageViewerBehaviorBound &&
      (!shouldEnableS1pImageViewer || s1pImageViewerBehaviorBoundTarget !== target)
    ) {
      if (s1pImageViewerBehaviorBoundTarget) {
        s1pImageViewerBehaviorBoundTarget.removeEventListener(
          "click",
          s1pImageViewerClickHandler,
          true
        );
      }
      isS1pImageViewerBehaviorBound = false;
      s1pImageViewerBehaviorBoundTarget = null;
      closeS1pImageViewer();
    }

    if (!shouldEnableS1pImageViewer) {
      return;
    }

    if (isS1pImageViewerBehaviorBound) {
      return;
    }
    target.addEventListener("click", s1pImageViewerClickHandler, true);
    isS1pImageViewerBehaviorBound = true;
    s1pImageViewerBehaviorBoundTarget = target;
  };

  return {
    isS1pReducedMotionPreferred,
    runS1pLayeredModalOpenSequence,
    closeS1pLayeredModalWithSequence,
    resolveS1pModalSurfaceContext,
    buildS1pModalSurfaceClassName,
    mountS1pModalSurface,
    createS1pModalBackdropClickGuard,
    closeS1pModalSurface,
    openS1pImageViewer,
    s1pImageViewer,
    isPrimaryUnmodifiedClick,
    applyS1pImageViewerBehavior,
  };
};
