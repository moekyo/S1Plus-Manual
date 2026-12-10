export const createUiDialogsModule = ({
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
