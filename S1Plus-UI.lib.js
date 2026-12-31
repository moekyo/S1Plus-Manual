// ==UserScript==
// @name         S1Plus UI Library
// @namespace    http://tampermonkey.net/
// @version      7.5.2
// @description  S1 Plus 的 UI 库：设置弹窗、确认/输入对话框、日期选择器、标签与显示浮层、楼层按钮、阅读进度 UI、自动签到与浮动控件
// @author       moekyo
// @license      MIT
// ==/UserScript==

/**
 * S1 Plus UI Library (Non-minified Greasy Fork Library)
 * Version: 7.2.6
 * License: MIT
 *
 * Provides UI creation modules extracted from S1Plus.js (settings/management
 * modals, confirmation/input dialogs, date picker, tag/display popovers,
 * thread/post action buttons, reading progress UI, auto-sign UI, and custom
 * floating controls). Loaded via @require before S1Plus.js in Tampermonkey
 * and Violentmonkey >= 2.21.
 */
function createS1pUiModule(deps) {
  "use strict";

  const createUiDialogsModule = ({
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    BACKGROUND_SYNC_LOCK_KEY,
    FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY,
    GLOBAL_SYNC_LOCK_KEY,
    MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION,
    MANUAL_SYNC_INTENT_PHASE_QUEUED,
    MANUAL_SYNC_INTENT_STALE_MS,
    MANUAL_SYNC_LOCK_KEY,
    S1P_DIALOG_CONTENT_CLASS,
    S1P_SETTINGS_SECONDARY_GLASS_CLASS,
    S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS,
    STARTUP_SYNC_LOCK_KEY,
    bindEscCloseForStyledModal,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pModalSurfaceClassName,
    buildSettingsSecondaryModalClassName,
    clearLocalAutoSyncSchedulingForManualOverride,
    closeS1pModalSurface,
    createAdvancedConfirmationModal,
    createS1pModalBackdropClickGuard,
    extractUidFromProfileHref,
    getActiveSyncLockSnapshot,
    getDefaultManualSyncIntentCoordinatorRef,
    getManualSyncIntentBoundaryDeferred,
    getS1pLayoutViewportWidth,
    getS1pSyncSystem,
    getSettings,
    getSyncExecutionSettlementDepth,
    handleForcePull,
    handleForcePush,
    hasAnyActiveSyncLock,
    isManualSyncActionBusy,
    isS1pReducedMotionPreferred,
    isSettingsSecondaryGlassContext,
    mountS1pModalSurface,
    normalizeManualSyncIntent,
    normalizeNumericId,
    normalizeS1pSyncTokenExpiryDate,
    recoverPendingAutoSyncIfNeeded,
    refreshAutoSyncIndicatorRuntimeDisplay,
    refreshSinglePostActions,
    resolveS1pModalSurfaceContext,
    s1pNewDiagnosticOperation,
    s1pObserveSyncLocks,
    s1pReadSyncLockEvidence,
    s1pRecordDiagnosticEvent,
    sanitizeSubtitleHtml,
    setAutoSyncIndicatorPendingState,
    setCustomTooltip,
    setDefaultManualSyncIntentCoordinatorRef,
    setManualSyncIntentBoundaryDeferred,
    setManualSyncIntentBoundaryHandler,
    setManualSyncPriorityGateEvaluator,
    setSanitizedIconHtml,
    unbindEscCloseForStyledModal,
  }) => {
    const formatDate = (timestamp) => new Date(timestamp).toLocaleString("zh-CN");

    let currentToast = null; // 用一个全局变量来管理当前的提示框实例
    const GLOBAL_TOAST_ROOT_ID = "s1p-global-toast-root";

    const getGlobalToastRoot = () => {
      let root = document.getElementById(GLOBAL_TOAST_ROOT_ID);
      if (!root) {
        root = document.createElement("div");
        root.id = GLOBAL_TOAST_ROOT_ID;
        document.body.appendChild(root);
      } else if (root.parentElement !== document.body) {
        document.body.appendChild(root);
      }
      return root;
    };

    const resolveToastMountTarget = (options = {}) => {
      const explicitTarget =
        options && options.container instanceof Element ? options.container : null;
      if (explicitTarget) {
        return explicitTarget;
      }
      return getGlobalToastRoot();
    };

    const applyToastResponsiveWidth = (toast, mountTarget, options = {}) => {
      if (
        !(toast instanceof Element) ||
        !(mountTarget instanceof Element)
      ) {
        return;
      }

      const isGlobal = mountTarget.id === GLOBAL_TOAST_ROOT_ID;
      let availableWidth;

      if (isGlobal) {
        const viewportWidth = getS1pLayoutViewportWidth();
        if (viewportWidth <= 0) {
          return;
        }
        const parsedInset = Number(options.horizontalInsetPx);
        const horizontalInset = Number.isFinite(parsedInset)
          ? Math.max(0, parsedInset)
          : 16;
        availableWidth = Math.max(80, viewportWidth - horizontalInset * 2);
      } else {
        const containerRect = mountTarget.getBoundingClientRect();
        const containerWidth = Math.floor(containerRect.width || mountTarget.clientWidth || 0);
        if (containerWidth <= 0) {
          return;
        }
        const parsedInset = Number(options.horizontalInsetPx);
        const horizontalInset = Number.isFinite(parsedInset)
          ? Math.max(0, parsedInset)
          : 16;
        availableWidth = Math.max(80, containerWidth - horizontalInset * 2);
      }

      toast.style.maxWidth = "none";
      toast.style.width = "max-content";
      toast.style.whiteSpace = "nowrap";
      toast.style.overflowWrap = "normal";
      toast.style.wordBreak = "normal";

      const requiredWidth = Math.ceil(
        toast.getBoundingClientRect().width || toast.scrollWidth || 0
      );
      toast.style.maxWidth = `${availableWidth}px`;
      if (requiredWidth > availableWidth) {
        toast.style.width = `${availableWidth}px`;
        toast.style.whiteSpace = "normal";
        toast.style.overflowWrap = "break-word";
      } else if (requiredWidth > 0) {
        toast.style.width = `${requiredWidth}px`;
      }
    };

    /**
     * [MODIFIED] 显示消息，支持 true(成功)/false(失败)/null(中立) 三种状态。
     * 默认挂载到全局 toast root；需要面板内提示时显式传入 container。
     * @param {string} message - 要显示的消息内容。
     * @param {boolean|null} isSuccess - 消息状态。
     * @param {{container?: Element, durationMs?: number, onDismiss?: Function}=} options - 可选的局部挂载容器与退场回调。
     */
    const showMessage = (message, isSuccess, options = {}) => {
      // 如果上一个提示框还存在，立即移除，防止重叠
      if (currentToast) {
        if (typeof currentToast.__s1pDismissToast === "function") {
          currentToast.__s1pDismissToast("replaced");
        } else {
          currentToast.remove();
        }
      }

      const toast = document.createElement("div");
      toast.textContent = message;
      const onDismiss =
        typeof options.onDismiss === "function" ? options.onDismiss : null;
      const durationMs = Number.isFinite(Number(options.durationMs))
        ? Math.max(0, Number(options.durationMs))
        : 3000;

      // --- [核心修正] ---
      // 使用更完善的逻辑来处理三种状态
      let toastClass = "s1p-toast-notification";
      if (isSuccess === true) {
        toastClass += " success";
      } else if (isSuccess === false) {
        toastClass += " error";
      }
      // 如果 isSuccess 是 null 或 undefined，则不添加额外 class，显示默认的黑灰色样式
      toast.className = toastClass;
      // --- [修正结束] ---

      const mountTarget = resolveToastMountTarget(options);
      mountTarget.appendChild(toast);
      applyToastResponsiveWidth(toast, mountTarget, options);
      currentToast = toast;
      let toastDismissed = false;
      toast.__s1pDismissToast = (reason = "dismissed") => {
        if (toastDismissed) {
          return;
        }
        toastDismissed = true;
        if (toast.parentNode) {
          toast.remove();
        }
        if (currentToast === toast) {
          currentToast = null;
        }
        if (onDismiss) {
          try {
            onDismiss({ reason, toast });
          } catch (error) {
            console.warn("S1 Plus: toast 退场回调执行失败。", error);
          }
        }
      };

      // 让动画生效
      setTimeout(() => {
        toast.classList.add("visible");
      }, 50);

      // 3秒后自动消失
      setTimeout(() => {
        toast.classList.remove("visible");
        toast.addEventListener(
          "transitionend",
          () => {
            toast.__s1pDismissToast("timeout");
          },
          { once: true }
        );
        setTimeout(() => {
          toast.__s1pDismissToast("timeout_fallback");
        }, 400);
      }, durationMs);
    };

    const dismissExistingConfirmModal = (
      { reason = "replaced", immediate = true } = {}
    ) => {
      const existingModal = document.querySelector(".s1p-confirm-modal");
      if (!existingModal) {
        return;
      }
      if (
        existingModal.s1p_api &&
        typeof existingModal.s1p_api.dismiss === "function"
      ) {
        existingModal.s1p_api.dismiss({ reason, immediate });
      } else {
        existingModal.remove();
      }
    };

    const createConfirmationModal = (
      title,
      subtitle,
      onConfirm,
      confirmText = "确定",
      options = {}
    ) => {
      const {
        allowSubtitleHtml = false,
        onDismiss = null,
        useSettingsSecondaryModal = false,
      } = options;

      dismissExistingConfirmModal({ reason: "replaced", immediate: true });
      const surfaceContext = resolveS1pModalSurfaceContext(
        useSettingsSecondaryModal
      );
      const modal = document.createElement("div");
      modal.className = buildS1pModalSurfaceClassName(
        surfaceContext,
        "s1p-confirm-modal"
      );

      const content = document.createElement("div");
      content.className = buildS1pDialogContentClassName(surfaceContext);

      const body = document.createElement("div");
      body.className = "s1p-confirm-body";

      const titleEl = document.createElement("div");
      titleEl.className = "s1p-confirm-title";
      titleEl.textContent = String(title ?? "");

      const subtitleEl = document.createElement("div");
      subtitleEl.className = "s1p-confirm-subtitle";
      if (allowSubtitleHtml) {
        subtitleEl.innerHTML = sanitizeSubtitleHtml(subtitle);
      } else {
        subtitleEl.textContent = String(subtitle ?? "");
      }

      body.appendChild(titleEl);
      body.appendChild(subtitleEl);

      const footer = document.createElement("div");
      footer.className = "s1p-confirm-footer";

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "s1p-confirm-btn s1p-cancel";
      cancelBtn.textContent = "取消";

      const confirmBtn = document.createElement("button");
      confirmBtn.className = "s1p-confirm-btn s1p-confirm";
      confirmBtn.textContent = String(confirmText ?? "");

      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);

      content.appendChild(body);
      content.appendChild(footer);
      modal.appendChild(content);

      let settled = false;
      let closing = false;
      const settleDismiss = (reason = "dismissed") => {
        if (settled) {
          return;
        }
        settled = true;
        if (typeof onDismiss === "function") {
          try {
            onDismiss(reason);
          } catch (error) {
            console.error("S1 Plus: 弹窗 onDismiss 执行失败。", error);
          }
        }
      };
      const closeModal = ({
        reason = "dismissed",
        invokeDismiss = true,
        immediate = false,
      } = {}) => {
        if (closing) {
          return;
        }
        if (invokeDismiss) {
          settleDismiss(reason);
        }
        closing = true;
        closeS1pModalSurface(modal, {
          content,
          surfaceContext,
          immediate,
          contentAnimationMs: 250,
        });
      };
      modal.s1p_api = {
        dismiss: ({ reason = "dismissed", immediate = false } = {}) =>
          closeModal({ reason, immediate, invokeDismiss: true }),
      };
      const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
      confirmBtn.addEventListener("click", () => {
        settled = true;
        try {
          onConfirm();
        } catch (error) {
          console.error("S1 Plus: 确认弹窗 onConfirm 执行失败。", error);
        } finally {
          closeModal({ invokeDismiss: false });
        }
      });
      cancelBtn.addEventListener("click", () => closeModal({ reason: "cancel" }));
      modal.addEventListener("click", (e) => {
        if (shouldCloseOnBackdropClick(e)) {
          closeModal({ reason: "overlay_click" });
        }
      });
      mountS1pModalSurface(modal, {
        content,
        surfaceContext,
        contentAnimationMs: 250,
      });
    };

    const s1pCreateManualSyncIntentCoordinator = (adapters = {}) => {
      let s1pManualOperationId = "";
      const s1pTraceManualIntent = (
        event,
        status,
        reason = "",
        details = {},
        operationId = s1pManualOperationId
      ) => {
        s1pRecordDiagnosticEvent(`manual.${event}`, { module: "sync.manual", operationId: operationId || s1pManualOperationId,
          status, reason, message: {
            requested: "用户请求手动同步", queued: "手动请求已排队，等待执行边界",
            waiting: "手动请求仍在等待", confirmation: "手动请求已就绪，等待用户确认",
            confirmed: "用户确认执行手动同步", settled: "手动请求结束", suspended: "手动请求随页面离开暂停",
          }[event] || event,
          repeatKey: event === "waiting" ? `waiting:${details.locks?.map((lock) => lock.executionId).join(",")}` : "",
          details: { intent: readIntent(), waitedMs: readIntent() ? Math.max(0, getNow() - readIntent().createdAt) : 0, ...details },
        });
      };
      const getNow = () => {
        const value =
          typeof adapters.now === "function" ? adapters.now() : adapters.now;
        return Number(value) || Date.now();
      };
      let pendingManualSyncIntent = null;
      let pendingManualSyncIntentRequestSequence = 0;
      let manualRequestSequence = 0;
      let latestManualRequestSequence = 0;
      let lifecycleGeneration = 0;
      let hasBoundLifecycle = false;
      const readIntent = () => pendingManualSyncIntent;
      const writeIntent = (intent, requestSequence = null) => {
        const normalized = normalizeManualSyncIntent(intent);
        if (!normalized) {
          return null;
        }
        pendingManualSyncIntent = normalized;
        if (requestSequence !== null) {
          pendingManualSyncIntentRequestSequence = requestSequence;
        }
        s1pScheduleIntentWakeup();
        return pendingManualSyncIntent;
      };
      const deleteIntent = () => {
        pendingManualSyncIntent = null;
        pendingManualSyncIntentRequestSequence = 0;
        s1pClearIntentWakeup();
        return true;
      };

      const isCurrentLifecycle = (expectedGeneration) =>
        expectedGeneration === lifecycleGeneration;
      const isCurrentManualRequest = (requestSequence, expectedGeneration) =>
        isCurrentLifecycle(expectedGeneration) &&
        requestSequence === latestManualRequestSequence;

      const isSyncEnabled = () => {
        if (typeof adapters.isSyncEnabled === "function") {
          return adapters.isSyncEnabled() === true;
        }
        const settings = getSettings();
        return Boolean(
          settings.syncRemoteEnabled === true &&
            settings.syncRemoteGistId &&
            settings.syncRemotePat
        );
      };
      const hasActiveExecution = () =>
        typeof adapters.hasActiveExecution === "function"
          ? adapters.hasActiveExecution() === true
          : Boolean(
              getSyncExecutionSettlementDepth() > 0 ||
                isManualSyncActionBusy() ||
                hasAnyActiveSyncLock()
            );
      const setIndicatorPending = (intent) => {
        if (typeof adapters.setIndicatorPending === "function") {
          return adapters.setIndicatorPending(intent);
        }
        return setAutoSyncIndicatorPendingState(
          AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
          "manual_override_waiting_execution",
          { operation: intent.direction }
        );
      };
      const refreshDisplay = (reason = "manual_sync_intent_changed") => {
        if (typeof adapters.refreshDisplay === "function") {
          return adapters.refreshDisplay(reason);
        }
        return refreshAutoSyncIndicatorRuntimeDisplay(reason);
      };
      const resumeAutomaticScheduling = (
        reason = "manual_sync_intent_settled"
      ) => {
        if (typeof adapters.resumeAutomaticScheduling === "function") {
          return adapters.resumeAutomaticScheduling(reason);
        }
        return recoverPendingAutoSyncIfNeeded();
      };
      const showMessageForDelayedIntent = (direction) => {
        const showMessageFn =
          typeof adapters.showMessage === "function"
            ? adapters.showMessage
            : showMessage;
        showMessageFn(
          direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH
            ? "当前同步正在完成，已登记手动推送；完成后将再次确认。"
            : "当前同步正在完成，已登记手动拉取；完成后将再次确认。",
          null
        );
      };
      const onQueued = () => {
        if (typeof adapters.onQueued === "function") {
          return adapters.onQueued();
        }
        // 只接管本标签页尚未启动的自动调度，不改变其它 context 的
        // execution lock、heartbeat、Pending Dirty 或 foreground intent。
        return clearLocalAutoSyncSchedulingForManualOverride();
      };
      const executeDirection =
        typeof adapters.execute === "function"
          ? adapters.execute
          : (direction, _intent, options = {}) => {
              const executionOptions = {
                ...options,
                operationId: options.operationId || s1pManualOperationId,
                suppressBusyMessage: true,
              };
              return direction === AUTO_SYNC_INDICATOR_OPERATION_PULL
                ? handleForcePull(executionOptions)
                : handleForcePush(executionOptions);
            };

      // 覆盖式操作只保留在设置里；若这里的手动请求最终需要用户确认，仍然给出
      // 一条改走安全比较流程的出口。
      const requestGlobalManualSync =
        typeof adapters.requestGlobalManualSync === "function"
          ? adapters.requestGlobalManualSync
          : null;

      const showConfirmation =
        typeof adapters.showConfirmation === "function"
          ? adapters.showConfirmation
          : (intent, actions) => {
              const isPush =
                intent.direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH;
              const directionLabel = isPush ? "推送" : "拉取";
              const buttons = [
                {
                  text: "取消",
                  className: "s1p-cancel",
                  action: actions.onCancel,
                },
              ];
              if (typeof actions.onSwitchToGlobalSync === "function") {
                buttons.push({
                  text: "改用全局同步",
                  className: "s1p-cancel",
                  action: actions.onSwitchToGlobalSync,
                });
              }
              buttons.push({
                text: directionLabel,
                className: "s1p-confirm",
                action: actions.onConfirm,
              });
              return createAdvancedConfirmationModal(
                isPush ? "覆盖云端备份？" : "覆盖本地数据？",
                isPush
                  ? "会把此刻的本地数据整体覆盖到云端，不比较、不合并；云端独有的阅读进度等数据将丢失，且不可撤销。"
                  : "会用云端备份整体覆盖本地数据，不比较、不合并；本地独有的阅读进度等数据将丢失，且不可撤销。",
                buttons,
                {
                  modalClassName: "s1p-sync-modal",
                  onDismiss: actions.onDismiss,
                  ...(typeof document !== "undefined" &&
                  document.querySelector(".s1p-modal > .s1p-modal-content")
                    ? { useSettingsSecondaryModal: true }
                    : {}),
                }
              );
            };

      const getIntentKey = (intent) =>
        intent ? String(intent.direction) + ":" + String(intent.createdAt) : "";
      const isSameIntent = (left, right) =>
        Boolean(left && right && getIntentKey(left) === getIntentKey(right));
      const isCurrentIntentAuthority = (intent, requestSequence = null) => {
        const current = readIntent();
        return (
          isSameIntent(current, intent) &&
          (requestSequence === null ||
            requestSequence === pendingManualSyncIntentRequestSequence)
        );
      };
      const isExecutionBoundaryRaceResult = (result) =>
        result?.reason === "force_sync_busy" ||
        result?.reason === "manual_sync_busy" ||
        result?.reason === "sync_lock_unavailable";

      let bound = false;
      let operationPromise = null;
      let activeConfirmationKey = "";
      let activeConfirmationRequestSequence = 0;
      let activeConfirmationModal = null;
      let confirmationEpoch = 0;
      let suppressModalDismiss = false;
      const listenerIds = [];
      const domListeners = [];

      let s1pIntentWakeupTimer = null;
      let s1pIntentSuspended = false;
      const s1pClearIntentWakeup = () => {
        if (s1pIntentWakeupTimer !== null) {
          (adapters.clearTimeout || clearTimeout)(s1pIntentWakeupTimer);
          s1pIntentWakeupTimer = null;
        }
      };
      const s1pScheduleIntentWakeup = () => {
        s1pClearIntentWakeup();
        const intent = readIntent();
        if (!intent || s1pIntentSuspended) return;
        const scheduledLifecycleGeneration = lifecycleGeneration;
        const now = getNow();
        const staleIn = intent.createdAt + MANUAL_SYNC_INTENT_STALE_MS - now + 1;
        const lock = typeof adapters.getActiveLock === "function"
          ? adapters.getActiveLock(now)
          : getActiveSyncLockSnapshot(now);
        // TTL expiry does not mutate GM storage. A bounded checkpoint also
        // recovers missed release notifications and page-local execution flags.
        const delay = intent.phase === MANUAL_SYNC_INTENT_PHASE_QUEUED
          ? Math.min(staleIn, lock ? Math.max(50, lock.expiresAt - now + 1) : 1000, 5000)
          : staleIn;
        s1pIntentWakeupTimer = (adapters.setTimeout || setTimeout)(() => {
          s1pIntentWakeupTimer = null;
          if (!isCurrentLifecycle(scheduledLifecycleGeneration)) {
            return;
          }
          return reconcile(
            "manual_sync_intent_deadline",
            scheduledLifecycleGeneration
          ).catch(() => {
            if (isCurrentLifecycle(scheduledLifecycleGeneration)) {
              s1pScheduleIntentWakeup();
            }
          });
        }, Math.max(50, delay));
        s1pIntentWakeupTimer?.unref?.();
      };

      const enqueue = (task) => {
        const previous = operationPromise || Promise.resolve();
        const next = previous.catch(() => {}).then(task);
        const settled = next.finally(() => {
          if (operationPromise === settled) {
            operationPromise = null;
          }
        });
        operationPromise = settled;
        return settled;
      };

      const closeActiveConfirmation = ({
        dismiss = true,
        reason = "replaced",
      } = {}) => {
        const modal = activeConfirmationModal;
        activeConfirmationModal = null;
        activeConfirmationKey = "";
        activeConfirmationRequestSequence = 0;
        confirmationEpoch += 1;
        if (
          dismiss &&
          modal?.s1p_api &&
          typeof modal.s1p_api.dismiss === "function"
        ) {
          suppressModalDismiss = true;
          try {
            modal.s1p_api.dismiss({
              reason,
              immediate: true,
              invokeDismiss: false,
            });
          } catch (error) {
            console.warn("S1 Plus: 关闭手动同步确认框失败。", error);
          } finally {
            suppressModalDismiss = false;
          }
        }
      };

      const persistWaitingIntent = (
        direction,
        createdAt = getNow(),
        requestSequence = null
      ) =>
        writeIntent({
          version: 1,
          direction,
          createdAt,
          phase: MANUAL_SYNC_INTENT_PHASE_QUEUED,
        }, requestSequence);

      const setWaitingForExecutionBoundary = (
        intent,
        requestSequence = pendingManualSyncIntentRequestSequence
      ) => {
        const normalized = normalizeManualSyncIntent(intent);
        if (!normalized) {
          return null;
        }
        if (
          requestSequence !== null &&
          requestSequence !== pendingManualSyncIntentRequestSequence
        ) {
          return null;
        }
        const waiting =
          normalized.phase === MANUAL_SYNC_INTENT_PHASE_QUEUED
            ? normalized
            : writeIntent({
                ...normalized,
                phase: MANUAL_SYNC_INTENT_PHASE_QUEUED,
              }, requestSequence);
        if (!waiting) {
          return null;
        }
        setIndicatorPending(waiting);
        refreshDisplay("manual_sync_intent_waiting_for_execution_boundary");
        return waiting;
      };

      const settleIntent = (
        intent,
        reason = "manual_sync_intent_settled",
        result = null,
        requestSequence = null,
        operationId = s1pManualOperationId
      ) => {
        const current = readIntent();
        if (!isCurrentIntentAuthority(current, requestSequence)) {
          return false;
        }
        deleteIntent();
        s1pTraceManualIntent("settled", result?.status || (/cancel|stale|disabled/.test(reason) ? "cancelled" : "settled"), reason,
          { waitedMs: getNow() - intent.createdAt }, operationId);
        if (
          !activeConfirmationKey ||
          (activeConfirmationKey === getIntentKey(intent) &&
            (requestSequence === null ||
              activeConfirmationRequestSequence === requestSequence))
        ) {
          closeActiveConfirmation({ reason });
        }
        refreshDisplay(reason);
        try {
          resumeAutomaticScheduling(reason);
        } catch (error) {
          // Unrelated automatic recovery can retry from its own lifecycle hooks.
        }
        return true;
      };

      const summarizeIntent = (intent, status = "queued", reason = "") => ({
        status,
        phase: intent?.phase || "",
        direction: intent?.direction || "",
        ...(reason ? { reason } : {}),
      });

      const cancelPending = (
        requestedIntent = null,
        requestedEpoch = null,
        requestedLifecycleGeneration = lifecycleGeneration,
        requestedRequestSequence = null
      ) =>
        enqueue(async () => {
          if (
            requestedLifecycleGeneration !== lifecycleGeneration ||
            requestedEpoch !== null &&
            requestedEpoch !== confirmationEpoch ||
            requestedRequestSequence !== null &&
            requestedRequestSequence !== latestManualRequestSequence
          ) {
            return { status: "skipped", reason: "stale_manual_intent" };
          }
          const current = readIntent();
          const target = requestedIntent || current;
          if (!isCurrentIntentAuthority(current, requestedRequestSequence) ||
              !isSameIntent(current, target)) {
            return { status: "skipped", reason: "stale_manual_intent" };
          }
          const cancelled = settleIntent(
            current,
            "manual_sync_intent_cancelled",
            null,
            requestedRequestSequence
          );
          return cancelled
            ? { status: "cancelled", direction: current.direction }
            : { status: "skipped", reason: "stale_manual_intent" };
        });

      const confirmPending = (
        requestedIntent,
        requestedEpoch,
        requestedLifecycleGeneration = lifecycleGeneration,
        requestedRequestSequence = null,
        requestedOperationId = ""
      ) => {
        const preparation = enqueue(async () => {
          if (
            requestedLifecycleGeneration !== lifecycleGeneration ||
            requestedEpoch !== confirmationEpoch ||
            requestedRequestSequence !== null &&
            requestedRequestSequence !== latestManualRequestSequence ||
            !activeConfirmationKey ||
            activeConfirmationKey !== getIntentKey(requestedIntent) ||
            requestedRequestSequence !== null &&
            activeConfirmationRequestSequence !== requestedRequestSequence
          ) {
            return {
              kind: "result",
              result: { status: "skipped", reason: "stale_manual_intent" },
            };
          }
          const current = readIntent();
          if (
            !isCurrentIntentAuthority(current, requestedRequestSequence) ||
            !isSameIntent(current, requestedIntent) ||
            current.phase !== MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION
          ) {
            return {
              kind: "result",
              result: { status: "skipped", reason: "stale_manual_intent" },
            };
          }
          if (!isSyncEnabled()) {
            settleIntent(
              current,
              "manual_sync_disabled",
              null,
              requestedRequestSequence
            );
            return {
              kind: "result",
              result: { status: "skipped", reason: "sync_disabled" },
            };
          }
          if (hasActiveExecution()) {
            const waiting = setWaitingForExecutionBoundary(
              current,
              requestedRequestSequence
            );
            closeActiveConfirmation({ reason: "execution_boundary_busy" });
            return {
              kind: "result",
              result: waiting
                ? summarizeIntent(waiting, "queued", "execution_boundary_busy")
                : { status: "failure", reason: "manual_intent_storage_failed" },
            };
          }

          closeActiveConfirmation({ dismiss: false, reason: "confirmed" });
          s1pTraceManualIntent(
            "confirmed",
            "running",
            "",
            {},
            requestedOperationId || s1pManualOperationId
          );
          return {
            kind: "execute",
            intent: current,
            lifecycleGeneration: requestedLifecycleGeneration,
            requestSequence: requestedRequestSequence,
            confirmationIdentity: {
              epoch: requestedEpoch,
              postCloseEpoch: confirmationEpoch,
              key: getIntentKey(current),
              requestSequence: requestedRequestSequence,
            },
            operationId: requestedOperationId || s1pManualOperationId,
          };
        });

        return preparation.then(async (prepared) => {
          if (prepared?.kind !== "execute") {
            return prepared?.result || {
              status: "skipped",
              reason: "stale_manual_intent",
            };
          }

          const latestBeforeExecute = readIntent();
          const executionStillAuthorized = Boolean(
            prepared.lifecycleGeneration === lifecycleGeneration &&
              prepared.requestSequence !== null &&
              prepared.requestSequence === latestManualRequestSequence &&
              prepared.requestSequence === pendingManualSyncIntentRequestSequence &&
              confirmationEpoch ===
                prepared.confirmationIdentity?.postCloseEpoch &&
              prepared.confirmationIdentity?.key === getIntentKey(prepared.intent) &&
              prepared.confirmationIdentity?.requestSequence ===
                prepared.requestSequence &&
              isSameIntent(latestBeforeExecute, prepared.intent)
          );
          if (!executionStillAuthorized) {
            s1pRecordDiagnosticEvent("manual.confirmation_execution_ignored", {
              module: "sync.manual",
              operationId: prepared.operationId,
              status: "ignored",
              reason: "stale_manual_intent",
              message: "执行前发现手动请求或生命周期已过期，未调用同步执行器",
              details: {
                requestSequence: prepared.requestSequence,
                retainedRequestSequence: latestManualRequestSequence,
                retainedDirection: latestBeforeExecute?.direction || "",
                confirmationEpoch: prepared.confirmationIdentity?.epoch || 0,
              },
            });
            return { status: "skipped", reason: "stale_manual_intent" };
          }

          let result;
          try {
            result = await executeDirection(
              prepared.intent.direction,
              prepared.intent,
              { operationId: prepared.operationId }
            );
          } catch (error) {
            result = {
              status: "failure",
              reason: "manual_execution_error",
              error: error?.message || String(error),
            };
          }

          return enqueue(async () => {
            const latest = readIntent();
            if (
              prepared.lifecycleGeneration !== lifecycleGeneration ||
              prepared.requestSequence !== null &&
              (prepared.requestSequence !== latestManualRequestSequence ||
                prepared.requestSequence !==
                  pendingManualSyncIntentRequestSequence) ||
              !isSameIntent(latest, prepared.intent)
            ) {
              s1pRecordDiagnosticEvent("manual.confirmation_result_ignored", {
                module: "sync.manual",
                operationId: prepared.operationId,
                status: "ignored",
                reason: "stale_manual_intent",
                message: "旧手动同步结果已忽略，新请求或新生命周期仍保留",
                details: {
                  requestSequence: prepared.requestSequence,
                  retainedRequestSequence: latestManualRequestSequence,
                  retainedDirection: latest?.direction || "",
                  resultStatus: result?.status || "",
                  resultReason: result?.reason || "",
                },
              });
              return result;
            }
            if (isExecutionBoundaryRaceResult(result)) {
              const waiting = setWaitingForExecutionBoundary(
                latest,
                prepared.requestSequence
              );
              if (waiting) {
                showMessageForDelayedIntent(prepared.intent.direction);
              }
              return waiting
                ? summarizeIntent(waiting, "queued", "execution_boundary_busy")
                : result;
            }
            settleIntent(
              prepared.intent,
              "manual_sync_intent_settled",
              result,
              prepared.requestSequence,
              prepared.operationId
            );
            return result;
          });
        });
      };

      const presentConfirmation = (
        intent,
        expectedLifecycleGeneration = lifecycleGeneration,
        expectedRequestSequence = null,
        expectedOperationId = s1pManualOperationId
      ) => {
        if (expectedLifecycleGeneration !== lifecycleGeneration) {
          return { status: "skipped", reason: "stale_manual_intent" };
        }
        const current = readIntent();
        if (
          !isCurrentIntentAuthority(current, expectedRequestSequence) ||
          !isSameIntent(current, intent) ||
          current.phase !== MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION
        ) {
          return { status: "skipped", reason: "stale_manual_intent" };
        }
        const key = getIntentKey(current);
        const requestSequence = pendingManualSyncIntentRequestSequence;
        if (
          activeConfirmationKey === key &&
          activeConfirmationRequestSequence === requestSequence &&
          activeConfirmationModal
        ) {
          return summarizeIntent(current, "awaiting_confirmation");
        }

        closeActiveConfirmation({ reason: "replaced" });
        const epoch = confirmationEpoch;
        const operationId = expectedOperationId || s1pManualOperationId;
        activeConfirmationKey = key;
        activeConfirmationRequestSequence = requestSequence;
        s1pTraceManualIntent(
          "confirmation",
          "awaiting_confirmation",
          "",
          {},
          operationId
        );
        try {
          const confirmationActions = {
            onConfirm: () =>
              confirmPending(
                current,
                epoch,
                expectedLifecycleGeneration,
                requestSequence,
                operationId
              ),
            onCancel: () =>
              cancelPending(
                current,
                epoch,
                expectedLifecycleGeneration,
                requestSequence
              ),
            onDismiss: () => {
              if (suppressModalDismiss) {
                return { status: "skipped", reason: "internal_dismiss" };
              }
              return cancelPending(
                current,
                epoch,
                expectedLifecycleGeneration,
                requestSequence
              );
            },
          };
          if (typeof requestGlobalManualSync === "function") {
            confirmationActions.onSwitchToGlobalSync = () => {
              cancelPending(
                current,
                epoch,
                expectedLifecycleGeneration,
                requestSequence
              );
              return requestGlobalManualSync();
            };
          }
          activeConfirmationModal = showConfirmation(current, confirmationActions);
        } catch (error) {
          activeConfirmationModal = null;
          activeConfirmationKey = "";
          activeConfirmationRequestSequence = 0;
          const waiting = writeIntent({
            ...current,
            phase: MANUAL_SYNC_INTENT_PHASE_QUEUED,
          });
          if (waiting) {
            setIndicatorPending(waiting);
          }
          refreshDisplay("manual_sync_intent_confirmation_unavailable");
          return { status: "failure", reason: "confirmation_unavailable" };
        }
        if (!activeConfirmationModal) {
          activeConfirmationKey = "";
          activeConfirmationRequestSequence = 0;
          const waiting = writeIntent({
            ...current,
            phase: MANUAL_SYNC_INTENT_PHASE_QUEUED,
          });
          if (waiting) {
            setIndicatorPending(waiting);
          }
          refreshDisplay("manual_sync_intent_confirmation_unavailable");
          return { status: "failure", reason: "confirmation_unavailable" };
        }
        return summarizeIntent(current, "awaiting_confirmation");
      };

      const reconcileOnce = async (
        reason = "manual_sync_intent_reconcile",
        expectedLifecycleGeneration = lifecycleGeneration,
        expectedRequestSequence = null
      ) => {
        if (
          expectedLifecycleGeneration !== lifecycleGeneration ||
          expectedRequestSequence !== null &&
          expectedRequestSequence !== latestManualRequestSequence
        ) {
          return { status: "skipped", reason: "stale_manual_intent" };
        }
        if (s1pIntentSuspended) {
          return { status: "deferred", reason: "page_hidden_by_navigation" };
        }
        if (getSyncExecutionSettlementDepth() > 0) {
          setManualSyncIntentBoundaryDeferred(true);
          return { status: "deferred", reason: "running_sync_settlement" };
        }
        let intent = readIntent();
        if (!intent) {
          closeActiveConfirmation({ reason: "intent_missing" });
          return { status: "idle", reason: "no_manual_intent" };
        }
        if (!isSyncEnabled()) {
          settleIntent(intent, "manual_sync_disabled", null, expectedRequestSequence);
          return { status: "cancelled", reason: "sync_disabled" };
        }
        if (getNow() - intent.createdAt > MANUAL_SYNC_INTENT_STALE_MS) {
          settleIntent(
            intent,
            "manual_sync_intent_stale",
            null,
            expectedRequestSequence
          );
          return { status: "cancelled", reason: "stale_manual_intent" };
        }

        if (hasActiveExecution()) {
          s1pObserveSyncLocks(getNow());
          s1pTraceManualIntent("waiting", "queued", "execution_boundary_busy", {
            locks: s1pReadSyncLockEvidence(getNow()), settlementDepth: getSyncExecutionSettlementDepth(),
            manualBusy: isManualSyncActionBusy(),
          });
          if (intent.phase !== MANUAL_SYNC_INTENT_PHASE_QUEUED) {
            intent = setWaitingForExecutionBoundary(intent, expectedRequestSequence);
          }
          closeActiveConfirmation({ reason: "execution_boundary_busy" });
          if (!intent) {
            return { status: "failure", reason: "manual_intent_storage_failed" };
          }
          return summarizeIntent(intent, "queued");
        }

        if (intent.phase === MANUAL_SYNC_INTENT_PHASE_QUEUED) {
          intent = writeIntent({
            ...intent,
            phase: MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION,
          });
          if (!intent) {
            return { status: "failure", reason: "manual_intent_storage_failed" };
          }
          refreshDisplay("manual_sync_intent_" + reason);
        }
        if (intent.phase === MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION) {
          return presentConfirmation(
            intent,
            expectedLifecycleGeneration,
            expectedRequestSequence
          );
        }
        return { status: "skipped", reason: "unsupported_manual_intent_phase" };
      };

      const reconcile = (
        reason = "manual_sync_intent_reconcile",
        expectedLifecycleGeneration = lifecycleGeneration,
        expectedRequestSequence = null
      ) => {
        const generation = expectedLifecycleGeneration;
        const next = enqueue(() => {
          if (
            generation !== lifecycleGeneration ||
            expectedRequestSequence !== null &&
            expectedRequestSequence !== latestManualRequestSequence
          ) {
            return { status: "skipped", reason: "stale_manual_intent" };
          }
          return reconcileOnce(
            reason,
            generation,
            expectedRequestSequence
          );
        });
        return next.finally(() => {
          if (isCurrentLifecycle(generation)) {
            s1pScheduleIntentWakeup();
          }
        });
      };

      const request = async (direction, options = {}) => {
        const normalizedDirection =
          direction === AUTO_SYNC_INDICATOR_OPERATION_PULL
            ? AUTO_SYNC_INDICATOR_OPERATION_PULL
            : direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH
              ? AUTO_SYNC_INDICATOR_OPERATION_PUSH
              : "";
        if (!normalizedDirection) {
          return {
            status: "skipped",
            reason: "unsupported_manual_direction",
          };
        }
        const requestSequence = ++manualRequestSequence;
        latestManualRequestSequence = requestSequence;
        const requestLifecycleGeneration = lifecycleGeneration;
        const isCurrentRequest = () =>
          isCurrentManualRequest(requestSequence, requestLifecycleGeneration);
        const requestOperationId = s1pNewDiagnosticOperation("manual");
        s1pManualOperationId = requestOperationId;
        if (readIntent()) s1pTraceManualIntent("replaced", "superseded", "new_manual_request", { nextDirection: normalizedDirection }, requestOperationId);
        s1pTraceManualIntent("requested", "requested", "navbar_or_manual_action", { direction: normalizedDirection }, requestOperationId);
        if (!isSyncEnabled()) {
          const current = readIntent();
          if (current) {
            settleIntent(current, "manual_sync_disabled", null, null, requestOperationId);
          }
          return { status: "skipped", reason: "sync_disabled" };
        }

        let current = readIntent();
        if (
          current &&
          getNow() - current.createdAt > MANUAL_SYNC_INTENT_STALE_MS
        ) {
          settleIntent(current, "manual_sync_intent_stale", null, null, requestOperationId);
          current = null;
        }

        if (!hasActiveExecution() && !current) {
          const result = await executeDirection(normalizedDirection, null, {
            ...options,
            operationId: requestOperationId,
          });
          if (!isCurrentRequest()) {
            return result;
          }
          if (!isExecutionBoundaryRaceResult(result)) {
            return result;
          }
          return enqueue(async () => {
            if (!isCurrentRequest()) {
              return { status: "skipped", reason: "stale_manual_intent" };
            }
            const pending = persistWaitingIntent(
              normalizedDirection,
              getNow(),
              requestSequence
            );
            if (!pending) {
              return result;
            }
            try {
              onQueued();
            } catch (error) {
              // Local scheduler cleanup is best effort.
            }
            setIndicatorPending(pending);
            s1pTraceManualIntent(
              "queued",
              "queued",
              "execution_race",
              {},
              requestOperationId
            );
            refreshDisplay("manual_sync_intent_execution_race");
            showMessageForDelayedIntent(normalizedDirection);
            const reconciled = await reconcileOnce(
              "manual_sync_intent_execution_race",
              requestLifecycleGeneration,
              requestSequence
            );
            return reconciled.status === "awaiting_confirmation"
              ? summarizeIntent(reconciled, "awaiting_confirmation")
              : summarizeIntent(pending, "queued", "execution_boundary_busy");
          });
        }

        return enqueue(async () => {
          if (!isCurrentRequest()) {
            return { status: "skipped", reason: "stale_manual_intent" };
          }
          const pending = persistWaitingIntent(
            normalizedDirection,
            getNow(),
            requestSequence
          );
          if (!pending) {
            return {
              status: "failure",
              reason: "manual_intent_storage_failed",
            };
          }
          const active = hasActiveExecution();
          if (active) {
            s1pTraceManualIntent(
              "queued",
              "queued",
              "execution_boundary_busy",
              {},
              requestOperationId
            );
            try {
              onQueued();
            } catch (error) {
              // Local scheduler cleanup is best effort.
            }
            setIndicatorPending(pending);
            refreshDisplay("manual_sync_intent_queued");
            showMessageForDelayedIntent(normalizedDirection);
          } else {
            refreshDisplay("manual_sync_intent_replaced");
          }
          const reconciled = await reconcileOnce(
            active
              ? "manual_sync_intent_queued"
              : "manual_sync_intent_replaced",
            requestLifecycleGeneration,
            requestSequence
          );
          return reconciled.status === "awaiting_confirmation"
            ? summarizeIntent(reconciled, "awaiting_confirmation")
            : summarizeIntent(pending, "queued");
        });
      };

      const handleLifecycle = (eventName = "") => {
        const phase = String(eventName || "").trim();
        if (phase === "pagehide" || phase === "beforeunload") {
          if (readIntent()) s1pTraceManualIntent("suspended", "queued", phase);
          if (phase === "pagehide") {
            s1pIntentSuspended = true;
            s1pClearIntentWakeup();
          }
          closeActiveConfirmation({ reason: phase });
          return {
            status: "preserved",
            reason: "page_local_pending_intent",
            event: phase,
          };
        }
        if (phase === "visible" || phase === "pageshow" || phase === "focus") {
          s1pIntentSuspended = false;
          return reconcile("manual_sync_intent_" + phase);
        }
        return { status: "skipped", reason: "unsupported_lifecycle_event" };
      };

      const handleStorageChange = (key) => {
        if (!bound) {
          return;
        }
        return reconcile("manual_sync_execution_boundary:" + key);
      };

      const bind = () => {
        if (bound) {
          return { status: "skipped", reason: "already_bound" };
        }
        if (hasBoundLifecycle) {
          lifecycleGeneration += 1;
        }
        hasBoundLifecycle = true;
        bound = true;
        s1pIntentSuspended = false;
        if (typeof GM_addValueChangeListener === "function") {
          [
            GLOBAL_SYNC_LOCK_KEY,
            MANUAL_SYNC_LOCK_KEY,
            BACKGROUND_SYNC_LOCK_KEY,
            STARTUP_SYNC_LOCK_KEY,
            FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY,
            "s1p_settings",
          ].forEach((key) => {
            try {
              const listenerId = GM_addValueChangeListener(key, () => {
                void handleStorageChange(key);
              });
              listenerIds.push(listenerId);
            } catch (error) {
              // The next focus/visibility checkpoint can recover a missed event.
            }
          });
        }
        const handlePageHide = () => handleLifecycle("pagehide");
        const handleBeforeUnload = () => handleLifecycle("beforeunload");
        const handlePageShow = () => void handleLifecycle("pageshow");
        const handleFocus = () => void handleLifecycle("focus");
        const handleVisibilityChange = () =>
          void handleLifecycle(
            document.visibilityState === "visible" ? "visible" : "hidden"
          );
        if (typeof window?.addEventListener === "function") {
          window.addEventListener("pagehide", handlePageHide);
          window.addEventListener("beforeunload", handleBeforeUnload);
          window.addEventListener("pageshow", handlePageShow);
          window.addEventListener("focus", handleFocus);
          domListeners.push(
            ["window", "pagehide", handlePageHide],
            ["window", "beforeunload", handleBeforeUnload],
            ["window", "pageshow", handlePageShow],
            ["window", "focus", handleFocus]
          );
        }
        if (typeof document?.addEventListener === "function") {
          document.addEventListener("visibilitychange", handleVisibilityChange);
          domListeners.push(
            ["document", "visibilitychange", handleVisibilityChange]
          );
        }
        void reconcile("manual_sync_intent_bind");
        return { status: "bound" };
      };

      const unbind = () => {
        const wasBound = bound;
        const hadLocalState = Boolean(
          pendingManualSyncIntent || activeConfirmationKey || activeConfirmationModal
        );
        lifecycleGeneration += 1;
        bound = false;
        closeActiveConfirmation({ reason: "unbind" });
        deleteIntent();
        if (wasBound || hadLocalState) {
          refreshDisplay("manual_sync_intent_unbound");
        }
        if (!wasBound) {
          return { status: "skipped", reason: "already_unbound" };
        }
        if (typeof GM_removeValueChangeListener === "function") {
          listenerIds.splice(0).forEach((listenerId) => {
            if (listenerId !== null && listenerId !== undefined) {
              GM_removeValueChangeListener(listenerId);
            }
          });
        } else {
          listenerIds.length = 0;
        }
        domListeners.splice(0).forEach(([target, eventName, listener]) => {
          const targetObject = target === "document" ? document : window;
          targetObject?.removeEventListener?.(eventName, listener);
        });
        return { status: "unbound" };
      };

      const isPriorityGateActive = () => {
        const intent = readIntent();
        return Boolean(
          intent &&
            isSyncEnabled() &&
            getNow() - intent.createdAt <= MANUAL_SYNC_INTENT_STALE_MS &&
            [
              MANUAL_SYNC_INTENT_PHASE_QUEUED,
              MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION,
            ].includes(intent.phase)
        );
      };

      return Object.freeze({
        bind,
        unbind,
        request,
        reconcile,
        handleLifecycle,
        cancel: cancelPending,
        readIntent,
        isPriorityGateActive,
      });
    };

    const getDefaultManualSyncIntentCoordinator = () => {
      if (!getDefaultManualSyncIntentCoordinatorRef()) {
        setDefaultManualSyncIntentCoordinatorRef(
          s1pCreateManualSyncIntentCoordinator({
            showMessage,
            requestGlobalManualSync: () =>
              getS1pSyncSystem().requestSync({ kind: "manual_sync" }),
          })
        );
        setManualSyncPriorityGateEvaluator(() =>
          getDefaultManualSyncIntentCoordinatorRef().isPriorityGateActive()
        );
        setManualSyncIntentBoundaryHandler(({ reason = "" } = {}) => {
          const wasDeferred = getManualSyncIntentBoundaryDeferred();
          setManualSyncIntentBoundaryDeferred(false);
          return getDefaultManualSyncIntentCoordinatorRef().reconcile(
            reason ||
              (wasDeferred
                ? "manual_sync_intent_deferred_boundary"
                : "manual_sync_intent_boundary")
          );
        });
      }
      return getDefaultManualSyncIntentCoordinatorRef();
    };

    /**
     * [新增] 创建一个带输入的模态框
     */
    const createInputModal = (
      title,
      subtitle,
      defaultValue,
      onConfirm,
      confirmText = "确定",
      placeholder = "",
      options = {}
    ) => {
      const {
        allowSubtitleHtml = false,
        onDismiss = null,
        useSettingsSecondaryModal = false,
      } = options;

      dismissExistingConfirmModal({ reason: "replaced", immediate: true });
      const surfaceContext = resolveS1pModalSurfaceContext(
        useSettingsSecondaryModal
      );
      const modal = document.createElement("div");
      modal.className = buildS1pModalSurfaceClassName(
        surfaceContext,
        "s1p-confirm-modal"
      );

      const content = document.createElement("div");
      content.className = buildS1pDialogContentClassName(surfaceContext);

      const body = document.createElement("div");
      body.className = "s1p-confirm-body";

      const titleEl = document.createElement("div");
      titleEl.className = "s1p-confirm-title";
      titleEl.textContent = String(title ?? "");

      const subtitleEl = document.createElement("div");
      subtitleEl.className = "s1p-confirm-subtitle";
      if (allowSubtitleHtml) {
        subtitleEl.innerHTML = sanitizeSubtitleHtml(subtitle);
      } else {
        subtitleEl.textContent = String(subtitle ?? "");
      }

      const input = document.createElement("textarea");
      input.className = "s1p-input s1p-confirm-input-field";
      input.placeholder = String(placeholder ?? "");
      input.style.width = "100%";
      input.style.marginTop = "12px";
      input.style.minHeight = "80px";
      input.style.resize = "vertical";
      input.style.fontFamily = "inherit";
      input.autocomplete = "off";
      input.value = String(defaultValue ?? "");

      body.appendChild(titleEl);
      body.appendChild(subtitleEl);
      body.appendChild(input);

      const footer = document.createElement("div");
      footer.className = "s1p-confirm-footer";

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "s1p-confirm-btn s1p-cancel";
      cancelBtn.textContent = "取消";

      const confirmBtn = document.createElement("button");
      confirmBtn.className = "s1p-confirm-btn s1p-confirm";
      confirmBtn.textContent = String(confirmText ?? "");

      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);

      content.appendChild(body);
      content.appendChild(footer);
      modal.appendChild(content);

      let settled = false;
      let closing = false;
      const settleDismiss = (reason = "dismissed") => {
        if (settled) {
          return;
        }
        settled = true;
        if (typeof onDismiss === "function") {
          try {
            onDismiss(reason);
          } catch (error) {
            console.error("S1 Plus: 弹窗 onDismiss 执行失败。", error);
          }
        }
      };
      const closeModal = ({
        reason = "dismissed",
        invokeDismiss = true,
        immediate = false,
      } = {}) => {
        if (closing) {
          return;
        }
        if (invokeDismiss) {
          settleDismiss(reason);
        }
        closing = true;
        closeS1pModalSurface(modal, {
          content,
          surfaceContext,
          immediate,
          contentAnimationMs: 250,
        });
      };
      modal.s1p_api = {
        dismiss: ({
          reason = "dismissed",
          immediate = false,
          invokeDismiss = true,
        } = {}) => closeModal({ reason, immediate, invokeDismiss }),
      };

      // Auto focus and select slightly delayed to ensure DOM is ready and transition doesn't interfere
      setTimeout(() => {
        if (input) {
          input.focus();
          input.select();
        }
      }, 50);

      // Enter to confirm (Ctrl+Enter or Command+Enter), Escape to cancel
      input.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          settled = true;
          try {
            onConfirm(input.value);
          } catch (error) {
            console.error("S1 Plus: 输入弹窗 onConfirm 执行失败。", error);
          } finally {
            closeModal({ invokeDismiss: false });
          }
        } else if (e.key === "Escape") {
          closeModal({ reason: "escape_key" });
        }
      });

      confirmBtn.addEventListener("click", () => {
        settled = true;
        try {
          onConfirm(input.value);
        } catch (error) {
          console.error("S1 Plus: 输入弹窗 onConfirm 执行失败。", error);
        } finally {
          closeModal({ invokeDismiss: false });
        }
      });
      cancelBtn.addEventListener("click", () => closeModal({ reason: "cancel" }));
      const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
      modal.addEventListener("click", (e) => {
        if (shouldCloseOnBackdropClick(e)) {
          closeModal({ reason: "overlay_click" });
        }
      });
      mountS1pModalSurface(modal, {
        content,
        surfaceContext,
        contentAnimationMs: 250,
      });
    };

    /**
     * [NEW] 创建一个通用的确认菜单内容结构
     * @param {string} confirmText - 确认提示文本
     * @param {object} options - 额外选项
     * @returns {HTMLElement} 返回包含内容的 div
     */
    const buildConfirmationMarkup = (confirmText, options = {}) => {
      const container = document.createElement("div");
      container.className = "s1p-confirm-container";
      const hasRemarkInput = Boolean(options.inputPlaceholder);
      const useTextFirstLayout =
        hasRemarkInput || options.actionLayout === "text-first";

      const bar = document.createElement("div");
      bar.className = "s1p-confirm-bar";

      const confirmBtn = document.createElement("button");
      confirmBtn.className = "s1p-confirm-action-btn s1p-confirm";
      setCustomTooltip(confirmBtn, "确认");

      const cancelBtn = document.createElement("button");
      cancelBtn.className = "s1p-confirm-action-btn s1p-cancel";
      setCustomTooltip(cancelBtn, "取消");

      const separator = document.createElement("span");
      separator.className = "s1p-confirm-separator";

      const text = document.createElement("span");
      text.className = "s1p-confirm-text";
      text.textContent = String(confirmText ?? "");

      if (hasRemarkInput) {
        bar.classList.add("s1p-has-expander");
        const expandBtn = document.createElement("button");
        expandBtn.type = "button";
        expandBtn.className = "s1p-confirm-expand-btn";

        const ns = "http://www.w3.org/2000/svg";
        const icon = document.createElementNS(ns, "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("width", "16");
        icon.setAttribute("height", "16");
        icon.setAttribute("stroke", "currentColor");
        icon.setAttribute("stroke-width", "2");
        icon.setAttribute("fill", "none");
        icon.setAttribute("stroke-linecap", "round");
        icon.setAttribute("stroke-linejoin", "round");
        const polyline = document.createElementNS(ns, "polyline");
        polyline.setAttribute("points", "9 18 15 12 9 6");
        icon.appendChild(polyline);
        expandBtn.appendChild(icon);
        bar.appendChild(expandBtn);
      } else if (useTextFirstLayout) {
        bar.classList.add("s1p-confirm-bar-text-first");
      }

      if (useTextFirstLayout) {
        bar.appendChild(text);
        bar.appendChild(separator);
        bar.appendChild(cancelBtn);
        bar.appendChild(confirmBtn);
      } else {
        bar.appendChild(confirmBtn);
        bar.appendChild(cancelBtn);
        bar.appendChild(separator);
        bar.appendChild(text);
      }

      if (hasRemarkInput) {
        const barCard = document.createElement("div");
        barCard.className = "s1p-floating-surface s1p-confirm-bar-card";
        barCard.appendChild(bar);
        container.appendChild(barCard);
      } else {
        container.appendChild(bar);
      }

      if (hasRemarkInput) {
        const uniqueId = `s1p-confirm-${Date.now()}`;
        const remarkArea = document.createElement("div");
        remarkArea.className = "s1p-floating-surface s1p-confirm-remark-area";
        remarkArea.id = `${uniqueId}-remark-area`;

        const label = document.createElement("div");
        label.style.fontSize = "13px";
        label.style.marginBottom = "8px";
        label.style.color = "var(--s1p-t)";
        label.textContent = "备注：";

        const textarea = document.createElement("textarea");
        textarea.className = "s1p-confirm-input s1p-input";
        textarea.placeholder = String(options.inputPlaceholder);
        textarea.style.width = "100%";
        textarea.style.minWidth = "300px";
        textarea.style.minHeight = "80px";
        textarea.style.resize = "vertical";
        textarea.style.fontFamily = "inherit";
        textarea.style.boxSizing = "border-box";
        textarea.value = String(options.inputDefaultValue ?? "");

        remarkArea.appendChild(label);
        remarkArea.appendChild(textarea);
        container.appendChild(remarkArea);
      }

      return container;
    };

    const POPUP_SCOPE_POST_TOOLBAR = "post-toolbar";
    const POPUP_SCOPE_IMAGE_VIEWER = "image-viewer";
    const POST_TOOLBAR_ACTIONS_SELECTOR = ".s1p-authi-actions-wrapper";
    const IMAGE_VIEWER_ROOT_SELECTOR = ".s1p-image-viewer";
    const POST_TOOLBAR_POPUP_SELECTOR = [
      `.s1p-inline-confirm-menu[data-s1p-scope="${POPUP_SCOPE_POST_TOOLBAR}"]`,
      `.s1p-inline-action-menu[data-s1p-scope="${POPUP_SCOPE_POST_TOOLBAR}"]`,
      `.s1p-tag-options-menu[data-s1p-scope="${POPUP_SCOPE_POST_TOOLBAR}"]`,
    ].join(", ");

    const isPostToolbarAnchor = (anchorElement) =>
      Boolean(anchorElement?.closest?.(POST_TOOLBAR_ACTIONS_SELECTOR));
    const isImageViewerAnchor = (anchorElement) =>
      Boolean(anchorElement?.closest?.(IMAGE_VIEWER_ROOT_SELECTOR));
    const applyPostToolbarPopupScope = (popupElement, anchorElement) => {
      if (!(popupElement instanceof Element)) {
        return false;
      }
      const shouldUsePostToolbarScope = isPostToolbarAnchor(anchorElement);
      if (shouldUsePostToolbarScope) {
        popupElement.dataset.s1pScope = POPUP_SCOPE_POST_TOOLBAR;
        return true;
      }
      if (isImageViewerAnchor(anchorElement)) {
        popupElement.dataset.s1pScope = POPUP_SCOPE_IMAGE_VIEWER;
        return false;
      }
      delete popupElement.dataset.s1pScope;
      return false;
    };
    const markAsPostToolbarPopup = (popupElement) => {
      if (popupElement instanceof Element) {
        popupElement.dataset.s1pScope = POPUP_SCOPE_POST_TOOLBAR;
      }
    };

    const destroyPopupMenuImmediately = (menu) => {
      if (!(menu instanceof Element)) return;
      if (menu.s1p_api && typeof menu.s1p_api.destroy === "function") {
        try {
          menu.s1p_api.destroy({ immediate: true });
          return;
        } catch (error) {
          console.warn("S1 Plus: 二级菜单 destroy 失败，回退为直接移除。", error);
        }
      }
      menu.remove();
    };

    // 清理帖子工具栏相关二级弹窗，确保按钮切换时不会叠窗。
    const dismissToolbarSecondaryPopups = () => {
      document
        .querySelectorAll(POST_TOOLBAR_POPUP_SELECTOR)
        .forEach((menu) => destroyPopupMenuImmediately(menu));

      const tagPopover = document.getElementById("s1p-tag-popover-main");
      if (
        tagPopover &&
        tagPopover.dataset.s1pScope === POPUP_SCOPE_POST_TOOLBAR
      ) {
        if (tagPopover.s1p_api && typeof tagPopover.s1p_api.hide === "function") {
          tagPopover.s1p_api.hide();
        } else {
          tagPopover.classList.remove("visible");
        }
      }
    };

    /**
     * [MODIFIED] 创建一个行内确认菜单 (V2: 带智能定位和动画)
     * @param {HTMLElement} anchorElement - 锚点元素
     * @param {string} confirmText - 确认提示文本
     * @param {Function} onConfirm - 点击确认后执行的回调函数
     * @param {object} options - 额外选项
     */
    const createInlineConfirmMenu = (
      anchorElement,
      confirmText,
      onConfirm,
      options = {}
    ) => {
      const existingInlineConfirmMenu = document.querySelector(
        ".s1p-inline-confirm-menu"
      );
      if (existingInlineConfirmMenu) {
        if (
          existingInlineConfirmMenu.s1p_api &&
          typeof existingInlineConfirmMenu.s1p_api.destroy === "function"
        ) {
          existingInlineConfirmMenu.s1p_api.destroy({ immediate: true });
        } else {
          existingInlineConfirmMenu.remove();
        }
      }

      const menu = document.createElement("div");
      menu.className = "s1p-options-menu s1p-inline-confirm-menu s1p-confirm-wrapper";
      const resolvedOptions = { ...options };
      const isAnchorInAuthiActions = applyPostToolbarPopupScope(
        menu,
        anchorElement
      );
      if (!resolvedOptions.actionLayout && isAnchorInAuthiActions) {
        resolvedOptions.actionLayout = "text-first";
      }
      const hasRemarkInput = Boolean(resolvedOptions.inputPlaceholder);
      if (hasRemarkInput) {
        menu.classList.add("s1p-has-remark-input");
      }
      menu.style.width = "max-content";

      const content = buildConfirmationMarkup(confirmText, resolvedOptions);
      menu.appendChild(content);

      const cancelBtn = menu.querySelector(".s1p-cancel");
      const confirmBtn = menu.querySelector(".s1p-confirm");

      document.body.appendChild(menu);
      const anchorRect = anchorElement.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();

      const top =
        anchorRect.top +
        window.scrollY +
        anchorRect.height / 2 -
        menuRect.height / 2; // 初步居中，后续可能需要微调

      // 重新计算 left，确保包含展开后的潜在宽度（虽然初始是隐藏的，但尽量留足空间）
      let left;
      const spaceOnRight = getS1pLayoutViewportWidth() - anchorRect.right;
      const requiredSpace = 320; // 预估展开后的宽度

      if (spaceOnRight >= requiredSpace) {
        left = anchorRect.right + window.scrollX + 8;
      } else {
        // 作为一个简单的策略，如果右边放不下，就放左边
        // 但实际上左边可能也放不下... 这里暂时维持原逻辑，优先保证主菜单可见
        left = anchorRect.left + window.scrollX - menuRect.width - 8;
      }

      if (left < window.scrollX) {
        left = window.scrollX + 8;
      }

      menu.style.top = `${top}px`;
      menu.style.left = `${left}px`;

      // Logic for Expand Button
      if (hasRemarkInput) {
        const expandBtn = menu.querySelector(".s1p-confirm-expand-btn");
        const remarkArea = menu.querySelector(".s1p-confirm-remark-area");

        if (expandBtn && remarkArea) {
          let closeAnimationEndHandler = null;
          const clearCloseAnimationEndHandler = () => {
            if (closeAnimationEndHandler) {
              remarkArea.removeEventListener("animationend", closeAnimationEndHandler);
              closeAnimationEndHandler = null;
            }
          };
          const setRemarkExpandedState = (expanded) => {
            expandBtn.classList.toggle("expanded", expanded);
            expandBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
            remarkArea.dataset.expanded = expanded ? "true" : "false";
          };
          const collapseRemarkArea = () => {
            clearCloseAnimationEndHandler();
            setRemarkExpandedState(false);
            remarkArea.classList.add("closing");
            remarkArea.style.animation = "s1p-fade-out-up 0.2s ease forwards";
            closeAnimationEndHandler = () => {
              remarkArea.style.display = "none";
              remarkArea.classList.remove("closing");
              remarkArea.style.animation = "";
              clearCloseAnimationEndHandler();
            };
            remarkArea.addEventListener("animationend", closeAnimationEndHandler, {
              once: true,
            });
          };
          const expandRemarkArea = () => {
            clearCloseAnimationEndHandler();
            remarkArea.classList.remove("closing");
            remarkArea.style.display = "block";
            remarkArea.style.animation = "s1p-fade-in-down 0.2s ease forwards";
            setRemarkExpandedState(true);
            const textarea = remarkArea.querySelector("textarea");
            if (textarea) {
              requestAnimationFrame(() => textarea.focus());
            }
          };
          remarkArea.style.display = "none";
          setRemarkExpandedState(false);

          expandBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isExpanded =
              remarkArea.dataset.expanded === "true" &&
              !remarkArea.classList.contains("closing");

            if (isExpanded) {
              collapseRemarkArea();
            } else {
              expandRemarkArea();
            }
          });

          // Prevent clicks inside remark area from closing the menu
          remarkArea.addEventListener("click", (e) => {
            e.stopPropagation();
          });
        }
      }

      let isClosing = false;
      let closeMenuOnClick = null;
      let bindDocumentClickTimer = null;
      const closeMenu = ({ immediate = false } = {}) => {
        if (isClosing) return;
        isClosing = true;
        if (bindDocumentClickTimer) {
          clearTimeout(bindDocumentClickTimer);
          bindDocumentClickTimer = null;
        }
        document.removeEventListener("click", closeMenuOnClick);
        if (immediate) {
          if (menu.parentNode) {
            menu.remove();
          }
          return;
        }
        menu.classList.remove("visible");

        setTimeout(() => {
          if (menu.parentNode) {
            menu.remove();
          }
        }, 200);
      };

      closeMenuOnClick = (e) => {
        if (!menu.contains(e.target)) {
          closeMenu();
        }
      };

      menu.s1p_api = {
        destroy: ({ immediate = true } = {}) => closeMenu({ immediate }),
      };

      bindDocumentClickTimer = setTimeout(() => {
        bindDocumentClickTimer = null;
        if (!isClosing) {
          document.addEventListener("click", closeMenuOnClick);
        }
      }, 0);

      menu.querySelector(".s1p-confirm").addEventListener("click", (e) => {
        e.stopPropagation();
        const remarkTextarea = menu.querySelector(".s1p-confirm-remark-area textarea");
        const inputValue = remarkTextarea ? remarkTextarea.value.trim() : undefined;
        try {
          onConfirm(inputValue);
        } catch (error) {
          console.error("S1 Plus: 行内确认菜单 onConfirm 执行失败。", error);
        } finally {
          closeMenu();
        }
      });

      menu.querySelector(".s1p-cancel").addEventListener("click", (e) => {
        e.stopPropagation();
        closeMenu();
      });

      requestAnimationFrame(() => {
        menu.classList.add("visible");
      });
    };

    const removeProgressJumpButtons = () =>
      document
        .querySelectorAll(".s1p-progress-container")
        .forEach((el) => el.remove());
    const removeBlockButtonsFromThreads = () => {
      document
        .querySelectorAll(
          ".s1p-options-cell, .s1p-header-placeholder, .s1p-separator-placeholder"
        )
        .forEach((el) => el.remove());

      // 兼容旧版本：历史上分隔行补位单元格未打 class，兜底收敛到原始列数(5)。
      const separatorRow = document.querySelector("#separatorline > tr.ts");
      if (separatorRow) {
        while (separatorRow.childElementCount > 5) {
          separatorRow.lastElementChild?.remove();
        }
      }
    };

    const refreshUserPostsOnPage = (userId) => {
      const normalizedUserId = normalizeNumericId(userId);
      if (!normalizedUserId) return;
      document
        .querySelectorAll('.authi a[href*="space-uid-"]')
        .forEach((userLink) => {
          if (extractUidFromProfileHref(userLink.href) !== normalizedUserId) {
            return;
          }
          const postTable = userLink.closest('table[id^="pid"]');
          if (postTable) {
            const postId = postTable.id.replace("pid", "");
            refreshSinglePostActions(postId);
          }
        });
    };
    // [最终版] 用于移动Tabs滑块的辅助函数
    const moveTabSlider = (tabContainer) => {
      if (!tabContainer) return;
      const slider = tabContainer.querySelector(".s1p-tab-slider");
      const activeTab = tabContainer.querySelector(".s1p-tab-btn.active");

      if (slider && activeTab) {
        // --- [核心修正] 动画参数现在由JS直接控制 ---
        // 您可以在这里轻松修改动画时长，单位是秒(s)
        const animationDuration = isS1pReducedMotionPreferred() ? "0s" : "0.35s";
        const animationEasing = "cubic-bezier(0.4, 0, 0.2, 1)";
        // ---------------------------------------------

        const tabContainerRect = tabContainer.getBoundingClientRect();
        const activeTabRect = activeTab.getBoundingClientRect();
        const newWidth = activeTabRect.width;
        const newLeft = activeTabRect.left - tabContainerRect.left;

        // 1. 在下一帧，立即为滑块应用过渡动画效果
        requestAnimationFrame(() => {
          slider.style.transition = `width ${animationDuration} ${animationEasing}, transform ${animationDuration} ${animationEasing}`;

          // 2. 紧接着，设置滑块的目标宽度和位置，这将触发动画
          slider.style.width = `${newWidth.toFixed(3)}px`;
          slider.style.transform = `translateX(${newLeft.toFixed(3)}px)`;
        });

        // 保持 transition 内联样式，避免频繁重算时堆积 transitionend 监听器。
      }
    };
    const scheduleTabSliderSync = (tabContainer) => {
      if (!tabContainer) return;
      const syncSliderPosition = () => {
        if (tabContainer.isConnected) {
          moveTabSlider(tabContainer);
        }
      };

      // 首次渲染时布局可能还在收敛，连续校准几次可避免“刚打开/截图时”尺寸偏差。
      syncSliderPosition();
      requestAnimationFrame(syncSliderPosition);
      setTimeout(syncSliderPosition, 120);

      const fontsReady = document.fonts && document.fonts.ready;
      if (fontsReady && typeof fontsReady.then === "function") {
        fontsReady.then(syncSliderPosition).catch(() => {});
      }
    };
    const syncS1pRangeInputProgress = (input) => {
      if (
        !input ||
        !input.style ||
        typeof input.style.setProperty !== "function"
      ) {
        return;
      }
      const min = Number(input.min || 0);
      const max = Number(input.max || 100);
      const value = Number(input.value || min);
      const boundedValue =
        Number.isFinite(value) && Number.isFinite(min) && Number.isFinite(max)
          ? Math.min(max, Math.max(min, value))
          : min;
      const progress =
        Number.isFinite(min) && Number.isFinite(max) && max > min
          ? ((boundedValue - min) / (max - min)) * 100
          : 0;
      input.style.setProperty(
        "--s1p-range-progress",
        `${Math.min(100, Math.max(0, progress)).toFixed(2)}%`
      );
    };

    /**
     * [新增] 自定义日期选择器逻辑 (Portal 模式，挂载到 body 以避免被截断)
     * @param {HTMLElement} inputEl - 触发和显示日期的输入框
     * @param {Date} initialDate - 初始日期
     * @param {Function} onSelect - 选择回调
     */
    const createDatePicker = (inputEl, initialDate, onSelect) => {
      let currentDate = new Date(initialDate); // 当前浏览的月份
      let selectedDate = new Date(initialDate); // 当前选中的日期
      let picker = null;

      const render = () => {
        // 懒加载：初次渲染时创建 DOM
        if (!picker) {
          picker = document.createElement("div");
          picker.className = "s1p-date-picker";
          if (isSettingsSecondaryGlassContext(inputEl)) {
            picker.classList.add(S1P_SETTINGS_SECONDARY_GLASS_CLASS);
          }
          document.body.appendChild(picker);

          picker.addEventListener("click", (e) => e.stopPropagation());
        }

        const year = currentDate.getFullYear();
        const month = currentDate.getMonth(); // 0-11

        // 头部
        const header = document.createElement("div");
        header.className = "s1p-dp-header";
        const createNavBtn = (cls, title, html) => {
          const btn = document.createElement("button");
          btn.className = `s1p-dp-nav-btn ${cls}`;
          setCustomTooltip(btn, title);
          setSanitizedIconHtml(btn, html);
          return btn;
        };
        const leftArrowSvg =
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">` +
          `<path d="M15 19l-7-7 7-7" /></svg>`;
        const rightArrowSvg =
          `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">` +
          `<path d="M9 5l7 7-7 7" /></svg>`;
        const prevYearHtml =
          leftArrowSvg +
          `<span class="s1p-dp-year-arrow-offset">${leftArrowSvg}</span>`;
        const nextYearHtml =
          rightArrowSvg +
          `<span class="s1p-dp-year-arrow-offset">${rightArrowSvg}</span>`;

        const prevYearBtn = createNavBtn("prev-year", "上一年", prevYearHtml);
        const prevMonthBtn = createNavBtn("prev-month", "上个月", leftArrowSvg);
        const nextMonthBtn = createNavBtn("next-month", "下个月", rightArrowSvg);
        const nextYearBtn = createNavBtn("next-year", "下一年", nextYearHtml);

        const titleEl = document.createElement("div");
        titleEl.className = "s1p-dp-title";
        titleEl.textContent = `${year}年 ${month + 1}月`;

        header.appendChild(prevYearBtn);
        header.appendChild(prevMonthBtn);
        header.appendChild(titleEl);
        header.appendChild(nextMonthBtn);
        header.appendChild(nextYearBtn);

        // 星期头
        const weekdays = document.createElement("div");
        weekdays.className = "s1p-dp-weekdays";
        ["日", "一", "二", "三", "四", "五", "六"].forEach(d => {
          const el = document.createElement("div");
          el.className = "s1p-dp-weekday";
          el.textContent = d;
          weekdays.appendChild(el);
        });

        // 日期网格
        const daysGrid = document.createElement("div");
        daysGrid.className = "s1p-dp-days";

        // 计算
        const firstDay = new Date(year, month, 1).getDay(); // 当月第一天是星期几
        const daysInMonth = new Date(year, month + 1, 0).getDate(); // 当月总天数
        const daysInPrevMonth = new Date(year, month, 0).getDate(); // 上月总天数

        // 填充上月
        for (let i = 0; i < firstDay; i++) {
          const d = daysInPrevMonth - firstDay + i + 1;
          const el = document.createElement("div");
          el.className = "s1p-dp-day other-month";
          el.textContent = d;
          el.addEventListener("click", () => {
            currentDate.setMonth(month - 1);
            currentDate.setDate(d);
            render();
            updatePosition(); // 重新渲染后保持位置
          });
          daysGrid.appendChild(el);
        }

        // 填充当月
        const today = new Date();
        for (let i = 1; i <= daysInMonth; i++) {
          const el = document.createElement("div");
          el.className = "s1p-dp-day";
          el.textContent = i;

          // 选中状态
          if (selectedDate &&
            selectedDate.getFullYear() === year &&
            selectedDate.getMonth() === month &&
            selectedDate.getDate() === i) {
            el.classList.add("selected");
          }

          // 今天
          if (today.getFullYear() === year && today.getMonth() === month && today.getDate() === i) {
            el.classList.add("today");
          }

          el.addEventListener("click", (e) => {
            e.stopPropagation();
            // 更新选中日期
            selectedDate = new Date(year, month, i);
            if (onSelect) onSelect(selectedDate);
            close();
          });
          daysGrid.appendChild(el);
        }

        // 填充下月 (补齐42格)
        const totalCells = firstDay + daysInMonth;
        const nextMonthDays = 42 - totalCells;
        for (let i = 1; i <= nextMonthDays; i++) {
          const el = document.createElement("div");
          el.className = "s1p-dp-day other-month";
          el.textContent = i;
          el.addEventListener("click", () => {
            currentDate.setMonth(month + 1);
            render();
            updatePosition();
          });
          daysGrid.appendChild(el);
        }

        picker.textContent = "";
        picker.appendChild(header);
        picker.appendChild(weekdays);
        picker.appendChild(daysGrid);

        // 绑定导航事件
        picker.querySelector(".prev-month").addEventListener("click", (e) => { e.stopPropagation(); currentDate.setMonth(month - 1); render(); updatePosition(); });
        picker.querySelector(".next-month").addEventListener("click", (e) => { e.stopPropagation(); currentDate.setMonth(month + 1); render(); updatePosition(); });
        picker.querySelector(".prev-year").addEventListener("click", (e) => { e.stopPropagation(); currentDate.setFullYear(year - 1); render(); updatePosition(); });
        picker.querySelector(".next-year").addEventListener("click", (e) => { e.stopPropagation(); currentDate.setFullYear(year + 1); render(); updatePosition(); });
      };

      const updatePosition = () => {
        if (!picker) return;
        const rect = inputEl.getBoundingClientRect();
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;

        // 默认显示在下方
        let top = rect.bottom + scrollTop + 8;
        let left = rect.left + scrollLeft;

        // 简单的边界检查 (如果下方空间不足，则显示在上方 - 可选优化)
        // 暂且统一显示在下方，zIndex 足够高即可

        picker.style.top = top + "px";
        picker.style.left = left + "px";
      };

      const open = () => {
        render(); // 确保 picker 存在
        updatePosition();
        picker.classList.add("visible");

        // 使用 requestAnimationFrame 避免点击事件直接触发 document 的关闭监听
        requestAnimationFrame(() => {
          document.addEventListener("click", handleOutsideClick);
          window.addEventListener("resize", updatePosition);
          window.addEventListener("scroll", updatePosition, true); // 捕获滚动
        });
      };

      const close = () => {
        if (picker) {
          picker.classList.remove("visible");
          // 稍微延迟移除 DOM 以便动画播放，或者保留 DOM 仅隐藏？
          // 这里选择保留 DOM 但隐藏
        }
        document.removeEventListener("click", handleOutsideClick);
        window.removeEventListener("resize", updatePosition);
        window.removeEventListener("scroll", updatePosition, true);
      };

      const handleOutsideClick = (e) => {
        if (picker && !picker.contains(e.target) && e.target !== inputEl) {
          close();
        }
      };

      // 销毁方法 (例如模态框关闭时)
      const destroy = () => {
        close();
        if (picker) {
          picker.remove();
          picker = null;
        }
      };

      inputEl.addEventListener("click", (e) => {
        e.stopPropagation();
        if (picker && picker.classList.contains("visible")) {
          close();
        } else {
          open();
        }
      });

      // 不需要立即 render，点击时再 render 即可

      return {
        updateDate: (d) => {
          selectedDate = new Date(d);
          currentDate = new Date(d);
          if (picker && picker.classList.contains("visible")) {
            render();
          }
        },
        destroy: destroy
      };
    };

    /**
     * [新增] 打开 Token 有效期配置模态框
     * @param {Function} onSave - 保存后的回调，接收选定的时间戳
     * @param {Function} onCancel - 取消后的回调
     */
    const openTokenExpiryConfigModal = (onSave, onCancel) => {
      const currentSettings = getSettings();
      const settingsModalContent = document.querySelector(
        ".s1p-modal > .s1p-modal-content"
      );
      const modalHost = settingsModalContent || document.body;
      const surfaceContext = {
        host: modalHost,
        isSettingsSecondaryModal: true,
      };

      const modal = document.createElement("div");
      modal.className = buildSettingsSecondaryModalClassName(
        "s1p-token-config-modal",
        settingsModalContent ? "" : S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS
      );

      // 默认过期日期：优先读取已保存的配置
      let defaultDate;
      const savedExpiryTimestamp = normalizeS1pSyncTokenExpiryDate(
        currentSettings.syncTokenExpiryDate
      );
      if (savedExpiryTimestamp !== null) {
        defaultDate = new Date(savedExpiryTimestamp);
      } else {
        defaultDate = new Date();
        defaultDate.setDate(defaultDate.getDate() + 30);
      }
      const formatDate = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };
      const tokenConfigContentClassName = buildS1pDialogContentClassName(
        surfaceContext,
        "compact"
      );

      modal.innerHTML = `
        <div class="${tokenConfigContentClassName}">
            <div class="s1p-modal-header s1p-token-config-header">
                <div class="s1p-modal-title s1p-token-config-title">设置 Token 有效期</div>
                ${buildModalCloseButtonHtml({
        ariaLabel: "关闭窗口",
        tooltipText: "关闭窗口",
        extraClassName: "s1p-token-config-close-btn",
      })}
            </div>
            <div class="s1p-modal-body s1p-token-config-body">
                <p class="s1p-setting-desc s1p-token-config-desc">请设置您的 GitHub Personal Access Token 的过期时间，以便脚本在过期前提醒您。</p>
                
                <div class="s1p-settings-item s1p-token-config-date-item">
                    <label class="s1p-settings-label">过期日期</label>
                    <input type="text" id="s1p-token-expiry-date-input" class="s1p-input s1p-token-config-date-input" value="${formatDate(defaultDate)}" readonly placeholder="点击选择日期">
                </div>

                <div class="s1p-settings-group s1p-token-config-quick-buttons">
                    <button class="s1p-btn s1p-quick-date-btn" data-days="30">30天后</button>
                    <button class="s1p-btn s1p-quick-date-btn" data-days="60">60天后</button>
                    <button class="s1p-btn s1p-quick-date-btn" data-days="90">90天后</button>
                     <button class="s1p-btn s1p-quick-date-btn" data-days="365">1年后</button>
                </div>
            </div>
             <div class="s1p-modal-footer s1p-token-config-footer">
                 <button class="s1p-btn s1p-cancel-btn">取消</button>
                 <button class="s1p-btn s1p-confirm-btn s1p-primary">确定</button>
            </div>
        </div>`;

      const tokenConfigContent = modal.querySelector(
        `.${S1P_DIALOG_CONTENT_CLASS}`
      );
      const showTokenConfigMessage = (message, isSuccess) => {
        showMessage(message, isSuccess, { container: tokenConfigContent });
      };
      mountS1pModalSurface(modal, {
        content: tokenConfigContent,
        surfaceContext,
        contentAnimationMs: 250,
      });

      let isClosed = false;
      let dp = null;
      let escapeHandler = null;
      const removeEscapeListener = () => {
        escapeHandler = unbindEscCloseForStyledModal(escapeHandler);
      };
      const closeTokenConfigModal = ({ triggerCancel = true } = {}) => {
        if (isClosed) {
          return;
        }
        isClosed = true;
        removeEscapeListener();
        if (dp) {
          dp.destroy();
          dp = null;
        }
        if (triggerCancel && onCancel) {
          onCancel();
        }
        closeS1pModalSurface(modal, {
          content: tokenConfigContent,
          surfaceContext,
          contentAnimationMs: 250,
        });
      };
      const closeTokenAsCancel = () =>
        closeTokenConfigModal({ triggerCancel: true });
      escapeHandler = bindEscCloseForStyledModal({
        onClose: closeTokenAsCancel,
        shouldHandle: () => modal.isConnected,
        blurAfterCloseMs: 200,
      });

      modal
        .querySelector(".s1p-token-config-close-btn")
        .addEventListener("click", closeTokenAsCancel);
      modal
        .querySelector(".s1p-cancel-btn")
        .addEventListener("click", closeTokenAsCancel);
      const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
      modal.addEventListener("click", (e) => {
        if (shouldCloseOnBackdropClick(e)) {
          closeTokenAsCancel();
        }
      });

      const dateInput = modal.querySelector("#s1p-token-expiry-date-input");

      // [NEW] 初始化自定义日期选择器
      let currentSelectedDate = defaultDate;
      dp = createDatePicker(dateInput, defaultDate, (date) => {
        currentSelectedDate = date;
        dateInput.value = formatDate(date);
      });

      // 快捷按钮逻辑
      modal.querySelectorAll(".s1p-quick-date-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const days = parseInt(btn.dataset.days);
          const date = new Date();
          date.setDate(date.getDate() + days);

          // 更新输入框和选择器状态
          dateInput.value = formatDate(date);
          currentSelectedDate = date;
          dp.updateDate(date);
        });
      });

      modal.querySelector(".s1p-confirm-btn").addEventListener("click", () => {
        // 将日期转换为当天的结束时间 (23:59:59) 以避免时区造成的提前过期
        const expiryDate = new Date(currentSelectedDate);
        expiryDate.setHours(23, 59, 59, 999);
        const timestamp = expiryDate.getTime();

        if (timestamp < Date.now()) {
          showTokenConfigMessage("过期日期不能早于当前时间", false);
          return;
        }

        if (onSave) onSave(timestamp);

        closeTokenConfigModal({ triggerCancel: false });
      });
    };

    return {
      formatDate,
      getGlobalToastRoot,
      showMessage,
      dismissExistingConfirmModal,
      createConfirmationModal,
      s1pCreateManualSyncIntentCoordinator,
      getDefaultManualSyncIntentCoordinator,
      createInputModal,
      buildConfirmationMarkup,
      POPUP_SCOPE_POST_TOOLBAR,
      applyPostToolbarPopupScope,
      markAsPostToolbarPopup,
      dismissToolbarSecondaryPopups,
      createInlineConfirmMenu,
      removeProgressJumpButtons,
      removeBlockButtonsFromThreads,
      refreshUserPostsOnPage,
      moveTabSlider,
      scheduleTabSliderSync,
      syncS1pRangeInputProgress,
      createDatePicker,
      openTokenExpiryConfigModal,
    };
  };

  const LOW_COMBAT_POWER_THRESHOLD_MIN = -999999;
  const LOW_COMBAT_POWER_THRESHOLD_MAX = 999999;
  const LOW_COMBAT_POWER_THRESHOLD_DEFAULT = 0;
  const LOW_COMBAT_POWER_HIDDEN_CLASS =
    "s1p-hidden-by-low-combat-power";

  const normalizeLowCombatPowerThreshold = (
    value,
    fallback = LOW_COMBAT_POWER_THRESHOLD_DEFAULT
  ) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return fallback;
    }
    const rounded = Math.round(parsed);
    return Math.min(
      LOW_COMBAT_POWER_THRESHOLD_MAX,
      Math.max(LOW_COMBAT_POWER_THRESHOLD_MIN, rounded)
    );
  };

  const createUiSettingsModalModule = ({
    getS1pStaticIcon,
    AUTO_SYNC_INDICATOR_PHASE_IDLE,
    IMAGE_PREVIEW_DEFAULT_HEIGHT,
    IMAGE_PREVIEW_DEFAULT_WIDTH,
    IMAGE_PREVIEW_LIMIT_MAX,
    IMAGE_PREVIEW_LIMIT_MIN,
    LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG,
    HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_CONFIG,
    RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_CONFIG,
    LOCAL_IMPORT_ORIGIN_USER_JSON,
    NARROW_SCREEN_MAX_WIDTH_PX,
    NATIVE_BLACKLIST_VIEW_URL,
    OPEN_IN_NEW_TAB_CONTROL_CONFIGS,
    REMOTE_SYNC_AUTH_REJECTED_CODE,
    S1P_DEBUG_ENTRY_QUICK_ACCESS,
    S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL,
    S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
    SCRIPT_RELEASE_DATE,
    SCRIPT_VERSION,
    SVG_ICON_CHECK,
    SVG_ICON_EYE,
    SVG_ICON_EYE_SLASH,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT,
    SYNC_BASELINE_STATE_KEY,
    VERSION_HOVER_REVEAL_MS,
    addProgressJumpButtons,
    applyGlobalLinkBehavior,
    applyImageSizeLimits,
    applyInterfaceCustomizations,
    applyNuxSegmentedContrastFix,
    applyNuxSettingsScrollbarThemeFix,
    applyNuxTransitionIsolationFix,
    applyNuxVineTabToneFix,
    applySettingsRuntimeEffectsForPaths,
    applyUserThreadBlocklist,
    bindEscCloseForStyledModal,
    blockUser,
    buildFirstLevelGlassClassName,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pFullscreenModalClassName,
    buildS1pModalSurfaceClassName,
    buildSettingsModalSearchHighlightRegex,
    clearAutoSyncConflictPause,
    clearAutoSyncRuntimeQueue,
    clearPendingAutoSyncRequest,
    clearPendingCleanupInfo,
    clearRemoteProbeState,
    clearSettingsModalEscKeydownHandler,
    closeS1pLayeredModalWithSequence,
    closeS1pModalSurface,
    collectChangedSettingPaths,
    createAdvancedConfirmationModal,
    createConfirmationModal,
    createInputModal,
    createReadingProgressDetailModal,
    createS1pModalBackdropClickGuard,
    defaultSettings,
    dismissExistingConfirmModal,
    escapeAttr,
    escapeHTML,
    exportLocalData,
    fetchRemoteData,
    filterSettingsModalBlockedPostThreadGroups,
    filterSettingsModalBlockedUserIds,
    filterSettingsModalBookmarkItemsByKeywords,
    filterSettingsModalManualThreadIds,
    filterSettingsModalTagItems,
    formatDate,
    getActiveAutoSyncConflictPause,
    getBlockedPosts,
    getBlockedThreads,
    getBlockedUsers,
    getBookmarkedReplies,
    getDynamicallyHiddenThreads,
    getS1pPageEnhancementProjection,
    getS1pSyncSystem,
    getS1pTokenExpiryDaysLeft,
    getS1pUiTemplate,
    getSettings,
    getSettingsForWrite,
    getSettingsModalCrossTabSyncController,
    getSettingsModalSearchKeywords,
    getTitleFilterRules,
    getUserTags,
    gmRequestWithTimeout,
    handleForcePull,
    handleForcePush,
    hasComparableValueChanged,
    hasSyncedSettingsChanged,
    hideBlockedPosts,
    hideBlockedThreads,
    hideBlockedUserNotifications,
    hideBlockedUserQuotes,
    hideBlockedUserRatings,
    hideBlockedUsersPosts,
    hideThreadsByTitleKeyword,
    highlightSettingsModalSearchMatches,
    highlightTextInNode,
    importLocalData,
    initializeNavbar,
    isLanSyncTransportActive,
    isObjectRecord,
    isS1pReducedMotionPreferred,
    mountS1pModalSurface,
    moveTabSlider,
    normalizeBoundedIntegerValue,
    normalizeCustomNavLinks,
    normalizeS1pImageViewerDefaultZoomScalePercent,
    normalizeS1pImageViewerWheelMode,
    normalizeS1pSyncTokenExpiryDate,
    normalizeUsernameInput,
    openThreadApiLogin,
    isThreadApiLoggedIn,
    logoutThreadApi,
    openTokenExpiryConfigModal,
    refreshAllAuthiActions,
    refreshDocumentTitle,
    refreshSinglePostActions,
    refreshUserPostsOnPage,
    removeProgressJumpButtons,
    resetAutoSyncFailureState,
    resolveBookmarkContentFields,
    resolveS1pModalSurfaceContext,
    resolveUidByUsername,
    restoreManagedVisibilityAfterDataImport,
    runS1pLayeredModalOpenSequence,
    s1pFetchGistMirrorStatus,
    s1pLanStartWaitLoop,
    s1pLanStopWaitLoop,
    s1pRunGistMirrorOnHub,
    s1pSaveGistMirrorConfig,
    s1pSettingsSemantics,
    sanitizeRecordObject,
    saveBlockedThreads,
    saveBlockedUsers,
    saveBookmarkedReplies,
    saveReadProgress,
    saveSettings,
    saveTitleFilterRules,
    saveUserTags,
    scheduleTabSliderSync,
    setAutoSyncIndicatorResolvedPhase,
    setCustomTooltip,
    setDynamicallyHiddenThreads,
    setNestedValue,
    setSanitizedIconHtml,
    setSettingsModalCrossTabSyncController,
    setSettingsModalEscKeydownHandler,
    setTemplateTooltip,
    showMessage,
    showUserBlockResultMessage,
    syncS1pRangeInputProgress,
    toggleDebugUnifiedPanel,
    unblockPost,
    unblockThread,
    unblockThreadsByUser,
    unblockUser,
    updateLastSyncTimeDisplay,
  }) => {
    const BOOKMARK_PANEL_PREVIEW_MAX_LENGTH = 150;
    const LINK_OPEN_MODE_HELP_TOOLTIP_TEXT = "查看各分类的适用范围";
    const HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_TEXT = "查看默认隐藏规则";
    const RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_TEXT = "查看还原屏蔽内容说明";
    // --- 通用 UI 图标 ---
    const SVG_ICON_HELP_CIRCLE = getS1pStaticIcon("SVG_ICON_HELP_CIRCLE");
    const SVG_ICON_EXTERNAL_LINK = getS1pStaticIcon("SVG_ICON_EXTERNAL_LINK");
    const SVG_ICON_SEARCH = getS1pStaticIcon("SVG_ICON_SEARCH");
    const SVG_ICON_X_CIRCLE = getS1pStaticIcon("SVG_ICON_X_CIRCLE");
    const SVG_ICON_GRID = getS1pStaticIcon("SVG_ICON_GRID");
    const createManagementModal = () => {
      const settingsModalTabDefinitions = [
        { key: "general-settings", label: "通用设置" },
        { key: "threads", label: "帖子屏蔽" },
        { key: "users", label: "用户屏蔽" },
        { key: "tags", label: "用户标记" },
        { key: "bookmarks", label: "回复收藏" },
        { key: "nav-settings", label: "导航栏定制" },
        { key: "sync", label: "设置同步" },
      ];
      const getSettingsModalTabButtonId = (tabKey) => `s1p-tab-btn-${tabKey}`;
      const getSettingsModalTabPanelId = (tabKey) => `s1p-tab-${tabKey}`;
      const calculateModalWidth = () => {
        const measureContainer = document.createElement("div");
        measureContainer.style.cssText =
          "position: absolute; left: -9999px; top: -9999px; visibility: hidden; pointer-events: none;";

        const tabsDiv = document.createElement("div");
        tabsDiv.className = "s1p-tabs";
        tabsDiv.style.display = "inline-flex";
        settingsModalTabDefinitions.forEach(({ label }) => {
          const btn = document.createElement("button");
          btn.className = "s1p-tab-btn";
          btn.textContent = label;
          tabsDiv.appendChild(btn);
        });
        measureContainer.appendChild(tabsDiv);
        document.body.appendChild(measureContainer);

        let totalTabsWidth = 0;
        tabsDiv.querySelectorAll(".s1p-tab-btn").forEach((btn) => {
          const style = window.getComputedStyle(btn);
          totalTabsWidth +=
            btn.offsetWidth +
            parseFloat(style.marginLeft) +
            parseFloat(style.marginRight);
        });
        document.body.removeChild(measureContainer);

        return totalTabsWidth + 32;
      };
      const shouldAutoFitModalWidth =
        window.innerWidth > NARROW_SCREEN_MAX_WIDTH_PX;
      const requiredWidth = shouldAutoFitModalWidth ? calculateModalWidth() : 0;
      setSettingsModalCrossTabSyncController(null);
      clearSettingsModalEscKeydownHandler();
      document.querySelector(".s1p-modal")?.remove();
      const buildSyncSettingsTabHtml = () => getS1pUiTemplate("syncSettings", { SVG_ICON_HELP_CIRCLE, SVG_ICON_EYE });
      const buildSettingsModalTabsHtml = () => {
        const tabButtonsHtml = settingsModalTabDefinitions
          .map(({ key, label }, index) => {
            const isActive = index === 0;
            return `<button
              id="${getSettingsModalTabButtonId(key)}"
              class="s1p-tab-btn${isActive ? " active" : ""}"
              data-tab="${key}"
              type="button"
            >${label}</button>`;
          })
          .join("");
        const tabPanelsHtml = settingsModalTabDefinitions
          .map(({ key }, index) => {
            const isActive = index === 0;
            return `<div
              id="${getSettingsModalTabPanelId(key)}"
              class="s1p-tab-content${isActive ? " active" : ""}"
            ></div>`;
          })
          .join("");
        return {
          tabsHtml: `
        <div class="s1p-tabs-wrapper">
          <div class="s1p-tabs">
            <div class="s1p-tab-slider"></div>
            ${tabButtonsHtml}
          </div>
        </div>`,
          panelsHtml: `<div class="s1p-tab-panels">${tabPanelsHtml}</div>`,
        };
      };

      const settingsModalTabsHtml = buildSettingsModalTabsHtml();
      const modal = document.createElement("div");
      modal.className = buildS1pFullscreenModalClassName("s1p-modal");
      modal.innerHTML = `<div class="${buildFirstLevelGlassClassName(
        S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS,
        "s1p-modal-content",
        "s1p-glass-panel"
      )}">
            <div class="s1p-modal-header"><div class="s1p-modal-title">S1 Plus 设置</div>${buildModalCloseButtonHtml({
        ariaLabel: "关闭设置面板",
        tooltipText: "关闭设置面板",
      })}</div>
            ${settingsModalTabsHtml.tabsHtml}
            <div class="s1p-modal-body">
                ${settingsModalTabsHtml.panelsHtml}
            </div>
            <div class="s1p-modal-footer"><span class="s1p-modal-version">${
                S1P_DEBUG_ENTRY_QUICK_ACCESS
                  ? '<button type="button" class="s1p-debug-footer-entry" data-s1p-debug-entry="panel" aria-label="调试面板"></button>'
                  : ""
              }版本：${SCRIPT_VERSION}（${SCRIPT_RELEASE_DATE}）</span></div>
        </div>`;

      const modalContent = modal.querySelector(".s1p-modal-content");
      const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
      const showSettingsMessage = (message, isSuccess, options = {}) => {
        showMessage(message, isSuccess, { ...options, container: modalContent });
      };
      const withSettingsSecondaryModalOptions = (options = {}) => ({
        ...(options || {}),
        useSettingsSecondaryModal: true,
      });
      const createSettingsConfirmationModal = (
        title,
        subtitle,
        onConfirm,
        confirmText = "确定",
        options = {}
      ) =>
        createConfirmationModal(
          title,
          subtitle,
          onConfirm,
          confirmText,
          withSettingsSecondaryModalOptions(options)
        );
      const createSettingsInputModal = (
        title,
        subtitle,
        defaultValue,
        onConfirm,
        confirmText = "确定",
        placeholder = "",
        options = {}
      ) =>
        createInputModal(
          title,
          subtitle,
          defaultValue,
          onConfirm,
          confirmText,
          placeholder,
          withSettingsSecondaryModalOptions(options)
        );
      const runSettingsManualSync = (
        suppressInitialMessage = false,
        isInitialSetup = false
      ) =>
        getS1pSyncSystem().requestSync({
          kind: "manual_sync",
          options: {
            suppressInitialMessage,
            isInitialSetup,
            runtime: { useSettingsSecondaryModal: true },
          },
        });
      if (shouldAutoFitModalWidth && requiredWidth > 600) {
        modalContent.style.width = `${requiredWidth}px`;
      }

      document.body.appendChild(modal);
      const syncNuxThemeModalStyles = () => {
        if (!modal.isConnected) {
          return;
        }
        applyNuxTransitionIsolationFix(modal);
        applyNuxSettingsScrollbarThemeFix(modal);
        applyNuxSegmentedContrastFix(modal);
        applyNuxVineTabToneFix(modal);
      };
      syncNuxThemeModalStyles();

      const tabs = settingsModalTabDefinitions.reduce((acc, { key }) => {
        acc[key] = modal.querySelector(`#${getSettingsModalTabPanelId(key)}`);
        return acc;
      }, {});
      const settingsTabContainer = modal.querySelector(".s1p-tabs");
      const tabButtons = settingsModalTabDefinitions.reduce((acc, { key }) => {
        acc[key] = settingsTabContainer?.querySelector(
          `.s1p-tab-btn[data-tab="${key}"]`
        );
        return acc;
      }, {});
      let activeSettingsTabKey = settingsModalTabDefinitions[0]?.key || "";
      const setSingleSettingsTabActiveState = (tabKey, isActive) => {
        const tabButton = tabButtons[tabKey];
        if (tabButton) {
          tabButton.classList.toggle("active", isActive);
        }
        const tabPanel = tabs[tabKey];
        if (tabPanel) {
          tabPanel.classList.toggle("active", isActive);
        }
      };
      const setActiveSettingsTab = (nextTabKey, { focus = false } = {}) => {
        const normalizedTabKey = String(nextTabKey || "");
        if (!tabs[normalizedTabKey] || !tabButtons[normalizedTabKey]) {
          return false;
        }
        const previousTabKey = activeSettingsTabKey;
        if (previousTabKey === normalizedTabKey) {
          if (focus) {
            tabButtons[normalizedTabKey]?.focus();
          }
          return false;
        }
        if (previousTabKey && previousTabKey !== normalizedTabKey) {
          setSingleSettingsTabActiveState(previousTabKey, false);
        }
        setSingleSettingsTabActiveState(normalizedTabKey, true);
        activeSettingsTabKey = normalizedTabKey;
        if (focus) {
          tabButtons[normalizedTabKey]?.focus();
        }
        return true;
      };
      setActiveSettingsTab(activeSettingsTabKey);
      let handleBookmarksPanelClick = null;
      let handleUsersPanelClick = null;
      let handleThreadsPanelClick = null;
      let handleNavSettingsPanelClick = null;
      const settingsModalRenderedTabKeys = new Set();
      const settingsModalStaleTabKeys = new Set();
      let settingsModalNeighborPrewarmTimer = 0;
      let settingsModalNeighborPrewarmIdleHandle = 0;
      const SETTINGS_MODAL_PREWARM_DELAY_MS = 120;
      const SETTINGS_MODAL_PREWARM_IDLE_TIMEOUT_MS = 320;
      const markSettingsTabRendered = (tabKey) => {
        const normalizedTabKey = String(tabKey || "");
        if (!normalizedTabKey) {
          return;
        }
        settingsModalRenderedTabKeys.add(normalizedTabKey);
        settingsModalStaleTabKeys.delete(normalizedTabKey);
      };
      const SETTINGS_MODAL_LIST_PAGE_SIZE = 80;
      const SETTINGS_MODAL_BLOCKED_POST_GROUP_PAGE_SIZE = 24;
      const SETTINGS_MODAL_LIST_KEY = Object.freeze({
        TAGS: "tags",
        BLOCKED_USERS: "blocked-users",
        MANUAL_THREADS: "manual-threads",
        BLOCKED_POST_THREAD_GROUPS: "blocked-post-thread-groups",
        BOOKMARKS: "bookmarks",
      });
      const settingsModalListPageState = new Map();
      const SETTINGS_MODAL_SEARCH_DEBOUNCE_MS = 90;
      const settingsModalSearchStates = new Map();
      const getSettingsModalSearchState = (searchKey) => {
        const normalizedSearchKey = String(searchKey || "");
        if (!settingsModalSearchStates.has(normalizedSearchKey)) {
          settingsModalSearchStates.set(normalizedSearchKey, {
            query: "",
            timer: 0,
            composing: false,
          });
        }
        return settingsModalSearchStates.get(normalizedSearchKey);
      };
      const getSettingsModalSearchQuery = (searchKey) =>
        String(getSettingsModalSearchState(searchKey).query || "");
      const clearSettingsModalSearchTimer = (searchKey) => {
        const searchState = getSettingsModalSearchState(searchKey);
        if (!searchState.timer) {
          return;
        }
        window.clearTimeout(searchState.timer);
        searchState.timer = 0;
      };
      const clearAllSettingsModalSearchTimers = () => {
        settingsModalSearchStates.forEach((searchState, searchKey) => {
          clearSettingsModalSearchTimer(searchKey);
          searchState.composing = false;
        });
      };
      const resetSettingsModalSearchState = (searchKey) => {
        const searchState = getSettingsModalSearchState(searchKey);
        clearSettingsModalSearchTimer(searchKey);
        searchState.query = "";
        searchState.composing = false;
      };
      const buildSettingsModalListSearchHtml = ({
        inputId,
        clearButtonId,
        placeholder,
        query,
      }) => {
        const safeQuery = String(query || "");
        return `
        <div class="s1p-settings-group s1p-settings-group-margin-bottom16">
          <div class="s1p-search-input-wrapper">
            <input type="text" id="${inputId}" class="s1p-input" placeholder="${escapeAttr(
          placeholder
        )}" autocomplete="off" value="${escapeAttr(safeQuery)}">
            ${SVG_ICON_SEARCH}
            <button id="${clearButtonId}" class="s1p-search-clear-btn s1p-has-tooltip${safeQuery ? "" : " hidden"}" data-full-tag="清空搜索" aria-label="清空搜索">
              ${SVG_ICON_X_CIRCLE}
            </button>
          </div>
        </div>`;
      };
      const bindSettingsModalListSearch = ({
        searchKey,
        tabKey,
        inputSelector,
        clearButtonSelector,
        listKeys = [],
        render,
      }) => {
        const normalizedTabKey = String(tabKey || "");
        const panel = tabs[normalizedTabKey];
        if (!(panel instanceof Element) || typeof render !== "function") {
          return;
        }
        const searchState = getSettingsModalSearchState(searchKey);
        const searchInput = panel.querySelector(inputSelector);
        const clearSearchButton = panel.querySelector(clearButtonSelector);
        const rerenderWithSearchQuery = (
          nextQuery,
          { preserveFocus = false, cursorPos = 0 } = {}
        ) => {
          searchState.query = String(nextQuery || "");
          listKeys.forEach((listKey) =>
            settingsModalListPageState.set(String(listKey || ""), 1)
          );
          render();
          if (preserveFocus && activeSettingsTabKey === normalizedTabKey) {
            const nextInput = tabs[normalizedTabKey]?.querySelector(inputSelector);
            if (nextInput) {
              nextInput.focus();
              const safeCursorPos = Math.max(
                0,
                Math.min(Number(cursorPos) || 0, nextInput.value.length)
              );
              nextInput.setSelectionRange(safeCursorPos, safeCursorPos);
            }
          }
        };
        const scheduleSearchRerender = (nextValue, cursorPos) => {
          clearSettingsModalSearchTimer(searchKey);
          searchState.timer = window.setTimeout(() => {
            searchState.timer = 0;
            rerenderWithSearchQuery(nextValue, {
              preserveFocus: true,
              cursorPos,
            });
          }, SETTINGS_MODAL_SEARCH_DEBOUNCE_MS);
        };
        if (searchInput) {
          searchInput.addEventListener("compositionstart", () => {
            searchState.composing = true;
            clearSettingsModalSearchTimer(searchKey);
          });
          searchInput.addEventListener("compositionend", (event) => {
            searchState.composing = false;
            const nextValue = String(event.target?.value || "");
            const cursorPos = resolveInputCursorPosition(event.target, nextValue);
            scheduleSearchRerender(nextValue, cursorPos);
          });
          searchInput.addEventListener("input", (event) => {
            if (event.isComposing || searchState.composing) {
              return;
            }
            const nextValue = String(event.target?.value || "");
            const cursorPos = resolveInputCursorPosition(event.target, nextValue);
            scheduleSearchRerender(nextValue, cursorPos);
          });
        }
        if (clearSearchButton) {
          clearSearchButton.addEventListener("click", () => {
            resetSettingsModalSearchState(searchKey);
            rerenderWithSearchQuery("", { preserveFocus: true, cursorPos: 0 });
          });
        }
      };
      const resolveInputCursorPosition = (inputElement, fallbackValue = "") => {
        const fallbackLength = String(fallbackValue || "").length;
        return Number.isFinite(inputElement?.selectionStart)
          ? inputElement.selectionStart
          : fallbackLength;
      };
      const normalizeSettingsModalListPage = (rawPage, totalPages) => {
        const numericPage = Number(rawPage);
        const safeTotalPages = Math.max(1, Number(totalPages) || 1);
        if (!Number.isFinite(numericPage)) {
          return 1;
        }
        return Math.min(safeTotalPages, Math.max(1, Math.floor(numericPage)));
      };
      const getSettingsModalListPageMeta = (
        listKey,
        totalItems,
        pageSize = SETTINGS_MODAL_LIST_PAGE_SIZE
      ) => {
        const safeTotalItems = Math.max(0, Number(totalItems) || 0);
        const safePageSize = Math.max(1, Number(pageSize) || SETTINGS_MODAL_LIST_PAGE_SIZE);
        const totalPages = Math.max(1, Math.ceil(safeTotalItems / safePageSize));
        const currentPage = normalizeSettingsModalListPage(
          settingsModalListPageState.get(String(listKey || "")),
          totalPages
        );
        settingsModalListPageState.set(String(listKey || ""), currentPage);
        return {
          currentPage,
          totalPages,
          totalItems: safeTotalItems,
          pageSize: safePageSize,
        };
      };
      const paginateSettingsModalList = (
        sourceItems,
        listKey,
        pageSize = SETTINGS_MODAL_LIST_PAGE_SIZE
      ) => {
        const safeItems = Array.isArray(sourceItems) ? sourceItems : [];
        const meta = getSettingsModalListPageMeta(listKey, safeItems.length, pageSize);
        const startIndex = (meta.currentPage - 1) * meta.pageSize;
        const endIndex = Math.min(startIndex + meta.pageSize, safeItems.length);
        return {
          ...meta,
          startIndex,
          endIndex,
          visibleItems: safeItems.slice(startIndex, endIndex),
        };
      };
      const buildSettingsModalListPaginationHtml = (
        listKey,
        pagination,
        itemLabel = "条记录"
      ) => {
        if (!pagination || pagination.totalPages <= 1) {
          return "";
        }
        const safeListKey = escapeAttr(String(listKey || ""));
        const pageInfoText = `${pagination.startIndex + 1}-${pagination.endIndex} / ${pagination.totalItems} ${itemLabel}`;
        return `
        <div class="s1p-list-pagination">
          <button
            type="button"
            class="s1p-btn s1p-list-pagination-btn"
            data-action="settings-list-page"
            data-list-key="${safeListKey}"
            data-page="${pagination.currentPage - 1}"
            ${pagination.currentPage <= 1 ? "disabled" : ""}
          >上一页</button>
          <span class="s1p-list-pagination-info">第 ${pagination.currentPage} / ${pagination.totalPages} 页 · ${pageInfoText}</span>
          <button
            type="button"
            class="s1p-btn s1p-list-pagination-btn"
            data-action="settings-list-page"
            data-list-key="${safeListKey}"
            data-page="${pagination.currentPage + 1}"
            ${pagination.currentPage >= pagination.totalPages ? "disabled" : ""}
          >下一页</button>
        </div>
      `;
      };
      const formatListSummaryText = (count, itemLabel = "条记录") => {
        const safeCount = Math.max(0, Number(count) || 0);
        return `当前共 ${safeCount} ${itemLabel}`;
      };
      const buildListSummaryHtml = (summaryId, count, itemLabel) => {
        const safeCount = Math.max(0, Number(count) || 0);
        const hiddenClass = safeCount > 0 ? "" : " s1p-hidden";
        return `<div id="${summaryId}" class="s1p-list-summary${hiddenClass}">${formatListSummaryText(
          safeCount,
          itemLabel
        )}</div>`;
      };
      const setListSummaryText = (summaryId, count, itemLabel) => {
        const summaryEl = modal.querySelector(`#${summaryId}`);
        if (!summaryEl) {
          return;
        }
        const safeCount = Math.max(0, Number(count) || 0);
        summaryEl.classList.toggle("s1p-hidden", safeCount <= 0);
        if (safeCount > 0) {
          summaryEl.textContent = formatListSummaryText(safeCount, itemLabel);
        }
      };
      const runSettingsPanelClickDelegate = (delegate, event) => {
        if (typeof delegate !== "function") {
          return false;
        }
        return delegate(event) === true;
      };
      const buildPrimaryFeatureToggleHtml = ({
        id,
        featureKey,
        label,
        checked = false,
      }) => `
      <div class="s1p-settings-group">
        <div class="s1p-settings-item s1p-feature-toggle-item">
          <label class="s1p-settings-label s1p-settings-section-title-label" for="${id}">${label}</label>
          <label class="s1p-switch">
            <input type="checkbox" id="${id}" data-feature="${featureKey}" class="s1p-feature-toggle" ${checked ? "checked" : ""
        }>
            <span class="s1p-slider"></span>
          </label>
        </div>
      </div>
    `;
      const renderSyncTab = () => {
        tabs["sync"].innerHTML = buildSyncSettingsTabHtml();
        markSettingsTabRendered("sync");
      };
      renderSyncTab();
      updateLastSyncTimeDisplay();
      const SETTINGS_MODAL_DIRTY_TAB = Object.freeze({
        THREAD_RULES: "thread_rules",
        NAV_SETTINGS: "nav_settings",
        SYNC_SETTINGS: "sync_settings",
      });
      const settingsModalDirtyState = {
        [SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES]: false,
        [SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS]: false,
        [SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS]: false,
      };
      let lastSettingsModalDirtyNoticeAt = 0;
      const SETTINGS_MODAL_DIRTY_NOTICE_COOLDOWN_MS = 5000;
      const syncSettingsModalDirtyDataset = () => {
        const dirtyTabKeys = Object.entries(settingsModalDirtyState)
          .filter(([, isDirty]) => isDirty === true)
          .map(([tabKey]) => tabKey);
        if (dirtyTabKeys.length > 0) {
          modal.dataset.s1pSettingsHasDirtyEdits = "true";
          modal.dataset.s1pSettingsDirtyTabs = dirtyTabKeys.join(",");
          return;
        }
        delete modal.dataset.s1pSettingsHasDirtyEdits;
        delete modal.dataset.s1pSettingsDirtyTabs;
      };
      const setSettingsModalDirtyState = (tabKey, isDirty = true) => {
        if (!tabKey) {
          return;
        }
        settingsModalDirtyState[tabKey] = isDirty === true;
        syncSettingsModalDirtyDataset();
      };
      const isSettingsModalDirty = (tabKey) =>
        tabKey ? settingsModalDirtyState[tabKey] === true : false;
      syncSettingsModalDirtyDataset();
      const notifySettingsModalDirtyTabDeferredRefresh = (tabLabels = []) => {
        if (!Array.isArray(tabLabels) || tabLabels.length === 0) {
          return;
        }
        const now = Date.now();
        if (
          now - lastSettingsModalDirtyNoticeAt <
          SETTINGS_MODAL_DIRTY_NOTICE_COOLDOWN_MS
        ) {
          return;
        }
        lastSettingsModalDirtyNoticeAt = now;
        const uniqueLabels = Array.from(
          new Set(
            tabLabels
              .map((label) => String(label || "").trim())
              .filter((label) => label)
          )
        );
        if (uniqueLabels.length === 0) {
          return;
        }
        showSettingsMessage(
          `检测到其他标签页设置变更，已保留当前未保存编辑（${uniqueLabels.join("、")}）。请先保存后再查看最新状态。`,
          null
        );
      };
      const dataClearanceConfig = {
        blockedThreads: {
          label: "手动屏蔽的帖子和用户主题帖",
          clear: () => saveBlockedThreads({}),
        },
        blockedUsers: {
          label: "屏蔽的用户列表",
          clear: () => saveBlockedUsers({}),
        },
        userTags: { label: "全部用户标记", clear: () => saveUserTags({}) },
        titleFilterRules: {
          label: "标题关键字屏蔽规则",
          clear: () => saveTitleFilterRules([]),
        },
        readProgress: {
          label: "所有帖子阅读进度",
          clear: () => saveReadProgress({}),
        },
        bookmarkedReplies: {
          label: "收藏的回复",
          clear: () => saveBookmarkedReplies({}),
        },
        settings: {
          label: "界面、导航栏及其他设置",
          clear: () => saveSettings(defaultSettings),
        },
      };
      const clearDataOptionsContainer = modal.querySelector(
        "#s1p-clear-data-options"
      );
      if (clearDataOptionsContainer) {
        clearDataOptionsContainer.textContent = "";
        Object.keys(dataClearanceConfig).forEach((key) => {
          const item = document.createElement("div");
          item.className = "s1p-settings-item";
          item.style.padding = "8px 0";

          const label = document.createElement("label");
          label.className = "s1p-settings-label";
          label.htmlFor = `s1p-clear-chk-${key}`;
          label.textContent = String(dataClearanceConfig[key].label || "");

          const switchLabel = document.createElement("label");
          switchLabel.className = "s1p-switch";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.className = "s1p-clear-data-checkbox";
          checkbox.id = `s1p-clear-chk-${key}`;
          checkbox.dataset.clearKey = key;

          const slider = document.createElement("span");
          slider.className = "s1p-slider";

          switchLabel.appendChild(checkbox);
          switchLabel.appendChild(slider);
          item.appendChild(label);
          item.appendChild(switchLabel);
          clearDataOptionsContainer.appendChild(item);
        });
      }

      const syncSettingsControls = {
        remoteToggle: modal.querySelector("#s1p-remote-enabled-toggle"),
        controlsWrapper: modal.querySelector("#s1p-remote-sync-controls-wrapper"),
        dailySyncToggle: modal.querySelector(
          "#s1p-daily-first-load-sync-enabled-toggle"
        ),
        syncAutoCheckModeControl: modal.querySelector(
          "#s1p-sync-auto-check-mode-control"
        ),
        syncAutoCheckModeHelpBtn: modal.querySelector(
          "#s1p-sync-auto-check-mode-help-btn"
        ),
        visibleRemotePollingToggle: modal.querySelector(
          "#s1p-visible-remote-polling-enabled-toggle"
        ),
        visibleRemotePollingSubGroup: modal.querySelector(
          "#s1p-visible-remote-polling-subgroup"
        ),
        autoSyncToggle: modal.querySelector("#s1p-auto-sync-enabled-toggle"),
        autoSyncIndicatorToggle: modal.querySelector(
          "#s1p-show-auto-sync-indicator-toggle"
        ),
        autoSyncIndicatorSubGroup: modal.querySelector(
          "#s1p-auto-sync-indicator-subgroup"
        ),
        titleSyncStatusToggle: modal.querySelector("#s1p-show-title-sync-status-toggle"),
        titleSyncStatusSubGroup: modal.querySelector(
          "#s1p-title-sync-status-subgroup"
        ),
        bookmarkFullContentToggle: modal.querySelector(
          "#s1p-sync-bookmark-full-content-toggle"
        ),
        syncDeviceIdInput: modal.querySelector("#s1p-sync-device-id-input"),
        remoteGistIdInput: modal.querySelector("#s1p-remote-gist-id-input"),
        remotePatInput: modal.querySelector("#s1p-remote-pat-input"),
        forcePullWrapper: modal.querySelector("#s1p-force-pull-subgroup"),
        forcePullToggle: modal.querySelector("#s1p-force-pull-on-startup-toggle"),
        tokenExpiryToggle: modal.querySelector(
          "#s1p-token-expiry-reminder-toggle"
        ),
        lanSyncEnabledToggle: modal.querySelector("#s1p-lan-sync-enabled-toggle"),
        lanSyncUrlInput: modal.querySelector("#s1p-lan-sync-url-input"),
        lanSyncTokenInput: modal.querySelector("#s1p-lan-sync-token-input"),
        lanTokenVisibilityBtn: modal.querySelector(
          "#s1p-toggle-lan-token-visibility"
        ),
        lanSyncTestBtn: modal.querySelector("#s1p-lan-sync-test-btn"),
        lanSyncStatus: modal.querySelector("#s1p-lan-sync-status"),
        gistMirrorEnabledToggle: modal.querySelector(
          "#s1p-gist-mirror-enabled-toggle"
        ),
        gistMirrorScheduleControl: modal.querySelector(
          "#s1p-gist-mirror-schedule-control"
        ),
        gistMirrorDailyTimeRow: modal.querySelector(
          "#s1p-gist-mirror-daily-time-row"
        ),
        gistMirrorHourInput: modal.querySelector("#s1p-gist-mirror-hour-input"),
        gistMirrorMinuteInput: modal.querySelector("#s1p-gist-mirror-minute-input"),
        gistMirrorSaveBtn: modal.querySelector("#s1p-gist-mirror-save-btn"),
        gistMirrorNowBtn: modal.querySelector("#s1p-gist-mirror-now-btn"),
        gistMirrorStatus: modal.querySelector("#s1p-gist-mirror-status"),
      };
      const {
        remoteToggle,
        controlsWrapper,
        dailySyncToggle,
        syncAutoCheckModeControl,
        syncAutoCheckModeHelpBtn,
        visibleRemotePollingToggle,
        visibleRemotePollingSubGroup,
        autoSyncToggle,
        autoSyncIndicatorToggle,
        autoSyncIndicatorSubGroup,
        titleSyncStatusToggle,
        titleSyncStatusSubGroup,
        bookmarkFullContentToggle,
        syncDeviceIdInput,
        remoteGistIdInput,
        remotePatInput,
        forcePullWrapper,
        forcePullToggle,
        tokenExpiryToggle,
        lanSyncEnabledToggle,
        lanSyncUrlInput,
        lanSyncTokenInput,
        lanTokenVisibilityBtn,
        lanSyncTestBtn,
        lanSyncStatus,
        gistMirrorEnabledToggle,
        gistMirrorScheduleControl,
        gistMirrorDailyTimeRow,
        gistMirrorHourInput,
        gistMirrorMinuteInput,
        gistMirrorSaveBtn,
        gistMirrorNowBtn,
        gistMirrorStatus,
      } = syncSettingsControls;
      const moveSegmentedControlSlider = (control, skipAnimation = false) => {
        if (!control) {
          return;
        }
        requestAnimationFrame(() => {
          const slider = control.querySelector(".s1p-segmented-control-slider");
          const activeOption = control.querySelector(
            ".s1p-segmented-control-option.active"
          );
          if (
            slider &&
            activeOption &&
            activeOption.offsetWidth > 0 &&
            activeOption.offsetParent !== null
          ) {
            if (skipAnimation) {
              slider.style.transition = "none";
            }
            slider.style.width = `${activeOption.offsetWidth}px`;
            slider.style.transform = `translateX(${activeOption.offsetLeft}px)`;
            if (skipAnimation) {
              void slider.offsetWidth;
              requestAnimationFrame(() => {
                slider.style.transition = "";
              });
            }
          } else if (slider && activeOption) {
            setTimeout(() => moveSegmentedControlSlider(control, skipAnimation), 100);
          }
        });
      };
      const setSegmentedControlValue = (
        control,
        modeValue,
        { fallbackValue = "off", skipAnimation = false } = {}
      ) => {
        if (!control) {
          return;
        }
        const normalizedMode = String(modeValue || "").trim() || fallbackValue;
        control
          .querySelectorAll(".s1p-segmented-control-option")
          .forEach((option) => {
            option.classList.toggle(
              "active",
              option.dataset.value === normalizedMode
            );
          });
        moveSegmentedControlSlider(control, skipAnimation);
      };
      const getSegmentedControlValue = (control, fallbackValue = "off") => {
        if (!control) {
          return fallbackValue;
        }
        const activeOption = control.querySelector(
          ".s1p-segmented-control-option.active"
        );
        return String(activeOption?.dataset?.value || fallbackValue);
      };
      const setSegmentedControlDisabledState = (control, disabled) => {
        if (!control?.classList?.contains("s1p-segmented-control")) {
          return false;
        }
        control.classList.toggle("is-disabled", disabled);
        return true;
      };
      const setSyncAutoCheckModeControlValue = (
        modeValue,
        { skipAnimation = false } = {}
      ) =>
        setSegmentedControlValue(syncAutoCheckModeControl, modeValue, {
          fallbackValue: "off",
          skipAnimation,
        });
      const getSyncAutoCheckModeControlValue = () =>
        getSegmentedControlValue(syncAutoCheckModeControl, "off");
      const updateRemoteSyncInputsState = () => {
        const isMasterEnabled = remoteToggle.checked;
        controlsWrapper.classList.toggle("is-disabled", !isMasterEnabled);
        controlsWrapper
          .querySelectorAll("[data-s1p-sync-control]")
          .forEach((el) => {
            const shouldKeepEnabled = el.id === "s1p-remote-save-btn";
            if (
              setSegmentedControlDisabledState(
                el,
                shouldKeepEnabled ? false : !isMasterEnabled
              )
            ) {
              return;
            }
            el.disabled = shouldKeepEnabled ? false : !isMasterEnabled;
          });
        updateLanSyncSectionInputsState();
      };

      const markSyncSettingsDirty = () =>
        setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS, true);

      const LAN_TEST_CONNECTION_TIMEOUT_MS = 8000;

      const setLanSyncStatus = (message, tone = "") => {
        if (!lanSyncStatus) {
          return;
        }
        lanSyncStatus.textContent = message;
        lanSyncStatus.style.color =
          tone === "success"
            ? "var(--s1p-success-text)"
            : tone === "error"
              ? "var(--s1p-red)"
              : "";
      };

      const setLanSyncInputError = (input, hasError) => {
        if (!input) {
          return;
        }
        input.classList.toggle("s1p-input-error", hasError === true);
        if (hasError === true) {
          input.setAttribute("aria-invalid", "true");
        } else {
          input.removeAttribute("aria-invalid");
        }
      };

      const setSyncSettingsSectionExpanded = (sectionName, expanded) => {
        const toggle = modal.querySelector(
          `[data-s1p-sync-section-toggle="${sectionName}"]`
        );
        const body = modal.querySelector(
          `[data-s1p-sync-section-body="${sectionName}"]`
        );
        if (!toggle || !body) {
          return;
        }
        const nextExpanded = expanded === true;
        toggle.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
        body.hidden = !nextExpanded;
      };

      const isLanSyncSectionEnabled = () =>
        remoteToggle.checked === true && lanSyncEnabledToggle?.checked === true;

      const updateLanSyncSectionInputsState = () => {
        const enabled = isLanSyncSectionEnabled();
        if (lanSyncUrlInput) {
          lanSyncUrlInput.disabled = !enabled;
        }
        if (lanSyncTokenInput) {
          lanSyncTokenInput.disabled = !enabled;
        }
        if (lanSyncTestBtn) {
          lanSyncTestBtn.disabled =
            !enabled || lanSyncTestBtn.dataset.s1pBusy === "true";
        }
      };

      const GIST_MIRROR_SCHEDULES = Object.freeze(["hourly", "every6h", "daily"]);
      let gistMirrorDailyTimeValue = "04:00";

      const normalizeGistMirrorTimeText = (value) => {
        const raw = String(value || "").trim();
        return /^([01]?\d|2[0-3]):[0-5]\d$/.test(raw)
          ? raw.padStart(5, "0")
          : "04:00";
      };

      const splitGistMirrorTimeText = (value) =>
        normalizeGistMirrorTimeText(value).split(":");

      const renderGistMirrorDailyTimeInputs = () => {
        const [hours, minutes] = splitGistMirrorTimeText(gistMirrorDailyTimeValue);
        if (gistMirrorHourInput) {
          gistMirrorHourInput.value = hours;
        }
        if (gistMirrorMinuteInput) {
          gistMirrorMinuteInput.value = minutes;
        }
      };

      const setGistMirrorDailyTime = (value) => {
        gistMirrorDailyTimeValue = normalizeGistMirrorTimeText(value);
        renderGistMirrorDailyTimeInputs();
      };

      const sanitizeGistMirrorTimePartInput = (input, max) => {
        if (!input) {
          return;
        }
        const digits = String(input.value || "")
          .replace(/\D/g, "")
          .slice(0, 2);
        input.value = digits;
        if (digits.length === 2 && Number(digits) > max) {
          input.value = String(max).padStart(2, "0");
        }
      };

      const finalizeGistMirrorTimePartInput = (input, max) => {
        if (!input) {
          return;
        }
        const digits = String(input.value || "").replace(/\D/g, "");
        const numeric = digits ? Number(digits) : 0;
        input.value = String(
          Math.min(max, Math.max(0, Number.isFinite(numeric) ? numeric : 0))
        ).padStart(2, "0");
      };

      const validateGistMirrorTimeInputs = () => {
        const hourText = String(gistMirrorHourInput?.value || "").trim();
        const minuteText = String(gistMirrorMinuteInput?.value || "").trim();
        if (!/^\d{1,2}$/.test(hourText)) {
          gistMirrorHourInput?.focus();
          return { ok: false, message: "镜像时间的小时必须填写 0-23 的数字。" };
        }
        if (!/^\d{1,2}$/.test(minuteText)) {
          gistMirrorMinuteInput?.focus();
          return { ok: false, message: "镜像时间的分钟必须填写 0-59 的数字。" };
        }
        const hours = Number(hourText);
        const minutes = Number(minuteText);
        if (hours < 0 || hours > 23) {
          gistMirrorHourInput?.focus();
          return { ok: false, message: "镜像时间的小时必须在 0-23 之间。" };
        }
        if (minutes < 0 || minutes > 59) {
          gistMirrorMinuteInput?.focus();
          return { ok: false, message: "镜像时间的分钟必须在 0-59 之间。" };
        }
        return {
          ok: true,
          value: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
        };
      };

      const readGistMirrorTimeValueFromInputs = () => {
        const validation = validateGistMirrorTimeInputs();
        if (validation.ok) {
          gistMirrorDailyTimeValue = validation.value;
        }
        return gistMirrorDailyTimeValue;
      };

      const getGistMirrorScheduleValue = () =>
        getSegmentedControlValue(gistMirrorScheduleControl, "hourly");

      const updateGistMirrorDailyTimeVisibility = () => {
        if (!gistMirrorDailyTimeRow) {
          return;
        }
        gistMirrorDailyTimeRow.hidden = getGistMirrorScheduleValue() !== "daily";
      };

      const setGistMirrorScheduleValue = (value) => {
        setSegmentedControlValue(
          gistMirrorScheduleControl,
          GIST_MIRROR_SCHEDULES.includes(value) ? value : "hourly",
          { fallbackValue: "hourly", skipAnimation: true }
        );
        updateGistMirrorDailyTimeVisibility();
      };

      const setGistMirrorControlsDisabled = (disabled) => {
        const isDisabled = disabled === true;
        [
          gistMirrorEnabledToggle,
          gistMirrorHourInput,
          gistMirrorMinuteInput,
          gistMirrorSaveBtn,
          gistMirrorNowBtn,
        ].forEach((control) => {
          if (control) {
            control.disabled = isDisabled;
          }
        });
        if (gistMirrorScheduleControl) {
          gistMirrorScheduleControl.classList.toggle("is-disabled", isDisabled);
          setSegmentedControlDisabledState(gistMirrorScheduleControl, isDisabled);
        }
      };

      const GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCROLL_WAIT_MS = 520;
      // 两段动画完全同时开始：晃动 0.66s 整段与 2.4s 缩放重叠（与 CSS 时长一致）
      const GIST_MIRROR_MANUAL_SYNC_ATTENTION_SHAKE_MS = 660;
      const GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCALE_DELAY_MS = 0;
      const GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCALE_MS = 2400;
      const isManualSyncButtonFullyVisible = (button, modalBody) => {
        if (
          !(button instanceof HTMLElement) ||
          !(modalBody instanceof HTMLElement)
        ) {
          return false;
        }
        const bodyRect = modalBody.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        return (
          buttonRect.width > 0 &&
          buttonRect.height > 0 &&
          buttonRect.top >= bodyRect.top &&
          buttonRect.bottom <= bodyRect.bottom
        );
      };
      // 点击“立即镜像到 Gist”后，如果 NAS 返回仍需手动同步：滚动到“手动同步”
      // 按钮，再柔和地左右晃动、放大，最后恢复原状。
      const playGistMirrorManualSyncAttention = async (status) => {
        if (!status || status.lastStatus !== "conflict") {
          return;
        }
        const manualSyncButton = modal.querySelector(
          "#s1p-remote-manual-sync-btn"
        );
        const modalBody = modal.querySelector(".s1p-modal-body");
        if (
          !(manualSyncButton instanceof HTMLButtonElement) ||
          manualSyncButton.disabled ||
          !(modalBody instanceof HTMLElement)
        ) {
          return;
        }
        if (!isManualSyncButtonFullyVisible(manualSyncButton, modalBody)) {
          // 只滚动设置面板的 modal-body，避免带动背后的论坛页面
          const bodyRect = modalBody.getBoundingClientRect();
          const buttonRect = manualSyncButton.getBoundingClientRect();
          const targetScrollTop =
            modalBody.scrollTop +
            buttonRect.top -
            bodyRect.top -
            Math.max(0, (bodyRect.height - buttonRect.height) / 2);
          modalBody.scrollTo({
            top: Math.max(0, targetScrollTop),
            behavior: "smooth",
          });
          await new Promise((resolve) =>
            window.setTimeout(
              resolve,
              GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCROLL_WAIT_MS
            )
          );
        }
        if (!modal.isConnected || !(manualSyncButton instanceof HTMLElement)) {
          return;
        }
        const attentionToken = String(Date.now());
        const isCurrentAttention = () =>
          manualSyncButton.dataset.s1pAttentionToken === attentionToken;
        const clearAttention = () => {
          if (!isCurrentAttention()) {
            return;
          }
          delete manualSyncButton.dataset.s1pAttentionToken;
          manualSyncButton.classList.remove(
            "s1p-manual-sync-attention",
            "is-playing"
          );
        };
        manualSyncButton.dataset.s1pAttentionToken = attentionToken;
        manualSyncButton.classList.remove("is-playing");
        manualSyncButton.classList.add("s1p-manual-sync-attention");
        // 强制重排，保证重复触发时两段动画都从头开始
        void manualSyncButton.offsetWidth;
        manualSyncButton.classList.add("is-playing");
        // prefers-reduced-motion 下 animation 被关闭，靠计时器兜底清理静态描边
        window.setTimeout(
          clearAttention,
          GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCALE_DELAY_MS +
            GIST_MIRROR_MANUAL_SYNC_ATTENTION_SCALE_MS +
            120
        );
      };

      const renderGistMirrorStatus = (status, options = {}) => {
        if (!gistMirrorStatus) {
          return;
        }
        if (options.supported === false) {
          gistMirrorStatus.textContent =
            "NAS Hub 未提供 Gist 镜像接口（请更新 NAS 上的 server.js）";
          gistMirrorStatus.style.color = "var(--s1p-red)";
          return;
        }
        if (!status) {
          gistMirrorStatus.textContent = "正在读取 NAS 镜像状态…";
          gistMirrorStatus.style.color = "";
          return;
        }
        if (status.configured !== true) {
          gistMirrorStatus.textContent =
            "NAS 未配置 Gist 凭证（HUB_GIST_MIRROR_GIST_ID / HUB_GIST_MIRROR_TOKEN）";
          gistMirrorStatus.style.color = "var(--s1p-red)";
          return;
        }
        if (!status.lastAt) {
          gistMirrorStatus.textContent = "NAS 尚未执行过 Gist 镜像。";
          gistMirrorStatus.style.color = "";
          return;
        }
        const timeText = new Date(status.lastAt).toLocaleString("zh-CN", {
          hour12: false,
        });
        gistMirrorStatus.textContent = `NAS 上次镜像：${timeText} · ${
          status.lastMessage || status.lastStatus || ""
        }`;
        gistMirrorStatus.style.color =
          status.lastStatus === "success" || status.lastStatus === "no_change"
            ? "var(--s1p-success-text)"
            : status.lastStatus === "conflict" || status.lastStatus === "failure"
              ? "var(--s1p-red)"
              : "";
      };

      const applyGistMirrorStatusToControls = (status) => {
        if (gistMirrorEnabledToggle) {
          gistMirrorEnabledToggle.checked = status?.enabled === true;
        }
        setGistMirrorScheduleValue(
          GIST_MIRROR_SCHEDULES.includes(status?.schedule)
            ? status.schedule
            : "hourly"
        );
        setGistMirrorDailyTime(status?.dailyTime || "04:00");
      };

      const refreshGistMirrorPanel = async () => {
        if (!gistMirrorStatus) {
          return;
        }
        if (!isLanSyncTransportActive()) {
          setGistMirrorControlsDisabled(true);
          renderGistMirrorStatus(null, { supported: null });
          gistMirrorStatus.textContent = "局域网同步未启用，NAS 镜像不可用。";
          gistMirrorStatus.style.color = "";
          return;
        }
        renderGistMirrorStatus(null);
        setGistMirrorControlsDisabled(true);
        try {
          const { supported, status } = await s1pFetchGistMirrorStatus();
          if (!supported) {
            renderGistMirrorStatus(null, { supported: false });
            return;
          }
          applyGistMirrorStatusToControls(status);
          renderGistMirrorStatus(status);
          setGistMirrorControlsDisabled(status?.configured !== true);
          updateGistMirrorDailyTimeVisibility();
          if (status?.lastStatus === "conflict") {
            const manualSyncInfo = GM_getValue(
              "s1p_last_manual_sync_info",
              {}
            );
            const manualPushAt =
              manualSyncInfo &&
              typeof manualSyncInfo === "object" &&
              manualSyncInfo.action === "push"
                ? Number(manualSyncInfo.timestamp) || 0
                : 0;
            if (manualPushAt > (Number(status.lastAt) || 0)) {
              void runGistMirrorAfterManualSyncPush(manualPushAt);
            }
          }
        } catch (error) {
          setGistMirrorControlsDisabled(true);
          renderGistMirrorStatus(null, { supported: false });
          gistMirrorStatus.textContent = `读取 NAS 镜像状态失败：${
            error?.message || "网络错误"
          }`;
          gistMirrorStatus.style.color = "var(--s1p-red)";
        }
      };

      const saveGistMirrorConfigFromControls = async () => {
        if (!gistMirrorSaveBtn || gistMirrorSaveBtn.disabled) {
          return;
        }
        const timeValidation = validateGistMirrorTimeInputs();
        if (!timeValidation.ok) {
          showSettingsMessage(timeValidation.message, false);
          return;
        }
        gistMirrorDailyTimeValue = timeValidation.value;
        renderGistMirrorDailyTimeInputs();
        const originalText = gistMirrorSaveBtn.textContent;
        gistMirrorSaveBtn.dataset.s1pBusy = "true";
        gistMirrorSaveBtn.disabled = true;
        gistMirrorSaveBtn.textContent = "保存中…";
        try {
          const status = await s1pSaveGistMirrorConfig({
            enabled: gistMirrorEnabledToggle?.checked === true,
            schedule: getGistMirrorScheduleValue(),
            dailyTime: gistMirrorDailyTimeValue,
          });
          applyGistMirrorStatusToControls(status);
          renderGistMirrorStatus(status);
          showSettingsMessage("NAS Gist 镜像设置已保存。", true);
        } catch (error) {
          showSettingsMessage(
            `保存 NAS 镜像设置失败：${error?.message || "网络错误"}`,
            false
          );
        } finally {
          gistMirrorSaveBtn.dataset.s1pBusy = "false";
          gistMirrorSaveBtn.disabled = false;
          gistMirrorSaveBtn.textContent = originalText;
        }
      };

      const runGistMirrorOnHubFromControls = async () => {
        if (!gistMirrorNowBtn || gistMirrorNowBtn.disabled) {
          return;
        }
        const originalText = gistMirrorNowBtn.textContent;
        gistMirrorNowBtn.dataset.s1pBusy = "true";
        gistMirrorNowBtn.disabled = true;
        gistMirrorNowBtn.textContent = "镜像中…";
        try {
          const status = await s1pRunGistMirrorOnHub();
          if (status) {
            applyGistMirrorStatusToControls(status);
            renderGistMirrorStatus(status);
          }
          // 等镜像结果提示（成功 / 失败 / 冲突）真正消失后，再滚动并播放
          // “手动同步”按钮的提示动画，避免动画被 toast 遮住。
          const needsManualSyncAttention = status?.lastStatus === "conflict";
          showSettingsMessage(
            `NAS 镜像完成：${
              status?.lastMessage || status?.lastStatus || "已执行"
            }`,
            status?.lastStatus !== "failure" && status?.lastStatus !== "conflict",
            needsManualSyncAttention
              ? {
                  onDismiss: ({ reason }) => {
                    if (reason === "replaced" || !modal.isConnected) {
                      return;
                    }
                    void playGistMirrorManualSyncAttention(status);
                  },
                }
              : undefined
          );
        } catch (error) {
          showSettingsMessage(
            `NAS 镜像失败：${error?.message || "网络错误"}`,
            false
          );
        } finally {
          gistMirrorNowBtn.dataset.s1pBusy = "false";
          gistMirrorNowBtn.disabled = false;
          gistMirrorNowBtn.textContent = originalText;
        }
      };

      const GIST_MIRROR_AUTO_RUN_AFTER_PUSH_KEY =
        "s1p_gist_mirror_auto_run_after_push_ts";
      // 手动同步“向云端推送”成功后，Gist 已更新，但 NAS 镜像状态仍是上一轮
      // 的结果。这里自动补跑一次 NAS 镜像并刷新面板，避免提示停在旧冲突上。
      const runGistMirrorAfterManualSyncPush = async (manualSyncStartedAt) => {
        if (!gistMirrorStatus || !isLanSyncTransportActive()) {
          return;
        }
        const manualSyncInfo = GM_getValue("s1p_last_manual_sync_info", {});
        if (
          !manualSyncInfo ||
          typeof manualSyncInfo !== "object" ||
          manualSyncInfo.action !== "push"
        ) {
          return;
        }
        const infoTimestamp = Number(manualSyncInfo.timestamp) || 0;
        if (
          infoTimestamp <= 0 ||
          infoTimestamp < (Number(manualSyncStartedAt) || 0)
        ) {
          return;
        }
        const lastAutoRunAt =
          Number(GM_getValue(GIST_MIRROR_AUTO_RUN_AFTER_PUSH_KEY, 0)) || 0;
        if (infoTimestamp <= lastAutoRunAt) {
          return;
        }
        try {
          const status = await s1pRunGistMirrorOnHub();
          if (!status) {
            return;
          }
          applyGistMirrorStatusToControls(status);
          renderGistMirrorStatus(status);
          // 成功补跑后才记录时间戳；失败时下次打开设置页仍可重试
          GM_setValue(GIST_MIRROR_AUTO_RUN_AFTER_PUSH_KEY, infoTimestamp);
        } catch (_) {
          // 手动同步本身已成功，镜像刷新失败不打断用户，等下次打开/定时镜像
        }
      };

      const normalizeLanSyncUrlForSave = (value) =>
        String(value || "")
          .trim()
          .replace(/\/+$/, "");

      const projectLanSyncSettings = (settingsSnapshot) => {
        const source =
          settingsSnapshot && typeof settingsSnapshot === "object"
            ? settingsSnapshot
            : {};
        return {
          enabled: source.syncLanEnabled === true,
          url: normalizeLanSyncUrlForSave(source.syncLanUrl),
          token: String(source.syncLanToken || "").trim(),
        };
      };

      const validateLanSyncSettingsForSave = (settingsSnapshot) => {
        if (!settingsSnapshot || settingsSnapshot.syncLanEnabled !== true) {
          setLanSyncInputError(lanSyncUrlInput, false);
          setLanSyncInputError(lanSyncTokenInput, false);
          return true;
        }
        const normalizedUrl = normalizeLanSyncUrlForSave(
          settingsSnapshot.syncLanUrl
        );
        const normalizedToken = String(settingsSnapshot.syncLanToken || "").trim();
        if (!/^https?:\/\//i.test(normalizedUrl)) {
          setLanSyncInputError(lanSyncUrlInput, true);
          setLanSyncInputError(lanSyncTokenInput, false);
          lanSyncUrlInput?.focus({ preventScroll: false });
          showSettingsMessage(
            "开启局域网同步时，请填写以 http:// 或 https:// 开头的 Hub 地址。",
            false
          );
          return false;
        }
        if (!normalizedToken) {
          setLanSyncInputError(lanSyncUrlInput, false);
          setLanSyncInputError(lanSyncTokenInput, true);
          lanSyncTokenInput?.focus({ preventScroll: false });
          showSettingsMessage(
            "开启局域网同步时，请填写 Hub 令牌（HUB_TOKEN）。",
            false
          );
          return false;
        }
        setLanSyncInputError(lanSyncUrlInput, false);
        setLanSyncInputError(lanSyncTokenInput, false);
        return true;
      };

      const parseLanTestResponseJson = (response) => {
        const text = String(response?.responseText || "");
        if (!text.trim()) {
          return null;
        }
        try {
          return JSON.parse(text);
        } catch (_) {
          return null;
        }
      };

      const describeLanTestRequestError = (error) =>
        String(error?.message || "").trim() || "网络请求失败。";

      const testLanSyncConnection = async () => {
        if (!lanSyncTestBtn || lanSyncTestBtn.disabled) {
          return;
        }
        const baseUrl = normalizeLanSyncUrlForSave(lanSyncUrlInput?.value);
        const token = String(lanSyncTokenInput?.value || "").trim();
        setLanSyncInputError(lanSyncUrlInput, false);
        setLanSyncInputError(lanSyncTokenInput, false);
        if (!/^https?:\/\//i.test(baseUrl)) {
          setLanSyncInputError(lanSyncUrlInput, true);
          lanSyncUrlInput?.focus({ preventScroll: false });
          setLanSyncStatus(
            "连接失败：Hub 地址必须以 http:// 或 https:// 开头",
            "error"
          );
          return;
        }
        if (!token) {
          setLanSyncInputError(lanSyncTokenInput, true);
          lanSyncTokenInput?.focus({ preventScroll: false });
          setLanSyncStatus("连接失败：请先填写 Hub 令牌（HUB_TOKEN）", "error");
          return;
        }

        const originalText = lanSyncTestBtn.textContent;
        lanSyncTestBtn.dataset.s1pBusy = "true";
        lanSyncTestBtn.disabled = true;
        lanSyncTestBtn.textContent = "测试中…";
        setLanSyncStatus("正在测试连接…");
        try {
          let healthResponse;
          try {
            healthResponse = await gmRequestWithTimeout({
              method: "GET",
              url: `${baseUrl}/health`,
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
              },
              timeout: LAN_TEST_CONNECTION_TIMEOUT_MS,
            });
          } catch (error) {
            setLanSyncStatus(
              `连接失败：${describeLanTestRequestError(error)}`,
              "error"
            );
            return;
          }
          if (healthResponse?.status === 401) {
            setLanSyncStatus("令牌无效，请检查 HUB_TOKEN", "error");
            return;
          }
          if (healthResponse?.status !== 200) {
            setLanSyncStatus(
              `连接失败：Hub /health 返回 HTTP ${healthResponse?.status ?? 0}`,
              "error"
            );
            return;
          }
          const healthJson = parseLanTestResponseJson(healthResponse);
          if (!healthJson || typeof healthJson !== "object") {
            setLanSyncStatus(
              "连接失败：Hub /health 返回内容不是有效 JSON",
              "error"
            );
            return;
          }

          let snapshotResponse;
          try {
            snapshotResponse = await gmRequestWithTimeout({
              method: "GET",
              url: `${baseUrl}/snapshot`,
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
              },
              timeout: LAN_TEST_CONNECTION_TIMEOUT_MS,
            });
          } catch (error) {
            setLanSyncStatus(
              `连接失败：${describeLanTestRequestError(error)}`,
              "error"
            );
            return;
          }
          if (snapshotResponse?.status === 401) {
            setLanSyncStatus("令牌无效，请检查 HUB_TOKEN", "error");
            return;
          }
          if (snapshotResponse?.status !== 200) {
            setLanSyncStatus(
              `连接失败：Hub /snapshot 返回 HTTP ${snapshotResponse?.status ?? 0}`,
              "error"
            );
            return;
          }
          const snapshotJson = parseLanTestResponseJson(snapshotResponse);
          if (!snapshotJson || typeof snapshotJson !== "object") {
            setLanSyncStatus(
              "连接失败：Hub /snapshot 返回内容不是有效 JSON",
              "error"
            );
            return;
          }
          const parsedVersion = Number.parseInt(healthJson.version, 10);
          const hubVersion =
            Number.isFinite(parsedVersion) && parsedVersion >= 0
              ? parsedVersion
              : 0;
          const snapshotText = String(snapshotResponse.responseText || "");
          const snapshotBytes =
            typeof TextEncoder === "function"
              ? new TextEncoder().encode(snapshotText).length
              : snapshotText.length;
          const snapshotSizeKb = Math.max(
            0,
            Math.round((snapshotBytes / 1024) * 10) / 10
          );
          setLanSyncStatus(
            `连接成功：Hub 版本 v${hubVersion}，快照大小约 ${snapshotSizeKb} KB`,
            "success"
          );
        } finally {
          delete lanSyncTestBtn.dataset.s1pBusy;
          lanSyncTestBtn.textContent = originalText;
          updateRemoteSyncInputsState();
        }
      };

      const updateForcePullState = () => {
        const isEnabled =
          remoteToggle.checked === true && dailySyncToggle.checked === true;
        if (isEnabled) {
          forcePullWrapper.style.opacity = "1";
          forcePullWrapper.style.pointerEvents = "auto";
          forcePullToggle.disabled = false;
        } else {
          forcePullWrapper.style.opacity = "0.5";
          forcePullWrapper.style.pointerEvents = "none";
          forcePullToggle.disabled = true;
        }
      };

      const updateAutoSyncIndicatorToggleState = () => {
        const isEnabled = remoteToggle.checked === true;
        if (autoSyncIndicatorSubGroup) {
          autoSyncIndicatorSubGroup.classList.toggle("is-disabled", !isEnabled);
        }
        autoSyncIndicatorToggle.disabled = !isEnabled;
      };

      const updateTitleSyncStatusToggleState = () => {
        const isEnabled = remoteToggle.checked === true;
        if (titleSyncStatusSubGroup) {
          titleSyncStatusSubGroup.classList.toggle("is-disabled", !isEnabled);
        }
        titleSyncStatusToggle.disabled = !isEnabled;
      };

      const isSyncDeviceIdRequiredForAutoUpload = (settingsSnapshot = null) => {
        if (settingsSnapshot && typeof settingsSnapshot === "object") {
          return (
            settingsSnapshot.syncRemoteEnabled === true &&
            settingsSnapshot.syncAutoEnabled === true
          );
        }
        return remoteToggle.checked === true && autoSyncToggle.checked === true;
      };

      const clearSyncDeviceIdInputError = () => {
        syncDeviceIdInput.classList.remove("s1p-input-error");
        syncDeviceIdInput.removeAttribute("aria-invalid");
      };

      const SYNC_DEVICE_ID_REQUIRED_MESSAGE =
        "开启自动推送前，请先填写同步设备 ID。";

      const markSyncDeviceIdInputError = ({
        focusInput = false,
        scrollBlock = "nearest",
      } = {}) => {
        syncDeviceIdInput.classList.add("s1p-input-error");
        syncDeviceIdInput.setAttribute("aria-invalid", "true");
        syncDeviceIdInput.scrollIntoView({
          block: scrollBlock,
          behavior: "smooth",
        });
        if (focusInput) {
          syncDeviceIdInput.focus({ preventScroll: true });
        }
      };

      const disableAutoSyncToggleAfterDeviceIdPrompt = () => {
        if (!modal.isConnected || syncDeviceIdInput.value.trim()) {
          return;
        }
        if (autoSyncToggle.checked) {
          autoSyncToggle.checked = false;
        }
        updateAutoSyncIndicatorToggleState();
        updateSyncDeviceIdRequirementState();
        refreshSyncSettingsDirtyStateFromModal();
      };

      const updateSyncDeviceIdRequirementState = () => {
        const isRequired = isSyncDeviceIdRequiredForAutoUpload();
        syncDeviceIdInput.required = isRequired;
        syncDeviceIdInput.setAttribute(
          "aria-required",
          isRequired ? "true" : "false"
        );
        if (!isRequired || syncDeviceIdInput.value.trim()) {
          clearSyncDeviceIdInputError();
        }
      };

      const notifySyncDeviceIdRequiredIfNeeded = (options = {}) => {
        updateSyncDeviceIdRequirementState();
        if (
          !isSyncDeviceIdRequiredForAutoUpload() ||
          syncDeviceIdInput.value.trim()
        ) {
          return false;
        }

        markSyncDeviceIdInputError(options);
        showSettingsMessage(SYNC_DEVICE_ID_REQUIRED_MESSAGE, false, {
          onDismiss: disableAutoSyncToggleAfterDeviceIdPrompt,
        });
        return true;
      };

      const validateSyncDeviceIdRequirement = (settingsSnapshot = null) => {
        if (!isSyncDeviceIdRequiredForAutoUpload(settingsSnapshot)) {
          clearSyncDeviceIdInputError();
          return true;
        }
        const normalizedDeviceId =
          settingsSnapshot?.syncDeviceId || syncDeviceIdInput.value.trim();
        if (normalizedDeviceId) {
          clearSyncDeviceIdInputError();
          return true;
        }

        markSyncDeviceIdInputError({ focusInput: true, scrollBlock: "center" });
        showSettingsMessage(SYNC_DEVICE_ID_REQUIRED_MESSAGE, false);
        return false;
      };

      const updateVisibleRemotePollingToggleState = () => {
        const isForegroundMode = getSyncAutoCheckModeControlValue() === "foreground";
        const isEnabled =
          remoteToggle.checked === true &&
          isForegroundMode;
        if (visibleRemotePollingSubGroup) {
          visibleRemotePollingSubGroup.classList.toggle(
            "s1p-hidden",
            !isForegroundMode
          );
          visibleRemotePollingSubGroup.classList.toggle("is-disabled", !isEnabled);
        }
        if (visibleRemotePollingToggle) {
          visibleRemotePollingToggle.disabled = !isEnabled;
        }
      };

      dailySyncToggle.addEventListener("change", updateForcePullState);
      remoteToggle.addEventListener("change", updateForcePullState);
      remoteToggle.addEventListener("change", updateAutoSyncIndicatorToggleState);
      remoteToggle.addEventListener("change", updateTitleSyncStatusToggleState);
      remoteToggle.addEventListener("change", updateVisibleRemotePollingToggleState);
      remoteToggle.addEventListener("change", updateSyncDeviceIdRequirementState);
      autoSyncToggle.addEventListener("change", updateAutoSyncIndicatorToggleState);
      autoSyncToggle.addEventListener("change", () => {
        notifySyncDeviceIdRequiredIfNeeded({ focusInput: true });
      });
      if (syncAutoCheckModeHelpBtn) {
        setTemplateTooltip(
          syncAutoCheckModeHelpBtn,
          SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT,
          SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG
        );
      }
      if (syncAutoCheckModeControl) {
        moveSegmentedControlSlider(syncAutoCheckModeControl, true);
        syncAutoCheckModeControl.addEventListener("click", (event) => {
          if (syncAutoCheckModeControl.classList.contains("is-disabled")) {
            return;
          }
          const option = event.target.closest(".s1p-segmented-control-option");
          if (!option || option.classList.contains("active")) {
            return;
          }
          setSyncAutoCheckModeControlValue(option.dataset.value);
          updateVisibleRemotePollingToggleState();
          markSyncSettingsDirty();
        });
      }

      const settings = getSettings();

      const versionFooter = modal.querySelector(".s1p-modal-footer");
      if (versionFooter) {
        let debugHoverTimer = null;
        let debugHoverDot = null;
        const dismissDebugHoverDot = () => {
          if (debugHoverTimer) {
            clearTimeout(debugHoverTimer);
            debugHoverTimer = null;
          }
          if (debugHoverDot) {
            debugHoverDot.remove();
            debugHoverDot = null;
          }
        };
        // 原有的悬停入口：两套构建都保留——悬停页脚 5 秒出现小圆点，再点击页脚打开。
        versionFooter.addEventListener("mouseenter", () => {
          if (debugHoverTimer) clearTimeout(debugHoverTimer);
          debugHoverTimer = setTimeout(() => {
            debugHoverDot = document.createElement("span");
            debugHoverDot.className = "s1p-debug-console-dot";
            versionFooter.appendChild(debugHoverDot);
            debugHoverTimer = null;
          }, VERSION_HOVER_REVEAL_MS);
        });
        versionFooter.addEventListener("mouseleave", () => {
          dismissDebugHoverDot();
        });
        versionFooter.addEventListener("click", (event) => {
          // 本地开发版额外提供版本号左侧的隐藏命中区，一次点击直接打开。
          const quickEntry = S1P_DEBUG_ENTRY_QUICK_ACCESS
            ? event.target.closest("[data-s1p-debug-entry='panel']")
            : null;
          if (quickEntry) {
            event.preventDefault();
            event.stopPropagation();
            dismissDebugHoverDot();
            toggleDebugUnifiedPanel();
            return;
          }
          if (debugHoverDot && debugHoverDot.isConnected) {
            debugHoverDot.remove();
            debugHoverDot = null;
            toggleDebugUnifiedPanel();
          }
        });
      }

      remoteToggle.addEventListener("change", () => {
        updateRemoteSyncInputsState();
        updateForcePullState();
        updateAutoSyncIndicatorToggleState();
        updateTitleSyncStatusToggleState();
        updateVisibleRemotePollingToggleState();
        notifySyncDeviceIdRequiredIfNeeded({ focusInput: true });
      });
      const bindDirtyListenerForTextInput = (inputControl) => {
        inputControl.addEventListener("input", markSyncSettingsDirty);
        inputControl.addEventListener("change", markSyncSettingsDirty);
      };
      [
        remoteToggle,
        dailySyncToggle,
        autoSyncToggle,
        autoSyncIndicatorToggle,
        titleSyncStatusToggle,
        visibleRemotePollingToggle,
        forcePullToggle,
        bookmarkFullContentToggle,
        lanSyncEnabledToggle,
      ].forEach((toggleControl) =>
        toggleControl?.addEventListener("change", markSyncSettingsDirty)
      );
      bindDirtyListenerForTextInput(remoteGistIdInput);
      bindDirtyListenerForTextInput(remotePatInput);
      bindDirtyListenerForTextInput(syncDeviceIdInput);
      bindDirtyListenerForTextInput(lanSyncUrlInput);
      bindDirtyListenerForTextInput(lanSyncTokenInput);
      syncDeviceIdInput.addEventListener("input", updateSyncDeviceIdRequirementState);
      if (lanSyncTestBtn) {
        lanSyncTestBtn.addEventListener("click", () => {
          void testLanSyncConnection();
        });
      }
      modal
        .querySelectorAll("[data-s1p-sync-section-toggle]")
        .forEach((sectionToggleButton) => {
          sectionToggleButton.addEventListener("click", () => {
            const sectionName =
              sectionToggleButton.getAttribute("data-s1p-sync-section-toggle");
            const expanded =
              sectionToggleButton.getAttribute("aria-expanded") === "true";
            setSyncSettingsSectionExpanded(sectionName, !expanded);
          });
        });
      if (lanSyncEnabledToggle) {
        lanSyncEnabledToggle.addEventListener("change", () => {
          updateLanSyncSectionInputsState();
          // 总开关现在位于折叠体内：只在开启时自动展开；关闭时保持展开，
          // 否则刚切换完开关就会连同开关一起消失。
          if (lanSyncEnabledToggle.checked === true) {
            setSyncSettingsSectionExpanded("lan", true);
          }
          void refreshGistMirrorPanel();
        });
      }
      if (gistMirrorScheduleControl) {
        moveSegmentedControlSlider(gistMirrorScheduleControl, true);
        gistMirrorScheduleControl.addEventListener("click", (event) => {
          if (gistMirrorScheduleControl.classList.contains("is-disabled")) {
            return;
          }
          const option = event.target.closest(".s1p-segmented-control-option");
          if (!option || option.classList.contains("active")) {
            return;
          }
          setGistMirrorScheduleValue(option.dataset.value);
        });
      }
      [
        [gistMirrorHourInput, 23],
        [gistMirrorMinuteInput, 59],
      ].forEach(([timeInput, max]) => {
        if (!timeInput) {
          return;
        }
        timeInput.addEventListener("input", () => {
          sanitizeGistMirrorTimePartInput(timeInput, max);
        });
        timeInput.addEventListener("blur", () => {
          finalizeGistMirrorTimePartInput(timeInput, max);
          readGistMirrorTimeValueFromInputs();
          renderGistMirrorDailyTimeInputs();
        });
        timeInput.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            timeInput.blur();
          }
        });
      });
      if (gistMirrorSaveBtn) {
        gistMirrorSaveBtn.addEventListener("click", () => {
          void saveGistMirrorConfigFromControls();
        });
      }
      if (gistMirrorNowBtn) {
        gistMirrorNowBtn.addEventListener("click", () => {
          void runGistMirrorOnHubFromControls();
        });
      }

      // [新增] Token 过期提醒逻辑
      let pendingTokenExpiryDate = normalizeS1pSyncTokenExpiryDate(
        settings.syncTokenExpiryDate
      );
      const applyPendingTokenExpiryDate = (value, { markDirty = true } = {}) => {
        const normalizedTimestamp = normalizeS1pSyncTokenExpiryDate(value);
        if (normalizedTimestamp === null) {
          return false;
        }
        if (!Object.is(pendingTokenExpiryDate, normalizedTimestamp)) {
          pendingTokenExpiryDate = normalizedTimestamp;
          if (markDirty) {
            markSyncSettingsDirty();
          }
        }
        return true;
      };
      const markSyncSettingsDirtyAndRefreshTokenExpiryInfo = () => {
        markSyncSettingsDirty();
        updateTokenExpiryInfo();
      };
      const updateTokenExpiryInfo = () => {
        const infoContainer = modal.querySelector("#s1p-token-expiry-info-container");
        const expiryTimestamp = pendingTokenExpiryDate;

        infoContainer.textContent = "";
        if (
          tokenExpiryToggle.checked &&
          expiryTimestamp !== null
        ) {
          const date = new Date(expiryTimestamp);
          const dateStr = date.toLocaleDateString("zh-CN");
          const daysLeft = getS1pTokenExpiryDaysLeft(expiryTimestamp);
          const color = daysLeft <= 3 ? "var(--s1p-red)" : "var(--s1p-success-text)";

          infoContainer.appendChild(document.createTextNode("过期时间："));
          const dateEl = document.createElement("span");
          dateEl.style.fontWeight = "bold";
          dateEl.style.color = color;
          dateEl.textContent = dateStr;
          infoContainer.appendChild(dateEl);
          infoContainer.appendChild(
            document.createTextNode(`（剩余 ${daysLeft} 天）`)
          );

          const editBtn = document.createElement("button");
          editBtn.id = "s1p-edit-token-expiry";
          editBtn.className = "s1p-btn";
          editBtn.style.marginLeft = "8px";
          editBtn.style.padding = "2px 8px";
          editBtn.style.fontSize = "12px";
          editBtn.style.height = "auto";
          editBtn.textContent = "修改";
          infoContainer.appendChild(editBtn);

          editBtn.addEventListener("click", () => {
            openTokenExpiryConfigModal((ts) => {
              if (!applyPendingTokenExpiryDate(ts)) {
                return;
              }
              tokenExpiryToggle.checked = true;
              updateTokenExpiryInfo();
            });
          });
        }
      };

      const applySyncSettingsToModal = (settingsSnapshot) => {
        const projection =
          s1pSettingsSemantics.projectSyncModal(settingsSnapshot);
        remoteToggle.checked = projection.remoteEnabled;
        dailySyncToggle.checked = projection.dailyFirstLoad;
        setSyncAutoCheckModeControlValue(
          projection.autoCheckMode,
          { skipAnimation: true }
        );
        autoSyncToggle.checked = projection.autoEnabled;
        autoSyncIndicatorToggle.checked = projection.showAutoSyncIndicator;
        titleSyncStatusToggle.checked = projection.showTitleSyncStatus;
        if (visibleRemotePollingToggle) {
          visibleRemotePollingToggle.checked =
            projection.visibleRemotePollingEnabled;
        }
        bookmarkFullContentToggle.checked = projection.bookmarkFullContent;
        syncDeviceIdInput.value = projection.deviceId;
        forcePullToggle.checked = projection.forcePullOnStartup;
        tokenExpiryToggle.checked = projection.tokenExpiryEnabled;
        pendingTokenExpiryDate = projection.tokenExpiryDate;
        remoteGistIdInput.value = projection.remoteGistId;
        remotePatInput.value = projection.remotePat;
        const lanProjection = projectLanSyncSettings(settingsSnapshot);
        lanSyncEnabledToggle.checked = lanProjection.enabled;
        lanSyncUrlInput.value = lanProjection.url;
        lanSyncTokenInput.value = lanProjection.token;
        setLanSyncStatus("");
        setSyncSettingsSectionExpanded("github", true);
        setSyncSettingsSectionExpanded("lan", isLanSyncSectionEnabled());
        void refreshGistMirrorPanel();

        updateRemoteSyncInputsState();
        updateForcePullState();
        updateAutoSyncIndicatorToggleState();
        updateTitleSyncStatusToggleState();
        updateVisibleRemotePollingToggleState();
        updateSyncDeviceIdRequirementState();
        updateTokenExpiryInfo();
      };
      const buildSyncSettingsFromModal = () =>
        Object.freeze({
          ...s1pSettingsSemantics.buildSyncSettingsPatch({
            remoteEnabled: remoteToggle.checked,
            dailyFirstLoad: dailySyncToggle.checked,
            autoCheckMode: getSyncAutoCheckModeControlValue(),
            autoEnabled: autoSyncToggle.checked,
            visibleRemotePollingEnabled:
              visibleRemotePollingToggle?.checked === true,
            showAutoSyncIndicator: autoSyncIndicatorToggle.checked,
            showTitleSyncStatus: titleSyncStatusToggle.checked,
            forcePullOnStartup: forcePullToggle.checked,
            bookmarkFullContent: bookmarkFullContentToggle.checked,
            deviceId: syncDeviceIdInput.value,
            remoteGistId: remoteGistIdInput.value,
            remotePat: remotePatInput.value,
            tokenExpiryEnabled: tokenExpiryToggle.checked,
            tokenExpiryDate: pendingTokenExpiryDate,
          }),
          syncLanEnabled: lanSyncEnabledToggle?.checked === true,
          syncLanUrl: normalizeLanSyncUrlForSave(lanSyncUrlInput?.value),
          syncLanToken: String(lanSyncTokenInput?.value || "").trim(),
        });
      const refreshSyncSettingsDirtyStateFromModal = () => {
        const currentSettings = getSettings();
        const modalSettings = buildSyncSettingsFromModal();
        const isDirty = Object.entries(modalSettings).some(([key, value]) =>
          hasComparableValueChanged(currentSettings[key], value)
        );
        setSettingsModalDirtyState(
          SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS,
          isDirty
        );
      };

      applySyncSettingsToModal(settings);
      tokenExpiryToggle.addEventListener("change", (e) => {
        const isChecked = e.target.checked === true;

        if (isChecked) {
          if (pendingTokenExpiryDate === null) {
            openTokenExpiryConfigModal((ts) => {
              if (!applyPendingTokenExpiryDate(ts)) {
                e.target.checked = false;
                updateTokenExpiryInfo();
                return;
              }
              e.target.checked = true;
              updateTokenExpiryInfo();
            }, () => {
              e.target.checked = false;
              updateTokenExpiryInfo();
            });
          } else {
            markSyncSettingsDirtyAndRefreshTokenExpiryInfo();
          }
        } else {
          markSyncSettingsDirtyAndRefreshTokenExpiryInfo();
        }
      });
      const refreshSyncTabControlsFromSettings = () => {
        applySyncSettingsToModal(getSettings());
      };

      const renderTagsTab = (options = {}) => {
        markSettingsTabRendered("tags");
        clearSettingsModalSearchTimer("tags");
        const editingUserId = options.editingUserId;
        const settings = getSettings();
        const isEnabled = settings.enableUserTagging;

        const toggleHTML = buildPrimaryFeatureToggleHtml({
          id: "s1p-enableUserTagging",
          featureKey: "enableUserTagging",
          label: "启用用户标记功能",
          checked: isEnabled,
        });
        const userTags = getUserTags();
        const tagItems = Object.entries(userTags).sort(
          ([, a], [, b]) => (b.timestamp || 0) - (a.timestamp || 0)
        );
        const hasUserTags = tagItems.length > 0;
        if (!hasUserTags) {
          resetSettingsModalSearchState("tags");
        }
        const searchQuery = getSettingsModalSearchQuery("tags");
        const searchKeywords = getSettingsModalSearchKeywords(searchQuery);
        const hasSearchQuery = searchKeywords.length > 0;
        const filteredTagItems = filterSettingsModalTagItems(
          tagItems,
          searchKeywords
        );
        const normalizedEditingUserId =
          editingUserId === undefined || editingUserId === null
            ? ""
            : String(editingUserId);
        if (normalizedEditingUserId) {
          const editingIndex = filteredTagItems.findIndex(
            ([id]) => String(id) === normalizedEditingUserId
          );
          if (editingIndex >= 0) {
            settingsModalListPageState.set(
              SETTINGS_MODAL_LIST_KEY.TAGS,
              Math.floor(editingIndex / SETTINGS_MODAL_LIST_PAGE_SIZE) + 1
            );
          }
        }
        const tagsPagination = paginateSettingsModalList(
          filteredTagItems,
          SETTINGS_MODAL_LIST_KEY.TAGS
        );
        const visibleTagItems = tagsPagination.visibleItems;
        const searchBoxHtml = hasUserTags
          ? buildSettingsModalListSearchHtml({
            inputId: "s1p-tags-search-input",
            clearButtonId: "s1p-tags-search-clear-btn",
            placeholder: "搜索用户名、标记内容...",
            query: searchQuery,
          })
          : "";
        tabs["tags"].innerHTML = `
                ${toggleHTML}
                <div class="s1p-feature-content ${isEnabled ? "expanded" : ""}">
                    <div>
	                        <div class="s1p-settings-group">
	                            <div class="s1p-settings-group-title">用户标记管理</div>
                            <p class="s1p-setting-desc s1p-setting-desc-top0-bottom16">
                                在此集中管理、编辑、导出或导入您为所有用户添加的标记。
                            </p>
                            <div class="s1p-local-sync-buttons">
                                <button id="s1p-export-tags-btn" class="s1p-btn">导出全部标记</button>
                                <button id="s1p-import-tags-btn" class="s1p-btn">导入标记</button>
                            </div>
                            <textarea id="s1p-tags-sync-textarea" class="s1p-input s1p-textarea s1p-sync-textarea" placeholder="在此粘贴导入数据或从此处复制导出数据..." autocomplete="off"></textarea>
                        </div>

                        ${searchBoxHtml}
		                        <div class="s1p-settings-group">
		                            ${buildListSummaryHtml(
                                  "s1p-tags-list-summary",
                                  hasSearchQuery
                                    ? filteredTagItems.length
                                    : tagItems.length,
                                  hasSearchQuery ? "条匹配标记" : "条用户标记"
                                )}
		                            <div id="s1p-tags-list-container"></div>
                                ${buildSettingsModalListPaginationHtml(
                                    SETTINGS_MODAL_LIST_KEY.TAGS,
                                    tagsPagination,
                                    hasSearchQuery ? "条匹配标记" : "条用户标记"
                                  )}
		                        </div>
		                    </div>
		                </div>
		            `;

        const listContainer = tabs["tags"].querySelector("#s1p-tags-list-container");
        if (listContainer) {
          if (tagItems.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "s1p-empty";
            emptyEl.textContent = "暂无用户标记";
            listContainer.appendChild(emptyEl);
          } else if (filteredTagItems.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "s1p-empty";
            emptyEl.textContent = "没有找到匹配的用户标记";
            listContainer.appendChild(emptyEl);
          } else {
            const listEl = document.createElement("div");
            listEl.className = "s1p-list";
            const colors = ["", "red", "orange", "yellow", "green", "blue", "purple"];
            const checkSvg = SVG_ICON_CHECK;

            visibleTagItems.forEach(([id, data]) => {
              const item = document.createElement("div");
              item.className = "s1p-item";
              item.dataset.userId = String(id ?? "");

              const itemInfo = document.createElement("div");
              itemInfo.className = "s1p-item-info";

              const title = document.createElement("div");
              title.className = "s1p-item-title";
              const displayName = String(data?.name || `用户 #${id}`);
              title.textContent = displayName;
              itemInfo.appendChild(title);

              const meta = document.createElement("div");
              meta.className = "s1p-item-meta";
              meta.appendChild(document.createTextNode("ID: "));

              const idSpan = document.createElement("span");
              idSpan.className = "s1p-item-meta-id";
              idSpan.textContent = String(id ?? "");
              meta.appendChild(idSpan);

              if (String(id) !== normalizedEditingUserId) {
                meta.appendChild(document.createTextNode(" \u00A0 标记于："));
                meta.appendChild(
                  document.createTextNode(formatDate(data?.timestamp || Date.now()))
                );
              }
              itemInfo.appendChild(meta);

              const actions = document.createElement("div");
              actions.className = "s1p-item-actions";

              if (String(id) === normalizedEditingUserId) {
                item.dataset.currentColor = String(data?.color || "");

                const editor = document.createElement("div");
                editor.className = "s1p-item-editor";

                const textarea = document.createElement("textarea");
                textarea.className = "s1p-input s1p-textarea s1p-tag-edit-area";
                textarea.autocomplete = "off";
                textarea.value = String(data?.tag || "");
                editor.appendChild(textarea);

                const colorPicker = document.createElement("div");
                colorPicker.className = "s1p-color-picker";
                colorPicker.style.marginTop = "8px";

                const colorLabel = document.createElement("span");
                colorLabel.className = "s1p-color-picker-label";
                colorLabel.textContent = "标记颜色：";
                colorPicker.appendChild(colorLabel);

                const colorOptions = document.createElement("div");
                colorOptions.className = "s1p-color-options";
                colors.forEach((color) => {
                  const option = document.createElement("span");
                  option.className = "s1p-color-option";
                  option.dataset.color = color;
                  if (color === (data?.color || "")) {
                    option.classList.add("selected");
                  }
                  setSanitizedIconHtml(option, checkSvg);
                  colorOptions.appendChild(option);
                });
                colorPicker.appendChild(colorOptions);
                editor.appendChild(colorPicker);
                itemInfo.appendChild(editor);

                const saveBtn = document.createElement("button");
                saveBtn.className = "s1p-btn s1p-primary";
                saveBtn.dataset.action = "save-tag-edit";
                saveBtn.dataset.userId = String(id ?? "");
                saveBtn.dataset.userName = displayName;
                saveBtn.textContent = "保存";
                actions.appendChild(saveBtn);

                const cancelBtn = document.createElement("button");
                cancelBtn.className = "s1p-btn";
                cancelBtn.dataset.action = "cancel-tag-edit";
                cancelBtn.textContent = "取消";
                actions.appendChild(cancelBtn);
              } else {
                const content = document.createElement("div");
                content.className = "s1p-item-content";

                if (data?.color) {
                  const colorDot = document.createElement("span");
                  colorDot.className = "s1p-color-option";
                  colorDot.dataset.color = String(data.color);
                  colorDot.style.width = "14px";
                  colorDot.style.height = "14px";
                  colorDot.style.display = "inline-block";
                  colorDot.style.verticalAlign = "middle";
                  colorDot.style.marginRight = "6px";
                  colorDot.style.pointerEvents = "none";
                  content.appendChild(colorDot);
                }
                content.appendChild(
                  document.createTextNode(`用户标记：${String(data?.tag || "")}`)
                );
                itemInfo.appendChild(content);

                const editBtn = document.createElement("button");
                editBtn.className = "s1p-btn";
                editBtn.dataset.action = "edit-tag-item";
                editBtn.dataset.userId = String(id ?? "");
                editBtn.textContent = "编辑";
                actions.appendChild(editBtn);

                const deleteBtn = document.createElement("button");
                deleteBtn.className = "s1p-btn s1p-danger";
                deleteBtn.dataset.action = "delete-tag-item";
                deleteBtn.dataset.userId = String(id ?? "");
                deleteBtn.dataset.userName = displayName;
                deleteBtn.textContent = "删除";
                actions.appendChild(deleteBtn);
              }

              item.appendChild(itemInfo);
              item.appendChild(actions);
              listEl.appendChild(item);
            });

            listContainer.appendChild(listEl);
          }
        }

        if (hasSearchQuery) {
          highlightSettingsModalSearchMatches(
            tabs["tags"],
            [
              "#s1p-tags-list-container .s1p-item-title",
              "#s1p-tags-list-container .s1p-item-content",
              "#s1p-tags-list-container .s1p-item-meta-id",
            ],
            searchKeywords
          );
        }
        if (hasUserTags) {
          bindSettingsModalListSearch({
            searchKey: "tags",
            tabKey: "tags",
            inputSelector: "#s1p-tags-search-input",
            clearButtonSelector: "#s1p-tags-search-clear-btn",
            listKeys: [SETTINGS_MODAL_LIST_KEY.TAGS],
            render: renderTagsTab,
          });
        }

        if (normalizedEditingUserId) {
          const textarea = tabs["tags"].querySelector(".s1p-tag-edit-area");
          if (textarea) {
            textarea.focus();
            textarea.selectionStart = textarea.selectionEnd =
              textarea.value.length;
          }
        }
      };
      const renderBookmarksTab = () => {
        markSettingsTabRendered("bookmarks");
        clearSettingsModalSearchTimer("bookmarks");
        const settings = getSettings();
        const isEnabled = settings.enableBookmarkReplies;

        const toggleHTML = buildPrimaryFeatureToggleHtml({
          id: "s1p-enableBookmarkReplies",
          featureKey: "enableBookmarkReplies",
          label: "启用回复收藏功能",
          checked: isEnabled,
        });
        const bookmarkedReplies = getBookmarkedReplies();
        const bookmarkItems = Object.values(bookmarkedReplies).sort(
          (a, b) => b.timestamp - a.timestamp
        );
        if (bookmarkItems.length === 0) {
          resetSettingsModalSearchState("bookmarks");
        }
        const normalizedSearchQuery = getSettingsModalSearchQuery("bookmarks");
        const bookmarkSearchKeywords = getSettingsModalSearchKeywords(
          normalizedSearchQuery
        );
        const hasSearchQuery = bookmarkSearchKeywords.length > 0;
        const filteredBookmarkItems = filterSettingsModalBookmarkItemsByKeywords(
          bookmarkItems,
          bookmarkSearchKeywords
        );
        const bookmarksPagination = paginateSettingsModalList(
          filteredBookmarkItems,
          SETTINGS_MODAL_LIST_KEY.BOOKMARKS
        );
        const visibleBookmarkItems = bookmarksPagination.visibleItems;
        const hasBookmarks = bookmarkItems.length > 0;
        const hasFilteredResults = filteredBookmarkItems.length > 0;
        const bookmarkSummaryCount = hasSearchQuery
          ? filteredBookmarkItems.length
          : bookmarkItems.length;
        const bookmarkSummaryLabel = hasSearchQuery
          ? "条匹配收藏"
          : "条收藏回复";
        const bookmarkHighlightRegex =
          buildSettingsModalSearchHighlightRegex(bookmarkSearchKeywords);
        tabs["bookmarks"].innerHTML = `
                ${toggleHTML}
                <div class="s1p-feature-content ${isEnabled ? "expanded" : ""}">
                    <div>
		                        ${hasBookmarks
  	          ? `
	                        <div class="s1p-settings-group s1p-settings-group-margin-bottom16">
	                            <div class="s1p-search-input-wrapper">
	                                <input type="text" id="s1p-bookmark-search-input" class="s1p-input" placeholder="搜索内容、作者、标题..." autocomplete="off" value="${escapeAttr(normalizedSearchQuery)}">
                                ${SVG_ICON_SEARCH}
                                <button id="s1p-bookmark-search-clear-btn" class="s1p-search-clear-btn s1p-has-tooltip${normalizedSearchQuery ? "" : " hidden"}" data-full-tag="清空搜索" aria-label="清空搜索">
                                    ${SVG_ICON_X_CIRCLE}
	                                </button>
	                            </div>
	                        </div>`
            : ""
          }
	                        <div class="s1p-settings-group">
			                            ${buildListSummaryHtml(
  		                                "s1p-bookmarks-list-summary",
  		                                bookmarkSummaryCount,
  		                                bookmarkSummaryLabel
  		                              )}
			                            <div id="s1p-bookmarks-list-container"></div>
			                            <div id="s1p-bookmarks-no-results" class="s1p-empty${hasSearchQuery && hasBookmarks && !hasFilteredResults ? "" : " s1p-hidden"}">没有找到匹配的收藏</div>
                                  ${buildSettingsModalListPaginationHtml(
                                      SETTINGS_MODAL_LIST_KEY.BOOKMARKS,
                                      bookmarksPagination,
                                      bookmarkSummaryLabel
                                    )}
			                        </div>
			                    </div>
			                </div>
            `;

        const bookmarksContainer = tabs["bookmarks"].querySelector(
          "#s1p-bookmarks-list-container"
        );
        if (bookmarksContainer) {
          if (!hasBookmarks) {
            const emptyEl = document.createElement("div");
            emptyEl.id = "s1p-bookmarks-empty-message";
            emptyEl.className = "s1p-empty";
            emptyEl.textContent = "暂无收藏的回复";
            bookmarksContainer.appendChild(emptyEl);
          } else if (hasFilteredResults) {
            const listEl = document.createElement("div");
            listEl.className = "s1p-list";
            listEl.id = "s1p-bookmarks-list";

            visibleBookmarkItems.forEach((item) => {
              const rawPostId = String(item?.postId ?? "");
              const postIdForUrl = encodeURIComponent(rawPostId);
              const threadIdForUrl = encodeURIComponent(String(item?.threadId ?? ""));
              const authorName = String(item?.authorName || `用户 #${item?.authorId ?? "?"}`);
              const threadTitle = String(item?.threadTitle || "");
              const bookmarkContent = resolveBookmarkContentFields(item);
              const hasLocalFullText = bookmarkContent.hasPostContent;
              const fullText = bookmarkContent.displayContent;
              const displayText = fullText || "无法获取内容";
              const canExpand = fullText.length > BOOKMARK_PANEL_PREVIEW_MAX_LENGTH;

              const rowEl = document.createElement("div");
              rowEl.className = "s1p-item";
              rowEl.dataset.postId = rawPostId;
              rowEl.style.position = "relative";

              const removeBtn = document.createElement("button");
              removeBtn.className = "s1p-btn s1p-danger";
              removeBtn.dataset.action = "remove-bookmark";
              removeBtn.dataset.postId = rawPostId;
              removeBtn.style.position = "absolute";
              removeBtn.style.top = "12px";
              removeBtn.style.right = "12px";
              removeBtn.style.padding = "4px 8px";
              removeBtn.textContent = "取消收藏";
              rowEl.appendChild(removeBtn);

              const infoEl = document.createElement("div");
              infoEl.className = "s1p-item-info";
              infoEl.style.width = "100%";
              infoEl.style.paddingRight = "100px";

              const contentEl = document.createElement("div");
              contentEl.className = "s1p-item-content";

              const previewEl = document.createElement("div");
              previewEl.className = "s1p-bookmark-preview";
              const previewTextSpan = document.createElement("span");
              previewTextSpan.textContent = canExpand
                ? `${fullText.substring(0, BOOKMARK_PANEL_PREVIEW_MAX_LENGTH)}... `
                : displayText;
              previewEl.appendChild(previewTextSpan);

              if (canExpand) {
                const showFullLink = document.createElement("a");
                showFullLink.href = "javascript:void(0);";
                showFullLink.className = "s1p-bookmark-toggle";
                showFullLink.dataset.action = "toggle-bookmark-content";
                showFullLink.textContent = hasLocalFullText ? "查看完整回复" : "展开查看更多";
                previewEl.appendChild(showFullLink);
              }
              contentEl.appendChild(previewEl);

              if (canExpand) {
                const fullEl = document.createElement("div");
                fullEl.className = "s1p-bookmark-full";
                fullEl.style.display = "none";

                const fullTextSpan = document.createElement("span");
                fullTextSpan.textContent = `${fullText} `;
                fullEl.appendChild(fullTextSpan);
                if (!hasLocalFullText) {
                  const previewOnlyHint = document.createElement("div");
                  previewOnlyHint.className = "s1p-bookmark-preview-only-hint";
                  previewOnlyHint.textContent = "该收藏仅保存了预览内容，完整正文可能已在早期同步中丢失。";
                  fullEl.appendChild(previewOnlyHint);
                }

                const collapseLink = document.createElement("a");
                collapseLink.href = "javascript:void(0);";
                collapseLink.className = "s1p-bookmark-toggle";
                collapseLink.dataset.action = "toggle-bookmark-content";
                collapseLink.textContent = "收起";
                fullEl.appendChild(collapseLink);
                contentEl.appendChild(fullEl);
              }

              infoEl.appendChild(contentEl);

              const metaEl = document.createElement("div");
              metaEl.className = "s1p-item-meta";
              metaEl.style.marginTop = "10px";

              const authorEl = document.createElement("strong");
              authorEl.textContent = authorName;
              metaEl.appendChild(authorEl);
              metaEl.appendChild(
                document.createTextNode(` · 收藏于：${formatDate(item?.timestamp)}`)
              );

              const metaLine = document.createElement("div");
              metaLine.className = "s1p-bookmark-meta-line";

              const fromLabel = document.createElement("span");
              fromLabel.textContent = "来自：";
              metaLine.appendChild(fromLabel);

              const threadLink = document.createElement("a");
              threadLink.className = "s1p-bookmark-thread-link";
              threadLink.href = `forum.php?mod=redirect&goto=findpost&ptid=${threadIdForUrl}&pid=${postIdForUrl}`;
              threadLink.target = "_blank";
              setCustomTooltip(threadLink, threadTitle);

              const threadTitleEl = document.createElement("span");
              threadTitleEl.className = "s1p-bookmark-title-text";
              threadTitleEl.textContent = threadTitle;
              threadLink.appendChild(threadTitleEl);

              const linkIcon = document.createElement("span");
              setSanitizedIconHtml(linkIcon, SVG_ICON_EXTERNAL_LINK);
              threadLink.appendChild(linkIcon.firstElementChild || linkIcon);

              metaLine.appendChild(threadLink);
              metaEl.appendChild(metaLine);
              infoEl.appendChild(metaEl);
              if (bookmarkHighlightRegex) {
                highlightTextInNode(contentEl, bookmarkHighlightRegex);
                highlightTextInNode(metaEl, bookmarkHighlightRegex);
              }

              rowEl.appendChild(infoEl);
              listEl.appendChild(rowEl);
            });

            bookmarksContainer.appendChild(listEl);
          }
        }
        if (hasBookmarks) {
          bindSettingsModalListSearch({
            searchKey: "bookmarks",
            tabKey: "bookmarks",
            inputSelector: "#s1p-bookmark-search-input",
            clearButtonSelector: "#s1p-bookmark-search-clear-btn",
            listKeys: [SETTINGS_MODAL_LIST_KEY.BOOKMARKS],
            render: renderBookmarksTab,
          });
        }

        handleBookmarksPanelClick = (e) => {
          const panel = tabs["bookmarks"];
          const target = e.target;
          if (!(panel instanceof Element) || !panel.contains(target)) {
            return false;
          }
          const toggleLink = target.closest('[data-action="toggle-bookmark-content"]');
          if (!toggleLink) {
            return false;
          }
          e.preventDefault();
          e.stopPropagation();
          const contentItem = toggleLink.closest(".s1p-item-content");
          if (!contentItem) {
            return true;
          }
          const preview = contentItem.querySelector(".s1p-bookmark-preview");
          const full = contentItem.querySelector(".s1p-bookmark-full");
          if (!preview || !full) {
            return true;
          }
          const isCurrentlyCollapsed = window.getComputedStyle(full).display === "none";
          if (isCurrentlyCollapsed) {
            full.style.display = "block";
            preview.style.display = "none";
          } else {
            full.style.display = "none";
            preview.style.display = "block";
          }
          return true;
        };
      };
      const openManualUserBlockModal = (
        defaultUsername = "",
        defaultRemark = ""
      ) => {
        dismissExistingConfirmModal({ reason: "replaced", immediate: true });

        const surfaceContext = resolveS1pModalSurfaceContext(true);
        const modal = document.createElement("div");
        modal.className = buildS1pModalSurfaceClassName(
          surfaceContext,
          "s1p-confirm-modal"
        );

        const content = document.createElement("div");
        content.className = buildS1pDialogContentClassName(surfaceContext);

        const body = document.createElement("div");
        body.className = "s1p-confirm-body";

        const titleEl = document.createElement("div");
        titleEl.className = "s1p-confirm-title";
        titleEl.textContent = "手动屏蔽用户";

        const subtitleEl = document.createElement("div");
        subtitleEl.className = "s1p-confirm-subtitle";
        subtitleEl.textContent = "输入用户名后，脚本会自动识别 UID，并支持备注。";

        const form = document.createElement("div");
        form.className = "s1p-manual-block-form";

        const usernameField = document.createElement("div");
        usernameField.className = "s1p-manual-block-field";
        const usernameLabel = document.createElement("div");
        usernameLabel.className = "s1p-manual-block-field-label";
        usernameLabel.textContent = "用户名：";
        const usernameInput = document.createElement("input");
        usernameInput.type = "text";
        usernameInput.className = "s1p-input";
        usernameInput.placeholder = "输入用户名（支持 @用户名）";
        usernameInput.autocomplete = "off";
        usernameInput.value = String(defaultUsername || "");
        usernameField.appendChild(usernameLabel);
        usernameField.appendChild(usernameInput);

        const remarkField = document.createElement("div");
        remarkField.className = "s1p-manual-block-field";
        const remarkLabel = document.createElement("div");
        remarkLabel.className = "s1p-manual-block-field-label";
        remarkLabel.textContent = "备注：";
        const remarkInput = document.createElement("textarea");
        remarkInput.className = "s1p-input s1p-manual-block-remark-input";
        remarkInput.placeholder = "添加备注（可选）";
        remarkInput.value = String(defaultRemark || "");
        remarkField.appendChild(remarkLabel);
        remarkField.appendChild(remarkInput);

        form.appendChild(usernameField);
        form.appendChild(remarkField);

        body.appendChild(titleEl);
        body.appendChild(subtitleEl);
        body.appendChild(form);

        const footer = document.createElement("div");
        footer.className = "s1p-confirm-footer";

        const cancelBtn = document.createElement("button");
        cancelBtn.className = "s1p-confirm-btn s1p-cancel";
        cancelBtn.textContent = "取消";

        const confirmBtn = document.createElement("button");
        confirmBtn.className = "s1p-confirm-btn s1p-confirm";
        confirmBtn.textContent = "确认屏蔽";

        footer.appendChild(cancelBtn);
        footer.appendChild(confirmBtn);

        content.appendChild(body);
        content.appendChild(footer);
        modal.appendChild(content);

        let isClosing = false;
        let isSubmitting = false;
        const closeModal = ({ immediate = false } = {}) => {
          if (isClosing) return;
          isClosing = true;
          closeS1pModalSurface(modal, {
            content,
            surfaceContext,
            immediate,
            contentAnimationMs: 250,
          });
        };

        const setSubmittingState = (submitting) => {
          isSubmitting = submitting;
          confirmBtn.disabled = submitting;
          cancelBtn.disabled = submitting;
        };

        const handleSubmit = async () => {
          if (isSubmitting) return;
          const rawUsernameInput = String(usernameInput.value || "");
          const rawRemarkInput = String(remarkInput.value || "");
          const userName = normalizeUsernameInput(rawUsernameInput);

          if (!userName) {
            showSettingsMessage("请输入用户名。", false);
            usernameInput.focus();
            return;
          }

          const blockedUsers = getBlockedUsers();
          const duplicatedByName = Object.values(blockedUsers).some(
            (entry) => normalizeUsernameInput(entry?.name) === userName
          );
          if (duplicatedByName) {
            showSettingsMessage(`用户 ${userName} 已在屏蔽列表中。`, false);
            return;
          }

          setSubmittingState(true);
          showSettingsMessage(`正在查找用户 ${userName}...`, null);
          try {
            const userId = await resolveUidByUsername(userName);
            const latestBlockedUsers = getBlockedUsers();
            if (latestBlockedUsers[userId]) {
              const existingName = latestBlockedUsers[userId]?.name || userName;
              showSettingsMessage(`用户 ${existingName} 已在屏蔽列表中。`, false);
              setSubmittingState(false);
              return;
            }

            const remark = rawRemarkInput.trim();
            const nativeSyncSucceeded = await blockUser(userId, userName, remark);

            if (activeSettingsTabKey === "users") {
              const modalBody = modal.querySelector(".s1p-modal-body");
              animateSettingsModalBodyHeight(modalBody, () => {
                renderUserTab();
                updateObservedModalBodyTabContent();
              });
            } else {
              refreshSettingsTabWithLazyPolicy("users", renderUserTab);
            }
            refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
            closeModal();

            showUserBlockResultMessage(
              userName,
              nativeSyncSucceeded,
              getSettings()
            );
          } catch (error) {
            if (error?.code === "UID_NOT_FOUND") {
              showSettingsMessage("未找到该用户名，请检查后重试。", false);
              usernameInput.focus();
              usernameInput.select();
            } else if (error?.code === "LOOKUP_REQUEST_FAILED") {
              showSettingsMessage("查询用户失败，请稍后重试。", false);
            } else {
              showSettingsMessage("手动屏蔽失败，请稍后重试。", false);
            }
            setSubmittingState(false);
          }
        };

        cancelBtn.addEventListener("click", () => {
          if (!isSubmitting) {
            closeModal();
          }
        });
        confirmBtn.addEventListener("click", handleSubmit);

        usernameInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            handleSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (!isSubmitting) {
              closeModal();
            }
          }
        });
        remarkInput.addEventListener("keydown", (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            handleSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (!isSubmitting) {
              closeModal();
            }
          }
        });

        const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
        modal.addEventListener("click", (e) => {
          if (shouldCloseOnBackdropClick(e) && !isSubmitting) {
            closeModal();
          }
        });

        mountS1pModalSurface(modal, {
          content,
          surfaceContext,
          contentAnimationMs: 250,
        });
        setTimeout(() => {
          usernameInput.focus();
          usernameInput.select();
        }, 50);
      };
      const renderUserTab = () => {
        markSettingsTabRendered("users");
        clearSettingsModalSearchTimer("users");
        const settings = getSettings();
        const isEnabled = settings.enableUserBlocking;

        const toggleHTML = buildPrimaryFeatureToggleHtml({
          id: "s1p-enableUserBlocking",
          featureKey: "enableUserBlocking",
          label: "启用用户屏蔽功能",
          checked: isEnabled,
        });
        const blockedUsers = getBlockedUsers();
        const userItemIds = Object.keys(blockedUsers).sort(
          (a, b) => blockedUsers[b].timestamp - blockedUsers[a].timestamp
        );
        const hasBlockedUsers = userItemIds.length > 0;
        if (!hasBlockedUsers) {
          resetSettingsModalSearchState("users");
        }
        const searchQuery = getSettingsModalSearchQuery("users");
        const searchKeywords = getSettingsModalSearchKeywords(searchQuery);
        const hasSearchQuery = searchKeywords.length > 0;
        const filteredUserItemIds = filterSettingsModalBlockedUserIds(
          blockedUsers,
          userItemIds,
          searchKeywords
        );
        const blockedUsersPagination = paginateSettingsModalList(
          filteredUserItemIds,
          SETTINGS_MODAL_LIST_KEY.BLOCKED_USERS
        );
        const visibleUserItemIds = blockedUsersPagination.visibleItems;
        const nativeBlacklistLinkHtml = `<a class="s1p-bookmark-thread-link s1p-has-tooltip" href="${NATIVE_BLACKLIST_VIEW_URL}" target="_blank" rel="noopener noreferrer" data-full-tag="论坛黑名单"><span class="s1p-bookmark-title-text">论坛黑名单</span>${SVG_ICON_EXTERNAL_LINK}</a>`;
        const searchBoxHtml = hasBlockedUsers
          ? buildSettingsModalListSearchHtml({
            inputId: "s1p-blocked-user-search-input",
            clearButtonId: "s1p-blocked-user-search-clear-btn",
            placeholder: "搜索用户名、备注...",
            query: searchQuery,
          })
          : "";
        const contentHTML = `
                <div class="s1p-settings-group s1p-settings-group-compact">
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-blockThreadsOnUserBlock">屏蔽用户时，默认屏蔽其所有主题帖</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-blockThreadsOnUserBlock" class="s1p-settings-checkbox" ${settings.blockThreadsOnUserBlock ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div> 
                    <p class="s1p-setting-desc s1p-setting-desc-top8">
                        <strong>提示</strong>：顶部总开关仅影响<strong>未来新屏蔽用户</strong>的默认设置。每个用户下方的独立开关，才是控制该用户主题帖的<strong>最终开关</strong>，拥有最高优先级。
                    </p>                   
                    <div class="s1p-settings-item s1p-settings-item-top8">
                        <label class="s1p-settings-label" for="s1p-syncWithNativeBlacklist">同步至论坛黑名单</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-syncWithNativeBlacklist" class="s1p-settings-checkbox" data-setting="syncWithNativeBlacklist" ${settings.syncWithNativeBlacklist ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>

		                    <p class="s1p-setting-desc s1p-setting-desc-top8">
		                        <strong>提示</strong>：开启“同步至论坛黑名单”后，新屏蔽的用户会同时加入
		                        ${nativeBlacklistLinkHtml}。
		                    </p>
		                    <div class="s1p-settings-item s1p-settings-item-top8">
		                        <label class="s1p-settings-label" for="s1p-open-native-blacklist-import-btn">导入论坛黑名单到脚本</label>
		                        <button id="s1p-open-native-blacklist-import-btn" class="s1p-btn" type="button">前往黑名单页面导入</button>
		                    </div>
		                    <p class="s1p-setting-desc s1p-setting-desc-top8-no-bottom">
		                        跳转后可在论坛黑名单页点击“导入本页到 S1 Plus”，支持逐页导入并自动去重。
		                    </p>
		                </div>
		                <div class="s1p-settings-group s1p-settings-group-compact">
		                    <div class="s1p-settings-item">
		                        <label class="s1p-settings-label" for="s1p-manual-block-user-btn">手动输入用户名屏蔽</label>
		                        <button id="s1p-manual-block-user-btn" class="s1p-btn" type="button">添加屏蔽用户</button>
	                    </div>
	                    <p class="s1p-setting-desc s1p-setting-desc-top8-no-bottom">
	                        输入用户名后，脚本会自动识别 UID，并支持填写备注后加入屏蔽列表。
	                    </p>
		                </div>
	                ${searchBoxHtml}
	                <div class="s1p-settings-group">
	                    ${buildListSummaryHtml(
                          "s1p-blocked-user-list-summary",
                          hasSearchQuery
                            ? filteredUserItemIds.length
                            : userItemIds.length,
                          hasSearchQuery ? "位匹配用户" : "位屏蔽用户"
                        )}
	                    <div id="s1p-blocked-user-list-container">
			                        ${filteredUserItemIds.length === 0
  		          ? `<div class="s1p-empty">${hasSearchQuery ? "没有找到匹配的用户" : "暂无屏蔽的用户"}</div>`
  	          : `<div class="s1p-list">${visibleUserItemIds
  	            .map((id) => {
  	              const item = blockedUsers[id];
  	              const safeIdAttr = escapeAttr(id);
                const displayName = item?.name || `用户 #${id}`;
                const safeDisplayName = escapeHTML(displayName);
                // [新增] 根据标记生成状态提示
                const syncStatusHtml =
                  item.addedToNativeBlacklist === true
                    ? '<span class="s1p-native-sync-status">已同步至论坛黑名单</span>'
                    : "";

                // [Modified] New Layout: Toggle and Remark in same row
                const remark = String(item.remark || "");
                const safeRemarkText = escapeHTML(remark);
                const safeRemarkAttr = escapeAttr(remark);

                const remarkControlsHtml = remark
                  ? `<span class="s1p-remark-text s1p-user-remark-display" data-full-tag="${safeRemarkAttr}">备注：${safeRemarkText}</span>
	                   <button class="s1p-btn s1p-btn-sm s1p-edit-remark-btn" data-user-id="${safeIdAttr}" data-current-remark="${safeRemarkAttr}">编辑</button>`
                  : `<button class="s1p-btn s1p-btn-sm s1p-add-remark-btn" data-user-id="${safeIdAttr}">添加备注</button>`;

                return `
		              <div class="s1p-item s1p-blocked-user-item" data-user-id="${safeIdAttr}">
		                <div class="s1p-blocked-user-top-row">
		                    <div class="s1p-item-info s1p-item-info-no-margin">
		                        <div class="s1p-item-title">${safeDisplayName}${syncStatusHtml}</div>
		                        <div class="s1p-item-meta">屏蔽时间：${formatDate(item.timestamp)}</div>
		                    </div>
	                    <button class="s1p-unblock-btn s1p-btn" data-unblock-user-id="${safeIdAttr}">取消屏蔽</button>
	                </div>
	                
	                <div class="s1p-item-row-controls">
	                    <div class="s1p-item-toggle">
	                        <label class="s1p-switch">
	                            <input type="checkbox" class="s1p-user-thread-block-toggle" data-user-id="${safeIdAttr}" ${item.blockThreads ? "checked" : ""}>
	                            <span class="s1p-slider"></span>
	                        </label>
	                        <span>屏蔽该用户的主题帖</span>
	                    </div>
                    <div class="s1p-remark-container">
                        ${remarkControlsHtml}
                    </div>
                </div>
              </div>`;
              })
  	            .join("")}</div>`
  	        }
	                    </div>
                        ${buildSettingsModalListPaginationHtml(
                            SETTINGS_MODAL_LIST_KEY.BLOCKED_USERS,
                            blockedUsersPagination,
                            hasSearchQuery ? "位匹配用户" : "位屏蔽用户"
                          )}
	                </div>
	            `;
        tabs["users"].innerHTML = `
                ${toggleHTML}
                <div class="s1p-feature-content ${isEnabled ? "expanded" : ""}">
                    <div>${contentHTML}</div>
                </div>
            `;

        // [新增] 备注编辑事件监听（由 modal 级事件委托触发）
        handleUsersPanelClick = (e) => {
          const panel = tabs["users"];
          const target = e.target;
          if (!(panel instanceof Element) || !panel.contains(target)) {
            return false;
          }
          if (
            !target.classList.contains("s1p-add-remark-btn") &&
            !target.classList.contains("s1p-edit-remark-btn")
          ) {
            return false;
          }
          const userId = target.dataset.userId;
          const currentRemark = target.dataset.currentRemark || "";
          const blockedUsers = getBlockedUsers();
          const userName = blockedUsers[userId]?.name || `用户 #${userId}`;
          const safeUserName = escapeHTML(userName);
          createSettingsInputModal(
            "编辑备注",
            `请为 <strong>${safeUserName}</strong> 添加或修改备注（留空则删除备注）：`,
            currentRemark,
            (newRemark) => {
              const latestBlockedUsers = getBlockedUsers();
              const currentUser = latestBlockedUsers[userId];
              if (currentUser) {
                const nextUser = { ...currentUser };
                if (newRemark === null || newRemark.trim() === "") {
                  delete nextUser.remark;
                } else {
                  nextUser.remark = newRemark.trim();
                }
                const nextBlockedUsers = {
                  ...latestBlockedUsers,
                  [userId]: nextUser,
                };
                saveBlockedUsers(nextBlockedUsers);
                renderUserTab();
              }
            },
            "保存",
            "",
            { allowSubtitleHtml: true }
          );
          return true;
        };

        if (hasSearchQuery) {
          highlightSettingsModalSearchMatches(
            tabs["users"],
            [
              ".s1p-blocked-user-item .s1p-item-title",
              ".s1p-blocked-user-item .s1p-remark-text",
            ],
            searchKeywords
          );
        }
        if (hasBlockedUsers) {
          bindSettingsModalListSearch({
            searchKey: "users",
            tabKey: "users",
            inputSelector: "#s1p-blocked-user-search-input",
            clearButtonSelector: "#s1p-blocked-user-search-clear-btn",
            listKeys: [SETTINGS_MODAL_LIST_KEY.BLOCKED_USERS],
            render: renderUserTab,
          });
        }
      };
      const renderThreadTab = () => {
        markSettingsTabRendered("threads");
        clearSettingsModalSearchTimer("threads");
        setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES, false);
        const settings = getSettings();
        const isEnabled = settings.enablePostBlocking;

        const toggleHTML = buildPrimaryFeatureToggleHtml({
          id: "s1p-enablePostBlocking",
          featureKey: "enablePostBlocking",
          label: "启用帖子屏蔽功能",
          checked: isEnabled,
        });
        const blockedThreads = getBlockedThreads();
        const manualItemIds = Object.keys(blockedThreads).sort(
          (a, b) => blockedThreads[b].timestamp - blockedThreads[a].timestamp
        );
        const blockedPosts = getBlockedPosts();
        const blockedPostIds = Object.keys(blockedPosts).sort(
          (a, b) => blockedPosts[b].timestamp - blockedPosts[a].timestamp
        );
        const hasBlockedItems =
          manualItemIds.length > 0 || blockedPostIds.length > 0;
        if (!hasBlockedItems) {
          resetSettingsModalSearchState("threads");
        }
        const searchQuery = getSettingsModalSearchQuery("threads");
        const searchKeywords = getSettingsModalSearchKeywords(searchQuery);
        const hasSearchQuery = searchKeywords.length > 0;
        const filteredManualItemIds = filterSettingsModalManualThreadIds(
          blockedThreads,
          manualItemIds,
          searchKeywords
        );
        const manualThreadsPagination = paginateSettingsModalList(
          filteredManualItemIds,
          SETTINGS_MODAL_LIST_KEY.MANUAL_THREADS
        );
        const visibleManualItemIds = manualThreadsPagination.visibleItems;
        const blockedPostThreadGroups = (() => {
          if (blockedPostIds.length === 0) {
            return [];
          }
          const postsByThread = new Map();
          blockedPostIds.forEach((postId) => {
            const post = blockedPosts[postId];
            const threadId = String(post?.threadId ?? "unknown_thread");
            if (!postsByThread.has(threadId)) {
              postsByThread.set(threadId, {
                threadId,
                threadTitle: post?.threadTitle,
                posts: [],
              });
            }
            postsByThread.get(threadId).posts.push(post);
          });
          return Array.from(postsByThread.values());
        })();
        const filteredBlockedPostThreadGroups =
          filterSettingsModalBlockedPostThreadGroups(
            blockedPostThreadGroups,
            searchKeywords
          );
        const filteredBlockedPostCount = filteredBlockedPostThreadGroups.reduce(
          (total, threadGroup) => total + threadGroup.posts.length,
          0
        );
        const blockedPostThreadGroupsPagination = paginateSettingsModalList(
          filteredBlockedPostThreadGroups,
          SETTINGS_MODAL_LIST_KEY.BLOCKED_POST_THREAD_GROUPS,
          SETTINGS_MODAL_BLOCKED_POST_GROUP_PAGE_SIZE
        );
        const visibleBlockedPostThreadGroups =
          blockedPostThreadGroupsPagination.visibleItems;
        const blockedPostCollapsedThreads = sanitizeRecordObject(
          GM_getValue("s1p_blocked_posts_collapsed_threads", {})
        );
        const initialTitleFilterRules = getTitleFilterRules();
        const keywordRuleCount = initialTitleFilterRules.length;
        const dynamicallyHiddenCount = Object.keys(getDynamicallyHiddenThreads()).length;
        const searchBoxHtml = hasBlockedItems
          ? buildSettingsModalListSearchHtml({
            inputId: "s1p-threads-search-input",
            clearButtonId: "s1p-threads-search-clear-btn",
            placeholder: "搜索已屏蔽的帖子、楼层...",
            query: searchQuery,
          })
          : "";
        const contentHTML = `
                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">按作者战斗力屏蔽</div>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-hideLowCombatPowerPosts">屏蔽战斗力低于阈值的楼层</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-hideLowCombatPowerPosts" class="s1p-settings-checkbox" data-setting="hideLowCombatPowerPosts" ${settings.hideLowCombatPowerPosts ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <p class="s1p-setting-desc">按楼层左侧用户信息中的战斗力（鹅数）判断；战斗力低于阈值的楼层会被隐藏。不会读取或隐藏无战斗力数据的楼层；App/移动版回退渲染的楼层不含战斗力信息，不受此规则影响。</p>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-lowCombatPowerThreshold">战斗力阈值（低于此值隐藏）</label>
                        <div class="s1p-image-size-limit-input-wrap">
                            <input type="number" id="s1p-lowCombatPowerThreshold" class="s1p-input s1p-image-size-limit-input" data-setting="lowCombatPowerThreshold" min="${LOW_COMBAT_POWER_THRESHOLD_MIN}" max="${LOW_COMBAT_POWER_THRESHOLD_MAX}" step="1" value="${settings.lowCombatPowerThreshold}">
                            <span class="s1p-image-size-limit-unit">鹅</span>
                        </div>
                    </div>
                    <p class="s1p-setting-desc">例如设为 0 时隐藏战斗力为负数的楼层；设为 10 时隐藏战斗力低于 10 的全部楼层。</p>
                </div>

                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">标题关键字屏蔽规则</div>
                    <p class="s1p-setting-desc">将自动屏蔽标题匹配已启用规则的帖子，支持正则表达式。修改后请点击“保存规则”以生效。</p>
                    ${buildListSummaryHtml(
                        "s1p-keyword-rules-summary",
                        keywordRuleCount,
                        "条标题规则"
                      )}
                    <div id="s1p-keyword-rules-list" class="s1p-keyword-rules-list"></div>
                    <div class="s1p-editor-footer s1p-editor-footer-start">
                         <button id="s1p-keyword-rule-add-btn" class="s1p-btn">添加新规则</button>
                         <button id="s1p-keyword-rules-save-btn" class="s1p-btn">保存规则</button>
                    </div>
                </div>

                <div class="s1p-settings-group">
                    <div id="s1p-blocked-by-keyword-header" class="s1p-settings-group-title s1p-collapsible-header">
                        <span>关键字/规则的屏蔽帖子列表</span>
                        <span class="s1p-expander-arrow ${settings.showBlockedByKeywordList ? "expanded" : ""
          }"></span>
                    </div>
                    <div id="s1p-dynamically-hidden-list-container" class="s1p-collapsible-content ${settings.showBlockedByKeywordList ? "expanded" : ""
          }">
                        <div>
                            ${buildListSummaryHtml(
                                "s1p-dynamically-hidden-summary",
                                dynamicallyHiddenCount,
                                "条当前页面命中帖子"
                              )}
                            <div id="s1p-dynamically-hidden-list"></div>
                        </div>
                    </div>
                </div>

                ${searchBoxHtml}
                <div class="s1p-settings-group">
                    <div id="s1p-manually-blocked-header" class="s1p-settings-group-title s1p-collapsible-header">
                        <span>手动屏蔽的帖子列表</span>
                        <span class="s1p-expander-arrow ${settings.showManuallyBlockedList ? "expanded" : ""
          }"></span>
                    </div>
                    <div id="s1p-manually-blocked-list-container" class="s1p-collapsible-content ${settings.showManuallyBlockedList ? "expanded" : ""
          }">
                    <div>
		                    ${buildListSummaryHtml(
                              "s1p-manually-blocked-summary",
                              hasSearchQuery
                                ? filteredManualItemIds.length
                                : manualItemIds.length,
                              hasSearchQuery ? "条匹配帖子" : "条手动屏蔽帖子"
                            )}
			                    ${filteredManualItemIds.length === 0
  	          ? `<div class="s1p-empty">${manualItemIds.length === 0 ? "暂无手动屏蔽的帖子" : "没有找到匹配的帖子"}</div>`
  	          : `<div class="s1p-list">${visibleManualItemIds
  	            .map((id) => {
  	              const item = blockedThreads[id];
  	              const safeThreadIdAttr = escapeAttr(id);
                const safeTitleText = escapeHTML(item.title || `帖子 #${id}`);
                const reasonText =
                  item.reason && item.reason !== "manual"
                    ? `（因屏蔽用户${escapeHTML(
                      String(item.reason).replace("user_", "")
                    )}）`
                    : "";
                return `<div class="s1p-item" data-thread-id="${safeThreadIdAttr}"><div class="s1p-item-info"><div class="s1p-item-title">${safeTitleText
                  }</div><div class="s1p-item-meta">屏蔽时间：${formatDate(
                    item.timestamp
                  )} ${reasonText}</div></div><button class="s1p-unblock-btn s1p-btn" data-unblock-thread-id="${safeThreadIdAttr}">取消屏蔽</button></div>`;
              })
  	            .join("")}</div>`
  	        }
	                    </div>
                        ${buildSettingsModalListPaginationHtml(
                            SETTINGS_MODAL_LIST_KEY.MANUAL_THREADS,
                            manualThreadsPagination,
                            hasSearchQuery ? "条匹配帖子" : "条手动屏蔽帖子"
                          )}
	                </div>
                </div>

                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">已屏蔽的楼层</div>
                    <p class="s1p-setting-desc">手动屏蔽的特定楼层回复列表，按帖子分组显示。</p>
                    <div id="s1p-blocked-posts-list-container">
                    <div>
                        ${buildListSummaryHtml(
                            "s1p-blocked-posts-summary",
                            hasSearchQuery
                              ? filteredBlockedPostCount
                              : blockedPostIds.length,
                            hasSearchQuery ? "条匹配楼层" : "条屏蔽楼层"
                          )}
                        ${(() => {
            if (blockedPostIds.length === 0) {
              return `<div class="s1p-empty">暂无屏蔽的楼层</div>`;
            }
            if (filteredBlockedPostThreadGroups.length === 0) {
              return `<div class="s1p-empty">没有找到匹配的楼层</div>`;
            }
            return `<div class="s1p-thread-groups">${visibleBlockedPostThreadGroups
              .map((thread) => {
                const isCollapsed = blockedPostCollapsedThreads[thread.threadId] === true;
                const safeThreadIdAttr = escapeAttr(thread.threadId);
                const safeThreadTitleText = escapeHTML(
                  thread.threadTitle || "未知帖子"
                );
                return `
	                                    <div class="s1p-thread-group" data-thread-id="${safeThreadIdAttr}">
	                                        <div class="s1p-thread-header s1p-collapsible-header ${isCollapsed ? '' : 'expanded'}">
	                                            <span class="s1p-thread-title">${safeThreadTitleText}</span>
	                                            <span class="s1p-thread-count">（${thread.posts.length}个${hasSearchQuery ? "匹配" : ""}楼层）</span>
	                                            <span class="s1p-expander-arrow ${isCollapsed ? '' : 'expanded'}"></span>
	                                        </div>
	                                        <div class="s1p-thread-posts s1p-collapsible-content ${isCollapsed ? '' : 'expanded'}">
	                                            <div class="s1p-list">${thread.posts
                    .map((post) => {
                      const safePostIdAttr = escapeAttr(post.postId);
                      const safeFloorText = escapeHTML(post.floor);
                      const safeAuthorText = escapeHTML(
                        post.authorName || `用户 #${post.authorId}`
                      );
                      return `<div class="s1p-item" data-post-id="${safePostIdAttr}"><div class="s1p-item-info"><div class="s1p-item-title">第${safeFloorText}楼</div><div class="s1p-item-meta">作者：${safeAuthorText} | 屏蔽时间：${formatDate(post.timestamp)}</div></div><button class="s1p-unblock-post-btn s1p-btn" data-unblock-post-id="${safePostIdAttr}">取消屏蔽</button></div>`;
                    })
                    .join("")}</div>
	                                        </div>
	                                    </div>`;
              })
              .join("")}</div>`;
          })()
          }
                        ${buildSettingsModalListPaginationHtml(
                            SETTINGS_MODAL_LIST_KEY.BLOCKED_POST_THREAD_GROUPS,
                            blockedPostThreadGroupsPagination,
                            "个帖子分组"
                          )}
                    </div>
                    </div>
                </div>
            `;

        tabs["threads"].innerHTML = `
                ${toggleHTML}
                <div class="s1p-feature-content ${isEnabled ? "expanded" : ""}">
                    <div>${contentHTML}</div>
                </div>
            `;

        if (hasSearchQuery) {
          highlightSettingsModalSearchMatches(
            tabs["threads"],
            [
              "#s1p-manually-blocked-list-container .s1p-item-title",
              "#s1p-manually-blocked-list-container .s1p-item-meta",
              ".s1p-thread-title",
              ".s1p-thread-posts .s1p-item-title",
              ".s1p-thread-posts .s1p-item-meta",
            ],
            searchKeywords
          );
        }

        const createRuleEmptyMessage = () => {
          const emptyEl = document.createElement("div");
          emptyEl.className = "s1p-empty";
          emptyEl.style.padding = "12px";
          emptyEl.textContent = "暂无规则";
          return emptyEl;
        };

        const createRuleEditorItem = ({
          ruleId,
          enabled = true,
          pattern = "",
        }) => {
          const item = document.createElement("div");
          item.className = "s1p-editor-item";
          item.dataset.ruleId = String(ruleId ?? "");

          const switchLabel = document.createElement("label");
          switchLabel.className = "s1p-switch";

          const toggle = document.createElement("input");
          toggle.type = "checkbox";
          toggle.className = "s1p-settings-checkbox s1p-keyword-rule-enable";
          toggle.checked = !!enabled;

          const slider = document.createElement("span");
          slider.className = "s1p-slider";
          switchLabel.appendChild(toggle);
          switchLabel.appendChild(slider);

          const patternInput = document.createElement("input");
          patternInput.type = "text";
          patternInput.className = "s1p-input s1p-keyword-rule-pattern";
          patternInput.placeholder = "输入关键字或正则表达式";
          patternInput.autocomplete = "off";
          patternInput.value = String(pattern ?? "");

          const controls = document.createElement("div");
          controls.className = "s1p-editor-item-controls";

          const deleteBtn = document.createElement("button");
          deleteBtn.className = "s1p-editor-btn s1p-delete-button";
          deleteBtn.dataset.action = "delete";
          setCustomTooltip(deleteBtn, "删除规则");
          controls.appendChild(deleteBtn);

          item.appendChild(switchLabel);
          item.appendChild(patternInput);
          item.appendChild(controls);
          return item;
        };

        const renderDynamicallyHiddenList = () => {
          const listContainer = tabs["threads"].querySelector(
            "#s1p-dynamically-hidden-list"
          );
          if (!listContainer) return;

          const hiddenItems = Object.entries(getDynamicallyHiddenThreads());
          setListSummaryText(
            "s1p-dynamically-hidden-summary",
            hiddenItems.length,
            "条当前页面命中帖子"
          );
          listContainer.textContent = "";
          if (hiddenItems.length === 0) {
            const emptyEl = document.createElement("div");
            emptyEl.className = "s1p-empty";
            emptyEl.style.paddingTop = "12px";
            emptyEl.textContent = "当前页面没有被关键字屏蔽的帖子";
            listContainer.appendChild(emptyEl);
          } else {
            const listEl = document.createElement("div");
            listEl.className = "s1p-list";

            hiddenItems.forEach(([id, item]) => {
              const rowEl = document.createElement("div");
              rowEl.className = "s1p-item";
              rowEl.dataset.threadId = String(id ?? "");

              const infoEl = document.createElement("div");
              infoEl.className = "s1p-item-info";

              const titleEl = document.createElement("div");
              titleEl.className = "s1p-item-title";
              const rawTitle = String(item?.title ?? "");
              setCustomTooltip(titleEl, rawTitle);
              titleEl.textContent = rawTitle;

              const metaEl = document.createElement("div");
              metaEl.className = "s1p-item-meta";
              metaEl.appendChild(document.createTextNode("匹配规则："));

              const codeEl = document.createElement("code");
              codeEl.style.background = "var(--s1p-code-bg)";
              codeEl.style.padding = "2px 4px";
              codeEl.style.borderRadius = "3px";
              codeEl.textContent = String(item?.pattern ?? "");
              metaEl.appendChild(codeEl);

              infoEl.appendChild(titleEl);
              infoEl.appendChild(metaEl);
              rowEl.appendChild(infoEl);
              listEl.appendChild(rowEl);
            });

            listContainer.appendChild(listEl);
          }
        };
        const renderRules = (rulesOverride = null) => {
          const rules = Array.isArray(rulesOverride)
            ? rulesOverride
            : getTitleFilterRules();
          const container = tabs["threads"].querySelector(
            "#s1p-keyword-rules-list"
          );
          if (!container) return;
          setListSummaryText("s1p-keyword-rules-summary", rules.length, "条标题规则");

          container.textContent = "";
          rules.forEach((rule) => {
            container.appendChild(
              createRuleEditorItem({
                ruleId: rule.id,
                enabled: rule.enabled,
                pattern: rule.pattern || "",
              })
            );
          });
          if (rules.length === 0) {
            container.appendChild(createRuleEmptyMessage());
          }
        };

        renderRules(initialTitleFilterRules);
        renderDynamicallyHiddenList();
        const rulesContainer = tabs["threads"].querySelector("#s1p-keyword-rules-list");
        if (rulesContainer) {
          rulesContainer.addEventListener("input", (event) => {
            const target = event.target;
            if (target && target.matches(".s1p-keyword-rule-pattern")) {
              setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES, true);
            }
          });
          rulesContainer.addEventListener("change", (event) => {
            const target = event.target;
            if (target && target.matches(".s1p-keyword-rule-enable")) {
              setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES, true);
            }
          });
        }
        const saveKeywordRules = () => {
          const newRules = [];
          tabs["threads"]
            .querySelectorAll("#s1p-keyword-rules-list .s1p-editor-item")
            .forEach((item) => {
              const pattern = item
                .querySelector(".s1p-keyword-rule-pattern")
                .value.trim();
              if (pattern) {
                let id = item.dataset.ruleId;
                if (id.startsWith("new_")) {
                  id = `rule_${Date.now()}_${Math.random()}`;
                }
                newRules.push({
                  id: id,
                  enabled: item.querySelector(".s1p-keyword-rule-enable").checked,
                  pattern: pattern,
                });
              }
            });
          saveTitleFilterRules(newRules);
          hideThreadsByTitleKeyword();
          renderDynamicallyHiddenList();
          renderRules(newRules);
          setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES, false);
        };

        handleThreadsPanelClick = (e) => {
          const panel = tabs["threads"];
          const target = e.target;
          if (!(panel instanceof Element) || !panel.contains(target)) {
            return false;
          }
          const animateThreadsSubListToggle = (applyLayoutChange) => {
            const modalBody = modal.querySelector(".s1p-modal-body");
            // 显式高度动画时，短暂忽略 RO 的初始回调，避免尾段二次补动画。
            modalBodyObserverIgnoreCallbacks = Math.max(
              modalBodyObserverIgnoreCallbacks,
              2
            );
            animateSettingsModalBodyHeight(modalBody, applyLayoutChange);
          };
          const header = target.closest(".s1p-collapsible-header");
          if (header) {
            if (header.id === "s1p-blocked-by-keyword-header") {
              const currentSettings = getSettingsForWrite();
              const isNowExpanded = !currentSettings.showBlockedByKeywordList;
              currentSettings.showBlockedByKeywordList = isNowExpanded;
              saveSettings(currentSettings);
              animateThreadsSubListToggle(() => {
                header
                  .querySelector(".s1p-expander-arrow")
                  .classList.toggle("expanded", isNowExpanded);
                panel
                  .querySelector("#s1p-dynamically-hidden-list-container")
                  .classList.toggle("expanded", isNowExpanded);
              });
              return true;
            }
            if (header.id === "s1p-manually-blocked-header") {
              const currentSettings = getSettingsForWrite();
              const isNowExpanded = !currentSettings.showManuallyBlockedList;
              currentSettings.showManuallyBlockedList = isNowExpanded;
              saveSettings(currentSettings);
              animateThreadsSubListToggle(() => {
                header
                  .querySelector(".s1p-expander-arrow")
                  .classList.toggle("expanded", isNowExpanded);
                panel
                  .querySelector("#s1p-manually-blocked-list-container")
                  .classList.toggle("expanded", isNowExpanded);
              });
              return true;
            }
            if (header.classList.contains("s1p-thread-header")) {
              const threadGroup = header.closest(".s1p-thread-group");
              const threadId = String(threadGroup?.dataset.threadId || "");
              if (!threadId) {
                return true;
              }
              const collapsedThreads = sanitizeRecordObject(
                GM_getValue("s1p_blocked_posts_collapsed_threads", {})
              );
              const isNowCollapsed = collapsedThreads[threadId] !== true;
              collapsedThreads[threadId] = isNowCollapsed;
              GM_setValue("s1p_blocked_posts_collapsed_threads", collapsedThreads);
              animateThreadsSubListToggle(() => {
                header.classList.toggle("expanded", !isNowCollapsed);
                header
                  .querySelector(".s1p-expander-arrow")
                  .classList.toggle("expanded", !isNowCollapsed);
                threadGroup
                  .querySelector(".s1p-thread-posts")
                  .classList.toggle("expanded", !isNowCollapsed);
              });
              return true;
            }
          }
          if (target.id === "s1p-keyword-rule-add-btn") {
            const container = panel.querySelector("#s1p-keyword-rules-list");
            const emptyMsg = container?.querySelector(".s1p-empty");
            if (emptyMsg) {
              emptyMsg.remove();
            }
            const newItem = createRuleEditorItem({
              ruleId: `new_${Date.now()}`,
              enabled: true,
              pattern: "",
            });
            container?.appendChild(newItem);
            newItem.querySelector('input[type="text"]')?.focus();
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES, true);
            return true;
          }
          if (target.closest(".s1p-delete-button")) {
            const item = target.closest(".s1p-editor-item");
            if (!item) {
              return true;
            }
            const pattern =
              item.querySelector(".s1p-keyword-rule-pattern").value.trim() || "空规则";
            const safePatternForHtml = escapeHTML(pattern);
            createSettingsConfirmationModal(
              "确认删除该屏蔽规则吗？",
              `规则内容：<code class="s1p-inline-code-badge">${safePatternForHtml}</code><br>此操作将立即生效并从存储中删除该规则。`,
              () => {
                const ruleIdToDelete = item.dataset.ruleId;
                if (!ruleIdToDelete || ruleIdToDelete.startsWith("new_")) {
                  item.remove();
                  const container = panel.querySelector("#s1p-keyword-rules-list");
                  if (container && container.children.length === 0) {
                    container.appendChild(createRuleEmptyMessage());
                  }
                  setSettingsModalDirtyState(
                    SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES,
                    true
                  );
                  showSettingsMessage("未保存的新规则已移除。", null);
                  return;
                }
                const currentRules = getTitleFilterRules();
                const newRules = currentRules.filter(
                  (rule) => rule.id !== ruleIdToDelete
                );
                saveTitleFilterRules(newRules);
                hideThreadsByTitleKeyword();
                renderDynamicallyHiddenList();
                renderRules(newRules);
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES,
                  false
                );
                showSettingsMessage("规则已成功删除。", true);
              },
              "确认删除",
              { allowSubtitleHtml: true }
            );
            return true;
          }
          if (target.id === "s1p-keyword-rules-save-btn") {
            saveKeywordRules();
            showSettingsMessage("规则已保存！", true);
            return true;
          }
          return false;
        };

        if (hasBlockedItems) {
          bindSettingsModalListSearch({
            searchKey: "threads",
            tabKey: "threads",
            inputSelector: "#s1p-threads-search-input",
            clearButtonSelector: "#s1p-threads-search-clear-btn",
            listKeys: [
              SETTINGS_MODAL_LIST_KEY.MANUAL_THREADS,
              SETTINGS_MODAL_LIST_KEY.BLOCKED_POST_THREAD_GROUPS,
            ],
            render: renderThreadTab,
          });
        }
      };
      const updateThreadApiLoginControls = (root = modal) => {
        const loggedIn =
          typeof isThreadApiLoggedIn === "function" &&
          isThreadApiLoggedIn() === true;
        const loginButton = root?.querySelector?.("#s1p-thread-api-login-btn");
        if (loginButton) {
          loginButton.textContent = "App 登录";
          loginButton.classList.toggle("s1p-hidden", loggedIn);
        }
        const loginStatus = root?.querySelector?.("#s1p-thread-api-login-status");
        if (loginStatus) {
          loginStatus.classList.toggle("s1p-hidden", !loggedIn);
        }
        const logoutButton = root?.querySelector?.("#s1p-thread-api-logout-btn");
        if (logoutButton) {
          logoutButton.classList.toggle("s1p-hidden", !loggedIn);
        }
      };

      const renderGeneralSettingsTab = () => {
        markSettingsTabRendered("general-settings");
        const settings = getSettings();
        const threadApiLoggedIn =
          typeof isThreadApiLoggedIn === "function" &&
          isThreadApiLoggedIn() === true;
        const openTabSettings = settings.openInNewTab;
        const isReadProgressEnabled = settings.enableReadProgress === true;
        const resolveOpenModeValue = (isEnabled, isBackground) => {
          if (!isEnabled) return "off";
          return isBackground ? "background" : "foreground";
        };
        const openModeValues = OPEN_IN_NEW_TAB_CONTROL_CONFIGS.reduce(
          (result, config) => {
            result[config.key] = resolveOpenModeValue(
              openTabSettings[config.key],
              openTabSettings[config.backgroundKey]
            );
            return result;
          },
          {}
        );
        const imageViewerDefaultMode =
          s1pSettingsSemantics.normalizeImageViewerDefaultMode(
            settings.imageViewerDefaultMode
          );
        const imageViewerWheelMode = normalizeS1pImageViewerWheelMode(
          settings.imageViewerWheelMode
        );
        const getImageViewerDefaultZoomScaleConfig = (
          sourceSettings = settings
        ) => {
          const value = normalizeS1pImageViewerDefaultZoomScalePercent(
            sourceSettings.imageViewerDefaultZoomScalePercent
          );
          return {
            label: "铺满宽度比例",
            settingKey: "imageViewerDefaultZoomScalePercent",
            min: S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT,
            max: S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT,
            step: 1,
            value,
            output: `${value}%`,
            desc:
              value === S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT
                ? "默认放大显示会按铺满宽度打开；顶部百分比显示图片实际缩放。"
                : `默认放大显示会按铺满宽度的 ${value}% 打开；顶部百分比显示图片实际缩放。`,
          };
        };
        const getImageViewerWheelSliderConfig = (
          mode,
          sourceSettings = settings
        ) => {
          const normalizedMode = normalizeS1pImageViewerWheelMode(mode);
          if (normalizedMode === S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL) {
            const value = normalizeBoundedIntegerValue(
              sourceSettings.imageViewerWheelScrollStepPercent,
              S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
              S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
              S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT
            );
            return {
              label: "滚轮滚动幅度",
              settingKey: "imageViewerWheelScrollStepPercent",
              min: S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
              max: S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
              step: 1,
              value,
              output: `${value}%`,
              desc: `滚动幅度约 ${value}% 可视高度，并会按鼠标或触控板信号自动折算。`,
            };
          }
          const value = normalizeBoundedIntegerValue(
            sourceSettings.imageViewerWheelZoomStepPercent,
            S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
            S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
            S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT
          );
          return {
            label: "滚轮缩放幅度",
            settingKey: "imageViewerWheelZoomStepPercent",
            min: S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
            max: S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
            step: 1,
            value,
            output: `${value}%`,
            desc: `缩放幅度约 ${value}%，并会按鼠标或触控板信号自动折算。`,
          };
        };
        const getImageViewerWheelDefaultStepPercent = (mode) =>
          normalizeS1pImageViewerWheelMode(mode) ===
          S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL
            ? S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT
            : S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT;
        const getRangeProgressPercent = ({ min, max, value }) => {
          const safeMin = Number(min);
          const safeMax = Number(max);
          const safeValue = Number(value);
          if (
            !Number.isFinite(safeMin) ||
            !Number.isFinite(safeMax) ||
            !Number.isFinite(safeValue) ||
            safeMax <= safeMin
          ) {
            return "0.00";
          }
          return (
            (Math.min(safeMax, Math.max(safeMin, safeValue)) - safeMin) /
            (safeMax - safeMin) *
            100
          ).toFixed(2);
        };
        const imageViewerWheelSliderConfig =
          getImageViewerWheelSliderConfig(imageViewerWheelMode);
        const imageViewerWheelSliderProgress = getRangeProgressPercent(
          imageViewerWheelSliderConfig
        );
        const imageViewerDefaultZoomScaleConfig =
          getImageViewerDefaultZoomScaleConfig();
        const imageViewerDefaultZoomScaleProgress = getRangeProgressPercent(
          imageViewerDefaultZoomScaleConfig
        );
        const renderLinkOpenModeControlHtml = ({
          key,
          label,
          disabled = false,
        }) => {
          const disabledClass = disabled ? " is-disabled" : "";
          return `
                            <div class="s1p-link-open-mode-item${disabledClass}">
                                <label class="s1p-settings-label" for="s1p-openMode-${key}-control">${label}</label>
                                <div id="s1p-openMode-${key}-control" class="s1p-segmented-control s1p-link-open-mode-control">
                                    <div class="s1p-segmented-control-slider"></div>
                                    <div class="s1p-segmented-control-option ${openModeValues[key] === "off" ? "active" : ""}" data-value="off">关闭</div>
                                    <div class="s1p-segmented-control-option ${openModeValues[key] === "foreground" ? "active" : ""}" data-value="foreground">自动切换</div>
                                    <div class="s1p-segmented-control-option ${openModeValues[key] === "background" ? "active" : ""}" data-value="background">后台打开</div>
                                </div>
                            </div>`;
        };
        const openModeControlsHtml = OPEN_IN_NEW_TAB_CONTROL_CONFIGS.map((config) => {
          const controlHtml = renderLinkOpenModeControlHtml({
            ...config,
            disabled: config.key === "progress" && !isReadProgressEnabled,
          });
          if (config.key !== "progress" || isReadProgressEnabled) {
            return controlHtml;
          }
          return `${controlHtml}
                            <p class="s1p-setting-desc s1p-setting-desc-progress-hint">需先开启“阅读进度跟踪”。</p>`;
        }).join("");

        tabs["general-settings"].innerHTML = `
        ${buildPrimaryFeatureToggleHtml({
            id: "s1p-enableGeneralSettings",
            featureKey: "enableGeneralSettings",
            label: "启用通用设置",
            checked: settings.enableGeneralSettings,
          })}
        <div class="s1p-feature-content ${settings.enableGeneralSettings ? "expanded" : ""
          }">
            <div>
                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">阅读/浏览增强</div>
                    <div class="s1p-settings-item s1p-settings-item-top16">
                        <label class="s1p-settings-label" for="s1p-autoLinkPlainTextUrls">将纯文本链接自动转为可点击超链接</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-autoLinkPlainTextUrls" class="s1p-settings-checkbox" data-setting="autoLinkPlainTextUrls" ${settings.autoLinkPlainTextUrls ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <p class="s1p-setting-desc s1p-setting-desc-top-negative4 s1p-setting-desc-compact-follow">处理常见 http://、https://、www. 开头的纯文本链接；原本已可点击的链接会自动跳过。</p>
                    <div class="s1p-settings-item s1p-hide-system-blocked-posts-item">
                        <div class="s1p-settings-label-with-help">
                            <label class="s1p-settings-label" for="s1p-hideSystemBlockedPosts">默认隐藏被系统屏蔽的楼层</label>
                            <button id="s1p-hide-system-blocked-posts-help-btn" type="button" class="s1p-help-icon-btn" aria-label="查看默认隐藏规则">${SVG_ICON_HELP_CIRCLE}</button>
                        </div>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-hideSystemBlockedPosts" class="s1p-settings-checkbox" data-setting="hideSystemBlockedPosts" ${settings.hideSystemBlockedPosts ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div class="s1p-settings-item">
                        <div class="s1p-settings-label-with-help">
                            <label class="s1p-settings-label" for="s1p-restoreBlockedContent">还原屏蔽内容</label>
                            <button id="s1p-restore-blocked-content-help-btn" type="button" class="s1p-help-icon-btn" aria-label="查看还原屏蔽内容说明">${SVG_ICON_HELP_CIRCLE}</button>
                        </div>
                        <div class="s1p-flex-row-center-gap12">
                            ${typeof openThreadApiLogin === "function" ? `<button type="button" id="s1p-thread-api-login-btn" class="s1p-btn s1p-thread-api-login-btn${threadApiLoggedIn ? " s1p-hidden" : ""}">App 登录</button><span id="s1p-thread-api-login-status" class="s1p-thread-api-login-status${threadApiLoggedIn ? "" : " s1p-hidden"}">已登录</span>${typeof logoutThreadApi === "function" ? `<button type="button" id="s1p-thread-api-logout-btn" class="s1p-btn s1p-thread-api-logout-btn${threadApiLoggedIn ? "" : " s1p-hidden"}">登出并清理</button>` : ""}` : ""}
                            <label class="s1p-switch"><input type="checkbox" id="s1p-restoreBlockedContent" class="s1p-settings-checkbox" data-setting="restoreBlockedContent" ${settings.restoreBlockedContent ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                        </div>
                    </div>

                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-enableReadProgress">启用阅读进度跟踪</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-enableReadProgress" data-feature="enableReadProgress" class="s1p-feature-toggle" ${settings.enableReadProgress ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div class="s1p-feature-content ${settings.enableReadProgress ? "expanded" : ""
          }">
                      <div class="s1p-settings-sub-group">
                        <div class="s1p-settings-item" id="s1p-showReadIndicator-container">
                            <label class="s1p-settings-label" for="s1p-showReadIndicator">显示“当前阅读位置”浮动标识</label>
                            <label class="s1p-switch"><input type="checkbox" id="s1p-showReadIndicator" class="s1p-settings-checkbox" data-setting="showReadIndicator" ${settings.showReadIndicator ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                        </div>
                        <div class="s1p-settings-item" id="s1p-cleanupModeContainer">
                            <label class="s1p-settings-label">阅读记录清理方式</label>
                            <div class="s1p-flex-row-center-gap12">
                                <div id="s1p-cleanupMode-control" class="s1p-segmented-control">
                                    <div class="s1p-segmented-control-slider"></div>
                                    <div class="s1p-segmented-control-option ${settings.cleanupMode === 'auto' ? 'active' : ''}" data-value="auto">自动</div>
                                    <div class="s1p-segmented-control-option ${settings.cleanupMode === 'manual' ? 'active' : ''}" data-value="manual">手动</div>
                                </div>
                                <button id="s1p-open-progress-detail-btn" class="s1p-btn s1p-progress-detail-btn ${settings.cleanupMode === 'manual' ? '' : 's1p-hidden'}">
                                    ${SVG_ICON_GRID}
                                    阅读记录详情
                                </button>
                            </div>
                        </div>
                        <div class="s1p-settings-item s1p-auto-cleanup-options s1p-settings-item-auto-cleanup ${settings.cleanupMode === 'auto' ? '' : 's1p-hidden'}" id="s1p-readingProgressCleanupContainer">
                            <label class="s1p-settings-label s1p-settings-label-indent16">自动清理超过以下时间的阅读记录</label>
                            <div id="s1p-readingProgressCleanupDays-control" class="s1p-segmented-control">
                                <div class="s1p-segmented-control-slider"></div>
                                <div class="s1p-segmented-control-option ${settings.readingProgressCleanupDays == 30 ? 'active' : ''}" data-value="30">1个月</div>
                                <div class="s1p-segmented-control-option ${settings.readingProgressCleanupDays == 90 ? 'active' : ''}" data-value="90">3个月</div>
                                <div class="s1p-segmented-control-option ${settings.readingProgressCleanupDays == 180 ? 'active' : ''}" data-value="180">6个月</div>
                                <div class="s1p-segmented-control-option ${settings.readingProgressCleanupDays == 0 ? 'active' : ''}" data-value="0">永不</div>
                            </div>
                        </div>
                      </div>
                    </div>
                     <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-hideImagesByDefault">默认隐藏帖子图片</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-hideImagesByDefault" class="s1p-settings-checkbox" data-setting="hideImagesByDefault" ${settings.hideImagesByDefault ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-useS1PlusImageViewer">所有帖子图片使用 S1 Plus 查看器（替代论坛原生查看器）</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-useS1PlusImageViewer" class="s1p-settings-checkbox" data-setting="useS1PlusImageViewer" ${settings.useS1PlusImageViewer ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div class="s1p-settings-sub-group s1p-image-viewer-default-mode-group">
                        <div class="s1p-settings-item">
                            <label class="s1p-settings-label" for="s1p-imageViewerDefaultMode-control">S1 Plus 查看器打开图片默认模式</label>
                            <div id="s1p-imageViewerDefaultMode-control" class="s1p-segmented-control">
                                <div class="s1p-segmented-control-slider"></div>
                                <div class="s1p-segmented-control-option ${imageViewerDefaultMode === "full" ? "active" : ""}" data-value="full">完整显示</div>
                                <div class="s1p-segmented-control-option ${imageViewerDefaultMode === "original" ? "active" : ""}" data-value="original">原始大小</div>
                                <div class="s1p-segmented-control-option ${imageViewerDefaultMode === "max-width" ? "active" : ""}" data-value="max-width">放大显示</div>
                            </div>
                        </div>
                        <p class="s1p-setting-desc s1p-image-viewer-default-mode-desc"><strong>完整显示</strong>会完整适配可视区域；<strong>原始大小</strong>按原图宽度显示，不放大、不拉伸；<strong>放大显示</strong>会以铺满宽度为 100% 调整默认宽度（竖图可能需要滚动）。</p>
                        <div id="s1p-imageViewerDefaultZoomScaleContainer" class="s1p-image-viewer-default-scale-range ${imageViewerDefaultMode !== "max-width" ? "s1p-hidden" : ""}">
                            <div class="s1p-range-control">
                                <div class="s1p-range-control-head">
                                    <label id="s1p-imageViewerDefaultZoomScaleLabel" class="s1p-range-label" for="s1p-imageViewerDefaultZoomScaleSlider">${imageViewerDefaultZoomScaleConfig.label}</label>
                                    <div class="s1p-range-actions">
                                        <output id="s1p-imageViewerDefaultZoomScaleValue" class="s1p-range-value" for="s1p-imageViewerDefaultZoomScaleSlider">${imageViewerDefaultZoomScaleConfig.output}</output>
                                        <button id="s1p-imageViewerDefaultZoomScaleResetBtn" type="button" class="s1p-btn s1p-range-reset-btn">恢复默认</button>
                                    </div>
                                </div>
                                <input
                                  type="range"
                                  id="s1p-imageViewerDefaultZoomScaleSlider"
                                  class="s1p-range-input"
                                  min="${imageViewerDefaultZoomScaleConfig.min}"
                                  max="${imageViewerDefaultZoomScaleConfig.max}"
                                  step="${imageViewerDefaultZoomScaleConfig.step}"
                                  value="${imageViewerDefaultZoomScaleConfig.value}"
                                  data-s1p-setting-key="${imageViewerDefaultZoomScaleConfig.settingKey}"
                                  style="--s1p-range-progress: ${imageViewerDefaultZoomScaleProgress}%"
                                  aria-labelledby="s1p-imageViewerDefaultZoomScaleLabel"
                                  aria-describedby="s1p-imageViewerDefaultZoomScaleDesc"
                                >
                                <p id="s1p-imageViewerDefaultZoomScaleDesc" class="s1p-range-desc">${imageViewerDefaultZoomScaleConfig.desc}</p>
                            </div>
                        </div>
                    </div>
                    <div class="s1p-settings-sub-group s1p-image-viewer-wheel-group">
                        <div class="s1p-settings-item" id="s1p-imageViewerWheelModeContainer">
                            <label class="s1p-settings-label" for="s1p-imageViewerWheelMode-control">S1 Plus 查看器鼠标滚轮行为</label>
                            <div id="s1p-imageViewerWheelMode-control" class="s1p-segmented-control">
                                <div class="s1p-segmented-control-slider"></div>
                                <div class="s1p-segmented-control-option ${imageViewerWheelMode === S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM ? "active" : ""}" data-value="${S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM}">调整缩放比例</div>
                                <div class="s1p-segmented-control-option ${imageViewerWheelMode === S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL ? "active" : ""}" data-value="${S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL}">上下滚动页面</div>
                            </div>
                        </div>
                        <div class="s1p-image-viewer-wheel-range">
                            <div class="s1p-range-control">
                                <div class="s1p-range-control-head">
                                    <label id="s1p-imageViewerWheelStepLabel" class="s1p-range-label" for="s1p-imageViewerWheelStepSlider">${imageViewerWheelSliderConfig.label}</label>
                                    <div class="s1p-range-actions">
                                        <output id="s1p-imageViewerWheelStepValue" class="s1p-range-value" for="s1p-imageViewerWheelStepSlider">${imageViewerWheelSliderConfig.output}</output>
                                        <button id="s1p-imageViewerWheelStepResetBtn" type="button" class="s1p-btn s1p-range-reset-btn">恢复默认</button>
                                    </div>
                                </div>
                                <input
                                  type="range"
                                  id="s1p-imageViewerWheelStepSlider"
                                  class="s1p-range-input"
                                  min="${imageViewerWheelSliderConfig.min}"
                                  max="${imageViewerWheelSliderConfig.max}"
                                  step="${imageViewerWheelSliderConfig.step}"
                                  value="${imageViewerWheelSliderConfig.value}"
                                  data-s1p-setting-key="${imageViewerWheelSliderConfig.settingKey}"
                                  style="--s1p-range-progress: ${imageViewerWheelSliderProgress}%"
                                  aria-labelledby="s1p-imageViewerWheelStepLabel"
                                  aria-describedby="s1p-imageViewerWheelStepDesc"
                                >
                                <p id="s1p-imageViewerWheelStepDesc" class="s1p-range-desc">${imageViewerWheelSliderConfig.desc}</p>
                            </div>
                        </div>
                    </div>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-limitImagesBySize">\u9650\u5236\u8d85\u5927\u56fe\u7247\u5c3a\u5bf8\uff08\u70b9\u51fb\u67e5\u770b\u539f\u56fe\uff09</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-limitImagesBySize" class="s1p-settings-checkbox" data-setting="limitImagesBySize" ${settings.limitImagesBySize ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div id="s1p-image-size-limit-panel" class="s1p-image-size-limit-panel ${settings.limitImagesBySize ? "is-enabled" : ""}">
                        <div class="s1p-image-size-limit-header">
                            <p class="s1p-setting-desc">超过阈值的图片会按比例缩放，点击可查看原图（由上方查看器开关决定使用 S1 Plus 或论坛原生）。</p>
                            <button id="s1p-image-size-reset-btn" type="button" class="s1p-btn">\u6062\u590d\u9ed8\u8ba4</button>
                        </div>
                        <div class="s1p-settings-sub-group s1p-image-size-limit-controls">
                            <div class="s1p-image-size-limit-grid">
                                <div class="s1p-image-size-limit-field">
                                    <label class="s1p-settings-label" for="s1p-imagePreviewMaxWidth">\u6700\u5927\u5bbd\u5ea6</label>
                                    <div class="s1p-image-size-limit-input-wrap">
                                        <input type="number" id="s1p-imagePreviewMaxWidth" class="s1p-input s1p-image-size-limit-input" data-setting="imagePreviewMaxWidth" min="${IMAGE_PREVIEW_LIMIT_MIN}" max="${IMAGE_PREVIEW_LIMIT_MAX}" step="1" value="${settings.imagePreviewMaxWidth}">
                                        <span class="s1p-image-size-limit-unit">px</span>
                                    </div>
                                </div>
                                <div class="s1p-image-size-limit-field">
                                    <label class="s1p-settings-label" for="s1p-imagePreviewMaxHeight">\u6700\u5927\u9ad8\u5ea6</label>
                                    <div class="s1p-image-size-limit-input-wrap">
                                        <input type="number" id="s1p-imagePreviewMaxHeight" class="s1p-input s1p-image-size-limit-input" data-setting="imagePreviewMaxHeight" min="${IMAGE_PREVIEW_LIMIT_MIN}" max="${IMAGE_PREVIEW_LIMIT_MAX}" step="1" value="${settings.imagePreviewMaxHeight}">
                                        <span class="s1p-image-size-limit-unit">px</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="s1p-settings-group s1p-link-open-mode-section">
                        <div class="s1p-settings-group-head">
                            <div class="s1p-settings-group-title s1p-settings-group-title-with-help">
                                <span>链接打开方式</span>
                                <button id="s1p-link-open-mode-help-btn" type="button" class="s1p-help-icon-btn" aria-label="查看链接打开方式说明">${SVG_ICON_HELP_CIRCLE}</button>
                            </div>
                            <button id="s1p-reset-open-in-new-tab-settings-btn" type="button" class="s1p-btn">恢复默认</button>
                        </div>
                        <div class="s1p-link-open-mode-group">
                            ${openModeControlsHtml}
                        </div>
                    </div>
                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">界面与个性化</div>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-recommendS1Nux">推荐 S1 NUX 安装</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-recommendS1Nux" class="s1p-settings-checkbox" data-setting="recommendS1Nux" ${settings.recommendS1Nux ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <p class="s1p-setting-desc">S1 Plus 与 S1 NUX 论坛美化扩展搭配使用效果更佳。开启后，若检测到您未安装 S1 NUX，脚本会适时弹出对话框进行推荐。</p>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-enhanceFloatingControls">使用 S1 Plus 增强型悬浮控件</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-enhanceFloatingControls" class="s1p-settings-checkbox" data-setting="enhanceFloatingControls" ${settings.enhanceFloatingControls ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <p class="s1p-setting-desc">开启后，将使用脚本提供的全新悬停展开式控件；关闭则恢复使用论坛原生的滚动控件。</p>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-changeLogoLink">修改论坛 Logo 链接（指向论坛首页）</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-changeLogoLink" class="s1p-settings-checkbox" data-setting="changeLogoLink" ${settings.changeLogoLink ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>
                    <div class="s1p-settings-item">
                        <label class="s1p-settings-label" for="s1p-hideBlacklistTip">隐藏已屏蔽用户发言的黄条提示</label>
                        <label class="s1p-switch"><input type="checkbox" id="s1p-hideBlacklistTip" class="s1p-settings-checkbox" data-setting="hideBlacklistTip" ${settings.hideBlacklistTip ? "checked" : ""
          }><span class="s1p-slider"></span></label>
                    </div>

	                    <div class="s1p-settings-item">
	                        <label class="s1p-settings-label" for="s1p-customTitleSuffix">自定义标题后缀</label>
	                        <input type="text" id="s1p-customTitleSuffix" class="s1p-input" data-setting="customTitleSuffix" value="${escapeAttr(settings.customTitleSuffix || "")
          }" autocomplete="off">
	                    </div>
	                </div>
            </div>
        </div>`;

        const tabContent = tabs["general-settings"];
        const resetOpenInNewTabSettingsBtn = tabContent.querySelector(
          "#s1p-reset-open-in-new-tab-settings-btn"
        );
        const linkOpenModeHelpBtn = tabContent.querySelector(
          "#s1p-link-open-mode-help-btn"
        );
        if (linkOpenModeHelpBtn) {
          setTemplateTooltip(
            linkOpenModeHelpBtn,
            LINK_OPEN_MODE_HELP_TOOLTIP_TEXT,
            LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG
          );
        }
        const hideSystemBlockedPostsHelpBtn = tabContent.querySelector(
          "#s1p-hide-system-blocked-posts-help-btn"
        );
        if (hideSystemBlockedPostsHelpBtn) {
          setTemplateTooltip(
            hideSystemBlockedPostsHelpBtn,
            HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_TEXT,
            HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_CONFIG
          );
        }
        const restoreBlockedContentHelpBtn = tabContent.querySelector(
          "#s1p-restore-blocked-content-help-btn"
        );
        if (restoreBlockedContentHelpBtn) {
          setTemplateTooltip(
            restoreBlockedContentHelpBtn,
            RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_TEXT,
            RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_CONFIG
          );
        }
        if (resetOpenInNewTabSettingsBtn) {
          resetOpenInNewTabSettingsBtn.addEventListener("click", (event) => {
            event.preventDefault();
            const currentSettings = getSettingsForWrite();
            currentSettings.openInNewTab = {
              ...currentSettings.openInNewTab,
              ...defaultSettings.openInNewTab,
            };
            saveSettings(currentSettings);
            applyGlobalLinkBehavior();
            removeProgressJumpButtons();
            if (
              currentSettings.enableGeneralSettings === true &&
              currentSettings.enableReadProgress === true
            ) {
              addProgressJumpButtons();
            }
            renderGeneralSettingsTab();
            showSettingsMessage("“链接打开方式”已恢复默认。", true);
          });
        }

        const moveSlider = (control, skipAnimation = false) => {
          if (!control) return;
          requestAnimationFrame(() => {
            const slider = control.querySelector(".s1p-segmented-control-slider");
            const activeOption = control.querySelector(
              ".s1p-segmented-control-option.active"
            );
            if (
              slider &&
              activeOption &&
              activeOption.offsetWidth > 0 &&
              activeOption.offsetParent !== null
            ) {
              if (skipAnimation) {
                slider.style.transition = "none";
              }
              slider.style.width = `${activeOption.offsetWidth}px`;
              slider.style.transform = `translateX(${activeOption.offsetLeft}px)`;

              if (skipAnimation) {
                // Force reflow
                void slider.offsetWidth;
                // Restore transition next frame to ensure it doesn't animate the initial state
                requestAnimationFrame(() => {
                  slider.style.transition = "";
                });
              }
            } else if (slider && activeOption) {
              setTimeout(() => moveSlider(control, skipAnimation), 100);
            }
          });
        };
        const setOpenModeOption = (control, modeValue) => {
          if (!control) return;
          control
            .querySelectorAll(".s1p-segmented-control-option")
            .forEach((opt) => opt.classList.remove("active"));
          const targetOption = control.querySelector(
            `.s1p-segmented-control-option[data-value="${modeValue}"]`
          );
          if (targetOption) {
            targetOption.classList.add("active");
          }
          moveSlider(control);
        };
        const applyOpenModeToSettings = (settingsForWrite, openKey, backgroundKey, mode) => {
          if (
            !settingsForWrite.openInNewTab ||
            typeof settingsForWrite.openInNewTab !== "object"
          ) {
            settingsForWrite.openInNewTab = { ...defaultSettings.openInNewTab };
          }
          if (mode === "background") {
            settingsForWrite.openInNewTab[openKey] = true;
            settingsForWrite.openInNewTab[backgroundKey] = true;
            return;
          }
          if (mode === "foreground") {
            settingsForWrite.openInNewTab[openKey] = true;
            settingsForWrite.openInNewTab[backgroundKey] = false;
            return;
          }
          settingsForWrite.openInNewTab[openKey] = false;
          settingsForWrite.openInNewTab[backgroundKey] = false;
        };
        const bindOpenModeControl = (
          controlId,
          openKey,
          backgroundKey,
          { disabled = false } = {}
        ) => {
          const control = tabContent.querySelector(`#${controlId}`);
          if (!control) {
            return;
          }
          moveSlider(control, true);
          if (disabled) {
            return;
          }
          control.addEventListener("click", (event) => {
            const option = event.target.closest(".s1p-segmented-control-option");
            if (!option || option.classList.contains("active")) {
              return;
            }
            const mode = option.dataset.value;
            const nextSettings = getSettingsForWrite();
            applyOpenModeToSettings(nextSettings, openKey, backgroundKey, mode);
            saveSettings(nextSettings);
            setOpenModeOption(control, mode);
            applySettingsRuntimeEffectsForPaths({
              changedPaths: [
                `openInNewTab.${openKey}`,
                `openInNewTab.${backgroundKey}`,
              ],
              settings: getSettings(),
              source: "settings_modal",
            });
          });
        };
        OPEN_IN_NEW_TAB_CONTROL_CONFIGS.forEach((config) => {
          bindOpenModeControl(
            `s1p-openMode-${config.key}-control`,
            config.key,
            config.backgroundKey,
            {
              disabled: config.key === "progress" && !isReadProgressEnabled,
            }
          );
        });
        const imageViewerDefaultModeControl = tabContent.querySelector(
          "#s1p-imageViewerDefaultMode-control"
        );
        const imageViewerDefaultZoomScaleContainer = tabContent.querySelector(
          "#s1p-imageViewerDefaultZoomScaleContainer"
        );
        const imageViewerDefaultZoomScaleSlider = tabContent.querySelector(
          "#s1p-imageViewerDefaultZoomScaleSlider"
        );
        const imageViewerDefaultZoomScaleValue = tabContent.querySelector(
          "#s1p-imageViewerDefaultZoomScaleValue"
        );
        const imageViewerDefaultZoomScaleDesc = tabContent.querySelector(
          "#s1p-imageViewerDefaultZoomScaleDesc"
        );
        const imageViewerDefaultZoomScaleResetBtn = tabContent.querySelector(
          "#s1p-imageViewerDefaultZoomScaleResetBtn"
        );
        const withImageViewerDefaultZoomScaleValue = (config, rawValue) => {
          const value = normalizeBoundedIntegerValue(
            rawValue,
            config.value,
            config.min,
            config.max
          );
          return {
            ...config,
            value,
            output: `${value}%`,
            desc:
              value === S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT
                ? "默认放大显示会按铺满宽度打开；顶部百分比显示图片实际缩放。"
                : `默认放大显示会按铺满宽度的 ${value}% 打开；顶部百分比显示图片实际缩放。`,
          };
        };
        const syncImageViewerDefaultZoomScaleSlider = ({
          valueOverride = null,
        } = {}) => {
          if (!imageViewerDefaultZoomScaleSlider) {
            return;
          }
          let config = getImageViewerDefaultZoomScaleConfig(getSettings());
          if (valueOverride !== null) {
            config = withImageViewerDefaultZoomScaleValue(config, valueOverride);
          }
          imageViewerDefaultZoomScaleSlider.min = String(config.min);
          imageViewerDefaultZoomScaleSlider.max = String(config.max);
          imageViewerDefaultZoomScaleSlider.step = String(config.step);
          imageViewerDefaultZoomScaleSlider.value = String(config.value);
          imageViewerDefaultZoomScaleSlider.dataset.s1pSettingKey =
            config.settingKey;
          if (imageViewerDefaultZoomScaleValue) {
            imageViewerDefaultZoomScaleValue.textContent = config.output;
          }
          if (imageViewerDefaultZoomScaleDesc) {
            imageViewerDefaultZoomScaleDesc.textContent = config.desc;
          }
          syncS1pRangeInputProgress(imageViewerDefaultZoomScaleSlider);
        };
        const syncImageViewerDefaultZoomScaleVisibility = (
          mode = s1pSettingsSemantics.normalizeImageViewerDefaultMode(
            getSettings().imageViewerDefaultMode
          )
        ) => {
          if (!imageViewerDefaultZoomScaleContainer) {
            return;
          }
          imageViewerDefaultZoomScaleContainer.classList.toggle(
            "s1p-hidden",
            mode !== "max-width"
          );
        };
        if (imageViewerDefaultModeControl) {
          moveSlider(imageViewerDefaultModeControl, true);
          syncImageViewerDefaultZoomScaleVisibility(imageViewerDefaultMode);
          imageViewerDefaultModeControl.addEventListener("click", (event) => {
            const option = event.target.closest(".s1p-segmented-control-option");
            if (!option || option.classList.contains("active")) {
              return;
            }
            const modeValue =
              s1pSettingsSemantics.normalizeImageViewerDefaultMode(
                option.dataset.value
              );
            const currentSettings = getSettingsForWrite();
            currentSettings.imageViewerDefaultMode = modeValue;
            saveSettings(currentSettings);
            imageViewerDefaultModeControl
              .querySelectorAll(".s1p-segmented-control-option")
              .forEach((opt) => opt.classList.remove("active"));
            option.classList.add("active");
            moveSlider(imageViewerDefaultModeControl);
            syncImageViewerDefaultZoomScaleVisibility(modeValue);
            applySettingsRuntimeEffectsForPaths({
              changedPaths: ["imageViewerDefaultMode"],
              settings: getSettings(),
              source: "settings_modal",
            });
          });
        }
        if (imageViewerDefaultZoomScaleSlider) {
          syncImageViewerDefaultZoomScaleSlider();
          imageViewerDefaultZoomScaleSlider.addEventListener("input", () => {
            syncImageViewerDefaultZoomScaleSlider({
              valueOverride: imageViewerDefaultZoomScaleSlider.value,
            });
          });
          imageViewerDefaultZoomScaleSlider.addEventListener("change", () => {
            const settingKey =
              imageViewerDefaultZoomScaleSlider.dataset.s1pSettingKey;
            if (settingKey !== "imageViewerDefaultZoomScalePercent") {
              return;
            }
            const currentSettings = getSettingsForWrite();
            currentSettings[settingKey] = parseInt(
              imageViewerDefaultZoomScaleSlider.value,
              10
            );
            saveSettings(currentSettings);
            syncImageViewerDefaultZoomScaleSlider();
            applySettingsRuntimeEffectsForPaths({
              changedPaths: ["imageViewerDefaultZoomScalePercent"],
              settings: getSettings(),
              source: "settings_modal",
            });
          });
        }
        if (imageViewerDefaultZoomScaleResetBtn) {
          imageViewerDefaultZoomScaleResetBtn.addEventListener(
            "click",
            (event) => {
              event.preventDefault();
              const currentSettings = getSettingsForWrite();
              currentSettings.imageViewerDefaultZoomScalePercent =
                S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT;
              saveSettings(currentSettings);
              syncImageViewerDefaultZoomScaleSlider();
              applySettingsRuntimeEffectsForPaths({
                changedPaths: ["imageViewerDefaultZoomScalePercent"],
                settings: getSettings(),
                source: "settings_modal",
              });
              showSettingsMessage("铺满宽度比例已恢复默认。", true);
            }
          );
        }
        const imageViewerWheelModeControl = tabContent.querySelector(
          "#s1p-imageViewerWheelMode-control"
        );
        const imageViewerWheelStepSlider = tabContent.querySelector(
          "#s1p-imageViewerWheelStepSlider"
        );
        const imageViewerWheelStepLabel = tabContent.querySelector(
          "#s1p-imageViewerWheelStepLabel"
        );
        const imageViewerWheelStepValue = tabContent.querySelector(
          "#s1p-imageViewerWheelStepValue"
        );
        const imageViewerWheelStepDesc = tabContent.querySelector(
          "#s1p-imageViewerWheelStepDesc"
        );
        const imageViewerWheelStepResetBtn = tabContent.querySelector(
          "#s1p-imageViewerWheelStepResetBtn"
        );
        const withImageViewerWheelSliderValue = (config, mode, rawValue) => {
          const value = normalizeBoundedIntegerValue(
            rawValue,
            config.value,
            config.min,
            config.max
          );
          return {
            ...config,
            value,
            output: `${value}%`,
            desc:
              normalizeS1pImageViewerWheelMode(mode) ===
              S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL
                ? `滚动幅度约 ${value}% 可视高度，并会按鼠标或触控板信号自动折算。`
                : `缩放幅度约 ${value}%，并会按鼠标或触控板信号自动折算。`,
          };
        };
        const syncImageViewerWheelSlider = (
          mode = getSettings().imageViewerWheelMode,
          { valueOverride = null } = {}
        ) => {
          if (!imageViewerWheelStepSlider) {
            return;
          }
          const normalizedMode = normalizeS1pImageViewerWheelMode(mode);
          const latestSettings = getSettings();
          let config = getImageViewerWheelSliderConfig(
            normalizedMode,
            latestSettings
          );
          if (valueOverride !== null) {
            config = withImageViewerWheelSliderValue(
              config,
              normalizedMode,
              valueOverride
            );
          }
          imageViewerWheelStepSlider.min = String(config.min);
          imageViewerWheelStepSlider.max = String(config.max);
          imageViewerWheelStepSlider.step = String(config.step);
          imageViewerWheelStepSlider.value = String(config.value);
          imageViewerWheelStepSlider.dataset.s1pSettingKey = config.settingKey;
          if (imageViewerWheelStepLabel) {
            imageViewerWheelStepLabel.textContent = config.label;
          }
          if (imageViewerWheelStepValue) {
            imageViewerWheelStepValue.textContent = config.output;
          }
          if (imageViewerWheelStepDesc) {
            imageViewerWheelStepDesc.textContent = config.desc;
          }
          syncS1pRangeInputProgress(imageViewerWheelStepSlider);
        };
        if (imageViewerWheelModeControl) {
          moveSlider(imageViewerWheelModeControl, true);
          imageViewerWheelModeControl.addEventListener("click", (event) => {
            const option = event.target.closest(".s1p-segmented-control-option");
            if (!option || option.classList.contains("active")) {
              return;
            }
            const modeValue = normalizeS1pImageViewerWheelMode(option.dataset.value);
            const currentSettings = getSettingsForWrite();
            currentSettings.imageViewerWheelMode = modeValue;
            saveSettings(currentSettings);
            imageViewerWheelModeControl
              .querySelectorAll(".s1p-segmented-control-option")
              .forEach((opt) => opt.classList.remove("active"));
            option.classList.add("active");
            moveSlider(imageViewerWheelModeControl);
            syncImageViewerWheelSlider(modeValue);
          });
        }
        if (imageViewerWheelStepSlider) {
          syncImageViewerWheelSlider(imageViewerWheelMode);
          imageViewerWheelStepSlider.addEventListener("input", () => {
            syncImageViewerWheelSlider(getSettings().imageViewerWheelMode, {
              valueOverride: imageViewerWheelStepSlider.value,
            });
          });
          imageViewerWheelStepSlider.addEventListener("change", () => {
            const settingKey = imageViewerWheelStepSlider.dataset.s1pSettingKey;
            if (
              settingKey !== "imageViewerWheelZoomStepPercent" &&
              settingKey !== "imageViewerWheelScrollStepPercent"
            ) {
              return;
            }
            const currentSettings = getSettingsForWrite();
            currentSettings[settingKey] = parseInt(
              imageViewerWheelStepSlider.value,
              10
            );
            saveSettings(currentSettings);
            syncImageViewerWheelSlider(getSettings().imageViewerWheelMode);
          });
        }
        if (imageViewerWheelStepResetBtn) {
          imageViewerWheelStepResetBtn.addEventListener("click", (event) => {
            event.preventDefault();
            const modeValue = normalizeS1pImageViewerWheelMode(
              getSettings().imageViewerWheelMode
            );
            const config = getImageViewerWheelSliderConfig(modeValue);
            const currentSettings = getSettingsForWrite();
            currentSettings[config.settingKey] =
              getImageViewerWheelDefaultStepPercent(modeValue);
            saveSettings(currentSettings);
            syncImageViewerWheelSlider(modeValue);
            showSettingsMessage(
              modeValue === S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL
                ? "滚轮滚动幅度已恢复默认。"
                : "滚轮缩放幅度已恢复默认。",
              true
            );
          });
        }

        const cleanupControl = tabs["general-settings"].querySelector(
          "#s1p-readingProgressCleanupDays-control"
        );
        if (cleanupControl) {
          moveSlider(cleanupControl, true);
          cleanupControl.addEventListener("click", (e) => {
            const target = e.target.closest(".s1p-segmented-control-option");
            if (!target || target.classList.contains("active")) return;
            const newValue = parseInt(target.dataset.value, 10);
            const currentSettings = getSettingsForWrite();
            currentSettings.readingProgressCleanupDays = newValue;
            saveSettings(currentSettings);
            // [FIX] 当设置为"永不"清理时，清除残留的清理标记
            if (newValue === 0) {
              clearPendingCleanupInfo();
            }
            cleanupControl
              .querySelectorAll(".s1p-segmented-control-option")
              .forEach((opt) => opt.classList.remove("active"));
            target.classList.add("active");
            moveSlider(cleanupControl);
          });
        }

        // 清理模式切换（自动/手动）
        const cleanupModeControl = tabs["general-settings"].querySelector(
          "#s1p-cleanupMode-control"
        );
        const autoCleanupOptions = tabs["general-settings"].querySelector(
          "#s1p-readingProgressCleanupContainer"
        );
        const progressDetailBtn = tabs["general-settings"].querySelector(
          "#s1p-open-progress-detail-btn"
        );

        if (cleanupModeControl) {
          moveSlider(cleanupModeControl, true);
          cleanupModeControl.addEventListener("click", (e) => {
            const target = e.target.closest(".s1p-segmented-control-option");
            if (!target || target.classList.contains("active")) return;
            const newMode = target.dataset.value;
            const currentSettings = getSettingsForWrite();
            currentSettings.cleanupMode = newMode;
            saveSettings(currentSettings);
            cleanupModeControl
              .querySelectorAll(".s1p-segmented-control-option")
              .forEach((opt) => opt.classList.remove("active"));
            target.classList.add("active");
            moveSlider(cleanupModeControl);

            // 显示/隐藏对应的选项
            if (newMode === "auto") {
              autoCleanupOptions?.classList.remove("s1p-hidden");
              progressDetailBtn?.classList.add("s1p-hidden");
            } else {
              autoCleanupOptions?.classList.add("s1p-hidden");
              progressDetailBtn?.classList.remove("s1p-hidden");
              // [FIX] 切换到手动模式时，清除残留的自动清理标记，防止误触发自动推送逻辑
              clearPendingCleanupInfo();
            }
          });
        }

        // 打开阅读记录详情按钮
        const openProgressDetailBtn = tabs["general-settings"].querySelector(
          "#s1p-open-progress-detail-btn"
        );
        if (openProgressDetailBtn) {
          openProgressDetailBtn.addEventListener("click", () => {
            createReadingProgressDetailModal();
          });
        }
        const imageSizeLimitPanel = tabs["general-settings"].querySelector(
          "#s1p-image-size-limit-panel"
        );
        const imageSizeLimitToggle = tabs["general-settings"].querySelector(
          "#s1p-limitImagesBySize"
        );
        if (imageSizeLimitToggle && imageSizeLimitPanel) {
          imageSizeLimitToggle.addEventListener("change", (event) => {
            imageSizeLimitPanel.classList.toggle(
              "is-enabled",
              event.target.checked === true
            );
          });
        }
        const imageSizeResetButton = tabs["general-settings"].querySelector(
          "#s1p-image-size-reset-btn"
        );
        if (imageSizeResetButton) {
          imageSizeResetButton.addEventListener("click", (event) => {
            event.preventDefault();
            const currentSettings = getSettingsForWrite();
            currentSettings.imagePreviewMaxWidth = IMAGE_PREVIEW_DEFAULT_WIDTH;
            currentSettings.imagePreviewMaxHeight = IMAGE_PREVIEW_DEFAULT_HEIGHT;
            saveSettings(currentSettings);
            const latestSettings = getSettings();
            const widthInput = tabs["general-settings"].querySelector(
              "#s1p-imagePreviewMaxWidth"
            );
            const heightInput = tabs["general-settings"].querySelector(
              "#s1p-imagePreviewMaxHeight"
            );
            if (widthInput) {
              widthInput.value = String(latestSettings.imagePreviewMaxWidth);
            }
            if (heightInput) {
              heightInput.value = String(latestSettings.imagePreviewMaxHeight);
            }
            applyImageSizeLimits();
            showSettingsMessage(
              "已恢复默认大图限制：800 × 1200 px。",
              true
            );
          });
        }
        updateThreadApiLoginControls(tabs["general-settings"]);
      };
      const renderNavSettingsTab = () => {
        markSettingsTabRendered("nav-settings");
        setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS, false);
        const settings = getSettings();
        tabs["nav-settings"].innerHTML = `
        ${buildPrimaryFeatureToggleHtml({
            id: "s1p-enableNavCustomization",
            featureKey: "enableNavCustomization",
            label: "启用自定义导航栏",
            checked: settings.enableNavCustomization,
          })}
        <div class="s1p-feature-content ${settings.enableNavCustomization ? "expanded" : ""
          }">
            <div>
                <div class="s1p-settings-group">
                    <div class="s1p-settings-group-title">导航链接编辑器</div>
                    ${buildListSummaryHtml(
                        "s1p-nav-link-summary",
                        Array.isArray(settings.customNavLinks)
                          ? settings.customNavLinks.length
                          : 0,
                        "个导航链接"
  	                    )}
	                    <div class="s1p-list s1p-nav-editor-list"></div>
	                    <div class="s1p-editor-footer">
	                        <div class="s1p-nav-editor-actions">
	                            <button id="s1p-nav-add-btn" class="s1p-btn">添加新链接</button>
	                            <button id="s1p-settings-save-btn" class="s1p-btn">保存设置</button>
	                        </div>
                        <button id="s1p-nav-restore-btn" class="s1p-btn s1p-red-btn">恢复默认导航</button>
                    </div>
                </div>
            </div>
        </div>`;

        const navListContainer = tabs["nav-settings"].querySelector(
          ".s1p-nav-editor-list"
        );
        const createNavEditorItem = (index, name = "", href = "") => {
          const item = document.createElement("div");
          item.className = "s1p-editor-item";
          item.draggable = true;
          item.dataset.index = String(index ?? "");
          item.style.gridTemplateColumns = "auto 1fr 1fr auto";
          item.style.userSelect = "none";

          const dragHandle = document.createElement("div");
          dragHandle.className = "s1p-drag-handle";
          dragHandle.textContent = "::";

          const nameInput = document.createElement("input");
          nameInput.type = "text";
          nameInput.className = "s1p-input s1p-nav-name";
          nameInput.placeholder = "名称";
          nameInput.autocomplete = "off";
          nameInput.value = String(name ?? "");

          const hrefInput = document.createElement("input");
          hrefInput.type = "text";
          hrefInput.className = "s1p-input s1p-nav-href";
          hrefInput.placeholder = "链接";
          hrefInput.autocomplete = "off";
          hrefInput.value = String(href ?? "");

          const controls = document.createElement("div");
          controls.className = "s1p-editor-item-controls";

          const deleteBtn = document.createElement("button");
          deleteBtn.className = "s1p-editor-btn s1p-delete-button";
          deleteBtn.dataset.action = "delete";
          setCustomTooltip(deleteBtn, "删除链接");
          controls.appendChild(deleteBtn);

          item.appendChild(dragHandle);
          item.appendChild(nameInput);
          item.appendChild(hrefInput);
          item.appendChild(controls);
          return item;
        };

        const renderNavList = (links) => {
          navListContainer.textContent = "";
          const safeLinks = Array.isArray(links) ? links : [];
          safeLinks.forEach((link, index) => {
            navListContainer.appendChild(
              createNavEditorItem(index, link.name || "", link.href || "")
            );
          });
          setListSummaryText("s1p-nav-link-summary", safeLinks.length, "个导航链接");
        };

        renderNavList(settings.customNavLinks);
        navListContainer.addEventListener("input", (e) => {
          const target = e.target;
          if (
            target &&
            (target.classList.contains("s1p-nav-name") ||
              target.classList.contains("s1p-nav-href"))
          ) {
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS, true);
          }
        });

        let draggedItem = null;
        navListContainer.addEventListener("dragstart", (e) => {
          if (e.target.classList.contains("s1p-editor-item")) {
            draggedItem = e.target;
            setTimeout(() => {
              e.target.classList.add("s1p-dragging");
            }, 0);
          }
        });
        navListContainer.addEventListener("dragend", (e) => {
          if (draggedItem) {
            draggedItem.classList.remove("s1p-dragging");
            draggedItem = null;
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS, true);
          }
        });
        navListContainer.addEventListener("dragover", (e) => {
          e.preventDefault();
          if (!draggedItem) return;

          const container = e.currentTarget;
          const otherItems = [
            ...container.querySelectorAll(".s1p-editor-item:not(.s1p-dragging)"),
          ];
          const nextSibling = otherItems.find((item) => {
            const rect = item.getBoundingClientRect();
            return e.clientY < rect.top + rect.height / 2;
          });

          if (nextSibling) {
            container.insertBefore(draggedItem, nextSibling);
          } else {
            container.appendChild(draggedItem);
          }
        });
        handleNavSettingsPanelClick = (e) => {
          const panel = tabs["nav-settings"];
          const target = e.target;
          if (!(panel instanceof Element) || !panel.contains(target)) {
            return false;
          }
          if (target.id === "s1p-nav-add-btn") {
            const newItem = createNavEditorItem(`new_${Date.now()}`, "", "");
            newItem.querySelector(".s1p-nav-name").placeholder = "新链接";
            newItem.querySelector(".s1p-nav-href").placeholder = "forum.php";
            navListContainer.appendChild(newItem);
            setListSummaryText(
              "s1p-nav-link-summary",
              navListContainer.querySelectorAll(".s1p-editor-item").length,
              "个导航链接"
            );
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS, true);
            return true;
          }
          if (target.closest(".s1p-delete-button")) {
            const item = target.closest(".s1p-editor-item");
            if (!item) {
              return true;
            }
            const name =
              item.querySelector(".s1p-nav-name").value.trim() || "未命名链接";
            const safeNameForHtml = escapeHTML(name);
            createSettingsConfirmationModal(
              "确认删除该导航链接吗？",
              `链接名称：${safeNameForHtml}<br>此操作仅在 UI 上移除，需要点击下方的“保存设置”按钮才会真正生效。`,
              () => {
                item.remove();
                setListSummaryText(
                  "s1p-nav-link-summary",
                  navListContainer.querySelectorAll(".s1p-editor-item").length,
                  "个导航链接"
                );
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS,
                  true
                );
                showSettingsMessage("链接已从列表移除。", true);
              },
              "确认删除",
              { allowSubtitleHtml: true }
            );
            return true;
          }
          if (target.id === "s1p-nav-restore-btn") {
            createSettingsConfirmationModal(
              "确认要恢复默认导航栏吗？",
              "您当前的自定义导航链接将被重置为脚本的默认设置。",
              () => {
                const currentSettings = getSettingsForWrite();
                currentSettings.enableNavCustomization =
                  defaultSettings.enableNavCustomization;
                currentSettings.customNavLinks = defaultSettings.customNavLinks;
                saveSettings(currentSettings);
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS,
                  false
                );
                renderNavSettingsTab();
                initializeNavbar();
                showSettingsMessage("导航栏已恢复为默认设置！", true);
              },
              "确认恢复"
            );
            return true;
          }
          if (target.id === "s1p-settings-save-btn") {
            const rawCustomNavLinks = Array.from(
              navListContainer.querySelectorAll(".s1p-editor-item")
            )
              .map((item) => ({
                name: item.querySelector(".s1p-nav-name").value.trim(),
                href: item.querySelector(".s1p-nav-href").value.trim(),
              }))
              .filter((l) => l.name && l.href);
            const normalizedCustomNavLinks = normalizeCustomNavLinks(
              rawCustomNavLinks
            );
            const newSettings = {
              ...getSettings(),
              enableNavCustomization: panel.querySelector("#s1p-enableNavCustomization")
                .checked,
              customNavLinks: normalizedCustomNavLinks,
            };
            saveSettings(newSettings);
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS, false);
            initializeNavbar();
            if (normalizedCustomNavLinks.length < rawCustomNavLinks.length) {
              showSettingsMessage("检测到不安全导航链接，已自动忽略。", false);
            }
            showSettingsMessage("设置已保存！", true);
            return true;
          }
          return false;
        };
      };

      let handleTabSliderLayoutChange = null;
      let tabSliderResizeObserver = null;
      let modalBodyContentResizeObserver = null;
      let observedModalBodyTabContent = null;
      let modalBodyObserverIgnoreCallbacks = 0;
      let modalBodyHeightAnimationTimer = 0;
      let modalBodyHeightReconcileRaf = 0;
      let modalBodyHeightPendingReconcile = false;
      let modalBodyHeightReconcileCooldownUntil = 0;
      let modalBodyHeightOriginalOverflowY = null;
      let modalBodyHeightTransitionHandler = null;
      const SETTINGS_MODAL_OPEN_ANIMATION_MS = 280;
      const SETTINGS_MODAL_ANIMATION_FALLBACK_GAP_MS = 80;
      const SETTINGS_MODAL_BODY_HEIGHT_ANIMATION_MS = 350;
      const SETTINGS_MODAL_BODY_HEIGHT_EPSILON_PX = 1;
      const SETTINGS_MODAL_BODY_HEIGHT_RECONCILE_COOLDOWN_MS = 100;
      let isClosingManagementModal = false;
      const SETTINGS_MODAL_CLOSE_ANIMATION_MS = 250;
      const getSettingsModalTabIndex = (tabKey) =>
        settingsModalTabDefinitions.findIndex(
          ({ key }) => key === String(tabKey || "")
        );
      const getNeighborSettingsModalTabKeys = (tabKey) => {
        const targetIndex = getSettingsModalTabIndex(tabKey);
        if (targetIndex < 0) {
          return [];
        }
        const neighbors = [];
        if (targetIndex > 0) {
          neighbors.push(settingsModalTabDefinitions[targetIndex - 1]?.key);
        }
        if (targetIndex < settingsModalTabDefinitions.length - 1) {
          neighbors.push(settingsModalTabDefinitions[targetIndex + 1]?.key);
        }
        return neighbors.filter((key) => !!key);
      };
      const isSettingsModalTabNeighbor = (tabKey, centerTabKey = activeSettingsTabKey) =>
        getNeighborSettingsModalTabKeys(centerTabKey).includes(String(tabKey || ""));
      const renderSettingsModalTabByKey = (tabKey, { force = false } = {}) => {
        const normalizedTabKey = String(tabKey || "");
        if (!normalizedTabKey || normalizedTabKey === "sync") {
          return false;
        }
        const shouldRender =
          force ||
          !settingsModalRenderedTabKeys.has(normalizedTabKey) ||
          settingsModalStaleTabKeys.has(normalizedTabKey);
        if (!shouldRender) {
          return false;
        }
        switch (normalizedTabKey) {
          case "general-settings":
            renderGeneralSettingsTab();
            break;
          case "threads":
            renderThreadTab();
            break;
          case "users":
            renderUserTab();
            break;
          case "tags":
            renderTagsTab();
            break;
          case "bookmarks":
            renderBookmarksTab();
            break;
          case "nav-settings":
            renderNavSettingsTab();
            break;
          default:
            return false;
        }
        return true;
      };
      const rerenderSettingsModalPaginatedList = (listKey) => {
        switch (String(listKey || "")) {
          case SETTINGS_MODAL_LIST_KEY.TAGS:
            renderTagsTab();
            return true;
          case SETTINGS_MODAL_LIST_KEY.BLOCKED_USERS:
            renderUserTab();
            return true;
          case SETTINGS_MODAL_LIST_KEY.MANUAL_THREADS:
            renderThreadTab();
            return true;
          case SETTINGS_MODAL_LIST_KEY.BLOCKED_POST_THREAD_GROUPS:
            renderThreadTab();
            return true;
          case SETTINGS_MODAL_LIST_KEY.BOOKMARKS:
            renderBookmarksTab();
            return true;
          default:
            return false;
        }
      };
      const isSettingsModalPaginatedListKey = (listKey) =>
        Object.values(SETTINGS_MODAL_LIST_KEY).includes(String(listKey || ""));
      const updateSettingsModalTabPerformanceHints = (
        centerTabKey = activeSettingsTabKey
      ) => {
        const normalizedCenterKey = String(centerTabKey || activeSettingsTabKey || "");
        const keepAliveTabKeys = new Set([
          "sync",
          normalizedCenterKey,
          ...getNeighborSettingsModalTabKeys(normalizedCenterKey),
        ]);
        settingsModalTabDefinitions.forEach(({ key }) => {
          const tabPanel = tabs[key];
          if (!(tabPanel instanceof Element)) {
            return;
          }
          const isActive = key === normalizedCenterKey;
          const shouldKeepAlive = keepAliveTabKeys.has(key);
          tabPanel.classList.toggle("s1p-tab-content-cold", !shouldKeepAlive);
          tabPanel.classList.toggle(
            "s1p-tab-content-prewarm",
            !isActive && shouldKeepAlive
          );
        });
      };
      const cancelSettingsModalNeighborPrewarm = () => {
        if (settingsModalNeighborPrewarmTimer) {
          window.clearTimeout(settingsModalNeighborPrewarmTimer);
          settingsModalNeighborPrewarmTimer = 0;
        }
        if (
          settingsModalNeighborPrewarmIdleHandle &&
          typeof window.cancelIdleCallback === "function"
        ) {
          window.cancelIdleCallback(settingsModalNeighborPrewarmIdleHandle);
          settingsModalNeighborPrewarmIdleHandle = 0;
        }
      };
      const runSettingsModalNeighborPrewarm = (
        centerTabKey = activeSettingsTabKey
      ) => {
        const normalizedCenterKey = String(centerTabKey || activeSettingsTabKey || "");
        if (!normalizedCenterKey || !modal.isConnected || isClosingManagementModal) {
          return;
        }
        getNeighborSettingsModalTabKeys(normalizedCenterKey).forEach((neighborKey) => {
          renderSettingsModalTabByKey(neighborKey, { force: false });
        });
        updateSettingsModalTabPerformanceHints(normalizedCenterKey);
      };
      const scheduleSettingsModalNeighborPrewarm = (
        centerTabKey = activeSettingsTabKey
      ) => {
        const normalizedCenterKey = String(centerTabKey || activeSettingsTabKey || "");
        if (!normalizedCenterKey) {
          return;
        }
        cancelSettingsModalNeighborPrewarm();
        const run = () => {
          settingsModalNeighborPrewarmTimer = 0;
          settingsModalNeighborPrewarmIdleHandle = 0;
          // 高度动画进行时延后预热，避免预热渲染抢占尾段帧预算。
          if (isModalBodyHeightAnimationActive()) {
            settingsModalNeighborPrewarmTimer = window.setTimeout(
              run,
              SETTINGS_MODAL_PREWARM_DELAY_MS
            );
            return;
          }
          runSettingsModalNeighborPrewarm(normalizedCenterKey);
        };
        if (typeof window.requestIdleCallback === "function") {
          settingsModalNeighborPrewarmIdleHandle = window.requestIdleCallback(run, {
            timeout: SETTINGS_MODAL_PREWARM_IDLE_TIMEOUT_MS,
          });
        } else {
          settingsModalNeighborPrewarmTimer = window.setTimeout(
            run,
            SETTINGS_MODAL_PREWARM_DELAY_MS
          );
        }
      };
      const shouldRenderSettingsTabImmediately = (tabKey) => {
        const normalizedTabKey = String(tabKey || "");
        if (!normalizedTabKey || normalizedTabKey === "sync") {
          return false;
        }
        return (
          normalizedTabKey === activeSettingsTabKey ||
          isSettingsModalTabNeighbor(normalizedTabKey) ||
          settingsModalRenderedTabKeys.has(normalizedTabKey)
        );
      };
      renderSettingsModalTabByKey(activeSettingsTabKey, { force: true });
      updateSettingsModalTabPerformanceHints(activeSettingsTabKey);
      scheduleSettingsModalNeighborPrewarm(activeSettingsTabKey);
      const isModalBodyHeightAnimationActive = () =>
        !!(modalBodyHeightTransitionHandler || modalBodyHeightAnimationTimer);
      const measureModalBodyAutoHeight = (modalBody, overflowYValue = "") => {
        if (!modalBody || !modalBody.isConnected) {
          return 0;
        }
        const previousInlineHeight = modalBody.style.height;
        const previousInlineOverflowY = modalBody.style.overflowY;
        const previousInlineTransition = modalBody.style.transition;
        modalBody.style.transition = "none";
        modalBody.style.overflowY = overflowYValue;
        modalBody.style.height = "auto";
        const nextHeight = modalBody.getBoundingClientRect().height;
        modalBody.style.height = previousInlineHeight;
        modalBody.style.overflowY = previousInlineOverflowY;
        modalBody.style.transition = previousInlineTransition;
        return nextHeight;
      };
      const restoreModalBodyHeightVisualState = (modalBody) => {
        if (!modalBody) {
          return;
        }
        if (modalBodyHeightOriginalOverflowY !== null) {
          modalBody.style.overflowY = modalBodyHeightOriginalOverflowY;
          modalBodyHeightOriginalOverflowY = null;
        }
        modalBody.style.willChange = "";
      };
      const stopModalBodyHeightAnimation = (
        modalBody,
        { resetToAuto = false, keepVisualLock = false } = {}
      ) => {
        if (!modalBody) {
          return;
        }
        if (modalBodyHeightTransitionHandler) {
          modalBody.removeEventListener(
            "transitionend",
            modalBodyHeightTransitionHandler
          );
          modalBodyHeightTransitionHandler = null;
        }
        if (modalBodyHeightAnimationTimer) {
          window.clearTimeout(modalBodyHeightAnimationTimer);
          modalBodyHeightAnimationTimer = 0;
        }
        if (modalBodyHeightReconcileRaf) {
          window.cancelAnimationFrame(modalBodyHeightReconcileRaf);
          modalBodyHeightReconcileRaf = 0;
        }
        if (resetToAuto) {
          modalBodyHeightPendingReconcile = false;
          restoreModalBodyHeightVisualState(modalBody);
          modalBody.style.height = "auto";
        }
        if (!keepVisualLock && !resetToAuto) {
          restoreModalBodyHeightVisualState(modalBody);
        }
      };
      const finalizeModalBodyHeightAnimation = (modalBody, targetHeight) => {
        modalBody.style.height = targetHeight;
        stopModalBodyHeightAnimation(modalBody, {
          resetToAuto: false,
          keepVisualLock: false,
        });
        modalBodyHeightReconcileCooldownUntil =
          Date.now() + SETTINGS_MODAL_BODY_HEIGHT_RECONCILE_COOLDOWN_MS;
        if (modalBodyHeightPendingReconcile) {
          scheduleModalBodyHeightReconcile();
        }
      };
      const animateSettingsModalBodyHeight = (modalBody, applyLayoutChange) => {
        if (typeof applyLayoutChange !== "function") {
          return;
        }
        if (!modalBody || !modalBody.isConnected) {
          applyLayoutChange();
          return;
        }
        const prefersReducedMotion = isS1pReducedMotionPreferred();
        stopModalBodyHeightAnimation(modalBody, { resetToAuto: false });
        if (prefersReducedMotion) {
          applyLayoutChange();
          modalBody.style.height = "auto";
          return;
        }

        modalBodyHeightOriginalOverflowY = modalBody.style.overflowY || "";
        modalBody.style.overflowY = "hidden";
        modalBody.style.willChange = "height";
        const oldHeight = modalBody.getBoundingClientRect().height;
        modalBody.style.height = `${oldHeight.toFixed(3)}px`;
        applyLayoutChange();
        const measuredOverflowY = modalBodyHeightOriginalOverflowY || "";
        const newHeight = measureModalBodyAutoHeight(modalBody, measuredOverflowY);
        const targetHeight = `${newHeight.toFixed(3)}px`;
        if (Math.abs(newHeight - oldHeight) < SETTINGS_MODAL_BODY_HEIGHT_EPSILON_PX) {
          finalizeModalBodyHeightAnimation(modalBody, targetHeight);
          return;
        }
        const finalizeHeightAnimation = () => {
          finalizeModalBodyHeightAnimation(modalBody, targetHeight);
        };
        modalBodyHeightTransitionHandler = (event) => {
          if (event.target !== modalBody) {
            return;
          }
          if (event.propertyName && event.propertyName !== "height") {
            return;
          }
          finalizeHeightAnimation();
        };
        modalBody.addEventListener("transitionend", modalBodyHeightTransitionHandler);
        modalBodyHeightAnimationTimer = window.setTimeout(
          finalizeHeightAnimation,
          SETTINGS_MODAL_BODY_HEIGHT_ANIMATION_MS +
          SETTINGS_MODAL_ANIMATION_FALLBACK_GAP_MS
        );
        requestAnimationFrame(() => {
          if (!modalBody.isConnected) {
            return;
          }
          modalBody.style.height = targetHeight;
        });
      };
      const updateObservedModalBodyTabContent = () => {
        if (!modalBodyContentResizeObserver) {
          return;
        }
        const activeTabPanel = tabs[activeSettingsTabKey];
        const nextObserved = activeTabPanel instanceof Element ? activeTabPanel : null;
        if (observedModalBodyTabContent === nextObserved) {
          return;
        }
        if (observedModalBodyTabContent instanceof Element) {
          try {
            modalBodyContentResizeObserver.unobserve(observedModalBodyTabContent);
          } catch (_) {}
        }
        observedModalBodyTabContent = nextObserved;
        if (observedModalBodyTabContent instanceof Element) {
          // 切换观察目标后，忽略首轮/次轮回调，避免“初始上报”触发额外补动画。
          modalBodyObserverIgnoreCallbacks = 2;
          modalBodyContentResizeObserver.observe(observedModalBodyTabContent);
        }
      };
      const switchSettingsTab = (nextTabKey, { focusButton = false } = {}) => {
        const normalizedTabKey = String(nextTabKey || "");
        if (!normalizedTabKey || !tabs[normalizedTabKey] || !tabButtons[normalizedTabKey]) {
          return false;
        }
        if (normalizedTabKey === activeSettingsTabKey) {
          if (focusButton) {
            tabButtons[normalizedTabKey]?.focus();
          }
          return false;
        }
        modalBodyHeightPendingReconcile = false;
        const modalBody = modal.querySelector(".s1p-modal-body");
        animateSettingsModalBodyHeight(modalBody, () => {
          renderSettingsModalTabByKey(normalizedTabKey, { force: false });
          setActiveSettingsTab(normalizedTabKey);
          updateSettingsModalTabPerformanceHints(normalizedTabKey);
          updateObservedModalBodyTabContent();
        });
        moveTabSlider(settingsTabContainer);
        scheduleSettingsModalNeighborPrewarm(normalizedTabKey);
        if (focusButton) {
          tabButtons[normalizedTabKey]?.focus();
        }
        return true;
      };
      const scheduleModalBodyHeightReconcile = () => {
        modalBodyHeightPendingReconcile = true;
        if (modalBodyHeightReconcileRaf) {
          return;
        }
        modalBodyHeightReconcileRaf = window.requestAnimationFrame(() => {
          modalBodyHeightReconcileRaf = 0;
          if (!modal.isConnected || isClosingManagementModal) {
            modalBodyHeightPendingReconcile = false;
            return;
          }
          if (!modalBodyHeightPendingReconcile) {
            return;
          }
          const modalBody = modal.querySelector(".s1p-modal-body");
          if (!modalBody || !modalBody.isConnected) {
            modalBodyHeightPendingReconcile = false;
            return;
          }
          if (isModalBodyHeightAnimationActive()) {
            return;
          }
          modalBodyHeightPendingReconcile = false;
          animateSettingsModalBodyHeight(modalBody, () => {});
        });
      };
      const closeManagementModal = () => {
        if (isClosingManagementModal) {
          return;
        }
        isClosingManagementModal = true;
        if (
          getSettingsModalCrossTabSyncController() &&
          getSettingsModalCrossTabSyncController().modalElement === modal
        ) {
          setSettingsModalCrossTabSyncController(null);
        }
        clearSettingsModalEscKeydownHandler();
        if (handleTabSliderLayoutChange) {
          window.removeEventListener("resize", handleTabSliderLayoutChange);
        }
        if (tabSliderResizeObserver) {
          tabSliderResizeObserver.disconnect();
        }
        if (modalBodyContentResizeObserver) {
          modalBodyContentResizeObserver.disconnect();
          observedModalBodyTabContent = null;
        }
        cancelSettingsModalNeighborPrewarm();
        clearAllSettingsModalSearchTimers();
        stopModalBodyHeightAnimation(modal.querySelector(".s1p-modal-body"), {
          resetToAuto: true,
        });
        modal.style.pointerEvents = "none";
        closeS1pLayeredModalWithSequence(modal, {
          content: modalContent,
          contentAnimationMs: SETTINGS_MODAL_CLOSE_ANIMATION_MS,
          fallbackGapMs: SETTINGS_MODAL_ANIMATION_FALLBACK_GAP_MS,
        });
      };
      setSettingsModalEscKeydownHandler(
        bindEscCloseForStyledModal({
          onClose: closeManagementModal,
          shouldHandle: () => {
            if (!modal.isConnected) {
              return false;
            }
            if (document.querySelector(".s1p-token-config-modal")) {
              return false;
            }
            if (document.querySelector(".s1p-confirm-modal")) {
              return false;
            }
            return true;
          },
          blurAfterCloseMs: 0,
        })
      );
      const refreshSettingsTabWithLazyPolicy = (tabKey, renderFn) => {
        if (typeof renderFn !== "function") {
          return false;
        }
        const normalizedTabKey = String(tabKey || "");
        if (!normalizedTabKey || normalizedTabKey === "sync") {
          renderFn();
          return true;
        }
        if (shouldRenderSettingsTabImmediately(normalizedTabKey)) {
          renderFn();
          markSettingsTabRendered(normalizedTabKey);
          return true;
        }
        settingsModalStaleTabKeys.add(normalizedTabKey);
        return false;
      };
      const refreshOpenSettingsModalByChangedPaths = ({
        changedPathSet = new Set(),
        forceFullApply = false,
      } = {}) => {
        if (!modal.isConnected) {
          return;
        }
        const modalTabs = new Set(
          s1pSettingsSemantics.resolveChangedPaths(changedPathSet).modalTabs
        );
        const shouldRefreshGeneralTab =
          forceFullApply || modalTabs.has("general-settings");
        const shouldRefreshThreadTab =
          forceFullApply || modalTabs.has("threads");
        const shouldRefreshUserTab = forceFullApply || modalTabs.has("users");
        const shouldRefreshTagsTab = forceFullApply || modalTabs.has("tags");
        const shouldRefreshBookmarksTab =
          forceFullApply || modalTabs.has("bookmarks");
        const shouldRefreshNavTab =
          forceFullApply || modalTabs.has("nav-settings");
        const shouldRefreshSyncTab = forceFullApply || modalTabs.has("sync");
        const deferredDirtyTabLabels = [];

        if (shouldRefreshGeneralTab) {
          refreshSettingsTabWithLazyPolicy(
            "general-settings",
            renderGeneralSettingsTab
          );
        }
        if (shouldRefreshThreadTab) {
          if (isSettingsModalDirty(SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES)) {
            deferredDirtyTabLabels.push("帖子屏蔽");
          } else {
            refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
          }
        }
        if (shouldRefreshUserTab) {
          refreshSettingsTabWithLazyPolicy("users", renderUserTab);
        }
        if (shouldRefreshTagsTab) {
          refreshSettingsTabWithLazyPolicy("tags", renderTagsTab);
        }
        if (shouldRefreshBookmarksTab) {
          refreshSettingsTabWithLazyPolicy("bookmarks", renderBookmarksTab);
        }
        if (shouldRefreshNavTab) {
          if (isSettingsModalDirty(SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS)) {
            deferredDirtyTabLabels.push("导航栏定制");
          } else {
            refreshSettingsTabWithLazyPolicy("nav-settings", renderNavSettingsTab);
          }
        }
        if (shouldRefreshSyncTab) {
          if (isSettingsModalDirty(SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS)) {
            deferredDirtyTabLabels.push("设置同步");
          } else {
            refreshSyncTabControlsFromSettings();
          }
        }
        if (deferredDirtyTabLabels.length > 0) {
          notifySettingsModalDirtyTabDeferredRefresh(deferredDirtyTabLabels);
        }
      };
      setSettingsModalCrossTabSyncController({
        modalElement: modal,
        isAlive: () => modal.isConnected,
        sync: ({ changedPathSet = new Set(), forceFullApply = false } = {}) => {
          refreshOpenSettingsModalByChangedPaths({ changedPathSet, forceFullApply });
        },
      });

      const syncTabSliderLayout = () => moveTabSlider(settingsTabContainer);
      scheduleTabSliderSync(settingsTabContainer);
      handleTabSliderLayoutChange = syncTabSliderLayout;
      window.addEventListener("resize", handleTabSliderLayoutChange, {
        passive: true,
      });
      if (typeof ResizeObserver === "function") {
        tabSliderResizeObserver = new ResizeObserver(syncTabSliderLayout);
        if (settingsTabContainer) {
          tabSliderResizeObserver.observe(settingsTabContainer);
        }
        const handleModalBodyContentResize = () => {
          if (!modal.isConnected || isClosingManagementModal) {
            return;
          }
          // 容器高度动画进行中时，不再追加新的 reconcile，避免尾段“弹一下”。
          if (isModalBodyHeightAnimationActive()) {
            return;
          }
          if (Date.now() < modalBodyHeightReconcileCooldownUntil) {
            return;
          }
          if (modalBodyObserverIgnoreCallbacks > 0) {
            modalBodyObserverIgnoreCallbacks -= 1;
            return;
          }
          scheduleModalBodyHeightReconcile();
        };
        modalBodyContentResizeObserver = new ResizeObserver(
          handleModalBodyContentResize
        );
        updateObservedModalBodyTabContent();
      }

      runS1pLayeredModalOpenSequence(modal, {
        content: modalContent,
        contentAnimationMs: SETTINGS_MODAL_OPEN_ANIMATION_MS,
        fallbackGapMs: SETTINGS_MODAL_ANIMATION_FALLBACK_GAP_MS,
      });
      // [REPLACE ENTIRE EVENT LISTENER BLOCK]
      modal.addEventListener("change", (e) => {
        const target = e.target;
        const settings = getSettingsForWrite();
        const featureKey = target.dataset.feature;
        const settingKey = target.dataset.setting;

        if (settingKey) {
          const value =
            target.type === "checkbox"
              ? target.checked
              : target.type === "number" ||
                  target.type === "range" ||
                  target.tagName === "SELECT"
                ? parseInt(target.value, 10)
                : target.value;

          // [MODIFIED] 使用新的辅助函数来处理嵌套和非嵌套设置
          setNestedValue(settings, settingKey, value);
          saveSettings(settings);
          const latestSettings = getSettings();
          applySettingsRuntimeEffectsForPaths({
            changedPaths: [settingKey],
            settings: latestSettings,
            source: "settings_modal",
          });
          if (
            settingKey === "limitImagesBySize" ||
            settingKey === "imagePreviewMaxWidth" ||
            settingKey === "imagePreviewMaxHeight"
          ) {
            if (
              settingKey === "imagePreviewMaxWidth" ||
              settingKey === "imagePreviewMaxHeight"
            ) {
              target.value = String(latestSettings[settingKey]);
            }
            const imageLimitPanel = modal.querySelector("#s1p-image-size-limit-panel");
            if (imageLimitPanel) {
              imageLimitPanel.classList.toggle(
                "is-enabled",
                latestSettings.limitImagesBySize === true
              );
            }
          }
          if (settingKey === "lowCombatPowerThreshold") {
            target.value = String(latestSettings[settingKey]);
          }
        }

        if (featureKey && target.classList.contains("s1p-feature-toggle")) {
          let contentWrapper =
            target.closest(".s1p-settings-item")?.nextElementSibling;
          if (
            !contentWrapper ||
            !contentWrapper.classList.contains("s1p-feature-content")
          ) {
            contentWrapper = target.closest(
              ".s1p-settings-group"
            )?.nextElementSibling;
          }

          const modalBody = modal.querySelector(".s1p-modal-body");

          if (
            !modalBody ||
            !contentWrapper ||
            !contentWrapper.classList.contains("s1p-feature-content")
          ) {
            console.warn(
              "S1 Plus Debug: animation structure not found for this toggle; saving without height animation."
            );
          }

          const isChecked = target.checked;
          settings[featureKey] = isChecked;
          saveSettings(settings);
          getS1pPageEnhancementProjection().project({
            type: "settings",
            changedPaths: [featureKey],
            settings: getSettings(),
            origin: "settings_modal",
          });
          if (
            contentWrapper &&
            contentWrapper.classList.contains("s1p-feature-content")
          ) {
            animateSettingsModalBodyHeight(modalBody, () => {
              contentWrapper.classList.toggle("expanded", isChecked);
            });
          }

          switch (featureKey) {
            case "enableGeneralSettings":
            case "enableReadProgress":
              renderGeneralSettingsTab();
              break;
            case "enablePostBlocking":
              renderThreadTab();
              break;
            case "enableUserBlocking":
              renderUserTab();
              break;
            case "enableUserTagging":
              renderTagsTab();
              break;
            case "enableBookmarkReplies":
              renderBookmarksTab();
              break;
            case "enableNavCustomization":
              renderNavSettingsTab(); // 重新渲染以更新其内部的设置状态
              break;
          }
          return;
        } else if (target.matches(".s1p-user-thread-block-toggle")) {
          const userId = target.dataset.userId;
          const blockThreads = target.checked;
          const users = getBlockedUsers();
          const userEntry = users[userId];
          if (userEntry) {
            const nextUsers = {
              ...users,
              [userId]: {
                ...userEntry,
                blockThreads: blockThreads,
              },
            };
            saveBlockedUsers(nextUsers);
            if (blockThreads) applyUserThreadBlocklist();
            else unblockThreadsByUser(userId);
            refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
          }
        } else if (target.matches("#s1p-blockThreadsOnUserBlock")) {
          const currentSettings = getSettingsForWrite();
          currentSettings.blockThreadsOnUserBlock = target.checked;
          saveSettings(currentSettings);
        }
      });

      modal.addEventListener("click", async (e) => {
        const target = e.target;
        if (
          shouldCloseOnBackdropClick(e) ||
          target.closest(".s1p-settings-close-btn")
        ) {
          closeManagementModal();
          return;
        }
        const tabButton = target.closest(".s1p-tab-btn");
        if (tabButton) {
          switchSettingsTab(tabButton.dataset.tab, { focusButton: false });
          return;
        }
        if (target.closest?.("#s1p-thread-api-login-btn")) {
          if (typeof openThreadApiLogin === "function") {
            try {
              openThreadApiLogin({
                onLoginStateChange: () => {
                  updateThreadApiLoginControls(modal);
                },
              });
            } catch (error) {
              console.error("S1 Plus: 打开 App 登录失败:", error);
              showSettingsMessage("打开 App 登录失败", false);
            }
          }
          return;
        }
        if (target.closest?.("#s1p-thread-api-logout-btn")) {
          if (typeof logoutThreadApi === "function") {
            try {
              const logoutResult = logoutThreadApi();
              updateThreadApiLoginControls(modal);
              if (logoutResult && logoutResult.cleared === false) {
                showSettingsMessage("清理 App 登录态失败", false);
              } else {
                showSettingsMessage("已登出并清理 App 账号信息", true);
              }
            } catch (error) {
              console.error("S1 Plus: 登出 App 失败:", error);
              showSettingsMessage("登出 App 失败", false);
            }
          }
          return;
        }
        const paginationButton = target.closest(
          '.s1p-list-pagination-btn[data-action="settings-list-page"]'
        );
        if (paginationButton) {
          const listKey = String(paginationButton.dataset.listKey || "");
          const nextPage = Number.parseInt(paginationButton.dataset.page, 10);
          if (
            !listKey ||
            !Number.isFinite(nextPage) ||
            !isSettingsModalPaginatedListKey(listKey)
          ) {
            return;
          }
          settingsModalListPageState.set(listKey, Math.max(1, nextPage));
          const modalBody = modal.querySelector(".s1p-modal-body");
          animateSettingsModalBodyHeight(modalBody, () => {
            rerenderSettingsModalPaginatedList(listKey);
            updateObservedModalBodyTabContent();
          });
          return;
        }
        if (
          runSettingsPanelClickDelegate(handleBookmarksPanelClick, e) ||
          runSettingsPanelClickDelegate(handleUsersPanelClick, e) ||
          runSettingsPanelClickDelegate(handleThreadsPanelClick, e) ||
          runSettingsPanelClickDelegate(handleNavSettingsPanelClick, e)
        ) {
          return;
        }

        if (target.id === "s1p-manual-block-user-btn") {
          openManualUserBlockModal();
          return;
        }
        if (target.id === "s1p-open-native-blacklist-import-btn") {
          try {
            if (typeof GM_openInTab === "function") {
              GM_openInTab(NATIVE_BLACKLIST_VIEW_URL, {
                active: true,
                insert: true,
                setParent: true,
              });
            } else {
              window.open(NATIVE_BLACKLIST_VIEW_URL, "_blank", "noopener");
            }
          } catch (error) {
            console.error("S1 Plus: 打开论坛黑名单页面失败。", error);
            window.open(NATIVE_BLACKLIST_VIEW_URL, "_blank", "noopener");
          }
          return;
        }

        const unblockThreadId = e.target.dataset.unblockThreadId;
        if (unblockThreadId) {
          const item = target.closest(".s1p-item");
          const title = item
            ? item.querySelector(".s1p-item-title").textContent.trim()
            : `帖子 #${unblockThreadId}`;
          createSettingsConfirmationModal(
            "确认取消屏蔽该帖子吗？",
            `帖子标题：${title}`,
                () => {
                  unblockThread(unblockThreadId);
                  const modalBody = modal.querySelector(".s1p-modal-body");
                  animateSettingsModalBodyHeight(modalBody, () => {
                    renderThreadTab();
                    updateObservedModalBodyTabContent();
                  });
                  showSettingsMessage("帖子已取消屏蔽。", true);
                },
                "确认取消"
              );
        }

        const unblockUserId = e.target.dataset.unblockUserId;
        if (unblockUserId) {
          const item = target.closest(".s1p-item");

          // 通过克隆、移除状态元素的方式，来安全地获取纯净的用户名。
          let userName;
          if (item) {
            const titleEl = item.querySelector(".s1p-item-title");
            if (titleEl) {
              const titleClone = titleEl.cloneNode(true);
              const statusSpan = titleClone.querySelector(
                ".s1p-native-sync-status"
              );
              if (statusSpan) {
                statusSpan.remove();
              }
              userName = titleClone.textContent.trim();
            } else {
              userName = `用户 #${unblockUserId}`;
            }
          } else {
            userName = `用户 #${unblockUserId}`;
          }

          createSettingsConfirmationModal(
            `确认取消屏蔽 “${userName}” 吗？`,
            "该用户及其主题帖（如果已关联屏蔽）将被取消屏蔽。",
            async () => {
              const blockedUsers = getBlockedUsers();
              const userToUnblockData = blockedUsers[unblockUserId];
              const wasSynced =
                userToUnblockData?.addedToNativeBlacklist === true;

              const success = await unblockUser(unblockUserId);

              if (success) {
                const modalBody = modal.querySelector(".s1p-modal-body");
                if (activeSettingsTabKey === "users") {
                  animateSettingsModalBodyHeight(modalBody, () => {
                    renderUserTab();
                    updateObservedModalBodyTabContent();
                  });
                } else {
                  refreshSettingsTabWithLazyPolicy("users", renderUserTab);
                }
                refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
                const message = wasSynced
                  ? `已取消对 ${userName} 的屏蔽并从论坛同步移除。`
                  : `已取消对 ${userName} 的屏蔽。`;
                showSettingsMessage(message, true);
              } else {
                const failureMessage = wasSynced
                  ? `取消失败：无法从论坛黑名单移除，已保留本地屏蔽状态。`
                  : `取消失败：请稍后重试。`;
                showSettingsMessage(failureMessage, false);
              }
            },
            "确认取消"
          );
        }

        const unblockPostId = e.target.dataset.unblockPostId;
        if (unblockPostId) {
          const item = target.closest(".s1p-item");
          const title = item
            ? item.querySelector(".s1p-item-title").textContent.trim()
            : `楼层 #${unblockPostId}`;
          createSettingsConfirmationModal(
            "确认取消屏蔽该楼层吗？",
            `楼层信息：${title}`,
            () => {
              unblockPost(unblockPostId);
              const modalBody = modal.querySelector(".s1p-modal-body");
              animateSettingsModalBodyHeight(modalBody, () => {
                renderThreadTab();
                updateObservedModalBodyTabContent();
              });
              showSettingsMessage("楼层已取消屏蔽。", true);
            },
            "确认取消"
          );
        }

        const removeBookmarkId = target.closest('[data-action="remove-bookmark"]')
          ?.dataset.postId;
        if (removeBookmarkId) {
          createSettingsConfirmationModal(
            "确认取消收藏该回复吗？",
            "此操作将从您的收藏列表中永久移除该条目。",
            () => {
              const bookmarks = getBookmarkedReplies();
              delete bookmarks[removeBookmarkId];
              saveBookmarkedReplies(bookmarks);
              refreshSinglePostActions(removeBookmarkId);
              const modalBody = modal.querySelector(".s1p-modal-body");
              animateSettingsModalBodyHeight(modalBody, () => {
                renderBookmarksTab();
                updateObservedModalBodyTabContent();
              });
              showSettingsMessage("已取消收藏。", true);
            },
            "确认取消"
          );
        }

        const syncTextarea = modal.querySelector("#s1p-local-sync-textarea");
        if (e.target.id === "s1p-local-export-btn") {
          const dataToExport = await exportLocalData();
          syncTextarea.value = dataToExport;
          syncTextarea.select();
          navigator.clipboard
            .writeText(dataToExport)
            .then(() => {
              showSettingsMessage("数据已导出并复制到剪贴板", true);
            })
            .catch(() => {
              showSettingsMessage("自动复制失败，请手动复制", false);
            });
        }
        if (e.target.id === "s1p-local-import-btn") {
          const jsonStr = syncTextarea.value.trim();
          if (!jsonStr) return showSettingsMessage("请先粘贴要导入的数据", false);
          const result = importLocalData(jsonStr, {
            origin: LOCAL_IMPORT_ORIGIN_USER_JSON,
          });
          showSettingsMessage(result.message, result.success);
          if (result.success) {
            refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
            refreshSettingsTabWithLazyPolicy("users", renderUserTab);
            refreshSettingsTabWithLazyPolicy(
              "general-settings",
              renderGeneralSettingsTab
            );
            refreshSettingsTabWithLazyPolicy("tags", renderTagsTab);
            refreshSettingsTabWithLazyPolicy("bookmarks", renderBookmarksTab);
          }
        }
        if (e.target.id === "s1p-clear-select-all") {
          const isChecked = e.target.checked;
          modal
            .querySelectorAll(".s1p-clear-data-checkbox")
            .forEach((chk) => (chk.checked = isChecked));
        }

        if (e.target.id === "s1p-clear-selected-btn") {
          const selectedKeys = Array.from(
            modal.querySelectorAll(".s1p-clear-data-checkbox:checked")
          ).map((chk) => chk.dataset.clearKey);
          if (selectedKeys.length === 0) {
            return showSettingsMessage("请至少选择一个要清除的数据项。", false);
          }

          const itemsToClear = selectedKeys
            .map((key) => `“${dataClearanceConfig[key].label}”`)
            .join("、");
          createSettingsConfirmationModal(
            "确认要清除所选数据吗？",
            `即将删除 ${itemsToClear} 的所有数据，此操作不可逆！`,
            () => {
              selectedKeys.forEach((key) => {
                if (dataClearanceConfig[key]) {
                  dataClearanceConfig[key].clear();
                }
              });

              if (selectedKeys.includes("settings")) {
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS,
                  false
                );
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.NAV_SETTINGS,
                  false
                );
                setSettingsModalDirtyState(
                  SETTINGS_MODAL_DIRTY_TAB.THREAD_RULES,
                  false
                );
                applySyncSettingsToModal(defaultSettings);
              }

              const currentSettingsSnapshot = getSettings();
              restoreManagedVisibilityAfterDataImport(currentSettingsSnapshot);

              if (currentSettingsSnapshot.enablePostBlocking) {
                hideBlockedThreads();
                hideBlockedPosts();
                applyUserThreadBlocklist();
                hideThreadsByTitleKeyword();
              } else {
                document.querySelectorAll(".s1p-hidden-by-keyword").forEach((row) => {
                  row.classList.remove("s1p-hidden-by-keyword");
                });
                setDynamicallyHiddenThreads({});
              }

              if (currentSettingsSnapshot.enableUserBlocking) {
                hideBlockedUsersPosts();
              }
              hideBlockedUserQuotes();
              hideBlockedUserRatings();
              hideBlockedUserNotifications();
              initializeNavbar();
              applyInterfaceCustomizations();
              if (currentSettingsSnapshot.enableReadProgress) {
                addProgressJumpButtons();
              } else {
                removeProgressJumpButtons();
              }

              refreshSettingsTabWithLazyPolicy("threads", renderThreadTab);
              refreshSettingsTabWithLazyPolicy("users", renderUserTab);
              refreshSettingsTabWithLazyPolicy(
                "general-settings",
                renderGeneralSettingsTab
              );
              refreshSettingsTabWithLazyPolicy("tags", renderTagsTab);
              refreshSettingsTabWithLazyPolicy("bookmarks", renderBookmarksTab);
              showSettingsMessage("选中的本地数据已成功清除。", true);
            },
            "确认清除"
          );
        }

        if (e.target.closest("#s1p-toggle-pat-visibility")) {
          const input = modal.querySelector("#s1p-remote-pat-input");
          const btn = modal.querySelector("#s1p-toggle-pat-visibility");
          if (input.type === "password") {
            input.type = "text";
            setSanitizedIconHtml(btn, SVG_ICON_EYE_SLASH);
          } else {
            input.type = "password";
            setSanitizedIconHtml(btn, SVG_ICON_EYE);
          }
        }

        if (e.target.closest("#s1p-toggle-lan-token-visibility")) {
          const input = modal.querySelector("#s1p-lan-sync-token-input");
          if (input.type === "password") {
            input.type = "text";
            setSanitizedIconHtml(lanTokenVisibilityBtn, SVG_ICON_EYE_SLASH);
          } else {
            input.type = "password";
            setSanitizedIconHtml(lanTokenVisibilityBtn, SVG_ICON_EYE);
          }
        }

        if (e.target.id === "s1p-remote-save-btn") {
          const button = e.target;
          const manualSyncButton = modal.querySelector("#s1p-remote-manual-sync-btn");
          button.disabled = true;
          if (manualSyncButton) {
            manualSyncButton.disabled = true;
          }
          button.textContent = "正在保存...";

          try {
            const previousSettings = getSettings();
            const currentSettings = {
              ...previousSettings,
              ...buildSyncSettingsFromModal(),
            };
            if (!validateSyncDeviceIdRequirement(currentSettings)) {
              return;
            }
            if (!validateLanSyncSettingsForSave(currentSettings)) {
              return;
            }
            const didRemoteTargetChange =
              String(previousSettings.syncRemoteGistId || "").trim() !==
              currentSettings.syncRemoteGistId;
            const didDisableRemoteSync =
              previousSettings.syncRemoteEnabled === true &&
              currentSettings.syncRemoteEnabled !== true;
            const didPatChange =
              String(previousSettings.syncRemotePat || "").trim() !==
              currentSettings.syncRemotePat;
            const didTokenExpiryChange =
              previousSettings.syncTokenExpiryEnabled !==
                currentSettings.syncTokenExpiryEnabled ||
              !Object.is(
                normalizeS1pSyncTokenExpiryDate(
                  previousSettings.syncTokenExpiryDate
                ),
                normalizeS1pSyncTokenExpiryDate(currentSettings.syncTokenExpiryDate)
              );

            if (
              didPatChange &&
              currentSettings.syncRemoteEnabled &&
              currentSettings.syncRemoteGistId &&
              currentSettings.syncRemotePat
            ) {
              showMessage("正在验证新的 Token 凭据，验证成功后才会保存...", null);
              try {
                await fetchRemoteData({
                  metadataOnly: true,
                  settingsSnapshot: currentSettings,
                  transport: "gist",
                });
                // 候选 Token 已验证成功；保留原有的失败熔断恢复语义，但仍要等到下面真正保存后才应用设置。
                resetAutoSyncFailureState();
                if (!getActiveAutoSyncConflictPause()) {
                  setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_IDLE);
                }
              } catch (probeError) {
                const probeErrorMessage = String(probeError?.message || "");
                if (
                  probeError?.code === REMOTE_SYNC_AUTH_REJECTED_CODE ||
                  probeError?.status === 401
                ) {
                  showMessage(
                    "新 Token 验证失败：Token 已失效或已过期，未保存。请检查 Token 有效期、权限和 Gist 访问范围。",
                    false
                  );
                } else if (probeError?.status === 403) {
                  showMessage(
                    "新 Token 验证失败：GitHub 拒绝了请求（403），可能是权限不足或请求受限；未保存。",
                    false
                  );
                } else {
                  showMessage(
                    `Token 验证未完成（${probeErrorMessage || "网络异常"
                    }），未保存。请确认网络正常后重试。`,
                    false
                  );
                }
                return;
              }
            }

            const shouldMarkSyncedDataChange = hasSyncedSettingsChanged(
              previousSettings,
              currentSettings
            );
            saveSettings(currentSettings, {
              suppressSyncTrigger: true,
              markDataChangedWhenSuppressed: shouldMarkSyncedDataChange,
            });
            if (didPatChange || didTokenExpiryChange) {
              GM_deleteValue("s1p_last_token_check_date");
            }
            const savedSettings = getSettings();
            // 局域网同步配置可能刚变化：重启事件循环，让新地址/令牌/开关立即生效。
            if (
              typeof s1pLanStopWaitLoop === "function" &&
              typeof s1pLanStartWaitLoop === "function"
            ) {
              s1pLanStopWaitLoop();
              s1pLanStartWaitLoop();
            }
            if (didRemoteTargetChange || didDisableRemoteSync) {
              // 远端目标切换/关闭远程同步后，清理旧会话残留状态，避免新目标沿用旧基线造成误判。
              GM_deleteValue(SYNC_BASELINE_STATE_KEY);
              clearRemoteProbeState();
              clearPendingAutoSyncRequest();
              clearAutoSyncConflictPause();
              clearAutoSyncRuntimeQueue();
              resetAutoSyncFailureState();
              setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_IDLE);
            }
            applySettingsRuntimeEffectsForPaths({
              changedPaths: collectChangedSettingPaths(
                previousSettings,
                savedSettings
              ),
              settings: savedSettings,
              source: "settings_modal",
            });
            setSettingsModalDirtyState(SETTINGS_MODAL_DIRTY_TAB.SYNC_SETTINGS, false);
            refreshDocumentTitle({ settingsSnapshot: savedSettings });

            if (
              currentSettings.syncRemoteEnabled &&
              currentSettings.syncRemoteGistId &&
              currentSettings.syncRemotePat
            ) {
              showMessage("设置已保存，正在启动首次同步检查...", null);
              await runSettingsManualSync(false, true); // 标记为首次设置
            } else {
              showSettingsMessage("远程同步设置已保存。", true);
            }
          } finally {
            button.disabled = false;
            button.textContent = "保存设置";
            if (manualSyncButton) {
              manualSyncButton.disabled = false;
            }
            updateRemoteSyncInputsState();
          }
        }

        if (e.target.id === "s1p-remote-manual-sync-btn") {
          const manualSyncButton = e.target;
          const saveButton = modal.querySelector("#s1p-remote-save-btn");
          if (manualSyncButton.disabled) {
            return;
          }

          const manualSyncStartedAt = Date.now();
          const originalButtonText = manualSyncButton.textContent;
          manualSyncButton.disabled = true;
          manualSyncButton.textContent = "同步中...";
          if (saveButton) {
            saveButton.disabled = true;
          }

          try {
            await runSettingsManualSync();
          } finally {
            manualSyncButton.textContent = originalButtonText;
            manualSyncButton.disabled = false;
            if (saveButton) {
              saveButton.disabled = false;
            }
            updateRemoteSyncInputsState();
            void runGistMirrorAfterManualSyncPush(manualSyncStartedAt);
          }
        }

        if (
          e.target.id === "s1p-force-push-btn" ||
          e.target.id === "s1p-force-pull-btn"
        ) {
          const isForcePush = e.target.id === "s1p-force-push-btn";
          if (e.target.disabled) {
            return;
          }
          const overrideCopy = isForcePush
            ? {
                title: "强制推送到云端？",
                body:
                  `<p class="s1p-sync-danger-text">会把当前本地数据整体覆盖到云端，不比较、不合并；云端独有的阅读进度等数据将直接丢失，且不可撤销。</p>` +
                  `<p>只想安全同步请改用“全局同步”：它先比较云端与本地，仅阅读进度分歧会自动合并，核心数据冲突时会让你选择。</p>`,
                confirmText: "强制推送，覆盖云端",
              }
            : {
                title: "强制拉取到本地？",
                body:
                  `<p class="s1p-sync-danger-text">会用云端备份整体覆盖本地数据，不比较、不合并；本地独有的阅读进度等数据将直接丢失，且不可撤销。</p>` +
                  `<p>只想安全同步请改用“全局同步”：它先比较云端与本地，仅阅读进度分歧会自动合并，核心数据冲突时会让你选择。</p>`,
                confirmText: "强制拉取，覆盖本地",
              };
          createAdvancedConfirmationModal(
            overrideCopy.title,
            overrideCopy.body,
            [
              {
                text: "取消",
                className: "s1p-cancel",
                action: () => {},
              },
              {
                text: "改用全局同步",
                className: "s1p-cancel",
                action: () => {
                  void runSettingsManualSync();
                },
              },
              {
                text: overrideCopy.confirmText,
                className: "s1p-confirm",
                action: () => {
                  void (isForcePush ? handleForcePush() : handleForcePull());
                },
              },
            ],
            withSettingsSecondaryModalOptions({
              modalClassName: "s1p-sync-modal",
              allowBodyHtml: true,
            })
          );
          return;
        }

        if (e.target.id === "s1p-open-gist-page-btn") {
          const gistId = modal
            .querySelector("#s1p-remote-gist-id-input")
            .value.trim();
          if (gistId) {
            GM_openInTab(`https://gist.github.com/${gistId}`, true);
          } else {
            showSettingsMessage("请先填写 Gist ID。", false);
          }
        }

        const targetTab = target.closest("#s1p-tab-tags");
        if (targetTab) {
          const colorOption = target.closest(".s1p-color-option");
          if (colorOption && colorOption.closest(".s1p-color-options")) {
            targetTab
              .querySelectorAll(".s1p-color-options .s1p-color-option")
              .forEach((option) => option.classList.remove("selected"));
            colorOption.classList.add("selected");
            return;
          }
          const action = target.dataset.action;
          const userId = target.dataset.userId;

          if (action === "edit-tag-item")
            renderTagsTab({ editingUserId: userId });
          if (action === "cancel-tag-edit") renderTagsTab();
          if (action === "delete-tag-item") {
            const userName = target.dataset.userName;
            createSettingsConfirmationModal(
              `确认删除对“${userName}”的标记吗？`,
              "此操作不可撤销。",
              () => {
                const tags = getUserTags();
                delete tags[userId];
                saveUserTags(tags);
                refreshUserPostsOnPage(userId);
                const modalBody = modal.querySelector(".s1p-modal-body");
                animateSettingsModalBodyHeight(modalBody, () => {
                  renderTagsTab();
                  updateObservedModalBodyTabContent();
                });
                showSettingsMessage(`已删除对 ${userName} 的标记。`, true);
              },
              "确认删除"
            );
          } else if (action === "save-tag-edit") {
            const userName = target.dataset.userName;
            const itemEl = targetTab.querySelector(`.s1p-item[data-user-id="${userId}"]`);
            const newTag = itemEl.querySelector(".s1p-tag-edit-area").value.trim();
            const selectedColorOpt = itemEl.querySelector(".s1p-color-option.selected");
            const newColor = selectedColorOpt ? selectedColorOpt.dataset.color : "";
            const tags = getUserTags();
            if (newTag) {
              tags[userId] = {
                ...tags[userId],
                tag: newTag,
                color: newColor,
                timestamp: Date.now(),
                name: userName,
              };
              saveUserTags(tags);
              refreshUserPostsOnPage(userId);
              renderTagsTab();
              showSettingsMessage(`已更新对 ${userName} 的标记。`, true);
            } else {
              createSettingsConfirmationModal(
                `标记内容为空`,
                "您希望删除对该用户的标记吗？",
                () => {
                  delete tags[userId];
                  saveUserTags(tags);
                  refreshUserPostsOnPage(userId);
                  renderTagsTab();
                  showSettingsMessage(`已删除对 ${userName} 的标记。`, true);
                },
                "确认删除"
              );
            }
          } else if (target.id === "s1p-export-tags-btn") {
            const textarea = targetTab.querySelector("#s1p-tags-sync-textarea");
            const dataToExport = JSON.stringify(getUserTags(), null, 2);
            textarea.value = dataToExport;
            textarea.select();
            navigator.clipboard
              .writeText(dataToExport)
              .then(() => {
                showSettingsMessage("用户标记已导出并复制到剪贴板。", true);
              })
              .catch(() => {
                showSettingsMessage("复制失败，请手动复制。", false);
              });
          } else if (target.id === "s1p-import-tags-btn") {
            const textarea = targetTab.querySelector("#s1p-tags-sync-textarea");
            const jsonStr = textarea.value.trim();
            if (!jsonStr) return showSettingsMessage("请先粘贴要导入的数据。", false);

            try {
              const imported = JSON.parse(jsonStr);
              if (!isObjectRecord(imported))
                throw new Error("无效数据格式，应为一个对象。");
              const sanitizedImported = sanitizeRecordObject(imported);
              Object.keys(sanitizedImported).forEach((key) => {
                const item = sanitizedImported[key];
                if (
                  typeof item !== "object" ||
                  item === null ||
                  typeof item.tag === "undefined" ||
                  typeof item.name === "undefined"
                )
                  throw new Error(`用户 #${key} 的数据格式不正确。`);
              });
              createSettingsConfirmationModal(
                "确认导入用户标记吗？",
                "导入的数据将覆盖现有相同用户的标记。",
                () => {
                  const currentTags = getUserTags();
                  const mergedTags = { ...currentTags, ...sanitizedImported };
                  saveUserTags(mergedTags);
                  renderTagsTab();
                  showSettingsMessage(
                    `成功导入/更新 ${Object.keys(sanitizedImported).length} 条用户标记。`,
                    true
                  );
                  textarea.value = "";
                  refreshAllAuthiActions();
                },
                "确认导入"
              );
            } catch (e) {
              showSettingsMessage(`导入失败：${e.message}`, false);
            }
          }
        }
      });
    };

    return {
      createManagementModal,
    };
  };

  const createUiManualSyncModule = ({
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
    AUTO_SYNC_INDICATOR_PHASE_FAILURE,
    AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    IS_S1P_TEST_MODE,
    REMOTE_VERSION_CONFLICT_CODE,
    SVG_ICON_KEBAB,
    SYNC_LOCK_LOST_CODE,
    SYNC_LOCK_MODE_MANUAL,
    SYNC_PREEMPT_SCOPE_ALL,
    SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY,
    SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
    SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
    SYNC_RUNTIME_SESSION_ID,
    SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    TOOLBAR_ICONS,
    acquireManualSyncLock,
    applyAutoPullRefreshPolicy,
    applyRemoteSnapshotToLocal,
    assertSyncLockOwned,
    blockThread,
    blockUser,
    buildConfirmationMarkup,
    buildImportedSyncBaselineState,
    buildMergedReadProgressPayload,
    buildS1pDialogContentClassName,
    buildS1pModalSurfaceClassName,
    buildSyncBaselineStateForDataPair,
    buildSyncNoticeHtml,
    clearAutoSyncConflictPause,
    clearAutoSyncRuntimeQueue,
    clearForegroundFollowUpSoftBlock,
    clearLocalAutoSyncSchedulingForManualOverride,
    clearPendingAutoSyncRequest,
    clearPendingCleanupInfo,
    closeS1pModalSurface,
    commitSyncedBaseline,
    createAutoPullRefreshMessages,
    createS1pModalBackdropClickGuard,
    decideSyncActionByVersion,
    dismissExistingConfirmModal,
    emitSyncCompletionLog,
    evaluateCleanupSyncShortcut,
    exportLocalDataObject,
    extractUidFromProfileHref,
    fetchRemoteData,
    getActiveAutoSyncConflictPause,
    getAutoSyncIndicatorOperationFromSyncAction,
    getBlockedUsers,
    getCleanupNoticeDescriptor,
    getCleanupSyncMessageBundle,
    getForceSyncInFlight,
    getIsInitialSyncInProgress,
    getLocalContentGeneration,
    getLocalSyncDeviceId,
    getManualSyncInFlightPromise,
    getManualSyncRootCauseDescriptor,
    getPendingCleanupInfo,
    getPendingForegroundRemoteSyncRequest,
    getS1pLayoutViewportWidth,
    getSettings,
    getSyncBaselineState,
    getSyncDiagnostics,
    isLocalDataEmpty,
    isSyncLockOwned,
    mergeSyncDiagnosticsContext,
    migrateAndValidateRemoteData,
    mountS1pModalSurface,
    normalizeNumericId,
    pushRemoteData,
    recordSuccessfulRemoteWriteIfNeeded,
    recordSyncAttempt,
    recordSyncConflict,
    recordSyncFailure,
    recordSyncSuccess,
    recordSyncTraceEvent,
    refreshAutoSyncIndicatorAfterManualLockRelease,
    releaseManualSyncLock,
    resetAutoSyncFailureState,
    resolveS1pModalSurfaceContext,
    sanitizeAdvancedModalHtml,
    saveSyncDiagnostics,
    setAutoSyncIndicatorResolvedPhase,
    setCustomTooltip,
    setManualSyncInFlightPromise,
    setSanitizedIconHtml,
    settlePendingForegroundRemoteSyncRequestIfCovered,
    shortHashForLog,
    showMessage,
    startManualSyncLockHeartbeat,
    stopManualSyncLockHeartbeat,
    updateLastSyncTimeDisplay,
  }) => {
    /**
     * [MODIFIED V4] 创建手动同步时的对比详情HTML (增加阅读进度智能更新提示)
     * @param {object} localDataObj - 本地数据对象
     * @param {object} remoteDataObj - 远程数据对象
     * @param {boolean} isConflict - 是否为冲突状态
     * @param {object|null} pendingCleanupInfo - cleanup provenance 信息
     * @returns {string} - 用于弹窗的HTML字符串
     */
    const createSyncComparisonHtml = (
      localDataObj,
      remoteDataObj,
      isConflict,
      pendingCleanupInfo = null,
      syncDecision = null,
      displayContext = {}
    ) => {
      const lastSyncInfo = GM_getValue("s1p_last_manual_sync_info", null);
      let lastActionHtml = "";
      if (lastSyncInfo && lastSyncInfo.timestamp && lastSyncInfo.action) {
        const actionText = lastSyncInfo.action === "push" ? "推送" : "拉取";
        const formattedTime = new Date(lastSyncInfo.timestamp).toLocaleString(
          "zh-CN",
          { hour12: false }
        );
        lastActionHtml = `<div class="s1p-sync-last-action">这台电脑上次手动操作：${formattedTime} 已<strong>${actionText}</strong>数据</div>`;
      }

      const conflictPauseState =
        displayContext && typeof displayContext === "object"
          ? displayContext.conflictPauseState || null
          : null;
      const currentThreadId =
        displayContext && typeof displayContext === "object"
          ? displayContext.currentThreadId || ""
          : "";
      const rootCauseNoticeHtml = buildSyncNoticeHtml(
        getManualSyncRootCauseDescriptor({
          syncDecision,
          conflictPauseState,
        })
      );
      const cleanupNoticeHtml = buildSyncNoticeHtml(
        getCleanupNoticeDescriptor(pendingCleanupInfo, {
          currentThreadId,
        })
      );

      const localNewer =
        syncDecision && typeof syncDecision === "object"
          ? syncDecision.localNewer === true
          : false;
      let title = "";
      if (isConflict) {
        title = `<h2 class="s1p-sync-conflict-title">检测到同步冲突！</h2><p>无法安全自动判定新旧，请仔细选择要保留的版本。</p>`;
      } else if (localNewer) {
        title = `<h2>本地数据较新</h2><p>建议选择“推送”以更新云端备份。</p>`;
      } else {
        title = `<h2>云端备份较新</h2><p>建议选择“拉取”以更新本地数据。</p>`;
      }

      const formatTime = (ts) =>
        new Date(ts || 0).toLocaleString("zh-CN", { hour12: false });
      const localTime = formatTime(localDataObj.lastUpdated);
      const remoteTime = formatTime(remoteDataObj.lastUpdated);
      const newerBadge = '<span class="s1p-newer-badge">（较新）</span>';

      const categories = [
        { label: "屏蔽用户", key: "users" },
        { label: "屏蔽帖子", key: "threads" },
        { label: "用户标记", key: "user_tags" },
        { label: "回复收藏", key: "bookmarked_replies" },
        { label: "标题规则", key: "title_filter_rules" },
        { label: "阅读进度", key: "read_progress" },
      ];

      const sortAndStringify = (obj) => {
        // 一个简化的确定性序列化，用于对比
        if (!obj || typeof obj !== "object") return JSON.stringify(obj);
        return JSON.stringify(
          Object.keys(obj)
            .sort()
            .reduce((result, key) => {
              result[key] = obj[key];
              return result;
            }, Object.create(null))
        );
      };

      const tableRows = categories
        .map((cat) => {
          const localData = localDataObj.data[cat.key] || {};
          const remoteData = remoteDataObj.data[cat.key] || {};
          const localCount = Object.keys(localData).length;
          const remoteCount = Object.keys(remoteData).length;

          let localBadge = "";
          let remoteBadge = "";

          // [核心升级] 仅对“阅读进度”进行智能更新检查
          if (
            cat.key === "read_progress" &&
            localCount === remoteCount &&
            localCount > 0
          ) {
            const localContentStr = sortAndStringify(localData);
            const remoteContentStr = sortAndStringify(remoteData);

            if (localContentStr !== remoteContentStr) {
              // 内容不一致，根据整体时间戳判断哪边是更新的
              const updateBadge =
                '<span class="s1p-progress-update-badge">（内容更新）</span>';
              if (localNewer) {
                localBadge = updateBadge;
              } else {
                remoteBadge = updateBadge;
              }
            }
          }

          return `
            <div class="s1p-sync-comparison-row">
                <div class="s1p-sync-comparison-label">${cat.label}</div>
                <div class="s1p-sync-comparison-value">${localCount} ${localBadge}</div>
                <div class="s1p-sync-comparison-value">${remoteCount} ${remoteBadge}</div>
            </div>
        `;
        })
        .join("");

      return `
        ${title}
        ${rootCauseNoticeHtml}
        ${cleanupNoticeHtml}
        ${lastActionHtml}
        <div class="s1p-sync-comparison-table">
            <div class="s1p-sync-comparison-row s1p-sync-comparison-header">
                <div>数据项</div>
                <div>本地数量</div>
                <div>云端数量</div>
            </div>
            ${tableRows}
            <div class="s1p-sync-comparison-row">
                <div class="s1p-sync-comparison-label">最后更新</div>
                <div class="s1p-sync-comparison-value">${localTime} ${localNewer && !isConflict ? newerBadge : ""
        }</div>
                <div class="s1p-sync-comparison-value">${remoteTime} ${!localNewer && !isConflict ? newerBadge : ""
        }</div>
            </div>
        </div>
    `;
    };

    /*__S1P_TEST_HOOK_10__*/

    /**
     * [NEW] 获取当前页面的帖子ID
     * @returns {string|null} 帖子ID或null
     */
    const getCurrentThreadId = () => {
      const threadIdMatch = window.location.href.match(/thread-(\d+)-/);
      if (threadIdMatch && threadIdMatch[1]) {
        return threadIdMatch[1];
      }
      const params = new URLSearchParams(window.location.search);
      const tid = params.get("tid") || params.get("ptid");
      if (tid) {
        return tid;
      }
      const tidInput = document.querySelector('input[name="tid"]#tid');
      if (tidInput && tidInput.value) {
        return tidInput.value;
      }
      return null;
    };

    // 导航栏的“拉取 / 推送”只是安全比较流程的方向偏好：方向只决定对比弹窗里
    // 先推荐哪一侧，不会让任何一侧被静默覆盖。
    const normalizeManualSyncPreferredDirection = (value) => {
      const normalized = String(value || "").trim();
      return normalized === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
        normalized === AUTO_SYNC_INDICATOR_OPERATION_PULL
        ? normalized
        : "";
    };

    // [ARCH-INV-1] 手动同步同样存在“导出快照 → 网络推送（数秒）→ 写基线”的窗口，
    // 期间的内容写入不得被基线误记为已覆盖。导出快照时抓取代数，写基线时绑定。
    let manualCoveredContentGeneration = 0;
    const captureManualCoveredContentGeneration = () => {
      manualCoveredContentGeneration = getLocalContentGeneration();
      return manualCoveredContentGeneration;
    };

    const handleManualSync = async (
      suppressInitialMessage = false,
      isInitialSetup = false,
      options = {}
    ) => {
      const MANUAL_SYNC_LOCK_BUSY_MESSAGE =
        "当前有其他同步任务正在执行，本次手动同步已跳过，请稍后再试。";
      const MANUAL_SYNC_LOCK_LOST_MESSAGE =
        "手动同步锁已失效，本次任务已中止，请重新发起同步。";
      // 首次设置后的首次同步检查走当前实际传输（LAN 开启时走 LAN，立即灌入 Hub）；
      // 用户主动点“手动同步”仍走 Gist，作为备份。
      const manualSyncTransport = isInitialSetup ? "" : "gist";
      const useSettingsSecondaryModal =
        options?.useSettingsSecondaryModal === true;
      const withManualSyncModalOptions = (modalOptions = {}) => ({
        ...(modalOptions || {}),
        ...(useSettingsSecondaryModal ? { useSettingsSecondaryModal: true } : {}),
      });

      if (getManualSyncInFlightPromise()) {
        if (!suppressInitialMessage) {
          showMessage("手动同步正在进行，请稍候...", null);
        }
        emitSyncCompletionLog({
          scope: "manual_sync",
          scopeLabel: "手动同步",
          outcome: "skipped",
          result: { status: "skipped", reason: "manual_sync_busy" },
        });
        return getManualSyncInFlightPromise();
      }
      if (getForceSyncInFlight()) {
        if (!suppressInitialMessage) {
          showMessage("手动同步正在进行，请稍候...", null);
        }
        emitSyncCompletionLog({
          scope: "manual_sync",
          scopeLabel: "手动同步",
          outcome: "skipped",
          result: { status: "skipped", reason: "force_sync_busy" },
        });
        return false;
      }

      if (
        !(await acquireManualSyncLock({
          preemptActiveSync: isInitialSetup,
          preemptScope: isInitialSetup
            ? SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY
            : SYNC_PREEMPT_SCOPE_ALL,
          operation: "initial_setup_manual_sync",
        }))
      ) {
        showMessage(MANUAL_SYNC_LOCK_BUSY_MESSAGE, false);
        emitSyncCompletionLog({
          scope: "manual_sync",
          scopeLabel: "手动同步",
          outcome: "skipped",
          result: { status: "skipped", reason: "manual_sync_busy" },
        });
        return false;
      }
      const pendingForegroundRemoteSyncAtStart =
        getPendingForegroundRemoteSyncRequest();
      clearLocalAutoSyncSchedulingForManualOverride();
      startManualSyncLockHeartbeat();
      let manualSyncLockHeldByThisRun = true;
      recordSyncTraceEvent("manual_sync_lock_acquired", {
        scope: "manual_sync",
        status: "running",
        message: "手动同步已取得同步锁",
        details: { isInitialSetup },
      });

      const assertManualSyncLockOwned = (stage) => {
        assertSyncLockOwned(SYNC_LOCK_MODE_MANUAL, `manual_sync:${stage}`);
      };
      const runWithManualSyncLockGuard = async (stage, callback) => {
        assertManualSyncLockOwned(`${stage}:before`);
        const result = await callback();
        assertManualSyncLockOwned(`${stage}:after`);
        return result;
      };
      const releaseManualSyncLockForDecision = () => {
        if (!manualSyncLockHeldByThisRun) {
          return;
        }
        stopManualSyncLockHeartbeat();
        releaseManualSyncLock();
        manualSyncLockHeldByThisRun = false;
        recordSyncTraceEvent("manual_sync_lock_released_for_choice", {
          scope: "manual_sync",
          status: "waiting",
          message: "手动同步进入用户选择阶段，已临时释放同步锁",
        });
      };
      const ensureManualSyncLockForDecisionAction = async (stage) => {
        if (manualSyncLockHeldByThisRun && isSyncLockOwned(SYNC_LOCK_MODE_MANUAL)) {
          return true;
        }
        if (manualSyncLockHeldByThisRun) {
          stopManualSyncLockHeartbeat();
          releaseManualSyncLock();
          manualSyncLockHeldByThisRun = false;
        }
        if (!(await acquireManualSyncLock())) {
          showMessage(MANUAL_SYNC_LOCK_BUSY_MESSAGE, false);
          return false;
        }
        startManualSyncLockHeartbeat();
        manualSyncLockHeldByThisRun = true;
        assertManualSyncLockOwned(`${stage}:lock_ready`);
        return true;
      };

      const currentManualSyncPromise = new Promise((resolve) => {
        let manualCompletionLogged = false;
        let manualCompletionResult = null;
        const setManualCompletionResult = (result) => {
          if (result && typeof result === "object" && !Array.isArray(result)) {
            manualCompletionResult = result;
          }
          return manualCompletionResult;
        };
        const getManualCompletionResultForValue = (value) => {
          if (manualCompletionResult) {
            return manualCompletionResult;
          }
          if (value === true) {
            return { status: "success", action: "manual_sync" };
          }
          if (value === false) {
            return { status: "failure", reason: "manual_sync_failed" };
          }
          return { status: "skipped", reason: "manual_sync_cancelled" };
        };
        const resolveManualSync = (value, result = null) => {
          if (result) {
            setManualCompletionResult(result);
          }
          if (!manualCompletionLogged) {
            manualCompletionLogged = true;
            emitSyncCompletionLog({
              scope: "manual_sync",
              scopeLabel: "手动同步",
              outcome: getManualCompletionResultForValue(value).status,
              result: getManualCompletionResultForValue(value),
            });
          }
          resolve(value);
        };
        (async () => {
          const settings = getSettings();
          if (
            !settings.syncRemoteEnabled ||
            !settings.syncRemoteGistId ||
            !settings.syncRemotePat
          ) {
            showMessage("远程同步未启用或配置不完整。", false);
            return resolveManualSync(false, {
              status: "skipped",
              reason: "sync_not_ready",
            });
          }

          let remoteMetaUpdatedAt;
          recordSyncAttempt("manual", "manual_sync");
          recordSyncTraceEvent("manual_sync_start", {
            scope: "manual_sync",
            status: "running",
            message: isInitialSetup ? "初始化手动同步开始" : "手动同步开始",
            details: {
              isInitialSetup,
              suppressInitialMessage,
              triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
            },
          });
          const buildManualSyncDiagnosticsContext = (overrides = {}) => ({
            triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
            localSyncDeviceId: getLocalSyncDeviceId(settings),
            ...overrides,
          });
          // 含导入的动作：拉取/初始恢复/合并回写。它们先推送合并结果、再把同一份
          // 内容导入本地，因此基线必须使用“导入后的代数”。
          const isManualPullOnlyAction = (action = "") =>
            action === "manual_pull" ||
            action === "initial_pull_recover" ||
            action === "smart_merge_pull";

          const noteManualSuccess = (
            action,
            syncBaseline = null,
            diagnosticContext = {}
          ) => {
            setManualCompletionResult({
              status: "success",
              action,
              remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || null,
            });
            clearPendingAutoSyncRequest();
            clearAutoSyncRuntimeQueue();
            clearAutoSyncConflictPause();
            let foregroundPendingSettlement = {
              status: "skipped",
              reason: "missing_sync_baseline",
            };
            if (syncBaseline) {
              // 推送类动作绑定导出时代数；拉取类使用导入后的代数。两者都必须显式提供。
              const manualBaselineGenerationRaw =
                syncBaseline?.localContentGeneration;
              const manualBaselineGeneration = isManualPullOnlyAction(action)
                ? manualBaselineGenerationRaw !== null &&
                  manualBaselineGenerationRaw !== undefined &&
                  Number.isFinite(Number(manualBaselineGenerationRaw))
                  ? Number(manualBaselineGenerationRaw)
                  : getLocalContentGeneration()
                : manualCoveredContentGeneration;
              commitSyncedBaseline({
                syncBaseline,
                coveredContentGeneration: manualBaselineGeneration,
                reason: action,
              });
              manualCoveredContentGeneration = 0;
              foregroundPendingSettlement =
                settlePendingForegroundRemoteSyncRequestIfCovered(
                  pendingForegroundRemoteSyncAtStart,
                  "manual_sync_success"
                );
            }
            // 手动同步成功后，立即覆盖后台指示器的旧失败/冲突态，避免残留样式持续到 TTL 结束。
            setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_SUCCESS, {
              source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
              reason: action,
              operation: getAutoSyncIndicatorOperationFromSyncAction(action),
            });
            recordSuccessfulRemoteWriteIfNeeded({
              action,
              remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || null,
              contentHash: syncBaseline?.contentHash || "",
              threadId:
                normalizeNumericId(diagnosticContext.threadId) ||
                getCurrentThreadId() ||
                "",
              syncMode: "manual",
              deviceId: getLocalSyncDeviceId(settings),
              sessionId: SYNC_RUNTIME_SESSION_ID,
            });
            resetAutoSyncFailureState();
            recordSyncSuccess(
              action,
              "manual",
              buildManualSyncDiagnosticsContext(diagnosticContext)
            );
            recordSyncTraceEvent("manual_sync_action_success", {
              scope: "manual_sync",
              status: "success",
              message: "手动同步动作成功",
              details: {
                action,
                remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || "",
                contentHash: shortHashForLog(syncBaseline?.contentHash),
                foregroundPendingSettlement:
                  foregroundPendingSettlement.status || "",
              },
            });
            updateLastSyncTimeDisplay();
          };
          const noteManualFailure = (message, diagnosticContext = {}) => {
            setManualCompletionResult({
              status: "failure",
              error: message || "未知错误",
            });
            setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_FAILURE);
            recordSyncFailure(
              message,
              "manual",
              buildManualSyncDiagnosticsContext(diagnosticContext)
            );
            recordSyncTraceEvent("manual_sync_action_failure", {
              scope: "manual_sync",
              status: "failure",
              message: "手动同步动作失败",
              details: { error: message || "未知错误" },
              level: "error",
            });
            updateLastSyncTimeDisplay();
          };
          const noteManualConflict = (reason, diagnosticContext = {}) => {
            setManualCompletionResult({
              status: "conflict",
              reason: reason || "manual_conflict",
            });
            clearPendingAutoSyncRequest();
            clearForegroundFollowUpSoftBlock();
            setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_CONFLICT);
            recordSyncConflict(
              reason,
              "manual",
              buildManualSyncDiagnosticsContext(diagnosticContext)
            );
            recordSyncTraceEvent("manual_sync_action_conflict", {
              scope: "manual_sync",
              status: "conflict",
              message: "手动同步动作检测到冲突",
              details: { reason: reason || "manual_conflict" },
              level: "warn",
            });
            updateLastSyncTimeDisplay();
          };
          const tryReacquireDecisionLock = async (stage) => {
            if (await ensureManualSyncLockForDecisionAction(stage)) {
              recordSyncTraceEvent("manual_sync_lock_reacquired", {
                scope: "manual_sync",
                status: "running",
                message: "手动同步选择动作已重新取得锁",
                details: { stage },
              });
              return true;
            }
            resolveManualSync(false, {
              status: "skipped",
              reason: "manual_sync_busy",
              stage,
            });
            return false;
          };
          const resolveWithLockLostNotice = (stage = "") => {
            showMessage(MANUAL_SYNC_LOCK_LOST_MESSAGE, false);
            resolveManualSync(false, {
              status: "skipped",
              reason: "lock_lost",
              stage,
            });
          };
          const handleManualLockLostError = (error) => {
            if (error?.code !== SYNC_LOCK_LOST_CODE) {
              return false;
            }
            resolveWithLockLostNotice(error?.syncLockStage || "unknown");
            return true;
          };
          const fetchLatestValidatedRemoteForDecision = async (
            stageSuffix,
            emptyDataErrorMessage
          ) => {
            const { data: latestRawRemoteData, meta: latestMeta } =
              await runWithManualSyncLockGuard(
                `fetch_remote_data_${stageSuffix}`,
                () => fetchRemoteData({ transport: manualSyncTransport })
              );
            if (Object.keys(latestRawRemoteData).length === 0) {
              throw new Error(emptyDataErrorMessage);
            }
            const latestRemoteDataObject = await runWithManualSyncLockGuard(
              `validate_remote_data_${stageSuffix}`,
              () => migrateAndValidateRemoteData(latestRawRemoteData)
            );
            return {
              remoteDataObject: latestRemoteDataObject,
              remoteUpdatedAt:
                typeof latestMeta?.updatedAt === "string"
                  ? latestMeta.updatedAt
                  : null,
            };
          };

          if (!suppressInitialMessage) {
            showMessage("正在检查云端数据...", null);
          }

          try {
            const { data: rawRemoteData, meta } = await runWithManualSyncLockGuard(
              "fetch_remote_data",
              () => fetchRemoteData({ transport: manualSyncTransport })
            );
            remoteMetaUpdatedAt =
              typeof meta?.updatedAt === "string" ? meta.updatedAt : undefined;

            const remoteExists = Object.keys(rawRemoteData).length > 0;
            recordSyncTraceEvent("manual_sync_remote_loaded", {
              scope: "manual_sync",
              status: "running",
              message: "手动同步已读取云端数据",
              details: {
                remoteExists,
                remoteUpdatedAt: remoteMetaUpdatedAt || "",
                isInitialSetup,
              },
            });

            // [优化] 如果是首次设置且本地为空环境，且云端有数据，则直接引导拉取
            if (isInitialSetup && isLocalDataEmpty() && remoteExists) {
              await runWithManualSyncLockGuard(
                "validate_remote_data_for_initial_pull",
                () => migrateAndValidateRemoteData(rawRemoteData)
              );
              const pullAction = {
                text: "立即从云端恢复数据",
                className: "s1p-confirm",
                action: async () => {
                  if (!(await tryReacquireDecisionLock("initial_pull_recover"))) {
                    return;
                  }
                  try {
                    const {
                      remoteDataObject: latestRemoteDataObj,
                      remoteUpdatedAt: latestRemoteUpdatedAt,
                    } = await fetchLatestValidatedRemoteForDecision(
                      "initial_pull_confirm",
                      "云端没有数据，无法恢复。"
                    );

                    const result = applyRemoteSnapshotToLocal({
                      remoteDataObject: latestRemoteDataObj,
                      origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
                    });
                    if (result.success) {
                      const syncBaseline = await buildImportedSyncBaselineState({
                        remoteDataObject: latestRemoteDataObj,
                        remoteUpdatedAt: latestRemoteUpdatedAt,
                      });
                      GM_setValue("s1p_last_sync_timestamp", Date.now());
                      noteManualSuccess(
                        "initial_pull_recover",
                        syncBaseline,
                        {
                          remoteWriter: latestRemoteDataObj.lastWriter || null,
                        }
                      );
                      showMessage("恢复成功！页面即将刷新。", true);
                      setTimeout(() => {
                        location.reload();
                      }, 1200);
                      resolveManualSync(true);
                    } else {
                      noteManualFailure(result.message);
                      showMessage(`恢复失败：${String(result.message || "未知错误").replace(/^导入失败[:：]\s*/, "")}`, false);
                      resolveManualSync(false);
                    }
                  } catch (error) {
                    if (handleManualLockLostError(error)) {
                      return;
                    }
                    noteManualFailure(error?.message || "恢复失败");
                    showMessage(`恢复失败：${error?.message || "未知错误"}`, false);
                    resolveManualSync(false);
                  }
                },
              };
              const cancelAction = {
                text: "暂不恢复",
                className: "s1p-cancel",
                action: () => {
                  showMessage("已跳过数据恢复。", null);
                  resolveManualSync(null);
                },
              };
              releaseManualSyncLockForDecision();
              recordSyncTraceEvent("manual_sync_waiting_user_choice", {
                scope: "manual_sync",
                status: "waiting",
                message: "初始化同步等待用户确认是否从云端恢复",
                details: { choice: "initial_pull_recover" },
              });
              createAdvancedConfirmationModal(
                "初始化 S1 Plus 同步",
                "检测到这台电脑尚无本地数据，但云端已有备份，是否立即从云端恢复您的配置？",
                [pullAction, cancelAction],
                withManualSyncModalOptions({
                  modalClassName: "s1p-sync-modal",
                  contentSize: "expanded",
                  onDismiss: () => {
                    resolveManualSync(null);
                  },
                })
              );
              return;
            }

            if (!remoteExists) {
              const pushAction = {
                text: "推送本地数据到云端",
                className: "s1p-confirm",
                action: async () => {
                  if (!(await tryReacquireDecisionLock("initial_push_seed"))) {
                    return;
                  }
                  showMessage("正在向云端推送数据...", null);
                  try {
                    captureManualCoveredContentGeneration();
                    const localData = await runWithManualSyncLockGuard(
                      "export_local_data_initial_push",
                      () => exportLocalDataObject()
                    );
                    const pushResult = await runWithManualSyncLockGuard(
                      "push_initial_local_data",
                      () =>
                        pushRemoteData(localData, {
                          expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                          transport: manualSyncTransport,
                          writerContext: {
                            action: "initial_push_seed",
                            syncMode: "manual",
                            threadId: getCurrentThreadId() || "",
                          },
                          settingsSnapshot: settings,
                        })
                    );
                    GM_setValue("s1p_last_sync_timestamp", Date.now());
                    GM_setValue("s1p_last_manual_sync_info", {
                      action: "push",
                      timestamp: Date.now(),
                    });
                    noteManualSuccess("initial_push_seed", buildSyncBaselineStateForDataPair({
                      localDataObject: localData,
                      remoteUpdatedAt: pushResult?.updatedAt || null,
                    }), {
                      remoteWriter: pushResult?.writerMetadata || null,
                    });
                    showMessage("推送成功！已初始化云端备份。", true);
                    resolveManualSync(true);
                  } catch (e) {
                    if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                      noteManualConflict("remote_changed_before_initial_push");
                      showMessage(
                        "推送失败：云端数据已变化，请重新发起全局手动同步。",
                        false
                      );
                      resolveManualSync(false);
                      return;
                    }
                    noteManualFailure(e.message);
                    showMessage(`推送失败：${e.message}`, false);
                    resolveManualSync(false);
                  }
                },
              };
              const cancelAction = {
                text: "取消",
                className: "s1p-cancel",
                action: () => {
                  showMessage("操作已取消。", null);
                  resolveManualSync(null);
                },
              };
              releaseManualSyncLockForDecision();
              recordSyncTraceEvent("manual_sync_waiting_user_choice", {
                scope: "manual_sync",
                status: "waiting",
                message: "初始化同步等待用户确认是否推送本地数据",
                details: { choice: "initial_push_seed" },
              });
              createAdvancedConfirmationModal(
                "初始化云端同步",
                "<p>检测到云端备份为空，是否将当前本地数据作为初始版本推送到云端？</p>",
                [pushAction, cancelAction],
                withManualSyncModalOptions({
                  modalClassName: "s1p-sync-modal",
                  contentSize: "expanded",
                  allowBodyHtml: true,
                  onDismiss: () => {
                    resolveManualSync(null);
                  },
                })
              );
              return;
            }

            const remote = await runWithManualSyncLockGuard(
              "validate_remote_data",
              () => migrateAndValidateRemoteData(rawRemoteData)
            );
            captureManualCoveredContentGeneration();
            const localDataObject = await runWithManualSyncLockGuard(
              "export_local_data",
              () => exportLocalDataObject()
            );
            const versionDecision = decideSyncActionByVersion({
              localDataObject,
              remoteDataObject: remote,
              remoteUpdatedAt: remoteMetaUpdatedAt,
            });
            const currentThreadId = getCurrentThreadId();
            const pendingCleanupInfo = getPendingCleanupInfo();
            const decisionDiagnostics = {
              localHash: shortHashForLog(localDataObject.contentHash),
              remoteHash: shortHashForLog(remote.contentHash),
              baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
              cleanupInfo: pendingCleanupInfo,
              threadId: currentThreadId || "",
              remoteWriter: remote.lastWriter || null,
            };
            recordSyncTraceEvent("manual_sync_decision", {
              scope: "manual_sync",
              status: "running",
              message: "手动同步决策完成",
              details: {
                action: versionDecision.action || "",
                reason: versionDecision.reason || "",
                localNewer: versionDecision.localNewer === true,
                remoteUpdatedAt: remoteMetaUpdatedAt || "",
                ...decisionDiagnostics,
              },
            });

            if (versionDecision.action === "no_change") {
              clearPendingCleanupInfo();
              showMessage("数据已是最新，无需同步。", true);
              GM_setValue("s1p_last_sync_timestamp", Date.now());
              noteManualSuccess(
                "no_change",
                buildSyncBaselineStateForDataPair({
                  localDataObject,
                  remoteDataObject: remote,
                  remoteUpdatedAt: remoteMetaUpdatedAt || null,
                }),
                decisionDiagnostics
              );
              return resolveManualSync(true);
            }

            const localNewer = versionDecision.localNewer === true;
            const activeConflictPause = getActiveAutoSyncConflictPause();
            const cleanupShortcutDecision = await evaluateCleanupSyncShortcut({
              pendingCleanupInfo,
              localDataObject,
              remoteDataObject: remote,
              versionDecision,
              currentThreadId,
              activeConflictPause,
            });

            if (pendingCleanupInfo && !cleanupShortcutDecision.allowed) {
              console.log("S1 Plus (Sync): cleanup shortcut guard blocked.", {
                reason: cleanupShortcutDecision.reason,
                source: pendingCleanupInfo.source,
                currentThreadId: currentThreadId || "",
                deletedCount: pendingCleanupInfo.deletedCount,
              });
              saveSyncDiagnostics(
                mergeSyncDiagnosticsContext(getSyncDiagnostics(), {
                  ...buildManualSyncDiagnosticsContext(decisionDiagnostics),
                  syncResultKind: "blocked",
                  syncResultCode: "cleanup_shortcut_rejected",
                  syncBlockKind: "cleanup_guard",
                  syncBlockReason: cleanupShortcutDecision.reason,
                })
              );
            }

            if (cleanupShortcutDecision.allowed) {
              const cleanupMessages = getCleanupSyncMessageBundle(
                cleanupShortcutDecision.cleanupInfo
              );
              console.log(
                "S1 Plus (Sync): cleanup provenance guard passed, executing cleanup shortcut push.",
                {
                  source: cleanupShortcutDecision.cleanupInfo?.source || "",
                  currentThreadId: currentThreadId || "",
                  deletedCount: cleanupShortcutDecision.cleanupInfo?.deletedCount || 0,
                }
              );
              showMessage(cleanupMessages.syncingMessage, null);
              try {
                const pushResult = await runWithManualSyncLockGuard(
                  "push_cleanup_auto_sync",
                  () =>
                    pushRemoteData(localDataObject, {
                      expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                      transport: manualSyncTransport,
                      writerContext: {
                        action: "cleanup_shortcut_push",
                        syncMode: "manual",
                        threadId: getCurrentThreadId() || "",
                      },
                      settingsSnapshot: settings,
                    })
                );
                clearPendingCleanupInfo();
                GM_setValue("s1p_last_sync_timestamp", Date.now());
                GM_setValue("s1p_last_manual_sync_info", {
                  action: "push",
                  timestamp: Date.now(),
                });
                noteManualSuccess(
                  "cleanup_shortcut_push",
                  buildSyncBaselineStateForDataPair({
                    localDataObject,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                  }),
                  {
                    ...decisionDiagnostics,
                    remoteWriter: pushResult?.writerMetadata || null,
                  }
                );
                showMessage(cleanupMessages.successMessage, true);
                return resolveManualSync(true);
              } catch (e) {
                if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                  noteManualConflict(
                    "remote_changed_before_cleanup_push",
                    decisionDiagnostics
                  );
                  showMessage(
                    "自动推送失败：云端数据已变化，请重新发起全局手动同步。",
                    false
                  );
                  return resolveManualSync(false);
                }
                noteManualFailure(e.message, decisionDiagnostics);
                showMessage(`自动推送失败：${e.message}`, false);
                return resolveManualSync(false);
              }
            }

            // 当在帖子内且只有当前帖子的阅读进度变化时，自动处理。
            if (
              currentThreadId &&
              !getIsInitialSyncInProgress() &&
              (versionDecision.action === "push" || versionDecision.action === "pull") &&
              localDataObject.baseContentHash === remote.baseContentHash
            ) {
              if (localNewer) {
                showMessage(
                  "阅读进度已更新，正在自动推送到云端...",
                  null
                );
                try {
                  const pushResult = await runWithManualSyncLockGuard(
                    "push_smart_progress",
                    () =>
                      pushRemoteData(localDataObject, {
                        expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                        transport: manualSyncTransport,
                        writerContext: {
                          action: "smart_progress_push",
                          syncMode: "manual",
                          threadId: getCurrentThreadId() || "",
                        },
                        settingsSnapshot: settings,
                      })
                  );
                  GM_setValue("s1p_last_sync_timestamp", Date.now());
                  noteManualSuccess(
                    "smart_progress_push",
                    buildSyncBaselineStateForDataPair({
                      localDataObject,
                      remoteUpdatedAt: pushResult?.updatedAt || null,
                  }),
                    {
                      ...decisionDiagnostics,
                      remoteWriter: pushResult?.writerMetadata || null,
                    }
                  );
                  showMessage("已将本地最新进度推送到云端。", true);
                  return resolveManualSync(true);
                } catch (e) {
                  if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                    noteManualConflict(
                      "remote_changed_before_smart_push",
                      decisionDiagnostics
                    );
                    showMessage(
                      "自动推送失败：云端数据已变化，请重新发起全局手动同步。",
                      false
                    );
                    return resolveManualSync(false);
                  }
                  noteManualFailure(e.message, decisionDiagnostics);
                  showMessage(`自动推送失败：${e.message}`, false);
                  return resolveManualSync(false);
                }
              } else {
                showMessage("正在合并云端数据与当前阅读进度...", null);
                const { payload: mergedPayload, contentHash: mergedContentHash } =
                  await runWithManualSyncLockGuard(
                    "build_smart_merge_pull_payload",
                    () => buildMergedReadProgressPayload(localDataObject, remote)
                  );
                const pushResult = await runWithManualSyncLockGuard(
                  "push_smart_merge_pull_payload",
                  () =>
                    pushRemoteData(mergedPayload, {
                      expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                      transport: manualSyncTransport,
                      writerContext: {
                        action: "smart_merge_pull",
                        syncMode: "manual",
                        threadId: getCurrentThreadId() || "",
                      },
                      settingsSnapshot: settings,
                    })
                );
                assertManualSyncLockOwned("smart_merge_pull_import");
                applyRemoteSnapshotToLocal({
                  origin: SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
                  mergedPayload,
                });
                GM_setValue("s1p_last_sync_timestamp", Date.now());
                noteManualSuccess(
                  "smart_merge_pull",
                  buildSyncBaselineStateForDataPair({
                    localDataObject: mergedPayload,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                  }),
                  {
                    ...decisionDiagnostics,
                    remoteWriter: pushResult?.writerMetadata || null,
                  }
                );
                applyAutoPullRefreshPolicy({
                  action: "merged_read_progress",
                  reason: "manual_smart_merge_pull",
                  messages: createAutoPullRefreshMessages(
                    "已保留并合并最新阅读进度。正在刷新页面...",
                    "已保留并合并最新阅读进度。"
                  ),
                });
                return resolveManualSync(true);
              }
            }
            // --- 阅读进度自动处理结束 ---

            // 如果以上自动处理未通过，则进入手动选择流程
            const isConflict = versionDecision.action === "conflict";
            if (isConflict) {
              noteManualConflict(
                versionDecision.reason || "manual_decision_required",
                decisionDiagnostics
              );
            }
            const bodyHtml = createSyncComparisonHtml(
              localDataObject,
              remote,
              isConflict,
              pendingCleanupInfo,
              versionDecision,
              {
                currentThreadId,
                conflictPauseState: activeConflictPause,
              }
            );
            const pullAction = {
              text: "从云端拉取",
              className: "s1p-confirm",
              action: async () => {
                if (!(await tryReacquireDecisionLock("manual_pull_choice"))) {
                  return;
                }
                try {
                  const {
                    remoteDataObject: latestRemote,
                    remoteUpdatedAt: latestRemoteUpdatedAt,
                  } = await fetchLatestValidatedRemoteForDecision(
                    "manual_pull_confirm",
                    "云端没有数据，无法拉取。"
                  );
                  const result = applyRemoteSnapshotToLocal({
                    remoteDataObject: latestRemote,
                    origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
                  });
                  if (result.success) {
                    const syncBaseline = await buildImportedSyncBaselineState({
                      remoteDataObject: latestRemote,
                      remoteUpdatedAt: latestRemoteUpdatedAt,
                    });
                    clearPendingCleanupInfo();
                    GM_setValue("s1p_last_sync_timestamp", Date.now());
                    GM_setValue("s1p_last_manual_sync_info", {
                      action: "pull",
                      timestamp: Date.now(),
                    });
                    noteManualSuccess(
                      "manual_pull",
                      syncBaseline,
                      {
                        ...decisionDiagnostics,
                        remoteHash: shortHashForLog(latestRemote.contentHash),
                        remoteWriter: latestRemote.lastWriter || null,
                      }
                    );
                    showMessage(`拉取成功！页面即将刷新。`, true);
                    setTimeout(() => {
                      location.reload();
                    }, 1200);
                    resolveManualSync(true);
                  } else {
                    noteManualFailure(result.message, decisionDiagnostics);
                    showMessage(result.message || "导入失败", false);
                    resolveManualSync(false);
                  }
                } catch (error) {
                  if (handleManualLockLostError(error)) {
                    return;
                  }
                  noteManualFailure(
                    error?.message || "导入失败",
                    decisionDiagnostics
                  );
                  showMessage(`导入失败：${error?.message || "未知错误"}`, false);
                  resolveManualSync(false);
                }
              },
            };
            const pushAction = {
              text: "向云端推送",
              className: "s1p-confirm",
              action: async () => {
                if (!(await tryReacquireDecisionLock("manual_push_choice"))) {
                  return;
                }
                try {
                  const pushResult = await runWithManualSyncLockGuard(
                    "push_manual_choice",
                    () =>
                      pushRemoteData(localDataObject, {
                        expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                        transport: manualSyncTransport,
                        writerContext: {
                          action: "manual_push",
                          syncMode: "manual",
                          threadId: getCurrentThreadId() || "",
                        },
                        settingsSnapshot: settings,
                      })
                  );
                  clearPendingCleanupInfo();
                  GM_setValue("s1p_last_sync_timestamp", Date.now());
                  GM_setValue("s1p_last_manual_sync_info", {
                    action: "push",
                    timestamp: Date.now(),
                  });
                  noteManualSuccess(
                    "manual_push",
                    buildSyncBaselineStateForDataPair({
                      localDataObject,
                      remoteUpdatedAt: pushResult?.updatedAt || null,
                  }),
                    {
                      ...decisionDiagnostics,
                      remoteWriter: pushResult?.writerMetadata || null,
                    }
                  );
                  showMessage("推送成功！已更新云端备份。", true);
                  resolveManualSync(true);
                } catch (e) {
                  if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                    noteManualConflict(
                      "remote_changed_before_manual_push",
                      decisionDiagnostics
                    );
                    showMessage(
                      "推送失败：云端数据已变化，请重新发起全局手动同步。",
                      false
                    );
                    resolveManualSync(false);
                    return;
                  }
                  noteManualFailure(e.message, decisionDiagnostics);
                  showMessage(`推送失败：${e.message}`, false);
                  resolveManualSync(false);
                }
              },
            };
            const cancelAction = {
              text: "取消",
              className: "s1p-cancel",
              action: () => {
                showMessage("操作已取消。", null);
                resolveManualSync(null);
              },
            };
            releaseManualSyncLockForDecision();
            const preferredDirection = normalizeManualSyncPreferredDirection(
              options?.preferredDirection
            );
            recordSyncTraceEvent("manual_sync_waiting_user_choice", {
              scope: "manual_sync",
              status: "waiting",
              message: "手动同步等待用户选择拉取、推送或取消",
              details: {
                action: versionDecision.action || "",
                reason: versionDecision.reason || "",
                isConflict,
                preferredDirection,
              },
            });
            createAdvancedConfirmationModal(
              preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PUSH
                ? "手动同步选择（推送优先）"
                : preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PULL
                  ? "手动同步选择（拉取优先）"
                  : "手动同步选择",
              bodyHtml,
              preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PUSH
                ? [pushAction, pullAction, cancelAction]
                : [pullAction, pushAction, cancelAction],
              withManualSyncModalOptions({
                modalClassName: "s1p-sync-modal",
                contentSize: "expanded",
                allowBodyHtml: true,
                onDismiss: () => {
                  resolveManualSync(null);
                },
              })
            );
          } catch (error) {
            if (handleManualLockLostError(error)) {
              return;
            }
            const corruptionErrorMessage = "云端备份已损坏";
            if (error?.message.includes(corruptionErrorMessage)) {
              const forcePushAction = {
                text: "强制推送，覆盖云端",
                className: "s1p-confirm",
                action: async () => {
                  if (
                    !(await tryReacquireDecisionLock("manual_force_push_repair"))
                  ) {
                    return;
                  }
                  try {
                    captureManualCoveredContentGeneration();
                    const localDataObjectForPush = await runWithManualSyncLockGuard(
                      "export_local_data_force_repair",
                      () => exportLocalDataObject()
                    );
                    const pushResult = await runWithManualSyncLockGuard(
                      "push_force_repair",
                      () =>
                        pushRemoteData(localDataObjectForPush, {
                          expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                          transport: manualSyncTransport,
                          writerContext: {
                            action: "manual_force_push_repair",
                            syncMode: "manual",
                            threadId: getCurrentThreadId() || "",
                          },
                          settingsSnapshot: settings,
                        })
                    );
                    GM_setValue("s1p_last_sync_timestamp", Date.now());
                    GM_setValue("s1p_last_manual_sync_info", {
                      action: "push",
                      timestamp: Date.now(),
                    });
                    noteManualSuccess("manual_force_push_repair", buildSyncBaselineStateForDataPair({
                      localDataObject: localDataObjectForPush,
                      remoteUpdatedAt: pushResult?.updatedAt || null,
                    }), {
                      remoteWriter: pushResult?.writerMetadata || null,
                    });
                    showMessage("推送成功！已使用本地数据修复云端备份。", true);
                    resolveManualSync(true);
                  } catch (e) {
                    if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                      noteManualConflict("remote_changed_before_repair_push");
                      showMessage(
                        "强制推送失败：云端数据已变化，请重新发起全局手动同步。",
                        false
                      );
                      resolveManualSync(false);
                      return;
                    }
                    noteManualFailure(e.message);
                    showMessage(`强制推送失败：${e.message}`, false);
                    resolveManualSync(false);
                  }
                },
              };
              const cancelAction = {
                text: "暂不处理",
                className: "s1p-cancel",
                action: () => {
                  showMessage("操作已取消。云端备份仍处于损坏状态。", null);
                  resolveManualSync(null);
                },
              };
              releaseManualSyncLockForDecision();
              recordSyncTraceEvent("manual_sync_waiting_user_choice", {
                scope: "manual_sync",
                status: "waiting",
                message: "云端备份损坏，等待用户确认是否强制修复",
                details: { choice: "manual_force_push_repair" },
              });
              createAdvancedConfirmationModal(
                "检测到云端备份损坏",
                `<p class="s1p-sync-danger-text">云端备份文件校验失败，为保护数据已暂停同步。</p><p>是否用当前健康的本地数据强制覆盖云端损坏的备份？</p>`,
                [forcePushAction, cancelAction],
                withManualSyncModalOptions({
                  modalClassName: "s1p-sync-modal",
                  contentSize: "expanded",
                  allowBodyHtml: true,
                  onDismiss: () => {
                    resolveManualSync(null);
                  },
                })
              );
            } else {
              noteManualFailure(error.message);
              showMessage(`操作失败：${error.message}`, false);
              resolveManualSync(false);
            }
          }
        })().catch((error) => {
          if (error?.code === SYNC_LOCK_LOST_CODE) {
            console.warn("S1 Plus: 手动同步因锁失效被中止。", {
              mode: error?.syncLockMode || SYNC_LOCK_MODE_MANUAL,
              stage: error?.syncLockStage || "unknown",
            });
            showMessage(MANUAL_SYNC_LOCK_LOST_MESSAGE, false);
            resolveManualSync(false);
            return;
          }
          const fallbackMessage = error?.message || "未知错误";
          console.error("S1 Plus: 手动同步发生未捕获异常:", error);
          recordSyncFailure(fallbackMessage, "manual");
          updateLastSyncTimeDisplay();
          showMessage(`操作失败：${fallbackMessage}`, false);
          resolveManualSync(false);
        });
      });

      setManualSyncInFlightPromise(currentManualSyncPromise);
      return currentManualSyncPromise.finally(() => {
        stopManualSyncLockHeartbeat();
        releaseManualSyncLock();
        refreshAutoSyncIndicatorAfterManualLockRelease();
        recordSyncTraceEvent("manual_sync_lock_released", {
          scope: "manual_sync",
          status: "released",
          message: "手动同步已释放同步锁并刷新指示器",
        });
        manualSyncLockHeldByThisRun = false;
        setManualSyncInFlightPromise(null);
      });
    };

    const createAdvancedConfirmationModal = (
      title,
      bodyHtml,
      buttons,
      options = {}
    ) => {
      const {
        modalClassName,
        allowTitleHtml = false,
        allowBodyHtml = false,
        onDismiss = null,
        useSettingsSecondaryModal = false,
        contentSize = "default",
      } = options;
      const renderedTitle = allowTitleHtml
        ? sanitizeAdvancedModalHtml(title)
        : String(title ?? "");
      const renderedBody = allowBodyHtml
        ? sanitizeAdvancedModalHtml(bodyHtml)
        : String(bodyHtml ?? "");

      // [修改] 新弹窗创建前优雅关闭旧弹窗，避免覆盖导致的流程悬挂。
      dismissExistingConfirmModal({ reason: "replaced", immediate: true });
      const surfaceContext = resolveS1pModalSurfaceContext(
        useSettingsSecondaryModal
      );
      const modal = document.createElement("div");
      modal.className = buildS1pModalSurfaceClassName(
        surfaceContext,
        "s1p-confirm-modal"
      );

      // [新增] 如果传入了自定义类名，则添加到 modal 元素上
      if (modalClassName) {
        modal.classList.add(modalClassName);
      }

      const content = document.createElement("div");
      content.className = buildS1pDialogContentClassName(
        surfaceContext,
        contentSize
      );

      const body = document.createElement("div");
      body.className = "s1p-confirm-body";

      const titleEl = document.createElement("div");
      titleEl.className = "s1p-confirm-title";
      if (allowTitleHtml) {
        titleEl.innerHTML = renderedTitle;
      } else {
        titleEl.textContent = renderedTitle;
      }

      const subtitleEl = document.createElement("div");
      subtitleEl.className = "s1p-confirm-subtitle";
      if (allowBodyHtml) {
        subtitleEl.innerHTML = renderedBody;
      } else {
        subtitleEl.textContent = renderedBody;
      }

      body.appendChild(titleEl);
      body.appendChild(subtitleEl);

      const footer = document.createElement("div");
      footer.className = "s1p-confirm-footer s1p-centered";

      const buttonEls = [];
      buttons.forEach((btn) => {
        const buttonEl = document.createElement("button");
        buttonEl.className = "s1p-confirm-btn";
        if (btn.className) {
          buttonEl.classList.add(
            ...String(btn.className)
              .split(/\s+/)
              .filter(Boolean)
          );
        }
        buttonEl.textContent = String(btn.text || "");
        footer.appendChild(buttonEl);
        buttonEls.push(buttonEl);
      });

      content.appendChild(body);
      content.appendChild(footer);
      modal.appendChild(content);

      let settled = false;
      let closing = false;
      let modalActionPending = false;
      const settleDismiss = (reason = "dismissed") => {
        if (settled) {
          return;
        }
        settled = true;
        if (typeof onDismiss === "function") {
          try {
            onDismiss(reason);
          } catch (error) {
            console.error("S1 Plus: 弹窗 onDismiss 执行失败。", error);
          }
        }
      };

      const closeModal = ({
        reason = "dismissed",
        invokeDismiss = true,
        immediate = false,
      } = {}) => {
        if (closing) {
          return;
        }
        if (invokeDismiss) {
          settleDismiss(reason);
        }
        closing = true;
        closeS1pModalSurface(modal, {
          content,
          surfaceContext,
          immediate,
          contentAnimationMs: 250,
        });
      };

      modal.s1p_api = {
        dismiss: ({ reason = "dismissed", immediate = false } = {}) =>
          closeModal({ reason, immediate, invokeDismiss: true }),
      };

      const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
      modal.addEventListener("click", (e) => {
        if (shouldCloseOnBackdropClick(e)) {
          const cancelButton = modal.querySelector(".s1p-confirm-btn.s1p-cancel");
          if (cancelButton) {
            cancelButton.click();
          } else {
            closeModal({ reason: "overlay_click" });
          }
        }
      });

      buttons.forEach((btn, index) => {
        const buttonEl = buttonEls[index];
        if (!buttonEl) return;
        const isCancelButton = /\bs1p-cancel\b/.test(
          String(btn.className || "")
        );
        buttonEl.addEventListener("click", async () => {
          if (modalActionPending && !isCancelButton) {
            return;
          }
          if (!btn.awaitAction) {
            settled = true;
            try {
              if (btn.action) {
                btn.action();
              }
            } catch (error) {
              console.error("S1 Plus: 弹窗按钮 action 执行失败。", error);
            } finally {
              closeModal({ invokeDismiss: false });
            }
            return;
          }
          modalActionPending = true;
          buttonEls.forEach((el, index) => {
            const targetBtn = buttons[index];
            const isCancel = /\bs1p-cancel\b/.test(
              String(targetBtn?.className || "")
            );
            if (el && !isCancel) {
              el.disabled = true;
            }
          });
          let shouldClose = true;
          try {
            if (btn.action) {
              const result = btn.action();
              if (result && typeof result.then === "function") {
                shouldClose = (await result) !== false;
              } else if (result === false) {
                shouldClose = false;
              }
            }
          } catch (error) {
            console.error("S1 Plus: 弹窗按钮 action 执行失败。", error);
          } finally {
            modalActionPending = false;
            buttonEls.forEach((el) => {
              if (el) el.disabled = false;
            });
          }
          if (shouldClose) {
            settled = true;
            closeModal({ invokeDismiss: false });
          }
        });
      });

      mountS1pModalSurface(modal, {
        content,
        surfaceContext,
        contentAnimationMs: 250,
      });
      return modal;
    };

    const addBlockButtonsToThreadRows = (rows = []) => {
      const THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT = {
        disabled: "开启后，确认时会同时屏蔽发帖人",
        enabled: "已启用：确认时会同时屏蔽发帖人",
      };
      const setThreadBlockAuthorButtonSelectedState = (button, isSelected) => {
        button.classList.toggle("s1p-selected", isSelected);
        button.setAttribute("aria-pressed", isSelected ? "true" : "false");
        button.dataset.fullTag = isSelected
          ? THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT.enabled
          : THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT.disabled;
      };
      const createThreadBlockAuthorButton = () => {
        const button = document.createElement("button");
        button.type = "button";
        button.className =
          "s1p-confirm-action-btn s1p-thread-block-author-btn s1p-has-tooltip";
        setThreadBlockAuthorButtonSelectedState(button, false);
        setSanitizedIconHtml(button, TOOLBAR_ICONS.blockUser);
        return button;
      };
      const blockThreadAuthor = async (authorId, authorName) => {
        const currentSettings = getSettings();
        if (currentSettings.enableUserBlocking !== true) {
          showMessage("帖子已屏蔽。自动拉黑未执行：请先开启“用户屏蔽功能”。", false);
          return;
        }
        if (!authorId || !authorName) {
          showMessage("帖子已屏蔽。自动拉黑未执行：未能识别发帖人。", false);
          return;
        }

        const blockedUsers = getBlockedUsers();
        if (blockedUsers[authorId]) {
          return;
        }

        const nativeSyncSucceeded = await blockUser(authorId, authorName);
        const latestSettings = getSettings();
        if (nativeSyncSucceeded) {
          const message = latestSettings.syncWithNativeBlacklist
            ? `已屏蔽帖子并拉黑作者 ${authorName}（已同步至论坛黑名单）。`
            : `已屏蔽帖子并拉黑作者 ${authorName}。`;
          showMessage(message, true);
          return;
        }
        showMessage(
          `已屏蔽帖子并拉黑作者 ${authorName}，但同步论坛黑名单失败。`,
          false
        );
      };

      if (!Array.isArray(rows) || rows.length === 0) return;

      // 核心修复：注入一个空的表头单元格，以匹配内容行的列数。
      // S1Plus 原脚本会给每个内容行动态添加一个“操作列”单元格，但没有给表头行添加，导致列数不匹配。
      // 此代码通过给表头也添加一个对应的占位单元格，使得结构恢复一致，从而让浏览器能够正确对齐所有列。
      const headerTr = document.querySelector("#threadlisttableid .th tr");
      if (headerTr && !headerTr.querySelector(".s1p-header-placeholder")) {
        const placeholderCell = document.createElement("td");
        placeholderCell.className = "s1p-header-placeholder";
        headerTr.appendChild(placeholderCell);
      }

      rows.forEach((row) => {
        if (!(row instanceof Element) || !row.isConnected) return;

        const tr = row.querySelector("tr");
        if (
          !tr ||
          row.querySelector(".s1p-options-cell") ||
          tr.classList.contains("ts") ||
          tr.classList.contains("th")
        )
          return;

        const titleElement = row.querySelector("th a.s.xst");
        if (!titleElement) return;

        const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
        const threadTitle = titleElement.textContent.trim();
        const authorLink = row.querySelector('td.by cite a[href*="space-uid-"]');
        const authorId = authorLink
          ? extractUidFromProfileHref(authorLink.href)
          : "";
        const authorName = authorLink ? authorLink.textContent.trim() : "";

        const optionsCell = document.createElement("td");
        optionsCell.className = "s1p-options-cell";

        const optionsBtn = document.createElement("div");
        optionsBtn.className = "s1p-options-btn";
        setCustomTooltip(optionsBtn, "屏蔽此贴");
        setSanitizedIconHtml(
          optionsBtn,
          SVG_ICON_KEBAB
        );

        const optionsMenu = document.createElement("div");
        optionsMenu.className = "s1p-options-menu s1p-confirm-wrapper";

        const content = buildConfirmationMarkup("屏蔽该帖子吗？");
        const confirmBar = content.querySelector(".s1p-confirm-bar");
        const confirmSeparator = content.querySelector(".s1p-confirm-separator");
        const blockAuthorBtn = createThreadBlockAuthorButton();
        if (confirmBar && confirmSeparator) {
          confirmBar.insertBefore(blockAuthorBtn, confirmSeparator);
        }
        optionsMenu.appendChild(content);

        const cancelBtn = optionsMenu.querySelector(".s1p-cancel");
        const confirmBtn = optionsMenu.querySelector(".s1p-confirm");
        blockAuthorBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const nextSelected = !blockAuthorBtn.classList.contains("s1p-selected");
          setThreadBlockAuthorButtonSelectedState(blockAuthorBtn, nextSelected);
        });

        cancelBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();

          const parentCell = e.currentTarget.closest(".s1p-options-cell");
          if (parentCell) {
            optionsMenu.style.visibility = "hidden";
            optionsMenu.style.opacity = "0";
            parentCell.style.pointerEvents = "none";
            setTimeout(() => {
              optionsMenu.style.removeProperty("visibility");
              optionsMenu.style.removeProperty("opacity");
              parentCell.style.removeProperty("pointer-events");
            }, 200);
          }
        });

        confirmBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          blockThread(threadId, threadTitle);

          const shouldBlockAuthor = blockAuthorBtn.classList.contains("s1p-selected");
          if (!shouldBlockAuthor) {
            return;
          }
          await blockThreadAuthor(authorId, authorName);
        });

        const updateOptionsMenuDirection = () => {
          // 根据当前可视空间动态决定左右方向，避免窄屏时菜单超出视口
          const rect = optionsCell.getBoundingClientRect();
          const menuWidth = optionsMenu.offsetWidth || 120;
          const viewportPadding = 8;
          const spaceOnLeft = rect.left;
          const spaceOnRight = getS1pLayoutViewportWidth() - rect.right;
          const shouldOpenRight =
            spaceOnLeft < menuWidth + viewportPadding && spaceOnRight > spaceOnLeft;

          optionsCell.classList.toggle("s1p-open-right", shouldOpenRight);
        };

        optionsBtn.addEventListener("mouseenter", updateOptionsMenuDirection);
        optionsMenu.addEventListener("mouseenter", updateOptionsMenuDirection);
        optionsCell.addEventListener("mouseleave", () =>
          optionsCell.classList.remove("s1p-open-right")
        );
        updateOptionsMenuDirection();

        optionsCell.appendChild(optionsBtn);
        optionsCell.appendChild(optionsMenu);
        tr.appendChild(optionsCell);

        const separatorRow = document.querySelector("#separatorline > tr.ts");
        if (separatorRow && separatorRow.childElementCount < 6) {
          const emptyTd = document.createElement("td");
          emptyTd.className = "s1p-separator-placeholder";
          separatorRow.appendChild(emptyTd);
        }
      });
    };

    const addBlockButtonsToThreads = () => {
      addBlockButtonsToThreadRows(
        Array.from(
          document.querySelectorAll(
            'tbody[id^="normalthread_"], tbody[id^="stickthread_"]'
          )
        )
      );
    };

    return {
      getCurrentThreadId,
      normalizeManualSyncPreferredDirection,
      handleManualSync,
      createAdvancedConfirmationModal,
      addBlockButtonsToThreadRows,
      addBlockButtonsToThreads,
    };
  };

  const createUiPopoversModule = ({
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

  const createUiReadingProgressModule = ({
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

  const createUiPostActionsModule = ({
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
              showMessage("无法获取帖子 ID，收藏失败。", false);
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
              { inputPlaceholder: "添加备注（可选）" }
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
            { inputPlaceholder: "添加备注（可选）" }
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

  const createUiAutoSignModule = ({
    REMOTE_SYNC_REQUEST_TIMEOUT_MS,
    createAdvancedConfirmationModal,
    getCurrentLoggedInUid,
    getIsAutoSignInFlight,
    getIsS1NuxEnabled,
    getS1pAutoSignRetryTimer,
    getSettings,
    getSettingsForWrite,
    saveSettings,
    setIsAutoSignInFlight,
    setS1pAutoSignRetryTimer,
    showMessage,
  }) => {
    const handleNuxRecommendation = () => {
      // 1. 如果已启用 NUX，则不执行任何操作
      if (getIsS1NuxEnabled()) return false;

      // 2. 检查用户是否在设置中关闭了推荐
      const settings = getSettings();
      if (!settings.recommendS1Nux) return false;

      // 3. 频率控制：每7天最多推荐一次
      const LAST_REC_KEY = "s1p_last_nux_recommendation_timestamp";
      const lastRecommendationTimestamp = GM_getValue(LAST_REC_KEY, 0);
      const now = Date.now();
      const threeDaysInMillis = 7 * 24 * 60 * 60 * 1000;

      if (now - lastRecommendationTimestamp < threeDaysInMillis) {
        console.log(
          "S1 Plus: S1 NUX recommendation throttled (less than 7 days ago)."
        );
        return false;
      }

      // 4. 创建并显示推荐弹窗
      const bodyHtml = `
        <p>检测到您尚未安装 <strong>S1 NUX</strong> 论坛美化扩展。</p>
        <p>S1 Plus 与 S1 NUX 搭配使用可获得最佳论坛浏览体验，强烈推荐安装！</p>
        <div class="s1p-notice s1p-notice-top16 s1p-notice-gap8">
             <div class="s1p-notice-icon"></div>
             <div class="s1p-notice-content">
                <a href="https://stage1st.com/2b/thread-1826103-1-2.html" target="_blank" rel="noopener noreferrer">点击此处，了解 S1 NUX 详情</a>
                <p>一个由 S1 用户创作的、旨在优化论坛视觉和交互的 CSS 样式扩展。</p>
             </div>
        </div>
    `;

      const installButton = {
        text: "前往安装",
        className: "s1p-confirm",
        action: () => {
          GM_openInTab("https://userstyles.world/style/539", true);
          const currentSettings = getSettingsForWrite();
          if (currentSettings.recommendS1Nux) {
            currentSettings.recommendS1Nux = false;
            saveSettings(currentSettings);
          }
        },
      };

      const disableButton = {
        text: "不再提示",
        className: "s1p-cancel",
        action: () => {
          const currentSettings = getSettingsForWrite();
          currentSettings.recommendS1Nux = false;
          saveSettings(currentSettings);
          showMessage("好的，将不再为您推荐 S1 NUX。", true);
        },
      };

      // [核心修改] 调用时传入 modalClassName
      createAdvancedConfirmationModal(
        "S1 Plus 体验升级推荐",
        bodyHtml,
        [disableButton, installButton],
        { modalClassName: "s1p-nux-recommend-modal", allowBodyHtml: true }
      );

      // 5. 更新推荐时间戳
      GM_setValue(LAST_REC_KEY, now);
      return true;
    };

    const S1P_FORUM_TIMEZONE_OFFSET_MINUTES = 8 * 60;
    const getS1pForumDateKey = (timestamp = Date.now()) => {
      const forumNow = new Date(
        timestamp + S1P_FORUM_TIMEZONE_OFFSET_MINUTES * 60 * 1000
      );
      return forumNow.getUTCFullYear() + "-" + (forumNow.getUTCMonth() + 1) + "-" + forumNow.getUTCDate();
    };

    const normalizeS1pSignAttemptState = (rawAttemptState) =>
      rawAttemptState && typeof rawAttemptState === "object"
        ? rawAttemptState
        : typeof rawAttemptState === "string"
          ? { date: rawAttemptState, nextRetryAt: 0, failCount: 1 }
          : null;

    const getS1pAutoSignResponseText = (response) => {
      if (!response) return "";
      if (typeof response.responseText === "string") {
        return response.responseText;
      }
      if (typeof response.response === "string") {
        return response.response;
      }
      return "";
    };

    const isS1pAutoSignSuccessResponse = (response) => {
      const status = Number(response && response.status);
      if (!(status >= 200 && status < 300)) {
        return false;
      }
      const responseText = getS1pAutoSignResponseText(response).replace(
        /\s+/g,
        ""
      );
      if (!responseText) {
        return false;
      }
      if (
        /请先登录|請先登錄|需要登录|需要登錄|未登录|未登錄|抱歉|失败|失敗|错误|錯誤|非法|禁止/.test(
          responseText
        )
      ) {
        return false;
      }
      return /签到成功|簽到成功|已签到|已簽到|已經簽到|已经签到|今日已签|今天已签|今日簽到|今天簽到/.test(
        responseText
      );
    };

    const getS1pFormhash = () => {
      const formhashInput = document.querySelector('input[name="formhash"]');
      if (
        formhashInput instanceof HTMLInputElement &&
        formhashInput.value
      ) {
        return formhashInput.value;
      }
      const formhashLink = document.querySelector('a[href*="formhash="]');
      if (formhashLink instanceof HTMLAnchorElement) {
        try {
          const formhash = new URL(formhashLink.href).searchParams.get(
            "formhash"
          );
          if (formhash) {
            return formhash;
          }
        } catch (error) {
          // Ignore malformed links and fall through to the current URL.
        }
      }
      try {
        const formhash = new URL(window.location.href).searchParams.get(
          "formhash"
        );
        if (formhash) {
          return formhash;
        }
      } catch (error) {
        // Ignore malformed current URLs.
      }
      return "";
    };

    const getS1pAutoSignUrl = (checkinLink) => {
      let url = null;
      try {
        url = new URL(
          checkinLink
            ? checkinLink.href
            : "study_daily_attendance-daily_attendance.html",
          window.location.href
        );
      } catch (error) {
        return checkinLink ? checkinLink.href : "";
      }
      if (!url.searchParams.get("formhash")) {
        const formhash = getS1pFormhash();
        if (formhash) {
          url.searchParams.set("formhash", formhash);
        }
      }
      if (!checkinLink && !url.searchParams.get("formhash")) {
        return "";
      }
      if (url.searchParams.get("formhash") && !url.searchParams.get("inajax")) {
        url.searchParams.set("inajax", "1");
      }
      return url.href;
    };

    const clearS1pAutoSignRetryTimer = () => {
      if (getS1pAutoSignRetryTimer() !== null) {
        window.clearTimeout(getS1pAutoSignRetryTimer());
        setS1pAutoSignRetryTimer(null);
      }
    };

    const scheduleS1pAutoSignRetry = (delayMs = 0) => {
      clearS1pAutoSignRetryTimer();
      const safeDelayMs = Math.max(0, Number(delayMs) || 0);
      if (safeDelayMs <= 0) {
        return;
      }
      setS1pAutoSignRetryTimer(
        window.setTimeout(() => {
          setS1pAutoSignRetryTimer(null);
          autoSign();
        }, safeDelayMs + 250)
      );
    };

    /**
     * [修改] 自动签到 (V2 - 支持多账号)
     * 修正了多账号切换时，签到记录互相干扰的问题。
     */
    function autoSign() {
      if (getIsAutoSignInFlight()) {
        return;
      }

      const checkinLink = document.querySelector(
        'a[href*="study_daily_attendance-daily_attendance.html"]'
      );
      const hasLoginLink = Boolean(
        document.querySelector('#um strong.vwmy a[href*="space-uid-"]')
      );
      if (!checkinLink && !hasLoginLink) {
        return;
      }

      // --- [新增] 获取当前用户UID ---
      const uid = getCurrentLoggedInUid(true);
      if (!uid) {
        // 如果没有UID（未登录），则不执行签到
        return;
      }
      const signedDateKey = `signedDate_${uid}`; // <-- [修改] Key 变为 per-user
      const signAttemptDateKey = `signedAttemptDate_${uid}`;
      // ----------------------------

      const nowTs = Date.now();
      const date = getS1pForumDateKey(nowTs);
      const signedDate = GM_getValue(signedDateKey); // <-- [修改]
      const rawAttemptState = GM_getValue(signAttemptDateKey, null);
      const attemptState = normalizeS1pSignAttemptState(rawAttemptState);

      if (signedDate === date) {
        if (checkinLink) {
          checkinLink.style.display = "none";
        }
        return;
      }

      if (attemptState && attemptState.date === date) {
        const nextRetryAt = Number(attemptState.nextRetryAt) || 0;
        if (nextRetryAt > nowTs) {
          return;
        }
      }

      const signUrl = getS1pAutoSignUrl(checkinLink);
      if (!signUrl) {
        return;
      }

      const hideCheckinLink = () => {
        if (checkinLink) {
          checkinLink.style.display = "none";
        }
      };

      const setAttemptState = (failCount = 0, delayMs = 0) => {
        const safeFailCount = Math.max(0, Number(failCount) || 0);
        const nowForRetry = Date.now();
        GM_setValue(signAttemptDateKey, {
          date,
          failCount: safeFailCount,
          nextRetryAt: Math.max(0, nowForRetry + Math.max(0, delayMs)),
        });
      };

      const scheduleRetryAfterFailure = () => {
        const latestState = normalizeS1pSignAttemptState(
          GM_getValue(signAttemptDateKey, null)
        );
        const previousFailCount =
          latestState && latestState.date === date
            ? Number(latestState.failCount) || 0
            : 0;
        const nextFailCount = previousFailCount + 1;
        const baseDelay = 3 * 60 * 1000;
        const cappedDelay = 60 * 60 * 1000;
        const delayMs = Math.min(
          cappedDelay,
          baseDelay * Math.pow(2, Math.max(0, nextFailCount - 1))
        );
        setAttemptState(nextFailCount, delayMs);
        scheduleS1pAutoSignRetry(delayMs);
      };

      const requestAutoSign = (done) => {
        let settled = false;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          if (typeof done === "function") {
            done();
          }
        };

        const latestSignedDate = GM_getValue(signedDateKey);
        if (latestSignedDate === date) {
          hideCheckinLink();
          finish();
          return;
        }

        const latestAttemptState = normalizeS1pSignAttemptState(
          GM_getValue(signAttemptDateKey, null)
        );
        if (latestAttemptState && latestAttemptState.date === date) {
          const latestNextRetryAt =
            Number(latestAttemptState.nextRetryAt) || 0;
          if (latestNextRetryAt > Date.now()) {
            finish();
            return;
          }
        }

        clearS1pAutoSignRetryTimer();
        const previousFailCount =
          latestAttemptState && latestAttemptState.date === date
            ? Number(latestAttemptState.failCount) || 0
            : 0;
        setAttemptState(previousFailCount, 2 * 60 * 1000);

        try {
          GM_xmlhttpRequest({
            method: "GET",
            url: signUrl,
            timeout: REMOTE_SYNC_REQUEST_TIMEOUT_MS,
            onload: function (response) {
              if (isS1pAutoSignSuccessResponse(response)) {
                GM_setValue(signedDateKey, date);
                GM_deleteValue(signAttemptDateKey);
                hideCheckinLink();
                clearS1pAutoSignRetryTimer();
                console.log(
                  `S1 Plus: Auto check-in for UID ${uid} confirmed. Status:`,
                  response.status
                );
                finish();
                return;
              }
              const responseText = getS1pAutoSignResponseText(response);
              console.warn(
                `S1 Plus: Auto check-in for UID ${uid} returned unconfirmed response. Status:`,
                response.status,
                responseText ? responseText.slice(0, 160) : ""
              );
              scheduleRetryAfterFailure();
              finish();
            },
            onerror: function (response) {
              console.error(
                `S1 Plus: Auto check-in for UID ${uid} failed.`,
                response
              );
              scheduleRetryAfterFailure();
              finish();
            },
            ontimeout: function () {
              console.error(
                `S1 Plus: Auto check-in for UID ${uid} timed out.`
              );
              scheduleRetryAfterFailure();
              finish();
            },
          });
        } catch (error) {
          console.error(
            `S1 Plus: Auto check-in for UID ${uid} could not be started.`,
            error
          );
          scheduleRetryAfterFailure();
          finish();
        }
      };

      setIsAutoSignInFlight(true);
      const releaseAutoSignFlight = () => {
        setIsAutoSignInFlight(false);
      };

      if (
        typeof navigator !== "undefined" &&
        navigator.locks &&
        typeof navigator.locks.request === "function"
      ) {
        try {
          navigator.locks
            .request(
              `s1p_auto_sign_${uid}`,
              { ifAvailable: true },
              (lock) => {
                if (!lock) {
                  releaseAutoSignFlight();
                  return undefined;
                }
                return new Promise((resolve) => {
                  requestAutoSign(() => {
                    releaseAutoSignFlight();
                    resolve();
                  });
                });
              }
            )
            .catch((error) => {
              console.error(
                `S1 Plus: Auto check-in for UID ${uid} lock failed, falling back to direct request.`,
                error
              );
              requestAutoSign(releaseAutoSignFlight);
            });
        } catch (error) {
          console.error(
            `S1 Plus: Auto check-in for UID ${uid} lock failed, falling back to direct request.`,
            error
          );
          requestAutoSign(releaseAutoSignFlight);
        }
        return;
      }

      requestAutoSign(releaseAutoSignFlight);
    }

    /*__S1P_TEST_HOOK_12__*/

    return {
      handleNuxRecommendation,
      autoSign,
    };
  };

  const createUiFloatingControlsModule = ({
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

  const createUiNavbarModule = ({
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

  const createUiEditorPasteModule = ({
    IS_S1P_TEST_MODE,
    s1pRecordDiagnosticEvent,
    showMessage,
    getGlobalToastRoot,
  }) => {
    // --- 剪贴板图片上传兼容补丁 ---
    // 论坛快速回复上传器把 paste 绑定在 document.body 上，并固定把附件代码写进
    // #fastpostmessage；浮动回复弹窗（#fwin_content_reply）的 #postmessage 没有自己的上传器。
    // 弹窗内粘贴图片时始终接管：复用论坛上传接口与页面内的 uid/hash，
    // 上传成功后把附件代码插入弹窗光标处，并把 attachnew 字段补进弹窗表单。
    // 底部快速回复框（#fastpostmessage）仍由论坛原生上传器处理正常大小的图片；
    // 只有超过论坛限制、原生上传器会直接报错的图片才由本脚本接管（压缩后再上传）。
    const S1P_REPLY_IMAGE_PASTE_POPUP_ID = "fwin_content_reply";
    const S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID = "postmessage";
    const S1P_REPLY_IMAGE_PASTE_FORM_ID = "postform";
    // 同一套快速回复结构也用于版块列表页的快速发帖框（forumdisplay_fastpost），
    // 因此 #fastpostmessage / #fastpostform 的接管在那两个页面都会生效。
    const S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID = "fastpostmessage";
    const S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID = "fastpostform";
    const S1P_REPLY_IMAGE_PASTE_UPLOAD_TIMEOUT_MS = 30000;
    const S1P_REPLY_IMAGE_PASTE_MAX_QUEUE = 8;
    const S1P_IMAGE_PASTE_UPLOADING_TEXT = "图片上传中，请稍候…";
    const S1P_REPLY_IMAGE_PASTE_ATTACH_FIELD_KEYS = Object.freeze(["description", "readperm", "price"]);
    const S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS = Object.freeze({"image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp"});
    const S1P_REPLY_IMAGE_PASTE_UPLOAD_STATUS_MESSAGES = Object.freeze({1: "不支持此类扩展名", 2: "服务器限制无法上传那么大的附件", 3: "用户组限制无法上传那么大的附件", 4: "不支持此类扩展名", 5: "文件类型限制无法上传那么大的附件", 6: "今日您已无法上传更多的附件", 7: "请选择图片文件", 8: "附件文件无法保存", 9: "没有合法的文件被上传", 10: "非法操作", 11: "今日您已无法上传那么大的附件", 12: "因文件名包含敏感词而无法提交", 13: "服务器限制无法上传分辨率过高的附件"});

    let s1pReplyImagePasteInitialized = false;
    let s1pReplyImagePasteUploadConfigCache = null;

    const parseS1pReplyImagePasteUploadConfig = (scriptText) => {
      const text = typeof scriptText === "string" ? scriptText : "";
      const urlMatch = text.match(/upload_url\s*:\s*["']([^"']+)["']/);
      const uidMatch = text.match(/["']uid["']\s*:\s*["']?(\d+)["']?/);
      const hashMatch = text.match(
        /["']hash["']\s*:\s*["']([0-9a-fA-F]{16,64})["']/
      );
      if (!urlMatch || !uidMatch || !hashMatch) {
        return null;
      }
      const maxSizeMatch = text.match(/file_size_limit\s*:\s*["']?(\d+)/);
      return {
        uploadUrl: urlMatch[1],
        uid: uidMatch[1],
        hash: hashMatch[1],
        maxSizeKb: maxSizeMatch ? Number(maxSizeMatch[1]) : 0,
        isFastpost: /uploadFrom\s*:\s*["']fastpost["']/.test(text),
      };
    };

    const resolveS1pReplyImagePasteUploadUrl = (rawUrl, baseHref) => {
      try {
        const base =
          typeof baseHref === "string" && baseHref
            ? new URL(baseHref)
            : new URL(location.href);
        const url = new URL(String(rawUrl || ""), base.href);
        if (url.origin !== base.origin) {
          return "";
        }
        if (!url.pathname.endsWith("/misc.php")) {
          return "";
        }
        if (!/[?&]mod=swfupload(?:&|$)/.test(url.search)) {
          return "";
        }
        return url.href;
      } catch (_) {
        return "";
      }
    };

    const readS1pReplyImagePasteUploadConfig = () => {
      if (s1pReplyImagePasteUploadConfigCache) {
        return s1pReplyImagePasteUploadConfigCache;
      }
      let fallbackConfig = null;
      try {
        const scripts = document.scripts || [];
        for (const script of scripts) {
          const text =
            typeof script?.textContent === "string" ? script.textContent : "";
          if (!text) continue;
          const parsed = parseS1pReplyImagePasteUploadConfig(text);
          if (!parsed) continue;
          const uploadUrl = resolveS1pReplyImagePasteUploadUrl(
            parsed.uploadUrl,
            location.href
          );
          if (!uploadUrl) continue;
          const config = {
            uploadUrl,
            uid: parsed.uid,
            hash: parsed.hash,
            maxSizeKb: parsed.maxSizeKb,
          };
          if (parsed.isFastpost) {
            s1pReplyImagePasteUploadConfigCache = config;
            return config;
          }
          fallbackConfig ||= config;
        }
      } catch (_) { }
      s1pReplyImagePasteUploadConfigCache = fallbackConfig;
      return fallbackConfig;
    };

    const deriveS1pReplyImagePasteExtension = (file) => {
      const mime = String(file?.type || "").toLowerCase();
      if (S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS[mime]) {
        return S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS[mime];
      }
      const name = String(file?.name || "");
      const match = name.match(/\.([a-z0-9]+)$/i);
      if (!match) return "";
      const extension = match[1].toLowerCase();
      return Object.values(S1P_REPLY_IMAGE_PASTE_MIME_EXTENSIONS).includes(
        extension
      )
        ? extension
        : "";
    };

    const collectS1pReplyImagePasteFiles = (clipboardData) => {
      const files = [];
      try {
        for (const item of clipboardData?.items || []) {
          if (!item || item.kind !== "file") continue;
          const file =
            typeof item.getAsFile === "function" ? item.getAsFile() : null;
          if (!file) continue;
          const mime = String(file.type || "").toLowerCase();
          const extension = deriveS1pReplyImagePasteExtension(file);
          if (!mime.startsWith("image/") && !extension) continue;
          files.push({ file, extension });
        }
      } catch (_) { }
      return files;
    };

    const findS1pReplyImagePasteTextarea = (target) => {
      try {
        const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
        if (!popup || !target || typeof target.closest !== "function") {
          return null;
        }
        if (!popup.contains(target)) return null;
        const textarea = target.closest("textarea");
        if (!textarea || textarea.id !== S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
          return null;
        }
        return popup.contains(textarea) ? textarea : null;
      } catch (_) {
        return null;
      }
    };

    const isS1pReplyImagePasteTargetAlive = (textarea) => {
      try {
        if (!textarea || textarea.isConnected !== true) return false;
        if (
          typeof textarea.getClientRects === "function" &&
          textarea.getClientRects().length === 0
        ) {
          return false;
        }
        const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
        if (!popup || !popup.contains(textarea)) return false;
        const form =
          textarea.form || document.getElementById(S1P_REPLY_IMAGE_PASTE_FORM_ID);
        if (!form || !form.contains(textarea)) return false;
        if (
          typeof form.getClientRects === "function" &&
          form.getClientRects().length === 0
        ) {
          return false;
        }
        return true;
      } catch (_) {
        return false;
      }
    };

    // 快速回复框本身是论坛原生上传器的“主场”，正常大小的图片不抢；这里只负责
    // 识别它，交给 handleS1pReplyImagePasteEvent 判断是否需要接管。
    const findS1pQuickReplyImagePasteTextarea = (target) => {
      try {
        if (!target || typeof target.closest !== "function") {
          return null;
        }
        const textarea = target.closest("textarea");
        if (!textarea || textarea.id !== S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
          return null;
        }
        const form =
          textarea.form ||
          document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
        if (!form || typeof form.contains !== "function") return null;
        return form.contains(textarea) ? textarea : null;
      } catch (_) {
        return null;
      }
    };

    const isS1pQuickReplyImagePasteTargetAlive = (textarea) => {
      try {
        if (!textarea || textarea.isConnected !== true) return false;
        if (
          typeof textarea.getClientRects === "function" &&
          textarea.getClientRects().length === 0
        ) {
          return false;
        }
        const form =
          textarea.form ||
          document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
        if (!form || typeof form.contains !== "function") return false;
        if (!form.contains(textarea)) return false;
        if (
          typeof form.getClientRects === "function" &&
          form.getClientRects().length === 0
        ) {
          return false;
        }
        return true;
      } catch (_) {
        return false;
      }
    };

    const insertS1pReplyImagePasteTag = (textarea, aid, range) => {
      const tag = `[attachimg]${aid}[/attachimg]`;
      if (!textarea || typeof textarea.value !== "string") {
        return "";
      }
      const value = textarea.value;
      const fallbackStart = Number.isFinite(textarea.selectionStart)
        ? textarea.selectionStart
        : value.length;
      const fallbackEnd = Number.isFinite(textarea.selectionEnd)
        ? textarea.selectionEnd
        : fallbackStart;
      let start = Number.isFinite(range?.start) ? range.start : fallbackStart;
      let end = Number.isFinite(range?.end) ? range.end : fallbackEnd;
      start = Math.max(0, Math.min(start, value.length));
      end = Math.max(start, Math.min(end, value.length));
      if (typeof textarea.setRangeText === "function") {
        textarea.setRangeText(tag, start, end, "end");
      } else {
        textarea.value = value.slice(0, start) + tag + value.slice(end);
        const nextPosition = start + tag.length;
        try {
          textarea.setSelectionRange?.(nextPosition, nextPosition);
        } catch (_) { }
      }
      try {
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
      } catch (_) { }
      return tag;
    };

    const ensureS1pReplyImagePasteAttachFields = (form, aid, doc = document) => {
      if (!form || !(aid > 0)) return false;
      let changed = false;
      for (const key of S1P_REPLY_IMAGE_PASTE_ATTACH_FIELD_KEYS) {
        const name = `attachnew[${aid}][${key}]`;
        let existing = null;
        try {
          existing = form.querySelector(`input[name="${name}"]`);
        } catch (_) { }
        if (existing) continue;
        const input = doc.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = "";
        input.setAttribute("data-s1p-reply-paste-attachnew", String(aid));
        try {
          form.appendChild(input);
          changed = true;
        } catch (_) { }
      }
      return changed;
    };

    const buildS1pReplyImagePasteUploadFields = (config, extension) => ({
      uid: config.uid,
      hash: config.hash,
      // 与快速回复附件上传器保持一致：不传 type=image，让附件按“附件”归档
      // （isimage=-1），这样编辑页的附件列表与附件管理行为才和普通附件一致。
      filetype: extension,
    });

    const describeS1pReplyImagePasteUploadFailure = (statusText, httpStatus) => {
      const code = Number.parseInt(String(statusText || "").trim(), 10);
      if (Number.isFinite(code) && code < 0) {
        if (code === -1) return "内部服务器错误";
        const statusCode = Math.abs(code);
        return (
          S1P_REPLY_IMAGE_PASTE_UPLOAD_STATUS_MESSAGES[statusCode] ||
          `上传失败（错误码 ${statusCode}）`
        );
      }
      if (httpStatus && httpStatus !== 200) {
        return `上传请求失败（HTTP ${httpStatus}）`;
      }
      return "图片上传失败，请稍后重试";
    };

    const showS1pReplyImagePasteMessage = (message, isSuccess) => {
      try {
        if (typeof showMessage === "function") {
          showMessage(message, isSuccess);
        }
      } catch (_) { }
    };

    const S1P_REPLY_IMAGE_PASTE_DEFAULT_MAX_SIZE_KB = 2048;
    const S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_WIDTH = 2600;
    const S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_HEIGHT = 8000;

    const getS1pReplyImagePasteMaxSizeBytes = (config) =>
      (config?.maxSizeKb > 0
        ? config.maxSizeKb
        : S1P_REPLY_IMAGE_PASTE_DEFAULT_MAX_SIZE_KB) * 1024;

    const needsS1pReplyImagePasteCompression = (file, config) =>
      Boolean(file && file.size > getS1pReplyImagePasteMaxSizeBytes(config));

    const compressS1pReplyImagePasteFile = async (file, maxBytes) => {
      try {
        if (typeof createImageBitmap !== "function") return null;
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(
          1,
          S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_WIDTH / bitmap.width,
          S1P_REPLY_IMAGE_PASTE_MAX_IMAGE_HEIGHT / bitmap.height
        );
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) {
          bitmap.close?.();
          return null;
        }
        context.drawImage(bitmap, 0, 0, width, height);
        bitmap.close?.();
        for (const quality of [0.85, 0.7, 0.55, 0.4]) {
          const blob = await new Promise((resolve) => {
            canvas.toBlob(resolve, "image/jpeg", quality);
          });
          if (blob && blob.size <= maxBytes) {
            return new File(
              [blob],
              `s1p-paste-${Date.now()}.jpg`,
              { type: "image/jpeg" }
            );
          }
        }
      } catch (_) { }
      return null;
    };

    const prepareS1pReplyImagePasteUpload = async (file, extension, config) => {
      if (!needsS1pReplyImagePasteCompression(file, config)) {
        return { file, extension };
      }
      const compressed = await compressS1pReplyImagePasteFile(
        file,
        getS1pReplyImagePasteMaxSizeBytes(config)
      );
      return compressed ? { file: compressed, extension: "jpg" } : null;
    };

    const uploadS1pReplyImagePasteFile = async (config, file, extension) => {
      const controller =
        typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller
        ? window.setTimeout(
          () => controller.abort(),
          S1P_REPLY_IMAGE_PASTE_UPLOAD_TIMEOUT_MS
        )
        : 0;
      try {
        const formData = new FormData();
        const fields = buildS1pReplyImagePasteUploadFields(config, extension);
        Object.entries(fields).forEach(([name, value]) => {
          formData.append(name, value);
        });
        formData.append(
          "Filedata",
          file,
          `s1p-paste-${Date.now()}.${extension}`
        );
        const response = await fetch(config.uploadUrl, {
          method: "POST",
          body: formData,
          credentials: "same-origin",
          signal: controller?.signal,
        });
        const text = (await response.text()).trim();
        const aid = /^\d+$/.test(text) ? Number.parseInt(text, 10) : NaN;
        if (response.ok && Number.isFinite(aid) && aid > 0) {
          return aid;
        }
        const error = new Error(
          describeS1pReplyImagePasteUploadFailure(text, response.status)
        );
        error.s1pUploadStatusText = text.slice(0, 200);
        error.s1pUploadHttpStatus = response.status;
        throw error;
      } catch (error) {
        if (error?.name === "AbortError") {
          throw new Error("图片上传超时，请检查网络后重试");
        }
        throw error;
      } finally {
        if (timer) {
          window.clearTimeout(timer);
        }
      }
    };

    // 弹窗回复与快速回复框共用“把附件代码插入光标处 + 补 attachnew 字段”的落点逻辑，
    // 区别只在存活判断和附件回收 scope（两个输入区可能同时存在，不能互相回收）。
    const insertS1pImagePasteTagJob = (job, aid, scope) => {
      const activeRange =
        document.activeElement === job.textarea
          ? {
            start: job.textarea.selectionStart,
            end: job.textarea.selectionEnd,
          }
          : job.caret;
      insertS1pReplyImagePasteTag(job.textarea, aid, activeRange);
      if (job.caret && Number.isFinite(job.textarea.selectionStart)) {
        job.caret.start = job.caret.end = job.textarea.selectionStart;
      }
      ensureS1pReplyImagePasteAttachFields(job.textarea.form, aid);
      markS1pPasteAttachOwnedAid(aid, scope);
      return true;
    };

    const insertS1pReplyImagePasteJob = (job, aid) => {
      if (!isS1pReplyImagePasteTargetAlive(job.textarea)) return false;
      return insertS1pImagePasteTagJob(
        job,
        aid,
        S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP
      );
    };

    const insertS1pQuickReplyImagePasteJob = (job, aid) => {
      if (!isS1pQuickReplyImagePasteTargetAlive(job.textarea)) return false;
      return insertS1pImagePasteTagJob(
        job,
        aid,
        S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY
      );
    };

    const runS1pImagePasteUploadJob = async (
      job,
      { module, isAlive, insert }
    ) => {
      try {
        if (!isAlive(job)) {
          s1pRecordDiagnosticEvent(`${module}.discarded`, {
            module: "reply-image-paste",
            status: "skipped",
            message: "图片粘贴目标已关闭，丢弃上传结果",
          });
          return;
        }
        const uploadConfig = readS1pReplyImagePasteUploadConfig();
        if (!uploadConfig) return;
        if (!job.extension) {
          showS1pReplyImagePasteMessage("不支持的图片格式，无法上传", false);
          return;
        }
        const prepared = await prepareS1pReplyImagePasteUpload(
          job.file,
          job.extension,
          uploadConfig
        );
        if (!prepared) {
          showS1pReplyImagePasteMessage(
            `图片超过 ${Math.round(getS1pReplyImagePasteMaxSizeBytes(uploadConfig) / 1024)} KB，压缩失败，请先压缩图片`,
            false
          );
          return;
        }
        const aid = await uploadS1pReplyImagePasteFile(
          uploadConfig,
          prepared.file,
          prepared.extension
        );
        if (!(await insert(job, aid))) {
          s1pRecordDiagnosticEvent(`${module}.discarded`, {
            module: "reply-image-paste",
            status: "skipped",
            message: "图片粘贴目标已关闭，丢弃上传结果",
            details: { aid },
          });
          return;
        }
        s1pRecordDiagnosticEvent(`${module}.inserted`, {
          module: "reply-image-paste",
          status: "success",
          message: "图片已上传并插入附件代码",
          details: { aid },
        });
      } catch (error) {
        s1pRecordDiagnosticEvent(`${module}.upload_failed`, {
          module: "reply-image-paste",
          level: "warn",
          status: "failure",
          message: "图片上传失败",
          details: {
            error,
            uploadStatus: error?.s1pUploadStatusText,
            httpStatus: error?.s1pUploadHttpStatus,
          },
        });
        if (isAlive(job)) {
          showS1pReplyImagePasteMessage(
            `图片上传失败：${error?.message || "请稍后重试"}`,
            false
          );
        }
      }
    };

    // 队列状态（入队 / 开始上传 / 结束）变化时刷新“图片上传中”提示。
    // 渲染函数在队列实例创建之后才定义，这里只做转发，避免初始化顺序耦合。
    let s1pImagePasteQueueActivityListener = null;
    const notifyS1pImagePasteQueueActivity = () => {
      try {
        s1pImagePasteQueueActivityListener?.();
      } catch (_) { }
    };

    const createS1pImagePasteQueue = (options) => {
      let uploading = false;
      let activeJob = null;
      const jobs = [];
      const isJobAlive = (job) => {
        try {
          return options.isAlive(job) !== false;
        } catch (_) {
          return false;
        }
      };
      // 目标（弹窗 / 编辑器）已经关闭的任务不该再计入“上传中”：
      // 否则关掉弹窗后重新打开，新回复会在旧任务结束前一直被拦下。
      const countLiveJobs = () => {
        let pending = 0;
        if (uploading && activeJob && isJobAlive(activeJob)) {
          pending += 1;
        }
        for (const job of jobs) {
          if (isJobAlive(job)) pending += 1;
        }
        return pending;
      };
      const process = async () => {
        if (uploading) return;
        const job = jobs.shift();
        if (!job) return;
        uploading = true;
        activeJob = job;
        notifyS1pImagePasteQueueActivity();
        try {
          await runS1pImagePasteUploadJob(job, options);
        } finally {
          uploading = false;
          activeJob = null;
          notifyS1pImagePasteQueueActivity();
          if (jobs.length > 0) void process();
        }
      };
      return Object.freeze({
        enqueue(job) {
          jobs.push(job);
          notifyS1pImagePasteQueueActivity();
          void process();
        },
        hasPending: () => countLiveJobs() > 0,
        pending: countLiveJobs,
        size: () => jobs.length,
      });
    };

    const s1pReplyImagePasteUploadQueue = createS1pImagePasteQueue({
      module: "reply_image_paste",
      isAlive: (item) => isS1pReplyImagePasteTargetAlive(item.textarea),
      insert: insertS1pReplyImagePasteJob,
    });

    const s1pQuickReplyImagePasteUploadQueue = createS1pImagePasteQueue({
      module: "quick_reply_image_paste",
      isAlive: (item) => isS1pQuickReplyImagePasteTargetAlive(item.textarea),
      insert: insertS1pQuickReplyImagePasteJob,
    });

    // 只有“粘贴里至少有一张超过论坛限制”时才接管快速回复框：
    // 未超限的图片继续走论坛原生上传器，保持原有上传列表、进度与附件行为。
    // 限制值未知（maxSizeKb<=0）时不接管，避免用默认 2048 KB 误判论坛的真实限制。
    const shouldS1pQuickReplyImagePasteTakeOver = (files, config) =>
      Boolean(config) &&
      Number(config.maxSizeKb) > 0 &&
      Array.isArray(files) &&
      files.some((entry) =>
        needsS1pReplyImagePasteCompression(entry?.file, config)
      );


    const collectS1pReplyImagePasteReferencedAidsFromText = (value) => {
      const referenced = new Set();
      for (const match of String(value || "").matchAll(
        /\[attachimg\](\d+)\[\/attachimg\]/g
      )) {
        referenced.add(match[1]);
      }
      return referenced;
    };

    const reconcileS1pMarkedAttachFields = (form, referencedAids) => {
      try {
        if (!form || !referencedAids) return;
        form
          .querySelectorAll("input[data-s1p-reply-paste-attachnew]")
          .forEach((input) => {
            const aid = input.getAttribute("data-s1p-reply-paste-attachnew");
            if (aid && !referencedAids.has(aid)) {
              input.remove();
            }
          });
      } catch (_) { }
    };

    const reconcileS1pReplyPopupAttachFields = () => {
      const form = document.querySelector("#fwin_content_reply #postform");
      const textarea = document.querySelector(
        "#fwin_content_reply #postmessage"
      );
      if (!form || !textarea) return;
      reconcileS1pMarkedAttachFields(
        form,
        collectS1pReplyImagePasteReferencedAidsFromText(textarea.value)
      );
    };

    const reconcileS1pQuickReplyAttachFields = () => {
      const textarea = document.getElementById(
        S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID
      );
      if (!textarea) return;
      const form =
        textarea.form ||
        document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
      if (!form) return;
      reconcileS1pMarkedAttachFields(
        form,
        collectS1pReplyImagePasteReferencedAidsFromText(textarea.value)
      );
    };

    const hasS1pImagePasteUploadsInFlight = () =>
      s1pReplyImagePasteUploadQueue.hasPending() ||
      s1pQuickReplyImagePasteUploadQueue.hasPending() ||
      s1pAdvancedEditorPasteUploadQueue.hasPending();

    // 提交拦截只看当前输入区：弹窗在传图不应阻止快速回复框提交（反之亦然）。
    const hasS1pImagePasteUploadsInFlightForScope = (scope) => {
      if (scope === S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY) {
        return s1pQuickReplyImagePasteUploadQueue.hasPending();
      }
      if (scope === S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP) {
        return s1pReplyImagePasteUploadQueue.hasPending();
      }
      if (scope === S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR) {
        return s1pAdvancedEditorPasteUploadQueue.hasPending();
      }
      return hasS1pImagePasteUploadsInFlight();
    };

    const handleS1pReplyPopupSubmitEvent = (event) => {
      const isClick = event.type === "click";
      if (
        isClick &&
        !event.target?.closest?.("#postsubmit, #fastpostsubmit")
      ) {
        return;
      }
      const form = isClick ? event.target?.closest?.("form") : event.target;
      if (!form) return;
      const isQuickReplyForm = form.id === S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID;
      if (!isQuickReplyForm && form.id !== S1P_REPLY_IMAGE_PASTE_FORM_ID) return;
      const submitScope = isQuickReplyForm
        ? S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY
        : S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP;
      if (hasS1pImagePasteUploadsInFlightForScope(submitScope)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
        return;
      }
      if (isQuickReplyForm) {
        reconcileS1pQuickReplyAttachFields();
      } else {
        reconcileS1pReplyPopupAttachFields();
      }
      settleS1pPasteAttachments(submitScope);
    };

    const handleS1pQuickReplyImagePasteEvent = (event, textarea) => {
      const files = collectS1pReplyImagePasteFiles(event.clipboardData);
      if (files.length === 0) return false;
      const uploadConfig = readS1pReplyImagePasteUploadConfig();
      if (!uploadConfig) return false;
      if (!shouldS1pQuickReplyImagePasteTakeOver(files, uploadConfig)) {
        // 正常大小的图片继续交给论坛原生上传器（#fastpostmessage 的原有流程）。
        return false;
      }
      const caret = {
        start: textarea.selectionStart,
        end: textarea.selectionEnd,
      };
      event.preventDefault();
      event.stopImmediatePropagation();
      for (const entry of files) {
        if (
          s1pQuickReplyImagePasteUploadQueue.size() >=
          S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
        ) {
          showS1pReplyImagePasteMessage("图片上传排队已满，请稍后再试", false);
          break;
        }
        s1pQuickReplyImagePasteUploadQueue.enqueue({
          file: entry.file,
          extension: entry.extension,
          textarea,
          caret,
        });
      }
      return true;
    };

    const handleS1pReplyImagePasteEvent = (event) => {
      try {
        if (!event || event.defaultPrevented) return;
        const textarea = findS1pReplyImagePasteTextarea(event.target);
        if (textarea) {
          const files = collectS1pReplyImagePasteFiles(event.clipboardData);
          if (files.length === 0) return;
          if (!readS1pReplyImagePasteUploadConfig()) return;
          const caret = {
            start: textarea.selectionStart,
            end: textarea.selectionEnd,
          };
          event.preventDefault();
          event.stopImmediatePropagation();
          for (const entry of files) {
            if (
              s1pReplyImagePasteUploadQueue.size() >=
              S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
            ) {
              showS1pReplyImagePasteMessage(
                "图片上传排队已满，请稍后再试",
                false
              );
              break;
            }
            s1pReplyImagePasteUploadQueue.enqueue({
              file: entry.file,
              extension: entry.extension,
              textarea,
              caret,
            });
          }
          return;
        }
        const quickReplyTextarea = findS1pQuickReplyImagePasteTextarea(
          event.target
        );
        if (!quickReplyTextarea) return;
        handleS1pQuickReplyImagePasteEvent(event, quickReplyTextarea);
      } catch (error) {
        s1pRecordDiagnosticEvent("reply_image_paste.event_failed", {
          module: "reply-image-paste",
          level: "warn",
          status: "failure",
          message: "处理图片粘贴事件失败",
          details: { error },
        });
      }
    };

    const initializeReplyPopupImagePaste = () => {
      if (s1pReplyImagePasteInitialized) {
        return false;
      }
      initializeS1pPasteAttachRecycle();
      try {
        document.addEventListener("paste", handleS1pReplyImagePasteEvent, {
          capture: true,
          passive: false,
        });
        document.addEventListener(
          "click",
          handleS1pReplyPopupSubmitEvent,
          true
        );
        document.addEventListener(
          "submit",
          handleS1pReplyPopupSubmitEvent,
          true
        );
        document.addEventListener("keydown", (event) => {
          if (!isS1pPasteSubmitShortcutEvent(event)) return;
          // 只在弹窗输入区 / 快速回复框内视为“发帖快捷键”，避免其他输入框误结算附件。
          const popupTextarea = findS1pReplyImagePasteTextarea(event.target);
          const quickReplyTextarea = popupTextarea
            ? null
            : findS1pQuickReplyImagePasteTextarea(event.target);
          if (!popupTextarea && !quickReplyTextarea) return;
          // 上传中的图片还没插入编辑器；键盘提交（快速回复走 seditor_ctlent →
          // fastpostvalidate → form.submit()，不触发 submit 事件）必须先在按键阶段拦下，
          // 也避免在未提交时就把附件结算掉。
          const keydownScope = popupTextarea
            ? S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP
            : S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY;
          if (hasS1pImagePasteUploadsInFlightForScope(keydownScope)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
            return;
          }
          if (popupTextarea) {
            reconcileS1pReplyPopupAttachFields();
          } else {
            reconcileS1pQuickReplyAttachFields();
          }
          settleS1pPasteAttachments(keydownScope);
        }, true);
        s1pReplyImagePasteInitialized = true;
        s1pRecordDiagnosticEvent("reply_image_paste.initialized", {
          module: "reply-image-paste",
          status: "success",
          message: "回复弹窗与快速回复框图片粘贴兼容补丁已启用",
        });
        return true;
      } catch (error) {
        s1pRecordDiagnosticEvent("reply_image_paste.init_failed", {
          module: "reply-image-paste",
          level: "warn",
          status: "failure",
          message: "启用回复弹窗与快速回复框图片粘贴兼容补丁失败",
          details: { error },
        });
        return false;
      }
    };

    /*__S1P_TEST_HOOK_15__*/

    // --- 高级编辑器剪贴板图片上传兼容补丁 ---
    // 高级模式（post.htm）默认没有图片上传控件，浏览器会把截图直接以 data:image
    // 插入 WYSIWYG iframe；这里改为走论坛附件上传，并把内联图片写入编辑器。
    const S1P_ADVANCED_EDITOR_FORM_ID = "postform";
    const S1P_ADVANCED_EDITOR_IFRAME_ID = "e_iframe";
    const S1P_ADVANCED_EDITOR_TEXTAREA_ID = "e_textarea";
    const S1P_ADVANCED_EDITOR_BIND_RETRY_DELAYS = Object.freeze([0, 300, 1000, 2500]);
    // 预览地址请求必须有上限：它挂在队列的 insert 步骤里，挂起会一直占着“上传中”
    // 状态并拦住提交；超时后回退到本地 blob 预览即可。
    const S1P_ADVANCED_EDITOR_PREVIEW_TIMEOUT_MS = 8000;

    let s1pAdvancedEditorPasteInitialized = false;
    let s1pAdvancedEditorPasteInitTimer = 0;
    let s1pAdvancedEditorPasteInitAttempts = 0;
    const s1pAdvancedEditorPasteBoundDocuments = new WeakSet();
    const s1pAdvancedEditorBlobUrls = new Set();

    const getS1pAdvancedEditorForm = () =>
      document.getElementById(S1P_ADVANCED_EDITOR_FORM_ID);

    const getS1pAdvancedEditorIframe = () =>
      document.getElementById(S1P_ADVANCED_EDITOR_IFRAME_ID);

    const findS1pAdvancedEditorPasteTarget = (target) => {
      const form = getS1pAdvancedEditorForm();
      if (!form || !target) return null;
      if (target.ownerDocument === document) {
        const textarea = target.closest?.("textarea");
        return textarea &&
          textarea.id === S1P_ADVANCED_EDITOR_TEXTAREA_ID &&
          form.contains(textarea)
          ? form
          : null;
      }
      const iframe = getS1pAdvancedEditorIframe();
      return iframe &&
        iframe.contentDocument &&
        target.ownerDocument === iframe.contentDocument
        ? form
        : null;
    };

    const isS1pAdvancedEditorFormAlive = () => {
      try {
        const form = getS1pAdvancedEditorForm();
        return Boolean(form && form.isConnected === true);
      } catch (_) {
        return false;
      }
    };

    const isS1pAdvancedEditorTextMode = () => {
      try {
        const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
        return Boolean(textarea) && getComputedStyle(textarea).display !== "none";
      } catch (_) {
        return false;
      }
    };

    const getS1pAdvancedEditorFid = (form) => {
      try {
        const hidden = form?.querySelector?.('input[name="fid"]');
        if (hidden?.value) return hidden.value;
        return new URL(location.href).searchParams.get("fid") || "";
      } catch (_) {
        return "";
      }
    };

    const extractS1pAdvancedEditorPreviewSrc = (html, aid) => {
      const text = String(html || "");
      const patterns = [
        new RegExp(`src="([^"]+)"[^>]*id="image_${aid}"`, "i"),
        new RegExp(`id="image_${aid}"[^>]*src="([^"]+)"`, "i"),
      ];
      for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match?.[1]) {
          return match[1].replace(/&amp;/g, "&");
        }
      }
      return "";
    };

    const resolveS1pAdvancedEditorPreviewSrc = async (aid, form) => {
      const controller =
        typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller
        ? window.setTimeout(
          () => controller.abort(),
          S1P_ADVANCED_EDITOR_PREVIEW_TIMEOUT_MS
        )
        : 0;
      try {
        const fid = getS1pAdvancedEditorFid(form);
        const url =
          `forum.php?mod=ajax&action=attachlist&aids=${aid}` +
          (fid ? `&fid=${encodeURIComponent(fid)}` : "");
        const response = await fetch(url, {
          credentials: "same-origin",
          signal: controller?.signal,
        });
        const html = await response.text();
        const src = extractS1pAdvancedEditorPreviewSrc(html, aid);
        return src ? new URL(src, location.href).href : "";
      } catch (_) {
        return "";
      } finally {
        if (timer) window.clearTimeout(timer);
      }
    };

    const resolveS1pAdvancedEditorImageSrc = async (aid, file, form) => {
      let src = await resolveS1pAdvancedEditorPreviewSrc(aid, form);
      if (!src) {
        try {
          src = URL.createObjectURL(file);
          s1pAdvancedEditorBlobUrls.add(src);
        } catch (_) {
          src = "";
        }
      }
      return src;
    };

    const ensureS1pAdvancedEditorImagePreviewElement = (form, aid, src) => {
      try {
        if (!form || !(aid > 0)) return;
        if (document.getElementById(`image_${aid}`)) return;
        let store = document.getElementById("s1p-advanced-image-store");
        if (!store) {
          store = document.createElement("div");
          store.id = "s1p-advanced-image-store";
          store.style.display = "none";
          form.appendChild(store);
        }
        const preview = document.createElement("img");
        preview.id = `image_${aid}`;
        if (src) preview.setAttribute("src", src);
        preview.setAttribute("cwidth", "300");
        store.appendChild(preview);
      } catch (_) { }
    };

    const insertS1pAdvancedEditorIframeImage = (targetInfo, aid, src) => {
      const iframe = targetInfo.iframe;
      const doc = iframe?.contentDocument;
      if (!doc?.body) return false;
      const image = doc.createElement("img");
      if (src) image.setAttribute("src", src);
      image.setAttribute("border", "0");
      image.setAttribute("aid", `attachimg_${aid}`);
      image.setAttribute("alt", "");
      image.style.maxWidth = "100%";
      try {
        doc.body.focus();
      } catch (_) { }
      const selection = doc.getSelection?.();
      let range =
        selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
      if (!range || !doc.body.contains(range.commonAncestorContainer)) {
        range = doc.createRange();
        range.selectNodeContents(doc.body);
        range.collapse(false);
      }
      range.deleteContents();
      range.insertNode(image);
      const lineBreak = doc.createElement("br");
      image.parentNode?.insertBefore(lineBreak, image.nextSibling);
      range.setStartAfter(lineBreak);
      range.collapse(true);
      selection?.removeAllRanges?.();
      selection?.addRange?.(range);
      try {
        const view = doc.defaultView;
        doc.body.dispatchEvent(new view.Event("input", { bubbles: true }));
      } catch (_) { }
      return true;
    };

    const insertS1pAdvancedEditorPasteResult = async (job, aid) => {
      if (!isS1pAdvancedEditorFormAlive()) return false;
      const form = getS1pAdvancedEditorForm();
      const src = await resolveS1pAdvancedEditorImageSrc(aid, job.file, form);
      ensureS1pAdvancedEditorImagePreviewElement(form, aid, src);
      if (isS1pAdvancedEditorTextMode()) {
        const textarea = document.getElementById(
          S1P_ADVANCED_EDITOR_TEXTAREA_ID
        );
        if (!textarea || !form.contains(textarea)) return false;
        insertS1pReplyImagePasteTag(textarea, aid, job.caret);
        if (job.caret && Number.isFinite(textarea.selectionStart)) {
          job.caret.start = job.caret.end = textarea.selectionStart;
        }
      } else {
        const iframe = getS1pAdvancedEditorIframe();
        if (!iframe?.contentDocument?.body) return false;
        if (!insertS1pAdvancedEditorIframeImage({ iframe, form }, aid, src)) {
          return false;
        }
      }
      ensureS1pReplyImagePasteAttachFields(form, aid);
      markS1pPasteAttachOwnedAid(aid, S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
      return true;
    };

    const s1pAdvancedEditorPasteUploadQueue = createS1pImagePasteQueue({
      module: "advanced_editor_image_paste",
      isAlive: () => isS1pAdvancedEditorFormAlive(),
      insert: insertS1pAdvancedEditorPasteResult,
    });

    // --- 图片上传中的 Loading 提示 ---
    // 慢网络下粘贴截图后的上传可能持续十几秒，期间编辑器没有任何变化，
    // 容易被误判为上传失败而重复粘贴；队列有任务时显示一个轻量提示。
    const S1P_IMAGE_PASTE_LOADING_ID = "s1p-image-paste-loading";
    let s1pImagePasteLoadingElement = null;
    let s1pImagePasteLoadingTextElement = null;

    const getS1pImagePastePendingCount = () =>
      (s1pReplyImagePasteUploadQueue.pending?.() || 0) +
      (s1pQuickReplyImagePasteUploadQueue.pending?.() || 0) +
      (s1pAdvancedEditorPasteUploadQueue.pending?.() || 0);

    const resolveS1pImagePasteLoadingState = (pendingCount) => {
      const pending = Math.max(0, Math.floor(Number(pendingCount) || 0));
      if (pending <= 0) {
        return { visible: false, text: "" };
      }
      return {
        visible: true,
        text:
          pending > 1
            ? `${S1P_IMAGE_PASTE_UPLOADING_TEXT}（${pending} 张）`
            : S1P_IMAGE_PASTE_UPLOADING_TEXT,
      };
    };

    const ensureS1pImagePasteLoadingElement = () => {
      if (
        s1pImagePasteLoadingElement &&
        s1pImagePasteLoadingElement.isConnected !== false
      ) {
        return s1pImagePasteLoadingElement;
      }
      const loading = document.createElement("div");
      loading.id = S1P_IMAGE_PASTE_LOADING_ID;
      loading.className = "s1p-image-paste-loading";
      loading.setAttribute("role", "status");
      loading.setAttribute("aria-live", "polite");
      const spinner = document.createElement("span");
      spinner.className = "s1p-image-paste-loading-spinner";
      spinner.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "s1p-image-paste-loading-text";
      loading.appendChild(spinner);
      loading.appendChild(text);
      getGlobalToastRoot().appendChild(loading);
      s1pImagePasteLoadingElement = loading;
      s1pImagePasteLoadingTextElement = text;
      return loading;
    };

    const renderS1pImagePasteLoading = (pendingCount) => {
      try {
        const state = resolveS1pImagePasteLoadingState(pendingCount);
        const loading = state.visible
          ? ensureS1pImagePasteLoadingElement()
          : s1pImagePasteLoadingElement;
        if (!loading) return;
        if (s1pImagePasteLoadingTextElement) {
          s1pImagePasteLoadingTextElement.textContent = state.text;
        }
        if (state.visible) {
          loading.removeAttribute("aria-hidden");
          loading.classList?.add?.("visible");
        } else {
          // 隐藏时清空 live region 内容并退出无障碍树，避免读屏继续读到“上传中”。
          loading.setAttribute("aria-hidden", "true");
          loading.classList?.remove?.("visible");
        }
      } catch (_) { }
    };

    // --- 上传中拦截论坛编辑器的提交快捷键 ---
    // Discuz 编辑器把 keydown 绑在 WYSIWYG iframe 自己的 window 上（Chrome 在它的
    // UA 判断里会走 firefox 分支），快捷键提交不会经过父文档的 keydown/submit 事件；
    // 上传期间临时包一层页面全局 ctlent()，只拦 Ctrl+Enter / Alt+S 两个提交组合。
    let s1pPasteSubmitShortcutGuard = null;

    const getS1pPageGlobalScope = () => {
      try {
        if (typeof unsafeWindow !== "undefined" && unsafeWindow) {
          return unsafeWindow;
        }
      } catch (_) { }
      try {
        const pageWindow = typeof window !== "undefined" ? window : null;
        if (pageWindow?.wrappedJSObject) {
          return pageWindow.wrappedJSObject;
        }
        return pageWindow;
      } catch (_) {
        return null;
      }
    };

    const isS1pPasteSubmitShortcutEvent = (event) => {
      if (!event) return false;
      const keyCode = Number(event.keyCode) || 0;
      const key = String(event.key || "");
      const code = String(event.code || "");
      const isEnter =
        keyCode === 13 ||
        key === "Enter" ||
        key === "\r" ||
        code === "Enter" ||
        code === "NumpadEnter";
      const isSKey =
        keyCode === 83 || code === "KeyS" || key.toLowerCase() === "s";
      return Boolean((event.ctrlKey && isEnter) || (event.altKey && isSKey));
    };

    const installS1pPasteSubmitShortcutGuard = () => {
      if (s1pPasteSubmitShortcutGuard) return true;
      const pageScope = getS1pPageGlobalScope();
      const originalCtlent = pageScope?.ctlent;
      if (typeof originalCtlent !== "function") return false;
      const guardedCtlent = function (event) {
        if (
          hasS1pImagePasteUploadsInFlight() &&
          isS1pPasteSubmitShortcutEvent(event)
        ) {
          try {
            event.preventDefault?.();
          } catch (_) { }
          showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
          return;
        }
        return originalCtlent.apply(this, arguments);
      };
      try {
        pageScope.ctlent = guardedCtlent;
      } catch (_) {
        return false;
      }
      s1pPasteSubmitShortcutGuard = { pageScope, originalCtlent, guardedCtlent };
      return true;
    };

    const uninstallS1pPasteSubmitShortcutGuard = () => {
      const guard = s1pPasteSubmitShortcutGuard;
      if (!guard) return false;
      s1pPasteSubmitShortcutGuard = null;
      try {
        guard.pageScope.ctlent = guard.originalCtlent;
      } catch (_) { }
      return true;
    };

    const syncS1pPasteSubmitShortcutGuard = (pendingCount) => {
      const pending = Math.max(0, Math.floor(Number(pendingCount) || 0));
      if (pending > 0) {
        installS1pPasteSubmitShortcutGuard();
        return;
      }
      uninstallS1pPasteSubmitShortcutGuard();
    };

    const refreshS1pImagePasteLoading = () => {
      const pending = getS1pImagePastePendingCount();
      renderS1pImagePasteLoading(pending);
      syncS1pPasteSubmitShortcutGuard(pending);
    };

    s1pImagePasteQueueActivityListener = refreshS1pImagePasteLoading;


    const handleS1pAdvancedEditorPasteEvent = (event) => {
      try {
        if (!event || event.defaultPrevented) return;
        if (!findS1pAdvancedEditorPasteTarget(event.target)) return;
        const files = collectS1pReplyImagePasteFiles(event.clipboardData);
        if (files.length === 0) return;
        if (!readS1pReplyImagePasteUploadConfig()) return;
        const caret = isS1pAdvancedEditorTextMode()
          ? {
            start: document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
              ?.selectionStart,
            end: document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
              ?.selectionEnd,
          }
          : null;
        event.preventDefault();
        event.stopImmediatePropagation();
        for (const entry of files) {
          if (
            s1pAdvancedEditorPasteUploadQueue.size() >=
            S1P_REPLY_IMAGE_PASTE_MAX_QUEUE
          ) {
            showS1pReplyImagePasteMessage("图片上传排队已满，请稍后再试", false);
            break;
          }
          s1pAdvancedEditorPasteUploadQueue.enqueue({
            file: entry.file,
            extension: entry.extension,
            caret,
          });
        }
      } catch (error) {
        s1pRecordDiagnosticEvent("advanced_editor_image_paste.event_failed", {
          module: "reply-image-paste",
          level: "warn",
          status: "failure",
          message: "处理高级编辑器粘贴事件失败",
          details: { error },
        });
      }
    };

    const collectS1pAdvancedEditorReferencedAids = () => {
      const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
      if (isS1pAdvancedEditorTextMode()) {
        return collectS1pReplyImagePasteReferencedAidsFromText(textarea?.value);
      }
      const referenced = new Set();
      const doc = getS1pAdvancedEditorIframe()?.contentDocument;
      if (doc) {
        doc.querySelectorAll('img[aid^="attachimg_"]').forEach((image) => {
          const match = /attachimg_(\d+)/.exec(
            image.getAttribute("aid") || ""
          );
          if (match) referenced.add(match[1]);
        });
      }
      return referenced;
    };

    const reconcileS1pAdvancedEditorAttachFields = () => {
      try {
        const form = getS1pAdvancedEditorForm();
        if (!form) return;
        const referenced = collectS1pAdvancedEditorReferencedAids();
        reconcileS1pMarkedAttachFields(form, referenced);
        const store = document.getElementById("s1p-advanced-image-store");
        if (!store) return;
        store.querySelectorAll('img[id^="image_"]').forEach((image) => {
          const aid = image.id.slice("image_".length);
          if (referenced.has(aid)) return;
          const src = image.getAttribute("src") || "";
          if (src.startsWith("blob:")) {
            try {
              URL.revokeObjectURL(src);
              s1pAdvancedEditorBlobUrls.delete(src);
            } catch (_) { }
          }
          image.remove();
        });
      } catch (_) { }
    };

    const bindS1pAdvancedEditorPasteDocument = (doc) => {
      if (!doc || typeof doc.addEventListener !== "function") return false;
      if (s1pAdvancedEditorPasteBoundDocuments.has(doc)) return false;
      s1pAdvancedEditorPasteBoundDocuments.add(doc);
      doc.addEventListener("paste", handleS1pAdvancedEditorPasteEvent, {
        capture: true,
        passive: false,
      });
      observeS1pPasteAttachEditorDocument(doc);
      return true;
    };

    const handleS1pAdvancedEditorSubmitEvent = (event) => {
      const form = getS1pAdvancedEditorForm();
      if (!form) return;
      if (event.type === "keydown") {
        const shortcut =
          (event.ctrlKey && event.key === "Enter") ||
          (event.altKey && String(event.key).toLowerCase() === "s");
        if (!shortcut || !form.contains(event.target)) return;
      } else if (event.type === "click") {
        if (
          !event.target?.closest?.("#postsubmit") ||
          !form.contains(event.target)
        ) {
          return;
        }
      } else if (event.target !== form) {
        return;
      }
      // 上传中的图片还没插入编辑器，此时提交会静默丢图；与回复弹窗保持一致先拦下。
      // 这里覆盖点击保存 / 原生 submit / 纯文本模式快捷键；富文本 iframe 内的
      // 快捷键由上传期间临时包装的页面 ctlent() 拦截（见上）。
      if (hasS1pImagePasteUploadsInFlight()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showS1pReplyImagePasteMessage(S1P_IMAGE_PASTE_UPLOADING_TEXT, null);
        return;
      }
      reconcileS1pAdvancedEditorAttachFields();
      settleS1pPasteAttachments(S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
    };

    const initializeAdvancedEditorImagePaste = () => {
      if (s1pAdvancedEditorPasteInitialized) return false;
      const form = getS1pAdvancedEditorForm();
      const iframe = getS1pAdvancedEditorIframe();
      const textarea = document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID);
      if (!form || (!iframe && !textarea)) {
        if (IS_S1P_TEST_MODE) return false;
        if (!/(?:[?&])mod=post(?:&|$)/.test(location.search)) return false;
        if (
          s1pAdvancedEditorPasteInitTimer ||
          s1pAdvancedEditorPasteInitAttempts >= 20
        ) {
          return false;
        }
        s1pAdvancedEditorPasteInitAttempts += 1;
        s1pAdvancedEditorPasteInitTimer = window.setTimeout(() => {
          s1pAdvancedEditorPasteInitTimer = 0;
          initializeAdvancedEditorImagePaste();
        }, 250);
        return false;
      }
      if (s1pAdvancedEditorPasteInitTimer) {
        window.clearTimeout(s1pAdvancedEditorPasteInitTimer);
        s1pAdvancedEditorPasteInitTimer = 0;
      }
      s1pAdvancedEditorPasteInitialized = true;
      initializeS1pPasteAttachRecycle();
      document.addEventListener("paste", handleS1pAdvancedEditorPasteEvent, {
        capture: true,
        passive: false,
      });
      const bindIframe = () => {
        const currentIframe = getS1pAdvancedEditorIframe();
        if (currentIframe) {
          bindS1pAdvancedEditorPasteDocument(currentIframe.contentDocument);
        }
      };
      bindIframe();
      window.addEventListener("pagehide", () => {
        for (const src of s1pAdvancedEditorBlobUrls) {
          try {
            URL.revokeObjectURL(src);
          } catch (_) { }
        }
        s1pAdvancedEditorBlobUrls.clear();
      });
      document.addEventListener("load", (event) => {
        if (event.target?.id === S1P_ADVANCED_EDITOR_IFRAME_ID) {
          bindIframe();
        }
      }, true);
      ["click", "submit", "keydown"].forEach((type) => {
        document.addEventListener(
          type,
          handleS1pAdvancedEditorSubmitEvent,
          true
        );
      });
      S1P_ADVANCED_EDITOR_BIND_RETRY_DELAYS.forEach((delayMs) => {
        window.setTimeout(bindIframe, delayMs);
      });
      s1pRecordDiagnosticEvent("advanced_editor_image_paste.initialized", {
        module: "reply-image-paste",
        status: "success",
        message: "高级编辑器图片粘贴兼容补丁已启用",
      });
      return true;
    };

    // --- 粘贴附件回收 ---
    // 论坛（Discuz X3.5）提供 forum.php?mod=ajax&action=deleteattach：属于当前用户的
    // 未绑定附件（pid=0）可以在提交前直接删除。这里只回收 S1Plus 自己上传的 aid，
    // 并且只在消息里不再引用它、且延迟窗口内没有重新引用时才发删除请求；
    // 提交（含快捷键）一旦发生就把已上传的 aid 转为“已结算”，不再自动删除。
    const S1P_PASTE_ATTACH_RECYCLE_DELAY_MS = 1200;
    const S1P_PASTE_ATTACH_DELETE_TIMEOUT_MS = 15000;
    const S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP = "reply-popup";
    const S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY = "quick-reply";
    const S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR = "advanced-editor";

    const s1pPasteAttachOwnedAids = new Set();
    const s1pPasteAttachOwnedAidScopes = new Map();
    const s1pPasteAttachDeletedAids = new Set();
    const s1pPasteAttachSettledAids = new Set();
    const s1pPasteAttachAbandonedAids = new Set();
    const s1pPasteAttachDeleteInFlight = new Set();
    const s1pPasteAttachRecycleTimers = new Map();
    const s1pPasteAttachConfirmTimers = new Map();
    const s1pPasteAttachObservers = new WeakMap();
    let s1pPasteAttachRecycleInitialized = false;

    const normalizeS1pPasteAttachAid = (aid) => {
      const parsed = Number.parseInt(String(aid ?? ""), 10);
      return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "";
    };

    const markS1pPasteAttachOwnedAid = (aid, scope) => {
      const normalized = normalizeS1pPasteAttachAid(aid);
      if (!normalized) return false;
      if (
        s1pPasteAttachSettledAids.has(normalized) ||
        s1pPasteAttachAbandonedAids.has(normalized)
      ) {
        return false;
      }
      s1pPasteAttachOwnedAids.add(normalized);
      if (scope) {
        s1pPasteAttachOwnedAidScopes.set(normalized, scope);
      }
      return true;
    };

    // 弹窗回复和快速回复框会同时存在，各自回收自己的 aid；没有记录 scope 的
    // aid（旧调用 / 测试）沿用原来的“所有 scope 都可回收”行为。
    const isS1pPasteAttachOwnedAidInScope = (aid, scope) => {
      const ownedScope = s1pPasteAttachOwnedAidScopes.get(aid);
      return !ownedScope || ownedScope === scope;
    };

    const stripS1pPasteAttachTagFromText = (value, aid) => {
      const tag = `[attachimg]${aid}[/attachimg]`;
      return String(value ?? "").split(tag).join("");
    };

    const readS1pPasteAttachFormValue = (form, name) => {
      try {
        const input = form?.querySelector?.(`input[name="${name}"]`);
        const value = typeof input?.value === "string" ? input.value.trim() : "";
        return /^\d+$/.test(value) ? value : "0";
      } catch (_) {
        return "0";
      }
    };

    // 论坛 deleteattach 要求带上当前表单的 formhash（与 forum_post.js 的
    // appendAttachDel 一致），否则服务端不会删除。
    const normalizeS1pPasteAttachFormHash = (formhash) => {
      const value = String(formhash ?? "").trim();
      return /^[0-9a-zA-Z]{4,16}$/.test(value) ? value : "";
    };

    const readS1pPasteAttachFormHash = (form) => {
      try {
        const input = form?.querySelector?.('input[name="formhash"]');
        const value = typeof input?.value === "string" ? input.value.trim() : "";
        return normalizeS1pPasteAttachFormHash(value);
      } catch (_) {
        return "";
      }
    };

    const buildS1pPasteAttachDeleteUrl = (aid, tid, pid, formhash) => {
      const normalizedFormHash = normalizeS1pPasteAttachFormHash(formhash);
      return (
        "forum.php?mod=ajax&action=deleteattach&inajax=yes" +
        (normalizedFormHash ? `&formhash=${normalizedFormHash}` : "") +
        `&tid=${/^\d+$/.test(String(tid)) ? tid : "0"}` +
        `&pid=${/^\d+$/.test(String(pid)) ? pid : "0"}` +
        `&aids[]=${normalizeS1pPasteAttachAid(aid)}`
      );
    };

    // 论坛 deleteattach 返回 CDATA 包裹的实际删除数量。
    const parseS1pPasteAttachDeleteCount = (text) => {
      const source = String(text ?? "");
      const cdata = /\[CDATA\[(\d+)\]\]/.exec(source);
      if (cdata) return Number.parseInt(cdata[1], 10);
      const trimmed = source.trim();
      return /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : NaN;
    };

    // 提交后不再自动删除已结算附件。scope 用于只结算当前输入区：
    // 弹窗回复与快速回复框可能同时存在，一个入口提交不能跳过另一个入口的回收。
    // 不传 scope 时结算全部（测试 seam 与未标 scope 的旧调用）。
    const settleS1pPasteAttachments = (scope = "") => {
      const settleScope = typeof scope === "string" ? scope : "";
      if (settleScope) {
        const recycleTimer = s1pPasteAttachRecycleTimers.get(settleScope);
        if (recycleTimer) {
          window.clearTimeout(recycleTimer);
          s1pPasteAttachRecycleTimers.delete(settleScope);
        }
        const confirmTimer = s1pPasteAttachConfirmTimers.get(settleScope);
        if (confirmTimer) {
          window.clearTimeout(confirmTimer);
          s1pPasteAttachConfirmTimers.delete(settleScope);
        }
      } else {
        s1pPasteAttachRecycleTimers.forEach((timer) =>
          window.clearTimeout(timer)
        );
        s1pPasteAttachRecycleTimers.clear();
        s1pPasteAttachConfirmTimers.forEach((timer) =>
          window.clearTimeout(timer)
        );
        s1pPasteAttachConfirmTimers.clear();
      }
      for (const aid of [...s1pPasteAttachOwnedAids]) {
        if (settleScope && !isS1pPasteAttachOwnedAidInScope(aid, settleScope)) {
          continue;
        }
        s1pPasteAttachSettledAids.add(aid);
        s1pPasteAttachOwnedAids.delete(aid);
        s1pPasteAttachOwnedAidScopes.delete(aid);
      }
    };

    const deleteS1pPasteAttachment = async (aid, form) => {
      const normalized = normalizeS1pPasteAttachAid(aid);
      if (!normalized) return false;
      if (s1pPasteAttachDeletedAids.has(normalized)) return true;
      if (!s1pPasteAttachOwnedAids.has(normalized)) return false;
      if (
        s1pPasteAttachSettledAids.has(normalized) ||
        s1pPasteAttachAbandonedAids.has(normalized)
      ) {
        return false;
      }
      if (s1pPasteAttachDeleteInFlight.has(normalized)) return false;
      s1pPasteAttachDeleteInFlight.add(normalized);
      const controller =
        typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller
        ? window.setTimeout(
          () => controller.abort(),
          S1P_PASTE_ATTACH_DELETE_TIMEOUT_MS
        )
        : 0;
      try {
        const url = buildS1pPasteAttachDeleteUrl(
          normalized,
          readS1pPasteAttachFormValue(form, "tid"),
          readS1pPasteAttachFormValue(form, "pid"),
          readS1pPasteAttachFormHash(form)
        );
        const response = await fetch(url, {
          method: "GET",
          credentials: "same-origin",
          signal: controller?.signal,
        });
        const text = await response.text();
        const count = parseS1pPasteAttachDeleteCount(text);
        if (response.ok && Number.isFinite(count) && count > 0) {
          s1pPasteAttachDeletedAids.add(normalized);
          s1pPasteAttachOwnedAids.delete(normalized);
          s1pPasteAttachOwnedAidScopes.delete(normalized);
          s1pRecordDiagnosticEvent("reply_image_paste.attach_deleted", {
            module: "reply-image-paste",
            status: "success",
            message: "已删除不再引用的粘贴附件",
            details: { aid: normalized },
          });
          return true;
        }
        // 论坛拒绝了删除（已绑定、非本人、接口不存在等）：不再重复请求。
        s1pPasteAttachAbandonedAids.add(normalized);
        s1pRecordDiagnosticEvent("reply_image_paste.attach_delete_refused", {
          module: "reply-image-paste",
          status: "skipped",
          message: "论坛未删除粘贴附件",
          details: {
            aid: normalized,
            httpStatus: response?.status,
            responseText: String(text ?? "").slice(0, 200),
          },
        });
        return false;
      } catch (error) {
        s1pPasteAttachAbandonedAids.add(normalized);
        s1pRecordDiagnosticEvent("reply_image_paste.attach_delete_failed", {
          module: "reply-image-paste",
          level: "warn",
          status: "failure",
          message: "删除粘贴附件失败",
          details: { aid: normalized, error },
        });
        return false;
      } finally {
        if (timer) {
          window.clearTimeout(timer);
        }
        s1pPasteAttachDeleteInFlight.delete(normalized);
      }
    };

    const readS1pPasteAttachScope = (scope) => {
      try {
        if (scope === S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP) {
          const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
          const textarea = popup?.querySelector?.(
            `#${S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID}`
          );
          if (!popup || !textarea) return null;
          return {
            form:
              textarea.form ||
              popup.querySelector(`#${S1P_REPLY_IMAGE_PASTE_FORM_ID}`),
            textarea,
            editableBody: null,
            referenced: collectS1pReplyImagePasteReferencedAidsFromText(
              textarea.value
            ),
          };
        }
        if (scope === S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY) {
          const textarea = document.getElementById(
            S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID
          );
          if (!textarea) return null;
          const form =
            textarea.form ||
            document.getElementById(S1P_QUICK_REPLY_IMAGE_PASTE_FORM_ID);
          if (!form || typeof form.contains !== "function") return null;
          if (!form.contains(textarea)) return null;
          return {
            form,
            textarea,
            editableBody: null,
            referenced: collectS1pReplyImagePasteReferencedAidsFromText(
              textarea.value
            ),
          };
        }
        const form = getS1pAdvancedEditorForm();
        if (!form) return null;
        const textMode = isS1pAdvancedEditorTextMode();
        const textarea = textMode
          ? document.getElementById(S1P_ADVANCED_EDITOR_TEXTAREA_ID)
          : null;
        const editableBody =
          textMode || !isS1pAdvancedEditorFormAlive()
            ? null
            : getS1pAdvancedEditorIframe()?.contentDocument?.body || null;
        return {
          form,
          textarea,
          editableBody,
          referenced: collectS1pAdvancedEditorReferencedAids(),
        };
      } catch (_) {
        return null;
      }
    };

    const stripS1pPasteAttachReference = (snapshot, aid) => {
      let stripped = false;
      const textarea = snapshot?.textarea;
      if (textarea && typeof textarea.value === "string") {
        const value = textarea.value;
        const nextValue = stripS1pPasteAttachTagFromText(value, aid);
        if (nextValue !== value) {
          const caret = Number.isFinite(textarea.selectionStart)
            ? textarea.selectionStart
            : value.length;
          const nextCaret = Math.max(
            0,
            Math.min(caret - (value.length - nextValue.length), nextValue.length)
          );
          textarea.value = nextValue;
          try {
            textarea.setSelectionRange?.(nextCaret, nextCaret);
          } catch (_) { }
          try {
            textarea.dispatchEvent?.(new Event("input", { bubbles: true }));
          } catch (_) { }
          stripped = true;
        }
      }
      const body = snapshot?.editableBody;
      if (body) {
        body
          .querySelectorAll?.(`img[aid="attachimg_${aid}"]`)
          ?.forEach?.((image) => {
            try {
              image.remove();
              stripped = true;
            } catch (_) { }
          });
      }
      return stripped;
    };

    const reconcileS1pPasteAttachments = (scope, options = {}) => {
      let snapshot = readS1pPasteAttachScope(scope);
      if (!snapshot) return;
      const staleAids = [...snapshot.referenced].filter((aid) =>
        s1pPasteAttachDeletedAids.has(aid)
      );
      if (staleAids.length > 0) {
        staleAids.forEach((aid) => stripS1pPasteAttachReference(snapshot, aid));
        showS1pReplyImagePasteMessage(
          "该图片附件已删除，请重新粘贴图片",
          false
        );
        snapshot = readS1pPasteAttachScope(scope);
        if (!snapshot) return;
      }
      if (scope === S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR) {
        reconcileS1pAdvancedEditorAttachFields();
      } else {
        reconcileS1pMarkedAttachFields(snapshot.form, snapshot.referenced);
      }
      if (options.submitted === true) return;
      const unreferenced = [...s1pPasteAttachOwnedAids].filter(
        (aid) =>
          !snapshot.referenced.has(aid) &&
          isS1pPasteAttachOwnedAidInScope(aid, scope)
      );
      if (unreferenced.length === 0) {
        clearS1pPasteAttachConfirm(scope);
        return;
      }
      // 删除不可撤销：需要连续两轮（跨一个延迟窗口）都没被引用才真正发删除请求，
      // 这样图文模式切换、撤销粘贴这类瞬时状态不会误删附件。
      if (options.confirmed !== true) {
        scheduleS1pPasteAttachConfirm(scope);
        return;
      }
      for (const aid of unreferenced) {
        void deleteS1pPasteAttachment(aid, snapshot.form);
      }
    };

    const clearS1pPasteAttachConfirm = (scope) => {
      const pending = s1pPasteAttachConfirmTimers.get(scope);
      if (!pending) return false;
      window.clearTimeout(pending);
      s1pPasteAttachConfirmTimers.delete(scope);
      return true;
    };

    const scheduleS1pPasteAttachConfirm = (scope) => {
      if (!scope || s1pPasteAttachConfirmTimers.has(scope)) return;
      s1pPasteAttachConfirmTimers.set(
        scope,
        window.setTimeout(() => {
          s1pPasteAttachConfirmTimers.delete(scope);
          reconcileS1pPasteAttachments(scope, { confirmed: true });
        }, S1P_PASTE_ATTACH_RECYCLE_DELAY_MS)
      );
    };

    // 只在延迟窗口结束后才真正删除：撤销粘贴、改写标记这类瞬时状态不会误删附件。
    const scheduleS1pPasteAttachReconcile = (scope) => {
      if (!scope) return;
      const pending = s1pPasteAttachRecycleTimers.get(scope);
      if (pending) {
        window.clearTimeout(pending);
      }
      s1pPasteAttachRecycleTimers.set(
        scope,
        window.setTimeout(() => {
          s1pPasteAttachRecycleTimers.delete(scope);
          reconcileS1pPasteAttachments(scope);
        }, S1P_PASTE_ATTACH_RECYCLE_DELAY_MS)
      );
    };

    const handleS1pPasteAttachInputEvent = (event) => {
      const target = event?.target;
      if (!target || typeof target.closest !== "function") return;
      const textarea = target.closest("textarea");
      if (!textarea) return;
      const popup = document.getElementById(S1P_REPLY_IMAGE_PASTE_POPUP_ID);
      if (
        popup &&
        popup.contains(textarea) &&
        textarea.id === S1P_REPLY_IMAGE_PASTE_TEXTAREA_ID
      ) {
        scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_REPLY_POPUP);
        return;
      }
      if (textarea.id === S1P_ADVANCED_EDITOR_TEXTAREA_ID) {
        scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR);
        return;
      }
      if (textarea.id === S1P_QUICK_REPLY_IMAGE_PASTE_TEXTAREA_ID) {
        scheduleS1pPasteAttachReconcile(S1P_PASTE_ATTACH_SCOPE_QUICK_REPLY);
      }
    };

    const observeS1pPasteAttachEditorDocument = (doc) => {
      try {
        if (!doc?.body) return false;
        if (typeof MutationObserver !== "function") return false;
        if (s1pPasteAttachObservers.has(doc)) return false;
        const observer = new MutationObserver(() => {
          if (!isS1pAdvancedEditorFormAlive()) return;
          scheduleS1pPasteAttachReconcile(
            S1P_PASTE_ATTACH_SCOPE_ADVANCED_EDITOR
          );
        });
        observer.observe(doc.body, { childList: true, subtree: true });
        s1pPasteAttachObservers.set(doc, observer);
        return true;
      } catch (_) {
        return false;
      }
    };

    const initializeS1pPasteAttachRecycle = () => {
      if (s1pPasteAttachRecycleInitialized) return false;
      try {
        document.addEventListener("input", handleS1pPasteAttachInputEvent, true);
        s1pPasteAttachRecycleInitialized = true;
        return true;
      } catch (_) {
        return false;
      }
    };

    /*__S1P_TEST_HOOK_16__*/

    /*__S1P_TEST_HOOK_19__*/

    /*__S1P_TEST_HOOK_21__*/

    return {
      initializeReplyPopupImagePaste,
      initializeAdvancedEditorImagePaste,
    };
  };

  const createUiImageViewerModule = ({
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

  const createUiDebugModule = ({
    IS_S1P_TEST_MODE,
    isS1pStandaloneVerificationPage,
    SCRIPT_VERSION,
    S1P_UI_SHOWCASE_DATA,
    getS1pStaticIcon,
    getS1pDiagnosticConsoleWrite,
    s1pSetSyncPageLifecycleUnloading,
    getS1pLayoutViewportWidth,
    getS1pLayoutViewportHeight,
    getPostHashTargetCandidateIds,
    getPostAnchorScrollOffsetPx,
    getPostHashAnchorScrollTop,
    setSanitizedIconHtml,
    getIsInitialSyncInProgress,
    getIsBackgroundAutoSyncInProgress,
    getForegroundRemoteSyncRecoveryRequestId,
    getDefaultManualSyncIntentCoordinator,
    getSyncExecutionSettlementDepth,
    isManualSyncActionBusy,
    BACKGROUND_SYNC_OWNER_ID,
    GLOBAL_SYNC_LOCK_KEY,
    S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
    resetSyncDiagnostics,
    s1pFlushSyncTrace,
    buildSyncDiagnosticsSummary,
    getSyncTracePhaseLabel,
    getSyncTraceStatusLabel,
    getSyncTraceReasonValueLabel,
    getSyncRuntimeContextInfo,
    getSyncRuntimeContextSummary,
    getPendingForegroundRemoteSyncRecordKey,
    readPendingForegroundRemoteSyncTerminalRecord,
    getPendingForegroundRemoteSyncCurrentMarker,
    getPendingForegroundRemoteSyncRequest,
    isTerminalForegroundRemoteSyncSoftBlock,
    getForegroundRemoteSyncRecoveryRemainingMs,
    updateSyncDiagnosticsPanel,
    updateLastSyncTimeDisplay,
    openS1pImageViewer,
    getS1pImageViewer,
    s1pReadSyncLockEvidence,
    s1pReadSharedLockReceipts,
    s1pWriteSharedLockReceipt,
    s1pRecordLockEvidence,
    s1pRetainDepartedSyncLocksUntil,
    getSettings,
    updateAutoSyncIndicatorDebugPanelState,
    ensureS1pDebugPanelHost,
    createS1pDebugButton,
    createS1pDebugPanelShell,
    getDebugPanelFAB,
    createDebugPanelFAB,
    collapseDebugPanel,
    expandDebugPanel,
    hideDebugUnifiedPanel,
    DEBUG_UNIFIED_TABS,
    switchDebugUnifiedPanelTab,
    triggerAutoSyncIndicatorDebugAction,
    createAutoSyncIndicatorDebugTabContent,
    showMessage,
    createAdvancedConfirmationModal,
    createConfirmationModal,
    createInputModal,
    syncS1pRangeInputProgress,
    createDatePicker,
    openTokenExpiryConfigModal,
  }) => {
    // --- 通用 UI 图标 ---
    const SVG_ICON_RESIZE_DIAGONAL = getS1pStaticIcon("SVG_ICON_RESIZE_DIAGONAL");
    // --- 全局调试控制台 ---
    const DEBUG_MODE = false;
    const DEBUG_UNIFIED_PANEL_ID = "s1p-debug-unified-panel";
    const DEBUG_CONSOLE_PANEL_ID = "s1p-debug-console-panel";
    const DEBUG_SYNC_DIAGNOSTICS_PANEL_ID = "s1p-debug-sync-diagnostics-panel";
    const DEBUG_PANEL_FAB_ID = "s1p-debug-fab";
    const DEBUG_CONSOLE_VISIBLE_KEY = "s1p_debug_console_visible";
    const DEBUG_CONSOLE_SIZE_KEY = "s1p_debug_console_size";
    const DEBUG_CONSOLE_STATE_EXPANDED = "expanded";
    const DEBUG_CONSOLE_STATE_COLLAPSED = "collapsed";
    const DEBUG_CONSOLE_STATE_CLOSED = "closed";
    const DEBUG_HOVER_REVEAL_MS = 2000;
    const DEBUG_PANEL_TRANSITION_MS = 300;
    const DEBUG_COLLAPSE_ICON_SVG = getS1pStaticIcon(
      "DEBUG_COLLAPSE_ICON_SVG"
    );
    const DEBUG_FAB_ICON_SVG = getS1pStaticIcon("DEBUG_FAB_ICON_SVG");
    const LOG_BUFFER_MAX = 1000;
    const LOG_RENDER_MAX = 200;
    const LOG_COLLAPSED_MESSAGE_MAX_LENGTH = 180;
    const VERSION_HOVER_REVEAL_MS = 5000;
    const DEBUG_CONSOLE_MIN_WIDTH = 320;
    const DEBUG_CONSOLE_MIN_HEIGHT = 240;

    let logBuffer = [];
    let logFilters = { log: true, warn: true, error: true, debug: true };
    let logSearchKeyword = "";
    let logDirty = false;
    let logAutoScroll = true;
    let logExpandAll = false;
    let nextLogEntryId = 1;
    let expandedLogEntryIds = new Set();
    let logPanelRafId = null;
    let logPersistTimeoutId = null;
    const LOG_PERSIST_DEBOUNCE_MS = 300;
    const LOG_SESSION_STORAGE_KEY = "s1p_log_buffer";
    let logCollectorStarted = false;
    let _logOnError = null;
    let _logOnUnhandledRejection = null;
    let _logOnBeforeUnload = null;
    let _originalConsoleCaptured = false;
    const _originalConsole = {};
    const _consoleWrappers = {};
    const _consoleMethods = ["log", "warn", "error", "debug"];
    const S1P_LOG_MAX_BYTES = 1024 * 1024;
    const S1P_LOG_REPEAT_WINDOW_MS = 30000;
    let s1pLogRestored = false;

    let s1pLogModuleFilter = "";
    let s1pLogOperationFilter = "";
    let s1pVerboseUntil = 0;
    let s1pVerboseTimer = null;
    let s1pDiagnosticsInitialized = false;
    let s1pDiagnosticSequence = 0;
    const S1P_DIAGNOSTIC_PAGE_NONCE = Math.random().toString(36).slice(2, 10);
    let s1pLogLoss = { evicted: 0, truncated: 0, persistenceFailures: 0, collectionFailures: 0 };
    const s1pFailedOperationIds = new Set();
    const s1pSyncOperations = new Map();
    const s1pLockRefusals = new Map();
    const s1pObservedLocks = new Map();
    const s1pLogEntrySizes = new Map();

    const normalizeDebugConsoleState = (state) => {
      if (state === true) {
        return DEBUG_CONSOLE_STATE_EXPANDED;
      }
      if (state === false || state === null || state === undefined) {
        return DEBUG_CONSOLE_STATE_CLOSED;
      }
      switch (state) {
        case DEBUG_CONSOLE_STATE_EXPANDED:
        case DEBUG_CONSOLE_STATE_COLLAPSED:
        case DEBUG_CONSOLE_STATE_CLOSED:
          return state;
        default:
          return DEBUG_CONSOLE_STATE_CLOSED;
      }
    };

    const getDebugConsoleState = () => {
      if (DEBUG_MODE) {
        return DEBUG_CONSOLE_STATE_EXPANDED;
      }
      try {
        return normalizeDebugConsoleState(
          GM_getValue(DEBUG_CONSOLE_VISIBLE_KEY, DEBUG_CONSOLE_STATE_CLOSED)
        );
      } catch (error) {
        return DEBUG_CONSOLE_STATE_CLOSED;
      }
    };

    const setDebugConsoleState = (state) => {
      try {
        GM_setValue(DEBUG_CONSOLE_VISIBLE_KEY, normalizeDebugConsoleState(state));
      } catch (error) {}
    };

    const isDebugConsolePersistentlyVisible = () => {
      const state = getDebugConsoleState();
      return (
        state === DEBUG_CONSOLE_STATE_EXPANDED ||
        state === DEBUG_CONSOLE_STATE_COLLAPSED
      );
    };

    const setDebugConsolePersistentlyVisible = (visible) => {
      setDebugConsoleState(visible);
    };


    const readLogFieldSafely = (value, field) => {
      try {
        return value[field];
      } catch (_) {
        return undefined;
      }
    };

    const readLogStringFieldSafely = (value, field) => {
      const fieldValue = readLogFieldSafely(value, field);
      if (fieldValue === undefined || fieldValue === null) return "";
      try {
        return String(fieldValue);
      } catch (_) {
        return "";
      }
    };

    const readLogObjectBrandSafely = (value) => {
      if (!value || typeof value !== "object") return "";
      try {
        return Object.prototype.toString.call(value);
      } catch (_) {
        return "";
      }
    };

    const isLogDomLike = (value) => {
      if (!value || typeof value !== "object") return false;
      if (readLogStringFieldSafely(value, "outerHTML")) return true;
      if (readLogStringFieldSafely(value, "nodeName")) return true;
      const nodeType = readLogFieldSafely(value, "nodeType");
      return typeof nodeType === "number" && Number.isFinite(nodeType);
    };

    const isBrandedLogError = (value) => {
      if (!value || typeof value !== "object") return false;
      try {
        if (value instanceof Error) return true;
      } catch (_) { }
      const brand = readLogObjectBrandSafely(value);
      return brand === "[object Error]" || brand === "[object DOMException]";
    };

    const hasStrongSyntheticLogErrorShape = (value) => {
      if (!value || typeof value !== "object" || isLogDomLike(value)) {
        return false;
      }
      const message = readLogStringFieldSafely(value, "message").trim();
      if (!message) return false;
      const name = readLogStringFieldSafely(value, "name").trim();
      const stack = readLogStringFieldSafely(value, "stack").trim();
      return Boolean(stack || name === "Error" || /(?:Error|Exception)$/.test(name));
    };

    const isLogErrorLike = (value) =>
      isBrandedLogError(value) || hasStrongSyntheticLogErrorShape(value);

    const formatLogErrorLike = (value) => {
      const stack = readLogStringFieldSafely(value, "stack");
      if (stack) return stack;
      const name = readLogStringFieldSafely(value, "name");
      const message = readLogStringFieldSafely(value, "message");
      if (name && message) return `${name}: ${message}`;
      if (message) return message;
      if (name) return name;
      try {
        return String(value);
      } catch (_) {
        return "[Unserializable Error]";
      }
    };

    const formatLogArgument = (value, seen = new WeakSet()) => {
      if (typeof value === "string") return value;
      if (value === null) return "null";
      if (value === undefined) return "undefined";
      if (typeof value === "bigint") return String(value) + "n";
      if (typeof value === "symbol") return String(value);
      if (typeof value === "function") {
        return (
          "[Function " +
          (readLogStringFieldSafely(value, "name") || "anonymous") +
          "]"
        );
      }
      if (typeof value !== "object") return String(value);
      if (isBrandedLogError(value)) return formatLogErrorLike(value);
      const outerHTML = readLogStringFieldSafely(value, "outerHTML");
      if (outerHTML) return outerHTML;
      const nodeName = readLogStringFieldSafely(value, "nodeName");
      if (nodeName) return nodeName;
      if (isLogErrorLike(value)) return formatLogErrorLike(value);
      try {
        const serialized = JSON.stringify(value, (key, nestedValue) => {
          if (typeof nestedValue === "bigint") return String(nestedValue) + "n";
          if (typeof nestedValue === "function") {
            return (
              "[Function " +
              (readLogStringFieldSafely(nestedValue, "name") || "anonymous") +
              "]"
            );
          }
          if (isLogErrorLike(nestedValue)) return formatLogErrorLike(nestedValue);
          if (nestedValue && typeof nestedValue === "object") {
            if (seen.has(nestedValue)) return "[Circular]";
            seen.add(nestedValue);
          }
          return nestedValue;
        });
        if (serialized !== undefined) return serialized;
      } catch (_) { }
      try {
        return String(value);
      } catch (_) {
        return "[Unserializable]";
      }
    };

    const formatLogArguments = (args) => {
      return Array.from(args || []).map((arg) => formatLogArgument(arg)).join(" ");
    };

    // Diagnostics never retain live objects, credentials or forum content.
    const s1pSanitizeLogValue = (input) => {
      const seen = new WeakSet();
      let budget = 16000;
      let nodeBudget = 1000;
      const cleanText = (value) => String(value)
        .replace(/\b(?:github_pat_[\w]+|gh[pousr]_[\w]+)\b/g, "[REDACTED]")
        .replace(/\b(Bearer|token)\s+[A-Za-z0-9._~+\/-]{8,}/gi, "$1 [REDACTED]")
        .replace(/((?:authorization|password|secret|access_token|syncRemotePat|syncLanToken|cookie)\s*[=:]\s*)[^\s,;]+/gi, "$1[REDACTED]")
        .replace(/https?:\/\/[^\s"<>]+/g, (url) => {
          try { const parsed = new URL(url); return parsed.origin + parsed.pathname; }
          catch (_) { return "[URL]"; }
        });
      const visit = (value, depth = 0, key = "") => {
        if (["__proto__", "constructor", "prototype"].includes(key)) return "[OMITTED]";
        if (/^(?:.*(?:password|secret|authorization|cookie)|pat|syncRemotePat|syncLanToken|access_?token|refresh_?token|token|headers|body|responseText|response|html|outerHTML|textContent|content|postText|title|raw|syncData|localData|remoteData)$/i.test(key)) return "[REDACTED]";
        if (budget <= 0 || depth > 7 || --nodeBudget < 0) return "[TRUNCATED]";
        if (value === null || typeof value === "boolean" || typeof value === "number") return value;
        if (typeof value !== "object") {
          const text = cleanText(value === undefined ? "undefined" : value);
          const limit = Math.min(4096, budget);
          budget -= Math.min(text.length, limit);
          return text.length > limit ? text.slice(0, limit) + "[TRUNCATED]" : text;
        }
        if (seen.has(value)) return "[Circular]";
        seen.add(value);
        if (isLogErrorLike(value)) return visit(formatLogErrorLike(value), depth + 1);
        if (isLogDomLike(value)) return "[DOM omitted]";
        const result = Array.isArray(value) ? [] : Object.create(null);
        const keys = Object.keys(value);
        for (const child of keys.slice(0, 60)) {
          if (["__proto__", "constructor", "prototype"].includes(child)) continue;
          const descriptor = Object.getOwnPropertyDescriptor(value, child);
          const safeValue = descriptor && "value" in descriptor ? descriptor.value : "[Getter omitted]";
          const cleaned = visit(safeValue, depth + 1, child);
          if (Array.isArray(result)) result.push(cleaned);
          else result[child] = cleaned;
          if (nodeBudget <= 0) {
            if (Array.isArray(result)) result.push("[TRUNCATED]");
            else result.s1pTruncated = "[TRUNCATED]";
            break;
          }
        }
        if (keys.length > 60) {
          if (Array.isArray(result)) result.push("[TRUNCATED]");
          else result.s1pTruncated = "[TRUNCATED]";
        }
        return result;
      };
      try { return visit(input); } catch (_) { return "[Unserializable]"; }
    };

    const s1pNewDiagnosticOperation = (module) =>
      `s1p_${module}_${Date.now()}_${S1P_DIAGNOSTIC_PAGE_NONCE}_${++s1pDiagnosticSequence}`;

    const s1pLogContext = () => {
      try { return getSyncRuntimeContextInfo(); } catch (_) { return {}; }
    };

    const isHighValueDiagnosticEvent = (entry) => {
      const event = String(entry?.event || "");
      return /^(?:lock\.(?:acquisition_started|acquisition_canceled|acquisition_failed|acquisition_cancellation_failed|acquired|released|release_not_owned|expired_cleanup|release_failed|expired_observed)|sync\.(?:transaction_failed|complete|cleanup_failed|foreground_pending_attempt_started|foreground_pending_attempt_ignored|foreground_pending_recovery_result|foreground_pending_recovery_failed|foreground_pending_recovery_suppressed|foreground_probe_followup_result|foreground_probe_followup_blocked|foreground_probe_soft_block_suppressed|foreground_pending_soft_block_cleared|foreground_pending_soft_block_clear_ignored|foreground_pending_result_ignored)|runtime\.(?:pagehide|beforeunload|lifecycle_snapshot_failed))$/.test(event);
    };

    const s1pTrimLogBuffer = () => {
      let bytes = logBuffer.reduce((sum, entry) => {
        if (!s1pLogEntrySizes.has(entry.id)) s1pLogEntrySizes.set(entry.id, JSON.stringify(entry).length * 2 + 2);
        return sum + s1pLogEntrySizes.get(entry.id);
      }, 4);
      while (logBuffer.length > LOG_BUFFER_MAX || bytes > S1P_LOG_MAX_BYTES) {
        let index = logBuffer.findIndex((entry) =>
          !entry.event && entry.level !== "error" && entry.level !== "warn");
        if (index < 0) index = logBuffer.findIndex((entry) =>
          entry.level !== "error" && entry.level !== "warn" &&
          !isHighValueDiagnosticEvent(entry) &&
          !s1pFailedOperationIds.has(entry.operationId));
        if (index < 0) index = 0;
        const [removed] = logBuffer.splice(index, 1);
        if (!removed) break;
        bytes -= s1pLogEntrySizes.get(removed.id) || 0;
        s1pLogEntrySizes.delete(removed.id);
        expandedLogEntryIds.delete(removed.id);
        s1pLogLoss.evicted += 1;
      }
    };

    const s1pRecordDiagnosticEvent = (event, options = {}) => {
      try {
        if (options.verbose && Date.now() >= s1pVerboseUntil) return null;
        if (!s1pLogRestored) restoreLogBufferFromSession();
        const context = s1pLogContext();
        const entry = s1pSanitizeLogValue({
          event, module: options.module || "runtime", level: options.level || "log",
          ts: options.timestamp || Date.now(), context,
          operationId: options.operationId || "", parentOperationId: options.parentOperationId || "",
          status: options.status || "", reason: options.reason || "",
          message: options.message || event, details: options.details || {},
          repeatKey: options.repeatKey || "",
        });
        if (!entry || typeof entry !== "object") return null;
        if (entry.level === "error" || entry.status === "failure") {
          if (entry.operationId) s1pFailedOperationIds.add(entry.operationId);
          if (entry.parentOperationId) s1pFailedOperationIds.add(entry.parentOperationId);
          while (s1pFailedOperationIds.size > 20) s1pFailedOperationIds.delete(s1pFailedOperationIds.values().next().value);
        }
        return pushLog(entry);
      } catch (_) {
        s1pLogLoss.collectionFailures += 1;
        return null;
      }
    };

    const s1pNormalizeSharedLockReceiptRecord = (receipt) => {
      try {
        if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
          return null;
        }
        const event = String(receipt.event || "").trim().slice(0, 120);
        const at = Number(receipt.at);
        if (!event || !Number.isFinite(at) || at <= 0) {
          return null;
        }
        return s1pSanitizeLogValue({ ...receipt, event, at });
      } catch (_) {
        s1pLogLoss.collectionFailures += 1;
        return null;
      }
    };

    const s1pGetSharedLockReceiptIdentity = (receipt) => {
      if (!receipt || typeof receipt !== "object") return "";
      return [
        receipt.event,
        receipt.operationId,
        receipt.executionId || receipt.token,
        receipt.at,
        receipt.reason,
        receipt.owner,
        receipt.sequence || receipt.id,
      ].map((value) => String(value || "")).join("|");
    };

    const s1pNormalizeSharedReceiptForOperation = (receipt) => {
      const normalizedReceipt = s1pNormalizeSharedLockReceiptRecord(receipt);
      if (!normalizedReceipt || !normalizedReceipt.operationId) {
        return null;
      }
      const timestamp = Number(normalizedReceipt.at) || 0;
      if (!timestamp) {
        return null;
      }
      return {
        event: normalizedReceipt.event || "",
        module: "sync.lock",
        ts: timestamp,
        lastTs: timestamp,
        operationId: normalizedReceipt.operationId,
        parentOperationId: normalizedReceipt.parentOperationId || "",
        status: [
          "lock.released",
          "lock.expired_cleanup",
          "lock.acquisition_canceled",
          "lock.release_not_owned",
          "lock.release_failed",
          "lock.acquisition_failed",
          "lock.acquisition_cancellation_failed",
        ].includes(normalizedReceipt.event)
          ? s1pGetDiagnosticTerminalStatus(normalizedReceipt.event)
          : "",
        message: `跨标签页锁收据：${normalizedReceipt.event || "unknown"}`,
        reason: normalizedReceipt.reason || "",
        details: { ...normalizedReceipt },
        repeatCount: 1,
        _sharedReceipt: true,
      };
    };

    const s1pGetDiagnosticTerminalStatus = (eventName, status = "") => {
      if (status) return status;
      switch (eventName) {
        case "lock.released":
          return "released";
        case "lock.expired_cleanup":
          return "expired";
        case "lock.acquisition_canceled":
          return "skipped";
        case "lock.release_not_owned":
          return "not_owned";
        default:
          return "failure";
      }
    };

    const s1pGetDiagnosticTerminalEvidence = (group) => {
      switch (group.terminalEvent) {
        case "lock.released":
          return "explicit_owner_release";
        case "lock.acquisition_canceled":
          return "explicit_acquisition_cancellation";
        case "lock.acquisition_failed":
          return "explicit_acquisition_failure";
        case "lock.acquisition_cancellation_failed":
          return "explicit_acquisition_cancellation_failure";
        case "lock.release_not_owned":
          return "cleanup_without_current_ownership";
        case "lock.expired_cleanup":
          return "ttl_expiry_cleanup";
        case "lock.release_failed":
          return "explicit_lock_release_failure";
        case "sync.transaction_failed":
          return "explicit_transaction_failure";
        case "sync.complete":
          return group.terminalStatus === "failure"
            ? "explicit_transaction_failure"
            : "explicit_transaction_completion";
        case "sync.cleanup_failed":
          return "explicit_cleanup_failure";
        default:
          return group.observedExpiryAt
            ? "ttl_expiry_observed_without_owner_release_receipt"
            : "no_terminal_evidence";
      }
    };

    const s1pGetDiagnosticOperationSummaries = (entries = logBuffer, sharedReceipts = []) => {
      const localEntries = Array.isArray(entries) ? entries : [];
      const groups = new Map();
      const explicitTerminalEvents = new Set([
        "lock.released",
        "lock.release_not_owned",
        "lock.expired_cleanup",
        "lock.release_failed",
        "lock.acquisition_canceled",
        "lock.acquisition_failed",
        "lock.acquisition_cancellation_failed",
        "sync.transaction_failed",
        "sync.complete",
        "sync.cleanup_failed",
      ]);
      const lockTerminalEvents = new Set([
        "lock.released",
        "lock.release_not_owned",
        "lock.expired_cleanup",
        "lock.release_failed",
        "lock.acquisition_canceled",
        "lock.acquisition_failed",
        "lock.acquisition_cancellation_failed",
      ]);
      const transactionTerminalEvents = new Set([
        "sync.transaction_failed",
        "sync.complete",
      ]);
      const cleanupTerminalEvents = new Set(["sync.cleanup_failed"]);
      const localEvidenceKeys = new Set(
        localEntries
          .filter((entry) => entry?.event && entry?.operationId)
          .map((entry) => `${entry.event}|${entry.operationId}|${entry.details?.executionId || ""}`)
      );
      const normalizedSharedReceipts = [];
      const sharedEvidenceKeys = new Set();
      for (const receipt of Array.isArray(sharedReceipts) ? sharedReceipts : []) {
        const entry = s1pNormalizeSharedReceiptForOperation(receipt);
        if (!entry) continue;
        const localEvidenceKey =
          `${entry.event}|${entry.operationId}|${entry.details?.executionId || ""}`;
        if (localEvidenceKeys.has(localEvidenceKey)) continue;
        const sharedEvidenceKey = s1pGetSharedLockReceiptIdentity(entry.details);
        if (sharedEvidenceKey && sharedEvidenceKeys.has(sharedEvidenceKey)) continue;
        if (sharedEvidenceKey) sharedEvidenceKeys.add(sharedEvidenceKey);
        normalizedSharedReceipts.push(entry);
      }
      for (const entry of [...localEntries, ...normalizedSharedReceipts].sort((a, b) =>
        (a?.lastTs || a?.ts || 0) - (b?.lastTs || b?.ts || 0)
      )) {
        if (!entry || !entry.operationId) continue;
        const previous = groups.get(entry.operationId);
        const eventName = String(entry.event || "");
        const terminalEvent = explicitTerminalEvents.has(eventName) ? eventName : "";
        const details = entry.details && typeof entry.details === "object" ? entry.details : {};
        const observedExpiryAt = eventName === "lock.expired_observed"
          ? entry.lastTs || entry.ts
          : previous?.observedExpiryAt || null;
        const terminalAt = terminalEvent ? entry.lastTs || entry.ts : previous?.terminalAt || null;
        const terminalReason = terminalEvent
          ? entry.reason || details.reason || ""
          : previous?.terminalReason || "";
        const terminalStatus = terminalEvent
          ? s1pGetDiagnosticTerminalStatus(eventName, entry.status)
          : previous?.terminalStatus || "";
        const terminalEvents = previous?.terminalEvents
          ? previous.terminalEvents.slice()
          : [];
        if (terminalEvent) {
          terminalEvents.push({
            event: terminalEvent,
            status: terminalStatus,
            reason: terminalReason,
            at: terminalAt,
            source: entry._sharedReceipt ? "shared_receipt" : "local_log",
          });
          if (terminalEvents.length > 32) terminalEvents.splice(0, terminalEvents.length - 32);
        }
        const lockTerminalEvent = lockTerminalEvents.has(eventName)
          ? eventName
          : previous?.lockTerminalEvent || "";
        const lockTerminalStatus = lockTerminalEvents.has(eventName)
          ? terminalStatus
          : previous?.lockTerminalStatus || "";
        const lockTerminalReason = lockTerminalEvents.has(eventName)
          ? terminalReason
          : previous?.lockTerminalReason || "";
        const lockTerminalAt = lockTerminalEvents.has(eventName)
          ? terminalAt
          : previous?.lockTerminalAt || null;
        const transactionTerminalEvent = transactionTerminalEvents.has(eventName)
          ? eventName
          : previous?.transactionTerminalEvent || "";
        const transactionTerminalStatus = transactionTerminalEvents.has(eventName)
          ? terminalStatus
          : previous?.transactionTerminalStatus || "";
        const transactionTerminalReason = transactionTerminalEvents.has(eventName)
          ? terminalReason
          : previous?.transactionTerminalReason || "";
        const transactionTerminalAt = transactionTerminalEvents.has(eventName)
          ? terminalAt
          : previous?.transactionTerminalAt || null;
        const cleanupTerminalEvent = cleanupTerminalEvents.has(eventName)
          ? eventName
          : previous?.cleanupTerminalEvent || "";
        const cleanupTerminalStatus = cleanupTerminalEvents.has(eventName)
          ? terminalStatus
          : previous?.cleanupTerminalStatus || "";
        const cleanupTerminalReason = cleanupTerminalEvents.has(eventName)
          ? terminalReason
          : previous?.cleanupTerminalReason || "";
        const cleanupTerminalAt = cleanupTerminalEvents.has(eventName)
          ? terminalAt
          : previous?.cleanupTerminalAt || null;
        groups.set(entry.operationId, {
          operationId: entry.operationId, parentOperationId: entry.parentOperationId || previous?.parentOperationId || "",
          module: entry.module, startedAt: Math.min(previous?.startedAt ?? entry.ts, entry.ts),
          lastAt: entry.lastTs || entry.ts, status: entry.status || previous?.status || "",
          message: entry._sharedReceipt && previous?.message ? previous.message : entry.message,
          reason: entry.reason || previous?.reason || "", entries: (previous?.entries || 0) + (entry.repeatCount || 1),
          lastStage: details.stage || previous?.lastStage || "",
          lastOutcome: details.lastOutcome || previous?.lastOutcome || "",
          terminalEvent: terminalEvent || previous?.terminalEvent || "",
          terminalStatus,
          terminalReason,
          terminalAt,
          observedExpiryAt,
          terminalEvents,
          lockTerminalEvent,
          lockTerminalStatus,
          lockTerminalReason,
          lockTerminalAt,
          transactionTerminalEvent,
          transactionTerminalStatus,
          transactionTerminalReason,
          transactionTerminalAt,
          cleanupTerminalEvent,
          cleanupTerminalStatus,
          cleanupTerminalReason,
          cleanupTerminalAt,
          evidenceSources: [...new Set([
            ...(previous?.evidenceSources || []),
            entry._sharedReceipt ? "shared_receipt" : "local_log",
          ])],
          sharedReceiptCount: (previous?.sharedReceiptCount || 0) + (entry._sharedReceipt ? 1 : 0),
        });
      }
      return [...groups.values()].sort((a, b) => a.lastAt - b.lastAt).map((group) => {
        const lockTerminalEvidence = group.lockTerminalEvent
          ? s1pGetDiagnosticTerminalEvidence({
              ...group,
              terminalEvent: group.lockTerminalEvent,
              terminalStatus: group.lockTerminalStatus,
              terminalReason: group.lockTerminalReason,
            })
          : "";
        const transactionTerminalEvidence = group.transactionTerminalEvent
          ? s1pGetDiagnosticTerminalEvidence({
              ...group,
              terminalEvent: group.transactionTerminalEvent,
              terminalStatus: group.transactionTerminalStatus,
              terminalReason: group.transactionTerminalReason,
            })
          : "";
        const cleanupTerminalEvidence = group.cleanupTerminalEvent
          ? s1pGetDiagnosticTerminalEvidence({
              ...group,
              terminalEvent: group.cleanupTerminalEvent,
              terminalStatus: group.cleanupTerminalStatus,
              terminalReason: group.cleanupTerminalReason,
            })
          : "";
        const failureEvidence = [
          group.cleanupTerminalStatus === "failure" ? cleanupTerminalEvidence : "",
          group.transactionTerminalStatus === "failure" ? transactionTerminalEvidence : "",
          group.lockTerminalStatus === "failure" ? lockTerminalEvidence : "",
        ].find(Boolean) || "";
        return {
          ...group,
          elapsedMs: group.lastAt - group.startedAt,
          terminalEvidence:
            failureEvidence ||
            lockTerminalEvidence ||
            transactionTerminalEvidence ||
            cleanupTerminalEvidence ||
            s1pGetDiagnosticTerminalEvidence(group),
          lockTerminalEvidence,
          transactionTerminalEvidence,
          cleanupTerminalEvidence,
        };
      });
    };

    const s1pBuildDiagnosticExport = () => {
      const state = {};
      const capture = (key, read) => {
        try { state[key] = read(); } catch (_) { state[key] = "[Unavailable]"; }
      };
      capture("settings", () => {
        const settings = getSettings();
        return Object.fromEntries(Object.entries(settings).filter(([key, value]) =>
          /^(?:sync|enable|readingProgress)/.test(key) && (typeof value === "boolean" || typeof value === "number")));
      });
      capture("locks", () => s1pReadSyncLockEvidence());
      capture("manualIntent", () => getDefaultManualSyncIntentCoordinator()?.readIntent() || null);
      capture("execution", () => ({ settlementDepth: getSyncExecutionSettlementDepth(), manualBusy: isManualSyncActionBusy(),
        backgroundBusy: getIsBackgroundAutoSyncInProgress(), startupBusy: getIsInitialSyncInProgress() }));
      capture("pendingDirty", () => GM_getValue("s1p_pending_auto_sync_request", null));
      // The foreground pending intent is otherwise invisible in an export, which
      // makes a stuck intent (for example a v3 record that lost its
      // registrationClock and can therefore never settle) undiagnosable. Capture
      // the normalized request plus the raw stored record, because the normalized
      // view cannot distinguish a missing clock key from an invalid clock value.
      capture("pendingForegroundRemoteSync", () => {
        const request = getPendingForegroundRemoteSyncRequest();
        const requestId = request?.requestId || "";
        const rawRecord = requestId
          ? GM_getValue(getPendingForegroundRemoteSyncRecordKey(requestId), null)
          : null;
        const terminal = requestId
          ? readPendingForegroundRemoteSyncTerminalRecord(requestId)
          : null;
        const isPlainRecord = Boolean(rawRecord) && typeof rawRecord === "object";
        return {
          request: request || null,
          rawRecord,
          rawRecordKeys: isPlainRecord ? Object.keys(rawRecord) : [],
          rawHasRegistrationClockKey: isPlainRecord
            ? Object.prototype.hasOwnProperty.call(rawRecord, "registrationClock")
            : false,
          rawRegistrationClockType: isPlainRecord
            ? typeof rawRecord.registrationClock
            : "missing",
          currentMarker: getPendingForegroundRemoteSyncCurrentMarker(),
          terminal: terminal
            ? {
                terminalKind: terminal.terminalKind,
                terminalReason: terminal.terminalReason,
                terminalAt: terminal.terminalAt,
              }
            : null,
          isTerminalSoftBlock: request
            ? isTerminalForegroundRemoteSyncSoftBlock(request)
            : false,
          recoveryRemainingMs: getForegroundRemoteSyncRecoveryRemainingMs(),
          recoveryRequestId: getForegroundRemoteSyncRecoveryRequestId(),
        };
      });
      capture("sessionStorageAvailable", () => Boolean(window.sessionStorage));
      capture("sharedLockHistory", () => {
        return s1pReadSharedLockReceipts();
      });
      const contexts = [...new Map(logBuffer.map((entry) => [entry.context?.contextId || "legacy", entry.context || {}])).values()];
      return {
        schemaVersion: 1, exportedAt: new Date().toISOString(), scriptVersion: SCRIPT_VERSION,
        environment: s1pSanitizeLogValue({ userAgent: navigator.userAgent,
          scriptManager: typeof GM_info !== "undefined" ? GM_info.scriptHandler : "unavailable",
          scriptManagerVersion: typeof GM_info !== "undefined" ? GM_info.version : "unavailable" }),
        coverage: { scope: "current_tab_including_retained_reload_history", otherTabs: "not_collected; merge owner export by executionId",
          sharedReceiptStorage: typeof GM_listValues === "function" ? "immutable_event_keys" : "legacy_shared_ring",
          consoleCapture: logCollectorStarted, verboseUntil: s1pVerboseUntil, essentials: true,
          sharedLockHistory: "Immutable receipts when GM_listValues is available. Legacy fallback can lose concurrent writes. Bounded to 256 events / 7 days. Abrupt termination or storage failure can omit events. Missing receipts do not prove release.",
          sessionStorageAvailable: state.sessionStorageAvailable,
          pendingForegroundRemoteSync: "selected intent plus its raw stored record from this tab's view; other tabs' candidate records are not enumerated",
          retainedFrom: logBuffer.length ? Math.min(...logBuffer.map((entry) => entry.ts)) : null,
          retainedThrough: logBuffer.length ? Math.max(...logBuffer.map((entry) => entry.lastTs || entry.ts)) : null,
          loss: { ...s1pLogLoss }, limits: { entries: LOG_BUFFER_MAX, bytes: S1P_LOG_MAX_BYTES },
          redaction: "credentials, bodies, DOM and URL queries omitted; truncated fields marked" },
        contexts, state: Object.fromEntries(Object.entries(state).map(([key, value]) =>
          [key, key === "sharedLockHistory" && Array.isArray(value) ? value.map(s1pSanitizeLogValue) : s1pSanitizeLogValue(value)])),
        operations: s1pGetDiagnosticOperationSummaries(
          logBuffer,
          Array.isArray(state.sharedLockHistory) ? state.sharedLockHistory : []
        ),
        events: logBuffer.map((entry) => ({ ...entry })),
      };
    };

    const s1pInitializeDiagnostics = () => {
      if (s1pDiagnosticsInitialized) return;
      s1pDiagnosticsInitialized = true;
      if (!s1pLogRestored) restoreLogBufferFromSession();
      s1pRecordDiagnosticEvent("runtime.started", { module: "initialization", message: "页面诊断采集已启动",
        details: { scriptVersion: SCRIPT_VERSION, essentialCollection: true } });
      const recordRuntimeUnload = (phase, options = {}) => {
        // bfcache 会原样恢复这个文档，它的执行锁仍可能被续租，不能提前压缩。
        const isDepartedPageHide =
          phase === "pagehide" && options.persisted !== true;
        let locksBefore = [];
        try {
          locksBefore = s1pReadSyncLockEvidence();
        } catch (error) {
          s1pLogLoss.collectionFailures += 1;
          s1pRecordDiagnosticEvent("runtime.lifecycle_snapshot_failed", {
            module: "initialization",
            level: "error",
            status: "failure",
            reason: "lock_snapshot_read_failed",
            message: "页面离开时读取同步锁快照失败",
            details: { phase, error },
          });
        }
        const ownedGlobalLocks = locksBefore.filter((item) =>
          item.key === GLOBAL_SYNC_LOCK_KEY && item.owner === BACKGROUND_SYNC_OWNER_ID
        );
        // 压缩只针对已进入事务的锁；事务前临时锁走下面的取消路径，因此可以先
        // 压缩再记录离场回执，让回执里的 disposition 与实际锁记录一致。
        let departedRetention = { status: "skipped", reason: "not_departing", count: 0 };
        if (isDepartedPageHide) {
          try {
            departedRetention = s1pRetainDepartedSyncLocksUntil();
          } catch (error) {
            s1pLogLoss.persistenceFailures += 1;
            departedRetention = {
              status: "failure",
              reason: "departed_lock_retention_threw",
              count: 0,
              error,
            };
          }
        }
        let hasProvisionalOwner = false;
        for (const lock of ownedGlobalLocks) {
          const relatedOperation = [...s1pSyncOperations.values()].find(
            (operation) => operation?.executionId === lock.executionId
          );
          const provisional =
            lock.stage === "acquiring" ||
            (relatedOperation?.active === true &&
              relatedOperation.transactionStarted !== true &&
              lock.stage === "transaction_start");
          const retainShortened = Boolean(
            Number(GM_getValue(GLOBAL_SYNC_LOCK_KEY, null)?.retainUntil) || 0
          );
          hasProvisionalOwner ||= provisional;
          s1pRecordLockEvidence(`lock.owner_${phase}`, lock, {
            message: provisional
              ? "持有者页面离开，事务尚未开始，将取消临时锁获取"
              : retainShortened
                ? "持有者页面离开，已进入事务的执行锁保留窗口已压缩至在途请求时长"
                : "持有者页面离开，已进入事务的执行锁保留至收敛或 TTL",
            reason: provisional
              ? "lifecycle_unload_before_transaction"
              : retainShortened
                ? "lifecycle_unload_retain_window_shortened"
                : "lifecycle_unload_running_lock_retained",
            receipt: true,
            repeatKey: `owner_lifecycle:${lock.executionId}:${lock.stage}`,
            details: {
              unloadDisposition: provisional
                ? "cancel_before_transaction"
                : retainShortened
                  ? "retain_running_lock_shortened"
                  : "retain_running_lock",
            },
          });
        }
        const lifecycleResult = s1pSetSyncPageLifecycleUnloading(
          true,
          `runtime_${phase}`
        );
        let locksAfter = [];
        try {
          locksAfter = s1pReadSyncLockEvidence();
        } catch (error) {
          s1pLogLoss.collectionFailures += 1;
          s1pRecordDiagnosticEvent("runtime.lifecycle_snapshot_failed", {
            module: "initialization",
            level: "error",
            status: "failure",
            reason: "lock_snapshot_read_failed_after_fence",
            message: "页面离开后读取同步锁快照失败",
            details: { phase, error },
          });
        }
        s1pRecordDiagnosticEvent(`runtime.${phase}`, {
          message: hasProvisionalOwner
            ? "页面离开，临时锁获取已进入取消流程"
            : departedRetention.count > 0
              ? "页面离开，未结束的执行锁保留窗口已压缩至在途请求时长"
              : "页面离开，未结束的执行锁保留至收敛或 TTL",
          details: {
            locksBefore,
            locksAfter,
            lifecycleResult,
            departedRetention,
            lifecycleUnloading: true,
          },
        });
        try {
          s1pFlushSyncTrace();
        } catch (_) {
          s1pLogLoss.persistenceFailures += 1;
        }
        try {
          persistLogBuffer();
        } catch (_) {
          s1pLogLoss.persistenceFailures += 1;
        }
      };
      window.addEventListener("pagehide", (event) =>
        recordRuntimeUnload("pagehide", { persisted: event?.persisted === true })
      );
      window.addEventListener("beforeunload", () => recordRuntimeUnload("beforeunload"));
      window.addEventListener("pageshow", () => {
        s1pSetSyncPageLifecycleUnloading(false, "runtime_pageshow");
      });
      window.addEventListener("error", (event) => {
        s1pRecordDiagnosticEvent("runtime.error", { level: "error", status: "failure", message: "页面未捕获异常",
          details: { error: event.error || event.message, filename: event.filename, line: event.lineno } });
      });
      window.addEventListener("unhandledrejection", (event) => {
        s1pRecordDiagnosticEvent("runtime.unhandled_rejection", { level: "error", status: "failure",
          message: "页面未处理的 Promise 异常", details: { error: event.reason } });
      });
    };

    const s1pMergeDiagnosticExports = (bundles) => {
      if (!Array.isArray(bundles) || bundles.length < 1 || bundles.length > 8) throw new Error("请选择 1–8 份诊断");
      const events = new Map();
      const sources = [];
      for (const bundle of bundles) {
        if (bundle?.schemaVersion !== 1 || !Array.isArray(bundle.events) || bundle.events.length > LOG_BUFFER_MAX) throw new Error("不支持的诊断格式或记录数量");
        sources.push(s1pSanitizeLogValue({ scriptVersion: bundle.scriptVersion, exportedAt: bundle.exportedAt,
          coverage: bundle.coverage, environment: bundle.environment }));
        for (const raw of bundle.events) {
          const entry = normalizeRestoredLogEntry(raw);
          if (!entry) continue;
          const key = `${entry.context?.contextId || bundle.exportedAt}:${entry.id}:${entry.ts}`;
          const previous = events.get(key);
          if (!previous || (entry.repeatCount || 1) >= (previous.repeatCount || 1)) events.set(key, entry);
        }
      }
      const merged = [...events.values()].sort((a, b) => a.ts - b.ts);
      const sharedLockHistory = [];
      const sharedReceiptKeys = new Set();
      for (const bundle of bundles) {
        const history = Array.isArray(bundle.state?.sharedLockHistory)
          ? bundle.state.sharedLockHistory.slice(-256)
          : [];
        for (const rawReceipt of history) {
          const receipt = s1pNormalizeSharedLockReceiptRecord(rawReceipt);
          if (!receipt) continue;
          const identity = s1pGetSharedLockReceiptIdentity(receipt);
          if (identity && sharedReceiptKeys.has(identity)) continue;
          if (identity) sharedReceiptKeys.add(identity);
          sharedLockHistory.push(receipt);
        }
      }
      sharedLockHistory.sort((a, b) => Number(a.at) - Number(b.at));
      sharedLockHistory.splice(0, Math.max(0, sharedLockHistory.length - 256));
      return { schemaVersion: 1, kind: "merged_diagnostics", exportedAt: new Date().toISOString(), sources,
        operations: s1pGetDiagnosticOperationSummaries(merged, sharedLockHistory), events: merged,
        sharedLockHistory,
        coverage: { scope: "selected_exports", ordering: "Wall clock order. Compare executionId and context for causality. Device clocks can differ." } };
    };

    const s1pDownloadDiagnosticExport = (bundle) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `S1Plus-diagnostics-${Date.now()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const formatLogEntryForCopy = (entry) => {
      if (entry.event) {
        return `[${new Date(entry.ts).toISOString()}] [${entry.level.toUpperCase()}] ${entry.message}\n${JSON.stringify(entry)}`;
      }
      let message = String(entry.message || "");
      message = message.replace(/\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s*\|\s*/, "");
      const d = new Date(entry.ts);
      const pad = (n) => String(n).padStart(2, "0");
      const ts = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
      return "[" + ts + "] [" + String(entry.level || "").toUpperCase() + "] " + message;
    };

    const enrichS1pLogMessageWithRuntimeContext = (message) => {
      const normalizedMessage = String(message || "");
      if (
        !/^S1 Plus(?:\s|:|$)/.test(normalizedMessage) ||
        normalizedMessage.includes("context=")
      ) {
        return normalizedMessage;
      }
      try {
        return `${normalizedMessage} [${getSyncRuntimeContextSummary()}]`;
      } catch (_) {
        return normalizedMessage;
      }
    };

    const pushLog = (entry) => {
      if (!logCollectorStarted && !entry.event) return;
      const safeEntry = s1pSanitizeLogValue(entry);
      if (safeEntry.repeatKey) {
        const repeated = [...logBuffer].reverse().find((item) =>
          item.repeatKey === safeEntry.repeatKey && item.module === safeEntry.module &&
          item.context?.contextId === safeEntry.context?.contextId &&
          item.operationId === safeEntry.operationId && item.event === safeEntry.event &&
          item.reason === safeEntry.reason && item.status === safeEntry.status &&
          safeEntry.ts >= item.ts && safeEntry.ts - item.ts < S1P_LOG_REPEAT_WINDOW_MS);
        if (repeated) {
          repeated.firstDetails ||= repeated.details;
          repeated.details = safeEntry.details;
          repeated.lastTs = safeEntry.ts;
          repeated.repeatCount = (repeated.repeatCount || 1) + 1;
          s1pLogEntrySizes.delete(repeated.id);
          s1pTrimLogBuffer();
          logDirty = true;
          scheduleLogRender();
          scheduleLogPersistence();
          return { entry: repeated, repeated: true };
        }
      }
      const stored = {
        id: nextLogEntryId++,
        ts: Date.now(),
        ...safeEntry,
        message: safeEntry.event ? safeEntry.message : enrichS1pLogMessageWithRuntimeContext(safeEntry?.message),
      };
      if (JSON.stringify(stored).includes("[TRUNCATED]")) s1pLogLoss.truncated += 1;
      logBuffer.push(stored);
      s1pTrimLogBuffer();
      logDirty = true;
      scheduleLogRender();
      scheduleLogPersistence();
      return { entry: stored, repeated: false };
    };

    const shouldRemovePersistedLogBuffer = () =>
      logBuffer.length === 0 &&
      nextLogEntryId === 1 &&
      expandedLogEntryIds.size === 0 &&
      logExpandAll !== true;

    const persistLogBuffer = () => {
      try {
        if (!window.sessionStorage) return;
        if (shouldRemovePersistedLogBuffer()) {
          window.sessionStorage.removeItem(LOG_SESSION_STORAGE_KEY);
          return;
        }
        const payload = {
          schemaVersion: 1,
          loss: s1pLogLoss,
          entries: logBuffer,
          nextId: nextLogEntryId,
          expandedIds: [...expandedLogEntryIds],
          expandAll: logExpandAll === true,
        };
        window.sessionStorage.setItem(LOG_SESSION_STORAGE_KEY, JSON.stringify(payload));
      } catch (_) {
        s1pLogLoss.persistenceFailures += 1;
      }
    };

    const s1pPersistLogs = () => {
      logPersistTimeoutId = null;
      persistLogBuffer();
    };
    const scheduleLogPersistence = () => {
      if (logPersistTimeoutId) return;
      logPersistTimeoutId = setTimeout(s1pPersistLogs, LOG_PERSIST_DEBOUNCE_MS);
      logPersistTimeoutId?.unref?.();
    };

    const normalizeRestoredLogEntryId = (value) => {
      const normalized = Number(value);
      return Number.isSafeInteger(normalized) && normalized > 0
        ? normalized
        : null;
    };

    const normalizeRestoredLogEntry = (entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return null;
      }
      const id = normalizeRestoredLogEntryId(entry.id);
      const ts = Number(entry.ts);
      const level = String(entry.level || "");
      if (
        id === null ||
        !Number.isFinite(ts) ||
        ts <= 0 ||
        !_consoleMethods.includes(level)
      ) {
        return null;
      }
      return {
        ...s1pSanitizeLogValue(entry.event ? entry : {}),
        id,
        ts,
        level,
        message: s1pSanitizeLogValue(String(entry.message ?? "")),
        args: [],
      };
    };

    const restoreLogBufferFromSession = () => {
      s1pLogRestored = true;
      try {
        if (!window.sessionStorage) return;
        const raw = window.sessionStorage.getItem(LOG_SESSION_STORAGE_KEY);
        if (!raw) return;
        const payload = JSON.parse(raw);
        if (!payload || !Array.isArray(payload.entries)) return;
        logBuffer = payload.entries
          .map((entry) => normalizeRestoredLogEntry(entry))
          .filter(Boolean)
          .slice(-LOG_BUFFER_MAX);
        s1pLogEntrySizes.clear();
        s1pFailedOperationIds.clear();
        for (const entry of logBuffer) {
          if (entry.status === "failure" || entry.level === "error") {
            if (entry.operationId) s1pFailedOperationIds.add(entry.operationId);
            if (entry.parentOperationId) s1pFailedOperationIds.add(entry.parentOperationId);
          }
        }
        while (s1pFailedOperationIds.size > 20) s1pFailedOperationIds.delete(s1pFailedOperationIds.values().next().value);
        if (payload.loss && typeof payload.loss === "object") {
          for (const key of Object.keys(s1pLogLoss)) s1pLogLoss[key] = Math.max(0, Number(payload.loss[key]) || 0);
        }
        s1pTrimLogBuffer();
        if (logBuffer.length === 0) {
          nextLogEntryId = 1;
          expandedLogEntryIds = new Set();
          logExpandAll = false;
          logDirty = true;
          return;
        }
        const maxRestoredId = logBuffer.reduce((max, entry) => Math.max(max, entry.id), 0);
        const restoredNextId = normalizeRestoredLogEntryId(payload.nextId);
        nextLogEntryId = Math.max(restoredNextId || 1, maxRestoredId + 1);
        const restoredEntryIds = new Set(logBuffer.map((entry) => entry.id));
        expandedLogEntryIds = Array.isArray(payload.expandedIds)
          ? new Set(
            payload.expandedIds
              .map((id) => normalizeRestoredLogEntryId(id))
              .filter((id) => id !== null && restoredEntryIds.has(id))
          )
          : new Set();
        logExpandAll = payload.expandAll === true;
        logDirty = true;
      } catch (_) {
        s1pLogLoss.collectionFailures += 1;
      }
    };

    const startLogCollector = () => {
      if (logCollectorStarted) return;
      if (!s1pLogRestored) restoreLogBufferFromSession();
      logCollectorStarted = true;
      if (!_originalConsoleCaptured) {
        _consoleMethods.forEach((method) => {
          _originalConsole[method] =
            typeof console[method] === "function"
              ? console[method]
              : () => {};
        });
        _originalConsoleCaptured = true;
      }
      _consoleMethods.forEach((method) => {
        const originalConsoleMethod = _originalConsole[method];
        const originalConsoleTarget = console;
        const wrapper = (...args) => {
          originalConsoleMethod.apply(originalConsoleTarget, args);
          if (!getS1pDiagnosticConsoleWrite() && _consoleWrappers[method] === wrapper && console[method] === wrapper) {
            try {
              pushLog({ level: method, message: formatLogArguments(s1pSanitizeLogValue(args)), args: [] });
            } catch (_) { s1pLogLoss.collectionFailures += 1; }
          }
        };
        _consoleWrappers[method] = wrapper;
        console[method] = wrapper;
      });
      _logOnError = (e) => {
        if (s1pDiagnosticsInitialized) return;
        pushLog({ level: "error", message: "[onerror] " + e.message + " at " + e.filename + ":" + e.lineno, args: [] });
      };
      window.addEventListener("error", _logOnError);
      _logOnUnhandledRejection = (e) => {
        if (s1pDiagnosticsInitialized) return;
        pushLog({ level: "error", message: "[unhandledrejection] " + formatLogArgument(e.reason), args: [] });
      };
      window.addEventListener("unhandledrejection", _logOnUnhandledRejection);
      _logOnBeforeUnload = () => {
        if (logPersistTimeoutId) {
          clearTimeout(logPersistTimeoutId);
          logPersistTimeoutId = null;
        }
        persistLogBuffer();
      };
      window.addEventListener("beforeunload", _logOnBeforeUnload);
    };

    const stopLogCollector = () => {
      if (!logCollectorStarted) return;
      if (logPersistTimeoutId) {
        clearTimeout(logPersistTimeoutId);
        logPersistTimeoutId = null;
      }
      persistLogBuffer();
      _consoleMethods.forEach((method) => {
        if (_consoleWrappers[method] && console[method] === _consoleWrappers[method]) {
          console[method] = _originalConsole[method];
        }
        _consoleWrappers[method] = null;
      });
      if (_logOnError) {
        window.removeEventListener("error", _logOnError);
        _logOnError = null;
      }
      if (_logOnUnhandledRejection) {
        window.removeEventListener("unhandledrejection", _logOnUnhandledRejection);
        _logOnUnhandledRejection = null;
      }
      if (_logOnBeforeUnload) {
        window.removeEventListener("beforeunload", _logOnBeforeUnload);
        _logOnBeforeUnload = null;
      }
      logCollectorStarted = false;
      _originalConsoleCaptured = false;
    };

    /*__S1P_TEST_HOOK_0__*/

    const isDebugConsolePanelVisible = () => {
      const panel = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
      return !!panel && !panel.classList.contains("s1p-hidden");
    };

    const scheduleLogRender = () => {
      if (!isDebugConsolePanelVisible()) return;
      if (logPanelRafId) return;
      logPanelRafId = requestAnimationFrame(() => {
        logPanelRafId = null;
        renderLogPanel();
      });
    };

    const isDebugConsoleLogEntryExpanded = (entry) => {
      if (logExpandAll) {
        return true;
      }
      return expandedLogEntryIds.has(entry?.id);
    };

    const getDebugConsoleLogMessageForDisplay = (entry, expanded) => {
      let message = entry.event
        ? `[${entry.module}] ${entry.message}${entry.repeatCount > 1 ? `（重复 ${entry.repeatCount} 次，跨度 ${Math.round((entry.lastTs - entry.ts) / 1000)} 秒）` : ""}${expanded ? "\n" + JSON.stringify(entry, null, 2) : ""}`
        : String(entry?.message || "");
      message = message.replace(/\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s*\|\s*/, "");
      if (expanded || message.length <= LOG_COLLAPSED_MESSAGE_MAX_LENGTH) {
        return message;
      }
      return `${message.slice(0, LOG_COLLAPSED_MESSAGE_MAX_LENGTH).trimEnd()} ...`;
    };

    const updateDebugConsoleExpandAllButton = (panel = null) => {
      const targetPanel = panel || document.getElementById(DEBUG_CONSOLE_PANEL_ID);
      const button = targetPanel?.querySelector(
        '[data-s1p-debug-action="toggle-expand-logs"]'
      );
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }
      button.textContent = logExpandAll ? "收起全部" : "展开全部";
      button.title = logExpandAll ? "收起所有长日志" : "展开所有长日志";
    };

    const buildLogLineDOM = (entry) => {
      const line = document.createElement("div");
      line.className = "s1p-debug-console-log-line";
      line.classList.toggle("s1p-structured-log", Boolean(entry.event));
      const fullMessage = String(entry.message || "");
      const isExpandable = Boolean(entry.event) || fullMessage.length > LOG_COLLAPSED_MESSAGE_MAX_LENGTH;
      const isExpanded = isExpandable && isDebugConsoleLogEntryExpanded(entry);
      line.classList.toggle("is-expanded", isExpanded);

      const ts = document.createElement("span");
      ts.className = "s1p-debug-console-log-ts";
      ts.textContent = new Date(entry.ts).toLocaleTimeString("zh-CN", { hour12: false });

      const level = document.createElement("span");
      level.className = "s1p-debug-console-log-level";
      level.dataset.level = entry.level;
      level.textContent = entry.level.toUpperCase();

      const msg = document.createElement("span");
      msg.className = "s1p-debug-console-log-msg";
      msg.classList.toggle("is-collapsed", isExpandable && !isExpanded);
      msg.textContent = getDebugConsoleLogMessageForDisplay(entry, isExpanded);

      const expandBtn = createS1pDebugButton({
        label: isExpanded ? "收起" : "展开",
        kind: "utility",
        sizeClassName: "s1p-btn-sm s1p-debug-console-expand-line",
      });
      expandBtn.title = isExpanded ? "收起这一条日志" : "展开这一条日志";
      if (!isExpandable) {
        expandBtn.setAttribute("aria-hidden", "true");
        expandBtn.tabIndex = -1;
      }
      expandBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!isExpandable) {
          return;
        }
        if (expandedLogEntryIds.has(entry.id)) {
          expandedLogEntryIds.delete(entry.id);
        } else {
          expandedLogEntryIds.add(entry.id);
        }
        logDirty = true;
        scheduleLogPersistence();
        renderLogPanel();
      });

      const copyBtn = createS1pDebugButton({
        label: "复制",
        kind: "utility",
        sizeClassName: "s1p-btn-sm s1p-debug-console-copy-line",
      });
      copyBtn.title = "复制这一条日志";
      copyBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        copyDebugConsoleText(formatLogEntryForCopy(entry));
        showDebugConsoleButtonFeedback(copyBtn, "已复制");
      });

      line.append(ts, level, msg, expandBtn, copyBtn);
      return line;
    };

    const applyLogFilters = (logs) => {
      return logs.filter((entry) => {
        if (!logFilters[entry.level]) return false;
        if (s1pLogModuleFilter && entry.module !== s1pLogModuleFilter) return false;
        if (s1pLogOperationFilter && entry.operationId !== s1pLogOperationFilter && entry.parentOperationId !== s1pLogOperationFilter) return false;
        if (logSearchKeyword && !JSON.stringify(entry).toLowerCase().includes(logSearchKeyword.toLowerCase())) return false;
        return true;
      });
    };

    const copyDebugConsoleText = (text) => {
      const normalizedText = String(text || "");
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        navigator.clipboard.writeText(normalizedText).catch(() => {
          fallbackCopyDebugConsoleText(normalizedText);
        });
        return;
      }
      fallbackCopyDebugConsoleText(normalizedText);
    };

    const fallbackCopyDebugConsoleText = (text) => {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.cssText = "position:fixed;left:-9999px;top:-9999px;";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
      } catch (error) {
      } finally {
        textarea.remove();
      }
    };

    const showDebugConsoleButtonFeedback = (button, feedbackLabel, durationMs = 1100) => {
      if (!(button instanceof HTMLButtonElement)) return;
      if (!button.dataset.s1pDebugOriginalLabel) {
        button.dataset.s1pDebugOriginalLabel = button.textContent || "";
      }
      if (button.__s1pDebugFeedbackTimer) {
        clearTimeout(button.__s1pDebugFeedbackTimer);
      }
      button.textContent = feedbackLabel;
      button.classList.add("s1p-debug-console-feedback");
      button.__s1pDebugFeedbackTimer = setTimeout(() => {
        button.textContent = button.dataset.s1pDebugOriginalLabel || "";
        button.classList.remove("s1p-debug-console-feedback");
        button.__s1pDebugFeedbackTimer = null;
      }, durationMs);
    };

    const clampDebugConsolePanelSize = (value, min, max) => {
      return Math.min(Math.max(value, min), Math.max(min, max));
    };

    const normalizeDebugConsolePanelSize = (rawSize) => {
      if (!rawSize || typeof rawSize !== "object") return null;
      const width = Number(rawSize.width);
      const height = Number(rawSize.height);
      if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
      if (width <= 0 || height <= 0) return null;
      return { width, height };
    };

    const getSavedDebugConsolePanelSize = () => {
      try {
        return normalizeDebugConsolePanelSize(
          GM_getValue(DEBUG_CONSOLE_SIZE_KEY, null)
        );
      } catch (error) {
        return null;
      }
    };

    const saveDebugConsolePanelSize = (panel) => {
      if (!(panel instanceof HTMLElement)) return;
      const rect = panel.getBoundingClientRect();
      const size = normalizeDebugConsolePanelSize({
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
      if (!size) return;
      try {
        GM_setValue(DEBUG_CONSOLE_SIZE_KEY, size);
      } catch (error) {}
    };

    const setDebugConsolePanelSize = (panel, width, height) => {
      const maxWidth = getS1pLayoutViewportWidth() - 24;
      const maxHeight = getS1pLayoutViewportHeight() - 36;
      if (Number.isFinite(width)) {
        panel.style.width =
          clampDebugConsolePanelSize(width, DEBUG_CONSOLE_MIN_WIDTH, maxWidth) + "px";
      }
      if (Number.isFinite(height)) {
        panel.style.height =
          clampDebugConsolePanelSize(height, DEBUG_CONSOLE_MIN_HEIGHT, maxHeight) + "px";
      }
    };

    const applySavedDebugConsolePanelSize = (panel) => {
      const savedSize = getSavedDebugConsolePanelSize();
      if (!savedSize) return;
      setDebugConsolePanelSize(panel, savedSize.width, savedSize.height);
    };

    const attachDebugConsoleResizeHandles = (panel) => {
      if (!panel || panel.__s1pDebugConsoleResizeHandlesAttached) return;
      panel.__s1pDebugConsoleResizeHandlesAttached = true;

      ["top-left", "left", "top"].forEach((edge) => {
        const handle = document.createElement("div");
        handle.className = "s1p-debug-console-resize-handle";
        handle.dataset.edge = edge;
        if (edge === "top-left") {
          setSanitizedIconHtml(handle, SVG_ICON_RESIZE_DIAGONAL);
        }
        handle.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();

          const startX = event.clientX;
          const startY = event.clientY;
          const startRect = panel.getBoundingClientRect();
          const previousBodyCursor = document.body.style.cursor;
          document.body.style.cursor = window.getComputedStyle(handle).cursor;
          panel.classList.add("s1p-debug-console-resizing");
          handle.setPointerCapture?.(event.pointerId);

          const onPointerMove = (moveEvent) => {
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            const nextWidth = edge.includes("left")
              ? startRect.width - dx
              : startRect.width;
            const nextHeight = edge.includes("top")
              ? startRect.height - dy
              : startRect.height;
            setDebugConsolePanelSize(panel, nextWidth, nextHeight);
          };

          const stopResize = () => {
            panel.classList.remove("s1p-debug-console-resizing");
            document.body.style.cursor = previousBodyCursor;
            document.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("pointerup", stopResize);
            document.removeEventListener("pointercancel", stopResize);
            handle.releasePointerCapture?.(event.pointerId);
            saveDebugConsolePanelSize(panel);
          };

          document.addEventListener("pointermove", onPointerMove);
          document.addEventListener("pointerup", stopResize);
          document.addEventListener("pointercancel", stopResize);
        });
        panel.appendChild(handle);
      });
    };

    const updateLogLevelFilterControls = (container) => {
      if (!container) return;
      container.querySelectorAll(".s1p-debug-console-level-btn").forEach((button) => {
        const level = button.dataset.s1pLogLevel;
        const isActive = logFilters[level] === true;
        button.classList.toggle("is-active", isActive);
        button.setAttribute("aria-pressed", isActive ? "true" : "false");
      });
    };

    const renderLogPanel = () => {
      if (!logDirty) return;
      const panel = document.getElementById(DEBUG_CONSOLE_PANEL_ID);
      if (!panel) return;
      if (!isDebugConsolePanelVisible()) return;
      logDirty = false;

      const logArea = panel.querySelector(".s1p-debug-console-log-area");
      const statusBar = panel.querySelector("[data-s1p-log-status]");
      if (!logArea || !statusBar) return;

      const filtered = applyLogFilters(logBuffer);
      const moduleSelect = panel.querySelector("[data-s1p-log-module]");
      const operationSelect = panel.querySelector("[data-s1p-log-operation]");
      const updateSelect = (select, values, selected, label) => {
        if (!select) return;
        const signature = JSON.stringify(values);
        if (select.dataset.s1pOptions === signature) return;
        select.dataset.s1pOptions = signature;
        select.replaceChildren();
        for (const [value, text] of [["", label], ...values]) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = text;
          select.appendChild(option);
        }
        select.value = selected;
      };
      updateSelect(moduleSelect, [...new Set(logBuffer.map((entry) => entry.module).filter(Boolean))].sort().map((value) => [value, value]), s1pLogModuleFilter, "全部模块");
      const operations = s1pGetDiagnosticOperationSummaries();
      updateSelect(operationSelect, operations.slice(-80).reverse().map((item) => [item.operationId, `${new Date(item.startedAt).toLocaleTimeString()} · ${item.message}`]), s1pLogOperationFilter, "全部操作");
      const summary = panel.querySelector("[data-s1p-log-summary]");
      const latestOperation = s1pLogOperationFilter ? operations.find((item) => item.operationId === s1pLogOperationFilter)
        : operations.filter((item) => !s1pLogModuleFilter || item.module === s1pLogModuleFilter).at(-1);
      const statusLabel = { queued: "等待中", requested: "已请求", awaiting_confirmation: "等待确认", settled: "已结束", retrying: "等待重试", cancelled: "已取消" }[latestOperation?.status];
      const terminalParts = [];
      if (latestOperation?.lockTerminalEvent) {
        terminalParts.push(
          `锁终态=${getSyncTracePhaseLabel(latestOperation.lockTerminalEvent.replace(/^sync\./, ""))}${latestOperation.lockTerminalReason ? `（${getSyncTraceReasonValueLabel(latestOperation.lockTerminalReason)}）` : ""}`
        );
      }
      if (
        latestOperation?.terminalEvidence ===
        "ttl_expiry_observed_without_owner_release_receipt"
      ) {
        terminalParts.push("仅观察到 TTL 过期，缺少持有者释放回执");
      }
      if (latestOperation?.transactionTerminalEvent) {
        terminalParts.push(
          `事务终态=${getSyncTracePhaseLabel(latestOperation.transactionTerminalEvent.replace(/^sync\./, ""))}${latestOperation.transactionTerminalReason ? `（${getSyncTraceReasonValueLabel(latestOperation.transactionTerminalReason)}）` : ""}`
        );
      }
      if (latestOperation?.cleanupTerminalEvent) {
        terminalParts.push(
          `收尾终态=${getSyncTracePhaseLabel(latestOperation.cleanupTerminalEvent.replace(/^sync\./, ""))}${latestOperation.cleanupTerminalReason ? `（${getSyncTraceReasonValueLabel(latestOperation.cleanupTerminalReason)}）` : ""}`
        );
      }
      if (!terminalParts.length && latestOperation?.terminalEvent) {
        terminalParts.push(
          `终态=${getSyncTracePhaseLabel(latestOperation.terminalEvent.replace(/^sync\./, ""))}${latestOperation.terminalReason ? `（${getSyncTraceReasonValueLabel(latestOperation.terminalReason)}）` : ""}`
        );
      }
      const terminalSummary = terminalParts.join(" · ");
      if (summary) summary.textContent = latestOperation
        ? `${latestOperation.message} · ${statusLabel || getSyncTraceStatusLabel(latestOperation.status) || latestOperation.status}${terminalSummary ? ` · ${terminalSummary}` : ""} · 已记录 ${Math.round(latestOperation.elapsedMs / 1000)} 秒`
        : "关键事件自动保留；打开面板时额外采集控制台输出。";
      const renderLogs = filtered.slice(-LOG_RENDER_MAX);
      const wasAtBottom = logArea.scrollTop + logArea.clientHeight >= logArea.scrollHeight - 10;

      logArea.innerHTML = "";
      const frag = document.createDocumentFragment();
      renderLogs.forEach((entry) => frag.appendChild(buildLogLineDOM(entry)));
      logArea.appendChild(frag);

      if (logAutoScroll || wasAtBottom) {
        logArea.scrollTop = logArea.scrollHeight;
      }

      statusBar.textContent =
        "共 " +
        logBuffer.length +
        " 条（匹配 " +
        filtered.length +
        " 条，渲染 " +
        renderLogs.length +
        " 条）" + (s1pLogLoss.evicted ? ` · 已淘汰 ${s1pLogLoss.evicted} 条` : "") +
        (s1pLogLoss.persistenceFailures ? " · 本地保存失败，导出包含当前内存记录" : "");
      updateDebugConsoleExpandAllButton(panel);
    };

    const UI_COMPONENT_CATEGORIES = Array.isArray(
      S1P_UI_SHOWCASE_DATA.categories
    )
      ? S1P_UI_SHOWCASE_DATA.categories
      : [];

    const getUiShowcaseActionHtml = (key) =>
      typeof S1P_UI_SHOWCASE_DATA.actionBodies?.[key] === "string"
        ? S1P_UI_SHOWCASE_DATA.actionBodies[key]
        : "";

    const createUiShowcaseSyncPreviewHtml = () =>
      typeof S1P_UI_SHOWCASE_DATA.syncPreviewHtml === "string"
        ? S1P_UI_SHOWCASE_DATA.syncPreviewHtml
        : "";

    const createUiShowcaseReadingProgressHtml = () =>
      typeof S1P_UI_SHOWCASE_DATA.readingProgressHtml === "string"
        ? S1P_UI_SHOWCASE_DATA.readingProgressHtml
        : "";

    const switchUIComponentCategory = (panel, categoryKey) => {
      panel.querySelectorAll(".s1p-ui-showcase-cat-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.s1pUiCat === categoryKey);
      });
      panel.querySelectorAll(".s1p-ui-showcase-section").forEach((section) => {
        section.classList.toggle(
          "is-active",
          section.dataset.s1pUiSection === categoryKey
        );
        section.classList.toggle(
          "s1p-hidden",
          section.dataset.s1pUiSection !== categoryKey
        );
      });
    };

    const UI_SHOWCASE_PREVIEW_BACKDROP_ID =
      "s1p-ui-showcase-preview-backdrop";
    let uiShowcasePreviewBackdropCleanupTimer = 0;

    const removeUiShowcasePreviewBackdrop = () => {
      if (uiShowcasePreviewBackdropCleanupTimer) {
        window.clearTimeout(uiShowcasePreviewBackdropCleanupTimer);
        uiShowcasePreviewBackdropCleanupTimer = 0;
      }
      document
        .querySelectorAll("#" + UI_SHOWCASE_PREVIEW_BACKDROP_ID)
        .forEach((node) => node.remove());
    };

    const hasActiveUiShowcasePreviewLayer = () =>
      Boolean(
        document.querySelector(".s1p-confirm-modal") ||
          document.querySelector(".s1p-token-config-modal") ||
          document.querySelector(".s1p-image-viewer.is-visible")
      );

    const scheduleUiShowcasePreviewBackdropCleanup = () => {
      if (uiShowcasePreviewBackdropCleanupTimer) {
        window.clearTimeout(uiShowcasePreviewBackdropCleanupTimer);
      }
      uiShowcasePreviewBackdropCleanupTimer = window.setTimeout(() => {
        uiShowcasePreviewBackdropCleanupTimer = 0;
        if (!hasActiveUiShowcasePreviewLayer()) {
          removeUiShowcasePreviewBackdrop();
        } else {
          scheduleUiShowcasePreviewBackdropCleanup();
        }
      }, 300);
    };

    const ensureUiShowcasePreviewBackdrop = () => {
      removeUiShowcasePreviewBackdrop();
      const backdrop = document.createElement("div");
      backdrop.id = UI_SHOWCASE_PREVIEW_BACKDROP_ID;
      backdrop.setAttribute("aria-hidden", "true");
      backdrop.innerHTML = S1P_UI_SHOWCASE_DATA.previewBackdropHtml || "";
      document.body.appendChild(backdrop);
      scheduleUiShowcasePreviewBackdropCleanup();
    };

    const dismissUiShowcasePreviewLayers = () => {
      removeUiShowcasePreviewBackdrop();

      document.querySelectorAll(".s1p-confirm-modal").forEach((modal) => {
        modal.remove();
      });

      document
        .querySelectorAll(".s1p-token-config-modal")
        .forEach((tokenConfigModal) => {
          tokenConfigModal.remove();
        });

      document.querySelectorAll(".s1p-date-picker").forEach((picker) => {
        picker.remove();
      });

      document.querySelectorAll(".s1p-image-viewer").forEach((viewer) => {
        viewer.classList.remove(
          "is-visible",
          "is-overlay-open",
          "is-panel-open",
          S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS
        );
        viewer.setAttribute("aria-hidden", "true");
      });

      getS1pImageViewer().closeImmediately();
    };

    const getSectionRendererByKey = (key) => () => {
      const html = S1P_UI_SHOWCASE_DATA.sections?.[key];
      return typeof html === "string" ? html : "";
    };

    const createDebugUIComponentsTabContent = () => {
      const panel = document.createElement("div");
      panel.className = "s1p-debug-tab-pane s1p-hidden s1p-ui-showcase-panel";
      panel.dataset.s1pDebugTabPane = "ui-components";

      const style = document.createElement("style");
      style.textContent =
        typeof S1P_UI_SHOWCASE_DATA.css === "string"
          ? S1P_UI_SHOWCASE_DATA.css
          : "";
      panel.appendChild(style);

      const layout = document.createElement("div");
      layout.className = "s1p-ui-showcase-layout s1p-debug-section";

      const sidebar = document.createElement("div");
      sidebar.className = "s1p-ui-showcase-sidebar";
      sidebar.innerHTML = UI_COMPONENT_CATEGORIES.map(
        (cat, idx) =>
          `<button class="s1p-ui-showcase-cat-btn${idx === 0 ? " active" : ""}" type="button" data-s1p-ui-cat="${cat.key}">${cat.label}</button>`
      ).join("");
      sidebar.addEventListener("click", (e) => {
        const btn = e.target.closest(".s1p-ui-showcase-cat-btn");
        if (!btn) return;
        switchUIComponentCategory(panel, btn.dataset.s1pUiCat);
      });
      layout.appendChild(sidebar);

      const divider = document.createElement("div");
      divider.className = "s1p-ui-showcase-divider";
      layout.appendChild(divider);

      const content = document.createElement("div");
      content.className = "s1p-ui-showcase-content";
      content.addEventListener("input", (e) => {
        const target = e.target;
        if (
          !target ||
          !target.classList ||
          !target.classList.contains("s1p-range-input")
        ) {
          return;
        }
        syncS1pRangeInputProgress(target);
        const rangeValue = target
          .closest(".s1p-range-control")
          ?.querySelector(".s1p-range-value");
        if (rangeValue) {
          rangeValue.textContent = `${target.value}%`;
        }
      });
      content.addEventListener("click", (e) => {
        const target = e.target.closest("[data-s1p-ui-action]");
        if (!target) return;
        const action = target.dataset.s1pUiAction;
        if (String(action || "").startsWith("open-") && action !== "open-datepicker") {
          dismissUiShowcasePreviewLayers();
          ensureUiShowcasePreviewBackdrop();
        }
        if (action === "toast-neutral") {
          if (typeof showMessage === "function") showMessage("这是一条中性提示");
        } else if (action === "toast-success") {
          if (typeof showMessage === "function") showMessage("操作成功", true);
        } else if (action === "toast-error") {
          if (typeof showMessage === "function") showMessage("操作失败", false);
        } else if (action === "open-confirm-modal") {
          if (typeof createConfirmationModal === "function") {
            createConfirmationModal("确认模态框", "这里是模态框的内容描述", () => {
              if (typeof showMessage === "function") {
                showMessage("已确认", true);
              }
            }, "确认");
          }
        } else if (action === "open-input-modal") {
          if (typeof createInputModal === "function") {
            createInputModal("输入框标题", "请输入内容", "", (val) => {
              if (typeof showMessage === "function") showMessage("输入值：" + (val || "（空）"));
            }, "确定", "请输入内容");
          }
        } else if (action === "open-advanced-confirm") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "高级确认弹窗",
              getUiShowcaseActionHtml("advancedConfirm"),
              [
                { text: "取消", className: "s1p-btn s1p-danger", action: () => {} },
                { text: "确认", className: "s1p-btn", action: () => { if (typeof showMessage === "function") showMessage("已确认", true); } },
              ],
              { allowBodyHtml: true }
            );
          }
        } else if (action === "open-version-welcome-popup") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              `S1 Plus v${SCRIPT_VERSION} 更新亮点`,
              getUiShowcaseActionHtml("welcome"),
              [{ text: "我明白了", className: "s1p-confirm", action: () => {} }],
              {
                modalClassName: "s1p-welcome-modal",
                allowBodyHtml: true,
              }
            );
          }
        } else if (action === "open-nux-recommend-popup") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "S1 Plus 体验升级推荐",
              getUiShowcaseActionHtml("nuxRecommend"),
              [
                { text: "不再提示", className: "s1p-cancel", action: () => {} },
                { text: "前往安装", className: "s1p-confirm", action: () => {} },
              ],
              {
                modalClassName: "s1p-nux-recommend-modal",
                allowBodyHtml: true,
              }
            );
          }
        } else if (action === "open-sync-choice-modal") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "手动同步选择",
              createUiShowcaseSyncPreviewHtml(),
              [
                { text: "从云端拉取", className: "s1p-confirm", action: () => {} },
                { text: "推送本地数据", className: "s1p-confirm", action: () => {} },
                { text: "取消", className: "s1p-cancel", action: () => {} },
              ],
              {
                modalClassName: "s1p-sync-modal",
                contentSize: "expanded",
                allowBodyHtml: true,
              }
            );
          }
        } else if (action === "open-sync-conflict-modal") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "检测到同步冲突",
              getUiShowcaseActionHtml("syncConflict"),
              [
                { text: "稍后处理", className: "s1p-cancel", action: () => {} },
                { text: "发起全局同步", className: "s1p-confirm", action: () => {} },
              ],
              { allowBodyHtml: true }
            );
          }
        } else if (action === "open-token-expiry-modal") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "Sync Token 即将过期",
              getUiShowcaseActionHtml("tokenExpiry"),
              [
                { text: "知道了", className: "s1p-btn", action: () => {} },
                { text: "前往生成", className: "s1p-btn", action: () => {} },
                { text: "已更新", className: "s1p-confirm", action: () => {} },
              ],
              {
                modalClassName: "s1p-token-expiry-modal",
                allowBodyHtml: true,
              }
            );
          }
        } else if (action === "open-token-config-modal") {
          if (typeof openTokenExpiryConfigModal === "function") {
            openTokenExpiryConfigModal(() => {}, () => {});
          }
        } else if (action === "open-reading-progress-modal") {
          if (typeof createAdvancedConfirmationModal === "function") {
            createAdvancedConfirmationModal(
              "阅读记录详情",
              `<p>共 413 条阅读记录</p>${createUiShowcaseReadingProgressHtml()}`,
              [{ text: "关闭", className: "s1p-confirm", action: () => {} }],
              {
                modalClassName: "s1p-reading-progress-modal",
                allowBodyHtml: true,
              }
            );
          }
        } else if (action === "open-datepicker") {
          if (typeof createDatePicker === "function") {
            const dateInput = target
              .closest(".s1p-ui-showcase-variant")
              ?.querySelector("input[readonly]");
            if (dateInput) {
              createDatePicker(dateInput, new Date(), (selectedDate) => {
                dateInput.value = selectedDate.toISOString().slice(0, 10);
              });
            }
          }
        } else if (action === "open-image-viewer") {
          if (typeof openS1pImageViewer === "function") {
            openS1pImageViewer("https://picsum.photos/800/600");
          }
        } else if (action === "toggle-accordion-demo") {
          const arrow = target.querySelector(".s1p-ui-accordion-arrow");
          const body = target.parentElement.querySelector(".s1p-ui-accordion-body");
          if (arrow && body) {
            const isOpen = !body.classList.contains("s1p-hidden");
            body.classList.toggle("s1p-hidden", isOpen);
            arrow.style.transform = isOpen ? "" : "rotate(90deg)";
          }
        }
      });

      UI_COMPONENT_CATEGORIES.forEach((cat) => {
        const section = document.createElement("div");
        section.className = `s1p-ui-showcase-section${cat.key === "buttons" ? " is-active" : " s1p-hidden"}`;
        section.dataset.s1pUiSection = cat.key;
        const renderer = getSectionRendererByKey(cat.key);
        section.innerHTML = renderer();
        content.appendChild(section);
      });
      content.querySelectorAll(".s1p-range-input").forEach((input) => {
        syncS1pRangeInputProgress(input);
      });
      layout.appendChild(content);

      panel.appendChild(layout);
      return panel;
    };

    const createDebugConsoleLogTabContent = () => {
      const panel = document.createElement("div");
      panel.id = DEBUG_CONSOLE_PANEL_ID;
      panel.className = "s1p-debug-tab-pane s1p-hidden";
      panel.dataset.s1pDebugTabPane = "log";

      panel.appendChild(createDebugSyncDiagnosticsEmbed());

      const toolbar = document.createElement("div");
      toolbar.className = "s1p-debug-console-toolbar";

      const filterBar = document.createElement("div");
      filterBar.className = "s1p-debug-console-filter-bar";

      const levelButtons = document.createElement("div");
      levelButtons.className = "s1p-debug-console-level-buttons";
      _consoleMethods.forEach((method) => {
        const button = createS1pDebugButton({
          label: method.toUpperCase(),
          kind: "utility",
          sizeClassName: "s1p-debug-console-level-btn",
        });
        button.dataset.s1pLogLevel = method;
        button.setAttribute("aria-pressed", "true");
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          logFilters[method] = !logFilters[method];
          updateLogLevelFilterControls(levelButtons);
          logDirty = true;
          renderLogPanel();
        });
        levelButtons.appendChild(button);
      });
      updateLogLevelFilterControls(levelButtons);
      filterBar.appendChild(levelButtons);

      const searchInput = document.createElement("input");
      searchInput.type = "text";
      searchInput.className = "s1p-input";
      searchInput.placeholder = "搜索日志...";
      searchInput.value = logSearchKeyword;
      searchInput.addEventListener("input", () => {
        logSearchKeyword = searchInput.value.trim();
        logDirty = true;
        renderLogPanel();
      });
      filterBar.appendChild(searchInput);

      for (const [attribute, label, update] of [
        ["data-s1p-log-module", "筛选日志模块", (value) => { s1pLogModuleFilter = value; }],
        ["data-s1p-log-operation", "筛选操作", (value) => { s1pLogOperationFilter = value; }],
      ]) {
        const select = document.createElement("select");
        select.className = "s1p-input";
        select.setAttribute(attribute, "");
        select.setAttribute("aria-label", label);
        select.addEventListener("change", () => { update(select.value); logDirty = true; renderLogPanel(); });
        filterBar.appendChild(select);
      }

      const btnGroup = document.createElement("div");
      btnGroup.className = "s1p-debug-console-head-actions";
      btnGroup.appendChild(
        createS1pDebugButton({
          label: "复制全部",
          action: "copy-all",
          kind: "utility",
        })
      );
      btnGroup.appendChild(
        createS1pDebugButton({
          label: "复制日志",
          action: "copy-logs",
          kind: "utility",
        })
      );
      btnGroup.appendChild(
        createS1pDebugButton({
          label: "清空",
          action: "clear-logs",
          kind: "utility",
        })
      );
      btnGroup.appendChild(
        createS1pDebugButton({
          label: "展开全部",
          action: "toggle-expand-logs",
          kind: "utility",
        })
      );
      toolbar.appendChild(btnGroup);
      for (const [label, action] of [["导出诊断", "export-diagnostic-log"], ["合并诊断", "merge-diagnostic-logs"], ["详细诊断 10 分钟", "toggle-verbose-diagnostics"]]) {
        btnGroup.appendChild(createS1pDebugButton({ label, action, kind: "utility" }));
      }
      toolbar.appendChild(filterBar);
      panel.appendChild(toolbar);

      const summary = document.createElement("div");
      summary.className = "s1p-debug-panel-note";
      summary.setAttribute("data-s1p-log-summary", "");
      summary.setAttribute("aria-live", "polite");
      panel.appendChild(summary);

      const logArea = document.createElement("div");
      logArea.className = "s1p-debug-console-log-area s1p-debug-section";
      logArea.addEventListener("scroll", () => {
        logAutoScroll =
          logArea.scrollTop + logArea.clientHeight >= logArea.scrollHeight - 10;
      });
      panel.appendChild(logArea);

      const statusBar = document.createElement("div");
      statusBar.className = "s1p-debug-panel-note";
      statusBar.setAttribute("data-s1p-log-status", "");
      statusBar.textContent = "共 0 条";
      panel.appendChild(statusBar);

      updateDebugConsoleExpandAllButton(panel);
      return panel;
    };

    const setDebugDiagnosticsEmbedCollapsed = (embed, collapsed) => {
      if (!embed) return;
      const isCollapsed = collapsed === true;
      embed.classList.toggle("is-collapsed", isCollapsed);
      const head = embed.querySelector(".s1p-debug-diagnostics-embed-head");
      if (head) {
        head.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
      }
    };

    const createDebugSyncDiagnosticsEmbed = () => {
      const embed = document.createElement("section");
      embed.className = "s1p-debug-section s1p-debug-diagnostics-embed";
      embed.dataset.s1pDebugDiagnosticsEmbed = "1";

      const head = document.createElement("button");
      head.type = "button";
      head.className = "s1p-debug-diagnostics-embed-head";
      head.dataset.s1pDebugAction = "toggle-debug-diagnostics-embed";
      head.setAttribute("aria-expanded", "true");
      const title = document.createElement("span");
      title.className = "s1p-debug-diagnostics-embed-title";
      title.textContent = "同步状态快照";
      const meta = document.createElement("span");
      meta.className = "s1p-debug-diagnostics-embed-meta";
      meta.textContent = "最近一次同步状态，不是历史记录";
      const chevron = document.createElement("span");
      chevron.className = "s1p-debug-diagnostics-embed-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "▾";
      head.append(title, meta, chevron);
      embed.appendChild(head);

      const body = document.createElement("div");
      body.className = "s1p-debug-diagnostics-embed-body";

      const toolbar = document.createElement("div");
      toolbar.className = "s1p-debug-diagnostics-toolbar";
      toolbar.appendChild(
        createS1pDebugButton({
          label: "刷新",
          action: "refresh-diagnostics",
          kind: "utility",
        })
      );
      toolbar.appendChild(
        createS1pDebugButton({
          label: "复制快照",
          action: "copy-diagnostics",
          kind: "utility",
        })
      );
      toolbar.appendChild(
        createS1pDebugButton({
          label: "重置诊断",
          action: "request-reset-diagnostics",
          kind: "utility",
        })
      );
      body.appendChild(toolbar);

      const confirmRow = document.createElement("div");
      confirmRow.className = "s1p-debug-confirm-inline s1p-hidden";
      confirmRow.dataset.s1pDebugDiagnosticsConfirm = "reset";
      const confirmText = document.createElement("span");
      confirmText.textContent = "清空最近同步诊断记录，不影响实际同步数据。";
      const confirmActions = document.createElement("div");
      confirmActions.className = "s1p-debug-panel-actions";
      confirmActions.appendChild(
        createS1pDebugButton({
          label: "确认重置",
          action: "confirm-reset-diagnostics",
          kind: "utility",
        })
      );
      confirmActions.appendChild(
        createS1pDebugButton({
          label: "取消",
          action: "cancel-reset-diagnostics",
          kind: "utility",
        })
      );
      confirmRow.append(confirmText, confirmActions);
      body.appendChild(confirmRow);

      const diagnosticsPanel = document.createElement("div");
      diagnosticsPanel.id = DEBUG_SYNC_DIAGNOSTICS_PANEL_ID;
      diagnosticsPanel.className = "s1p-debug-diagnostics-panel";
      body.appendChild(diagnosticsPanel);

      embed.appendChild(body);
      setDebugDiagnosticsEmbedCollapsed(embed, true);
      return embed;
    };

    const setDebugDiagnosticsResetConfirmationVisible = (visible) => {
      const confirmRow = document.querySelector(
        "[data-s1p-debug-diagnostics-confirm='reset']"
      );
      if (confirmRow) {
        confirmRow.classList.toggle("s1p-hidden", visible !== true);
      }
    };

    const getFilteredLogCopyLines = () => {
      const filtered = applyLogFilters(logBuffer);
      return {
        count: filtered.length,
        lines: filtered.map((entry) => formatLogEntryForCopy(entry)),
      };
    };

    const buildDebugCombinedCopyText = () => {
      const { count, lines } = getFilteredLogCopyLines();
      return [
        `S1 Plus ${SCRIPT_VERSION} · 调试报告 · ${new Date().toISOString()}`,
        `采集损失：${JSON.stringify(s1pLogLoss)}`,
        "",
        "===== 同步状态快照 =====",
        buildSyncDiagnosticsSummary(),
        "",
        `===== 当前标签页筛选日志 · ${count} 条 =====`,
        ...(lines.length ? lines : ["（当前筛选下没有日志）"]),
      ].join("\n");
    };

    const handleDebugUnifiedPanelAction = (action, button) => {
      if (action.startsWith("switch-tab:")) {
        switchDebugUnifiedPanelTab(action.slice("switch-tab:".length));
        return;
      }
      if (action === "toggle-debug-diagnostics-embed") {
        const embed = button?.closest?.("[data-s1p-debug-diagnostics-embed]");
        if (embed) {
          const nextCollapsed = !embed.classList.contains("is-collapsed");
          setDebugDiagnosticsEmbedCollapsed(embed, nextCollapsed);
          if (!nextCollapsed) {
            updateSyncDiagnosticsPanel();
          }
        }
        return;
      }
      if (action === "clear-logs") {
        logBuffer = [];
        expandedLogEntryIds = new Set();
        logExpandAll = false;
        nextLogEntryId = 1;
        s1pLogEntrySizes.clear();
        s1pFailedOperationIds.clear();
        s1pLogLoss = { evicted: 0, truncated: 0, persistenceFailures: 0, collectionFailures: 0 };
        s1pLogOperationFilter = "";
        logDirty = true;
        try {
          if (window.sessionStorage) {
            window.sessionStorage.removeItem(LOG_SESSION_STORAGE_KEY);
          }
        } catch (_) {}
        renderLogPanel();
        showDebugConsoleButtonFeedback(button, "已清空");
        return;
      }
      if (action === "toggle-expand-logs") {
        logExpandAll = !logExpandAll;
        if (logExpandAll) {
          expandedLogEntryIds = new Set();
        }
        updateDebugConsoleExpandAllButton();
        logDirty = true;
        scheduleLogPersistence();
        renderLogPanel();
        return;
      }
      if (action === "copy-all") {
        copyDebugConsoleText(buildDebugCombinedCopyText());
        showDebugConsoleButtonFeedback(button, "已复制报告");
        return;
      }
      if (action === "copy-logs") {
        const { count, lines } = getFilteredLogCopyLines();
        const text = `S1 Plus ${SCRIPT_VERSION} · 当前标签页筛选日志 · ${new Date().toISOString()}\n采集损失：${JSON.stringify(s1pLogLoss)}\n` + lines.join("\n");
        copyDebugConsoleText(text);
        showDebugConsoleButtonFeedback(button, `已复制 ${count} 条`);
        return;
      }
      if (action === "export-diagnostic-log") {
        s1pDownloadDiagnosticExport(s1pBuildDiagnosticExport());
        showDebugConsoleButtonFeedback(button, "已导出");
        return;
      }
      if (action === "merge-diagnostic-logs") {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.multiple = true;
        input.addEventListener("change", async () => {
          try {
            const files = [...input.files];
            if (!files.length) return;
            if (files.length > 8 || files.some((file) => file.size > 4 * 1024 * 1024)) throw new Error("每次最多 8 份诊断，每份不超过 4 MB");
            const bundles = await Promise.all(files.map(async (file) => JSON.parse(await file.text())));
            s1pDownloadDiagnosticExport(s1pMergeDiagnosticExports(bundles));
            showDebugConsoleButtonFeedback(button, "已合并导出");
          } catch (error) { showMessage(`诊断合并失败：${error.message}`, false); }
        }, { once: true });
        input.click();
        return;
      }
      if (action === "toggle-verbose-diagnostics") {
        if (s1pVerboseTimer) clearTimeout(s1pVerboseTimer);
        s1pVerboseUntil = Date.now() < s1pVerboseUntil ? 0 : Date.now() + 10 * 60 * 1000;
        button.textContent = s1pVerboseUntil ? "停止详细诊断" : "详细诊断 10 分钟";
        s1pRecordDiagnosticEvent("diagnostics.capture_changed", { message: s1pVerboseUntil ? "已开启详细诊断，10 分钟后自动停止" : "已停止详细诊断", details: { verboseUntil: s1pVerboseUntil } });
        if (s1pVerboseUntil) {
          s1pVerboseTimer = setTimeout(() => {
            s1pVerboseTimer = null;
            s1pVerboseUntil = 0;
            const currentButton = document.querySelector('[data-s1p-debug-action="toggle-verbose-diagnostics"]');
            if (currentButton) currentButton.textContent = "详细诊断 10 分钟";
            s1pRecordDiagnosticEvent("diagnostics.capture_expired", { message: "详细诊断时间已到，已恢复关键事件采集" });
          }, 10 * 60 * 1000);
          s1pVerboseTimer?.unref?.();
        }
        return;
      }
      if (action === "refresh-diagnostics") {
        updateSyncDiagnosticsPanel();
        showDebugConsoleButtonFeedback(button, "已刷新");
        return;
      }
      if (action === "copy-diagnostics") {
        copyDebugConsoleText(buildSyncDiagnosticsSummary());
        showDebugConsoleButtonFeedback(button, "已复制快照");
        return;
      }
      if (action === "request-reset-diagnostics") {
        setDebugDiagnosticsResetConfirmationVisible(true);
        return;
      }
      if (action === "cancel-reset-diagnostics") {
        setDebugDiagnosticsResetConfirmationVisible(false);
        return;
      }
      if (action === "confirm-reset-diagnostics") {
        resetSyncDiagnostics();
        updateLastSyncTimeDisplay();
        updateSyncDiagnosticsPanel();
        setDebugDiagnosticsResetConfirmationVisible(false);
        showDebugConsoleButtonFeedback(button, "已重置");
        return;
      }
      triggerAutoSyncIndicatorDebugAction(action);
      updateAutoSyncIndicatorDebugPanelState();
    };

    const initializeDebugUnifiedPanel = ({
      persistVisible = true,
      activeTab = "log",
      forceState = "",
    } = {}) => {
      startLogCollector();
      const targetState =
        forceState ||
        (persistVisible ? DEBUG_CONSOLE_STATE_EXPANDED : getDebugConsoleState());
      if (persistVisible) {
        setDebugConsoleState(targetState);
      }
      if (
        targetState === DEBUG_CONSOLE_STATE_COLLAPSED &&
        persistVisible !== true
      ) {
        document.getElementById(DEBUG_UNIFIED_PANEL_ID)?.remove();
        createDebugPanelFAB({ hidden: false });
        return null;
      }
      const existing = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
      if (existing) {
        existing.classList.remove("s1p-hidden", "s1p-collapsed", "s1p-collapsing");
        applySavedDebugConsolePanelSize(existing);
        switchDebugUnifiedPanelTab(activeTab);
        createDebugPanelFAB({ hidden: true });
        return existing;
      }

      const panel = createS1pDebugPanelShell({
        id: DEBUG_UNIFIED_PANEL_ID,
        title: "S1 Plus 调试",
        onAction: handleDebugUnifiedPanelAction,
        onCollapse: (panelElement) => {
          collapseDebugPanel(panelElement);
        },
        onHide: () => {
          hideDebugUnifiedPanel();
        },
      });

      const tabBarHtml = DEBUG_UNIFIED_TABS.map(({ key, label }, index) => {
        const isActive = index === 0;
        return `<button
        class="s1p-tab-btn${isActive ? " active" : ""}"
        data-tab="${key}"
        data-s1p-debug-action="switch-tab:${key}"
        type="button"
      >${label}</button>`;
      }).join("");
      const tabsDiv = document.createElement("div");
      tabsDiv.className = "s1p-tabs";
      tabsDiv.innerHTML =
        '<div class="s1p-tab-slider"></div>' + tabBarHtml;
      panel.appendChild(tabsDiv);

      const content = document.createElement("div");
      content.className = "s1p-debug-tab-content";
      content.appendChild(createDebugConsoleLogTabContent());
      content.appendChild(createAutoSyncIndicatorDebugTabContent());
      content.appendChild(createDebugUIComponentsTabContent());
      panel.appendChild(content);

      const host = ensureS1pDebugPanelHost();
      host.appendChild(panel);
      attachDebugConsoleResizeHandles(panel);
      applySavedDebugConsolePanelSize(panel);
      switchDebugUnifiedPanelTab(activeTab);
      createDebugPanelFAB({ hidden: true });
      return panel;
    };

    const toggleDebugUnifiedPanel = () => {
      const panel = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
      const state = getDebugConsoleState();
      if (
        state === DEBUG_CONSOLE_STATE_EXPANDED ||
        state === DEBUG_CONSOLE_STATE_COLLAPSED ||
        (panel && !panel.classList.contains("s1p-hidden")) ||
        getDebugPanelFAB()
      ) {
        hideDebugUnifiedPanel();
      } else {
        setDebugConsoleState(DEBUG_CONSOLE_STATE_EXPANDED);
        initializeDebugUnifiedPanel({
          activeTab: "log",
          persistVisible: true,
          forceState: DEBUG_CONSOLE_STATE_EXPANDED,
        });
      }
    };

    /*__S1P_TEST_HOOK_9__*/

    return {
      DEBUG_UNIFIED_PANEL_ID,
      DEBUG_SYNC_DIAGNOSTICS_PANEL_ID,
      DEBUG_PANEL_FAB_ID,
      DEBUG_CONSOLE_STATE_EXPANDED,
      DEBUG_CONSOLE_STATE_COLLAPSED,
      DEBUG_CONSOLE_STATE_CLOSED,
      DEBUG_HOVER_REVEAL_MS,
      DEBUG_PANEL_TRANSITION_MS,
      DEBUG_COLLAPSE_ICON_SVG,
      DEBUG_FAB_ICON_SVG,
      VERSION_HOVER_REVEAL_MS,
      s1pSyncOperations,
      s1pLockRefusals,
      s1pObservedLocks,
      getDebugConsoleState,
      setDebugConsoleState,
      isDebugConsolePersistentlyVisible,
      readLogStringFieldSafely,
      readLogObjectBrandSafely,
      isLogErrorLike,
      formatLogErrorLike,
      formatLogArgument,
      s1pSanitizeLogValue,
      s1pNewDiagnosticOperation,
      s1pLogContext,
      s1pRecordDiagnosticEvent,
      s1pNormalizeSharedLockReceiptRecord,
      s1pGetSharedLockReceiptIdentity,
      s1pInitializeDiagnostics,
      startLogCollector,
      stopLogCollector,
      renderLogPanel,
      initializeDebugUnifiedPanel,
      toggleDebugUnifiedPanel,
      markLogDirty: () => {
        logDirty = true;
      },
      getS1pVerboseUntil: () => s1pVerboseUntil,
      getS1pLogLoss: () => s1pLogLoss,
    };
  };

  const {
    imageViewer,
    settings,
    coreData,
    syncLocksAndScheduler,
    syncIndicatorAndManual,
    syncTransport,
    themeAndNux,
    tooltipsAndModals,
    iconsAndTemplates,
    domAndSanitize,
    pageEffects,
    runtimeAndDiagnostics,
  } = deps;

  const {
    IMAGE_PREVIEW_DEFAULT_HEIGHT,
    IMAGE_PREVIEW_DEFAULT_WIDTH,
    IMAGE_PREVIEW_LIMIT_MAX,
    IMAGE_PREVIEW_LIMIT_MIN,
    normalizeS1pImageViewerDefaultZoomScalePercent,
    normalizeS1pImageViewerWheelMode,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL,
    S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS,
    S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS,
  } = imageViewer;
  const {
    applyNuxSettingsScrollbarThemeFix,
    applySettingsRuntimeEffectsForPaths,
    buildSettingsModalSearchHighlightRegex,
    buildSettingsSecondaryModalClassName,
    clearSettingsModalEscKeydownHandler,
    collectChangedSettingPaths,
    defaultSettings,
    filterSettingsModalBlockedPostThreadGroups,
    filterSettingsModalBlockedUserIds,
    filterSettingsModalBookmarkItemsByKeywords,
    filterSettingsModalManualThreadIds,
    filterSettingsModalTagItems,
    getS1pTokenExpiryDaysLeft,
    getSettings,
    getSettingsForWrite,
    getSettingsModalSearchKeywords,
    hasSyncedSettingsChanged,
    highlightSettingsModalSearchMatches,
    isSettingsSecondaryGlassContext,
    NARROW_SCREEN_MAX_WIDTH_PX,
    normalizeBoundedIntegerValue,
    normalizeCustomNavLinks,
    OPEN_IN_NEW_TAB_CONTROL_CONFIGS,
    openThreadApiLogin,
    isThreadApiLoggedIn,
    logoutThreadApi,
    S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS,
    S1P_SETTINGS_SECONDARY_GLASS_CLASS,
    S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS,
    s1pSettingsSemantics,
    saveSettings,
    setNestedValue,
    SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT,
    SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID,
  } = settings;
  const {
    blockPost,
    blockThread,
    blockUser,
    buildBookmarkContentPreview,
    buildMergedReadProgressPayload,
    buildReadProgressProvenance,
    buildUserBlockConfirmText,
    consumeBackgroundOpenThreadHint,
    deleteThreadReadProgress,
    getDynamicallyHiddenThreads,
    setDynamicallyHiddenThreads,
    extractUidFromProfileHref,
    extractUidFromSpaceUrl,
    getBlockedPosts,
    getBlockedThreads,
    getBlockedUsers,
    getBookmarkedReplies,
    getReadProgress,
    getTitleFilterRules,
    getUserTags,
    hideBlockedPosts,
    hideBlockedThreads,
    hideBlockedUserNotifications,
    hideBlockedUserQuotes,
    hideBlockedUserRatings,
    hideBlockedUsersPosts,
    hideThreadsByTitleKeyword,
    isLocalDataEmpty,
    NATIVE_BLACKLIST_VIEW_URL,
    normalizeNumericId,
    normalizeReadProgressSaveReason,
    normalizeUsernameInput,
    getPendingReadProgressDataForRefresh,
    setPendingReadProgressDataForRefresh,
    READ_PROGRESS_PARSE_DEBUG,
    recordReadProgressDebugEvent,
    resolveBookmarkContentFields,
    resolveUidByUsername,
    s1pReadProgressObserverStats,
    saveBlockedThreads,
    saveBlockedUsers,
    saveBookmarkedReplies,
    saveReadProgress,
    saveTitleFilterRules,
    saveUserTags,
    shouldAdvanceThreadProgress,
    showUserBlockResultMessage,
    unblockPost,
    unblockThread,
    unblockThreadsByUser,
    unblockUser,
  } = coreData;
  const {
    acquireManualSyncLock,
    assertSyncLockOwned,
    BACKGROUND_SYNC_LOCK_KEY,
    clearAutoSyncConflictPause,
    clearForegroundFollowUpSoftBlock,
    clearPendingAutoSyncRequest,
    clearPendingCleanupInfo,
    FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY,
    getActiveAutoSyncConflictPause,
    getActiveSyncLockSnapshot,
    getCleanupNoticeDescriptor,
    getLocalContentGeneration,
    getPendingCleanupInfo,
    getPendingForegroundRemoteSyncRequest,
    GLOBAL_SYNC_LOCK_KEY,
    hasAnyActiveSyncLock,
    getIsInitialSyncInProgress,
    isManualSyncActionBusy,
    isSyncLockOwned,
    MANUAL_SYNC_LOCK_KEY,
    getReadProgressSyncDebounceDueAt,
    getReadProgressSyncDebounceReason,
    recoverPendingAutoSyncIfNeeded,
    refreshAutoSyncIndicatorAfterManualLockRelease,
    releaseManualSyncLock,
    s1pObserveSyncLocks,
    s1pReadSyncLockEvidence,
    settlePendingForegroundRemoteSyncRequestIfCovered,
    startManualSyncLockHeartbeat,
    STARTUP_SYNC_LOCK_KEY,
    stopManualSyncLockHeartbeat,
    SYNC_LOCK_LOST_CODE,
    SYNC_LOCK_MODE_MANUAL,
    getSyncExecutionSettlementDepth,
  } = syncLocksAndScheduler;
  const {
    applyAutoPullRefreshPolicy,
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
    AUTO_SYNC_INDICATOR_PHASE_FAILURE,
    AUTO_SYNC_INDICATOR_PHASE_IDLE,
    AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    createAutoPullRefreshMessages,
    getDefaultManualSyncIntentCoordinatorRef,
    setDefaultManualSyncIntentCoordinatorRef,
    exportLocalData,
    exportLocalDataObject,
    getAutoSyncIndicatorOperationFromSyncAction,
    getManualSyncRootCauseDescriptor,
    handleForcePull,
    handleForcePush,
    importLocalData,
    LOCAL_IMPORT_ORIGIN_USER_JSON,
    MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION,
    MANUAL_SYNC_INTENT_PHASE_QUEUED,
    MANUAL_SYNC_INTENT_STALE_MS,
    normalizeManualSyncIntent,
    refreshAutoSyncIndicatorRuntimeDisplay,
    setAutoSyncIndicatorPendingState,
    setAutoSyncIndicatorResolvedPhase,
  } = syncIndicatorAndManual;
  const {
    applyRemoteSnapshotToLocal,
    buildImportedSyncBaselineState,
    buildSyncBaselineStateForDataPair,
    buildSyncNoticeHtml,
    clearAutoSyncRuntimeQueue,
    clearLocalAutoSyncSchedulingForManualOverride,
    clearRemoteProbeState,
    commitSyncedBaseline,
    decideSyncActionByVersion,
    emitSyncCompletionLog,
    evaluateCleanupSyncShortcut,
    fetchRemoteData,
    getForceSyncInFlight,
    getCleanupSyncMessageBundle,
    getLocalSyncDeviceId,
    getSyncBaselineState,
    getSyncDiagnostics,
    gmRequestWithTimeout,
    isLanSyncTransportActive,
    getManualSyncInFlightPromise,
    setManualSyncInFlightPromise,
    getManualSyncIntentBoundaryDeferred,
    setManualSyncIntentBoundaryDeferred,
    setManualSyncIntentBoundaryHandler,
    setManualSyncPriorityGateEvaluator,
    mergeSyncDiagnosticsContext,
    migrateAndValidateRemoteData,
    normalizeS1pSyncTokenExpiryDate,
    normalizeSyncDiagnosticText,
    pushRemoteData,
    recordSuccessfulRemoteWriteIfNeeded,
    recordSyncAttempt,
    recordSyncConflict,
    recordSyncFailure,
    recordSyncSuccess,
    recordSyncTraceEvent,
    registerSyncLifecycleLocalMutationFinalizer,
    REMOTE_SYNC_AUTH_REJECTED_CODE,
    REMOTE_SYNC_REQUEST_TIMEOUT_MS,
    REMOTE_VERSION_CONFLICT_CODE,
    resetAutoSyncFailureState,
    s1pFetchGistMirrorStatus,
    s1pLanStartWaitLoop,
    s1pLanStopWaitLoop,
    s1pRunGistMirrorOnHub,
    s1pSaveGistMirrorConfig,
    getS1pSyncSystem,
    saveSyncDiagnostics,
    getSettingsModalCrossTabSyncController,
    setSettingsModalCrossTabSyncController,
    SYNC_BASELINE_STATE_KEY,
    SYNC_PREEMPT_SCOPE_ALL,
    SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY,
    SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
    SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
    SYNC_RUNTIME_SESSION_ID,
    SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    updateLastSyncTimeDisplay,
  } = syncTransport;
  const {
    applyNuxSegmentedContrastFix,
    applyNuxTransitionIsolationFix,
    applyNuxVineTabToneFix,
    getIsS1NuxEnabled,
  } = themeAndNux;
  const {
    bindEscCloseForStyledModal,
    blurFocusAfterEscClose,
    buildFirstLevelGlassClassName,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pFullscreenModalClassName,
    createReadingProgressDetailModal,
    DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS,
    GENERIC_TOOLTIP_TARGET_SELECTOR,
    S1P_DIALOG_CONTENT_CLASS,
    S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
    S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS,
    S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
    S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS,
    S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS,
    sanitizeAdvancedModalHtml,
    setCustomTooltip,
    setTemplateTooltip,
    setSettingsModalEscKeydownHandler,
    unbindEscCloseForStyledModal,
  } = tooltipsAndModals;
  const {
    getS1pStaticIcon,
    getS1pUiTemplate,
    S1P_STATIC_ICONS,
    S1P_UI_SHOWCASE_DATA,
    SVG_ICON_EYE,
    SVG_ICON_EYE_SLASH,
    TOOLBAR_ICONS,
  } = iconsAndTemplates;

  const LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID = "link-open-mode-help";
  const LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG = Object.freeze({
    delay: "120",
    maxWidth: "min(560px, calc(100vw - 20px))",
    templateId: LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID,
  });
  const HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE_ID =
    "hide-system-blocked-posts-help";
  const HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_CONFIG = Object.freeze({
    delay: "120",
    maxWidth: "min(560px, calc(100vw - 20px))",
    templateId: HIDE_SYSTEM_BLOCKED_POSTS_TOOLTIP_TEMPLATE_ID,
  });
  const RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE_ID =
    "restore-blocked-content-help";
  const RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_CONFIG = Object.freeze({
    delay: "120",
    maxWidth: "min(560px, calc(100vw - 20px))",
    templateId: RESTORE_BLOCKED_CONTENT_TOOLTIP_TEMPLATE_ID,
  });
  // --- 通用 UI 图标 ---
  const SVG_ICON_KEBAB = getS1pStaticIcon("SVG_ICON_KEBAB");
  const SVG_ICON_CHECK = getS1pStaticIcon("SVG_ICON_CHECK");
  const {
    collectNodesByScope,
    escapeAttr,
    escapeHTML,
    getPostAnchorScrollOffsetPx,
    getPostHashAnchorScrollTop,
    getPostHashTargetCandidateIds,
    getPostTableById,
    getS1pLayoutViewportHeight,
    getS1pLayoutViewportWidth,
    getSafeUrlAttributeValue,
    hasComparableValueChanged,
    highlightTextInNode,
    isObjectRecord,
    isSafeUrlAttributeValue,
    normalizeScopeRoots,
    sanitizeRecordObject,
    sanitizeSubtitleHtml,
    setSanitizedIconHtml,
  } = domAndSanitize;
  const {
    applyGlobalLinkBehavior,
    applyImageSizeLimits,
    applyInterfaceCustomizations,
    applyUserThreadBlocklist,
    refreshDocumentTitle,
    restoreManagedVisibilityAfterDataImport,
    getS1pPageEnhancementProjection,
    updateNavbarSyncButton,
  } = pageEffects;
  const {
    BACKGROUND_SYNC_OWNER_ID,
    buildSyncDiagnosticsSummary,
    collapseDebugPanel,
    createAutoSyncIndicatorDebugTabContent,
    createDebugPanelFAB,
    createS1pDebugButton,
    createS1pDebugPanelShell,
    DEBUG_UNIFIED_TABS,
    ensureS1pDebugPanelHost,
    expandDebugPanel,
    getDebugPanelFAB,
    getForegroundRemoteSyncRecoveryRemainingMs,
    getForegroundRemoteSyncRecoveryRequestId,
    getIsAutoSignInFlight,
    setIsAutoSignInFlight,
    getIsBackgroundAutoSyncInProgress,
    getPendingForegroundRemoteSyncCurrentMarker,
    getPendingForegroundRemoteSyncRecordKey,
    getReadProgressListRefreshTimer,
    setReadProgressListRefreshTimer,
    getS1pDiagnosticConsoleWrite,
    getSyncRuntimeContextInfo,
    getSyncRuntimeContextSummary,
    getSyncTracePhaseLabel,
    getSyncTraceReasonValueLabel,
    getSyncTraceStatusLabel,
    hideDebugUnifiedPanel,
    isS1pStandaloneVerificationPage,
    isTerminalForegroundRemoteSyncSoftBlock,
    readPendingForegroundRemoteSyncTerminalRecord,
    resetSyncDiagnostics,
    S1P_DEBUG_ENTRY_QUICK_ACCESS,
    getS1pAutoSignRetryTimer,
    setS1pAutoSignRetryTimer,
    s1pFlushSyncTrace,
    s1pReadSharedLockReceipts,
    s1pRecordLockEvidence,
    s1pRetainDepartedSyncLocksUntil,
    s1pSetSyncPageLifecycleUnloading,
    s1pWriteSharedLockReceipt,
    SCRIPT_RELEASE_DATE,
    SCRIPT_VERSION,
    shortHashForLog,
    sleep,
    switchDebugUnifiedPanelTab,
    triggerAutoSyncIndicatorDebugAction,
    updateAutoSyncIndicatorDebugPanelState,
    updateSyncDiagnosticsPanel,
    IS_S1P_TEST_MODE,
  } = runtimeAndDiagnostics;

  // --- UI 创建 ---
  const {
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
  } = createUiImageViewerModule({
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
    showMessage: (...args) => showMessage(...args),
  });

  const {
    DEBUG_UNIFIED_PANEL_ID,
    DEBUG_SYNC_DIAGNOSTICS_PANEL_ID,
    DEBUG_PANEL_FAB_ID,
    DEBUG_CONSOLE_STATE_EXPANDED,
    DEBUG_CONSOLE_STATE_COLLAPSED,
    DEBUG_CONSOLE_STATE_CLOSED,
    DEBUG_HOVER_REVEAL_MS,
    DEBUG_PANEL_TRANSITION_MS,
    DEBUG_COLLAPSE_ICON_SVG,
    DEBUG_FAB_ICON_SVG,
    VERSION_HOVER_REVEAL_MS,
    s1pSyncOperations,
    s1pLockRefusals,
    s1pObservedLocks,
    getDebugConsoleState,
    setDebugConsoleState,
    isDebugConsolePersistentlyVisible,
    readLogStringFieldSafely,
    readLogObjectBrandSafely,
    isLogErrorLike,
    formatLogErrorLike,
    formatLogArgument,
    s1pSanitizeLogValue,
    s1pNewDiagnosticOperation,
    s1pLogContext,
    s1pRecordDiagnosticEvent,
    s1pNormalizeSharedLockReceiptRecord,
    s1pGetSharedLockReceiptIdentity,
    s1pInitializeDiagnostics,
    startLogCollector,
    stopLogCollector,
    renderLogPanel,
    initializeDebugUnifiedPanel,
    toggleDebugUnifiedPanel,
    markLogDirty,
    getS1pVerboseUntil,
    getS1pLogLoss,
  } = createUiDebugModule({
    IS_S1P_TEST_MODE,
    isS1pStandaloneVerificationPage,
    SCRIPT_VERSION,
    S1P_UI_SHOWCASE_DATA,
    getS1pStaticIcon,
    getS1pDiagnosticConsoleWrite,
    s1pSetSyncPageLifecycleUnloading,
    getS1pLayoutViewportWidth,
    getS1pLayoutViewportHeight,
    getPostHashTargetCandidateIds,
    getPostAnchorScrollOffsetPx,
    getPostHashAnchorScrollTop,
    setSanitizedIconHtml,
    getIsInitialSyncInProgress,
    getIsBackgroundAutoSyncInProgress,
    getForegroundRemoteSyncRecoveryRequestId,
    getDefaultManualSyncIntentCoordinator: getDefaultManualSyncIntentCoordinatorRef,
    getSyncExecutionSettlementDepth,
    isManualSyncActionBusy,
    BACKGROUND_SYNC_OWNER_ID,
    GLOBAL_SYNC_LOCK_KEY,
    S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
    resetSyncDiagnostics,
    s1pFlushSyncTrace,
    buildSyncDiagnosticsSummary,
    getSyncTracePhaseLabel,
    getSyncTraceStatusLabel,
    getSyncTraceReasonValueLabel,
    getSyncRuntimeContextInfo,
    getSyncRuntimeContextSummary,
    getPendingForegroundRemoteSyncRecordKey,
    readPendingForegroundRemoteSyncTerminalRecord,
    getPendingForegroundRemoteSyncCurrentMarker,
    getPendingForegroundRemoteSyncRequest,
    isTerminalForegroundRemoteSyncSoftBlock,
    getForegroundRemoteSyncRecoveryRemainingMs,
    updateSyncDiagnosticsPanel,
    updateLastSyncTimeDisplay,
    openS1pImageViewer,
    getS1pImageViewer: () => s1pImageViewer,
    s1pReadSyncLockEvidence,
    s1pReadSharedLockReceipts,
    s1pWriteSharedLockReceipt,
    s1pRecordLockEvidence,
    s1pRetainDepartedSyncLocksUntil,
    getSettings,
    updateAutoSyncIndicatorDebugPanelState,
    ensureS1pDebugPanelHost,
    createS1pDebugButton,
    createS1pDebugPanelShell,
    getDebugPanelFAB,
    createDebugPanelFAB,
    collapseDebugPanel,
    expandDebugPanel,
    hideDebugUnifiedPanel,
    DEBUG_UNIFIED_TABS,
    switchDebugUnifiedPanelTab,
    triggerAutoSyncIndicatorDebugAction,
    createAutoSyncIndicatorDebugTabContent,
    showMessage: (...args) => showMessage(...args),
    createAdvancedConfirmationModal: (...args) => createAdvancedConfirmationModal(...args),
    createConfirmationModal: (...args) => createConfirmationModal(...args),
    createInputModal: (...args) => createInputModal(...args),
    syncS1pRangeInputProgress: (...args) => syncS1pRangeInputProgress(...args),
    createDatePicker: (...args) => createDatePicker(...args),
    openTokenExpiryConfigModal: (...args) => openTokenExpiryConfigModal(...args),
  });

  const {
    formatDate,
    getGlobalToastRoot,
    showMessage,
    dismissExistingConfirmModal,
    createConfirmationModal,
    s1pCreateManualSyncIntentCoordinator,
    getDefaultManualSyncIntentCoordinator,
    createInputModal,
    buildConfirmationMarkup,
    POPUP_SCOPE_POST_TOOLBAR,
    applyPostToolbarPopupScope,
    markAsPostToolbarPopup,
    dismissToolbarSecondaryPopups,
    createInlineConfirmMenu,
    removeProgressJumpButtons,
    removeBlockButtonsFromThreads,
    refreshUserPostsOnPage,
    moveTabSlider,
    scheduleTabSliderSync,
    syncS1pRangeInputProgress,
    createDatePicker,
    openTokenExpiryConfigModal,
  } = createUiDialogsModule({
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    BACKGROUND_SYNC_LOCK_KEY,
    FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY,
    GLOBAL_SYNC_LOCK_KEY,
    MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION,
    MANUAL_SYNC_INTENT_PHASE_QUEUED,
    MANUAL_SYNC_INTENT_STALE_MS,
    MANUAL_SYNC_LOCK_KEY,
    S1P_DIALOG_CONTENT_CLASS,
    S1P_SETTINGS_SECONDARY_GLASS_CLASS,
    S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS,
    STARTUP_SYNC_LOCK_KEY,
    bindEscCloseForStyledModal,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pModalSurfaceClassName,
    buildSettingsSecondaryModalClassName,
    clearLocalAutoSyncSchedulingForManualOverride,
    closeS1pModalSurface,
    createAdvancedConfirmationModal: (...args) => createAdvancedConfirmationModal(...args),
    createS1pModalBackdropClickGuard,
    extractUidFromProfileHref,
    getActiveSyncLockSnapshot,
    getDefaultManualSyncIntentCoordinatorRef,
    getManualSyncIntentBoundaryDeferred,
    getS1pLayoutViewportWidth,
    getS1pSyncSystem,
    getSettings,
    getSyncExecutionSettlementDepth,
    handleForcePull,
    handleForcePush,
    hasAnyActiveSyncLock,
    isManualSyncActionBusy,
    isS1pReducedMotionPreferred,
    isSettingsSecondaryGlassContext,
    mountS1pModalSurface,
    normalizeManualSyncIntent,
    normalizeNumericId,
    normalizeS1pSyncTokenExpiryDate,
    recoverPendingAutoSyncIfNeeded,
    refreshAutoSyncIndicatorRuntimeDisplay,
    refreshSinglePostActions: (...args) => refreshSinglePostActions(...args),
    resolveS1pModalSurfaceContext,
    s1pNewDiagnosticOperation,
    s1pObserveSyncLocks,
    s1pReadSyncLockEvidence,
    s1pRecordDiagnosticEvent,
    sanitizeSubtitleHtml,
    setAutoSyncIndicatorPendingState,
    setCustomTooltip,
    setDefaultManualSyncIntentCoordinatorRef,
    setManualSyncIntentBoundaryDeferred,
    setManualSyncIntentBoundaryHandler,
    setManualSyncPriorityGateEvaluator,
    setSanitizedIconHtml,
    unbindEscCloseForStyledModal,
  });


  const {
    createManagementModal,
  } = createUiSettingsModalModule({
    getS1pStaticIcon,
    AUTO_SYNC_INDICATOR_PHASE_IDLE,
    IMAGE_PREVIEW_DEFAULT_HEIGHT,
    IMAGE_PREVIEW_DEFAULT_WIDTH,
    IMAGE_PREVIEW_LIMIT_MAX,
    IMAGE_PREVIEW_LIMIT_MIN,
    LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG,
    HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_CONFIG,
    RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_CONFIG,
    LOCAL_IMPORT_ORIGIN_USER_JSON,
    NARROW_SCREEN_MAX_WIDTH_PX,
    NATIVE_BLACKLIST_VIEW_URL,
    OPEN_IN_NEW_TAB_CONTROL_CONFIGS,
    REMOTE_SYNC_AUTH_REJECTED_CODE,
    S1P_DEBUG_ENTRY_QUICK_ACCESS,
    S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL,
    S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
    SCRIPT_RELEASE_DATE,
    SCRIPT_VERSION,
    SVG_ICON_CHECK,
    SVG_ICON_EYE,
    SVG_ICON_EYE_SLASH,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT,
    SYNC_BASELINE_STATE_KEY,
    VERSION_HOVER_REVEAL_MS,
    addProgressJumpButtons: (...args) => addProgressJumpButtons(...args),
    applyGlobalLinkBehavior,
    applyImageSizeLimits,
    applyInterfaceCustomizations,
    applyNuxSegmentedContrastFix,
    applyNuxSettingsScrollbarThemeFix,
    applyNuxTransitionIsolationFix,
    applyNuxVineTabToneFix,
    applySettingsRuntimeEffectsForPaths,
    applyUserThreadBlocklist,
    bindEscCloseForStyledModal,
    blockUser,
    buildFirstLevelGlassClassName,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pFullscreenModalClassName,
    buildS1pModalSurfaceClassName,
    buildSettingsModalSearchHighlightRegex,
    clearAutoSyncConflictPause,
    clearAutoSyncRuntimeQueue,
    clearPendingAutoSyncRequest,
    clearPendingCleanupInfo,
    clearRemoteProbeState,
    clearSettingsModalEscKeydownHandler,
    closeS1pLayeredModalWithSequence,
    closeS1pModalSurface,
    collectChangedSettingPaths,
    createAdvancedConfirmationModal: (...args) => createAdvancedConfirmationModal(...args),
    createConfirmationModal,
    createInputModal,
    createReadingProgressDetailModal,
    createS1pModalBackdropClickGuard,
    defaultSettings,
    dismissExistingConfirmModal,
    escapeAttr,
    escapeHTML,
    exportLocalData,
    fetchRemoteData,
    filterSettingsModalBlockedPostThreadGroups,
    filterSettingsModalBlockedUserIds,
    filterSettingsModalBookmarkItemsByKeywords,
    filterSettingsModalManualThreadIds,
    filterSettingsModalTagItems,
    formatDate,
    getActiveAutoSyncConflictPause,
    getBlockedPosts,
    getBlockedThreads,
    getBlockedUsers,
    getBookmarkedReplies,
    getDynamicallyHiddenThreads,
    getS1pPageEnhancementProjection,
    getS1pSyncSystem,
    getS1pTokenExpiryDaysLeft,
    getS1pUiTemplate,
    getSettings,
    getSettingsForWrite,
    getSettingsModalCrossTabSyncController,
    getSettingsModalSearchKeywords,
    getTitleFilterRules,
    getUserTags,
    gmRequestWithTimeout,
    handleForcePull,
    handleForcePush,
    hasComparableValueChanged,
    hasSyncedSettingsChanged,
    hideBlockedPosts,
    hideBlockedThreads,
    hideBlockedUserNotifications,
    hideBlockedUserQuotes,
    hideBlockedUserRatings,
    hideBlockedUsersPosts,
    hideThreadsByTitleKeyword,
    highlightSettingsModalSearchMatches,
    highlightTextInNode,
    importLocalData,
    initializeNavbar: (...args) => initializeNavbar(...args),
    isLanSyncTransportActive,
    isObjectRecord,
    isS1pReducedMotionPreferred,
    mountS1pModalSurface,
    moveTabSlider,
    normalizeBoundedIntegerValue,
    normalizeCustomNavLinks,
    normalizeS1pImageViewerDefaultZoomScalePercent,
    normalizeS1pImageViewerWheelMode,
    normalizeS1pSyncTokenExpiryDate,
    normalizeUsernameInput,
    openThreadApiLogin,
    isThreadApiLoggedIn,
    logoutThreadApi,
    openTokenExpiryConfigModal,
    refreshAllAuthiActions: (...args) => refreshAllAuthiActions(...args),
    refreshDocumentTitle,
    refreshSinglePostActions: (...args) => refreshSinglePostActions(...args),
    refreshUserPostsOnPage,
    removeProgressJumpButtons,
    resetAutoSyncFailureState,
    resolveBookmarkContentFields,
    resolveS1pModalSurfaceContext,
    resolveUidByUsername,
    restoreManagedVisibilityAfterDataImport,
    runS1pLayeredModalOpenSequence,
    s1pFetchGistMirrorStatus,
    s1pLanStartWaitLoop,
    s1pLanStopWaitLoop,
    s1pRunGistMirrorOnHub,
    s1pSaveGistMirrorConfig,
    s1pSettingsSemantics,
    sanitizeRecordObject,
    saveBlockedThreads,
    saveBlockedUsers,
    saveBookmarkedReplies,
    saveReadProgress,
    saveSettings,
    saveTitleFilterRules,
    saveUserTags,
    scheduleTabSliderSync,
    setAutoSyncIndicatorResolvedPhase,
    setCustomTooltip,
    setDynamicallyHiddenThreads,
    setNestedValue,
    setSanitizedIconHtml,
    setSettingsModalCrossTabSyncController,
    setSettingsModalEscKeydownHandler,
    setTemplateTooltip,
    showMessage,
    showUserBlockResultMessage,
    syncS1pRangeInputProgress,
    toggleDebugUnifiedPanel,
    unblockPost,
    unblockThread,
    unblockThreadsByUser,
    unblockUser,
    updateLastSyncTimeDisplay,
  });

  const {
    getCurrentThreadId,
    normalizeManualSyncPreferredDirection,
    handleManualSync,
    createAdvancedConfirmationModal,
    addBlockButtonsToThreadRows,
    addBlockButtonsToThreads,
  } = createUiManualSyncModule({
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
    AUTO_SYNC_INDICATOR_PHASE_FAILURE,
    AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    IS_S1P_TEST_MODE,
    REMOTE_VERSION_CONFLICT_CODE,
    SVG_ICON_KEBAB,
    SYNC_LOCK_LOST_CODE,
    SYNC_LOCK_MODE_MANUAL,
    SYNC_PREEMPT_SCOPE_ALL,
    SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY,
    SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
    SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
    SYNC_RUNTIME_SESSION_ID,
    SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    TOOLBAR_ICONS,
    acquireManualSyncLock,
    applyAutoPullRefreshPolicy,
    applyRemoteSnapshotToLocal,
    assertSyncLockOwned,
    blockThread,
    blockUser,
    buildConfirmationMarkup,
    buildImportedSyncBaselineState,
    buildMergedReadProgressPayload,
    buildS1pDialogContentClassName,
    buildS1pModalSurfaceClassName,
    buildSyncBaselineStateForDataPair,
    buildSyncNoticeHtml,
    clearAutoSyncConflictPause,
    clearAutoSyncRuntimeQueue,
    clearForegroundFollowUpSoftBlock,
    clearLocalAutoSyncSchedulingForManualOverride,
    clearPendingAutoSyncRequest,
    clearPendingCleanupInfo,
    closeS1pModalSurface,
    commitSyncedBaseline,
    createAutoPullRefreshMessages,
    createS1pModalBackdropClickGuard,
    decideSyncActionByVersion,
    dismissExistingConfirmModal,
    emitSyncCompletionLog,
    evaluateCleanupSyncShortcut,
    exportLocalDataObject,
    extractUidFromProfileHref,
    fetchRemoteData,
    getActiveAutoSyncConflictPause,
    getAutoSyncIndicatorOperationFromSyncAction,
    getBlockedUsers,
    getCleanupNoticeDescriptor,
    getCleanupSyncMessageBundle,
    getForceSyncInFlight,
    getIsInitialSyncInProgress,
    getLocalContentGeneration,
    getLocalSyncDeviceId,
    getManualSyncInFlightPromise,
    getManualSyncRootCauseDescriptor,
    getPendingCleanupInfo,
    getPendingForegroundRemoteSyncRequest,
    getS1pLayoutViewportWidth,
    getSettings,
    getSyncBaselineState,
    getSyncDiagnostics,
    isLocalDataEmpty,
    isSyncLockOwned,
    mergeSyncDiagnosticsContext,
    migrateAndValidateRemoteData,
    mountS1pModalSurface,
    normalizeNumericId,
    pushRemoteData,
    recordSuccessfulRemoteWriteIfNeeded,
    recordSyncAttempt,
    recordSyncConflict,
    recordSyncFailure,
    recordSyncSuccess,
    recordSyncTraceEvent,
    refreshAutoSyncIndicatorAfterManualLockRelease,
    releaseManualSyncLock,
    resetAutoSyncFailureState,
    resolveS1pModalSurfaceContext,
    sanitizeAdvancedModalHtml,
    saveSyncDiagnostics,
    setAutoSyncIndicatorResolvedPhase,
    setCustomTooltip,
    setManualSyncInFlightPromise,
    setSanitizedIconHtml,
    settlePendingForegroundRemoteSyncRequestIfCovered,
    shortHashForLog,
    showMessage,
    startManualSyncLockHeartbeat,
    stopManualSyncLockHeartbeat,
    updateLastSyncTimeDisplay,
  });

  const {
    initializeTaggingPopover,
    initializeGenericDisplayPopover,
  } = createUiPopoversModule({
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
  });
  const {
    isThreadListPage,
    scheduleProgressJumpButtonsRefresh,
    initializeReadProgressCrossTabRefresh,
    addProgressJumpButtons,
    addProgressJumpButtonsForRows,
    updateReadIndicatorUI,
    getCurrentLoggedInUid,
    parsePostFloorFromTable,
    s1pReadingProgressSession,
  } = createUiReadingProgressModule({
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
  });
  const {
    refreshAllAuthiActions,
    refreshSinglePostActions,
    addActionsToSinglePost,
    addActionsToPostFooter,
    scheduleProfileHeaderBlockButtonRefresh,
    addBlockButtonToUserProfileHeader,
  } = createUiPostActionsModule({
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
  });
  const { handleNuxRecommendation, autoSign } = createUiAutoSignModule({
    REMOTE_SYNC_REQUEST_TIMEOUT_MS,
    createAdvancedConfirmationModal,
    getCurrentLoggedInUid,
    getIsAutoSignInFlight,
    getIsS1NuxEnabled,
    getS1pAutoSignRetryTimer,
    getSettings,
    getSettingsForWrite,
    saveSettings,
    setIsAutoSignInFlight,
    setS1pAutoSignRetryTimer,
    showMessage,
  });

  const {
    floatingControlsInteractionCleanupMap,
    createCustomFloatingControls,
  } = createUiFloatingControlsModule({
    S1P_STATIC_ICONS,
    isS1pReducedMotionPreferred,
    setCustomTooltip,
    setSanitizedIconHtml,
  });

  const {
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
    getNavbarLayoutDebugSnapshot,
  } = createUiNavbarModule({
    getS1pLayoutViewportWidth,
    NARROW_SCREEN_MAX_WIDTH_PX,
    setCustomTooltip,
    getSettings,
    updateNavbarSyncButton,
    createManagementModal,
    getSafeUrlAttributeValue,
    normalizeCustomNavLinks,
    getIsS1NuxEnabled,
  });

  const {
    initializeReplyPopupImagePaste,
    initializeAdvancedEditorImagePaste,
  } = createUiEditorPasteModule({
    IS_S1P_TEST_MODE,
    s1pRecordDiagnosticEvent,
    showMessage,
    getGlobalToastRoot,
  });

  return {
    s1pCreateManualSyncIntentCoordinator,
    showMessage,
    getCurrentThreadId,
    createAdvancedConfirmationModal,
    s1pReadingProgressSession,
    handleManualSync,
    scheduleProgressJumpButtonsRefresh,
    updateReadIndicatorUI,
    createConfirmationModal,
    createInputModal,
    syncS1pRangeInputProgress,
    createDatePicker,
    openTokenExpiryConfigModal,
    createManagementModal,
    getGlobalToastRoot,
    getDefaultManualSyncIntentCoordinator,
    POPUP_SCOPE_POST_TOOLBAR,
    removeProgressJumpButtons,
    removeBlockButtonsFromThreads,
    normalizeManualSyncPreferredDirection,
    addBlockButtonsToThreadRows,
    addBlockButtonsToThreads,
    initializeTaggingPopover,
    initializeGenericDisplayPopover,
    isThreadListPage,
    initializeReadProgressCrossTabRefresh,
    addProgressJumpButtons,
    addProgressJumpButtonsForRows,
    refreshAllAuthiActions,
    addActionsToSinglePost,
    addActionsToPostFooter,
    scheduleProfileHeaderBlockButtonRefresh,
    addBlockButtonToUserProfileHeader,
    handleNuxRecommendation,
    autoSign,
    floatingControlsInteractionCleanupMap,
    createCustomFloatingControls,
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
    getNavbarLayoutDebugSnapshot,
    initializeReplyPopupImagePaste,
    initializeAdvancedEditorImagePaste,
    isS1pReducedMotionPreferred,
    mountS1pModalSurface,
    createS1pModalBackdropClickGuard,
    closeS1pModalSurface,
    openS1pImageViewer,
    s1pImageViewer,
    isPrimaryUnmodifiedClick,
    applyS1pImageViewerBehavior,
    DEBUG_UNIFIED_PANEL_ID,
    DEBUG_SYNC_DIAGNOSTICS_PANEL_ID,
    DEBUG_PANEL_FAB_ID,
    DEBUG_CONSOLE_STATE_EXPANDED,
    DEBUG_CONSOLE_STATE_COLLAPSED,
    DEBUG_CONSOLE_STATE_CLOSED,
    DEBUG_HOVER_REVEAL_MS,
    DEBUG_PANEL_TRANSITION_MS,
    DEBUG_COLLAPSE_ICON_SVG,
    DEBUG_FAB_ICON_SVG,
    VERSION_HOVER_REVEAL_MS,
    s1pSyncOperations,
    s1pLockRefusals,
    s1pObservedLocks,
    getDebugConsoleState,
    setDebugConsoleState,
    isDebugConsolePersistentlyVisible,
    readLogStringFieldSafely,
    readLogObjectBrandSafely,
    isLogErrorLike,
    formatLogErrorLike,
    formatLogArgument,
    s1pSanitizeLogValue,
    s1pNewDiagnosticOperation,
    s1pLogContext,
    s1pRecordDiagnosticEvent,
    s1pNormalizeSharedLockReceiptRecord,
    s1pGetSharedLockReceiptIdentity,
    s1pInitializeDiagnostics,
    startLogCollector,
    stopLogCollector,
    renderLogPanel,
    initializeDebugUnifiedPanel,
    toggleDebugUnifiedPanel,
    markLogDirty,
    getS1pVerboseUntil,
    getS1pLogLoss,
  };
}
