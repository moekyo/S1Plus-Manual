export const createUiNavbarModule = ({
  getS1pLayoutViewportWidth,
  NARROW_SCREEN_MAX_WIDTH_PX,
  setCustomTooltip,
  getSettings,
  updateNavbarSyncButton,
  createManagementModal,
  getSafeUrlAttributeValue,
  normalizeCustomNavLinks,
  getIsS1NuxEnabled,
}) => {
  let navbarLayoutDebugSnapshot = null;
  const S1P_NAV_CUSTOMIZED_HEADER_CLASS = "s1p-nav-customized-header";
  const S1P_NAV_CUSTOMIZED_ROOT_CLASS = "s1p-nav-customized-root";
  // 导航栏增强标记：由 initializeNavbar 在重建/追加 S1P 导航项的同一个任务内挂到
  // #nv 上，让 #nv > ul 的 flex 规则只在该任务之后生效，避免样式注入时先改一次
  // 原生导航栏、重建后再改一次。
  const S1P_NAV_ENHANCED_CLASS = "s1p-nav-enhanced";
  const S1P_NAV_CUSTOM_ITEM_CLASS = "s1p-nav-custom-item";
  const S1P_NAV_OVERFLOW_ID = "s1p-nav-overflow";
  const S1P_NAV_OVERFLOW_TOGGLE_ID = "s1p-nav-overflow-toggle";
  const S1P_NAV_OVERFLOW_MENU_ID = "s1p-nav-overflow-menu";
  const S1P_NAV_OVERFLOW_MENU_CLASS = "s1p-nav-overflow-menu";
  const S1P_NAV_OVERFLOW_MENU_VISIBLE_CLASS =
    "s1p-nav-overflow-menu-visible";
  const S1P_NAV_OVERFLOW_HIDDEN_ITEM_CLASS = "s1p-nav-overflow-hidden";
  const S1P_NAV_SEARCH_TOGGLE_ID = "s1p-nav-search-toggle";
  const S1P_NAV_SEARCH_POPOVER_ID = "s1p-nav-search-popover";
  const S1P_NAV_SEARCH_POPOVER_CLASS = "s1p-nav-search-popover";
  const S1P_NAV_SEARCH_POPOVER_VISIBLE_CLASS =
    "s1p-nav-search-popover-visible";
  const S1P_NAV_SEARCH_TOGGLE_VISIBLE_CLASS =
    "s1p-nav-search-toggle-visible";
  const S1P_NAV_SEARCH_COMPACT_MIN_WIDTH_PX = 132;
  // 测量态 class：只在读取“每个导航项自身需要多宽”时短暂挂载。
  // 该状态下禁止 flex 把导航项收缩成当前分配宽度，否则测量结果会退化成
  // “上一轮布局分配了多少”，布局判断就会自我证实。
  const S1P_NAV_MEASURING_CLASS = "s1p-nav-measuring";
  // 布局量化容差：需求宽度和可用宽度都由多个独立盒子累加而来，每个盒子在
  // 亚像素取整后都可能带来不足一个 CSS 像素的偏差；两个 CSS 像素是该累积偏差
  // 的保守上界（最大缩放下的设备像素量化）。落在这个区间内的缺口由导航行自身
  // 的溢出裁剪吸收（最多裁掉最后一个链接的右侧内边距），不触发“更多”重排。
  // 这是统一的布局量化单位，不是针对某个系统 / DPI / 浏览器缩放的补丁。
  const S1P_NAV_LAYOUT_EPSILON_PX = 2;
  let navbarCustomOverflowCleanup = null;
  // 布局诊断契约：最近一次 canonical 测量的「容器宽度 / 固定区域宽度 /
  // 可用宽度 / 实际渲染的导航宽度」。只用于验证 measurement 不存在系统性偏差，
  // 不参与任何判断。
  // 就地修改导航 DOM 的代码（同步按钮 / 同步指示器）通过这个通知入口请求重算，
  // 统一汇入同一个 scheduler，而不是自己调用 reconcile 或直接改写投影。
  let navbarLayoutReconcileRequest = null;
  const requestNavbarLayoutReconcile = () => {
    if (typeof navbarLayoutReconcileRequest === "function") {
      navbarLayoutReconcileRequest();
    }
  };

  /**
   * 读取元素当前的 computed style，取不到时返回 null（调用方必须按“未知”处理）。
   * @param {Element} element
   * @returns {CSSStyleDeclaration | null}
   */
  const readS1pNavbarComputedStyle = (element) => {
    if (!(element instanceof Element)) {
      return null;
    }
    const view = element.ownerDocument?.defaultView;
    if (!view || typeof view.getComputedStyle !== "function") {
      return null;
    }
    return view.getComputedStyle(element) || null;
  };

  /**
   * 读取元素的外框 / 内容框宽度。返回 null 表示该盒子当前没有可用的布局几何，
   * 调用方必须把 null 当作“未知”，而不是 0。
   * @param {Element} element
   * @param {{ inFlow?: boolean }} [options] inFlow 为真时忽略绝对/固定定位元素。
   * @returns {null | { width: number, height: number, inlineWidth: number, contentWidth: number, paddingInline: number, borderInline: number }}
   */
  const readS1pNavbarBoxWidth = (element, options = {}) => {
    if (!(element instanceof Element) || !element.isConnected) {
      return null;
    }
    const rect = element.getBoundingClientRect?.();
    const width = Number(rect?.width);
    const height = Number(rect?.height);
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      return null;
    }
    if (width <= 0 || height <= 0) {
      return null;
    }

    const parse = (value) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    let marginInline = 0;
    let paddingInline = 0;
    let borderInline = 0;
    let isPositioned = false;
    const view = element.ownerDocument?.defaultView;
    if (view && typeof view.getComputedStyle === "function") {
      const style = view.getComputedStyle(element);
      if (style) {
        marginInline = parse(style.marginLeft) + parse(style.marginRight);
        paddingInline = parse(style.paddingLeft) + parse(style.paddingRight);
        borderInline =
          parse(style.borderLeftWidth) + parse(style.borderRightWidth);
        isPositioned =
          style.position === "absolute" || style.position === "fixed";
      }
    }

    if (options.inFlow === true && isPositioned) {
      return null;
    }

    return {
      width,
      height,
      inlineWidth: width + marginInline,
      contentWidth: Math.max(0, width - paddingInline - borderInline),
      paddingInline,
      borderInline,
    };
  };

  /**
   * 在不依赖目标元素自身 flex 分配结果的前提下，计算它在 container 内联方向上
   * 实际可用的宽度：container 内容宽度减去沿途祖先的内边距 / 边框，再减去同一
   * 行内所有仍在文档流中的兄弟盒子。
   *
   * 返回诊断契约，便于验证「容器宽度 − 固定区域宽度 = 可用宽度 = 真实渲染宽度」：
   * @param {{ element: Element, container: Element }} params
   * @returns {null | { containerWidth: number, fixedRegionWidth: number, availableWidth: number }}
   */
  const measureS1pAvailableInlineWidth = ({ element, container }) => {
    if (!(element instanceof Element) || !(container instanceof Element)) {
      return null;
    }
    if (!element.isConnected || !container.isConnected) {
      return null;
    }
    const containerBox = readS1pNavbarBoxWidth(container);
    if (!containerBox) {
      return null;
    }

    let available = containerBox.contentWidth;
    let fixedRegionWidth = 0;
    let node = element;
    let guard = 0;
    while (node instanceof Element && node !== container) {
      if (guard++ > 32) {
        return null;
      }
      const parent = node.parentElement;
      if (!(parent instanceof Element)) {
        return null;
      }
      if (parent !== container) {
        const parentBox = readS1pNavbarBoxWidth(parent);
        if (parentBox) {
          const chromeWidth = parentBox.paddingInline + parentBox.borderInline;
          available -= chromeWidth;
          fixedRegionWidth += chromeWidth;
        }
      }
      for (const sibling of Array.from(parent.children || [])) {
        if (sibling === node || sibling.hidden) {
          continue;
        }
        const siblingBox = readS1pNavbarBoxWidth(sibling, { inFlow: true });
        if (siblingBox) {
          available -= siblingBox.inlineWidth;
          fixedRegionWidth += siblingBox.inlineWidth;
        }
      }
      node = parent;
    }

    return {
      containerWidth: containerBox.contentWidth,
      fixedRegionWidth,
      availableWidth: Math.max(0, available),
    };
  };

  /**
   * 选择本轮响应式布局策略（纯函数）。
   * NUX 窄屏接管优先于一切：此时既不做“更多”溢出，也不用未稳定测量做判断。
   *
   * @param {{ nuxCompact?: boolean, measurable?: boolean }} params
   * @returns {"nux-compact" | "unmeasured" | "responsive"}
   */
  const resolveS1pNavbarLayoutMode = ({ nuxCompact, measurable } = {}) => {
    if (nuxCompact === true) {
      return "nux-compact";
    }
    if (measurable !== true) {
      return "unmeasured";
    }
    return "responsive";
  };

  /**
   * 导航栏响应式布局决策（纯函数）。
   * 输入只来自 canonical 测量：导航项理论需求宽度、导航行可用宽度、固定保留区域。
   * 输出只是投影描述，不读取也不写入 DOM，因此同样的输入必然得到同样的结果。
   *
   * @param {{
   *   itemWidths?: number[],
   *   chromeWidth?: number,
   *   overflowToggleWidth?: number,
   *   availableWidth?: number,
   *   searchWidth?: number,
   *   searchToggleWidth?: number,
   *   searchCompactMinWidth?: number,
   *   epsilon?: number,
   * }} metrics
   * @returns {{
   *   mode: string, primaryCount: number, showOverflow: boolean,
   *   searchCollapsed: boolean, demandWidth: number, rowBudget: number,
   *   slackWidth: number, totalCount: number,
   * }}
   */
  const computeS1pNavbarLayoutProjection = (metrics = {}) => {
    const widths = Array.from(metrics.itemWidths || [], (value) =>
      Math.max(0, Number(value) || 0)
    );
    const totalCount = widths.length;
    const cumulative = [0];
    for (const width of widths) {
      cumulative.push(cumulative[cumulative.length - 1] + width);
    }

    const chromeWidth = Math.max(0, Number(metrics.chromeWidth) || 0);
    const overflowToggleWidth = Math.max(
      0,
      Number(metrics.overflowToggleWidth) || 0
    );
    const searchWidth = Math.max(0, Number(metrics.searchWidth) || 0);
    const rawSearchToggleWidth = Number(metrics.searchToggleWidth);
    const searchToggleWidth =
      Number.isFinite(rawSearchToggleWidth) && rawSearchToggleWidth > 0
        ? rawSearchToggleWidth
        : searchWidth;
    const compactMin = Math.max(
      0,
      Number(metrics.searchCompactMinWidth ?? S1P_NAV_SEARCH_COMPACT_MIN_WIDTH_PX) ||
        0
    );
    const tolerance = Math.max(0, Number(metrics.epsilon ?? S1P_NAV_LAYOUT_EPSILON_PX) || 0);

    // 搜索栏只有在自身可用宽度低于“仍可用的搜索”下限时才收缩成文字入口。
    // 收缩会把原搜索栏占用的宽度还给导航行，因此这份返还宽度进入同一预算，
    // 避免“先收起搜索、再把本可放下的链接塞进更多”。
    const searchCollapsed = searchWidth > 0 && searchWidth < compactMin;
    const releasedWidth = searchCollapsed
      ? Math.max(0, searchWidth - searchToggleWidth)
      : 0;
    const rowBudget = Math.max(0, Number(metrics.availableWidth) || 0) + releasedWidth;

    const demandFor = (count, withOverflowToggle) =>
      cumulative[count] + chromeWidth + (withOverflowToggle ? overflowToggleWidth : 0);
    const fits = (demand) => demand <= rowBudget + tolerance;

    let primaryCount = totalCount;
    if (!fits(demandFor(totalCount, false))) {
      // 从右侧最低优先级的链接开始收进“更多”，直到整行容纳得下。
      while (primaryCount > 0 && !fits(demandFor(primaryCount, true))) {
        primaryCount -= 1;
      }
    }

    const showOverflow = primaryCount < totalCount;
    const demandWidth = showOverflow
      ? demandFor(primaryCount, true)
      : demandFor(totalCount, false);

    return {
      mode: "responsive",
      primaryCount,
      showOverflow,
      searchCollapsed,
      demandWidth,
      rowBudget,
      slackWidth: rowBudget - demandWidth,
      totalCount,
    };
  };

  const teardownNavbarCustomOverflow = () => {
    if (typeof navbarCustomOverflowCleanup === "function") {
      const cleanup = navbarCustomOverflowCleanup;
      navbarCustomOverflowCleanup = null;
      cleanup();
    }

    document.getElementById(S1P_NAV_OVERFLOW_ID)?.remove();
    document
      .querySelectorAll(`#nv > ul > li.${S1P_NAV_CUSTOM_ITEM_CLASS}`)
      .forEach((item) => {
        item.hidden = false;
        item.classList.remove(S1P_NAV_OVERFLOW_HIDDEN_ITEM_CLASS);
        item.removeAttribute("aria-hidden");
      });
    document
      .querySelectorAll(`#nv.${S1P_NAV_CUSTOMIZED_ROOT_CLASS}`)
      .forEach((navRoot) =>
        navRoot.classList.remove(S1P_NAV_CUSTOMIZED_ROOT_CLASS)
      );
    document
      .querySelectorAll(`.${S1P_NAV_CUSTOMIZED_HEADER_CLASS}`)
      .forEach((headerRoot) =>
        headerRoot.classList.remove(S1P_NAV_CUSTOMIZED_HEADER_CLASS)
      );
  };

  const setupNavbarCustomOverflow = ({
    navUl,
    navRoot,
    headerRoot,
    customNavRecords,
    managerLink,
    searchBar,
  }) => {
    if (
      !(navUl instanceof HTMLUListElement) ||
      !Array.isArray(customNavRecords) ||
      customNavRecords.length === 0
    ) {
      return;
    }

    const customNavItems = customNavRecords.map((record) => record.item);

    navRoot?.classList.add(S1P_NAV_CUSTOMIZED_ROOT_CLASS);
    headerRoot?.classList.add(S1P_NAV_CUSTOMIZED_HEADER_CLASS);

    const hasSearchBar =
      searchBar instanceof Element && searchBar.parentNode instanceof Element;
    const searchBarParent = hasSearchBar ? searchBar.parentNode : null;
    const searchPlaceholder = hasSearchBar
      ? document.createElement("span")
      : null;
    const searchToggle = hasSearchBar
      ? document.createElement("a")
      : null;
    const searchPopover = hasSearchBar
      ? document.createElement("div")
      : null;
    const searchTypeMenu = hasSearchBar
      ? (searchBar.ownerDocument || document).getElementById?.(
          "scbar_type_menu"
        ) || null
      : null;
    let isSearchCollapsed = false;
    let isSearchOpen = false;
    let searchFrame = null;
    let searchTypeMenuOriginalParent = null;
    let searchTypeMenuOriginalNextSibling = null;
    let searchTypeMenuOriginalLeft = null;
    let searchTypeMenuOriginalTop = null;
    let searchTypeMenuStyleObserver = null;

    const getSearchTypeMenuNextSibling = (menu) => {
      const parent = menu?.parentNode;
      if (!parent || !parent.children) {
        return null;
      }
      const children = Array.from(parent.children);
      const index = children.indexOf(menu);
      return index >= 0 ? children[index + 1] || null : null;
    };

    const readSearchTypeMenuInlineStyle = (property) => {
      const style = searchTypeMenu?.style;
      if (!style || typeof style.getPropertyValue !== "function") {
        return null;
      }
      return {
        value: style.getPropertyValue(property),
        priority:
          typeof style.getPropertyPriority === "function"
            ? style.getPropertyPriority(property)
            : "",
      };
    };

    const restoreSearchTypeMenuInlineStyle = (property, saved) => {
      const style = searchTypeMenu?.style;
      if (!style || typeof style.setProperty !== "function") {
        return;
      }
      if (saved && saved.value) {
        style.setProperty(property, saved.value, saved.priority || "");
      } else if (typeof style.removeProperty === "function") {
        style.removeProperty(property);
      }
    };

    const enforceSearchTypeMenuPopoverStyle = () => {
      if (
        !searchTypeMenu ||
        !searchPopover ||
        searchTypeMenu.parentNode !== searchPopover
      ) {
        return;
      }
      const style = searchTypeMenu.style;
      if (!style || typeof style.setProperty !== "function") {
        return;
      }
      const left =
        typeof style.getPropertyValue === "function"
          ? style.getPropertyValue("left")
          : "";
      const leftPriority =
        typeof style.getPropertyPriority === "function"
          ? style.getPropertyPriority("left")
          : "";
      const top =
        typeof style.getPropertyValue === "function"
          ? style.getPropertyValue("top")
          : "";
      const topPriority =
        typeof style.getPropertyPriority === "function"
          ? style.getPropertyPriority("top")
          : "";
      if (
        left === "0px" &&
        leftPriority === "important" &&
        top === "100%" &&
        topPriority === "important"
      ) {
        return;
      }
      style.setProperty("left", "0px", "important");
      style.setProperty("top", "100%", "important");
    };

    const disconnectSearchTypeMenuStyleObserver = () => {
      if (searchTypeMenuStyleObserver) {
        searchTypeMenuStyleObserver.disconnect();
        searchTypeMenuStyleObserver = null;
      }
    };

    const moveSearchTypeMenuToPopover = () => {
      if (
        !searchTypeMenu ||
        !searchPopover ||
        searchTypeMenu.parentNode === searchPopover
      ) {
        return;
      }
      searchTypeMenuOriginalParent = searchTypeMenu.parentNode;
      searchTypeMenuOriginalNextSibling =
        getSearchTypeMenuNextSibling(searchTypeMenu);
      searchTypeMenuOriginalLeft = readSearchTypeMenuInlineStyle("left");
      searchTypeMenuOriginalTop = readSearchTypeMenuInlineStyle("top");
      searchPopover.appendChild(searchTypeMenu);
      enforceSearchTypeMenuPopoverStyle();
      disconnectSearchTypeMenuStyleObserver();
      if (typeof MutationObserver === "function") {
        searchTypeMenuStyleObserver = new MutationObserver(() => {
          enforceSearchTypeMenuPopoverStyle();
        });
        searchTypeMenuStyleObserver.observe(searchTypeMenu, {
          attributes: true,
          attributeFilter: ["style"],
        });
      }
    };

    const restoreSearchTypeMenuFromPopover = () => {
      disconnectSearchTypeMenuStyleObserver();
      if (!searchTypeMenu) {
        return;
      }
      if (
        searchTypeMenuOriginalLeft !== null ||
        searchTypeMenuOriginalTop !== null
      ) {
        restoreSearchTypeMenuInlineStyle("left", searchTypeMenuOriginalLeft);
        restoreSearchTypeMenuInlineStyle("top", searchTypeMenuOriginalTop);
      }
      if (searchTypeMenu.parentNode === searchPopover) {
        const originalParent = searchTypeMenuOriginalParent;
        const targetParent =
          originalParent && originalParent.isConnected !== false
            ? originalParent
            : searchBarParent && searchBarParent.isConnected !== false
              ? searchBarParent
              : searchBar?.parentNode || null;
        if (targetParent) {
          let reference = searchTypeMenuOriginalNextSibling;
          if (reference === searchPlaceholder) {
            reference = searchBar;
          }
          if (reference && reference.parentNode === targetParent) {
            targetParent.insertBefore(searchTypeMenu, reference);
          } else {
            targetParent.appendChild(searchTypeMenu);
          }
        }
      }
      searchTypeMenuOriginalParent = null;
      searchTypeMenuOriginalNextSibling = null;
      searchTypeMenuOriginalLeft = null;
      searchTypeMenuOriginalTop = null;
    };

    if (hasSearchBar && searchBarParent && searchPlaceholder && searchToggle) {
      searchPlaceholder.className = "s1p-nav-search-placeholder";
      searchPlaceholder.hidden = true;
      searchToggle.id = S1P_NAV_SEARCH_TOGGLE_ID;
      searchToggle.className = "s1p-nav-search-toggle";
      searchToggle.href = "javascript:void(0);";
      searchToggle.setAttribute("role", "button");
      searchToggle.setAttribute("aria-label", "展开搜索");
      searchToggle.setAttribute("aria-controls", S1P_NAV_SEARCH_POPOVER_ID);
      searchToggle.setAttribute("aria-expanded", "false");
      searchToggle.setAttribute("hidefocus", "true");
      searchToggle.textContent = "搜索";
      searchBarParent.insertBefore(searchToggle, searchBar);
      searchBarParent.insertBefore(searchPlaceholder, searchBar);
    }

    if (hasSearchBar && searchPopover) {
      searchPopover.id = S1P_NAV_SEARCH_POPOVER_ID;
      searchPopover.className = S1P_NAV_SEARCH_POPOVER_CLASS;
      searchPopover.setAttribute("role", "search");
      searchPopover.setAttribute("aria-label", "搜索");
      searchPopover.hidden = true;
      document.body.appendChild(searchPopover);
    }

    const overflowLi = document.createElement("li");
    overflowLi.id = S1P_NAV_OVERFLOW_ID;
    overflowLi.className = "s1p-nav-overflow";
    overflowLi.hidden = true;

    const overflowToggle = document.createElement("a");
    overflowToggle.id = S1P_NAV_OVERFLOW_TOGGLE_ID;
    overflowToggle.href = "javascript:void(0);";
    overflowToggle.textContent = "更多";
    overflowToggle.setAttribute("hidefocus", "true");
    overflowToggle.setAttribute("role", "button");
    overflowToggle.setAttribute("aria-haspopup", "menu");
    overflowToggle.setAttribute("aria-controls", S1P_NAV_OVERFLOW_MENU_ID);
    overflowToggle.setAttribute("aria-expanded", "false");
    overflowLi.appendChild(overflowToggle);

    const overflowMenu = document.createElement("div");
    overflowMenu.id = S1P_NAV_OVERFLOW_MENU_ID;
    overflowMenu.className = S1P_NAV_OVERFLOW_MENU_CLASS;
    overflowMenu.setAttribute("role", "menu");
    overflowMenu.setAttribute("aria-labelledby", S1P_NAV_OVERFLOW_TOGGLE_ID);
    overflowMenu.hidden = true;

    const overflowMenuLinks = customNavRecords.map((record) => {
      const menuLink = document.createElement("a");
      menuLink.href = record.href;
      menuLink.textContent = record.name;
      menuLink.setAttribute("role", "menuitem");
      menuLink.setAttribute("tabindex", "-1");
      menuLink.setAttribute("hidefocus", "true");
      menuLink.hidden = true;
      overflowMenu.appendChild(menuLink);
      return menuLink;
    });

    document.body.appendChild(overflowMenu);
    if (managerLink instanceof HTMLLIElement) {
      navUl.insertBefore(overflowLi, managerLink);
    } else {
      navUl.appendChild(overflowLi);
    }

    let layoutFrame = null;
    let disposed = false;
    let isMenuOpen = false;
    let menuFrame = null;
    let resizeObserver = null;

    const isElementVisibleInTree = (element) => {
      if (!(element instanceof Element) || !element.isConnected) {
        return false;
      }
      let current = element;
      while (current instanceof Element) {
        if (current.hidden) {
          return false;
        }
        current = current.parentElement;
      }
      return true;
    };

    const focusSafeNavigationTarget = () => {
      const candidates = [
        searchToggle,
        managerLink?.querySelector(":scope > a"),
        ...customNavItems.map((item) => item.querySelector(":scope > a")),
      ];
      const target = candidates.find((candidate) =>
        isElementVisibleInTree(candidate)
      );
      if (target) {
        target.focus();
        return;
      }
      document.activeElement?.blur?.();
    };

    const getVisibleOverflowMenuLinks = () =>
      overflowMenuLinks.filter((link) => !link.hidden);

    const focusOverflowMenuLink = (menuLink) => {
      if (
        !menuLink ||
        menuLink.hidden ||
        !isElementVisibleInTree(menuLink)
      ) {
        return;
      }
      menuLink.focus();
      menuLink.scrollIntoView?.({ block: "nearest" });
    };

    const moveOverflowMenuFocus = (direction) => {
      const visibleMenuLinks = getVisibleOverflowMenuLinks();
      if (visibleMenuLinks.length === 0) {
        return;
      }
      const currentIndex = visibleMenuLinks.indexOf(document.activeElement);
      const nextIndex =
        currentIndex === -1
          ? direction > 0
            ? 0
            : visibleMenuLinks.length - 1
          : (currentIndex + direction + visibleMenuLinks.length) %
            visibleMenuLinks.length;
      focusOverflowMenuLink(visibleMenuLinks[nextIndex]);
    };

    const setMenuOpen = (nextOpen, focusTarget = null) => {
      if (nextOpen === true && isSearchOpen) {
        setSearchPopoverOpen(false);
      }
      if (menuFrame !== null) {
        cancelAnimationFrame(menuFrame);
        menuFrame = null;
      }
      const shouldOpen =
        nextOpen === true &&
        !overflowLi.hidden &&
        getVisibleOverflowMenuLinks().length > 0;
      isMenuOpen = shouldOpen;
      overflowMenu.hidden = !shouldOpen;
      overflowMenu.classList.toggle(
        S1P_NAV_OVERFLOW_MENU_VISIBLE_CLASS,
        shouldOpen
      );
      overflowToggle.setAttribute(
        "aria-expanded",
        shouldOpen ? "true" : "false"
      );
      if (shouldOpen) {
        menuFrame = requestAnimationFrame(() => {
          menuFrame = null;
          if (!isMenuOpen) {
            return;
          }
          positionMenu();
          focusOverflowMenuLink(focusTarget);
        });
      }
    };

    const closeMenu = ({ restoreFocus = false } = {}) => {
      setMenuOpen(false);
      if (restoreFocus) {
        if (isElementVisibleInTree(overflowToggle)) {
          overflowToggle.focus();
        } else {
          focusSafeNavigationTarget();
        }
      }
    };

    overflowMenuLinks.forEach((menuLink) => {
      menuLink.addEventListener("click", closeMenu);
    });

    const positionMenu = () => {
      if (!isMenuOpen) {
        return;
      }

      const toggleRect = overflowToggle.getBoundingClientRect();
      const menuRect = overflowMenu.getBoundingClientRect();
      const layoutWidth = getS1pLayoutViewportWidth();
      const viewportHeight = Number(window.innerHeight) || 0;
      const viewportPadding = 8;
      const maxLeft = Math.max(
        viewportPadding,
        layoutWidth - menuRect.width - viewportPadding
      );
      const left = Math.min(
        Math.max(viewportPadding, toggleRect.left),
        maxLeft
      );
      let top = toggleRect.bottom + 4;
      if (
        viewportHeight > 0 &&
        top + menuRect.height > viewportHeight - viewportPadding &&
        toggleRect.top - menuRect.height - 4 >= viewportPadding
      ) {
        top = toggleRect.top - menuRect.height - 4;
      }

      overflowMenu.style.left = `${left}px`;
      overflowMenu.style.top = `${Math.max(viewportPadding, top)}px`;
    };

    const handleOverflowMenuKeydown = (event) => {
      if (!isMenuOpen) {
        return;
      }
      const visibleMenuLinks = getVisibleOverflowMenuLinks();
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          event.stopPropagation();
          moveOverflowMenuFocus(1);
          break;
        case "ArrowUp":
          event.preventDefault();
          event.stopPropagation();
          moveOverflowMenuFocus(-1);
          break;
        case "Home":
          event.preventDefault();
          event.stopPropagation();
          focusOverflowMenuLink(visibleMenuLinks[0]);
          break;
        case "End":
          event.preventDefault();
          event.stopPropagation();
          focusOverflowMenuLink(visibleMenuLinks[visibleMenuLinks.length - 1]);
          break;
        case "Escape":
          event.preventDefault();
          event.stopPropagation();
          closeMenu({ restoreFocus: true });
          break;
        case "Tab":
          closeMenu();
          break;
        default:
          break;
      }
    };

    overflowMenu.addEventListener("keydown", handleOverflowMenuKeydown);

    const positionSearchPopover = () => {
      if (!isSearchOpen || !searchToggle || !searchPopover) {
        return;
      }

      const toggleRect = searchToggle.getBoundingClientRect();
      const popoverRect = searchPopover.getBoundingClientRect();
      const layoutWidth = getS1pLayoutViewportWidth();
      const viewportHeight = Number(window.innerHeight) || 0;
      const viewportPadding = 8;
      const maxLeft = Math.max(
        viewportPadding,
        layoutWidth - popoverRect.width - viewportPadding
      );
      const left = Math.min(
        Math.max(viewportPadding, toggleRect.left),
        maxLeft
      );
      let top = toggleRect.bottom + 4;
      if (
        viewportHeight > 0 &&
        top + popoverRect.height > viewportHeight - viewportPadding &&
        toggleRect.top - popoverRect.height - 4 >= viewportPadding
      ) {
        top = toggleRect.top - popoverRect.height - 4;
      }

      searchPopover.style.left = `${left}px`;
      searchPopover.style.top = `${Math.max(viewportPadding, top)}px`;
    };

    const setSearchPopoverOpen = (nextOpen) => {
      if (nextOpen === true && isMenuOpen) {
        setMenuOpen(false);
      }
      if (searchFrame !== null) {
        cancelAnimationFrame(searchFrame);
        searchFrame = null;
      }
      const shouldOpen =
        nextOpen === true &&
        isSearchCollapsed &&
        searchToggle &&
        searchPopover;
      isSearchOpen = Boolean(shouldOpen);
      if (!searchToggle || !searchPopover) {
        return;
      }

      searchPopover.hidden = !isSearchOpen;
      searchPopover.classList.toggle(
        S1P_NAV_SEARCH_POPOVER_VISIBLE_CLASS,
        isSearchOpen
      );
      searchToggle.setAttribute(
        "aria-expanded",
        isSearchOpen ? "true" : "false"
      );
      if (isSearchOpen) {
        searchFrame = requestAnimationFrame(() => {
          searchFrame = null;
          if (!isSearchOpen) {
            return;
          }
          positionSearchPopover();
          searchBar?.querySelector("#scbar_txt")?.focus?.();
        });
      }
    };

    const closeSearchPopover = ({ restoreFocus = false } = {}) => {
      setSearchPopoverOpen(false);
      if (restoreFocus) {
        if (isElementVisibleInTree(searchToggle)) {
          searchToggle.focus();
        } else {
          focusSafeNavigationTarget();
        }
      }
    };

    const setSearchCollapsed = (nextCollapsed) => {
      if (
        !hasSearchBar ||
        !searchBarParent ||
        !searchPlaceholder ||
        !searchToggle ||
        !searchPopover
      ) {
        return;
      }

      const shouldCollapse = nextCollapsed === true;
      if (shouldCollapse === isSearchCollapsed) {
        return;
      }

      if (shouldCollapse) {
        closeSearchPopover();
        if (searchBar.parentNode === searchBarParent) {
          searchBarParent.replaceChild(searchPlaceholder, searchBar);
        }
        searchPopover.appendChild(searchBar);
        moveSearchTypeMenuToPopover();
        searchToggle.hidden = false;
        searchToggle.classList.add(S1P_NAV_SEARCH_TOGGLE_VISIBLE_CLASS);
        isSearchCollapsed = true;
        return;
      }

      closeSearchPopover();
      if (searchPlaceholder.parentNode) {
        searchPlaceholder.parentNode.replaceChild(searchBar, searchPlaceholder);
      } else {
        searchBarParent.appendChild(searchBar);
      }
      restoreSearchTypeMenuFromPopover();
      searchToggle.hidden = true;
      searchToggle.classList.remove(S1P_NAV_SEARCH_TOGGLE_VISIBLE_CLASS);
      isSearchCollapsed = false;
    };

    const setCustomNavItemVisibility = (item, isVisible) => {
      item.hidden = !isVisible;
      item.classList.toggle(
        S1P_NAV_OVERFLOW_HIDDEN_ITEM_CLASS,
        !isVisible
      );
      if (isVisible) {
        item.removeAttribute("aria-hidden");
      } else {
        item.setAttribute("aria-hidden", "true");
      }
    };

    const isNuxCompactNavbar = () =>
      getIsS1NuxEnabled() &&
      getS1pLayoutViewportWidth() > 0 &&
      getS1pLayoutViewportWidth() <= NARROW_SCREEN_MAX_WIDTH_PX;

    // --- 测量 ---------------------------------------------------------------
    // 所有测量都在 canonical 投影（全部链接展开、搜索栏展开）下进行，
    // 不读取任何由本模块写入的 hidden / class / style，
    // 因此同一环境下多次 reconcile 必然得到同一组输入。

    const measureNavbarSearchWidth = () => {
      const box = readS1pNavbarBoxWidth(searchBar);
      return box ? box.inlineWidth : 0;
    };

    // 搜索文字入口只在搜索栏折叠时参与布局，这里短暂投影一次取得它的真实宽度，
    // 用于把“折叠搜索后释放的宽度”计入同一份预算。
    // 返回 null 表示无法取得入口宽度——此时不假设任何释放宽度。
    const measureNavbarSearchToggleWidth = () => {
      if (!hasSearchBar || !searchToggle) {
        return null;
      }
      setSearchCollapsed(true);
      const box = readS1pNavbarBoxWidth(searchToggle);
      setSearchCollapsed(false);
      return box ? box.inlineWidth : null;
    };

    const measureNavbarLayout = () => {
      const container =
        headerRoot instanceof Element
          ? headerRoot
          : navRoot?.parentElement || null;
      const partition = measureS1pAvailableInlineWidth({
        element: navUl,
        container,
      });
      // 导航行在 canonical 状态下真实渲染出来的内容宽度，只作为契约校验与
      // 上限钳制，不作为主预算来源。
      const navRowBox = readS1pNavbarBoxWidth(navUl);
      const renderedNavbarWidth = navRowBox
        ? Math.max(0, navRowBox.contentWidth)
        : 0;
      const containerWidth = partition
        ? partition.containerWidth
        : renderedNavbarWidth;
      const fixedRegionWidth = partition ? partition.fixedRegionWidth : 0;

      // 分区模型只在 header 行真的是 flex / grid 容器时成立：否则兄弟盒子
      // 并不共享同一行内预算，退回真实渲染宽度。
      const containerDisplay = readS1pNavbarComputedStyle(container)?.display || "";
      const partitionApplies =
        Boolean(partition) &&
        partition.availableWidth > 0 &&
        (containerDisplay === "" || /flex|grid/.test(containerDisplay));

      let availableWidth;
      if (!partitionApplies) {
        availableWidth = renderedNavbarWidth;
      } else {
        availableWidth = partition.availableWidth;
        // 契约钳制：真实渲染宽度比分区预算更小时（主题引入了未建模的 gap /
        // margin / max-width 等），以真实几何为准，避免高估预算导致裁剪。
        if (renderedNavbarWidth > 0 && renderedNavbarWidth < availableWidth) {
          availableWidth = renderedNavbarWidth;
        }
      }
      if (!Number.isFinite(availableWidth) || availableWidth < 0) {
        availableWidth = 0;
      }

      const searchWidth = hasSearchBar ? measureNavbarSearchWidth() : 0;

      // 测量态：把导航项按自身内容宽度参与布局，避免 flex 收缩把
      // “需求宽度”压成当前分配宽度。
      const measuringTarget = navRoot instanceof Element ? navRoot : container;
      measuringTarget?.classList.add(S1P_NAV_MEASURING_CLASS);
      const previousOverflowHidden = overflowLi.hidden;
      overflowLi.hidden = false;

      const itemWidths = customNavItems.map((item) => {
        const box = readS1pNavbarBoxWidth(item);
        return box ? box.inlineWidth : 0;
      });

      let chromeWidth = 0;
      let overflowToggleWidth = 0;
      for (const child of Array.from(navUl.children || [])) {
        if (child === overflowLi) {
          const box = readS1pNavbarBoxWidth(child);
          overflowToggleWidth = box ? box.inlineWidth : 0;
          continue;
        }
        if (customNavItems.includes(child) || child.hidden) {
          continue;
        }
        const box = readS1pNavbarBoxWidth(child);
        if (box) {
          chromeWidth += box.inlineWidth;
        }
      }

      overflowLi.hidden = previousOverflowHidden;
      measuringTarget?.classList.remove(S1P_NAV_MEASURING_CLASS);

      const searchToggleWidth =
        searchWidth > 0 && searchWidth < S1P_NAV_SEARCH_COMPACT_MIN_WIDTH_PX
          ? measureNavbarSearchToggleWidth()
          : 0;
      const measurable =
        availableWidth > 0 && itemWidths.some((width) => width > 0);

      const metrics = {
        measurable,
        availableWidth,
        itemWidths,
        chromeWidth,
        overflowToggleWidth,
        searchWidth,
        searchToggleWidth,
        // 诊断契约（不参与判断）
        containerWidth,
        fixedRegionWidth,
        renderedNavbarWidth,
        partitionApplies,
      };
      navbarLayoutDebugSnapshot = { ...metrics };
      return metrics;
    };

    // --- 投影 ---------------------------------------------------------------
    // DOM 只是最终结果的展示层：这里是唯一写入导航项 hidden / class 的地方。
    // 进入下一轮判断前会先归一化回 canonical 投影，所以写入结果不会成为输入。

    const resetNavbarProjectionToCanonical = () => {
      customNavItems.forEach((item, index) => {
        setCustomNavItemVisibility(item, true);
        if (overflowMenuLinks[index]) {
          overflowMenuLinks[index].hidden = true;
        }
      });
      overflowLi.hidden = true;
      setSearchCollapsed(false);
      closeMenu();
    };

    const projectNavbarLayout = (projection) => {
      customNavItems.forEach((item, index) => {
        const isPrimary = index < projection.primaryCount;
        setCustomNavItemVisibility(item, isPrimary);
        if (overflowMenuLinks[index]) {
          overflowMenuLinks[index].hidden = isPrimary;
        }
      });
      overflowLi.hidden = projection.showOverflow !== true;
      setSearchCollapsed(projection.searchCollapsed === true);
      if (overflowLi.hidden) {
        closeMenu();
      }
    };

    const repairFocusAfterReconcile = ({
      activeElement,
      wasOverflowFocused,
      wasSearchFocused,
    }) => {
      if (
        !activeElement ||
        isElementVisibleInTree(document.activeElement)
      ) {
        return;
      }
      if (wasSearchFocused && isElementVisibleInTree(searchToggle)) {
        searchToggle.focus();
        return;
      }
      if (wasOverflowFocused && isElementVisibleInTree(overflowToggle)) {
        overflowToggle.focus();
        return;
      }
      focusSafeNavigationTarget();
    };

    // --- 单一调度入口 -------------------------------------------------------
    // 初始化 / resize / ResizeObserver / 字体完成 / 设置变化 全部汇聚到这里，
    // 不存在第二个直接改写导航 DOM 状态的入口。

    const reconcile = () => {
      layoutFrame = null;
      if (disposed || !navUl.isConnected) {
        return;
      }

      const activeElement = document.activeElement;
      const wasOverflowFocused =
        overflowLi.contains(activeElement) || overflowMenu.contains(activeElement);
      const wasSearchFocused =
        searchToggle?.contains(activeElement) ||
        searchPopover?.contains(activeElement);

      // 1) canonical 归一化：DOM 只反映上一轮决策，绝不作为本轮输入。
      resetNavbarProjectionToCanonical();

      // 2) canonical 测量：需求宽度、可用宽度、固定保留区域。
      const metrics = measureNavbarLayout();

      // 3) 响应式决策。
      const mode = resolveS1pNavbarLayoutMode({
        nuxCompact: isNuxCompactNavbar(),
        measurable: metrics.measurable,
      });
      let projection;
      if (mode === "nux-compact") {
        // NUX 在 909px 以下有自己的悬浮快捷入口。此处只让它接管全部自定义链接，
        // 避免第二套“更多”入口与 NUX 的窄屏交互叠加。
        projection = {
          mode,
          primaryCount: customNavItems.length,
          showOverflow: false,
          searchCollapsed:
            metrics.searchWidth > 0 &&
            metrics.searchWidth < S1P_NAV_SEARCH_COMPACT_MIN_WIDTH_PX,
          totalCount: customNavItems.length,
        };
      } else if (mode === "unmeasured") {
        // 布局尚未稳定（首帧 / 未附加 / 无几何信息）：先给出保守投影，
        // 不让未展开的链接把搜索栏挤出可视区域；稳定后的调度会给出最终结果。
        projection = {
          mode,
          primaryCount: 0,
          showOverflow: customNavItems.length > 0,
          searchCollapsed: false,
          totalCount: customNavItems.length,
        };
      } else {
        projection = { ...computeS1pNavbarLayoutProjection(metrics), mode };
      }

      // 4) 投影到 DOM。
      projectNavbarLayout(projection);
      repairFocusAfterReconcile({
        activeElement,
        wasOverflowFocused,
        wasSearchFocused,
      });
      return projection;
    };

    const scheduleReconcile = () => {
      if (disposed || layoutFrame !== null) {
        return;
      }
      layoutFrame = requestAnimationFrame(reconcile);
    };

    // 注册统一通知入口：就地修改导航 DOM 的代码只需请求重算，
    // 不需要、也不允许自己调用 reconcile / projectNavbarLayout。
    navbarLayoutReconcileRequest = scheduleReconcile;

    // 字体加载完成会改变文本的固有宽度，必须重新测量，而不是等一个固定超时。
    const handleFontsLoadingDone = () => scheduleReconcile();
    if (
      document.fonts &&
      typeof document.fonts.addEventListener === "function"
    ) {
      document.fonts.addEventListener("loadingdone", handleFontsLoadingDone);
    }
    const fontsReadyPromise =
      document.fonts && typeof document.fonts.ready?.then === "function"
        ? document.fonts.ready
        : null;
    if (fontsReadyPromise) {
      fontsReadyPromise.then(
        () => scheduleReconcile(),
        () => scheduleReconcile()
      );
    }

    const handleDocumentClick = (event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        (overflowLi.contains(target) ||
          overflowMenu.contains(target) ||
          searchToggle?.contains(target) ||
          searchPopover?.contains(target))
      ) {
        return;
      }
      closeMenu();
      closeSearchPopover();
    };

    const handleDocumentKeydown = (event) => {
      if (event.key === "Escape") {
        closeMenu({
          restoreFocus: overflowMenu.contains(document.activeElement),
        });
        closeSearchPopover({
          restoreFocus: searchPopover?.contains(document.activeElement),
        });
      }
    };

    const handleSearchToggleClick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      setSearchPopoverOpen(!isSearchOpen);
    };

    const handleSearchToggleKeydown = (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setSearchPopoverOpen(true);
      }
    };

    overflowToggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(!isMenuOpen);
    });
    overflowToggle.addEventListener("keydown", (event) => {
      if (
        event.key === "ArrowDown" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        setMenuOpen(true, getVisibleOverflowMenuLinks()[0]);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const visibleMenuLinks = getVisibleOverflowMenuLinks();
        setMenuOpen(true, visibleMenuLinks[visibleMenuLinks.length - 1]);
      }
    });
    searchToggle?.addEventListener("click", handleSearchToggleClick);
    searchToggle?.addEventListener("keydown", handleSearchToggleKeydown);
    window.addEventListener("resize", scheduleReconcile);
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleDocumentKeydown);

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(scheduleReconcile);
      resizeObserver.observe(navUl);
      if (headerRoot instanceof Element) {
        resizeObserver.observe(headerRoot);
      }
    }

    navbarCustomOverflowCleanup = () => {
      disposed = true;
      const activeElement = document.activeElement;
      const activeElementOwnedByCleanup =
        overflowLi.contains(activeElement) ||
        overflowMenu.contains(activeElement) ||
        searchToggle?.contains(activeElement);
      if (layoutFrame !== null) {
        cancelAnimationFrame(layoutFrame);
        layoutFrame = null;
      }
      if (menuFrame !== null) {
        cancelAnimationFrame(menuFrame);
        menuFrame = null;
      }
      if (searchFrame !== null) {
        cancelAnimationFrame(searchFrame);
        searchFrame = null;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (navbarLayoutReconcileRequest === scheduleReconcile) {
        navbarLayoutReconcileRequest = null;
      }
      navbarLayoutDebugSnapshot = null;
      if (
        document.fonts &&
        typeof document.fonts.removeEventListener === "function"
      ) {
        document.fonts.removeEventListener(
          "loadingdone",
          handleFontsLoadingDone
        );
      }
      window.removeEventListener("resize", scheduleReconcile);
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("keydown", handleDocumentKeydown);
      searchToggle?.removeEventListener("click", handleSearchToggleClick);
      searchToggle?.removeEventListener("keydown", handleSearchToggleKeydown);
      overflowMenu.removeEventListener("keydown", handleOverflowMenuKeydown);
      setSearchCollapsed(false);
      searchPlaceholder?.remove();
      searchToggle?.remove();
      searchPopover?.remove();
      overflowMenu.remove();
      overflowLi.remove();
      if (
        activeElementOwnedByCleanup &&
        !isElementVisibleInTree(document.activeElement)
      ) {
        focusSafeNavigationTarget();
      }
      navRoot?.classList.remove(S1P_NAV_CUSTOMIZED_ROOT_CLASS);
      headerRoot?.classList.remove(S1P_NAV_CUSTOMIZED_HEADER_CLASS);
    };

    // 首帧同步投影：在浏览器绘制前给出保守结果，避免所有自定义链接把搜索栏
    // 挤出可视区域。随后由同一个调度入口接收 rAF / ResizeObserver / 字体完成
    // 信号，在布局稳定后给出最终协调结果。
    reconcile();
    scheduleReconcile();
  };

  const normalizeNavHrefMatchKey = (hrefValue) => {
    const safeHref = getSafeUrlAttributeValue(hrefValue, { allowEmpty: false });
    if (!safeHref) {
      return "";
    }

    try {
      const parsedUrl = new URL(safeHref, window.location.origin);
      const normalizedPathname = String(parsedUrl.pathname || "").replace(/^\/+/, "");
      const pathWithQuery = `${normalizedPathname}${parsedUrl.search}`;
      return pathWithQuery || parsedUrl.href;
    } catch (error) {
      return safeHref;
    }
  };

  let nativeNavLiTemplateMap = null;
  const captureNativeNavLiTemplates = (navUl) => {
    if (!(navUl instanceof HTMLUListElement)) {
      return;
    }
    if (
      nativeNavLiTemplateMap instanceof Map &&
      nativeNavLiTemplateMap.size > 0
    ) {
      return;
    }

    const templateMap = new Map();
    navUl.querySelectorAll(":scope > li").forEach((li) => {
      if (!(li instanceof HTMLLIElement)) {
        return;
      }
      if (
        li.id === "s1p-nav-link" ||
        li.id === "s1p-nav-sync-btn" ||
        li.id === "s1p-nav-auto-sync-indicator" ||
        li.id === "s1p-nav-sync-sticky-alert"
      ) {
        return;
      }

      const anchor = li.querySelector(":scope > a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }

      [anchor.getAttribute("href"), anchor.href].forEach((hrefCandidate) => {
        const key = normalizeNavHrefMatchKey(hrefCandidate);
        if (key && !templateMap.has(key)) {
          templateMap.set(key, li.cloneNode(true));
        }
      });
    });

    nativeNavLiTemplateMap = templateMap;
  };

  const resolveNativeNavLiTemplateByHref = (hrefValue) => {
    if (
      !(nativeNavLiTemplateMap instanceof Map) ||
      nativeNavLiTemplateMap.size === 0
    ) {
      return null;
    }

    const key = normalizeNavHrefMatchKey(hrefValue);
    return key ? nativeNavLiTemplateMap.get(key) || null : null;
  };

  const ensureMyThreadsQuickLink = () => {
    const userMenuRoot = document.querySelector("#um");
    if (!userMenuRoot) {
      return;
    }

    const isLoggedIn = Boolean(
      userMenuRoot.querySelector('a[href^="member.php?mod=logging&action=logout"]') ||
      userMenuRoot.querySelector("strong.vwmy a")
    );
    if (!isLoggedIn) {
      const staleLink = userMenuRoot.querySelector("#s1p-my-threads-link");
      staleLink?.remove();
      // #um 是导航行测量里的固定保留区域，宽度变化后必须请求重新测量。
      if (staleLink) {
        requestNavbarLayoutReconcile();
      }
      return;
    }

    const threadListUrl = "https://stage1st.com/2b/home.php?mod=space&do=thread&view=me";
    const baseContainer = userMenuRoot.querySelector("p") || userMenuRoot;
    const existingLink = userMenuRoot.querySelector("#s1p-my-threads-link");
    const wasAttachedToBaseContainer =
      existingLink instanceof HTMLAnchorElement &&
      existingLink.parentElement === baseContainer;

    const threadLink = existingLink || document.createElement("a");
    if (!existingLink) {
      threadLink.id = "s1p-my-threads-link";
      threadLink.textContent = "帖子";
      threadLink.setAttribute("hidefocus", "true");
    }
    setCustomTooltip(threadLink, "查看我的帖子");
    if (threadLink.getAttribute("href") !== threadListUrl) {
      threadLink.setAttribute("href", threadListUrl);
    }

    const preferredAnchor = baseContainer.querySelector(
      'a[href="home.php?mod=spacecp"], #loginstatus, #myprompt, #pm_ntc'
    );
    if (preferredAnchor && preferredAnchor !== threadLink) {
      baseContainer.insertBefore(threadLink, preferredAnchor);
    } else if (threadLink.parentElement !== baseContainer) {
      baseContainer.appendChild(threadLink);
    }

    if (!wasAttachedToBaseContainer) {
      requestNavbarLayoutReconcile();
    }
  };

  const initializeNavbar = () => {
    const settings = getSettings();
    const navUl = document.querySelector("#nv > ul");
    teardownNavbarCustomOverflow();
    if (!navUl) return;
    captureNativeNavLiTemplates(navUl);
    const navRoot = navUl.closest("#nv");
    navRoot?.classList.add(S1P_NAV_ENHANCED_CLASS);
    const headerRoot =
      document.querySelector("#hd > .wp") || navUl.closest("#hd .wp");

    const createManagerLink = () => {
      const li = document.createElement("li");
      li.id = "s1p-nav-link";
      const a = document.createElement("a");
      a.href = "javascript:void(0);";
      a.textContent = "S1 Plus 设置";
      a.addEventListener("click", createManagementModal);
      li.appendChild(a);
      return li;
    };

    document.getElementById("s1p-nav-link")?.remove();
    document.getElementById("s1p-nav-sync-btn")?.remove();
    document.getElementById("s1p-nav-auto-sync-indicator")?.remove();
    document.getElementById("s1p-nav-sync-sticky-alert")?.remove();

    if (settings.enableNavCustomization) {
      navUl.textContent = "";
      const usedTemplateIds = new Set();
      const normalizedCustomNavLinks = normalizeCustomNavLinks(
        settings.customNavLinks
      );
      const canonicalCustomNavRecords = [];
      normalizedCustomNavLinks.forEach((link) => {
        const linkName = String(link?.name ?? "").trim();
        const linkHref = getSafeUrlAttributeValue(link?.href, {
          allowEmpty: false,
        });
        if (!linkName || !linkHref) return;

        const nativeTemplate = resolveNativeNavLiTemplateByHref(linkHref);
        let li = null;
        if (nativeTemplate instanceof HTMLLIElement) {
          li = nativeTemplate.cloneNode(true);
          const templateId = String(li.id || "").trim();
          if (templateId) {
            if (usedTemplateIds.has(templateId)) {
              li.removeAttribute("id");
            } else {
              usedTemplateIds.add(templateId);
            }
          }
        }

        if (!(li instanceof HTMLLIElement)) {
          li = document.createElement("li");
        }

        let a = li.querySelector(":scope > a");
        if (!(a instanceof HTMLAnchorElement)) {
          li.textContent = "";
          a = document.createElement("a");
          li.appendChild(a);
        }

        li.classList.add(S1P_NAV_CUSTOM_ITEM_CLASS);
        a.href = linkHref;
        a.textContent = linkName;
        a.setAttribute("hidefocus", "true");
        li.classList.toggle("a", window.location.href.includes(linkHref));
        navUl.appendChild(li);
        canonicalCustomNavRecords.push({
          item: li,
          name: linkName,
          href: linkHref,
        });
      });
      navUl.appendChild(createManagerLink());
      updateNavbarSyncButton();
      if (canonicalCustomNavRecords.length > 0) {
        setupNavbarCustomOverflow({
          navUl,
          navRoot,
          headerRoot,
          customNavRecords: canonicalCustomNavRecords,
          managerLink: document.getElementById("s1p-nav-link"),
          searchBar: document.getElementById("scbar"),
        });
      }
      return;
    }
    navUl.appendChild(createManagerLink());
    updateNavbarSyncButton();
  };

  return {
    S1P_NAV_LAYOUT_EPSILON_PX,
    requestNavbarLayoutReconcile,
    readS1pNavbarBoxWidth,
    measureS1pAvailableInlineWidth,
    resolveS1pNavbarLayoutMode,
    computeS1pNavbarLayoutProjection,
    teardownNavbarCustomOverflow,
    setupNavbarCustomOverflow,
    ensureMyThreadsQuickLink,
    initializeNavbar,
    getNavbarLayoutDebugSnapshot: () => navbarLayoutDebugSnapshot,
  };
};
