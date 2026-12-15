import { isObjectRecord, sanitizeRecordObject } from "../../shared/utils.js";
import { hasComparableValueChanged } from "../core-data/index.js";

export const createTitleSyncStatusModule = ({
  AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
  AUTO_SYNC_INDICATOR_PHASE_FAILURE,
  AUTO_SYNC_INDICATOR_PHASE_IDLE,
  AUTO_SYNC_INDICATOR_PHASE_PENDING,
  AUTO_SYNC_INDICATOR_PHASE_RUNNING,
  AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
  AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS,
  AUTO_SYNC_INDICATOR_STATE_KEY,
  BACKGROUND_SYNC_LOCK_KEY,
  BACKGROUND_SYNC_LOCK_TTL_MS,
  BACKGROUND_SYNC_OWNER_ID,
  GLOBAL_SYNC_LOCK_KEY,
  SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE,
  SYNC_LOCK_MODE_BACKGROUND,
  TITLE_SYNC_STATUS_ANIMATION_INTERVAL_MS,
  TITLE_SYNC_STATUS_CONFLICT_TTL_MS,
  TITLE_SYNC_STATUS_CROSS_TAB_EVENT_DEBOUNCE_MS,
  TITLE_SYNC_STATUS_FAILURE_TTL_MS,
  TITLE_SYNC_STATUS_FALLBACK_SIGNAL_KEY,
  TITLE_SYNC_STATUS_HEARTBEAT_MS,
  TITLE_SYNC_STATUS_OWNER_KEY,
  TITLE_SYNC_STATUS_OWNER_LEASE_MS,
  TITLE_SYNC_STATUS_PRESENCE_KEY,
  TITLE_SYNC_STATUS_PRESENCE_REFRESH_MIN_MS,
  TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY,
  TITLE_SYNC_STATUS_PRESENCE_TTL_MS,
  TITLE_SYNC_STATUS_RUNNING_PREFIXES,
  TITLE_SYNC_STATUS_SUCCESS_TTL_MS,
  TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX,
  TITLE_SYNC_STATUS_UNIFIED_STATE_DEBOUNCE_MS,
  getAutoSyncIndicatorResolvedTtlMs,
  getAutoSyncIndicatorWriteInFlightCount,
  getS1pSyncSystem,
  getSettings,
  invalidateAutoSyncIndicatorDisplayPhaseCache,
  isAutoSyncIndicatorResultPhase,
  normalizeAutoSyncIndicatorPhase,
  normalizeAutoSyncIndicatorState,
}) => {
  let interfaceTitleBaseCache = null;
  let lastAppliedCustomTitleSuffix = "";
  let lastAppliedTitleSyncStatusPrefix = "";
  let lastAppliedDocumentTitle = "";
  let documentTitleObserver = null;
  let documentTitleMutationScheduled = false;
  const titleSyncStatusTabCreatedAt = Date.now();
  const titleSyncStatusTabId = `s1p_title_tab_${titleSyncStatusTabCreatedAt}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  const titleSyncStatusOwnerToken = `${titleSyncStatusTabId}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  let titleSyncStatusHeartbeatTimer = null;
  let titleSyncStatusAnimationTimer = null;
  let titleSyncStatusExpiryTimer = null;
  let titleSyncStatusUnifiedStateDebounceTimer = null;
  let titleSyncStatusCrossTabRuntimeDebounceTimer = null;
  let pendingTitleSyncStatusUnifiedStateReason = "";
  let pendingTitleSyncStatusCrossTabRuntimeReason = "";
  let pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh = false;
  const titleSyncStatusRuntimeState = {
    currentPrefix: "",
    animationFrame: 0,
    animationTimerActive: false,
    displayPhase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
    ownerTabId: "",
    hasForegroundTab: false,
    shouldDisplay: false,
    shouldRunAnimationTimer: false,
    storageMode: "",
    lastPresenceWriteAt: 0,
    lastOwnerLeaseRefreshAt: 0,
    isSyncing: false,
    currentTabRecord: null,
    lastPresenceWriteSkippedAt: 0,
  };
  const TITLE_BASE_PATTERN =
    /^(.+?)(?:论坛)?(?:\s*-\s*Stage1st)?\s*-\s*stage1\/s1\s+游戏动漫论坛$/;
  const getTitleSyncStatusTestConstants = () => ({
    AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS,
    BACKGROUND_SYNC_OWNER_ID,
    BACKGROUND_SYNC_LOCK_KEY,
    BACKGROUND_SYNC_LOCK_TTL_MS,
    GLOBAL_SYNC_LOCK_KEY,
    SYNC_LOCK_MODE_BACKGROUND,
    TITLE_SYNC_STATUS_ANIMATION_INTERVAL_MS,
    TITLE_SYNC_STATUS_SUCCESS_TTL_MS,
    TITLE_SYNC_STATUS_FAILURE_TTL_MS,
    TITLE_SYNC_STATUS_CONFLICT_TTL_MS,
    TITLE_SYNC_STATUS_PRESENCE_TTL_MS,
    TITLE_SYNC_STATUS_OWNER_LEASE_MS,
    TITLE_SYNC_STATUS_HEARTBEAT_MS,
    TITLE_SYNC_STATUS_PRESENCE_REFRESH_MIN_MS,
    TITLE_SYNC_STATUS_UNIFIED_STATE_DEBOUNCE_MS,
    TITLE_SYNC_STATUS_CROSS_TAB_EVENT_DEBOUNCE_MS,
    TITLE_SYNC_STATUS_PRESENCE_KEY,
    TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX,
    TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY,
    TITLE_SYNC_STATUS_OWNER_KEY,
  });
  const getTitleSyncStatusPrefixForPhase = (
    phase,
    { animationFrame = titleSyncStatusRuntimeState.animationFrame } = {}
  ) => {
    const normalizedPhase =
      normalizeAutoSyncIndicatorPhase(phase, {
        allowRunning: true,
        allowPending: true,
      }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
    switch (normalizedPhase) {
      case AUTO_SYNC_INDICATOR_PHASE_RUNNING: {
        const frameIndex =
          Math.abs(Math.floor(Number(animationFrame) || 0)) %
          TITLE_SYNC_STATUS_RUNNING_PREFIXES.length;
        return TITLE_SYNC_STATUS_RUNNING_PREFIXES[frameIndex];
      }
      case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
        return "[同步成功]";
      case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
        return "[同步失败]";
      case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
        return "[冲突]";
      case AUTO_SYNC_INDICATOR_PHASE_PENDING:
      case AUTO_SYNC_INDICATOR_PHASE_IDLE:
      default:
        return "";
    }
  };
  const stripLastAppliedTitleSyncStatusPrefix = (
    title,
    prefix = lastAppliedTitleSyncStatusPrefix
  ) => {
    const sourceTitle = String(title || "");
    const candidates = [];
    const explicitPrefix = String(prefix || "").trim();
    if (explicitPrefix) {
      candidates.push(explicitPrefix);
    }
    const lastPrefix = String(lastAppliedTitleSyncStatusPrefix || "").trim();
    if (lastPrefix && !candidates.includes(lastPrefix)) {
      candidates.push(lastPrefix);
    }
    for (const candidate of candidates) {
      if (sourceTitle.startsWith(`${candidate} `)) {
        return sourceTitle.slice(candidate.length + 1);
      }
      if (sourceTitle.startsWith(candidate)) {
        return sourceTitle.slice(candidate.length);
      }
    }
    return sourceTitle;
  };
  const composeDocumentTitle = ({ prefix = "", titleBase = "", suffix = "" } = {}) => {
    const normalizedPrefix = String(prefix || "").trim();
    const normalizedTitleBase = String(titleBase || "");
    const normalizedSuffix = String(suffix || "");
    const titleWithSuffix = `${normalizedTitleBase}${normalizedSuffix}`;
    return normalizedPrefix
      ? `${normalizedPrefix} ${titleWithSuffix}`
      : titleWithSuffix;
  };
  const hasEnabledTitleSyncStatusPath = (settingsSnapshot = {}) =>
    Boolean(
      settingsSnapshot.syncRemoteEnabled === true &&
      settingsSnapshot.syncShowTitleSyncStatus === true
    );
  const isTitleSyncStatusForegroundTab = (tabSnapshot = null) => {
    if (
      tabSnapshot &&
      typeof tabSnapshot === "object" &&
      typeof tabSnapshot.isForeground === "boolean"
    ) {
      return tabSnapshot.isForeground;
    }
    const visibilityState =
      tabSnapshot && typeof tabSnapshot === "object"
        ? tabSnapshot.visibilityState
        : document.visibilityState;
    const hasFocus =
      tabSnapshot && typeof tabSnapshot === "object"
        ? tabSnapshot.hasFocus
        : typeof document.hasFocus === "function" && document.hasFocus();
    return visibilityState === "visible" && hasFocus === true;
  };
  const isCurrentTitleSyncStatusForegroundTab = () => {
    const hasFocus =
      typeof document.hasFocus === "function" && document.hasFocus();
    return document.visibilityState === "visible" && hasFocus === true;
  };
  const canUseTitleSyncStatusGmValueChannel = () =>
    typeof GM_getValue === "function" &&
    typeof GM_setValue === "function" &&
    typeof GM_addValueChangeListener === "function";
  const getTitleSyncStatusLocalStorage = () => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        return window.localStorage;
      }
      if (typeof localStorage !== "undefined") {
        return localStorage;
      }
    } catch (error) {
      return null;
    }
    return null;
  };
  const getTitleSyncStatusStorageMode = () => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      return "gm";
    }
    return getTitleSyncStatusLocalStorage() ? "localStorage" : "none";
  };
  const readTitleSyncStatusStorageValue = (key, fallbackValue = null) => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      return GM_getValue(key, fallbackValue);
    }
    const storage = getTitleSyncStatusLocalStorage();
    if (!storage) {
      return fallbackValue;
    }
    const rawValue = storage.getItem(key);
    if (!rawValue) {
      return fallbackValue;
    }
    try {
      return JSON.parse(rawValue);
    } catch (error) {
      return fallbackValue;
    }
  };
  const writeTitleSyncStatusStorageValue = (key, value) => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      GM_setValue(key, value);
      return true;
    }
    const storage = getTitleSyncStatusLocalStorage();
    if (!storage) {
      return false;
    }
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.warn("S1 Plus: 标题同步状态 fallback 写入失败:", error);
      return false;
    }
  };
  const deleteTitleSyncStatusStorageValue = (key) => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      if (typeof GM_deleteValue === "function") {
        GM_deleteValue(key);
      } else {
        GM_setValue(key, null);
      }
      return true;
    }
    const storage = getTitleSyncStatusLocalStorage();
    if (!storage) {
      return false;
    }
    try {
      storage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  };
  const listTitleSyncStatusStorageKeys = () => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      if (typeof GM_listValues === "function") {
        try {
          return GM_listValues().map((key) => String(key || ""));
        } catch (_) {
          return [];
        }
      }
      return [];
    }
    const storage = getTitleSyncStatusLocalStorage();
    if (!storage || typeof storage.length !== "number") {
      return [];
    }
    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key =
        typeof storage.key === "function" ? storage.key(index) : null;
      if (key) {
        keys.push(String(key));
      }
    }
    return keys;
  };
  const encodeTitleSyncStatusPresenceTabId = (tabId = "") =>
    encodeURIComponent(String(tabId || "").trim());
  const decodeTitleSyncStatusPresenceTabId = (encodedTabId = "") => {
    try {
      return decodeURIComponent(String(encodedTabId || ""));
    } catch (_) {
      return String(encodedTabId || "");
    }
  };
  const getTitleSyncStatusTabPresenceKey = (tabId = "") => {
    const normalizedTabId = String(tabId || "").trim();
    return normalizedTabId
      ? `${TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX}${encodeTitleSyncStatusPresenceTabId(normalizedTabId)}`
      : "";
  };
  const isTitleSyncStatusTabPresenceKey = (key = "") =>
    String(key || "").startsWith(TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX);
  const getTitleSyncStatusTabIdFromPresenceKey = (key = "") => {
    const sourceKey = String(key || "");
    if (!isTitleSyncStatusTabPresenceKey(sourceKey)) {
      return "";
    }
    return decodeTitleSyncStatusPresenceTabId(
      sourceKey.slice(TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX.length)
    );
  };
  const emitTitleSyncStatusPresenceSignal = ({
    reason = "",
    action = "upsert",
    tabId = titleSyncStatusTabId,
    now = Date.now(),
  } = {}) => {
    const signal = {
      version: 1,
      updatedAt: now,
      tabId: String(tabId || ""),
      action: String(action || "upsert"),
      reason: String(reason || ""),
      nonce: Math.random(),
    };
    const didWrite = writeTitleSyncStatusStorageValue(
      TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY,
      signal
    );
    if (!didWrite) {
      emitTitleSyncStatusFallbackSignal(reason || "presence_signal");
    }
    return didWrite;
  };
  const emitTitleSyncStatusFallbackSignal = (reason = "") => {
    if (canUseTitleSyncStatusGmValueChannel()) {
      return false;
    }
    const storage = getTitleSyncStatusLocalStorage();
    if (!storage) {
      return false;
    }
    try {
      storage.setItem(
        TITLE_SYNC_STATUS_FALLBACK_SIGNAL_KEY,
        JSON.stringify({
          ts: Date.now(),
          sender: titleSyncStatusTabId,
          reason: String(reason || ""),
          nonce: Math.random(),
        })
      );
      return true;
    } catch (error) {
      return false;
    }
  };
  const normalizeTitleSyncStatusTabRecord = (tabRecord, fallback = {}) => {
    const source = sanitizeRecordObject(tabRecord);
    const fallbackSource = sanitizeRecordObject(fallback);
    const tabId = String(source.tabId || fallbackSource.tabId || "").trim();
    const createdAt =
      Number(source.createdAt) || Number(fallbackSource.createdAt) || 0;
    const lastSeen =
      Number(source.lastSeen) || Number(fallbackSource.lastSeen) || 0;
    const lastActiveAt =
      Number(source.lastActiveAt) || Number(fallbackSource.lastActiveAt) || 0;
    const syncOwnerId = String(
      source.syncOwnerId || fallbackSource.syncOwnerId || ""
    ).trim();
    const visibilityState = String(
      source.visibilityState || fallbackSource.visibilityState || "hidden"
    );
    const hasFocus =
      typeof source.hasFocus === "boolean"
        ? source.hasFocus
        : fallbackSource.hasFocus === true;
    const isForeground =
      typeof source.isForeground === "boolean"
        ? source.isForeground
        : visibilityState === "visible" && hasFocus === true;
    return {
      tabId,
      createdAt,
      lastSeen,
      lastActiveAt,
      syncOwnerId,
      visibilityState,
      hasFocus,
      isForeground,
    };
  };
  const normalizeTitleSyncStatusPresenceState = (value = null) => {
    const source = sanitizeRecordObject(value);
    const rawTabs = Array.isArray(value)
      ? value
      : Array.isArray(source.tabs)
        ? source.tabs
        : isObjectRecord(source.tabs)
          ? Object.values(source.tabs)
          : [];
    const tabs = {};
    rawTabs.forEach((rawTab) => {
      const tab = normalizeTitleSyncStatusTabRecord(rawTab);
      if (tab.tabId) {
        tabs[tab.tabId] = tab;
      }
    });
    return {
      version: 1,
      updatedAt: Number(source.updatedAt) || 0,
      tabs,
    };
  };
  const normalizeTitleSyncStatusOwnerState = (value = null) => {
    const source = sanitizeRecordObject(value);
    return {
      tabId: String(source.tabId || "").trim(),
      leaseUntil: Number(source.leaseUntil) || 0,
      updatedAt: Number(source.updatedAt) || 0,
      token: String(source.token || "").trim(),
      generation: Math.max(0, Math.floor(Number(source.generation) || 0)),
    };
  };
  const readTitleSyncStatusPartitionedPresenceTabs = () => {
    const tabs = {};
    listTitleSyncStatusStorageKeys().forEach((key) => {
      if (!isTitleSyncStatusTabPresenceKey(key)) {
        return;
      }
      const fallbackTabId = getTitleSyncStatusTabIdFromPresenceKey(key);
      const tab = normalizeTitleSyncStatusTabRecord(
        readTitleSyncStatusStorageValue(key, null),
        { tabId: fallbackTabId }
      );
      if (tab.tabId) {
        tabs[tab.tabId] = tab;
      }
    });
    return tabs;
  };
  const getTitleSyncStatusPresenceState = () => {
    const legacyState = normalizeTitleSyncStatusPresenceState(
      readTitleSyncStatusStorageValue(TITLE_SYNC_STATUS_PRESENCE_KEY, null)
    );
    const partitionedTabs = readTitleSyncStatusPartitionedPresenceTabs();
    const tabs = {
      ...legacyState.tabs,
      ...partitionedTabs,
    };
    return {
      version: 2,
      updatedAt: Math.max(
        Number(legacyState.updatedAt) || 0,
        ...Object.values(tabs).map((tab) => Number(tab.lastSeen) || 0)
      ),
      tabs,
    };
  };
  const getTitleSyncStatusOwnerState = () =>
    normalizeTitleSyncStatusOwnerState(
      readTitleSyncStatusStorageValue(TITLE_SYNC_STATUS_OWNER_KEY, null)
    );
  const getCurrentTitleSyncStatusTabRecord = (
    now = Date.now(),
    previousTabRecord = null
  ) => {
    const hasFocus =
      typeof document.hasFocus === "function" ? document.hasFocus() : false;
    const previousTab = normalizeTitleSyncStatusTabRecord(previousTabRecord);
    const isForeground = isCurrentTitleSyncStatusForegroundTab();
    return {
      tabId: titleSyncStatusTabId,
      createdAt: titleSyncStatusTabCreatedAt,
      lastSeen: now,
      lastActiveAt:
        isForeground || previousTab.isForeground === true
          ? now
          : previousTab.lastActiveAt || 0,
      syncOwnerId: BACKGROUND_SYNC_OWNER_ID,
      visibilityState: String(document.visibilityState || "hidden"),
      hasFocus,
      isForeground,
    };
  };
  const getTitleSyncStatusPresenceWriteSignature = (tabRecord = null) => {
    const tab = normalizeTitleSyncStatusTabRecord(tabRecord);
    return [
      String(tab.visibilityState || "hidden"),
      tab.hasFocus === true ? "1" : "0",
      tab.isForeground === true ? "1" : "0",
    ].join("|");
  };
  const shouldWriteCurrentTitleSyncStatusPresence = ({
    currentTabRecord = null,
    previousTabRecord = null,
    remove = false,
    force = false,
    now = Date.now(),
  } = {}) => {
    const previousTab = normalizeTitleSyncStatusTabRecord(previousTabRecord);
    if (force) {
      return true;
    }
    if (remove) {
      return Boolean(previousTab.tabId);
    }

    const currentTab = normalizeTitleSyncStatusTabRecord(currentTabRecord);
    if (!currentTab.tabId) {
      return false;
    }
    if (!previousTab.tabId || previousTab.tabId !== currentTab.tabId) {
      return true;
    }
    if (
      getTitleSyncStatusPresenceWriteSignature(currentTab) !==
      getTitleSyncStatusPresenceWriteSignature(previousTab)
    ) {
      return true;
    }
    return (
      now - previousTab.lastSeen >= TITLE_SYNC_STATUS_PRESENCE_REFRESH_MIN_MS
    );
  };
  const pruneTitleSyncStatusPresenceTabs = (tabs = {}, now = Date.now()) => {
    const nextTabs = {};
    Object.values(tabs).forEach((rawTab) => {
      const tab = normalizeTitleSyncStatusTabRecord(rawTab);
      if (
        tab.tabId &&
        tab.lastSeen > 0 &&
        now - tab.lastSeen <= TITLE_SYNC_STATUS_PRESENCE_TTL_MS
      ) {
        nextTabs[tab.tabId] = tab;
      }
    });
    return nextTabs;
  };
  let lastTitleSyncStatusPresenceGcAt = 0;
  const deleteExpiredTitleSyncStatusPresenceRecords = (now = Date.now()) => {
    if (now - lastTitleSyncStatusPresenceGcAt < TITLE_SYNC_STATUS_PRESENCE_TTL_MS) {
      return 0;
    }
    lastTitleSyncStatusPresenceGcAt = now;
    let deletedCount = 0;
    listTitleSyncStatusStorageKeys().forEach((key) => {
      if (!isTitleSyncStatusTabPresenceKey(key)) {
        return;
      }
      const tab = normalizeTitleSyncStatusTabRecord(
        readTitleSyncStatusStorageValue(key, null),
        { tabId: getTitleSyncStatusTabIdFromPresenceKey(key) }
      );
      if (
        tab.tabId &&
        tab.tabId !== titleSyncStatusTabId &&
        (!tab.lastSeen ||
          now - tab.lastSeen > TITLE_SYNC_STATUS_PRESENCE_TTL_MS * 2)
      ) {
        if (deleteTitleSyncStatusStorageValue(key)) {
          deletedCount += 1;
        }
      }
    });
    return deletedCount;
  };
  const writeTitleSyncStatusAggregatePresenceRecord = (
    tabRecord,
    { remove = false, now = Date.now() } = {}
  ) => {
    const aggregateState = normalizeTitleSyncStatusPresenceState(
      readTitleSyncStatusStorageValue(TITLE_SYNC_STATUS_PRESENCE_KEY, null)
    );
    const tabs = pruneTitleSyncStatusPresenceTabs(aggregateState.tabs, now);
    const normalizedTab = normalizeTitleSyncStatusTabRecord(tabRecord, {
      tabId: titleSyncStatusTabId,
    });
    if (remove) {
      delete tabs[titleSyncStatusTabId];
    } else if (normalizedTab.tabId) {
      tabs[normalizedTab.tabId] = normalizedTab;
    }
    return writeTitleSyncStatusStorageValue(TITLE_SYNC_STATUS_PRESENCE_KEY, {
      version: 2,
      updatedAt: now,
      tabs,
    });
  };
  const writeCurrentTitleSyncStatusPresence = ({
    remove = false,
    reason = "",
    force = false,
  } = {}) => {
    const now = Date.now();
    const presenceKey = getTitleSyncStatusTabPresenceKey(titleSyncStatusTabId);
    const rawPreviousTabRecord = readTitleSyncStatusStorageValue(
      presenceKey,
      null
    );
    const previousTabRecord = rawPreviousTabRecord
      ? normalizeTitleSyncStatusTabRecord(rawPreviousTabRecord, {
          tabId: titleSyncStatusTabId,
        })
      : null;
    const currentTabRecord = getCurrentTitleSyncStatusTabRecord(
      now,
      previousTabRecord
    );
    titleSyncStatusRuntimeState.currentTabRecord = currentTabRecord;
    const buildLocalPresenceResult = () => ({
      version: 2,
      updatedAt: now,
      tabs: remove ? {} : { [titleSyncStatusTabId]: currentTabRecord },
    });
    const shouldWrite = shouldWriteCurrentTitleSyncStatusPresence({
      currentTabRecord,
      previousTabRecord,
      remove,
      force,
      now,
    });
    if (!shouldWrite) {
      titleSyncStatusRuntimeState.lastPresenceWriteSkippedAt = now;
      return buildLocalPresenceResult();
    }
    let didWrite = false;
    if (remove) {
      didWrite = deleteTitleSyncStatusStorageValue(presenceKey);
    } else {
      didWrite = writeTitleSyncStatusStorageValue(
        presenceKey,
        currentTabRecord
      );
    }
    if (didWrite) {
      writeTitleSyncStatusAggregatePresenceRecord(currentTabRecord, {
        remove,
        now,
      });
      titleSyncStatusRuntimeState.lastPresenceWriteAt = now;
      emitTitleSyncStatusPresenceSignal({
        reason: reason || "presence",
        action: remove ? "remove" : "upsert",
        tabId: titleSyncStatusTabId,
        now,
      });
      deleteExpiredTitleSyncStatusPresenceRecords(now);
    }
    return buildLocalPresenceResult();
  };
  const writeTitleSyncStatusOwnerLease = (
    now = Date.now(),
    { force = false, reason = "", allowExistingOwnerOverride = false } = {}
  ) => {
    const currentOwner = getTitleSyncStatusOwnerState();
    if (
      currentOwner.tabId &&
      currentOwner.tabId !== titleSyncStatusTabId &&
      currentOwner.leaseUntil > now &&
      !allowExistingOwnerOverride
    ) {
      return currentOwner;
    }
    const currentOwnerIsThisContext =
      currentOwner.tabId === titleSyncStatusTabId &&
      (!currentOwner.token || currentOwner.token === titleSyncStatusOwnerToken);
    const remainingMs = currentOwnerIsThisContext
      ? currentOwner.leaseUntil - now
      : 0;
    if (!force && remainingMs > TITLE_SYNC_STATUS_OWNER_LEASE_MS / 2) {
      return currentOwner;
    }
    const nextOwner = {
      tabId: titleSyncStatusTabId,
      leaseUntil: now + TITLE_SYNC_STATUS_OWNER_LEASE_MS,
      updatedAt: now,
      token: titleSyncStatusOwnerToken,
      generation: (currentOwner.generation || 0) + 1,
    };
    const didWrite = writeTitleSyncStatusStorageValue(
      TITLE_SYNC_STATUS_OWNER_KEY,
      nextOwner
    );
    if (didWrite) {
      titleSyncStatusRuntimeState.lastOwnerLeaseRefreshAt = now;
      emitTitleSyncStatusFallbackSignal("owner");
    }
    const verifiedOwner = getTitleSyncStatusOwnerState();
    if (
      verifiedOwner.tabId !== titleSyncStatusTabId ||
      verifiedOwner.token !== titleSyncStatusOwnerToken ||
      verifiedOwner.generation !== nextOwner.generation
    ) {
      return verifiedOwner;
    }
    return verifiedOwner;
  };
  const releaseTitleSyncStatusOwnerLease = () => {
    const owner = getTitleSyncStatusOwnerState();
    if (owner.tabId && owner.tabId !== titleSyncStatusTabId) {
      return false;
    }
    if (owner.token && owner.token !== titleSyncStatusOwnerToken) {
      return false;
    }
    if (!owner.tabId) {
      return false;
    }
    const didDelete = deleteTitleSyncStatusStorageValue(TITLE_SYNC_STATUS_OWNER_KEY);
    if (didDelete) {
      emitTitleSyncStatusFallbackSignal("owner_release");
    }
    return didDelete;
  };
  const isTitleSyncStatusLeaseWorthyPhase = (phase) => {
    const normalizedPhase =
      normalizeAutoSyncIndicatorPhase(phase, {
        allowRunning: true,
        allowPending: true,
      }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
    return Boolean(getTitleSyncStatusPrefixForPhase(normalizedPhase));
  };
  const resolveTitleSyncStatusTabDisplayDecision = ({
    currentTabId = "",
    tabs = [],
    state = null,
    settings = {},
    now = Date.now(),
    previousOwner = null,
    animationFrame = 0,
  } = {}) => {
    const normalizedCurrentTabId = String(currentTabId || "");
    const stateRecord =
      state && typeof state === "object" && !Array.isArray(state) ? state : {};
    const liveTabs = (Array.isArray(tabs) ? tabs : [])
      .map((tab) => {
        const tabRecord =
          tab && typeof tab === "object" && !Array.isArray(tab) ? tab : {};
        const tabId = String(tabRecord.tabId || "");
        return {
          ...tabRecord,
          tabId,
          createdAt: Number(tabRecord.createdAt) || 0,
          lastSeen: Number(tabRecord.lastSeen) || 0,
          lastActiveAt: Number(tabRecord.lastActiveAt) || 0,
          syncOwnerId: String(tabRecord.syncOwnerId || "").trim(),
        };
      })
      .filter(
        (tab) =>
          tab.tabId &&
          now - tab.lastSeen <= TITLE_SYNC_STATUS_PRESENCE_TTL_MS
      )
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return a.createdAt - b.createdAt;
        }
        return a.tabId.localeCompare(b.tabId);
      });
    const hasForegroundTab = liveTabs.some(isTitleSyncStatusForegroundTab);
    const previousOwnerTabId = String(previousOwner?.tabId || "");
    const previousOwnerLeaseUntil = Number(previousOwner?.leaseUntil) || 0;
    const previousOwnerStillLive = liveTabs.some(
      (tab) => tab.tabId === previousOwnerTabId
    );
    const displayPhase =
      normalizeAutoSyncIndicatorPhase(stateRecord.displayPhase, {
        allowRunning: true,
        allowPending: true,
      }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
    const displayIsRunning =
      displayPhase === AUTO_SYNC_INDICATOR_PHASE_RUNNING;
    const displayIsResultPhase = isAutoSyncIndicatorResultPhase(displayPhase);
    const displayLiveRunnerOwnerId = String(
      stateRecord.displayLiveRunnerOwnerId || ""
    ).trim();
    const liveRunnerTab =
      displayIsRunning && displayLiveRunnerOwnerId
        ? liveTabs.find((tab) => tab.syncOwnerId === displayLiveRunnerOwnerId)
        : null;
    const hasVerifiedLiveRunner = !displayIsRunning || Boolean(liveRunnerTab);
    const ownerPreferredTabs = [...liveTabs].sort((a, b) => {
      if (a.lastActiveAt !== b.lastActiveAt) {
        return b.lastActiveAt - a.lastActiveAt;
      }
      if (a.createdAt !== b.createdAt) {
        return b.createdAt - a.createdAt;
      }
      return a.tabId.localeCompare(b.tabId);
    });
    const preferredOwnerTabId = ownerPreferredTabs[0]?.tabId || "";
    const previousOwnerCanKeepLease = Boolean(
      previousOwnerTabId &&
        previousOwnerStillLive &&
        previousOwnerLeaseUntil > now
    );
    let ownerCandidates = ownerPreferredTabs;
    if (
      previousOwnerTabId &&
      previousOwnerTabId === preferredOwnerTabId &&
      !previousOwnerCanKeepLease
    ) {
      // The expired preferred owner may renew only from its own tab. Other tabs
      // skip it so a throttled/stalled owner can be taken over quickly.
      ownerCandidates = liveTabs.filter(
        (tab) =>
          tab.tabId !== previousOwnerTabId ||
          tab.tabId === normalizedCurrentTabId
      );
      ownerCandidates = ownerCandidates.sort((a, b) => {
        if (a.lastActiveAt !== b.lastActiveAt) {
          return b.lastActiveAt - a.lastActiveAt;
        }
        if (a.createdAt !== b.createdAt) {
          return b.createdAt - a.createdAt;
        }
        return a.tabId.localeCompare(b.tabId);
      });
      if (ownerCandidates.length === 0) {
        ownerCandidates = ownerPreferredTabs;
      }
    }
    const ownerTabId =
      displayIsRunning
        ? liveRunnerTab?.tabId || ""
        : previousOwnerCanKeepLease
          ? previousOwnerTabId
          : ownerCandidates[0]?.tabId || normalizedCurrentTabId;
    const rawPrefix = hasVerifiedLiveRunner
      ? getTitleSyncStatusPrefixForPhase(displayPhase, {
          animationFrame,
        })
      : "";
    const canRefreshOwnerLease = Boolean(
      rawPrefix && (!displayIsRunning || liveRunnerTab)
    );
    const isCurrentTabSelectedOwner = Boolean(
      normalizedCurrentTabId && normalizedCurrentTabId === ownerTabId
    );
    const allowOwnerLeaseHandoff = Boolean(
      canRefreshOwnerLease &&
        isCurrentTabSelectedOwner &&
        !hasForegroundTab &&
        (displayIsRunning ||
          (displayIsResultPhase &&
            (!previousOwnerTabId ||
              !previousOwnerStillLive ||
              previousOwnerLeaseUntil <= now)))
    );
    const allowExistingOwnerOverride = Boolean(
      allowOwnerLeaseHandoff &&
        ((displayIsRunning && liveRunnerTab?.tabId === normalizedCurrentTabId) ||
          (displayIsResultPhase &&
            previousOwnerTabId &&
            !previousOwnerStillLive))
    );
    const ownerLeaseOverrideTabId =
      allowExistingOwnerOverride && !displayIsRunning ? previousOwnerTabId : "";
    const shouldDisplay = Boolean(
      hasEnabledTitleSyncStatusPath(settings) &&
      rawPrefix &&
      !hasForegroundTab &&
      normalizedCurrentTabId &&
      normalizedCurrentTabId === ownerTabId
    );
    return {
      shouldDisplay,
      shouldRunAnimationTimer:
        shouldDisplay && displayPhase === AUTO_SYNC_INDICATOR_PHASE_RUNNING,
      ownerTabId,
      displayPhase,
      prefix: shouldDisplay ? rawPrefix : "",
      hasForegroundTab,
      canRefreshOwnerLease,
      allowOwnerLeaseHandoff,
      allowExistingOwnerOverride,
      ownerLeaseOverrideTabId,
    };
  };
  const getCurrentTitleSyncStatusPrefix = () => {
    if (!hasEnabledTitleSyncStatusPath(getSettings())) {
      return "";
    }
    return String(titleSyncStatusRuntimeState.currentPrefix || "");
  };
  const getTitleSyncStatusRuntimeStateForTest = () => ({
    ...titleSyncStatusRuntimeState,
    lastAppliedTitleSyncStatusPrefix,
  });
  const isGenericStage1TitleBase = (value) => {
    const rawTitle = String(value || "").trim();
    if (!rawTitle) {
      return false;
    }
    const normalized = rawTitle
      .replace(/stage1\/s1\s*游戏动漫论坛/gi, "")
      .replace(/stage1st(?:论坛)?/gi, "")
      .replace(/s1(?:\s*论坛)?/gi, "")
      .replace(/论坛/g, "")
      .replace(/[\s\-–—:：·|]+/g, "");
    return normalized === "";
  };
  const getThreadTitleBaseFromDocument = () => {
    try {
      const subjectEl = document.querySelector?.("#thread_subject");
      const subject = String(subjectEl?.textContent || "").trim();
      if (!subject) {
        return "";
      }
      let forumName = "";
      let crumbLinks = document.querySelectorAll?.("#pt .z a") || [];
      if (!crumbLinks.length) {
        crumbLinks = document.querySelectorAll?.("#pt a") || [];
      }
      for (const link of Array.from(crumbLinks)) {
        const href = String(link?.getAttribute?.("href") || "");
        const text = String(link?.textContent || "").trim();
        if (!text) {
          continue;
        }
        if (
          /(?:^|[?&])mod=forumdisplay\b/i.test(href) ||
          /(?:^|\/)forum-\d+-\d+\.html/i.test(href)
        ) {
          if (!isGenericStage1TitleBase(text)) {
            forumName = text;
            break;
          }
        }
      }
      return forumName && forumName !== subject
        ? `${subject} - ${forumName}`
        : subject;
    } catch (error) {
      return "";
    }
  };
  const stripExternalTitlePrefix = (value) =>
    String(value || "").replace(/^(?:\(\d+\)|\[\d+\])\s*/, "");
  const stripExternalTitlePrefixWithDom = (value, domThreadBase) => {
    const rawValue = String(value || "");
    const strippedValue = stripExternalTitlePrefix(rawValue);
    if (strippedValue === rawValue || !domThreadBase) {
      return strippedValue;
    }
    const rawMatchesDom =
      rawValue === domThreadBase ||
      rawValue.startsWith(`${domThreadBase} - `) ||
      domThreadBase.startsWith(`${rawValue} - `);
    if (rawMatchesDom) {
      return rawValue;
    }
    const strippedMatchesDom =
      strippedValue === domThreadBase ||
      strippedValue.startsWith(`${domThreadBase} - `) ||
      domThreadBase.startsWith(`${strippedValue} - `);
    return strippedMatchesDom ? strippedValue : rawValue;
  };
  const resolveKnownTitleBase = ({
    candidateBase,
    cachedBase,
    cachedIsGeneric,
    domThreadBase,
  }) => {
    if (cachedBase && !cachedIsGeneric) {
      if (candidateBase === cachedBase) {
        return cachedBase;
      }
      const cachedIsPartial = !cachedBase.includes(" - ");
      if (
        cachedIsPartial &&
        (candidateBase.startsWith(`${cachedBase} - `) ||
          candidateBase.endsWith(` - ${cachedBase}`))
      ) {
        return candidateBase;
      }
      if (domThreadBase) {
        if (domThreadBase === candidateBase) {
          return candidateBase;
        }
        if (domThreadBase.startsWith(`${candidateBase} - `)) {
          return domThreadBase;
        }
        if (domThreadBase.startsWith(`${cachedBase} - `)) {
          return domThreadBase;
        }
      }
      return cachedBase;
    }
    if (domThreadBase) {
      if (domThreadBase === candidateBase) {
        return candidateBase;
      }
      if (domThreadBase.startsWith(`${candidateBase} - `)) {
        return domThreadBase;
      }
      if (candidateBase.startsWith(`${domThreadBase} - `)) {
        return candidateBase;
      }
    }
    return candidateBase;
  };

  const resolveInterfaceTitleBase = () => {
    const rawTitle = String(document.title || "");
    const currentTitle = stripLastAppliedTitleSyncStatusPrefix(rawTitle);
    const cachedBase = interfaceTitleBaseCache;
    const cachedIsGeneric = isGenericStage1TitleBase(cachedBase);
    if (cachedBase && rawTitle === lastAppliedDocumentTitle && !cachedIsGeneric) {
      return cachedBase;
    }
    const domThreadBase = getThreadTitleBaseFromDocument();
    const useDomIfCompatible = () => {
      if (!domThreadBase) {
        return "";
      }
      if (
        !cachedBase ||
        cachedIsGeneric ||
        domThreadBase === cachedBase ||
        domThreadBase.startsWith(`${cachedBase} - `) ||
        domThreadBase.endsWith(` - ${cachedBase}`)
      ) {
        interfaceTitleBaseCache = domThreadBase;
        return domThreadBase;
      }
      return "";
    };
    const matched = currentTitle.match(TITLE_BASE_PATTERN);
    if (matched && matched[1]) {
      const matchedBase = stripExternalTitlePrefixWithDom(
        matched[1],
        domThreadBase
      );
      if (isGenericStage1TitleBase(matchedBase)) {
        const domBase = useDomIfCompatible();
        if (domBase) {
          return domBase;
        }
        if (cachedBase && !cachedIsGeneric) {
          return cachedBase;
        }
        interfaceTitleBaseCache = matchedBase;
        return interfaceTitleBaseCache;
      }
      interfaceTitleBaseCache = resolveKnownTitleBase({
        candidateBase: matchedBase,
        cachedBase,
        cachedIsGeneric,
        domThreadBase,
      });
      return interfaceTitleBaseCache;
    }
    if (
      lastAppliedCustomTitleSuffix &&
      currentTitle.endsWith(lastAppliedCustomTitleSuffix)
    ) {
      const strippedRawTitle = currentTitle.slice(
        0,
        -lastAppliedCustomTitleSuffix.length
      );
      const strippedTitle = stripExternalTitlePrefixWithDom(
        strippedRawTitle,
        domThreadBase
      );
      if (strippedTitle) {
        if (isGenericStage1TitleBase(strippedTitle)) {
          const domBase = useDomIfCompatible();
          if (domBase) {
            return domBase;
          }
          if (cachedBase && !cachedIsGeneric) {
            return cachedBase;
          }
          interfaceTitleBaseCache = strippedTitle;
          return interfaceTitleBaseCache;
        }
        const strippedMatch = strippedTitle.match(TITLE_BASE_PATTERN);
        if (strippedMatch && strippedMatch[1]) {
          const nestedBase = stripExternalTitlePrefixWithDom(
            strippedMatch[1],
            domThreadBase
          );
          if (!isGenericStage1TitleBase(nestedBase)) {
            interfaceTitleBaseCache = resolveKnownTitleBase({
              candidateBase: nestedBase,
              cachedBase,
              cachedIsGeneric,
              domThreadBase,
            });
            return interfaceTitleBaseCache;
          }
        }
        if (cachedBase && !cachedIsGeneric) {
          if (strippedTitle === cachedBase) {
            const domBase = useDomIfCompatible();
            if (domBase) {
              return domBase;
            }
            return cachedBase;
          }
          const domBase = useDomIfCompatible();
          if (domBase) {
            return domBase;
          }
          return cachedBase;
        }
        interfaceTitleBaseCache = resolveKnownTitleBase({
          candidateBase: strippedTitle,
          cachedBase,
          cachedIsGeneric,
          domThreadBase,
        });
        return interfaceTitleBaseCache;
      }
    }
    if (!currentTitle) {
      return cachedBase || "";
    }
    const normalizedCurrentTitle = stripExternalTitlePrefix(currentTitle);
    if (
      isGenericStage1TitleBase(currentTitle) ||
      isGenericStage1TitleBase(normalizedCurrentTitle)
    ) {
      const domBase = useDomIfCompatible();
      if (domBase) {
        return domBase;
      }
      if (cachedBase && !cachedIsGeneric) {
        return cachedBase;
      }
      interfaceTitleBaseCache = normalizedCurrentTitle || currentTitle;
      return interfaceTitleBaseCache;
    }
    if (cachedBase && !cachedIsGeneric) {
      return cachedBase;
    }
    interfaceTitleBaseCache = normalizedCurrentTitle || currentTitle;
    return interfaceTitleBaseCache;
  };

  const stripTitleDecorations = (value) => {
    let result = String(value || "");
    for (let index = 0; index < 3; index += 1) {
      const previous = result;
      result = stripLastAppliedTitleSyncStatusPrefix(result);
      result = stripExternalTitlePrefix(result);
      if (
        lastAppliedCustomTitleSuffix &&
        result.endsWith(lastAppliedCustomTitleSuffix)
      ) {
        result = result.slice(0, -lastAppliedCustomTitleSuffix.length);
      }
      if (result === previous) {
        break;
      }
    }
    return result;
  };
  const isTitleBaseCompatibleWithKnownState = (candidateBase) => {
    if (!candidateBase || isGenericStage1TitleBase(candidateBase)) {
      return false;
    }
    const knownBase = interfaceTitleBaseCache;
    if (!knownBase || isGenericStage1TitleBase(knownBase)) {
      return true;
    }
    if (
      candidateBase === knownBase ||
      candidateBase.startsWith(`${knownBase} - `) ||
      candidateBase.endsWith(` - ${knownBase}`)
    ) {
      return true;
    }
    const domThreadBase = getThreadTitleBaseFromDocument();
    if (!domThreadBase) {
      return false;
    }
    return (
      candidateBase === domThreadBase ||
      candidateBase.startsWith(`${domThreadBase} - `) ||
      domThreadBase.startsWith(`${candidateBase} - `)
    );
  };
  const shouldRestoreAfterExternalTitleChange = (title) => {
    const candidateTitle = stripTitleDecorations(title);
    if (!candidateTitle) {
      return false;
    }
    if (isGenericStage1TitleBase(candidateTitle)) {
      return true;
    }
    const matched = candidateTitle.match(TITLE_BASE_PATTERN);
    if (matched && matched[1]) {
      return isTitleBaseCompatibleWithKnownState(
        stripExternalTitlePrefix(matched[1])
      );
    }
    return isTitleBaseCompatibleWithKnownState(candidateTitle);
  };

  const disconnectDocumentTitleObserver = () => {
    if (documentTitleObserver) {
      try {
        documentTitleObserver.disconnect();
      } catch (error) { }
    }
    documentTitleObserver = null;
    documentTitleMutationScheduled = false;
  };
  const ensureDocumentTitleObserver = () => {
    if (documentTitleObserver) {
      return;
    }
    if (typeof MutationObserver !== "function") {
      return;
    }
    const head =
      document.head ||
      document.querySelector?.("head") ||
      document.documentElement;
    if (!head || typeof head.getAttribute !== "function") {
      return;
    }
    try {
      documentTitleObserver = new MutationObserver(() => {
        if (documentTitleMutationScheduled) {
          return;
        }
        const currentTitle = String(document.title || "");
        if (currentTitle === lastAppliedDocumentTitle) {
          return;
        }
        if (!shouldRestoreAfterExternalTitleChange(currentTitle)) {
          return;
        }
        documentTitleMutationScheduled = true;
        Promise.resolve().then(() => {
          documentTitleMutationScheduled = false;
          const latestTitle = String(document.title || "");
          if (latestTitle === lastAppliedDocumentTitle) {
            return;
          }
          if (!shouldRestoreAfterExternalTitleChange(latestTitle)) {
            return;
          }
          refreshDocumentTitle({
            suffix: lastAppliedCustomTitleSuffix,
            prefix: lastAppliedTitleSyncStatusPrefix,
          });
        });
      });
      documentTitleObserver.observe(head, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    } catch (error) {
      documentTitleObserver = null;
    }
  };
  const refreshDocumentTitle = (options = {}) => {
    const settingsSnapshot =
      options.settingsSnapshot && typeof options.settingsSnapshot === "object"
        ? options.settingsSnapshot
        : getSettings();
    const generalSettingsEnabled =
      settingsSnapshot.enableGeneralSettings === true;
    const titleBase =
      typeof options.titleBase === "string"
        ? options.titleBase
        : resolveInterfaceTitleBase();
    const nextSuffix =
      typeof options.suffix === "string"
        ? options.suffix
        : generalSettingsEnabled
          ? String(settingsSnapshot.customTitleSuffix || "")
          : "";
    const nextPrefix =
      typeof options.prefix === "string"
        ? options.prefix
        : getCurrentTitleSyncStatusPrefix();
    const nextTitle = composeDocumentTitle({
      prefix: nextPrefix,
      titleBase,
      suffix: nextSuffix,
    });
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
    lastAppliedCustomTitleSuffix = nextSuffix;
    lastAppliedTitleSyncStatusPrefix = String(nextPrefix || "").trim();
    lastAppliedDocumentTitle = nextTitle;
    if (nextSuffix || lastAppliedTitleSyncStatusPrefix) {
      ensureDocumentTitleObserver();
    } else {
      disconnectDocumentTitleObserver();
    }
    return nextTitle;
  };
  const isTitleSyncStatusResultPhase = (phase) =>
    phase === AUTO_SYNC_INDICATOR_PHASE_SUCCESS ||
    phase === AUTO_SYNC_INDICATOR_PHASE_FAILURE ||
    phase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT;
  const getTitleSyncStatusPhaseTimestamp = (stateInput = null) => {
    const source = sanitizeRecordObject(stateInput);
    return (
      Number(
        source.displayTimestamp ||
          source.timestamp ||
          source.lastResolvedTimestamp
      ) || 0
    );
  };
  const stopTitleSyncStatusExpiryTimer = () => {
    if (titleSyncStatusExpiryTimer) {
      clearTimeout(titleSyncStatusExpiryTimer);
      titleSyncStatusExpiryTimer = null;
    }
  };
  const stopTitleSyncStatusAnimationTimer = () => {
    if (titleSyncStatusAnimationTimer) {
      clearInterval(titleSyncStatusAnimationTimer);
      titleSyncStatusAnimationTimer = null;
    }
    titleSyncStatusRuntimeState.animationTimerActive = false;
  };
  const scheduleTitleSyncStatusExpiryTimer = (
    resolvedState,
    displayPhase,
    now = Date.now()
  ) => {
    stopTitleSyncStatusExpiryTimer();
    if (!isTitleSyncStatusResultPhase(displayPhase)) {
      return;
    }
    const ttlMs = getAutoSyncIndicatorResolvedTtlMs(displayPhase, {
      ttlProfile: "title",
    });
    const timestamp = getTitleSyncStatusPhaseTimestamp(resolvedState);
    const remainingMs = ttlMs - (now - timestamp);
    if (remainingMs <= 0) {
      syncTitleSyncStatusRuntime({ reason: "result_ttl_expired" });
      return;
    }
    titleSyncStatusExpiryTimer = setTimeout(() => {
      titleSyncStatusExpiryTimer = null;
      syncTitleSyncStatusRuntime({ reason: "result_ttl_expired" });
    }, remainingMs + 25);
  };
  const refreshTitleSyncStatusAnimationFrame = () => {
    if (
      !titleSyncStatusRuntimeState.shouldRunAnimationTimer ||
      !titleSyncStatusRuntimeState.shouldDisplay ||
      titleSyncStatusRuntimeState.displayPhase !== AUTO_SYNC_INDICATOR_PHASE_RUNNING
    ) {
      stopTitleSyncStatusAnimationTimer();
      return;
    }
    titleSyncStatusRuntimeState.currentPrefix =
      getTitleSyncStatusPrefixForPhase(AUTO_SYNC_INDICATOR_PHASE_RUNNING, {
        animationFrame: titleSyncStatusRuntimeState.animationFrame,
      });
    refreshDocumentTitle({
      prefix: titleSyncStatusRuntimeState.currentPrefix,
    });
  };
  const startTitleSyncStatusAnimationTimer = () => {
    if (titleSyncStatusAnimationTimer) {
      titleSyncStatusRuntimeState.animationTimerActive = true;
      return;
    }
    titleSyncStatusRuntimeState.animationTimerActive = true;
    titleSyncStatusAnimationTimer = setInterval(() => {
      titleSyncStatusRuntimeState.animationFrame =
        (titleSyncStatusRuntimeState.animationFrame + 1) %
        TITLE_SYNC_STATUS_RUNNING_PREFIXES.length;
      refreshTitleSyncStatusAnimationFrame();
    }, TITLE_SYNC_STATUS_ANIMATION_INTERVAL_MS);
  };
  const restoreTitleSyncStatusDocumentTitle = (settingsSnapshot = getSettings()) => {
    titleSyncStatusRuntimeState.currentPrefix = "";
    titleSyncStatusRuntimeState.shouldDisplay = false;
    titleSyncStatusRuntimeState.shouldRunAnimationTimer = false;
    return refreshDocumentTitle({
      settingsSnapshot,
      prefix: "",
    });
  };
  const stopTitleSyncStatusDisplay = ({
    settingsSnapshot = getSettings(),
    restoreTitle = true,
  } = {}) => {
    cancelTitleSyncStatusUnifiedStateDebounce();
    cancelTitleSyncStatusCrossTabRuntimeDebounce();
    stopTitleSyncStatusAnimationTimer();
    stopTitleSyncStatusExpiryTimer();
    titleSyncStatusRuntimeState.currentPrefix = "";
    titleSyncStatusRuntimeState.shouldDisplay = false;
    titleSyncStatusRuntimeState.shouldRunAnimationTimer = false;
    if (restoreTitle) {
      restoreTitleSyncStatusDocumentTitle(settingsSnapshot);
    }
  };
  const maybeRefreshTitleSyncStatusOwnerLease = (
    decision,
    now = Date.now(),
    { force = false, allowOwnerLeaseRefresh = true, reason = "" } = {}
  ) => {
    const owner = getTitleSyncStatusOwnerState();
    const allowExplicitHandoff = decision?.allowOwnerLeaseHandoff === true;
    if (!allowOwnerLeaseRefresh && !allowExplicitHandoff) {
      return owner;
    }
    if (
      !decision ||
      decision.ownerTabId !== titleSyncStatusTabId ||
      decision.hasForegroundTab ||
      decision.canRefreshOwnerLease === false ||
      !isTitleSyncStatusLeaseWorthyPhase(decision.displayPhase)
    ) {
      return owner;
    }
    const ownerLeaseOverrideTabId = String(
      decision.ownerLeaseOverrideTabId || ""
    );
    const canOverrideExistingOwner = Boolean(
      decision.allowExistingOwnerOverride === true &&
        (!ownerLeaseOverrideTabId || owner.tabId === ownerLeaseOverrideTabId)
    );
    if (owner.tabId && owner.tabId !== titleSyncStatusTabId && owner.leaseUntil > now) {
      if (!canOverrideExistingOwner) {
        return owner;
      }
    }
    const ownerIsThisContext =
      owner.tabId === titleSyncStatusTabId &&
      (!owner.token || owner.token === titleSyncStatusOwnerToken);
    const remainingMs = ownerIsThisContext ? owner.leaseUntil - now : 0;
    if (!force && remainingMs > TITLE_SYNC_STATUS_OWNER_LEASE_MS / 2) {
      return owner;
    }
    return writeTitleSyncStatusOwnerLease(now, {
      force,
      reason,
      allowExistingOwnerOverride: canOverrideExistingOwner,
    });
  };
  const runTitleSyncStatusRuntimeSync = ({
    reason = "",
    forceOwnerLease = false,
    allowOwnerLeaseRefresh = true,
  } = {}) => {
    const now = Date.now();
    const settings = getSettings();
    titleSyncStatusRuntimeState.storageMode = getTitleSyncStatusStorageMode();

    if (!hasEnabledTitleSyncStatusPath(settings)) {
      stopTitleSyncStatusHeartbeat();
      const presenceState = getTitleSyncStatusPresenceState();
      if (presenceState.tabs[titleSyncStatusTabId]) {
        writeCurrentTitleSyncStatusPresence({
          remove: true,
          reason: "disabled",
        });
      }
      releaseTitleSyncStatusOwnerLease();
      titleSyncStatusRuntimeState.displayPhase = AUTO_SYNC_INDICATOR_PHASE_IDLE;
      titleSyncStatusRuntimeState.ownerTabId = "";
      titleSyncStatusRuntimeState.hasForegroundTab = false;
      stopTitleSyncStatusDisplay({ settingsSnapshot: settings });
      return {
        shouldDisplay: false,
        shouldRunAnimationTimer: false,
        ownerTabId: "",
        displayPhase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
        prefix: "",
        hasForegroundTab: false,
      };
    }

    const resolvedState = getS1pSyncSystem().readState({
      surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE,
      allowCache: true,
    });
    const nextDisplayPhase =
      normalizeAutoSyncIndicatorPhase(resolvedState.displayPhase, {
        allowRunning: true,
        allowPending: true,
      }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
    if (
      nextDisplayPhase === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
      titleSyncStatusRuntimeState.displayPhase !== AUTO_SYNC_INDICATOR_PHASE_RUNNING
    ) {
      titleSyncStatusRuntimeState.animationFrame = 0;
    }
    if (nextDisplayPhase !== AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
      titleSyncStatusRuntimeState.animationFrame = 0;
    }

    const presenceState = getTitleSyncStatusPresenceState();
    const currentTabRecord = getCurrentTitleSyncStatusTabRecord(
      now,
      presenceState.tabs[titleSyncStatusTabId] || null
    );
    const tabs = Object.values(presenceState.tabs).filter(
      (tab) => tab?.tabId !== titleSyncStatusTabId
    );
    tabs.push(currentTabRecord);
    const owner = getTitleSyncStatusOwnerState();
    let decision = resolveTitleSyncStatusTabDisplayDecision({
      currentTabId: titleSyncStatusTabId,
      tabs,
      state: resolvedState,
      settings,
      now,
      previousOwner: owner,
      animationFrame: titleSyncStatusRuntimeState.animationFrame,
    });

    const effectiveOwner = maybeRefreshTitleSyncStatusOwnerLease(decision, now, {
      force: forceOwnerLease,
      allowOwnerLeaseRefresh,
      reason,
    });
    if (
      effectiveOwner &&
      effectiveOwner.tabId &&
      effectiveOwner.tabId !== titleSyncStatusTabId &&
      effectiveOwner.leaseUntil > now &&
      decision.ownerTabId === titleSyncStatusTabId
    ) {
      decision = {
        ...decision,
        shouldDisplay: false,
        shouldRunAnimationTimer: false,
        ownerTabId: effectiveOwner.tabId,
        prefix: "",
      };
    } else if (
      decision.ownerTabId === titleSyncStatusTabId &&
      !allowOwnerLeaseRefresh &&
      (!effectiveOwner ||
        effectiveOwner.tabId !== titleSyncStatusTabId ||
        effectiveOwner.leaseUntil <= now)
    ) {
      decision = {
        ...decision,
        shouldDisplay: false,
        shouldRunAnimationTimer: false,
        prefix: "",
      };
    }

    titleSyncStatusRuntimeState.currentPrefix = decision.prefix;
    titleSyncStatusRuntimeState.displayPhase = decision.displayPhase;
    titleSyncStatusRuntimeState.ownerTabId = decision.ownerTabId;
    titleSyncStatusRuntimeState.hasForegroundTab = decision.hasForegroundTab;
    titleSyncStatusRuntimeState.shouldDisplay = decision.shouldDisplay;
    titleSyncStatusRuntimeState.shouldRunAnimationTimer =
      decision.shouldRunAnimationTimer;
    refreshDocumentTitle({
      settingsSnapshot: settings,
      prefix: decision.prefix,
    });

    if (decision.shouldRunAnimationTimer) {
      startTitleSyncStatusAnimationTimer();
    } else {
      stopTitleSyncStatusAnimationTimer();
    }
    scheduleTitleSyncStatusExpiryTimer(resolvedState, decision.displayPhase, now);
    return {
      ...decision,
      reason: String(reason || ""),
    };
  };
  const getTitleSyncStatusRuntimeDecisionSnapshot = (reason = "") => ({
    shouldDisplay: Boolean(titleSyncStatusRuntimeState.shouldDisplay),
    shouldRunAnimationTimer: Boolean(
      titleSyncStatusRuntimeState.shouldRunAnimationTimer
    ),
    ownerTabId: titleSyncStatusRuntimeState.ownerTabId || "",
    displayPhase:
      titleSyncStatusRuntimeState.displayPhase || AUTO_SYNC_INDICATOR_PHASE_IDLE,
    prefix: titleSyncStatusRuntimeState.currentPrefix || "",
    hasForegroundTab: Boolean(titleSyncStatusRuntimeState.hasForegroundTab),
    reason: String(reason || ""),
  });
  const syncTitleSyncStatusRuntime = (options = {}) => {
    const runtimeOptions =
      options && typeof options === "object" && !Array.isArray(options)
        ? options
        : {};
    if (titleSyncStatusRuntimeState.isSyncing) {
      return getTitleSyncStatusRuntimeDecisionSnapshot(runtimeOptions.reason);
    }
    titleSyncStatusRuntimeState.isSyncing = true;
    try {
      const decision = runTitleSyncStatusRuntimeSync(runtimeOptions);
      return decision;
    } finally {
      titleSyncStatusRuntimeState.isSyncing = false;
    }
  };
  const flushTitleSyncStatusCrossTabRuntimeSync = () => {
    titleSyncStatusCrossTabRuntimeDebounceTimer = null;
    const reason =
      pendingTitleSyncStatusCrossTabRuntimeReason || "cross_tab_change";
    const allowOwnerLeaseRefresh =
      pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh === true;
    pendingTitleSyncStatusCrossTabRuntimeReason = "";
    pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh = false;
    syncTitleSyncStatusRuntime({
      reason,
      allowOwnerLeaseRefresh,
    });
  };
  const scheduleTitleSyncStatusCrossTabRuntimeSync = (
    reason = "cross_tab_change",
    { allowOwnerLeaseRefresh = false } = {}
  ) => {
    pendingTitleSyncStatusCrossTabRuntimeReason =
      String(reason || pendingTitleSyncStatusCrossTabRuntimeReason || "") ||
      "cross_tab_change";
    pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh =
      pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh ||
      allowOwnerLeaseRefresh === true;
    if (titleSyncStatusCrossTabRuntimeDebounceTimer) {
      return;
    }
    titleSyncStatusCrossTabRuntimeDebounceTimer = setTimeout(
      flushTitleSyncStatusCrossTabRuntimeSync,
      TITLE_SYNC_STATUS_CROSS_TAB_EVENT_DEBOUNCE_MS
    );
  };
  const cancelTitleSyncStatusCrossTabRuntimeDebounce = () => {
    if (titleSyncStatusCrossTabRuntimeDebounceTimer) {
      clearTimeout(titleSyncStatusCrossTabRuntimeDebounceTimer);
      titleSyncStatusCrossTabRuntimeDebounceTimer = null;
    }
    pendingTitleSyncStatusCrossTabRuntimeReason = "";
    pendingTitleSyncStatusCrossTabAllowsOwnerLeaseRefresh = false;
  };
  const flushTitleSyncStatusUnifiedStateChange = () => {
    titleSyncStatusUnifiedStateDebounceTimer = null;
    const reason =
      pendingTitleSyncStatusUnifiedStateReason || "unified_state";
    pendingTitleSyncStatusUnifiedStateReason = "";
    emitTitleSyncStatusFallbackSignal(reason);
    if (window.__s1pTitleSyncStatusCrossTabSyncBound) {
      syncTitleSyncStatusRuntime({ reason });
    }
  };
  const cancelTitleSyncStatusUnifiedStateDebounce = () => {
    if (titleSyncStatusUnifiedStateDebounceTimer) {
      clearTimeout(titleSyncStatusUnifiedStateDebounceTimer);
      titleSyncStatusUnifiedStateDebounceTimer = null;
    }
    pendingTitleSyncStatusUnifiedStateReason = "";
  };
  const notifyTitleSyncStatusUnifiedStateChanged = (reason = "") => {
    pendingTitleSyncStatusUnifiedStateReason =
      String(reason || pendingTitleSyncStatusUnifiedStateReason || "") ||
      "unified_state";
    if (!titleSyncStatusUnifiedStateDebounceTimer) {
      titleSyncStatusUnifiedStateDebounceTimer = setTimeout(
        flushTitleSyncStatusUnifiedStateChange,
        TITLE_SYNC_STATUS_UNIFIED_STATE_DEBOUNCE_MS
      );
    }
  };
  const startTitleSyncStatusHeartbeat = () => {
    if (titleSyncStatusHeartbeatTimer) {
      return;
    }
    titleSyncStatusHeartbeatTimer = setInterval(() => {
      writeCurrentTitleSyncStatusPresence({ reason: "heartbeat" });
      syncTitleSyncStatusRuntime({ reason: "heartbeat" });
    }, TITLE_SYNC_STATUS_HEARTBEAT_MS);
  };
  const stopTitleSyncStatusHeartbeat = () => {
    if (titleSyncStatusHeartbeatTimer) {
      clearInterval(titleSyncStatusHeartbeatTimer);
      titleSyncStatusHeartbeatTimer = null;
    }
  };
  const refreshTitleSyncStatusPresenceAndDisplay = (reason = "") => {
    const settings = getSettings();
    if (hasEnabledTitleSyncStatusPath(settings)) {
      writeCurrentTitleSyncStatusPresence({ reason });
      startTitleSyncStatusHeartbeat();
    }
    syncTitleSyncStatusRuntime({
      reason,
      forceOwnerLease: reason === "pageshow" || reason === "init",
    });
  };
  const releaseTitleSyncStatusPresenceAndDisplay = (reason = "") => {
    stopTitleSyncStatusHeartbeat();
    writeCurrentTitleSyncStatusPresence({ remove: true, reason });
    releaseTitleSyncStatusOwnerLease();
    stopTitleSyncStatusDisplay({ restoreTitle: true });
  };
  const initializeTitleSyncStatusCrossTabSync = () => {
    if (window.__s1pTitleSyncStatusCrossTabSyncBound) {
      return;
    }
    window.__s1pTitleSyncStatusCrossTabSyncBound = true;

    refreshTitleSyncStatusPresenceAndDisplay("init");

    if (canUseTitleSyncStatusGmValueChannel()) {
      GM_addValueChangeListener(
        AUTO_SYNC_INDICATOR_STATE_KEY,
        (_key, oldValue, newValue, isCrossContextChange) => {
          const oldState = normalizeAutoSyncIndicatorState(oldValue);
          const nextState = normalizeAutoSyncIndicatorState(newValue);
          const differsFromPrevious = hasComparableValueChanged(
            oldState,
            nextState
          );
          if (
            !isCrossContextChange &&
            (getAutoSyncIndicatorWriteInFlightCount() > 0 || !differsFromPrevious)
          ) {
            return;
          }
          invalidateAutoSyncIndicatorDisplayPhaseCache();
          scheduleTitleSyncStatusCrossTabRuntimeSync("state_change", {
            allowOwnerLeaseRefresh: false,
          });
        }
      );
      GM_addValueChangeListener(
        TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY,
        (_key, oldValue, newValue, isCrossContextChange) => {
          scheduleTitleSyncStatusCrossTabRuntimeSync("presence_change", {
            allowOwnerLeaseRefresh: false,
          });
        }
      );
      GM_addValueChangeListener(
        TITLE_SYNC_STATUS_PRESENCE_KEY,
        (_key, oldValue, newValue, isCrossContextChange) => {
          const oldState = normalizeTitleSyncStatusPresenceState(oldValue);
          const nextState = normalizeTitleSyncStatusPresenceState(newValue);
          scheduleTitleSyncStatusCrossTabRuntimeSync("legacy_presence_change", {
            allowOwnerLeaseRefresh: false,
          });
        }
      );
      GM_addValueChangeListener(
        TITLE_SYNC_STATUS_OWNER_KEY,
        (_key, oldValue, newValue, isCrossContextChange) => {
          const oldOwner = normalizeTitleSyncStatusOwnerState(oldValue);
          const nextOwner = normalizeTitleSyncStatusOwnerState(newValue);
          scheduleTitleSyncStatusCrossTabRuntimeSync("owner_change", {
            allowOwnerLeaseRefresh: false,
          });
        }
      );
    } else if (getTitleSyncStatusLocalStorage()) {
      window.addEventListener("storage", (event) => {
        if (
          event.key === TITLE_SYNC_STATUS_PRESENCE_KEY ||
          event.key === TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY ||
          isTitleSyncStatusTabPresenceKey(event.key) ||
          event.key === TITLE_SYNC_STATUS_OWNER_KEY ||
          event.key === TITLE_SYNC_STATUS_FALLBACK_SIGNAL_KEY
        ) {
          scheduleTitleSyncStatusCrossTabRuntimeSync("storage_change", {
            allowOwnerLeaseRefresh: false,
          });
        }
      });
    }

    document.addEventListener("visibilitychange", () => {
      refreshTitleSyncStatusPresenceAndDisplay("visibilitychange");
    });
    window.addEventListener("focus", () => {
      refreshTitleSyncStatusPresenceAndDisplay("focus");
    });
    window.addEventListener("blur", () => {
      refreshTitleSyncStatusPresenceAndDisplay("blur");
    });
    window.addEventListener("pageshow", () => {
      startTitleSyncStatusHeartbeat();
      refreshTitleSyncStatusPresenceAndDisplay("pageshow");
    });
    window.addEventListener("pagehide", () => {
      releaseTitleSyncStatusPresenceAndDisplay("pagehide");
    });
    window.addEventListener("beforeunload", () => {
      releaseTitleSyncStatusPresenceAndDisplay("beforeunload");
    });
  };

  /*__S1P_TEST_HOOK_8__*/


  return {
    refreshDocumentTitle,
    notifyTitleSyncStatusUnifiedStateChanged,
    refreshTitleSyncStatusPresenceAndDisplay,
    initializeTitleSyncStatusCrossTabSync,
  };
};
