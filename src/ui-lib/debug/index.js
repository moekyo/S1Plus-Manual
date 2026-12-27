export const createUiDebugModule = ({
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
