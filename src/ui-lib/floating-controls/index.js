export const createUiFloatingControlsModule = ({
  S1P_STATIC_ICONS,
  isS1pReducedMotionPreferred,
  setCustomTooltip,
  setSanitizedIconHtml,
}) => {
  // [修改] 将设置项重命名为 enhanceFloatingControls
  const FLOATING_CONTROLS_OPEN_CLASS = "s1p-floating-controls-open";
  const floatingControlsInteractionCleanupMap = new WeakMap();
  const FLOATING_CONTROLS_CLOSE_DELAY_MS = 180;
  const bindFloatingControlsHoverInteraction = (wrapper, handle, panel) => {
    if (
      !(wrapper instanceof HTMLElement) ||
      !(handle instanceof HTMLElement) ||
      !(panel instanceof HTMLElement)
    ) {
      return;
    }
    const previousCleanup = floatingControlsInteractionCleanupMap.get(wrapper);
    if (typeof previousCleanup === "function") {
      previousCleanup();
    }
    let closeTimer = 0;
    let isPinnedOpen = false;
    const pointerInsideSources = new Set();
    const disposers = [];
    const addListener = (target, type, listener, options) => {
      target.addEventListener(type, listener, options);
      disposers.push(() => target.removeEventListener(type, listener, options));
    };
    const isNodeInsideFloatingControls = (node) =>
      node instanceof Node && wrapper.contains(node);
    const isPointerInsideFloatingControls = () =>
      pointerInsideSources.size > 0;
    const clearCloseTimer = () => {
      if (!closeTimer) {
        return;
      }
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    };
    const setOpenState = (isOpen) => {
      wrapper.classList.toggle(FLOATING_CONTROLS_OPEN_CLASS, isOpen);
      handle.setAttribute("aria-expanded", isOpen ? "true" : "false");
    };
    const scheduleOpen = () => {
      clearCloseTimer();
      if (wrapper.classList.contains(FLOATING_CONTROLS_OPEN_CLASS)) {
        return;
      }
      setOpenState(true);
    };
    const closeImmediately = () => {
      clearCloseTimer();
      setOpenState(false);
    };
    const scheduleClose = ({ immediate = false } = {}) => {
      if (isPinnedOpen || isPointerInsideFloatingControls()) {
        return;
      }
      if (!wrapper.classList.contains(FLOATING_CONTROLS_OPEN_CLASS)) {
        return;
      }
      if (immediate) {
        closeImmediately();
        return;
      }
      if (closeTimer) {
        return;
      }
      closeTimer = window.setTimeout(() => {
        closeTimer = 0;
        if (!wrapper.isConnected) {
          return;
        }
        if (isPinnedOpen) {
          return;
        }
        if (isPointerInsideFloatingControls()) {
          return;
        }
        setOpenState(false);
      }, FLOATING_CONTROLS_CLOSE_DELAY_MS);
    };
    const markPointerEnter = (source) => {
      pointerInsideSources.add(source);
      scheduleOpen();
    };
    const markPointerLeave = (source, event) => {
      pointerInsideSources.delete(source);
      const nextTarget = event.relatedTarget;
      if (isNodeInsideFloatingControls(nextTarget)) {
        return;
      }
      scheduleClose();
    };
    const supportsPointerEvents =
      typeof window !== "undefined" && typeof window.PointerEvent === "function";
    const openEventName = supportsPointerEvents ? "pointerenter" : "mouseenter";
    const leaveEventName = supportsPointerEvents ? "pointerleave" : "mouseleave";
    addListener(handle, openEventName, () => markPointerEnter("handle"));
    addListener(handle, leaveEventName, (event) =>
      markPointerLeave("handle", event)
    );
    addListener(panel, openEventName, () => markPointerEnter("panel"));
    addListener(panel, leaveEventName, (event) =>
      markPointerLeave("panel", event)
    );
    addListener(wrapper, "focusin", scheduleOpen);
    addListener(wrapper, "focusout", (event) => {
      const nextTarget = event.relatedTarget;
      if (isNodeInsideFloatingControls(nextTarget)) {
        return;
      }
      scheduleClose();
    });
    const togglePinnedOpen = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (wrapper.classList.contains(FLOATING_CONTROLS_OPEN_CLASS) && isPinnedOpen) {
        isPinnedOpen = false;
        closeImmediately();
        return;
      }
      isPinnedOpen = true;
      clearCloseTimer();
      scheduleOpen();
    };
    addListener(handle, "click", togglePinnedOpen);
    addListener(handle, "keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") {
        return;
      }
      togglePinnedOpen(event);
    });
    const closePinnedOpenOnOuterPointer = (event) => {
      if (!isPinnedOpen) {
        return;
      }
      const eventTarget = event.target;
      if (isNodeInsideFloatingControls(eventTarget)) {
        return;
      }
      isPinnedOpen = false;
      scheduleClose({ immediate: true });
    };
    if (supportsPointerEvents) {
      addListener(document, "pointerdown", closePinnedOpenOnOuterPointer, {
        passive: true,
      });
    } else {
      addListener(document, "mousedown", closePinnedOpenOnOuterPointer, {
        passive: true,
      });
      addListener(document, "touchstart", closePinnedOpenOnOuterPointer, {
        passive: true,
      });
    }
    addListener(panel, "click", () => {
      if (!isPinnedOpen) {
        return;
      }
      isPinnedOpen = false;
      closeImmediately();
    });
    const cleanup = () => {
      clearCloseTimer();
      pointerInsideSources.clear();
      disposers.forEach((dispose) => dispose());
      floatingControlsInteractionCleanupMap.delete(wrapper);
    };
    floatingControlsInteractionCleanupMap.set(wrapper, cleanup);
    return cleanup;
  };
  const createCustomFloatingControls = () => {
    // 1. 如果自定义控件已存在，则直接退出
    if (document.getElementById("s1p-floating-controls-wrapper")) {
      return;
    }

    // 2. 从原生 #scrolltop 控件中搜集信息
    const originalContainer = document.getElementById("scrolltop");
    let replyAction = null;
    let returnAction = null;
    if (originalContainer) {
      const replyLink = originalContainer.querySelector("a.replyfast");
      if (replyLink) {
        replyAction = {
          href: replyLink.href,
          onclick: replyLink.onclick,
          title: replyLink.title,
        };
      }
      const returnLink = originalContainer.querySelector(
        "a.returnboard, a.returnlist"
      );
      if (returnLink) {
        returnAction = { href: returnLink.href, title: returnLink.title };
      }
    }

    // 3. 定义SVG图标
    const svgs =
      S1P_STATIC_ICONS.floatingControls &&
      typeof S1P_STATIC_ICONS.floatingControls === "object"
        ? S1P_STATIC_ICONS.floatingControls
        : {};

    // 4. 创建DOM结构
    const wrapper = document.createElement("div");
    wrapper.id = "s1p-floating-controls-wrapper";

    const handle = document.createElement("div");
    handle.id = "s1p-controls-handle";
    handle.tabIndex = 0;
    handle.setAttribute("role", "button");
    handle.setAttribute("aria-label", "展开或收起悬浮控件");
    handle.setAttribute("aria-expanded", "false");

    const panel = document.createElement("div");
    panel.id = "s1p-floating-controls";

    // 5. 创建按钮并添加到 panel 中
    const createButton = ({
      title,
      className = "",
      svg,
      href = null,
      onclick = null,
      useButton = false,
    }) => {
      const element = document.createElement(useButton ? "button" : "a");
      element.className = className;
      if (useButton) {
        element.type = "button";
      } else if (href) {
        element.href = href;
      }
      setCustomTooltip(element, title);
      setSanitizedIconHtml(element, svg);
      if (onclick) element.onclick = onclick;
      return element;
    };

    if (replyAction) {
      panel.appendChild(
        createButton({
          title: replyAction.title,
          svg: svgs.reply,
          href: replyAction.href,
          onclick: replyAction.onclick,
        })
      );
    }
    const scrollTopBtn = createButton({
      title: "返回顶部",
      className: "s1p-scroll-btn",
      svg: svgs.scrollTop,
      onclick: (e) => {
        e.preventDefault();
        window.scrollTo({
          top: 0,
          behavior: isS1pReducedMotionPreferred() ? "auto" : "smooth",
        });
      },
      useButton: true,
    });
    const scrollBottomBtn = createButton({
      title: "返回底部",
      className: "s1p-scroll-btn",
      svg: svgs.scrollBottom,
      onclick: (e) => {
        e.preventDefault();
        window.scrollTo({
          top: document.body.scrollHeight,
          behavior: isS1pReducedMotionPreferred() ? "auto" : "smooth",
        });
      },
      useButton: true,
    });
    panel.appendChild(scrollTopBtn);
    panel.appendChild(scrollBottomBtn);
    if (returnAction) {
      panel.appendChild(
        createButton({
          title: returnAction.title,
          svg: svgs.board,
          href: returnAction.href,
        })
      );
    }

    // 6. 组装并添加到页面
    wrapper.appendChild(panel);
    wrapper.appendChild(handle);
    document.body.appendChild(wrapper);
    bindFloatingControlsHoverInteraction(wrapper, handle, panel);
  };

  return {
    floatingControlsInteractionCleanupMap,
    createCustomFloatingControls,
  };
};
