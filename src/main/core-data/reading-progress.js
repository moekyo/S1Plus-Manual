import { escapeHTML } from "../../shared/sanitize.js";

export const createReadingProgressUiModule = ({
  CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE,
  CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP,
  bindEscCloseForStyledModal,
  buildS1pDialogContentClassName,
  buildSettingsSecondaryModalClassName,
  clearReadingProgressModalEscHandler,
  closeS1pModalSurface,
  createAdvancedConfirmationModal,
  createModalCloseButton,
  createS1pModalBackdropClickGuard,
  getCurrentThreadId,
  getReadProgress,
  getReadProgressGroupPeriodText,
  getSettings,
  groupReadProgressByTime,
  mountS1pModalSurface,
  recordPendingCleanupInfo,
  saveReadProgress,
  setReadingProgressModalEscHandler,
  showMessage,
}) => {
  const cleanupOldReadProgress = async () => {
    const settings = getSettings();
    // 只有在自动清理模式下才执行清理
    if (settings.cleanupMode !== "auto") return;
    if (
      !settings.readingProgressCleanupDays ||
      settings.readingProgressCleanupDays <= 0
    )
      return;
    const progress = getReadProgress();
    const originalCount = Object.keys(progress).length;
    if (originalCount === 0) return;

    const now = Date.now();
    const maxAge = settings.readingProgressCleanupDays * 24 * 60 * 60 * 1000;
    const cleanedProgress = {};
    let cleanedCount = 0;

    for (const threadId in progress) {
      if (Object.prototype.hasOwnProperty.call(progress, threadId)) {
        const record = progress[threadId];
        if (record.timestamp && now - record.timestamp < maxAge) {
          cleanedProgress[threadId] = record;
        } else {
          cleanedCount++;
        }
      }
    }

    if (cleanedCount > 0) {
      console.log(
        `S1 Plus: Cleaned up ${cleanedCount} old reading progress records (older than ${settings.readingProgressCleanupDays} days).`
      );
      const removedThreadIds = Object.keys(progress).filter(
        (threadId) => !Object.prototype.hasOwnProperty.call(cleanedProgress, threadId)
      );
      await recordPendingCleanupInfo({
        source: CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE,
        cleanupModeAtCreation: settings.cleanupMode,
        createdAt: now,
        deletedCount: cleanedCount,
        threadIds: removedThreadIds,
        initiatedFromThreadId: getCurrentThreadId(),
        beforeProgress: progress,
        afterProgress: cleanedProgress,
      });
      // [核心修正] 将 suppressSyncTrigger 改为 false，以确保时间戳被更新
      saveReadProgress(cleanedProgress, false);
    }
  };

  // 手动清理阅读记录
  /**
   * 删除指定时间范围内的阅读记录
   * @param {Array} ageRange - 时间范围 [minMs, maxMs]
   * @param {string} groupLabel - 分组标签（用于提示信息）
   */
  const deleteProgressGroup = async (ageRange, groupLabel) => {
    const progress = getReadProgress();
    const originalCount = Object.keys(progress).length;
    if (originalCount === 0) {
      showMessage("暂无阅读记录", true);
      return;
    }

    const now = Date.now();
    const [minAge, maxAge] = ageRange;
    const cleanedProgress = {};
    const removedThreadIds = [];
    let deletedCount = 0;

    for (const threadId in progress) {
      if (Object.prototype.hasOwnProperty.call(progress, threadId)) {
        const record = progress[threadId];
        if (record.timestamp) {
          const age = now - record.timestamp;
          // 如果不在删除范围内，则保留
          if (age < minAge || age >= maxAge) {
            cleanedProgress[threadId] = record;
          } else {
            deletedCount++;
            removedThreadIds.push(threadId);
          }
        } else {
          // 没有时间戳的记录保留
          cleanedProgress[threadId] = record;
        }
      }
    }

    if (deletedCount > 0) {
      await recordPendingCleanupInfo({
        source: CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP,
        cleanupModeAtCreation: getSettings().cleanupMode,
        createdAt: now,
        deletedCount,
        threadIds: removedThreadIds,
        initiatedFromThreadId: getCurrentThreadId(),
        beforeProgress: progress,
        afterProgress: cleanedProgress,
      });
      saveReadProgress(cleanedProgress, false);
      showMessage(`成功删除"${groupLabel}"分组的 ${deletedCount} 条阅读记录`, true);
      // 刷新弹窗内容
      const modal = document.querySelector(".s1p-reading-progress-modal");
      if (modal) {
        clearReadingProgressModalEscHandler();
        // 关闭当前弹窗并重新打开
        modal.remove();
        setTimeout(() => createReadingProgressDetailModal(), 100);
      }
    } else {
      showMessage(`"${groupLabel}"分组没有记录需要删除`, true);
    }
  };

  /**
   * 创建阅读记录详情弹窗
   */
  const createReadingProgressDetailModal = () => {
    clearReadingProgressModalEscHandler();
    // 移除已存在的弹窗
    document.querySelector(".s1p-reading-progress-modal")?.remove();

    const settingsModalContent = document.querySelector(
      ".s1p-modal > .s1p-modal-content"
    );
    if (!settingsModalContent) {
      return;
    }
    const surfaceContext = {
      host: settingsModalContent,
      isSettingsSecondaryModal: true,
    };

    const progress = getReadProgress();
    const totalCount = Object.keys(progress).length;

    if (totalCount === 0) {
      showMessage("暂无阅读记录", true);
      return;
    }

    // 按时间分组
    const groups = groupReadProgressByTime(progress);

    // 创建弹窗
    const modal = document.createElement("div");
    modal.className = buildSettingsSecondaryModalClassName(
      "s1p-confirm-modal",
      "s1p-reading-progress-modal"
    );

    const content = document.createElement("div");
    content.className = buildS1pDialogContentClassName(
      surfaceContext,
      "wide"
    );

    const closeIcon = createModalCloseButton({
      ariaLabel: "关闭窗口",
      tooltipText: "关闭窗口",
      extraClassName: "s1p-close-modal",
    });
    content.appendChild(closeIcon);

    const body = document.createElement("div");
    body.className = "s1p-confirm-body";

    const title = document.createElement("h2");
    title.style.fontSize = "18px";
    title.style.fontWeight = "600";
    title.style.margin = "0 0 4px 0";
    title.textContent = "阅读记录详情";
    body.appendChild(title);

    const summary = document.createElement("p");
    summary.style.fontSize = "13px";
    summary.style.color = "var(--s1p-desc-t)";
    summary.style.margin = "0 0 16px 0";
    summary.textContent = `共 ${totalCount} 条阅读记录`;
    body.appendChild(summary);

    const table = document.createElement("div");
    table.className = "s1p-sync-comparison-table";

    const headerRow = document.createElement("div");
    headerRow.className = "s1p-sync-comparison-row s1p-sync-comparison-header";
    ["时间范围", "记录数", "操作"].forEach((text) => {
      const headerCell = document.createElement("div");
      headerCell.className = "s1p-sync-comparison-value";
      if (text === "时间范围") {
        headerCell.className = "s1p-sync-comparison-label";
      }
      headerCell.textContent = text;
      headerRow.appendChild(headerCell);
    });
    table.appendChild(headerRow);

    groups.forEach((group) => {
      const row = document.createElement("div");
      row.className = "s1p-sync-comparison-row";
      const groupLabel = String(group?.label ?? "");

      const labelCell = document.createElement("div");
      labelCell.className = "s1p-sync-comparison-label";
      const labelMain = document.createElement("span");
      labelMain.textContent = groupLabel;
      labelCell.appendChild(labelMain);

      const periodText = getReadProgressGroupPeriodText(
        groupLabel,
        group?.ageRange
      );
      if (periodText) {
        const periodEl = document.createElement("span");
        periodEl.className = "s1p-progress-group-period";
        periodEl.textContent = periodText;
        labelCell.appendChild(periodEl);
      }
      row.appendChild(labelCell);

      const countCell = document.createElement("div");
      countCell.className = "s1p-sync-comparison-value";
      countCell.textContent = `${group?.count || 0} 条`;
      row.appendChild(countCell);

      const actionCell = document.createElement("div");
      actionCell.className = "s1p-sync-comparison-value";

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "s1p-btn s1p-red-btn s1p-progress-group-delete";
      deleteBtn.style.padding = "4px 12px";
      deleteBtn.style.fontSize = "13px";
      deleteBtn.textContent = "删除";
      deleteBtn.addEventListener("click", (e) => {
        e.preventDefault();
        const ageRange = group?.ageRange;
        const label = String(group?.label ?? "");

        // 二次确认
        createAdvancedConfirmationModal(
          "确认删除",
          `<p>确定要删除"${escapeHTML(label)}"分组的所有阅读记录吗？</p><p>此操作不可撤销。</p>`,
          [
            {
              text: "取消",
              className: "s1p-cancel",
              action: () => { },
            },
            {
              text: "确认删除",
              className: "s1p-confirm",
              action: async () => {
                await deleteProgressGroup(ageRange, label);
              },
            },
          ],
          { allowBodyHtml: true, useSettingsSecondaryModal: true }
        );
      });
      actionCell.appendChild(deleteBtn);

      row.appendChild(actionCell);
      table.appendChild(row);
    });

    body.appendChild(table);
    content.appendChild(body);
    modal.appendChild(content);

    // 关闭弹窗函数
    let isClosing = false;
    const closeModal = () => {
      if (isClosing) {
        return;
      }
      isClosing = true;
      clearReadingProgressModalEscHandler();
      closeS1pModalSurface(modal, {
        content,
        surfaceContext,
        contentAnimationMs: 250,
      });
    };
    setReadingProgressModalEscHandler(bindEscCloseForStyledModal({
      onClose: closeModal,
      shouldHandle: () => modal.isConnected,
      blurAfterCloseMs: 250,
    }));

    // 点击遮罩层关闭
    const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
    modal.addEventListener("click", (e) => {
      if (shouldCloseOnBackdropClick(e)) {
        closeModal();
      }
    });

    // 关闭按钮
    const closeBtn = modal.querySelector(".s1p-close-modal");
    if (closeBtn) {
      closeBtn.addEventListener("click", closeModal);
    }

    mountS1pModalSurface(modal, {
      content,
      surfaceContext,
      contentAnimationMs: 250,
    });
  };

  return {
    cleanupOldReadProgress,
    createReadingProgressDetailModal,
  };
};
