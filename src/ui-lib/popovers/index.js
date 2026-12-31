export const createUiPopoversModule = ({
  DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS,
  GENERIC_TOOLTIP_TARGET_SELECTOR,
  LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID,
  HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE_ID,
  RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE_ID,
  SVG_ICON_CHECK,
  SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID,
  applyPostToolbarPopupScope,
  getS1pLayoutViewportHeight,
  getS1pLayoutViewportWidth,
  getUserTags,
  markAsPostToolbarPopup,
  refreshUserPostsOnPage,
  saveUserTags,
  setSanitizedIconHtml,
  showMessage,
}) => {
  const GENERIC_TOOLTIP_VIEWPORT_PADDING_PX = 10;
  const GENERIC_TOOLTIP_GAP_PX = 8;
  const GENERIC_TOOLTIP_KIND_COMPACT = "compact";
  const GENERIC_TOOLTIP_KIND_OVERFLOW = "overflow";
  const GENERIC_TOOLTIP_KIND_DOC = "doc";
  const GENERIC_TOOLTIP_POSITION_FLOATING = "floating";
  const GENERIC_TOOLTIP_POSITION_SIDE = "side";
  const GENERIC_TOOLTIP_TEMPLATE_WIDTH_CACHE_LIMIT = 24;
  const GENERIC_TOOLTIP_ANCHOR_HEALTHCHECK_MS = 160;
  const DEFAULT_GENERIC_TOOLTIP_BEHAVIOR = Object.freeze({
    position: GENERIC_TOOLTIP_POSITION_FLOATING,
    waitForFonts: false,
    preserveOnPopoverHover: false,
    constrainHeight: false,
    measureWidth: false,
    hideOnPointerEventsNone: false,
  });
  const LINK_OPEN_MODE_TOOLTIP_TEMPLATE = [
    {
      title: "打开行为",
      items: [
        {
          label: "关闭",
          body: "当前页打开。",
        },
        {
          label: "自动切换",
          body: "新标签页打开并立即切换。",
        },
        {
          label: "后台打开",
          body: "新标签页打开但不切换。",
        },
      ],
    },
    {
      title: "分类范围",
      items: [
        {
          index: "1.",
          label: "帖子/消息链接",
          body: "帖子列表、消息提醒区域。",
        },
        {
          index: "2.",
          label: "阅读进度跳转",
          body: "帖子列表里的阅读进度按钮。",
        },
        {
          index: "3.",
          label: "顶部导航/菜单链接",
          body: "顶部导航、下拉菜单、用户栏。",
        },
        {
          index: "4.",
          label: "帖子详情页链接（含自动补链）",
          body: "详情页楼层列表中的作者信息、正文、引用、自动补链等常规链接。",
        },
        {
          index: "5.",
          label: "其他论坛链接",
          body: "其余未命中前述分类的论坛链接，如设置页侧栏。",
        },
      ],
    },
  ];
  const HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE = [
    {
      title: "默认隐藏被系统屏蔽的楼层",
      items: [
        {
          label: "开启",
          body: "包含“作者被禁止或删除”“内容审核中”等提示的楼层会自动隐藏。",
        },
        {
          label: "关闭",
          body: "保留论坛原有显示状态；是否尝试还原由下方“还原屏蔽内容”决定。",
        },
      ],
    },
  ];
  const RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE = [
    {
      title: "还原屏蔽内容",
      items: [
        {
          label: "App 登录",
          body: "使用 Stage1st 账号登录 App 接口，支持填写安全提问，只保存 sid，不保存密码与安全提问答案。登录成功后显示“已登录”，可点击“登出并清理”清除本机登录态并恢复已还原楼层。",
        },
        {
          label: "还原被屏蔽楼层",
          body: "有 App 登录态时优先读取当前页，将系统屏蔽楼层原位替换为真实内容，保留原楼层结构与“封禁用户内容已还原”标识。",
        },
        {
          label: "无法打开的帖子",
          body: "页面没有正常楼层列表时（例如主题关闭提示页），尝试读取整页帖子并渲染；无登录态或 App 接口失败时回退移动版接口。",
        },
        {
          label: "失败或关闭时",
          body: "关闭开关会恢复原页面和原隐藏状态；接口失败、无登录态或解析失败时保持原样隐藏，不破坏正常页面。",
        },
      ],
    },
  ];
  const SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE = [
    {
      title: "检查时机",
      items: [
        {
          label: "关闭",
          body: "关闭额外自动拉取检查；每日首次同步、手动同步和自动推送仍按各自开关运行。",
        },
        {
          label: "每次加载",
          body: "每次打开论坛页面时执行一次安全同步检查，响应最快，但检查频率也最高。",
        },
        {
          label: "回到前台",
          body: "页面首次可见、标签页回到前台或从后退缓存恢复时，先轻量探测云端；只有确认有更新才继续安全同步。",
        },
      ],
    },
    {
      title: "区别说明",
      items: [
        {
          label: "每次加载",
          body: "适合希望打开页面就立刻校验云端状态的场景。",
        },
        {
          label: "回到前台",
          body: "更适合跨设备切换；持续可见页面的低频复查由同组子开关控制。",
        },
      ],
    },
  ];
  const initializeTaggingPopover = () => {
    let popover = document.getElementById("s1p-tag-popover-main");
    if (!popover) {
      popover = document.createElement("div");
      popover.id = "s1p-tag-popover-main";
      popover.className = "s1p-tag-popover";
      document.body.appendChild(popover);
    }
    markAsPostToolbarPopup(popover);

    // 确保主点击监听只绑定一次，避免 applyChanges 反复调用导致监听器累积。
    if (popover.dataset.s1pInitialized === "true") {
      return;
    }
    popover.dataset.s1pInitialized = "true";

    // --- [S1P-FIX START] 优化交互逻辑为“点击外部关闭” ---
    let currentAnchor = null; // 保存触发弹窗的锚点元素

    const closePopover = () => {
      popover.classList.remove("visible");
      // 移除全局点击监听器，避免内存泄漏
      document.removeEventListener("click", handleOutsideClick);
      currentAnchor = null;
    };

    const handleOutsideClick = (e) => {
      // 如果点击事件发生在弹窗内部，或者发生在触发弹窗的原始锚点上，则不关闭
      if (
        popover.contains(e.target) ||
        (currentAnchor && currentAnchor.contains(e.target))
      ) {
        return;
      }
      closePopover();
    };
    // --- [S1P-FIX END] ---

    const repositionPopover = (anchorElement) => {
      if (!anchorElement) return;
      const rect = anchorElement.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();

      let top = rect.bottom + window.scrollY + 5;
      let left = rect.left + window.scrollX;

      const layoutViewportWidth = getS1pLayoutViewportWidth();
      if (left + popoverRect.width > layoutViewportWidth - 10) {
        left = layoutViewportWidth - popoverRect.width - 10;
      }
      if (left < 10) {
        left = 10;
      }

      popover.style.top = `${top}px`;
      popover.style.left = `${left}px`;
    };

    const renderEditMode = (userName, userId, currentTag = "", currentColor = "") => {
      const colors = ["", "red", "orange", "yellow", "green", "blue", "purple"];
      const checkSvg = SVG_ICON_CHECK;

      // 生成历史标记列表（显示所有不同用户的标记，不去重）
      const allTags = getUserTags();
      const historyTags = Object.entries(allTags)
        .filter(([id]) => id !== userId) // 排除当前用户
        .map(([, data]) => data)
        .slice(0, 50); // 限制显示数量

      popover.textContent = "";

      const content = document.createElement("div");
      content.className = "s1p-popover-content";

      const header = document.createElement("div");
      header.className = "s1p-edit-mode-header";
      header.appendChild(document.createTextNode("为 "));

      const userNameHighlight = document.createElement("span");
      userNameHighlight.className = "s1p-username-highlight";
      userNameHighlight.textContent = String(userName ?? "");
      header.appendChild(userNameHighlight);
      header.appendChild(
        document.createTextNode(currentTag ? " 编辑标记" : " 添加标记")
      );
      content.appendChild(header);

      const textarea = document.createElement("textarea");
      textarea.className = "s1p-input s1p-textarea s1p-edit-mode-textarea";
      textarea.placeholder = "输入标记内容...";
      textarea.autocomplete = "off";
      textarea.value = String(currentTag ?? "");
      content.appendChild(textarea);

      const colorPicker = document.createElement("div");
      colorPicker.className = "s1p-color-picker";

      const colorPickerLabel = document.createElement("span");
      colorPickerLabel.className = "s1p-color-picker-label";
      colorPickerLabel.textContent = "标记颜色：";
      colorPicker.appendChild(colorPickerLabel);

      const colorOptions = document.createElement("div");
      colorOptions.className = "s1p-color-options";
      colors.forEach((color) => {
        const option = document.createElement("span");
        option.className = "s1p-color-option";
        option.dataset.color = color;
        if (color === currentColor) {
          option.classList.add("selected");
        }
        setSanitizedIconHtml(option, checkSvg);
        colorOptions.appendChild(option);
      });
      colorPicker.appendChild(colorOptions);
      content.appendChild(colorPicker);

      if (historyTags.length > 0) {
        const historyContainer = document.createElement("div");
        historyContainer.className = "s1p-history-tags-container";

        const historyLabel = document.createElement("div");
        historyLabel.className = "s1p-history-tags-label";
        historyLabel.textContent = `历史标记（${historyTags.length}）：`;
        historyContainer.appendChild(historyLabel);

        const historyList = document.createElement("div");
        historyList.className = "s1p-history-tags-list";
        historyTags.forEach((item) => {
          const tagValue = String(item?.tag ?? "");
          const colorValue = String(item?.color ?? "");
          const historyItem = document.createElement("span");
          historyItem.className = "s1p-history-tag-item";
          historyItem.dataset.tag = tagValue;
          historyItem.dataset.color = colorValue;
          historyItem.dataset.fullTag = tagValue;
          historyItem.textContent = tagValue;
          historyList.appendChild(historyItem);
        });
        historyContainer.appendChild(historyList);
        content.appendChild(historyContainer);
      }

      const actions = document.createElement("div");
      actions.className = "s1p-edit-mode-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "s1p-btn";
      cancelBtn.dataset.action = "cancel-edit";
      cancelBtn.textContent = "取消";
      actions.appendChild(cancelBtn);

      const saveBtn = document.createElement("button");
      saveBtn.className = "s1p-btn";
      saveBtn.dataset.action = "save";
      saveBtn.textContent = "保存";
      actions.appendChild(saveBtn);

      content.appendChild(actions);
      popover.appendChild(content);

      // 颜色选择器点击事件
      popover.querySelectorAll(".s1p-color-option").forEach((opt) => {
        opt.addEventListener("click", () => {
          popover
            .querySelectorAll(".s1p-color-option")
            .forEach((o) => o.classList.remove("selected"));
          opt.classList.add("selected");
        });
      });

      // 历史标记点击事件
      popover.querySelectorAll(".s1p-history-tag-item").forEach((item) => {
        item.addEventListener("click", () => {
          textarea.value = item.dataset.tag || "";

          // 同时更新颜色选择
          const color = item.dataset.color || "";
          popover.querySelectorAll(".s1p-color-option").forEach((opt) => {
            opt.classList.toggle("selected", opt.dataset.color === color);
          });

          textarea.focus();
        });
      });

      textarea.focus();
    };

    const show = (anchorElement, userId, userName) => {
      // --- [S1P-FIX START] 更新显示逻辑 ---
      // 如果弹窗已显示且由同一个锚点触发，则不执行任何操作（防止重复打开）
      if (
        popover.classList.contains("visible") &&
        currentAnchor === anchorElement
      ) {
        return;
      }

      currentAnchor = anchorElement; // 保存当前触发的锚点

      popover.dataset.userId = userId;
      popover.dataset.userName = userName;

      const userTags = getUserTags();
      const userTag = userTags[userId];
      renderEditMode(userName, userId, userTag?.tag || "", userTag?.color || "");

      popover.classList.add("visible");
      repositionPopover(anchorElement);

      // 延迟添加全局监听器，以防止触发弹窗的同一次点击事件立即将其关闭
      setTimeout(() => {
        document.addEventListener("click", handleOutsideClick);
      }, 0);
      // --- [S1P-FIX END] ---
    };

    popover.show = show;
    popover.hide = closePopover;
    popover.s1p_api = { show, hide: closePopover };

    popover.addEventListener("click", (e) => {
      const target = e.target.closest("button[data-action]");
      if (!target) return;

      const { userId, userName } = popover.dataset;
      const userTags = getUserTags();

      switch (target.dataset.action) {
        case "save":
          const newTag = popover.querySelector("textarea").value.trim();
          const selectedColorOpt = popover.querySelector(".s1p-color-option.selected");
          const newColor = selectedColorOpt ? selectedColorOpt.dataset.color : "";
          if (newTag) {
            userTags[userId] = {
              name: userName,
              tag: newTag,
              color: newColor,
              timestamp: Date.now(),
            };
          } else {
            delete userTags[userId];
          }
          saveUserTags(userTags);
          refreshUserPostsOnPage(userId);
          closePopover(); // [S1P-FIX] 改为调用新的关闭函数
          break;
        case "cancel-edit":
          closePopover(); // [S1P-FIX] 改为调用新的关闭函数
          break;
      }
    });
  };

  const initializeGenericDisplayPopover = () => {
    let popover = document.getElementById("s1p-generic-display-popover");
    if (!popover) {
      popover = document.createElement("div");
      popover.id = "s1p-generic-display-popover";
      popover.className = "s1p-generic-display-popover";
      document.body.appendChild(popover);
    }
    if (popover.dataset.s1pInitialized === "true") {
      return;
    }
    popover.dataset.s1pInitialized = "true";

    let showTimeout;
    let pendingShowToken = 0;
    let activeTooltipAnchor = null;
    let activeTooltipBehavior = null;
    let repositionRafId = 0;
    let anchorHealthCheckTimer = 0;
    let anchorMutationObserver = null;
    const tooltipTemplateDocCache = new Map();
    const templateMeasuredWidthCache = new Map();
    const pruneTemplateMeasuredWidthCache = () => {
      while (
        templateMeasuredWidthCache.size > GENERIC_TOOLTIP_TEMPLATE_WIDTH_CACHE_LIMIT
      ) {
        const oldestKey = templateMeasuredWidthCache.keys().next().value;
        if (!oldestKey) {
          break;
        }
        templateMeasuredWidthCache.delete(oldestKey);
      }
    };
    const clearTemplateMeasuredWidthCache = () => {
      templateMeasuredWidthCache.clear();
    };
    const tooltipVariantClassByKind = {
      [GENERIC_TOOLTIP_KIND_COMPACT]: "s1p-generic-display-popover-compact",
      [GENERIC_TOOLTIP_KIND_OVERFLOW]: "s1p-generic-display-popover-overflow",
      [GENERIC_TOOLTIP_KIND_DOC]: "s1p-generic-display-popover-doc",
    };
    const getTooltipTemplateId = (anchor) =>
      String(anchor?.dataset?.s1pTooltipTemplate || "").trim();
    const getTooltipMaxWidth = (anchor) =>
      String(anchor?.dataset?.s1pTooltipMaxWidth || "").trim();
    const getTooltipDefaultKind = (anchor) =>
      anchor?.classList?.contains("s1p-has-tooltip")
        ? GENERIC_TOOLTIP_KIND_COMPACT
        : GENERIC_TOOLTIP_KIND_OVERFLOW;
    const clearActiveTooltipContext = () => {
      activeTooltipAnchor = null;
      activeTooltipBehavior = null;
    };
    const setActiveTooltipContext = (anchor, behavior) => {
      activeTooltipAnchor = anchor instanceof Element ? anchor : null;
      activeTooltipBehavior = behavior || null;
    };
    const isTooltipPopoverVisible = () => popover.classList.contains("visible");
    const getActiveTooltipBehavior = () =>
      activeTooltipBehavior || resolveTooltipBehavior(activeTooltipAnchor);
    const cancelTooltipReposition = () => {
      if (!repositionRafId) {
        return;
      }
      cancelAnimationFrame(repositionRafId);
      repositionRafId = 0;
    };
    const stopTooltipAnchorMonitor = () => {
      if (anchorHealthCheckTimer) {
        clearTimeout(anchorHealthCheckTimer);
        anchorHealthCheckTimer = 0;
      }
      if (anchorMutationObserver) {
        anchorMutationObserver.disconnect();
        anchorMutationObserver = null;
      }
    };
    const isTooltipAnchorAvailable = (
      anchor,
      behavior = activeTooltipBehavior
    ) => {
      if (!(anchor instanceof Element) || !anchor.isConnected) {
        return false;
      }
      const computedStyle = window.getComputedStyle(anchor);
      if (
        computedStyle.display === "none" ||
        computedStyle.visibility === "hidden"
      ) {
        return false;
      }
      if (
        behavior?.hideOnPointerEventsNone &&
        computedStyle.pointerEvents === "none"
      ) {
        return false;
      }
      return anchor.getClientRects().length > 0;
    };
    const runTooltipAnchorHealthCheck = () => {
      if (!isTooltipPopoverVisible()) {
        return;
      }
      const behavior = getActiveTooltipBehavior();
      if (!isTooltipAnchorAvailable(activeTooltipAnchor, behavior)) {
        hide();
        return;
      }
      repositionActiveTooltip();
    };
    const scheduleTooltipAnchorHealthCheck = ({
      repeat = false,
      delayMs = GENERIC_TOOLTIP_ANCHOR_HEALTHCHECK_MS,
    } = {}) => {
      const normalizedDelayMs = Math.max(0, Number(delayMs) || 0);
      if (anchorHealthCheckTimer) {
        if (normalizedDelayMs > 0) {
          return;
        }
        clearTimeout(anchorHealthCheckTimer);
        anchorHealthCheckTimer = 0;
      }
      if (!isTooltipPopoverVisible() && normalizedDelayMs > 0) {
        return;
      }
      anchorHealthCheckTimer = setTimeout(() => {
        anchorHealthCheckTimer = 0;
        runTooltipAnchorHealthCheck();
        if (repeat && isTooltipPopoverVisible()) {
          scheduleTooltipAnchorHealthCheck({ repeat: true });
        }
      }, normalizedDelayMs);
    };
    const startTooltipAnchorMonitor = () => {
      stopTooltipAnchorMonitor();
      if (typeof MutationObserver === "function" && document.body) {
        anchorMutationObserver = new MutationObserver(() => {
          scheduleTooltipAnchorHealthCheck({ delayMs: 0 });
        });
        anchorMutationObserver.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "hidden", "aria-hidden"],
        });
      }
      scheduleTooltipAnchorHealthCheck({ repeat: true });
    };
    const buildTooltipDocFromTemplate = (templateSections = []) => {
      const doc = document.createElement("div");
      doc.className = "s1p-tooltip-doc";

      templateSections.forEach((sectionDescriptor) => {
        const section = document.createElement("section");
        section.className = "s1p-tooltip-doc-section";

        const title = document.createElement("div");
        title.className = "s1p-tooltip-doc-title";
        title.textContent = sectionDescriptor.title;
        section.appendChild(title);

        const list = document.createElement("div");
        list.className = "s1p-tooltip-doc-list";

        sectionDescriptor.items.forEach((itemDescriptor) => {
          const item = document.createElement("div");
          item.className = "s1p-tooltip-doc-item";

          const head = document.createElement("div");
          head.className = "s1p-tooltip-doc-item-head";

          if (itemDescriptor.index) {
            const index = document.createElement("span");
            index.className = "s1p-tooltip-doc-item-index";
            index.textContent = itemDescriptor.index;
            head.appendChild(index);
          }

          const label = document.createElement("span");
          label.className = "s1p-tooltip-doc-item-label";
          label.textContent = itemDescriptor.label;
          head.appendChild(label);
          item.appendChild(head);

          if (itemDescriptor.body) {
            const body = document.createElement("div");
            body.className = "s1p-tooltip-doc-item-body";
            body.textContent = itemDescriptor.body;
            item.appendChild(body);
          }

          list.appendChild(item);
        });

        section.appendChild(list);
        doc.appendChild(section);
      });
      return doc;
    };
    const getTooltipDocFromTemplate = (templateId, templateSections = []) => {
      if (!tooltipTemplateDocCache.has(templateId)) {
        tooltipTemplateDocCache.set(
          templateId,
          buildTooltipDocFromTemplate(templateSections)
        );
      }
      return tooltipTemplateDocCache.get(templateId);
    };
    const buildDocTooltipTemplateConfig = (templateId, templateSections) => ({
      kind: GENERIC_TOOLTIP_KIND_DOC,
      position: GENERIC_TOOLTIP_POSITION_SIDE,
      waitForFonts: true,
      preserveOnPopoverHover: true,
      constrainHeight: true,
      measureWidth: true,
      renderContent: () =>
        getTooltipDocFromTemplate(templateId, templateSections).cloneNode(true),
    });
    const tooltipTemplateConfigs = {
      [LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID]: buildDocTooltipTemplateConfig(
        LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID,
        LINK_OPEN_MODE_TOOLTIP_TEMPLATE
      ),
      [HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE_ID]:
        buildDocTooltipTemplateConfig(
          HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE_ID,
          HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE
        ),
      [RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE_ID]:
        buildDocTooltipTemplateConfig(
          RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE_ID,
          RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE
        ),
      [SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID]: buildDocTooltipTemplateConfig(
        SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID,
        SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE
      ),
    };
    const resolveTooltipBehavior = (anchor) => {
      const templateId = getTooltipTemplateId(anchor);
      const templateConfig = tooltipTemplateConfigs[templateId];
      const baseBehavior = {
        ...DEFAULT_GENERIC_TOOLTIP_BEHAVIOR,
        templateId,
        kind: getTooltipDefaultKind(anchor),
        maxWidth: getTooltipMaxWidth(anchor),
      };
      if (templateConfig) {
        return {
          ...baseBehavior,
          ...templateConfig,
        };
      }
      return baseBehavior;
    };
    const applyTooltipVariantClass = (kind) => {
      Object.values(tooltipVariantClassByKind).forEach((className) =>
        popover.classList.remove(className)
      );
      const variantClassName = tooltipVariantClassByKind[kind];
      if (variantClassName) {
        popover.classList.add(variantClassName);
      }
    };
    const resetTooltipPopoverPresentation = () => {
      stopTooltipAnchorMonitor();
      popover.classList.remove("visible");
      Object.values(tooltipVariantClassByKind).forEach((className) =>
        popover.classList.remove(className)
      );
      popover.style.display = "";
      popover.style.width = "";
      popover.style.maxWidth = "";
      popover.style.maxHeight = "";
      popover.scrollTop = 0;
      clearActiveTooltipContext();
      popover.replaceChildren();
    };
    const renderTooltipContent = (behavior, text) => {
      applyTooltipVariantClass(behavior.kind);
      if (typeof behavior.renderContent === "function") {
        popover.replaceChildren(behavior.renderContent());
        return;
      }
      popover.textContent = text;
    };
    const resolveTooltipWidthCacheKey = (behavior) => {
      if (!behavior?.measureWidth || !behavior.templateId) {
        return "";
      }
      return `${behavior.templateId}::${behavior.maxWidth}::${getS1pLayoutViewportWidth()}`;
    };
    const applyTooltipMeasuredWidth = (
      behavior,
      widthCacheKey,
      { forceRemeasure = false } = {}
    ) => {
      if (!behavior?.measureWidth) {
        popover.style.width = "";
        return;
      }
      if (!forceRemeasure) {
        const cachedWidth = widthCacheKey
          ? templateMeasuredWidthCache.get(widthCacheKey)
          : 0;
        if (cachedWidth) {
          popover.style.width = `${cachedWidth}px`;
          return;
        }
      }

      popover.style.width = "max-content";
      const measuredWidth = Math.ceil(popover.getBoundingClientRect().width);
      if (measuredWidth > 0) {
        popover.style.width = `${measuredWidth}px`;
        if (widthCacheKey) {
          templateMeasuredWidthCache.set(widthCacheKey, measuredWidth);
          pruneTemplateMeasuredWidthCache();
        }
      }
    };
    const applyTooltipHeightConstraint = (behavior) => {
      if (behavior?.constrainHeight) {
        popover.style.maxHeight = `${Math.max(
          120,
          window.innerHeight - GENERIC_TOOLTIP_VIEWPORT_PADDING_PX * 2
        )}px`;
        return;
      }
      popover.style.maxHeight = "";
    };
    const positionTooltipPopover = (anchor, behavior) => {
      const rect = anchor.getBoundingClientRect();
      const tooltipWidth = popover.offsetWidth;
      const tooltipHeight = popover.offsetHeight;
      const viewportPadding = GENERIC_TOOLTIP_VIEWPORT_PADDING_PX;
      const tooltipGap = GENERIC_TOOLTIP_GAP_PX;
      const shouldOpenAtSide =
        behavior?.position === GENERIC_TOOLTIP_POSITION_SIDE;
      const viewportTop = window.scrollY;
      const viewportLeft = window.scrollX;
      const layoutViewportWidth = getS1pLayoutViewportWidth();
      const layoutViewportHeight = getS1pLayoutViewportHeight();
      const viewportRight = viewportLeft + layoutViewportWidth;
      const viewportBottom = viewportTop + layoutViewportHeight;
      let top;
      let left;

      if (shouldOpenAtSide) {
        top =
          rect.top + window.scrollY + rect.height / 2 - tooltipHeight / 2;
        left = rect.right + window.scrollX + tooltipGap;

        if (left + tooltipWidth > viewportRight - viewportPadding) {
          left = rect.left + window.scrollX - tooltipWidth - tooltipGap;
        }
      } else {
        top = rect.top + window.scrollY - tooltipHeight - 6;
        left = rect.left + window.scrollX + rect.width / 2 - tooltipWidth / 2;

        if (top < window.scrollY + 6) {
          top = rect.bottom + window.scrollY + 6;
        }
      }

      const minTop = viewportTop + viewportPadding;
      const maxTop = viewportBottom - tooltipHeight - viewportPadding;
      const minLeft = viewportLeft + viewportPadding;
      const maxLeft = viewportRight - tooltipWidth - viewportPadding;

      top = Math.min(Math.max(top, minTop), Math.max(minTop, maxTop));
      left = Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft));
      popover.style.top = `${top}px`;
      popover.style.left = `${left}px`;
    };
    const applyTooltipLayout = (
      anchor,
      behavior,
      { forceRemeasure = false } = {}
    ) => {
      popover.style.maxWidth = behavior?.maxWidth || "";
      applyTooltipHeightConstraint(behavior);
      applyTooltipMeasuredWidth(
        behavior,
        resolveTooltipWidthCacheKey(behavior),
        { forceRemeasure }
      );
      positionTooltipPopover(anchor, behavior);
    };
    const showTooltipPopover = (anchor, text, showToken, behavior) => {
      if (
        showToken !== pendingShowToken ||
        !isTooltipAnchorAvailable(anchor, behavior)
      ) {
        return;
      }

      applyPostToolbarPopupScope(popover, anchor);
      const resolvedBehavior = behavior || resolveTooltipBehavior(anchor);
      renderTooltipContent(resolvedBehavior, text);

      popover.classList.remove("visible");
      popover.style.display = "block";
      popover.style.left = "0px";
      popover.style.top = "0px";
      popover.scrollTop = 0;
      setActiveTooltipContext(anchor, resolvedBehavior);
      applyTooltipLayout(anchor, resolvedBehavior, { forceRemeasure: true });

      requestAnimationFrame(() => {
        if (showToken !== pendingShowToken) {
          return;
        }
        popover.classList.add("visible");
        startTooltipAnchorMonitor();
      });
    };
    const maybeWaitForTooltipFonts = (behavior, callback) => {
      if (
        behavior?.waitForFonts &&
        document.fonts &&
        typeof document.fonts.ready?.then === "function" &&
        document.fonts.status !== "loaded"
      ) {
        document.fonts.ready.then(callback, callback);
        return;
      }
      callback();
    };
    const resolveTooltipTarget = (node) =>
      node instanceof Element ? node.closest(GENERIC_TOOLTIP_TARGET_SELECTOR) : null;
    const repositionActiveTooltip = ({ forceRemeasure = false } = {}) => {
      cancelTooltipReposition();
      repositionRafId = requestAnimationFrame(() => {
        repositionRafId = 0;
        if (!isTooltipPopoverVisible()) {
          return;
        }
        const behavior = getActiveTooltipBehavior();
        if (!isTooltipAnchorAvailable(activeTooltipAnchor, behavior)) {
          hide();
          return;
        }
        setActiveTooltipContext(activeTooltipAnchor, behavior);
        applyTooltipLayout(activeTooltipAnchor, behavior, { forceRemeasure });
      });
    };

    const show = (anchor, text, delay = 50) => {
      clearTimeout(showTimeout);
      const showToken = ++pendingShowToken;
      const behavior = resolveTooltipBehavior(anchor);
      showTimeout = setTimeout(() => {
        if (!isTooltipAnchorAvailable(anchor, behavior)) {
          return;
        }
        maybeWaitForTooltipFonts(behavior, () => {
          showTooltipPopover(anchor, text, showToken, behavior);
        });
      }, delay);
    };

    const hide = () => {
      pendingShowToken += 1;
      clearTimeout(showTimeout);
      cancelTooltipReposition();
      resetTooltipPopoverPresentation();
    };

    // [MODIFIED] Attach API to the element for external use
    if (!popover.s1p_api) {
      popover.s1p_api = { show, hide };
    }
    window.addEventListener("resize", () => {
      clearTemplateMeasuredWidthCache();
      repositionActiveTooltip({ forceRemeasure: true });
    });
    document.addEventListener("scroll", () => repositionActiveTooltip(), true);
    const resolveTooltipDelay = (target, isTooltip) => {
      if (!isTooltip) {
        return 50;
      }
      const configuredTooltipDelay = parseInt(
        String(target?.dataset?.s1pTooltipDelay || ""),
        10
      );
      if (!Number.isFinite(configuredTooltipDelay)) {
        return DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS;
      }
      return Math.max(0, configuredTooltipDelay);
    };

    // Keep existing listeners for user tags and add support for user remarks and history tags
    document.body.addEventListener("mouseover", (e) => {
      const target = resolveTooltipTarget(e.target);
      const tooltipText = target?.dataset?.fullTag;
      if (!target || !tooltipText) {
        return;
      }
      // 如果是文本展示类，则需要检测是否溢出；如果是强制工具提示类，则直接显示
      const isTooltip = target.classList.contains("s1p-has-tooltip");
      if (isTooltip || target.scrollWidth > target.clientWidth) {
        const delay = resolveTooltipDelay(target, isTooltip);
        show(target, tooltipText, delay);
      }
    });

    document.body.addEventListener("mouseout", (e) => {
      const target = resolveTooltipTarget(e.target);
      if (!target) {
        return;
      }
      const relatedTarget = e.relatedTarget;
      if (
        resolveTooltipBehavior(target).preserveOnPopoverHover &&
        relatedTarget instanceof Element &&
        (relatedTarget === popover || popover.contains(relatedTarget))
      ) {
        return;
      }
      if (
        relatedTarget instanceof Element &&
        (target === relatedTarget || target.contains(relatedTarget))
      ) {
        return;
      }
      const nextHoverTarget = resolveTooltipTarget(relatedTarget);
      if (nextHoverTarget === target) {
        return;
      }
      hide();
    });
    popover.addEventListener("mouseleave", (e) => {
      if (!activeTooltipBehavior?.preserveOnPopoverHover) {
        return;
      }
      const relatedTarget = e.relatedTarget;
      if (
        relatedTarget instanceof Element &&
        activeTooltipAnchor &&
        (relatedTarget === activeTooltipAnchor ||
          activeTooltipAnchor.contains(relatedTarget))
      ) {
        return;
      }
      hide();
    });
  };


  return {
    initializeTaggingPopover,
    initializeGenericDisplayPopover,
  };
};
