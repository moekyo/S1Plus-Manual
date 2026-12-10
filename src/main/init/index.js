import {
  initializeReloadScrollRestorationGuard,
  initializePostHashAnchorAlignment,
} from "../page-effects/scroll-guard.js";
import {
  NUX_DETECTION_RETRY_DELAYS,
  initializeS1pThemeSynchronization,
  detectS1Nux,
} from "../theme/index.js";

export const createInitModule = ({
  s1pBootstrapStartedAtMs,
  DOM_OBSERVER_DEBOUNCE_MS,
  OBSERVER_INCREMENTAL_THREAD_ROW_LIMIT,
  OBSERVER_INCREMENTAL_POST_TABLE_LIMIT,
  OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT,
  OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT,
  OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT,
  bindStartupSyncFreshnessActivityHooks,
  hideSystemBlockedPosts,
  migrateLegacyReadProgressData,
  sleep,
  initializeSettingsCacheSync,
  initializeSettingsFallbackSync,
  initializeCoreDataCacheSync,
  getSettings,
  migrateLegacySettingsIfNeeded,
  initializeTitleSyncStatusCrossTabSync,
  registerAutoSyncIndicatorDebugApi,
  isDebugConsolePersistentlyVisible,
  readLogStringFieldSafely,
  readLogObjectBrandSafely,
  isLogErrorLike,
  formatLogErrorLike,
  formatLogArgument,
  s1pNewDiagnosticOperation,
  s1pRecordDiagnosticEvent,
  s1pInitializeDiagnostics,
  startLogCollector,
  initializeDebugUnifiedPanel,
  initializeAutoSyncIndicatorCrossTabSync,
  initializeNavbar,
  initializeGenericDisplayPopover,
  initializeReadProgressCrossTabRefresh,
  cleanupOldReadProgress,
  s1pSyncSystem,
  showFirstTimeWelcomeIfNeeded,
  initializeReplyPopupImagePaste,
  initializeAdvancedEditorImagePaste,
  s1pPageEnhancementProjection,
  applyChanges,
}) => {
  const S1P_INITIALIZATION_ERROR_LABEL_FIELD =
    "__s1pInitializationErrorLabel";
  const reportedInitializationFailures = new WeakSet();

  const defineInitializationErrorField = (target, key, value) => {
    try {
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: false,
        value,
        writable: true,
      });
      return true;
    } catch (_) {
      return false;
    }
  };

  const describeInitializationThrownValue = (value) => {
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    if (typeof value === "string") return value;
    if (typeof value === "symbol") return String(value);
    if (isLogErrorLike(value)) return formatLogErrorLike(value);
    return formatLogArgument(value);
  };

  const createLocalInitializationError = (error, label) => {
    const message = readLogStringFieldSafely(error, "message");
    const name = readLogStringFieldSafely(error, "name");
    const stack = readLogStringFieldSafely(error, "stack");
    const wrapped = new Error(message || (!stack ? name || "Branded error" : ""));
    if (name) {
      try {
        wrapped.name = name;
      } catch (_) { }
    }
    if (stack) {
      try {
        wrapped.stack = stack;
      } catch (_) { }
    }
    defineInitializationErrorField(wrapped, "originalThrownValue", error);
    defineInitializationErrorField(wrapped, "cause", error);
    defineInitializationErrorField(
      wrapped,
      S1P_INITIALIZATION_ERROR_LABEL_FIELD,
      label
    );
    return wrapped;
  };

  const normalizeInitializationError = (error, errorLabel) => {
    const label =
      readLogStringFieldSafely(
        error,
        S1P_INITIALIZATION_ERROR_LABEL_FIELD
      ) || String(errorLabel || "application startup");
    let isNativeError = false;
    try {
      isNativeError =
        error instanceof Error &&
        readLogObjectBrandSafely(error) !== "[object DOMException]";
    } catch (_) { }
    if (isNativeError) {
      let canCarryLabel = false;
      try {
        canCarryLabel =
          Object.isExtensible(error) === true &&
          defineInitializationErrorField(
            error,
            S1P_INITIALIZATION_ERROR_LABEL_FIELD,
            label
          );
      } catch (_) { }
      return canCarryLabel ? error : createLocalInitializationError(error, label);
    }
    if (isLogErrorLike(error)) {
      return createLocalInitializationError(error, label);
    }
    const normalized = new Error(
      `S1 Plus initialization failed: ${describeInitializationThrownValue(error)}`
    );
    defineInitializationErrorField(normalized, "originalThrownValue", error);
    defineInitializationErrorField(normalized, "cause", error);
    defineInitializationErrorField(
      normalized,
      S1P_INITIALIZATION_ERROR_LABEL_FIELD,
      label
    );
    return normalized;
  };

  const reportInitializationFailureOnce = (
    error,
    fallbackLabel = "application startup",
    messagePrefix = "S1 Plus: 初始化失败"
  ) => {
    const normalizedError = normalizeInitializationError(error, fallbackLabel);
    try {
      if (reportedInitializationFailures.has(normalizedError)) {
        return false;
      }
      reportedInitializationFailures.add(normalizedError);
    } catch (_) { }
    const label =
      readLogStringFieldSafely(
        normalizedError,
        S1P_INITIALIZATION_ERROR_LABEL_FIELD
      ) || fallbackLabel;
    console.error(`${messagePrefix} (${label}):`, normalizedError);
    s1pRecordDiagnosticEvent("initialization.failed", { module: "initialization", status: "failure", level: "error",
      message: "初始化任务失败", details: { label, error: normalizedError } });
    return true;
  };

  const S1P_INIT_PHASES = Object.freeze({
    DOCUMENT_START: "document-start",
    BODY_READY: "body-ready",
    FORUM_READY: "forum-ready",
    SERVICES_READY: "services-ready",
    CONTENT_READY: "content-ready",
    DEFERRED: "deferred",
  });

  const createS1PlusInitializationContext = () => ({
    startedAt: Date.now(),
    phaseResults: Object.create(null),
    backgroundTasks: new Map(),
    welcomePopupWasShown: false,
    shouldTryNuxRecommendation: true,
    nuxDetectionPromise: null,
  });

  const waitForDocumentBodyReady = () => {
    if (document.body) {
      return Promise.resolve(document.body);
    }

    return new Promise((resolve) => {
      const runWhenReady = () => {
        if (!document.body) {
          window.setTimeout(runWhenReady, 0);
          return;
        }
        document.removeEventListener("DOMContentLoaded", runWhenReady);
        resolve(document.body);
      };

      document.addEventListener("DOMContentLoaded", runWhenReady, { once: true });
      window.setTimeout(runWhenReady, 0);
    });
  };

  const normalizeInitializationRetryDelays = (retryDelays) =>
    Array.isArray(retryDelays)
      ? retryDelays
        .map((delay) => Number(delay))
        .filter((delay) => Number.isFinite(delay) && delay >= 0)
      : [];

  const getInitializationTaskLabel = (phaseName, task) =>
    `${phaseName}/${task?.name || "anonymous task"}`;

  const runInitializationTaskWithRetry = async (phaseName, task, context) => {
    const retryDelays = normalizeInitializationRetryDelays(task.retryDelays);
    let lastResult;
    let lastError = null;

    for (let attempt = 0; ; attempt += 1) {
      const taskMeta = { phaseName, attempt };
      try {
        lastResult = await task.run(context, taskMeta);
        lastError = null;
        const shouldRetry =
          typeof task.shouldRetry === "function" &&
          task.shouldRetry(lastResult, context, taskMeta);
        if (!shouldRetry) {
          if (typeof task.onComplete === "function") {
            await task.onComplete(lastResult, context, taskMeta);
          }
          return lastResult;
        }
      } catch (error) {
        lastError = error;
        s1pRecordDiagnosticEvent("initialization.task_error", { module: "initialization", level: "warn",
          status: task.retryOnError ? "retrying" : "failure", message: "初始化任务发生异常",
          details: { phaseName, taskName: task.name, attempt, optional: task.optional === true, error } });
        if (task.retryOnError !== true) {
          const taskLabel = getInitializationTaskLabel(phaseName, task);
          if (!task.optional) {
            throw normalizeInitializationError(error, taskLabel);
          }
          console.error(
            `S1 Plus: 初始化任务失败 (${taskLabel}):`,
            normalizeInitializationError(error, taskLabel)
          );
          return undefined;
        }
      }

      const retryDelay = retryDelays[attempt];
      if (!Number.isFinite(retryDelay)) {
        if (typeof task.onExhausted === "function") {
          return task.onExhausted(lastResult, context, {
            phaseName,
            attempt,
            error: lastError,
          });
        }
        if (lastError) {
          const taskLabel = getInitializationTaskLabel(phaseName, task);
          if (!task.optional) {
            throw normalizeInitializationError(lastError, taskLabel);
          }
          console.error(
            `S1 Plus: 初始化任务重试后仍失败 (${taskLabel}):`,
            normalizeInitializationError(lastError, taskLabel)
          );
        }
        return lastResult;
      }

      await sleep(retryDelay);
    }
  };

  const S1P_INIT_IDLE_TIMEOUT_MS = 1500;
  const S1P_INIT_IDLE_FALLBACK_DELAY_MS = 0;

  const scheduleInitializationIdleCallback = (
    callback,
    { timeoutMs = S1P_INIT_IDLE_TIMEOUT_MS } = {}
  ) => {
    const runSafely = () => {
      callback();
    };
    if (typeof window.requestIdleCallback === "function") {
      const normalizedTimeout = Number(timeoutMs);
      const options =
        Number.isFinite(normalizedTimeout) && normalizedTimeout > 0
          ? { timeout: normalizedTimeout }
          : undefined;
      return options
        ? window.requestIdleCallback(runSafely, options)
        : window.requestIdleCallback(runSafely);
    }
    return window.setTimeout(runSafely, S1P_INIT_IDLE_FALLBACK_DELAY_MS);
  };

  const runInitializationTask = async (phaseName, task, context) => {
    const taskLabel = getInitializationTaskLabel(phaseName, task);
    if (task.deferToIdle === true) {
      const idlePromise = new Promise((resolve) => {
        scheduleInitializationIdleCallback(
          () => {
            Promise.resolve()
              .then(() =>
                runInitializationTaskWithRetry(phaseName, task, context)
              )
              .then(resolve, (error) => {
                reportInitializationFailureOnce(
                  error,
                  taskLabel,
                  "S1 Plus: 初始化任务失败（空闲延后）"
                );
                resolve(undefined);
              });
          },
          { timeoutMs: task.idleTimeoutMs }
        );
      });
      if (task.contextKey) {
        context[task.contextKey] = idlePromise;
      }
      context.backgroundTasks.set(taskLabel, idlePromise);
      idlePromise.finally(() => {
        if (context.backgroundTasks.get(taskLabel) === idlePromise) {
          context.backgroundTasks.delete(taskLabel);
        }
      });
      return undefined;
    }
    const taskPromise = runInitializationTaskWithRetry(phaseName, task, context);
    if (task.blocking === false) {
      const guardedTaskPromise = taskPromise.catch((error) => {
        reportInitializationFailureOnce(
          error,
          taskLabel,
          "S1 Plus: 后台初始化任务失败"
        );
      });
      if (task.contextKey) {
        context[task.contextKey] = guardedTaskPromise;
      }
      context.backgroundTasks.set(taskLabel, guardedTaskPromise);
      guardedTaskPromise.finally(() => {
        if (context.backgroundTasks.get(taskLabel) === guardedTaskPromise) {
          context.backgroundTasks.delete(taskLabel);
        }
      });
      return undefined;
    }
    if (task.contextKey) {
      context[task.contextKey] = taskPromise;
    }
    return taskPromise;
  };

  const runInitializationPhase = async (phaseName, tasks, context) => {
    const phaseStartedAt = Date.now();
    const operationId = s1pNewDiagnosticOperation("initialization");
    s1pRecordDiagnosticEvent("initialization.phase_started", { module: "initialization", operationId,
      status: "running", message: `初始化阶段：${phaseName}`, details: { phaseName } });
    try {
      for (const task of tasks) {
        if (!task || typeof task.run !== "function") {
          continue;
        }
        await runInitializationTask(phaseName, task, context);
      }
      context.phaseResults[phaseName] = {
        completedAt: Date.now(),
        durationMs: Date.now() - phaseStartedAt,
      };
      s1pRecordDiagnosticEvent("initialization.phase_completed", { module: "initialization", operationId,
        status: "success", message: `初始化阶段已完成：${phaseName}`, details: { durationMs: Date.now() - phaseStartedAt } });
    } catch (error) {
      s1pRecordDiagnosticEvent("initialization.phase_failed", { module: "initialization", operationId,
        status: "failure", level: "error", message: `初始化阶段失败：${phaseName}`, details: { error, durationMs: Date.now() - phaseStartedAt } });
      throw error;
    }
  };

  /*__S1P_TEST_HOOK_17__*/

  async function main(initializationContext = createS1PlusInitializationContext()) {
    await runInitializationPhase(
      S1P_INIT_PHASES.BODY_READY,
      [
        {
          name: "bind startup sync freshness activity hooks",
          run: () => bindStartupSyncFreshnessActivityHooks(),
        },
        {
          name: "apply system-blocked post visibility",
          run: () => hideSystemBlockedPosts(),
        },
        {
          name: "migrate legacy settings",
          run: () => migrateLegacySettingsIfNeeded(),
        },
        {
          name: "show version welcome",
          run: (context) => {
            context.welcomePopupWasShown = showFirstTimeWelcomeIfNeeded();
            context.shouldTryNuxRecommendation = !context.welcomePopupWasShown;
          },
        },
        {
          name: "migrate read progress",
          run: () => migrateLegacyReadProgressData(),
        },
        {
          name: "cleanup old read progress",
          run: () => cleanupOldReadProgress(),
        },
      ],
      initializationContext
    );

    await runInitializationPhase(
      S1P_INIT_PHASES.FORUM_READY,
      [
        {
          name: "initialize S1 theme synchronization",
          run: () => initializeS1pThemeSynchronization(),
        },
        {
          name: "detect S1 NUX",
          blocking: false,
          optional: true,
          contextKey: "nuxDetectionPromise",
          retryDelays: NUX_DETECTION_RETRY_DELAYS,
          run: () => detectS1Nux({ logWhenMissing: false }),
          shouldRetry: (isDetected) => isDetected !== true,
          onExhausted: () => detectS1Nux({ logWhenMissing: true }),
        },
        {
          name: "initialize navbar",
          run: () => initializeNavbar(),
        },
      ],
      initializationContext
    );

    await runInitializationPhase(
      S1P_INIT_PHASES.SERVICES_READY,
      [
        {
          name: "register auto-sync indicator debug api",
          optional: true,
          deferToIdle: true,
          run: () => registerAutoSyncIndicatorDebugApi(),
        },
        {
          name: "initialize auto-sync indicator cross-tab sync",
          run: () => initializeAutoSyncIndicatorCrossTabSync(),
        },
        {
          name: "initialize title sync status cross-tab sync",
          run: () => initializeTitleSyncStatusCrossTabSync(),
        },
        {
          name: "initialize sync system",
          run: () => s1pSyncSystem.initialize(),
        },
        {
          name: "initialize generic display popover",
          run: () => initializeGenericDisplayPopover(),
        },
        {
          name: "initialize settings cache sync",
          run: () => initializeSettingsCacheSync(),
        },
        {
          name: "initialize settings fallback sync",
          run: () => initializeSettingsFallbackSync(),
        },
        {
          name: "initialize core data cache sync",
          run: () => initializeCoreDataCacheSync(),
        },
        {
          name: "initialize read-progress cross-tab refresh",
          run: () => initializeReadProgressCrossTabRefresh(),
        },
      ],
      initializationContext
    );

    let observer = null;
    let observerApplyTimer = null;
    let observerIsApplying = false;
    let observerPendingNavReinit = false;
    let observerPendingThreadRefresh = false;
    let observerPendingPostRefresh = false;
    let observerRequireFullApply = false;
    let observerPendingThreadRows = new Set();
    let observerPendingPostTables = new Set();
    let observerPendingThreadNeedsFullRefresh = false;
    let observerPendingPostNeedsFullRefresh = false;
    let observerPendingQuoteRefresh = false;
    let observerPendingRatingsRefresh = false;
    let observerPendingNotificationRefresh = false;
    let observerPendingQuoteScopes = new Set();
    let observerPendingRatingsScopes = new Set();
    let observerPendingNotificationScopes = new Set();
    let observerPendingQuoteScopesOverflow = false;
    let observerPendingRatingsScopesOverflow = false;
    let observerPendingNotificationScopesOverflow = false;
    const threadMutationSelector =
      'tbody[id^="normalthread_"], tbody[id^="stickthread_"], #threadlist';
    const postMutationSelector =
      '#postlist, table[id^="pid"], .authi, .xld.xlda, tbody.ratl_l, #uhd';
    const threadRowSelector = 'tbody[id^="normalthread_"], tbody[id^="stickthread_"]';
    const postTableSelector = 'table[id^="pid"]';
    const quoteMutationSelector =
      "div.quote, .s1p-quote-wrapper, .s1p-quote-placeholder";
    const ratingsMutationSelector = "tbody.ratl_l";
    const notificationMutationSelector =
      ".xld.xlda, .s1p-notification-wrapper, .s1p-notification-placeholder";
    const quoteScopeSelector =
      "div.quote, .s1p-quote-wrapper, .s1p-quote-placeholder";
    const ratingsScopeSelector = "tbody.ratl_l, tbody.ratl_l tr";
    const notificationScopeSelector =
      ".xld.xlda, dl.cl, .s1p-notification-wrapper, .s1p-notification-placeholder";
    const observerRelevantMutationSelector = [
      threadMutationSelector,
      postMutationSelector,
      quoteMutationSelector,
      ratingsMutationSelector,
      notificationMutationSelector,
    ].join(", ");
    const observerThreadSetMaxSize = OBSERVER_INCREMENTAL_THREAD_ROW_LIMIT + 1;
    const observerPostSetMaxSize = OBSERVER_INCREMENTAL_POST_TABLE_LIMIT + 1;
    const observerQuoteScopeSetMaxSize =
      OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT + 1;
    const observerRatingsScopeSetMaxSize =
      OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT + 1;
    const observerNotificationScopeSetMaxSize =
      OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT + 1;
    const resolveObserverWatchTarget = () =>
      document.getElementById("ct") ||
      document.getElementById("wp") ||
      document.body;

    const mutationTouchesSelector = (node, selector) => {
      if (!(node instanceof Element)) {
        return false;
      }
      if (node.matches(selector)) {
        return true;
      }
      if (!node.firstElementChild) {
        return false;
      }
      return Boolean(node.querySelector(selector));
    };
    const collectMatchesToSet = (
      node,
      selector,
      targetSet,
      maxSize = Number.POSITIVE_INFINITY
    ) => {
      if (!(node instanceof Element) || targetSet.size > maxSize) return;
      const addNode = (targetNode) => {
        targetSet.add(targetNode);
        return targetSet.size <= maxSize;
      };
      if (node.matches(selector) && !addNode(node)) {
        return;
      }
      if (!node.firstElementChild) {
        return;
      }
      for (const matchedNode of node.querySelectorAll(selector)) {
        if (!addNode(matchedNode)) {
          break;
        }
      }
    };
    const classifyMutationBatch = (mutationList) => {
      let touchesThreadArea = false;
      let touchesPostArea = false;
      let shouldForceFullApply = false;
      let threadNeedsFullRefresh = false;
      let postNeedsFullRefresh = false;
      let touchesQuoteArea = false;
      let touchesRatingsArea = false;
      let touchesNotificationArea = false;
      const addedThreadRows = new Set();
      const addedPostTables = new Set();
      const addedQuoteScopes = new Set();
      const addedRatingsScopes = new Set();
      const addedNotificationScopes = new Set();
      const inspectNode = (node, { isRemoved = false } = {}) => {
        if (!(node instanceof Element)) {
          return;
        }
        if (node.id === "wp" || node.id === "ct") {
          shouldForceFullApply = true;
          return;
        }
        if (!mutationTouchesSelector(node, observerRelevantMutationSelector)) {
          return;
        }
        if (!touchesThreadArea && mutationTouchesSelector(node, threadMutationSelector)) {
          touchesThreadArea = true;
          if (isRemoved) {
            threadNeedsFullRefresh = true;
          }
        }
        if (!touchesPostArea && mutationTouchesSelector(node, postMutationSelector)) {
          touchesPostArea = true;
          if (isRemoved) {
            postNeedsFullRefresh = true;
          }
        }
        if (!touchesQuoteArea && mutationTouchesSelector(node, quoteMutationSelector)) {
          touchesQuoteArea = true;
        }
        if (
          !touchesRatingsArea &&
          mutationTouchesSelector(node, ratingsMutationSelector)
        ) {
          touchesRatingsArea = true;
        }
        if (
          !touchesNotificationArea &&
          mutationTouchesSelector(node, notificationMutationSelector)
        ) {
          touchesNotificationArea = true;
        }
        if (!isRemoved) {
          collectMatchesToSet(
            node,
            threadRowSelector,
            addedThreadRows,
            observerThreadSetMaxSize
          );
          collectMatchesToSet(
            node,
            postTableSelector,
            addedPostTables,
            observerPostSetMaxSize
          );
          collectMatchesToSet(
            node,
            quoteScopeSelector,
            addedQuoteScopes,
            observerQuoteScopeSetMaxSize
          );
          collectMatchesToSet(
            node,
            ratingsScopeSelector,
            addedRatingsScopes,
            observerRatingsScopeSetMaxSize
          );
          collectMatchesToSet(
            node,
            notificationScopeSelector,
            addedNotificationScopes,
            observerNotificationScopeSetMaxSize
          );
        }
      };

      mutationList.forEach((mutation) => {
        if (
          !touchesThreadArea &&
          mutation.target instanceof Element &&
          mutationTouchesSelector(mutation.target, threadMutationSelector)
        ) {
          touchesThreadArea = true;
          if (mutation.addedNodes.length === 0) {
            threadNeedsFullRefresh = true;
          }
        }
        if (
          !touchesPostArea &&
          mutation.target instanceof Element &&
          mutationTouchesSelector(mutation.target, postMutationSelector)
        ) {
          touchesPostArea = true;
          if (mutation.addedNodes.length === 0) {
            postNeedsFullRefresh = true;
          }
        }
        if (
          mutation.target instanceof Element &&
          mutation.target.matches(quoteMutationSelector)
        ) {
          touchesQuoteArea = true;
          collectMatchesToSet(
            mutation.target,
            quoteScopeSelector,
            addedQuoteScopes,
            observerQuoteScopeSetMaxSize
          );
        }
        if (
          mutation.target instanceof Element &&
          mutation.target.matches(ratingsMutationSelector)
        ) {
          touchesRatingsArea = true;
          collectMatchesToSet(
            mutation.target,
            ratingsScopeSelector,
            addedRatingsScopes,
            observerRatingsScopeSetMaxSize
          );
        }
        if (
          mutation.target instanceof Element &&
          mutation.target.matches(notificationMutationSelector)
        ) {
          touchesNotificationArea = true;
          collectMatchesToSet(
            mutation.target,
            notificationScopeSelector,
            addedNotificationScopes,
            observerNotificationScopeSetMaxSize
          );
        }
        mutation.addedNodes.forEach((node) => inspectNode(node, { isRemoved: false }));
        mutation.removedNodes.forEach((node) => inspectNode(node, { isRemoved: true }));
      });

      const addedQuoteScopesOverflow =
        addedQuoteScopes.size > OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT;
      const addedRatingsScopesOverflow =
        addedRatingsScopes.size > OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT;
      const addedNotificationScopesOverflow =
        addedNotificationScopes.size >
        OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT;

      return {
        touchesThreadArea,
        touchesPostArea,
        shouldForceFullApply,
        threadNeedsFullRefresh,
        postNeedsFullRefresh,
        touchesQuoteArea,
        touchesRatingsArea,
        touchesNotificationArea,
        addedThreadRows,
        addedPostTables,
        addedQuoteScopes,
        addedRatingsScopes,
        addedNotificationScopes,
        addedQuoteScopesOverflow,
        addedRatingsScopesOverflow,
        addedNotificationScopesOverflow,
      };
    };
    const mergePendingScopedNodesWithLimit = (
      pendingSet,
      incomingSet,
      limit,
      hasOverflow
    ) => {
      if (hasOverflow) {
        return true;
      }
      for (const node of incomingSet) {
        pendingSet.add(node);
        if (pendingSet.size > limit) {
          pendingSet.clear();
          return true;
        }
      }
      return false;
    };
    const s1pProjectPendingMutationChanges = () =>
      s1pPageEnhancementProjection.project({
        type: "mutation",
        settings: getSettings(),
        forceFull: observerRequireFullApply,
        refresh: {
          navbar: observerPendingNavReinit,
          threads: observerPendingThreadRefresh,
          posts: observerPendingPostRefresh,
          quotes: observerPendingQuoteRefresh,
          ratings: observerPendingRatingsRefresh,
          notifications: observerPendingNotificationRefresh,
        },
        scopes: {
          threadRows: observerPendingThreadRows,
          postTables: observerPendingPostTables,
          quoteScopes: observerPendingQuoteScopes,
          ratingsScopes: observerPendingRatingsScopes,
          notificationScopes: observerPendingNotificationScopes,
        },
        scopeSafety: {
          threadRequiresFull: observerPendingThreadNeedsFullRefresh,
          postRequiresFull: observerPendingPostNeedsFullRefresh,
          quoteOverflow: observerPendingQuoteScopesOverflow,
          ratingsOverflow: observerPendingRatingsScopesOverflow,
          notificationOverflow: observerPendingNotificationScopesOverflow,
        },
      });

    const observerCallback = (mutationList = []) => {
      if (observerIsApplying) {
        return;
      }

      observerPendingNavReinit =
        observerPendingNavReinit || !document.getElementById("s1p-nav-link");
      const mutationFlags = classifyMutationBatch(mutationList);
      observerPendingThreadRefresh =
        observerPendingThreadRefresh || mutationFlags.touchesThreadArea;
      observerPendingPostRefresh =
        observerPendingPostRefresh || mutationFlags.touchesPostArea;
      observerRequireFullApply =
        observerRequireFullApply ||
        mutationFlags.shouldForceFullApply;
      observerPendingThreadNeedsFullRefresh =
        observerPendingThreadNeedsFullRefresh ||
        mutationFlags.threadNeedsFullRefresh;
      observerPendingPostNeedsFullRefresh =
        observerPendingPostNeedsFullRefresh ||
        mutationFlags.postNeedsFullRefresh;
      observerPendingQuoteRefresh =
        observerPendingQuoteRefresh || mutationFlags.touchesQuoteArea;
      observerPendingRatingsRefresh =
        observerPendingRatingsRefresh || mutationFlags.touchesRatingsArea;
      observerPendingNotificationRefresh =
        observerPendingNotificationRefresh || mutationFlags.touchesNotificationArea;
      for (const row of mutationFlags.addedThreadRows) {
        observerPendingThreadRows.add(row);
        if (observerPendingThreadRows.size >= observerThreadSetMaxSize) {
          break;
        }
      }
      for (const table of mutationFlags.addedPostTables) {
        observerPendingPostTables.add(table);
        if (observerPendingPostTables.size >= observerPostSetMaxSize) {
          break;
        }
      }
      if (mutationFlags.addedQuoteScopesOverflow) {
        observerPendingQuoteScopesOverflow = true;
        observerPendingQuoteScopes.clear();
      } else {
        observerPendingQuoteScopesOverflow = mergePendingScopedNodesWithLimit(
          observerPendingQuoteScopes,
          mutationFlags.addedQuoteScopes,
          OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT,
          observerPendingQuoteScopesOverflow
        );
      }
      if (mutationFlags.addedRatingsScopesOverflow) {
        observerPendingRatingsScopesOverflow = true;
        observerPendingRatingsScopes.clear();
      } else {
        observerPendingRatingsScopesOverflow = mergePendingScopedNodesWithLimit(
          observerPendingRatingsScopes,
          mutationFlags.addedRatingsScopes,
          OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT,
          observerPendingRatingsScopesOverflow
        );
      }
      if (mutationFlags.addedNotificationScopesOverflow) {
        observerPendingNotificationScopesOverflow = true;
        observerPendingNotificationScopes.clear();
      } else {
        observerPendingNotificationScopesOverflow =
          mergePendingScopedNodesWithLimit(
            observerPendingNotificationScopes,
            mutationFlags.addedNotificationScopes,
            OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT,
            observerPendingNotificationScopesOverflow
          );
      }
      if (
        !observerPendingNavReinit &&
        !observerPendingThreadRefresh &&
        !observerPendingPostRefresh &&
        !observerRequireFullApply
      ) {
        return;
      }

      if (observerApplyTimer) {
        clearTimeout(observerApplyTimer);
      }

      observerApplyTimer = setTimeout(() => {
        observerApplyTimer = null;
        observerIsApplying = true;
        observer.disconnect();
        try {
          s1pProjectPendingMutationChanges();
        } finally {
          observerPendingNavReinit = false;
          observerPendingThreadRefresh = false;
          observerPendingPostRefresh = false;
          observerRequireFullApply = false;
          observerPendingThreadRows.clear();
          observerPendingPostTables.clear();
          observerPendingThreadNeedsFullRefresh = false;
          observerPendingPostNeedsFullRefresh = false;
          observerPendingQuoteRefresh = false;
          observerPendingRatingsRefresh = false;
          observerPendingNotificationRefresh = false;
          observerPendingQuoteScopes.clear();
          observerPendingRatingsScopes.clear();
          observerPendingNotificationScopes.clear();
          observerPendingQuoteScopesOverflow = false;
          observerPendingRatingsScopesOverflow = false;
          observerPendingNotificationScopesOverflow = false;
          const watchTarget = resolveObserverWatchTarget();
          observer.observe(watchTarget, { childList: true, subtree: true });
          observerIsApplying = false;
        }
      }, DOM_OBSERVER_DEBOUNCE_MS);
    };

    await runInitializationPhase(
      S1P_INIT_PHASES.CONTENT_READY,
      [
        {
          name: "create DOM mutation observer",
          run: () => {
            observer = new MutationObserver(observerCallback);
          },
        },
        {
          name: "apply initial DOM changes",
          run: () => applyChanges(),
        },
        {
          name: "initialize reply-popup image paste compatibility",
          optional: true,
          run: () => initializeReplyPopupImagePaste(),
        },
        {
          name: "initialize advanced editor image paste compatibility",
          optional: true,
          run: () => initializeAdvancedEditorImagePaste(),
        },
        {
          name: "observe forum DOM changes",
          run: () => {
            const watchTarget = resolveObserverWatchTarget();
            observer.observe(watchTarget, { childList: true, subtree: true });
          },
        },
      ],
      initializationContext
    );

    await runInitializationPhase(
      S1P_INIT_PHASES.DEFERRED,
      [
        {
          name: "schedule startup sync flow",
          blocking: false,
          run: (context) => {
            // 初始化完成后再调度启动同步，避免每日首次加载时主流程阻塞。
            s1pSyncSystem.requestSync({
              kind: "startup_flow",
              options: {
                welcomePopupWasShown: context.welcomePopupWasShown,
                shouldTryNuxRecommendation:
                  context.shouldTryNuxRecommendation,
                waitForNuxDetection: context.nuxDetectionPromise,
              },
            });
          },
        },
        {
          name: "auto-show debug panel if enabled",
          optional: true,
          deferToIdle: true,
          run: () => {
            if (isDebugConsolePersistentlyVisible()) {
              initializeDebugUnifiedPanel({ persistVisible: false });
            }
          },
        },
      ],
      initializationContext
    );
  }

  const runS1PlusInitializer = () => {
    s1pInitializeDiagnostics();
    const initStartedAtMs =
      typeof performance !== "undefined" &&
      typeof performance.now === "function"
        ? performance.now()
        : 0;
    // 用 Navigation Timing 把「页面自身加载」与「脚本管理器注入 + 脚本解析」分开：
    // scriptStartMs 以 navigationStart 为原点，单看它无法区分论坛慢还是 S1Plus 慢。
    // 无 Navigation Timing（旧内核/测试环境）时保留 -1，不要编造 0。
    const navigationEntry =
      typeof performance !== "undefined" &&
      typeof performance.getEntriesByType === "function"
        ? performance.getEntriesByType("navigation")?.[0] || null
        : null;
    const domContentLoadedMs = navigationEntry
      ? Math.round(navigationEntry.domContentLoadedEventEnd)
      : -1;
    s1pRecordDiagnosticEvent("initialization.bootstrap_ready", {
      module: "initialization",
      status: "success",
      message: "脚本主体开始执行",
      details: {
        scriptStartMs: Math.round(s1pBootstrapStartedAtMs),
        initStartMs: Math.round(initStartedAtMs),
        moduleLoadMs: Math.round(initStartedAtMs - s1pBootstrapStartedAtMs),
        domContentLoadedMs,
        tmInjectDelayMs:
          domContentLoadedMs >= 0
            ? Math.round(s1pBootstrapStartedAtMs - domContentLoadedMs)
            : -1,
      },
    });
    initializeReloadScrollRestorationGuard();
    initializePostHashAnchorAlignment();
    const initializationContext = createS1PlusInitializationContext();
    const documentStartPhasePromise = runInitializationPhase(
      S1P_INIT_PHASES.DOCUMENT_START,
      [
        {
          name: "apply early system-blocked post visibility",
          optional: true,
          run: () => hideSystemBlockedPosts(),
        },
        {
          name: "start debug log collector",
          optional: true,
          deferToIdle: true,
          run: () => {
            if (isDebugConsolePersistentlyVisible()) {
              startLogCollector();
            }
          },
        },
      ],
      initializationContext
    );

    waitForDocumentBodyReady()
      .then(() => documentStartPhasePromise)
      .then(() => main(initializationContext))
      .catch((error) => {
        reportInitializationFailureOnce(error);
      });
  };

  return {
    runS1PlusInitializer,
  };
};
