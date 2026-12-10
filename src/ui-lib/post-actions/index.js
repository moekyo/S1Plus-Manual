export const createUiPostActionsModule = ({
  TOOLBAR_ICONS,
  blockPost,
  blockUser,
  buildBookmarkContentPreview,
  buildConfirmationMarkup,
  buildUserBlockConfirmText,
  createInlineConfirmMenu,
  dismissToolbarSecondaryPopups,
  extractUidFromSpaceUrl,
  getBlockedPosts,
  getBlockedUsers,
  getBookmarkedReplies,
  getCurrentLoggedInUid,
  getPostTableById,
  getS1pLayoutViewportWidth,
  getSettings,
  getUserTags,
  markAsPostToolbarPopup,
  normalizeNumericId,
  normalizeUsernameInput,
  parsePostFloorFromTable,
  refreshUserPostsOnPage,
  saveBookmarkedReplies,
  saveUserTags,
  setSanitizedIconHtml,
  showMessage,
  showUserBlockResultMessage,
  unblockUser,
}) => {
  const resetAuthiLayoutState = (authiDiv) => {
    if (!authiDiv) return;

    authiDiv.classList.remove("s1p-authi-layout");

    const piContainer = authiDiv.closest(".pi");
    if (!piContainer) return;

    piContainer.classList.remove("s1p-authi-layout");

    const spacer = piContainer.querySelector(".s1p-layout-spacer");
    if (spacer) {
      spacer.remove();
    }

    const floorNumberEl = piContainer.querySelector("strong.s1p-layout-ready");
    if (floorNumberEl) {
      floorNumberEl.classList.remove("s1p-layout-ready");
    }
  };

  const detachAuthiContainer = (container) => {
    if (!container) return;

    const parent = container.parentElement;
    const authiDiv = container.querySelector(".authi");
    if (authiDiv && parent) {
      const actionsWrapper = container.querySelector(".s1p-authi-actions-wrapper");
      if (actionsWrapper) {
        actionsWrapper.querySelectorAll("a:not(.s1p-authi-action)").forEach((link) => {
          authiDiv.appendChild(link);
        });
      }
      // 将原生 .authi 元素移回其原始位置（即总容器的前面）
      parent.insertBefore(authiDiv, container);
      resetAuthiLayoutState(authiDiv);
    }
    // 彻底移除脚本创建的总容器，这样里面的脚本按钮（.s1p-authi-actions-wrapper）也会一并被移除
    container.remove();
  };

  const refreshAllAuthiActions = () => {
    // 遍历每个由脚本创建的、用于包裹原生按钮和脚本按钮的总容器
    document.querySelectorAll(".s1p-authi-container").forEach(detachAuthiContainer);

    // 在完成彻底的清理后，重新调用主函数，根据当前最新的设置来添加按钮
    addActionsToPostFooter();
  };

  const refreshSinglePostActions = (postId) => {
    const postTable = getPostTableById(postId);
    if (!postTable) return;

    const container = postTable.querySelector(".s1p-authi-container");
    detachAuthiContainer(container);
    addActionsToSinglePost(postTable);
  };

  const createTagDeleteConfirmMenu = (anchorElement, tagOptionsAnchor) => {
    // 清理任何已存在的确认菜单
    const existingConfirmMenu = document.querySelector(
      ".s1p-inline-confirm-menu[data-s1p-confirm-for-tag]"
    );
    if (existingConfirmMenu) {
      if (
        existingConfirmMenu.s1p_api &&
        typeof existingConfirmMenu.s1p_api.destroy === "function"
      ) {
        existingConfirmMenu.s1p_api.destroy({ immediate: true });
      } else {
        existingConfirmMenu.remove();
      }
    }

    const { userId, userName } = tagOptionsAnchor.dataset;

    const menu = document.createElement("div");
    menu.className = "s1p-options-menu s1p-inline-confirm-menu s1p-confirm-wrapper";
    menu.dataset.s1pConfirmForTag = "true"; // 添加唯一标识
    markAsPostToolbarPopup(menu);
    menu.style.width = "max-content";

    const content = buildConfirmationMarkup("确认删除？", {
      actionLayout: "text-first",
    });
    menu.appendChild(content);
    document.body.appendChild(menu);

    const cancelBtn = menu.querySelector(".s1p-cancel");
    const confirmBtn = menu.querySelector(".s1p-confirm");

    // --- [修正] 智能定位 (修正垂直对齐逻辑) ---
    const anchorRect = anchorElement.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();

    // 直接将确认菜单的顶部与触发它的“删除标记”按钮的顶部对齐
    const top = anchorRect.top + window.scrollY - 2;

    let left;
    const spaceOnRight = getS1pLayoutViewportWidth() - anchorRect.right;
    const requiredSpace = menuRect.width + 10;

    if (spaceOnRight >= requiredSpace) {
      // 右侧定位: 在按钮右侧留出 10px 间距
      left = anchorRect.right + window.scrollX + 8;
    } else {
      // [最终修正 V2] 左侧定位:
      // 在理论值 17px 的基础上，增加 7px 的安全边距，总偏移量为 24px。
      // 这足以覆盖浏览器渲染时产生的未知布局偏差。
      left = anchorRect.left + window.scrollX - menuRect.width - 28;
    }

    if (left < window.scrollX) {
      left = window.scrollX + 8;
    }

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;

    // --- 交互逻辑 ---
    let isClosing = false;
    let bindDocumentClickTimer = null;
    const optionsMenu = anchorElement.closest(".s1p-tag-options-menu");
    const destroyConfirmMenu = ({ immediate = false } = {}) => {
      if (isClosing) return;
      isClosing = true;
      if (bindDocumentClickTimer) {
        clearTimeout(bindDocumentClickTimer);
        bindDocumentClickTimer = null;
      }
      document.removeEventListener("click", closeAllMenusOnClick);
      if (immediate) {
        menu.remove();
        return;
      }
      menu.classList.remove("visible");
      setTimeout(() => menu.remove(), 200);
    };

    const closeAllMenus = () => {
      destroyConfirmMenu();
      if (optionsMenu) {
        if (optionsMenu.s1p_api && typeof optionsMenu.s1p_api.destroy === "function") {
          optionsMenu.s1p_api.destroy();
        } else {
          optionsMenu.remove();
        }
      }
    };

    const closeAllMenusOnClick = (e) => {
      if (
        !e.target.closest(
          ".s1p-tag-options-menu, .s1p-inline-confirm-menu[data-s1p-confirm-for-tag]"
        )
      ) {
        closeAllMenus();
      }
    };

    menu.querySelector(".s1p-confirm").addEventListener("click", (e) => {
      e.stopPropagation();
      const tags = getUserTags();
      delete tags[userId];
      saveUserTags(tags);
      refreshUserPostsOnPage(userId);
      closeAllMenus();
    });

    menu.querySelector(".s1p-cancel").addEventListener("click", (e) => {
      e.stopPropagation();
      closeAllMenus();
    });

    menu.s1p_api = { destroy: destroyConfirmMenu };

    // 让确认菜单也参与到主菜单的悬停逻辑中
    if (optionsMenu && optionsMenu.s1p_api) {
      menu.addEventListener("mouseenter", optionsMenu.s1p_api.cancelHideTimer);
      menu.addEventListener("mouseleave", optionsMenu.s1p_api.startHideTimer);
    }

    // 添加全局点击监听器，用于在点击空白处时关闭所有菜单
    bindDocumentClickTimer = setTimeout(() => {
      bindDocumentClickTimer = null;
      if (!isClosing) {
        document.addEventListener("click", closeAllMenusOnClick);
      }
    }, 0);

    // 动画入场
    requestAnimationFrame(() => menu.classList.add("visible"));
  };

  const NATIVE_POST_EDIT_LINK_SELECTOR =
    'a.editp, .pob a[href*="action=edit"], .po.hin a[href*="action=edit"], a[onclick*="showWindow"][onclick*="edit"]';

  const createPostEditToolbarLink = (postTable) => {
    const nativeEditLink = postTable.querySelector(NATIVE_POST_EDIT_LINK_SELECTOR);
    if (!nativeEditLink) {
      return null;
    }
    const editLink = nativeEditLink.cloneNode(true);
    editLink.className =
      "s1p-authi-action s1p-toolbar-icon-btn s1p-edit-post-in-authi s1p-has-tooltip";
    setSanitizedIconHtml(editLink, TOOLBAR_ICONS.editPost);
    editLink.dataset.fullTag = "编辑当前回复";
    editLink.removeAttribute("id");
    editLink.removeAttribute("title");
    return editLink;
  };

  const createOptionsMenu = (anchorElement) => {
    // 如果菜单已存在，则取消其隐藏计时器，防止因快速移入移出导致闪烁
    const existingMenu = document.querySelector(".s1p-tag-options-menu");
    if (existingMenu) {
      if (existingMenu.__s1pAnchorElement === anchorElement) {
        if (existingMenu.s1p_api) existingMenu.s1p_api.cancelHideTimer();
        return;
      }
      if (
        existingMenu.s1p_api &&
        typeof existingMenu.s1p_api.destroy === "function"
      ) {
        existingMenu.s1p_api.destroy();
      } else {
        existingMenu.remove();
      }
    }

    // 打开用户标记二级菜单前，先清空其他类型的二级弹窗，避免叠窗。
    dismissToolbarSecondaryPopups();

    // 在创建新菜单前，清理所有可能残留的菜单
    const existingConfirmMenu = document.querySelector(
      ".s1p-inline-confirm-menu[data-s1p-confirm-for-tag]"
    );
    if (existingConfirmMenu) {
      if (
        existingConfirmMenu.s1p_api &&
        typeof existingConfirmMenu.s1p_api.destroy === "function"
      ) {
        existingConfirmMenu.s1p_api.destroy({ immediate: true });
      } else {
        existingConfirmMenu.remove();
      }
    }

    const { userId, userName } = anchorElement.dataset;
    const menu = document.createElement("div");
    menu.className = "s1p-tag-options-menu";
    markAsPostToolbarPopup(menu);

    const editBtn = document.createElement("button");
    editBtn.dataset.action = "edit";
    editBtn.textContent = "编辑标记";
    menu.appendChild(editBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.dataset.action = "delete";
    deleteBtn.className = "s1p-delete";
    deleteBtn.textContent = "删除标记";
    menu.appendChild(deleteBtn);

    document.body.appendChild(menu);

    // --- 悬停与计时器逻辑 ---
    let hideTimeout;
    let isMenuClosed = false;
    const detachHoverListeners = () => {
      anchorElement.removeEventListener("mouseleave", startHideTimer);
      menu.removeEventListener("mouseenter", cancelHideTimer);
      menu.removeEventListener("mouseleave", startHideTimer);
    };
    const closeAllMenus = () => {
      if (isMenuClosed) return;
      isMenuClosed = true;
      cancelHideTimer();
      detachHoverListeners();
      menu.remove();
      const confirmMenu = document.querySelector(
        ".s1p-inline-confirm-menu[data-s1p-confirm-for-tag]"
      );
      if (confirmMenu) {
        if (
          confirmMenu.s1p_api &&
          typeof confirmMenu.s1p_api.destroy === "function"
        ) {
          confirmMenu.s1p_api.destroy({ immediate: true });
        } else {
          confirmMenu.remove();
        }
      }
    };

    const startHideTimer = () => {
      clearTimeout(hideTimeout);
      hideTimeout = setTimeout(() => {
        const confirmMenu = document.querySelector(
          ".s1p-inline-confirm-menu[data-s1p-confirm-for-tag]"
        );
        // 如果鼠标不在触发点、选项菜单或确认菜单上，则关闭所有
        if (
          !anchorElement.matches(":hover") &&
          !menu.matches(":hover") &&
          (!confirmMenu || !confirmMenu.matches(":hover"))
        ) {
          closeAllMenus();
        }
      }, 300);
    };

    const cancelHideTimer = () => clearTimeout(hideTimeout);

    // 将API附加到菜单元素上，以便其他部分（如确认菜单）可以调用
    menu.__s1pAnchorElement = anchorElement;
    menu.s1p_api = { startHideTimer, cancelHideTimer, destroy: closeAllMenus };

    anchorElement.addEventListener("mouseleave", startHideTimer);
    menu.addEventListener("mouseenter", cancelHideTimer);
    menu.addEventListener("mouseleave", startHideTimer);

    // --- 定位 ---
    const rect = anchorElement.getBoundingClientRect();
    menu.style.top = `${rect.bottom + window.scrollY + 2}px`;
    menu.style.left = `${rect.right + window.scrollX - menu.offsetWidth}px`;

    // --- 按钮事件 ---
    menu.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetButton = e.target.closest("button");
      if (!targetButton) return;
      const action = targetButton.dataset.action;

      if (action === "edit") {
        const popover = document.getElementById("s1p-tag-popover-main");
        if (popover && popover.show) {
          popover.show(anchorElement, userId, userName);
        }
        closeAllMenus();
      } else if (action === "delete") {
        // 点击删除时，取消隐藏计时器并弹出确认菜单
        cancelHideTimer();
        createTagDeleteConfirmMenu(targetButton, anchorElement);
      }
    });

    // 初始调用，防止鼠标快速划过时意外触发关闭
    cancelHideTimer();
  };

  /**
   * [修改] 帖子楼层内操作按钮注入 (V2 - 增加当前用户判断)
   * * @param {HTMLElement} postTable - 帖子的 <table> DOM 元素
   */
  const addActionsToSinglePost = (postTable) => {
    const settings = getSettings();
    const authiDiv = postTable.querySelector(".plc .authi");
    if (!authiDiv) return;

    // --- [核心修改] 将 pi 容器作为操作目标 ---
    const piContainer = authiDiv.closest(".pi");
    if (!piContainer) return;

    // 标记为脚本接管布局，避免样式影响到其他 .pi/.authi 区块
    piContainer.classList.add("s1p-authi-layout");
    authiDiv.classList.add("s1p-authi-layout");

    // --- [这里是新增的“伸缩器”逻辑] ---
    // 检查并添加永久的布局伸缩器，确保布局稳定
    if (!piContainer.querySelector(".s1p-layout-spacer")) {
      const spacer = document.createElement("div");
      spacer.className = "s1p-layout-spacer";
      piContainer.appendChild(spacer);
    }
    // --- [新增逻辑结束] ---

    if (authiDiv.parentElement.classList.contains("s1p-authi-container")) {
      // --- [新增] 即使容器已存在，也要确保楼层号可见 ---
      const floorNumberEl = piContainer.querySelector("strong");
      if (floorNumberEl) {
        floorNumberEl.classList.add("s1p-layout-ready");
      }
      return;
    }

    const plsCell = postTable.querySelector("td.pls");
    if (!plsCell) return;
    const userProfileLink = plsCell.querySelector('a[href*="space-uid-"]');
    if (!userProfileLink) return;
    const uidMatch = userProfileLink.href.match(/space-uid-(\d+)\.html/);
    const userId = uidMatch ? uidMatch[1] : null; // 这是帖子作者的 UID
    if (!userId) return;

    // --- [新增] 获取当前登录用户的UID，并进行比较 ---
    const loggedInUid = getCurrentLoggedInUid();
    const isCurrentUserPost = loggedInUid && loggedInUid === userId;
    // ------------------------------------------

    const postId = postTable.id.replace("pid", "");
    const floor = parsePostFloorFromTable(postTable, {
      fallbackToFirstPostFloor: true,
    });
    const userName = userProfileLink.textContent.trim();
    const userAvatar = plsCell.querySelector(".avatar img")?.src;

    const newContainer = document.createElement("div");
    newContainer.className = "s1p-authi-container";
    const scriptActionsWrapper = document.createElement("span");
    scriptActionsWrapper.className = "s1p-authi-actions-wrapper";
    scriptActionsWrapper.addEventListener(
      "click",
      (event) => {
        const clickTarget = event.target instanceof Element ? event.target : null;
        if (!clickTarget || !clickTarget.closest("a, .s1p-user-tag-options")) {
          return;
        }
        dismissToolbarSecondaryPopups();
      },
      true
    );

    // --- [新增] 将原生的“只看该作者”、“显示全部楼层”和“倒序/正序浏览”按钮移动到脚本的操作栏中 ---
    // 收集需要移动的按钮，以便我们可以控制它们的排列顺序
    const nativeLinks = {
      order: null,    // 倒序/正序浏览 (排第一)
      author: null,   // 只看该作者 (排第二)
      showAll: null   // 显示全部楼层 (排第三)
    };

    authiDiv.querySelectorAll('a').forEach(link => {
      const linkText = link.textContent.trim();
      const tooltipText = String(link.dataset.fullTag || link.title || "").trim();
      const isAuthorLink =
        link.href.includes('authorid=') &&
        (linkText === "只看该作者" ||
          linkText === "只看该用户" ||
          tooltipText === "只看该用户" ||
          link.querySelector('svg'));
      const isShowAllLink =
        linkText === "显示全部楼层" || tooltipText === "显示全部楼层";
      const isOrderLink =
        linkText.includes("倒序") ||
        linkText.includes("正序") ||
        tooltipText.includes("倒序") ||
        tooltipText.includes("正序");

      if (isAuthorLink) nativeLinks.author = link;
      else if (isShowAllLink) nativeLinks.showAll = link;
      else if (isOrderLink) nativeLinks.order = link;

      if (isAuthorLink || isShowAllLink || isOrderLink) {
        // 移除原 authiDiv 中紧跟在该链接之前的分隔符 (pipe)
        const prev = link.previousElementSibling;
        if (prev && (prev.classList.contains('pipe') || (prev.tagName === 'SPAN' && prev.textContent.trim() === '|'))) {
          prev.remove();
        }
      }
    });

    // 按指定顺序添加到脚本操作栏
    if (nativeLinks.order) scriptActionsWrapper.appendChild(nativeLinks.order);
    if (nativeLinks.author) scriptActionsWrapper.appendChild(nativeLinks.author);
    if (nativeLinks.showAll) scriptActionsWrapper.appendChild(nativeLinks.showAll);

    // 仅在“当前楼层属于本人”时尝试创建编辑按钮；若论坛未提供原生编辑入口则返回 null
    const pendingEditLink = isCurrentUserPost
      ? createPostEditToolbarLink(postTable)
      : null;

    if (settings.enableBookmarkReplies) {
      const bookmarkedReplies = getBookmarkedReplies();
      const isBookmarked = !!bookmarkedReplies[postId];

      const bookmarkLink = document.createElement("a");
      bookmarkLink.href = "javascript:void(0);";
      bookmarkLink.className = "s1p-authi-action s1p-toolbar-icon-btn s1p-bookmark-reply s1p-has-tooltip";
      if (isBookmarked) {
        bookmarkLink.classList.add("s1p-bookmarked");
      }
      setSanitizedIconHtml(
        bookmarkLink,
        isBookmarked ? TOOLBAR_ICONS.bookmarked : TOOLBAR_ICONS.bookmark
      );
      bookmarkLink.dataset.fullTag = isBookmarked ? "取消收藏" : "收藏该回复";
      bookmarkLink.addEventListener("click", (e) => {
        e.preventDefault();
        const currentBookmarks = getBookmarkedReplies();
        const wasBookmarked = !!currentBookmarks[postId];
        if (wasBookmarked) {
          delete currentBookmarks[postId];
          saveBookmarkedReplies(currentBookmarks);
          setSanitizedIconHtml(bookmarkLink, TOOLBAR_ICONS.bookmark);
          bookmarkLink.dataset.fullTag = "收藏该回复";
          bookmarkLink.classList.remove("s1p-bookmarked");
          showMessage("已取消收藏该回复。", true);
        } else {
          const threadTitleEl = document.querySelector("#thread_subject");
          const threadTitle = threadTitleEl
            ? threadTitleEl.textContent.trim()
            : "未知标题";
          const threadIdMatch = window.location.href.match(/thread-(\d+)-/);
          const params = new URLSearchParams(window.location.search);
          const threadId = threadIdMatch
            ? threadIdMatch[1]
            : params.get("tid") || params.get("ptid");
          const contentEl = postTable.querySelector("td.t_f");

          let postContent = "无法获取内容";
          if (contentEl) {
            const contentClone = contentEl.cloneNode(true);
            contentClone
              .querySelectorAll(
                ".pstatus, .quote, .s1p-image-toggle-all-container, .s1p-quote-placeholder"
              )
              .forEach((el) => el.remove());
            postContent = contentClone.innerText
              .trim()
              .replace(/\n{3,}/g, "\n\n");
          }

          if (!threadId) {
            showMessage("无法获取帖子ID，收藏失败。", false);
            return;
          }
          currentBookmarks[postId] = {
            postId,
            threadId,
            threadTitle,
            floor,
            authorId: userId,
            authorName: userName,
            contentPreview: buildBookmarkContentPreview(postContent),
            postContent: postContent,
            timestamp: Date.now(),
          };
          saveBookmarkedReplies(currentBookmarks);
          setSanitizedIconHtml(bookmarkLink, TOOLBAR_ICONS.bookmarked);
          bookmarkLink.dataset.fullTag = "取消收藏";
          bookmarkLink.classList.add("s1p-bookmarked");
          showMessage("已收藏该回复。", true);
        }
      });
      scriptActionsWrapper.appendChild(bookmarkLink);
    }

    if (!isCurrentUserPost) {
      if (settings.enableUserBlocking) {

        const blockLink = document.createElement("a");
        blockLink.href = "javascript:void(0);";
        blockLink.className = "s1p-authi-action s1p-toolbar-icon-btn s1p-block-user-in-authi s1p-has-tooltip";
        setSanitizedIconHtml(blockLink, TOOLBAR_ICONS.blockUser);
        blockLink.dataset.fullTag = "屏蔽该用户";
        blockLink.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();

          // 将 e.currentTarget (即被点击的 a 标签)作为第一个参数传入
          createInlineConfirmMenu(
            e.currentTarget,
            buildUserBlockConfirmText(getSettings()),
            async (remark) => {
              const nativeSyncSucceeded = await blockUser(userId, userName, remark);
              showUserBlockResultMessage(
                userName,
                nativeSyncSucceeded,
                getSettings()
              );
            },
            { inputPlaceholder: "添加备注 (可选)" }
          );
        });
        scriptActionsWrapper.appendChild(blockLink);
      }

      // [NEW] Block specific post/floor
      if (settings.enablePostBlocking) {
        const blockedPosts = getBlockedPosts();
        const isPostBlocked = !!blockedPosts[postId];

        if (!isPostBlocked) {

          const blockPostLink = document.createElement("a");
          blockPostLink.href = "javascript:void(0);";
          blockPostLink.className = "s1p-authi-action s1p-toolbar-icon-btn s1p-block-post-in-authi s1p-has-tooltip";
          setSanitizedIconHtml(blockPostLink, TOOLBAR_ICONS.blockPost);
          blockPostLink.dataset.fullTag = "屏蔽该楼层";
          blockPostLink.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();

            // Get thread information
            const threadTitleEl = document.querySelector("#thread_subject");
            const threadTitle = threadTitleEl
              ? threadTitleEl.textContent.trim()
              : "未知标题";
            const threadIdMatch = window.location.href.match(/thread-(\d+)-/);
            const params = new URLSearchParams(window.location.search);
            const threadId = threadIdMatch
              ? threadIdMatch[1]
              : params.get("tid") || params.get("ptid");

            // Get post content
            const contentEl = postTable.querySelector("td.t_f");
            let postContent = "无法获取内容";
            if (contentEl) {
              const contentClone = contentEl.cloneNode(true);
              contentClone
                .querySelectorAll(
                  ".pstatus, .quote, .s1p-image-toggle-all-container, .s1p-quote-placeholder"
                )
                .forEach((el) => el.remove());
              postContent = contentClone.innerText
                .trim()
                .replace(/\n{3,}/g, "\n\n");
            }

            createInlineConfirmMenu(e.currentTarget, "确认屏蔽该楼层？", () => {
              blockPost(postId, threadId, threadTitle, floor, userId, userName, postContent);
              showMessage(`已屏蔽第 ${floor} 楼。`, true);
            });
          });
          scriptActionsWrapper.appendChild(blockPostLink);
        }
      }

      if (settings.enableUserTagging) {
        const userTags = getUserTags();
        const userTag = userTags[userId];

        if (userTag && userTag.tag) {
          const tagContainer = document.createElement("span");
          tagContainer.className = "s1p-authi-action s1p-user-tag-container";
          // 应用用户选择的颜色
          if (userTag.color) {
            tagContainer.classList.add(`s1p-tag-color-${userTag.color}`);
          }
          const fullTagText = userTag.tag;
          const tagDisplay = document.createElement("span");
          tagDisplay.className = "s1p-user-tag-display";
          tagDisplay.textContent = `用户标记：${fullTagText}`;
          tagDisplay.dataset.fullTag = fullTagText;
          tagDisplay.removeAttribute("title");
          const optionsIcon = document.createElement("span");
          optionsIcon.className = "s1p-user-tag-options";
          optionsIcon.textContent = "\u22EE";
          optionsIcon.dataset.userId = userId;
          optionsIcon.dataset.userName = userName;
          optionsIcon.addEventListener("mouseenter", (e) => {
            e.preventDefault();
            e.stopPropagation();
            createOptionsMenu(e.currentTarget);
          });
          tagContainer.appendChild(tagDisplay);
          tagContainer.appendChild(optionsIcon);
          scriptActionsWrapper.appendChild(tagContainer);
        } else {
          const tagLink = document.createElement("a");
          tagLink.href = "javascript:void(0);";
          tagLink.className = "s1p-authi-action s1p-toolbar-icon-btn s1p-tag-user-in-authi s1p-has-tooltip";
          setSanitizedIconHtml(tagLink, TOOLBAR_ICONS.tagUser);
          tagLink.dataset.fullTag = "标记该用户";
          tagLink.addEventListener("click", (e) => {
            e.preventDefault();
            const popover = document.getElementById("s1p-tag-popover-main");
            if (popover && popover.show) {
              popover.show(e.currentTarget, userId, userName, userAvatar);
            }
          });
          scriptActionsWrapper.appendChild(tagLink);
        }
      }
    }

    // 按需求固定放在工具栏最后
    if (pendingEditLink) {
      scriptActionsWrapper.appendChild(pendingEditLink);
    }



    if (scriptActionsWrapper.hasChildNodes()) {
      authiDiv.parentElement.insertBefore(newContainer, authiDiv);
      newContainer.appendChild(authiDiv);
      newContainer.appendChild(scriptActionsWrapper);
    }

    const floorNumberEl = piContainer.querySelector("strong");
    if (floorNumberEl) {
      floorNumberEl.classList.add("s1p-layout-ready");
    }
  };

  const addActionsToPostFooter = () => {
    const settings = getSettings();
    if (
      !settings.enableUserBlocking &&
      !settings.enableUserTagging &&
      !settings.enableBookmarkReplies &&
      !settings.enablePostBlocking
    )
      return;
    document
      .querySelectorAll('table[id^="pid"]')
      .forEach(addActionsToSinglePost);
  };

  const PROFILE_HEADER_SELECTOR = "#uhd .h.cl";
  const PROFILE_HEADER_FALLBACK_SELECTOR = ".h.cl";
  const PROFILE_HEADER_USER_LINK_SELECTOR =
    '.icn.avt a[href*="space-uid-"], .icn.avt a[href*="uid="]';

  const findProfileHeader = () =>
    document.querySelector(PROFILE_HEADER_SELECTOR) ||
    Array.from(document.querySelectorAll(PROFILE_HEADER_FALLBACK_SELECTOR)).find(
      (header) =>
        header.querySelector(".icn.avt") &&
        header.querySelector("h2.mt") &&
        header.querySelector(PROFILE_HEADER_USER_LINK_SELECTOR)
    );

  const resolveProfileHeaderIdentity = (profileHeader) => {
    if (!(profileHeader instanceof Element)) {
      return { userId: "", userName: "" };
    }

    const searchParams = new URLSearchParams(window.location.search);
    const profileLink = profileHeader.querySelector(
      PROFILE_HEADER_USER_LINK_SELECTOR
    );
    const shortUidMatch = window.location.search.match(/^\?(\d+)$/);
    const uidFromSummaryTextMatch =
      profileHeader.textContent.match(/\(UID[:：]\s*(\d+)\)/i) ||
      document.body.textContent.match(/\(UID[:：]\s*(\d+)\)/i);

    const userId =
      extractUidFromSpaceUrl(profileLink?.href || "") ||
      normalizeNumericId(searchParams.get("uid")) ||
      normalizeNumericId(shortUidMatch && shortUidMatch[1]) ||
      extractUidFromSpaceUrl(window.location.href) ||
      normalizeNumericId(uidFromSummaryTextMatch && uidFromSummaryTextMatch[1]);
    const userName = normalizeUsernameInput(
      profileHeader.querySelector("h2.mt")?.textContent?.trim() || ""
    );
    return { userId, userName };
  };

  let profileHeaderBlockButtonRetryTimer = null;
  const scheduleProfileHeaderBlockButtonRefresh = (delayMs = 700) => {
    if (profileHeaderBlockButtonRetryTimer) {
      clearTimeout(profileHeaderBlockButtonRetryTimer);
    }
    profileHeaderBlockButtonRetryTimer = setTimeout(() => {
      profileHeaderBlockButtonRetryTimer = null;
      addBlockButtonToUserProfileHeader();
    }, Math.max(0, Number(delayMs) || 0));
  };

  const addBlockButtonToUserProfileHeader = () => {
    const profileHeader = findProfileHeader();
    if (!profileHeader) {
      return false;
    }
    profileHeader
      .querySelectorAll(".s1p-profile-block-user-wrap")
      .forEach((node) => node.remove());

    const settings = getSettings();
    if (!settings.enableUserBlocking) {
      return true;
    }

    const { userId, userName } = resolveProfileHeaderIdentity(profileHeader);
    if (!userId || !userName) {
      return false;
    }

    const loggedInUid = getCurrentLoggedInUid();
    if (loggedInUid && loggedInUid === userId) {
      return true;
    }

    const actionWrap = document.createElement("span");
    actionWrap.className = "s1p-profile-block-user-wrap";
    actionWrap.style.cssText = "display:inline-block; vertical-align:middle; margin-left:10px;";

    const titleEl = profileHeader.querySelector("h2.mt");
    if (titleEl) {
      titleEl.style.display = "inline-block";
      titleEl.style.verticalAlign = "middle";
    }

    const blockBtn = document.createElement("button");
    blockBtn.type = "button";
    blockBtn.className = "s1p-btn s1p-profile-block-user-btn";

    const blockedUsers = getBlockedUsers();
    const alreadyBlocked = Boolean(blockedUsers[userId]);
    blockBtn.textContent = alreadyBlocked ? "已屏蔽该用户" : "屏蔽该用户";
    if (alreadyBlocked) {
      blockBtn.classList.add("is-blocked");
    }

    actionWrap.appendChild(blockBtn);
    if (titleEl) {
      titleEl.insertAdjacentElement("afterend", actionWrap);
    } else {
      profileHeader.appendChild(actionWrap);
    }

    blockBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const isCurrentlyBlocked = blockBtn.classList.contains("is-blocked");

      if (isCurrentlyBlocked) {
        createInlineConfirmMenu(
          blockBtn,
          `确认解除对 ${userName} 的屏蔽？`,
          async () => {
            const blockedUsers = getBlockedUsers();
            const wasSynced =
              blockedUsers[userId]?.addedToNativeBlacklist === true;
            const success = await unblockUser(userId);
            if (success) {
              addBlockButtonToUserProfileHeader();
              showMessage(`已解除对 ${userName} 的屏蔽。`, true);
            } else {
              showMessage(
                wasSynced
                  ? "取消失败：无法从论坛黑名单移除，已保留本地屏蔽状态。"
                  : "取消失败：请稍后重试。",
                false
              );
            }
          }
        );
      } else {
        createInlineConfirmMenu(
          blockBtn,
          buildUserBlockConfirmText(getSettings()),
          async (remark) => {
            const nativeSyncSucceeded = await blockUser(userId, userName, remark);
            addBlockButtonToUserProfileHeader();
            showUserBlockResultMessage(
              userName,
              nativeSyncSucceeded,
              getSettings()
            );
          },
          { inputPlaceholder: "添加备注 (可选)" }
        );
      }
    });
    return true;
  };

  // [新增] S1 NUX 安装推荐函数

  return {
    refreshAllAuthiActions,
    refreshSinglePostActions,
    addActionsToSinglePost,
    addActionsToPostFooter,
    scheduleProfileHeaderBlockButtonRefresh,
    addBlockButtonToUserProfileHeader,
  };
};
