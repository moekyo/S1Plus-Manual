export const createUiReadingProgressModule = ({
  READ_PROGRESS_PARSE_DEBUG,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  buildReadProgressProvenance,
  collectNodesByScope,
  consumeBackgroundOpenThreadHint,
  deleteThreadReadProgress,
  getPendingReadProgressDataForRefresh,
  getReadProgress,
  getReadProgressListRefreshTimer,
  getReadProgressSyncDebounceDueAt,
  getReadProgressSyncDebounceReason,
  getS1pVerboseUntil,
  getSettings,
  isLanSyncTransportActive,
  isObjectRecord,
  normalizeNumericId,
  normalizeReadProgressSaveReason,
  normalizeScopeRoots,
  normalizeSyncDiagnosticText,
  recordReadProgressDebugEvent,
  registerSyncLifecycleLocalMutationFinalizer,
  s1pReadProgressObserverStats,
  s1pRecordDiagnosticEvent,
  sanitizeRecordObject,
  saveReadProgress,
  setCustomTooltip,
  setPendingReadProgressDataForRefresh,
  setReadProgressListRefreshTimer,
  shouldAdvanceThreadProgress,
  showMessage,
}) => {
  const READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS = 120;
  const READ_PROGRESS_DELETE_REVEAL_DELAY_MS = 1 * 1000;
  const READ_PROGRESS_CONFIRM_VISIBLE_MS = 1500;
  const READ_PROGRESS_PERSIST_DEBOUNCE_MS = 5 * 1000;
  const READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS = 1000;
  const READ_PROGRESS_INTERACTION_CONFIRM_KEYS = new Set([
    "ArrowDown",
    "ArrowUp",
    "PageDown",
    "PageUp",
    "Home",
    "End",
    " ",
    "Spacebar",
  ]);
  const READ_INDICATOR_CONTENT_GAP_PX = 8;
  const READ_INDICATOR_RIGHT_SAFE_GAP_PX = 14;
  const getTimeBasedColor = (hours) => {
    if (hours <= 1) return "var(--s1p-progress-hot)";
    if (hours <= 24)
      return `rgb(${Math.round(192 - hours * 4)}, ${Math.round(
        51 + hours * 2
      )}, ${Math.round(34 + hours * 2)})`;
    if (hours <= 168)
      return `rgb(${Math.round(100 - (hours - 24) / 3)}, ${Math.round(
        100 + (hours - 24) / 4
      )}, ${Math.round(80 + (hours - 24) / 4)})`;
    return "var(--s1p-progress-cold)";
  };

  // 帖子列表行选择器：阅读进度按钮仅在列表场景下渲染/刷新。
  const THREAD_LIST_ROW_SELECTOR =
    'tbody[id^="normalthread_"], tbody[id^="stickthread_"]';
  const isThreadListPage = () => Boolean(document.querySelector(THREAD_LIST_ROW_SELECTOR));

  const normalizeReadProgressPayload = (payload) =>
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {};

  const getThreadIdFromListRow = (row) => {
    const threadIdMatch = row.id.match(/(?:normalthread_|stickthread_)(\d+)/);
    return threadIdMatch ? threadIdMatch[1] : null;
  };

  const upsertProgressJumpButtonForRow = (row, progressData, now) => {
    const container = row.querySelector("th");
    if (!container) return;

    const threadId = getThreadIdFromListRow(row);
    if (!threadId) return;

    const progress = progressData[threadId];
    let progressContainer = container.querySelector(".s1p-progress-container");
    if (!progress || !progress.page || !progress.postId) {
      if (progressContainer) {
        if (progressContainer.__s1pDeleteRevealTimer) {
          clearTimeout(progressContainer.__s1pDeleteRevealTimer);
          progressContainer.__s1pDeleteRevealTimer = null;
        }
        progressContainer.remove();
      }
      return;
    }

    const postId = String(progress.postId);
    const page = String(progress.page);
    const timestamp = Number(progress.timestamp) || 0;
    const savedFloorText =
      progress.lastReadFloor !== undefined &&
        progress.lastReadFloor !== null &&
        String(progress.lastReadFloor).trim() !== ""
        ? String(progress.lastReadFloor)
        : "";
    const savedFloorNumber = parseInt(savedFloorText, 10);
    const hasSavedFloor = Number.isFinite(savedFloorNumber) && savedFloorNumber > 0;
    const hoursDiff = (now - timestamp) / 3600000;
    const fcolor = getTimeBasedColor(hoursDiff);

    const replyEl = row.querySelector("td.num a.xi2");
    const currentReplies = replyEl
      ? parseInt(replyEl.textContent.replace(/,/g, ""), 10) || 0
      : 0;
    const latestFloor = currentReplies + 1;
    const newReplies =
      hasSavedFloor && latestFloor > savedFloorNumber
        ? latestFloor - savedFloorNumber
        : 0;
    const dataSignature = [postId, page, savedFloorText, newReplies].join("|");
    const previousDataSignature = progressContainer
      ? progressContainer.dataset.dataSignature || ""
      : "";

    const renderSignature = [
      postId,
      page,
      savedFloorText,
      newReplies,
      fcolor,
    ].join("|");

    if (progressContainer && progressContainer.dataset.renderSignature === renderSignature) {
      return;
    }

    if (!progressContainer) {
      progressContainer = document.createElement("span");
      progressContainer.className = "s1p-progress-container";
      progressContainer.addEventListener("mouseleave", () => {
        if (progressContainer.__s1pDeleteRevealTimer) {
          clearTimeout(progressContainer.__s1pDeleteRevealTimer);
          progressContainer.__s1pDeleteRevealTimer = null;
        }
        progressContainer.classList.remove("s1p-show-delete-btn");
      });
      container.appendChild(progressContainer);
    }
    if (progressContainer.__s1pDeleteRevealTimer) {
      clearTimeout(progressContainer.__s1pDeleteRevealTimer);
      progressContainer.__s1pDeleteRevealTimer = null;
    }
    progressContainer.classList.remove("s1p-show-delete-btn");
    progressContainer.dataset.renderSignature = renderSignature;
    progressContainer.dataset.dataSignature = dataSignature;
    progressContainer.replaceChildren();

    const jumpBtn = document.createElement("a");
    jumpBtn.className = "s1p-progress-jump-btn";
    if (hasSavedFloor) {
      jumpBtn.textContent = `P${page}-#${savedFloorText}`;
      setCustomTooltip(jumpBtn, `跳转至上次离开的第 ${page} 页，第 ${savedFloorText} 楼`);
    } else {
      jumpBtn.textContent = `P${page}`;
      setCustomTooltip(jumpBtn, `跳转至上次离开的第 ${page} 页`);
    }

    jumpBtn.href = `forum.php?mod=redirect&goto=findpost&ptid=${threadId}&pid=${postId}`;
    // 保持按钮自有字色，避免被 NUX 的全局链接 !important 规则覆盖。
    jumpBtn.style.setProperty("color", fcolor, "important");
    jumpBtn.style.borderColor = fcolor;

    jumpBtn.addEventListener("mouseover", () => {
      jumpBtn.style.backgroundColor = fcolor;
      jumpBtn.style.setProperty("color", "var(--s1p-white)", "important");
    });
    jumpBtn.addEventListener("mouseout", () => {
      jumpBtn.style.backgroundColor = "transparent";
      jumpBtn.style.setProperty("color", fcolor, "important");
    });
    jumpBtn.addEventListener("mouseenter", () => {
      if (progressContainer.__s1pDeleteRevealTimer) {
        clearTimeout(progressContainer.__s1pDeleteRevealTimer);
      }
      progressContainer.__s1pDeleteRevealTimer = setTimeout(() => {
        progressContainer.classList.add("s1p-show-delete-btn");
        progressContainer.__s1pDeleteRevealTimer = null;
      }, READ_PROGRESS_DELETE_REVEAL_DELAY_MS);
    });
    jumpBtn.addEventListener("mouseleave", () => {
      if (progressContainer.__s1pDeleteRevealTimer) {
        clearTimeout(progressContainer.__s1pDeleteRevealTimer);
        progressContainer.__s1pDeleteRevealTimer = null;
      }
    });

    progressContainer.appendChild(jumpBtn);

    if (newReplies > 0) {
      const newRepliesBadge = document.createElement("span");
      newRepliesBadge.className = "s1p-new-replies-badge";
      newRepliesBadge.textContent = `+${newReplies}`;
      setCustomTooltip(newRepliesBadge, `有 ${newReplies} 条新回复`);
      newRepliesBadge.style.backgroundColor = fcolor;
      newRepliesBadge.style.borderColor = fcolor;
      progressContainer.appendChild(newRepliesBadge);
      jumpBtn.style.borderTopRightRadius = "0";
      jumpBtn.style.borderBottomRightRadius = "0";
    } else {
      jumpBtn.style.borderTopRightRadius = "";
      jumpBtn.style.borderBottomRightRadius = "";
    }

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "s1p-progress-delete-btn";
    deleteBtn.textContent = "删除";
    setCustomTooltip(deleteBtn, "删除该帖阅读记录");
    deleteBtn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (await deleteThreadReadProgress(threadId)) {
        showMessage("已删除该帖阅读记录", true);
      } else {
        showMessage("该帖暂无可删除的阅读记录", true);
      }
    });
    progressContainer.appendChild(deleteBtn);

    if (previousDataSignature && previousDataSignature !== dataSignature) {
      progressContainer.classList.remove("s1p-progress-refresh-flash");
      if (progressContainer.__s1pRefreshAnimCleanupTimer) {
        clearTimeout(progressContainer.__s1pRefreshAnimCleanupTimer);
      }
      // 先禁用子元素 transition 让发光瞬间出现
      const flashTargets = progressContainer.querySelectorAll(
        ".s1p-progress-jump-btn, .s1p-new-replies-badge"
      );
      flashTargets.forEach((el) => (el.style.transition = "none"));
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          progressContainer.classList.add("s1p-progress-refresh-flash");
          // 发光保持短暂停留后，恢复 transition 并移除 class 触发柔和消退
          progressContainer.__s1pRefreshAnimCleanupTimer = setTimeout(() => {
            flashTargets.forEach((el) => (el.style.transition = ""));
            progressContainer.classList.remove("s1p-progress-refresh-flash");
            progressContainer.__s1pRefreshAnimCleanupTimer = null;
          }, 350);
        });
      });
    }
  };

  const scheduleProgressJumpButtonsRefresh = (progressDataOverride = null) => {
    if (
      progressDataOverride &&
      typeof progressDataOverride === "object" &&
      !Array.isArray(progressDataOverride)
    ) {
      setPendingReadProgressDataForRefresh(progressDataOverride);
    }

    if (getReadProgressListRefreshTimer()) {
      clearTimeout(getReadProgressListRefreshTimer());
    }
    setReadProgressListRefreshTimer(
      setTimeout(() => {
        setReadProgressListRefreshTimer(null);
        const settings = getSettings();
        if (
          settings.enableGeneralSettings !== true ||
          settings.enableReadProgress !== true
        ) {
          return;
        }
        if (!isThreadListPage()) {
          return;
        }

        const progressDataToUse = getPendingReadProgressDataForRefresh();
        setPendingReadProgressDataForRefresh(null);
        addProgressJumpButtons(progressDataToUse);
      }, READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS)
    );
  };

  const initializeReadProgressCrossTabRefresh = () => {
    if (window.__s1pReadProgressCrossTabRefreshBound) {
      return;
    }
    window.__s1pReadProgressCrossTabRefreshBound = true;

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isThreadListPage()) {
        scheduleProgressJumpButtonsRefresh();
      }
    });
  };

  const addProgressJumpButtons = (progressDataOverride = null) => {
    const settings = getSettings();
    if (
      settings.enableGeneralSettings !== true ||
      settings.enableReadProgress !== true
    ) {
      return;
    }
    const progressData =
      progressDataOverride === null
        ? getReadProgress()
        : normalizeReadProgressPayload(progressDataOverride);

    const now = Date.now();

    document
      .querySelectorAll(THREAD_LIST_ROW_SELECTOR)
      .forEach((row) => {
        upsertProgressJumpButtonForRow(row, progressData, now);
      });
  };

  const addProgressJumpButtonsForRows = (rows, progressDataOverride = null) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const settings = getSettings();
    if (
      settings.enableGeneralSettings !== true ||
      settings.enableReadProgress !== true
    ) {
      return;
    }
    const progressData =
      progressDataOverride === null
        ? getReadProgress()
        : normalizeReadProgressPayload(progressDataOverride);
    const now = Date.now();
    rows.forEach((row) => {
      if (!(row instanceof Element) || !row.isConnected) return;
      upsertProgressJumpButtonForRow(row, progressData, now);
    });
  };

  const updateReadIndicatorUI = (targetPostId) => {
    // [核心修复] 在函数入口处直接检查设置状态
    // 如果开关关闭，则强制将目标ID设为null，这将触发后续的隐藏逻辑
    const settings = getSettings();
    if (
      settings.enableGeneralSettings !== true ||
      settings.showReadIndicator !== true
    ) {
      targetPostId = null;
    }

    if (!readIndicatorElement) {
      readIndicatorElement = document.createElement("div");
      readIndicatorElement.className = "s1p-read-indicator";
      const indicatorIcon = document.createElement("span");
      indicatorIcon.className = "s1p-read-indicator-icon";
      const indicatorText = document.createElement("span");
      indicatorText.textContent = "当前阅读位置";
      readIndicatorElement.appendChild(indicatorIcon);
      readIndicatorElement.appendChild(indicatorText);
    }
    const indicator = readIndicatorElement;
    const currentPostId = currentIndicatorParent
      ?.closest('table[id^="pid"]')
      ?.id.replace("pid", "");

    if (targetPostId === currentPostId) {
      return;
    }

    const oldParentPi = currentIndicatorParent;
    const isVisible = !!currentIndicatorParent;

    if (isVisible) {
      indicator.classList.remove("s1p-anim-appear");
      indicator.classList.add("s1p-anim-disappear");
    }

    setTimeout(
      () => {
        let indicatorWidth = 0;
        if (oldParentPi) {
          const oldPti = oldParentPi.querySelector(".pti");
          if (oldPti) {
            oldPti.style.paddingRight = "";
          }
        }
        if (indicator.parentElement) {
          indicatorWidth = indicator.offsetWidth;
          indicator.parentElement.removeChild(indicator);
        }
        currentIndicatorParent = null;

        if (targetPostId) {
          const postTable = document.getElementById(`pid${targetPostId}`);
          const newParentPi = postTable?.querySelector("td.plc .pi");
          if (newParentPi) {
            if (indicatorWidth === 0) {
              newParentPi.appendChild(indicator);
              indicatorWidth = indicator.offsetWidth;
            }
            const newPti = newParentPi.querySelector(".pti");
            if (newPti && indicatorWidth > 0) {
              newPti.style.paddingRight =
                `${indicatorWidth + READ_INDICATOR_CONTENT_GAP_PX}px`;
            }
            if (!indicator.parentElement) {
              newParentPi.appendChild(indicator);
            }
            const floorEl = newParentPi.querySelector("strong");
            const actionsEl = newParentPi.querySelector("#fj");
            const rightOffset =
              (floorEl ? floorEl.offsetWidth : 0) +
              (actionsEl ? actionsEl.offsetWidth : 0) +
              READ_INDICATOR_RIGHT_SAFE_GAP_PX;
            indicator.style.right = `${rightOffset}px`;
            currentIndicatorParent = newParentPi;

            indicator.classList.remove("s1p-anim-disappear");
            requestAnimationFrame(() => {
              indicator.classList.add("s1p-anim-appear");
            });
          }
        }
      },
      isVisible ? 300 : 0
    );
  };

  let readIndicatorElement = null;
  let currentIndicatorParent = null;

  let currentLoggedInUid = null; // [新增] 缓存当前登录用户的UID
  /**
   * [新增 & 修正] 获取当前登录用户的UID
   * (根据用户提供的HTML片段修正了选择器和正则表达式)
   * @returns {string|null} 当前登录用户的UID，如果未找到则返回null
   */
  const getCurrentLoggedInUid = (forceRefresh = false) => {
    if (!forceRefresh && currentLoggedInUid) {
      return currentLoggedInUid;
    }
    if (forceRefresh) {
      currentLoggedInUid = null;
    }

    // 方案 1: 查找 #um strong.vwmy a (来自用户截图)
    // <strong class="vwmy"><a href="space-uid-425635.html" ...>moekyo</a></strong>
    let userSpaceLink = document.querySelector(
      '#um strong.vwmy a[href*="space-uid-"]'
    );
    if (userSpaceLink) {
      const match = userSpaceLink.href.match(/space-uid-(\d+)/);
      if (match && match[1]) {
        currentLoggedInUid = match[1];
        // console.log("S1 Plus: 当前登录用户 UID (vwmy) ->", currentLoggedInUid);
        return currentLoggedInUid;
      }
    }

    console.warn(
      "S1 Plus: 无法确定当前登录用户的 UID。屏蔽/标记按钮可能也会显示在自己的帖子上。"
    );
    return null;
  };

  const logReadProgressParseDebug = (message, details = null) => {
    if (!READ_PROGRESS_PARSE_DEBUG && Date.now() >= getS1pVerboseUntil()) return;
    s1pRecordDiagnosticEvent("reading.parse", { module: "reading", level: "debug",
      message, details: details || {}, verbose: !READ_PROGRESS_PARSE_DEBUG });
    if (details) {
      console.debug(`S1 Plus (ReadProgress): ${message}`, details);
      return;
    }
    console.debug(`S1 Plus (ReadProgress): ${message}`);
  };
  const getPostIdFromPostTable = (postTable) => {
    if (!(postTable instanceof Element) || !postTable.id) {
      return null;
    }
    const postIdMatch = postTable.id.match(/^pid(\d+)$/);
    return postIdMatch && postIdMatch[1] ? postIdMatch[1] : null;
  };
  const parsePostFloorFromTable = (
    postTable,
    { fallbackToFirstPostFloor = false, firstPostIdHint = null } = {}
  ) => {
    if (!(postTable instanceof Element)) {
      return 0;
    }

    const postId = getPostIdFromPostTable(postTable);
    // 楼层号就在 #postnum<pid> 上：普通楼层是 <em>2</em><sup>#</sup>，主楼是“楼主”文本。
    // 不能回退到 .pi em——那里最先命中的是发帖时间（“发表于 2026-11-27 …”），
    // 会被解析成 2026 楼，把该帖进度永久顶到无法再前进的位置。
    const floorAnchor = postId
      ? postTable.querySelector(`#postnum${postId}`)
      : postTable.querySelector("#postnum");
    const floorElement = floorAnchor
      ? floorAnchor.querySelector("em") || floorAnchor
      : null;
    const floorText = floorElement ? String(floorElement.textContent || "").trim() : "";
    const parsedFloor = parseInt(floorText, 10);
    if (Number.isFinite(parsedFloor) && parsedFloor > 0) {
      return parsedFloor;
    }

    const matchedFloorNumber = floorText.match(/(\d+)/);
    if (matchedFloorNumber && matchedFloorNumber[1]) {
      const normalizedFloor = parseInt(matchedFloorNumber[1], 10);
      if (Number.isFinite(normalizedFloor) && normalizedFloor > 0) {
        return normalizedFloor;
      }
    }

    if (!fallbackToFirstPostFloor) {
      logReadProgressParseDebug("楼层解析失败，未启用主楼兜底。", {
        postId,
        floorText,
      });
      return 0;
    }

    const fallbackFirstPostId =
      String(firstPostIdHint || "").trim() ||
      getPostIdFromPostTable(
        document.querySelector('#postlist table[id^="pid"]')
      );
    if (fallbackFirstPostId && postId && fallbackFirstPostId === postId) {
      logReadProgressParseDebug("主楼楼层解析失败，已兜底为 1 楼。", {
        postId,
        floorText,
      });
      return 1;
    }

    logReadProgressParseDebug("楼层解析失败，且未命中主楼兜底。", {
      postId,
      floorText,
      firstPostId: fallbackFirstPostId || null,
    });
    return 0;
  };
  const getReadProgressRecordFromPostTable = (
    postTable,
    { fallbackToFirstPostFloor = false, firstPostIdHint = null } = {}
  ) => {
    const postId = getPostIdFromPostTable(postTable);
    if (!postId) {
      return null;
    }
    const floor = parsePostFloorFromTable(postTable, {
      fallbackToFirstPostFloor,
      firstPostIdHint,
    });
    if (!Number.isFinite(floor) || floor <= 0) {
      return null;
    }
    return { postId, floor };
  };
  const isValidReadProgressRecord = (record) =>
    Boolean(
      record &&
        record.postId &&
        Number.isFinite(record.floor) &&
        record.floor > 0
    );
  const formatReadProgressDebugCandidateRecord = (record) =>
    isValidReadProgressRecord(record)
      ? `${record.postId}@${record.floor}`
      : "none";

  const s1pReadingProgressSession = (() => {
    let pageObserver = null;
    let readProgressVisiblePosts = new Map();
    let readProgressLastVisibleRecord = null;
    let readProgressFirstPostId = null;
    let readProgressSaveTimeout = null;
    let readProgressPersistTimeout = null;
    let pendingThreadProgressWrites = {};
    let readProgressContext = null;
    let readProgressSaveDueAt = 0;
    const READ_PROGRESS_STAGE_OBSERVER_READY = "observer_initialized";
    const READ_PROGRESS_STAGE_CANDIDATE_PENDING = "candidate_pending";
    const READ_PROGRESS_STAGE_READING_CONFIRMED = "reading_confirmed";
    const READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE = "visible_stable";
    const READ_PROGRESS_SAVE_REASON_USER_INTERACTION = "user_interaction";
    const READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH =
      "visibility_hidden_flush";
    const READ_PROGRESS_SAVE_REASON_PAGEHIDE_FLUSH = "pagehide_flush";
    const READ_PROGRESS_SAVE_REASON_BEFOREUNLOAD_FLUSH =
      "beforeunload_flush";
    const createReadProgressTrackingState = () => {
      const now = Date.now();
      return {
        stage: READ_PROGRESS_STAGE_OBSERVER_READY,
        startedAt: now,
        startupSummarySessionKey: "",
        visibleSince: document.visibilityState === "visible" ? now : 0,
        initiatedWhileHidden: document.visibilityState !== "visible",
        passiveBackgroundOpened: false,
        backgroundOpenSessionId: "",
        firstCandidateAt: 0,
        hasConfirmedVisiblePost: false,
        hasConfirmedReading: false,
        confirmationReason: "",
        confirmedAt: 0,
        lastInteractionAt: 0,
        lastInteractionType: "",
        pendingSaveReason: "",
        pendingSaveScheduledAt: 0,
        pendingPersistDueAt: 0,
        lastPersistedAt: 0,
        lastPersistedProvenance: null,
        lastPersistedWasInitializationNoise: false,
      };
    };
    let readProgressTrackingState = createReadProgressTrackingState();
    const resetReadProgressTrackingState = () => {
      readProgressTrackingState = createReadProgressTrackingState();
      readProgressSaveDueAt = 0;
    };
    const clearReadProgressSaveTimer = () => {
      if (readProgressSaveTimeout) {
        clearTimeout(readProgressSaveTimeout);
        readProgressSaveTimeout = null;
      }
      readProgressSaveDueAt = 0;
      if (readProgressTrackingState) {
        readProgressTrackingState.pendingSaveReason = "";
        readProgressTrackingState.pendingSaveScheduledAt = 0;
      }
    };
    const clearReadProgressPersistTimer = () => {
      if (readProgressPersistTimeout) {
        clearTimeout(readProgressPersistTimeout);
        readProgressPersistTimeout = null;
      }
      if (readProgressTrackingState) {
        readProgressTrackingState.pendingPersistDueAt = 0;
      }
    };
    const getReadProgressProbeGuardState = () => {
      const now = Date.now();
      const pendingWriteCount = Object.keys(pendingThreadProgressWrites).length;
      return {
        stage:
          readProgressTrackingState?.stage || READ_PROGRESS_STAGE_OBSERVER_READY,
        hasPendingWrite: Boolean(
          readProgressSaveTimeout ||
            readProgressPersistTimeout ||
            pendingWriteCount > 0
        ),
        hasPendingSaveTimer: Boolean(readProgressSaveTimeout),
        pendingSaveDueAt: readProgressSaveDueAt,
        pendingSaveReason: readProgressTrackingState?.pendingSaveReason || "",
        pendingSaveScheduledAt:
          Number(readProgressTrackingState?.pendingSaveScheduledAt) || 0,
        hasPendingPersist: Boolean(readProgressPersistTimeout || pendingWriteCount > 0),
        pendingPersistDueAt: Number(readProgressTrackingState?.pendingPersistDueAt) || 0,
        isInSyncDebounceWindow: getReadProgressSyncDebounceDueAt() > now,
        syncDebounceDueAt: getReadProgressSyncDebounceDueAt(),
        syncDebounceReason: getReadProgressSyncDebounceReason() || "",
        hasConfirmedVisiblePost:
          readProgressTrackingState?.hasConfirmedVisiblePost === true,
        hasConfirmedReading: readProgressTrackingState?.hasConfirmedReading === true,
        initiatedWhileHidden: readProgressTrackingState?.initiatedWhileHidden === true,
        passiveBackgroundOpened:
          readProgressTrackingState?.passiveBackgroundOpened === true,
        lastPersistedAt: Number(readProgressTrackingState?.lastPersistedAt) || 0,
        lastPersistWasInitializationNoise:
          readProgressTrackingState?.lastPersistedWasInitializationNoise === true,
        lastPersistedProvenance: isObjectRecord(
          readProgressTrackingState?.lastPersistedProvenance
        )
          ? { ...readProgressTrackingState.lastPersistedProvenance }
          : null,
      };
    };
    const buildReadProgressStartupSummarySessionKey = ({
      threadId = "",
      page = "",
    } = {}) => {
      const normalizedTabId =
        normalizeSyncDiagnosticText(SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID, 80) ||
        "tab";
      const normalizedThreadId =
        normalizeNumericId(threadId || readProgressContext?.threadId) || "no_thread";
      const normalizedPage =
        normalizeSyncDiagnosticText(page || readProgressContext?.currentPage, 24) ||
        "no_page";
      const startedAt = Math.max(
        0,
        Math.floor(Number(readProgressTrackingState?.startedAt) || 0)
      );
      return startedAt
        ? `${normalizedTabId}:${normalizedThreadId}:${normalizedPage}:${startedAt}`
        : "";
    };
    const buildReadProgressStartupSummaryPatch = (
      patch = {},
      { eventType = "" } = {}
    ) => {
      const source = sanitizeRecordObject(patch);
      const sessionKey =
        normalizeSyncDiagnosticText(source.sessionKey, 180) ||
        normalizeSyncDiagnosticText(
          readProgressTrackingState?.startupSummarySessionKey,
          180
        ) ||
        buildReadProgressStartupSummarySessionKey({
          threadId: source.threadId,
          page: source.page,
        });
      if (!sessionKey) {
        return null;
      }
      return {
        ...source,
        sessionKey,
        tabId:
          normalizeSyncDiagnosticText(source.tabId, 80) ||
          normalizeSyncDiagnosticText(SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID, 80),
        threadId:
          normalizeNumericId(source.threadId) ||
          normalizeNumericId(readProgressContext?.threadId) ||
          "",
        page:
          normalizeSyncDiagnosticText(source.page, 24) ||
          normalizeSyncDiagnosticText(readProgressContext?.currentPage, 24) ||
          "",
        startedAt: Math.max(
          0,
          Math.floor(
            Number(source.startedAt) ||
              Number(readProgressTrackingState?.startedAt) ||
              0
          )
        ),
        updatedAt: Math.max(
          0,
          Math.floor(Number(source.updatedAt) || Date.now())
        ),
        initiatedWhileHidden:
          source.initiatedWhileHidden === true ||
          readProgressTrackingState?.initiatedWhileHidden === true,
        passiveBackgroundOpened:
          source.passiveBackgroundOpened === true ||
          readProgressTrackingState?.passiveBackgroundOpened === true,
        lastEventType:
          normalizeSyncDiagnosticText(source.lastEventType, 80) ||
          normalizeSyncDiagnosticText(eventType, 80),
      };
    };
    const recordReadProgressTrackingDebugEvent = (
      eventType,
      detail = "",
      options = {}
    ) => {
      const stage = readProgressTrackingState?.stage || READ_PROGRESS_STAGE_OBSERVER_READY;
      const initHidden = readProgressTrackingState?.initiatedWhileHidden === true
        ? "yes"
        : "no";
      const passiveBackground =
        readProgressTrackingState?.passiveBackgroundOpened === true ? "yes" : "no";
      const normalizedDetail = String(detail || "").trim();
      const detailParts = normalizedDetail ? [normalizedDetail] : [];
      detailParts.push(`stage=${stage}`);
      detailParts.push(`initHidden=${initHidden}`);
      detailParts.push(`passiveBg=${passiveBackground}`);
      const startupSummaryPatch = Object.prototype.hasOwnProperty.call(
        options,
        "startupSummaryPatch"
      )
        ? buildReadProgressStartupSummaryPatch(options.startupSummaryPatch, {
            eventType,
          })
        : null;
      recordReadProgressDebugEvent(eventType, {
        ...options,
        threadId: options.threadId || readProgressContext?.threadId || "",
        startupSummaryPatch,
        hadConfirmedVisiblePost:
          Object.prototype.hasOwnProperty.call(
            options,
            "hadConfirmedVisiblePost"
          )
            ? options.hadConfirmedVisiblePost
            : readProgressTrackingState?.hasConfirmedVisiblePost === true,
        detail: detailParts.join(", "),
      });
    };
    const refreshReadProgressFirstPostId = () => {
      const firstPostTable = document.querySelector('#postlist table[id^="pid"]');
      readProgressFirstPostId = getPostIdFromPostTable(firstPostTable);
      return readProgressFirstPostId;
    };
    const markReadProgressVisibleRecord = (record) => {
      if (!isValidReadProgressRecord(record)) {
        return;
      }
      const isFirstCandidate = !readProgressTrackingState.firstCandidateAt;
      if (isFirstCandidate) {
        readProgressTrackingState.firstCandidateAt = Date.now();
      }
      readProgressTrackingState.hasConfirmedVisiblePost = true;
      if (!readProgressTrackingState.hasConfirmedReading) {
        readProgressTrackingState.stage = READ_PROGRESS_STAGE_CANDIDATE_PENDING;
      }
      if (isFirstCandidate) {
        recordReadProgressTrackingDebugEvent(
          "rp_candidate_visible",
          `candidate=${formatReadProgressDebugCandidateRecord(record)}`,
          {
            startupSummaryPatch: {
              firstVisibleCandidate: formatReadProgressDebugCandidateRecord(record),
              firstVisibleCandidateAt:
                Number(readProgressTrackingState.firstCandidateAt) || Date.now(),
            },
          }
        );
      }
    };
    const resolveReadProgressCandidateRecord = () => {
      let maxFloor = 0;
      let finalPostId = null;
      readProgressVisiblePosts.forEach((floor, postId) => {
        if (floor > maxFloor) {
          maxFloor = floor;
          finalPostId = postId;
        }
      });

      if (finalPostId && maxFloor > 0) {
        return { postId: finalPostId, floor: maxFloor };
      }

      if (isValidReadProgressRecord(readProgressLastVisibleRecord)) {
        return {
          postId: readProgressLastVisibleRecord.postId,
          floor: readProgressLastVisibleRecord.floor,
        };
      }
      return null;
    };
    const updateThreadProgress = (
      threadId,
      postId,
      page,
      lastReadFloor,
      provenanceOptions = {}
    ) => {
      if (!postId || !page || !lastReadFloor) return;

      const nextPageNumber = parseInt(page, 10);
      const nextFloorNumber = parseInt(lastReadFloor, 10);
      if (
        !Number.isFinite(nextPageNumber) ||
        nextPageNumber <= 0 ||
        !Number.isFinite(nextFloorNumber) ||
        nextFloorNumber <= 0
      ) {
        return;
      }

      const pendingProgress = pendingThreadProgressWrites[threadId] || null;
      const currentProgress = pendingProgress || getReadProgress()[threadId];
      if (
        !shouldAdvanceThreadProgress(currentProgress, nextPageNumber, nextFloorNumber)
      ) {
        recordReadProgressTrackingDebugEvent(
          "rp_queue_skipped_not_newer",
          `page=${nextPageNumber}, floor=${nextFloorNumber}`
        );
        return;
      }

      const createdAt = Date.now();
      pendingThreadProgressWrites[threadId] = {
        postId: String(postId),
        page: String(nextPageNumber),
        timestamp: createdAt,
        lastReadFloor: String(nextFloorNumber),
        provenance: buildReadProgressProvenance(String(threadId), String(nextPageNumber), {
          ...provenanceOptions,
          createdAt,
        }),
      };
      recordReadProgressTrackingDebugEvent(
        "rp_queue_write",
        `page=${nextPageNumber}, floor=${nextFloorNumber}, reason=${pendingThreadProgressWrites[threadId].provenance?.saveReason || "unknown"}`,
        {
          startupSummaryPatch: {
            queuedWrite: true,
            queuedWriteAt: createdAt,
          },
        }
      );
      schedulePendingThreadProgressPersist();
    };
    const flushPendingThreadProgressWrites = ({ suppressSyncTrigger = false } = {}) => {
      clearReadProgressPersistTimer();

      const pendingThreadIds = Object.keys(pendingThreadProgressWrites);
      if (pendingThreadIds.length === 0) {
        return false;
      }

      const progress = { ...getReadProgress() };
      let hasChanges = false;
      let appliedWriteCount = 0;
      let lastPersistedProvenance = null;

      pendingThreadIds.forEach((threadId) => {
        const pendingRecord = pendingThreadProgressWrites[threadId];
        if (!pendingRecord) return;

        const pendingPageNumber = parseInt(pendingRecord.page, 10);
        const pendingFloorNumber = parseInt(pendingRecord.lastReadFloor, 10);
        if (
          !Number.isFinite(pendingPageNumber) ||
          pendingPageNumber <= 0 ||
          !Number.isFinite(pendingFloorNumber) ||
          pendingFloorNumber <= 0
        ) {
          return;
        }

        const currentProgress = progress[threadId];
        if (
          !shouldAdvanceThreadProgress(
            currentProgress,
            pendingPageNumber,
            pendingFloorNumber
          )
        ) {
          return;
        }

        progress[threadId] = pendingRecord;
        hasChanges = true;
        appliedWriteCount += 1;
        lastPersistedProvenance = isObjectRecord(pendingRecord.provenance)
          ? { ...pendingRecord.provenance }
          : null;
      });

      pendingThreadProgressWrites = {};

      if (hasChanges) {
        recordReadProgressTrackingDebugEvent(
          "rp_persist_flush",
          `writes=${appliedWriteCount}, suppressSync=${suppressSyncTrigger ? "yes" : "no"}, provenance=${lastPersistedProvenance?.saveReason || "unknown"}`
        );
        saveReadProgress(progress, suppressSyncTrigger);
        if (readProgressTrackingState) {
          readProgressTrackingState.lastPersistedAt = Date.now();
          readProgressTrackingState.lastPersistedProvenance = lastPersistedProvenance;
          readProgressTrackingState.lastPersistedWasInitializationNoise =
            lastPersistedProvenance?.saveKind === "initialization_noise";
        }
        return true;
      }
      return false;
    };
    const schedulePendingThreadProgressPersist = () => {
      if (readProgressPersistTimeout) return;
      // LAN 传输下没有 GitHub 频率压力，落盘去抖降到 1s，让进度更快进入推送链路；
      // 关闭 LAN 时保持原有 5s，行为不变。
      const persistDebounceMs = isLanSyncTransportActive()
        ? READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS
        : READ_PROGRESS_PERSIST_DEBOUNCE_MS;
      if (readProgressTrackingState) {
        readProgressTrackingState.pendingPersistDueAt =
          Date.now() + persistDebounceMs;
      }
      recordReadProgressTrackingDebugEvent(
        "rp_persist_scheduled",
        `dueIn=${persistDebounceMs}ms`
      );
      readProgressPersistTimeout = setTimeout(() => {
        readProgressPersistTimeout = null;
        if (readProgressTrackingState) {
          readProgressTrackingState.pendingPersistDueAt = 0;
        }
        flushPendingThreadProgressWrites();
      }, persistDebounceMs);
    };
    const isReadProgressInteractionTarget = (target) =>
      target instanceof Element &&
      Boolean(
        target.closest(
          "input, textarea, select, [contenteditable=''], [contenteditable='true']"
        )
      );
    const markReadProgressReadingConfirmed = (reason) => {
      if (!readProgressTrackingState) {
        resetReadProgressTrackingState();
      }
      if (!readProgressTrackingState.hasConfirmedReading) {
        readProgressTrackingState.hasConfirmedReading = true;
        readProgressTrackingState.confirmedAt = Date.now();
      }
      readProgressTrackingState.confirmationReason =
        normalizeReadProgressSaveReason(reason) ||
        READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE;
      readProgressTrackingState.stage = READ_PROGRESS_STAGE_READING_CONFIRMED;
      recordReadProgressTrackingDebugEvent(
        "rp_reading_confirmed",
        `reason=${readProgressTrackingState.confirmationReason}`,
        {
          confirmationReason: readProgressTrackingState.confirmationReason,
          confirmationTimestamp: readProgressTrackingState.confirmedAt,
          startupSummaryPatch: {
            firstConfirmationReason: readProgressTrackingState.confirmationReason,
            firstConfirmationAt: readProgressTrackingState.confirmedAt,
          },
        }
      );
    };
    const requiresExplicitInteractionForReadProgressConfirmation = () =>
      Boolean(
        readProgressTrackingState?.initiatedWhileHidden === true ||
          readProgressTrackingState?.passiveBackgroundOpened === true
      );
    const hasFocusedReadProgressSession = () =>
      typeof document.hasFocus === "function" ? document.hasFocus() === true : false;
    const resolveReadProgressConfirmationReason = (preferredReason = "") => {
      if (!readProgressTrackingState?.hasConfirmedVisiblePost) {
        return "";
      }
      const normalizedPreferredReason =
        normalizeReadProgressSaveReason(preferredReason);
      const requiresExplicitInteraction =
        requiresExplicitInteractionForReadProgressConfirmation();
      const visibleSince = Number(readProgressTrackingState.visibleSince) || 0;
      const hasStableVisibleWindow =
        document.visibilityState === "visible" &&
        visibleSince > 0 &&
        Date.now() - visibleSince >= READ_PROGRESS_CONFIRM_VISIBLE_MS;
      if (requiresExplicitInteraction) {
        if (
          (
            readProgressTrackingState.lastInteractionAt > 0 ||
            hasFocusedReadProgressSession()
          ) &&
          hasStableVisibleWindow
        ) {
          return readProgressTrackingState.lastInteractionAt > 0
            ? READ_PROGRESS_SAVE_REASON_USER_INTERACTION
            : READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE;
        }
        return "";
      }
      if (
        normalizedPreferredReason === READ_PROGRESS_SAVE_REASON_USER_INTERACTION &&
        readProgressTrackingState.lastInteractionAt > 0
      ) {
        return normalizedPreferredReason;
      }
      if (readProgressTrackingState.lastInteractionAt > 0) {
        return READ_PROGRESS_SAVE_REASON_USER_INTERACTION;
      }
      if (hasStableVisibleWindow) {
        return READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE;
      }
      return "";
    };
    const saveCurrentReadProgress = ({ reason = "" } = {}) => {
      if (!readProgressContext) return;

      const candidateRecord = resolveReadProgressCandidateRecord();
      if (!candidateRecord) return;

      const { postId: finalPostId, floor: maxFloor } = candidateRecord;
      readProgressLastVisibleRecord = { postId: finalPostId, floor: maxFloor };

      const normalizedReason = normalizeReadProgressSaveReason(reason);
      const isFlushReason = normalizedReason.endsWith("_flush");
      if (!readProgressTrackingState?.hasConfirmedReading) {
        const confirmationReason =
          resolveReadProgressConfirmationReason(normalizedReason);
        if (!confirmationReason) {
          const visibleSince = Number(readProgressTrackingState?.visibleSince) || 0;
          const visibleForMs =
            visibleSince > 0 ? Math.max(0, Date.now() - visibleSince) : 0;
          recordReadProgressTrackingDebugEvent(
            "rp_save_blocked",
            `requested=${normalizedReason || "none"}, candidate=${formatReadProgressDebugCandidateRecord(candidateRecord)}, visibleFor=${visibleForMs}ms, lastInteraction=${readProgressTrackingState?.lastInteractionType || "none"}, requiresInteraction=${requiresExplicitInteractionForReadProgressConfirmation() ? "yes" : "no"}`
          );
          return;
        }
        markReadProgressReadingConfirmed(confirmationReason);
      } else if (
        document.visibilityState !== "visible" &&
        !isFlushReason
      ) {
        recordReadProgressTrackingDebugEvent(
          "rp_save_blocked_hidden",
          `requested=${normalizedReason || "none"}, candidate=${formatReadProgressDebugCandidateRecord(candidateRecord)}`
        );
        return;
      }

      const effectiveSaveReason = isFlushReason
        ? normalizedReason
        : readProgressTrackingState.confirmationReason ||
          READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE;

      if (
        document.visibilityState === "visible" &&
        getSettings().showReadIndicator
      ) {
        updateReadIndicatorUI(finalPostId);
      }
      updateThreadProgress(
        readProgressContext.threadId,
        finalPostId,
        readProgressContext.currentPage,
        maxFloor,
        {
          saveReason: effectiveSaveReason,
          documentVisibilityState: document.visibilityState,
          hadConfirmedVisiblePost:
            readProgressTrackingState.hasConfirmedVisiblePost === true,
          initiatedWhileHidden:
            readProgressTrackingState.initiatedWhileHidden === true,
        }
      );
    };
    const flushReadProgressSave = ({
      reason = READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH,
      allowSessionFinalize = false,
    } = {}) => {
      clearReadProgressSaveTimer();
      if (allowSessionFinalize) {
        saveCurrentReadProgress({ reason });
      }
      flushPendingThreadProgressWrites();
    };
    const handleLifecycle = ({ phase = "", event = null } = {}) => {
      const hasTrackingContext = Boolean(readProgressContext || pageObserver);
      if (phase === "hidden") {
        if (hasTrackingContext) {
          handleReadProgressVisibilityChange();
        } else {
          flushReadProgressSave({
            reason: READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH,
            allowSessionFinalize: true,
          });
        }
        return {
          status: "completed",
          reason: READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH,
        };
      }
      if (phase === "visible") {
        if (!hasTrackingContext) {
          return { status: "skipped", reason: "no_tracking_context" };
        }
        handleReadProgressVisibilityChange();
        return { status: "completed", reason: "visibility_visible" };
      }
      if (phase === "pageshow") {
        if (!hasTrackingContext) {
          return { status: "skipped", reason: "no_tracking_context" };
        }
        handleReadProgressPageShowForDebug(event);
        return { status: "completed", reason: "pageshow" };
      }
      if (!["pagehide", "beforeunload"].includes(phase)) {
        return { status: "skipped", reason: "unsupported_phase" };
      }
      const reason =
        phase === "pagehide"
          ? READ_PROGRESS_SAVE_REASON_PAGEHIDE_FLUSH
          : phase === "beforeunload"
            ? READ_PROGRESS_SAVE_REASON_BEFOREUNLOAD_FLUSH
            : READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH;
      flushReadProgressSave({
        reason,
        allowSessionFinalize: true,
      });
      return { status: "completed", reason };
    };
    const scheduleReadProgressSave = (reason = READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE) => {
      if (!readProgressContext) {
        return;
      }
      const candidateRecord = resolveReadProgressCandidateRecord();
      if (document.visibilityState !== "visible") {
        if (candidateRecord) {
          recordReadProgressTrackingDebugEvent(
            "rp_save_schedule_skipped_hidden",
            `requested=${normalizeReadProgressSaveReason(reason) || READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE}, candidate=${formatReadProgressDebugCandidateRecord(candidateRecord)}`
          );
        }
        return;
      }
      if (!candidateRecord) {
        return;
      }
      clearReadProgressSaveTimer();
      const normalizedReason =
        normalizeReadProgressSaveReason(reason) ||
        READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE;
      const dueAt = Date.now() + READ_PROGRESS_CONFIRM_VISIBLE_MS;
      readProgressSaveDueAt = dueAt;
      if (readProgressTrackingState) {
        readProgressTrackingState.pendingSaveReason = normalizedReason;
        readProgressTrackingState.pendingSaveScheduledAt = Date.now();
      }
      recordReadProgressTrackingDebugEvent(
        "rp_save_scheduled",
        `reason=${normalizedReason}, candidate=${formatReadProgressDebugCandidateRecord(candidateRecord)}, dueIn=${READ_PROGRESS_CONFIRM_VISIBLE_MS}ms`
      );
      readProgressSaveTimeout = setTimeout(() => {
        readProgressSaveTimeout = null;
        readProgressSaveDueAt = 0;
        if (readProgressTrackingState) {
          readProgressTrackingState.pendingSaveScheduledAt = 0;
        }
        saveCurrentReadProgress({ reason: normalizedReason });
      }, READ_PROGRESS_CONFIRM_VISIBLE_MS);
    };
    const handleReadProgressUserInteraction = (interactionType) => {
      if (!readProgressContext || document.visibilityState !== "visible") {
        return;
      }
      if (!readProgressTrackingState) {
        resetReadProgressTrackingState();
      }
      readProgressTrackingState.lastInteractionAt = Date.now();
      readProgressTrackingState.lastInteractionType = String(interactionType || "").trim();
      recordReadProgressTrackingDebugEvent(
        "rp_interaction",
        `type=${readProgressTrackingState.lastInteractionType || "unknown"}`
      );
      if (resolveReadProgressCandidateRecord()) {
        scheduleReadProgressSave(READ_PROGRESS_SAVE_REASON_USER_INTERACTION);
      }
    };
    const handleReadProgressWheel = () => {
      handleReadProgressUserInteraction("wheel");
    };
    const handleReadProgressTouchStart = () => {
      handleReadProgressUserInteraction("touchstart");
    };
    const handleReadProgressKeydown = (event) => {
      if (
        !event ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isReadProgressInteractionTarget(event.target) ||
        !READ_PROGRESS_INTERACTION_CONFIRM_KEYS.has(event.key)
      ) {
        return;
      }
      handleReadProgressUserInteraction("keydown");
    };
    const handleReadProgressVisibilityChange = () => {
      recordReadProgressTrackingDebugEvent(
        "rp_visibilitychange",
        `next=${document.visibilityState}`,
        {
          startupSummaryPatch: {
            firstVisibilityChange: document.visibilityState,
            firstVisibilityChangeAt: Date.now(),
          },
        }
      );
      if (document.visibilityState === "hidden") {
        if (readProgressTrackingState) {
          readProgressTrackingState.visibleSince = 0;
        }
        flushReadProgressSave({
          reason: READ_PROGRESS_SAVE_REASON_VISIBILITY_HIDDEN_FLUSH,
          allowSessionFinalize: true,
        });
        return;
      }
      if (!readProgressTrackingState) {
        resetReadProgressTrackingState();
      }
      readProgressTrackingState.visibleSince = Date.now();
      const candidateRecord = resolveReadProgressCandidateRecord();
      if (candidateRecord) {
        markReadProgressVisibleRecord(candidateRecord);
        scheduleReadProgressSave(READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE);
      }
    };
    const handleReadProgressPageShowForDebug = (event) => {
      recordReadProgressTrackingDebugEvent(
        "rp_pageshow",
        `persisted=${event?.persisted === true ? "yes" : "no"}`,
        {
          startupSummaryPatch: {
            firstPageshowKind: event?.persisted === true ? "persisted" : "normal",
            firstPageshowAt: Date.now(),
          },
        }
      );
    };
    const handleReadProgressWindowFocus = () => {
      recordReadProgressTrackingDebugEvent("rp_focus", "", {
        startupSummaryPatch: {
          firstFocusAt: Date.now(),
        },
      });
    };
    const handleReadProgressWindowBlur = () => {
      recordReadProgressTrackingDebugEvent("rp_blur");
    };
    const resetReadProgressObserver = ({
      clearObservedMarkers = false,
      flushPendingProgress = false,
    } = {}) => {
      if (flushPendingProgress) {
        flushReadProgressSave({
          reason: READ_PROGRESS_SAVE_REASON_PAGEHIDE_FLUSH,
          allowSessionFinalize: true,
        });
      } else {
        clearReadProgressSaveTimer();
        clearReadProgressPersistTimer();
        pendingThreadProgressWrites = {};
      }
      if (pageObserver) {
        pageObserver.disconnect();
        pageObserver = null;
      }
      readProgressVisiblePosts.clear();
      readProgressLastVisibleRecord = null;
      readProgressFirstPostId = null;
      readProgressContext = null;
      resetReadProgressTrackingState();
      window.removeEventListener("focus", handleReadProgressWindowFocus);
      window.removeEventListener("blur", handleReadProgressWindowBlur);
      document.removeEventListener("wheel", handleReadProgressWheel);
      document.removeEventListener("touchstart", handleReadProgressTouchStart);
      document.removeEventListener("keydown", handleReadProgressKeydown);
      if (clearObservedMarkers) {
        s1pReadProgressObserverStats.observeCalls = 0;
        s1pReadProgressObserverStats.callbacks = 0;
        s1pReadProgressObserverStats.parseFailures = 0;
        document
          .querySelectorAll('table[id^="pid"][data-s1p-observed]')
          .forEach((el) => {
            el.removeAttribute("data-s1p-observed");
          });
      }
    };
    const trackReadProgressInThread = (postTables = null) => {
      const settings = getSettings();
      const postListElement = document.getElementById("postlist");
      if (
        settings.enableGeneralSettings !== true ||
        settings.enableReadProgress !== true ||
        !postListElement
      ) {
        if (
          pageObserver ||
          readProgressSaveTimeout ||
          readProgressPersistTimeout ||
          readProgressContext ||
          Object.keys(pendingThreadProgressWrites).length > 0
        ) {
          resetReadProgressObserver({
            clearObservedMarkers: true,
            flushPendingProgress: true,
          });
        }
        return;
      }

      let threadId = null;
      const threadIdMatch = window.location.href.match(/thread-(\d+)-/);
      if (threadIdMatch) {
        threadId = threadIdMatch[1];
      } else {
        const params = new URLSearchParams(window.location.search);
        threadId = params.get("tid") || params.get("ptid");
      }
      if (!threadId) {
        const tidInput = document.querySelector('input[name="tid"]#tid');
        if (tidInput) {
          threadId = tidInput.value;
        }
      }
      if (!threadId) return;

      let currentPage = "1";
      const threadPageMatch = window.location.href.match(/thread-\d+-(\d+)-/);
      const params = new URLSearchParams(window.location.search);
      if (threadPageMatch) {
        currentPage = threadPageMatch[1];
      } else if (params.has("page")) {
        currentPage = params.get("page");
      } else {
        const currentPageElement = document.querySelector("div.pg strong");
        if (currentPageElement && !isNaN(currentPageElement.textContent.trim())) {
          currentPage = currentPageElement.textContent.trim();
        }
      }

      const hasContextChanged =
        !readProgressContext ||
        readProgressContext.threadId !== threadId ||
        readProgressContext.currentPage !== currentPage;
      if (hasContextChanged) {
        readProgressVisiblePosts.clear();
        readProgressLastVisibleRecord = null;
        readProgressFirstPostId = null;
        clearReadProgressSaveTimer();
        resetReadProgressTrackingState();
      }
      readProgressContext = { threadId, currentPage };
      if (readProgressTrackingState) {
        readProgressTrackingState.startupSummarySessionKey =
          buildReadProgressStartupSummarySessionKey({
            threadId,
            page: currentPage,
          });
      }
      let backgroundOpenHint = null;
      if (hasContextChanged) {
        backgroundOpenHint = consumeBackgroundOpenThreadHint({
          threadId,
          page: currentPage,
        });
        if (backgroundOpenHint && readProgressTrackingState) {
          readProgressTrackingState.passiveBackgroundOpened = true;
          readProgressTrackingState.backgroundOpenSessionId =
            backgroundOpenHint.sessionId || "";
        }
      }
      refreshReadProgressFirstPostId();
      const initialVisibility = document.visibilityState;
      const initialHasFocus =
        typeof document.hasFocus === "function" ? document.hasFocus() : null;
      const readProgressContextDebugOptions = hasContextChanged
        ? {
            startupSnapshot: `page=${currentPage}, vis=${initialVisibility}, focus=${initialHasFocus === true ? "yes" : initialHasFocus === false ? "no" : "unknown"}`,
            startupSummaryPatch: {
              initialVisibility,
              initialFocus: initialHasFocus,
              page: currentPage,
              startedAt: Number(readProgressTrackingState?.startedAt) || Date.now(),
              passiveBackgroundOpened:
                readProgressTrackingState?.passiveBackgroundOpened === true,
            },
          }
        : {};
      recordReadProgressTrackingDebugEvent(
        hasContextChanged ? "rp_context_init" : "rp_context_refresh",
        `page=${currentPage}, initVisibility=${initialVisibility}, hasFocus=${initialHasFocus === true ? "yes" : initialHasFocus === false ? "no" : "unknown"}`,
        readProgressContextDebugOptions
      );

      // --- [核心修改] 确保 pageObserver 只初始化一次，并能监控后续新增的元素 ---
      if (!pageObserver) {
        recordReadProgressTrackingDebugEvent("rp_observer_bound");
        pageObserver = new IntersectionObserver(
          (entries) => {
            s1pReadProgressObserverStats.callbacks += 1;
            entries.forEach((entry) => {
              const record = getReadProgressRecordFromPostTable(entry.target, {
                fallbackToFirstPostFloor: true,
                firstPostIdHint: readProgressFirstPostId,
              });
              const postId = record?.postId || getPostIdFromPostTable(entry.target);
              if (!postId) {
                return;
              }
              if (entry.isIntersecting && !record) {
                s1pReadProgressObserverStats.parseFailures += 1;
              }
              if (entry.isIntersecting) {
                if (record && record.floor > 0) {
                  readProgressVisiblePosts.set(postId, record.floor);
                  // 记录最近一次进入可见范围的楼层，用于可见集合暂时为空时的兜底。
                  readProgressLastVisibleRecord = {
                    postId: record.postId,
                    floor: record.floor,
                  };
                  if (document.visibilityState === "visible") {
                    markReadProgressVisibleRecord(record);
                  }
                } else {
                  readProgressVisiblePosts.delete(postId);
                }
              } else {
                readProgressVisiblePosts.delete(postId);
              }
            });
            scheduleReadProgressSave(READ_PROGRESS_SAVE_REASON_VISIBLE_STABLE);
          },
          { threshold: 0.3 }
        );

        window.removeEventListener("focus", handleReadProgressWindowFocus);
        window.removeEventListener("blur", handleReadProgressWindowBlur);
        document.removeEventListener("wheel", handleReadProgressWheel);
        document.removeEventListener("touchstart", handleReadProgressTouchStart);
        document.removeEventListener("keydown", handleReadProgressKeydown);
        window.addEventListener("focus", handleReadProgressWindowFocus);
        window.addEventListener("blur", handleReadProgressWindowBlur);
        document.addEventListener("wheel", handleReadProgressWheel, { passive: true });
        document.addEventListener("touchstart", handleReadProgressTouchStart, {
          passive: true,
        });
        document.addEventListener("keydown", handleReadProgressKeydown);
      }

      const scopedRoots = normalizeScopeRoots(postTables);
      const targetPostTables =
        scopedRoots === null
          ? Array.from(document.querySelectorAll('table[id^="pid"]'))
          : collectNodesByScope(scopedRoots, 'table[id^="pid"]');

      // [新增] 每次函数运行时（包括页面动态变化后），都检查并添加未被监控的帖子
      targetPostTables.forEach((el) => {
        // 使用一个自定义属性来避免重复添加监控
        if (!el.dataset.s1pObserved) {
          s1pReadProgressObserverStats.observeCalls += 1;
          pageObserver.observe(el);
          el.dataset.s1pObserved = "true";
        }
      });
    };

    const discard = (threadId) => {
      const normalizedThreadId = normalizeNumericId(threadId);
      if (
        !normalizedThreadId ||
        !Object.prototype.hasOwnProperty.call(
          pendingThreadProgressWrites,
          normalizedThreadId
        )
      ) {
        return false;
      }
      delete pendingThreadProgressWrites[normalizedThreadId];
      return true;
    };
    const readState = () => ({
      active: Boolean(readProgressContext || pageObserver),
      context: readProgressContext ? { ...readProgressContext } : null,
      guard: getReadProgressProbeGuardState(),
    });
    const recordLocalMutation = ({ phase = "", triggerSync = true } = {}) => {
      const eventTimestamp = Date.now();
      recordReadProgressDebugEvent("rp_last_modified", {
        detail: `phase=${phase}, triggerSync=${triggerSync ? "yes" : "no"}, pendingReason=${triggerSync ? "read_progress" : "timestamp_only"}`,
        timestamp: eventTimestamp,
        threadId: readProgressContext?.threadId || "",
        hadConfirmedVisiblePost:
          readProgressTrackingState?.hasConfirmedVisiblePost === true,
        startupSummaryPatch: buildReadProgressStartupSummaryPatch(
          {
            lastModifiedTriggered: true,
            lastModifiedAt: eventTimestamp,
            updatedAt: eventTimestamp,
          },
          { eventType: "rp_last_modified" }
        ),
      });
    };

    return Object.freeze({
      attach: trackReadProgressInThread,
      discard,
      handleLifecycle,
      readState,
      recordLocalMutation,
      reset: resetReadProgressObserver,
    });
  })();

  registerSyncLifecycleLocalMutationFinalizer(
    "read_progress",
    (input) => s1pReadingProgressSession.handleLifecycle(input)
  );



  return {
    isThreadListPage,
    scheduleProgressJumpButtonsRefresh,
    initializeReadProgressCrossTabRefresh,
    addProgressJumpButtons,
    addProgressJumpButtonsForRows,
    updateReadIndicatorUI,
    getCurrentLoggedInUid,
    parsePostFloorFromTable,
    s1pReadingProgressSession,
  };
};
