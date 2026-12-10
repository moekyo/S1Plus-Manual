import {
  hasUnsafeRecordKeys,
  isObjectRecord,
  isUnsafeRecordKey,
  normalizeNumericId,
  sanitizeRecordObject,
  deepCloneSyncValue,
} from "../../shared/utils.js";

export const isComparableObjectValue = (value) =>
  value !== null && typeof value === "object";
export const areComparableValuesEqual = (leftValue, rightValue) => {
  if (Object.is(leftValue, rightValue)) {
    return true;
  }
  if (typeof leftValue !== typeof rightValue) {
    return false;
  }
  if (
    !isComparableObjectValue(leftValue) ||
    !isComparableObjectValue(rightValue)
  ) {
    return false;
  }

  const leftIsArray = Array.isArray(leftValue);
  if (leftIsArray !== Array.isArray(rightValue)) {
    return false;
  }
  if (leftIsArray) {
    if (leftValue.length !== rightValue.length) {
      return false;
    }
    for (let i = 0; i < leftValue.length; i++) {
      if (!areComparableValuesEqual(leftValue[i], rightValue[i])) {
        return false;
      }
    }
    return true;
  }

  const leftKeys = Object.keys(leftValue);
  const rightKeys = Object.keys(rightValue);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(rightValue, key)) {
      return false;
    }
    if (!areComparableValuesEqual(leftValue[key], rightValue[key])) {
      return false;
    }
  }
  return true;
};
export const hasComparableValueChanged = (currentValue, nextValue) => {
  if (Object.is(currentValue, nextValue)) {
    return false;
  }
  return !areComparableValuesEqual(currentValue, nextValue);
};
// 分片编号必须跨版本稳定：同一 threadId 永远落到同一片，否则迁移或并发写会丢记录。
export const getCoreBusinessDataShardIndex = (recordKey, shardCount) => {
  const text = String(recordKey);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % shardCount;
};
// Core Business Data callers use one logical-kind interface; storage and
// sync identities remain private in the factory's catalog below.
export const s1pCreateCoreBusinessDataGmAdapter = () => ({
  getValue: (key, fallbackValue) => GM_getValue(key, fallbackValue),
  setValue: (key, value) => GM_setValue(key, value),
  addValueChangeListener: (key, listener) =>
    typeof GM_addValueChangeListener === "function"
      ? GM_addValueChangeListener(key, listener)
      : null,
});
export const s1pCreateCoreBusinessDataMemoryAdapter = (initialValues = {}) => {
  const cloneValue = (value) => deepCloneSyncValue(value);
  const values = new Map(
    Object.entries(sanitizeRecordObject(initialValues)).map(([key, value]) => [
      key,
      cloneValue(value),
    ])
  );
  const listenersByKey = new Map();
  let nextListenerId = 1;
  const notify = (key, oldValue, newValue, isCrossContextChange) => {
    const listeners = listenersByKey.get(key);
    if (!listeners) {
      return;
    }
    listeners.forEach((listener) => {
      listener(key, oldValue, newValue, isCrossContextChange);
    });
  };
  const setStoredValue = (
    key,
    value,
    { isCrossContextChange = false, notifyListeners = true } = {}
  ) => {
    const oldValue = values.has(key) ? cloneValue(values.get(key)) : undefined;
    const storedValue = cloneValue(value);
    values.set(key, storedValue);
    if (notifyListeners) {
      notify(key, oldValue, cloneValue(storedValue), isCrossContextChange);
    }
  };
  return {
    getValue: (key, fallbackValue) =>
      cloneValue(values.has(key) ? values.get(key) : fallbackValue),
    setValue: (key, value) => setStoredValue(key, value),
    addValueChangeListener: (key, listener) => {
      const listenerId = nextListenerId++;
      if (!listenersByKey.has(key)) {
        listenersByKey.set(key, new Map());
      }
      listenersByKey.get(key).set(listenerId, listener);
      return listenerId;
    },
    writeFromOtherContext: (key, value, { notify: shouldNotify = true } = {}) =>
      setStoredValue(key, value, {
        isCrossContextChange: true,
        notifyListeners: shouldNotify,
      }),
    snapshot: () =>
      Object.fromEntries(
        Array.from(values.entries(), ([key, value]) => [key, cloneValue(value)])
      ),
  };
};

export const createCoreBusinessDataFactory = ({
  BOOKMARK_SYNC_PREVIEW_MAX_LENGTH,
  COMPARABLE_STORED_VALUE_CACHE_TTL_MS,
  CORE_DATA_CACHE_TTL_MS,
  CORE_DATA_CROSS_TAB_SIGNAL_KEY,
  READ_PROGRESS_PROVENANCE_RETENTION_MS,
  READ_PROGRESS_STORAGE_SHARD_COUNT,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  s1pLogContext,
  s1pNewDiagnosticOperation,
  s1pRecordDiagnosticEvent,
}) => {
  const s1pCreateCoreBusinessData = ({
    storageAdapter,
    now = () => Date.now(),
    random = () => Math.random(),
    sourceId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    invalidateLocalDataHash = () => {},
    recordLocalMutation = () => {},
    publishRefreshIntents = () => {},
    publishBridgeRefresh = () => {},
    recordSnapshotResync: recordSnapshotResyncFn = () => {},
    recordShardedWrite = () => {},
    bridgeSignalKeys = [],
    shouldHandleBridgeSignal = (_key, _value, isCrossContextChange) =>
      Boolean(isCrossContextChange),
  } = {}) => {
    if (
      !storageAdapter ||
      typeof storageAdapter.getValue !== "function" ||
      typeof storageAdapter.setValue !== "function"
    ) {
      throw new Error("Core Business Data requires a storage adapter.");
    }

    const normalizeRecordValue = (value) => {
      const normalizedValue = sanitizeRecordObject(value);
      return {
        value: normalizedValue,
        changed:
          !isObjectRecord(value) ||
          hasUnsafeRecordKeys(value) ||
          hasComparableValueChanged(value, normalizedValue),
      };
    };
    const normalizeArrayValue = (value) => ({
      value: Array.isArray(value) ? value : [],
      changed: !Array.isArray(value),
    });
    const normalizeBookmarkTextForSyncPreview = (text) => {
      const rawText = String(text ?? "");
      if (!rawText) {
        return "";
      }
      const windowedText =
        rawText.length > BOOKMARK_SYNC_PREVIEW_MAX_LENGTH * 4
          ? rawText.slice(0, BOOKMARK_SYNC_PREVIEW_MAX_LENGTH * 4)
          : rawText;
      return windowedText.trim().replace(/\n{3,}/g, "\n\n");
    };
    const buildBookmarkSyncPreview = (text) => {
      const normalized = normalizeBookmarkTextForSyncPreview(text);
      if (!normalized) {
        return "";
      }
      if (normalized.length <= BOOKMARK_SYNC_PREVIEW_MAX_LENGTH) {
        return normalized;
      }
      return `${normalized.slice(0, BOOKMARK_SYNC_PREVIEW_MAX_LENGTH)}...`;
    };
    const buildBookmarkedRepliesForSync = (bookmarkedReplies = {}) => {
      const compactReplies = {};
      Object.keys(bookmarkedReplies).forEach((postId) => {
        const item = bookmarkedReplies[postId];
        if (!isObjectRecord(item)) {
          return;
        }
        const compactItem = sanitizeRecordObject(item);
        const contentPreview =
          buildBookmarkSyncPreview(compactItem.postContent) ||
          buildBookmarkSyncPreview(compactItem.contentPreview);
        delete compactItem.postContent;
        if (contentPreview) {
          compactItem.contentPreview = contentPreview;
        } else {
          delete compactItem.contentPreview;
        }
        compactReplies[postId] = compactItem;
      });
      return compactReplies;
    };
    const normalizeBlockedPostsPayload = (posts) => {
      const source = sanitizeRecordObject(posts);
      const normalizedPosts = {};
      Object.keys(source).forEach((postId) => {
        const item = source[postId];
        if (!isObjectRecord(item)) {
          return;
        }
        const normalizedPostId = normalizeNumericId(item.postId || postId);
        if (!normalizedPostId) {
          return;
        }
        const normalizedItem = sanitizeRecordObject(item);
        normalizedItem.postId = normalizedPostId;
        normalizedItem.threadId =
          normalizeNumericId(normalizedItem.threadId) || "unknown_thread";
        normalizedItem.threadTitle = String(normalizedItem.threadTitle || "");
        normalizedItem.floor = String(normalizedItem.floor || "");
        normalizedItem.authorId =
          normalizeNumericId(normalizedItem.authorId) || "";
        normalizedItem.authorName = String(normalizedItem.authorName || "");
        normalizedItem.timestamp =
          Number.isFinite(Number(normalizedItem.timestamp)) &&
          Number(normalizedItem.timestamp) > 0
            ? Number(normalizedItem.timestamp)
            : 0;
        if (typeof normalizedItem.postContent !== "undefined") {
          normalizedItem.postContent = String(normalizedItem.postContent || "");
        }
        const previewText = buildBookmarkSyncPreview(
          normalizedItem.contentPreview || normalizedItem.postContent
        );
        if (previewText) {
          normalizedItem.contentPreview = previewText;
        } else {
          delete normalizedItem.contentPreview;
        }
        normalizedPosts[normalizedPostId] = normalizedItem;
      });
      return normalizedPosts;
    };
    const normalizeBlockedPostsValue = (value) => {
      const source = sanitizeRecordObject(value);
      const normalizedValue = normalizeBlockedPostsPayload(source);
      return {
        value: normalizedValue,
        changed:
          !isObjectRecord(value) ||
          hasUnsafeRecordKeys(value) ||
          hasComparableValueChanged(source, normalizedValue),
      };
    };
    const buildBlockedPostsForSync = (blockedPosts = {}) => {
      const compactPosts = {};
      Object.keys(blockedPosts).forEach((postId) => {
        const item = blockedPosts[postId];
        if (!isObjectRecord(item)) {
          return;
        }
        const compactItem = sanitizeRecordObject(item);
        const contentPreview = buildBookmarkSyncPreview(
          compactItem.contentPreview || compactItem.postContent
        );
        delete compactItem.postContent;
        if (contentPreview) {
          compactItem.contentPreview = contentPreview;
        } else {
          delete compactItem.contentPreview;
        }
        compactPosts[postId] = compactItem;
      });
      return compactPosts;
    };
    const normalizeUserTagsValue = (tags) => {
      const source = sanitizeRecordObject(tags);
      const normalizedTags = {};
      let changed =
        !isObjectRecord(tags) ||
        hasUnsafeRecordKeys(tags) ||
        hasComparableValueChanged(tags, source);
      Object.keys(source).forEach((id) => {
        const rawEntry = source[id];
        const isLegacyString = typeof rawEntry === "string";
        const isTagObject = isObjectRecord(rawEntry);
        if (!isLegacyString && !isTagObject) {
          changed = true;
          return;
        }
        const normalizedTag = String(
          isLegacyString ? rawEntry : rawEntry.tag || ""
        ).trim();
        if (!normalizedTag) {
          changed = true;
          return;
        }
        const normalizedName =
          String((isTagObject && rawEntry.name) || `用户 #${id}`).trim() ||
          `用户 #${id}`;
        const parsedTimestamp = Number(isTagObject ? rawEntry.timestamp : 0);
        const normalizedTimestamp =
          Number.isFinite(parsedTimestamp) && parsedTimestamp > 0
            ? parsedTimestamp
            : now();
        const normalizedColor =
          isTagObject && typeof rawEntry.color === "string"
            ? rawEntry.color.trim()
            : "";
        const normalizedEntry = {
          name: normalizedName,
          tag: normalizedTag,
          timestamp: normalizedTimestamp,
        };
        if (normalizedColor) {
          normalizedEntry.color = normalizedColor;
        }
        if (!isTagObject || hasComparableValueChanged(rawEntry, normalizedEntry)) {
          changed = true;
        }
        normalizedTags[id] = normalizedEntry;
      });
      return { value: normalizedTags, changed };
    };
    const normalizeStoredReadProgressProvenance = (
      provenance,
      fallbackContext = {}
    ) => {
      if (!isObjectRecord(provenance)) {
        return null;
      }
      const normalizedSource = sanitizeRecordObject(provenance);
      const normalizedFallback = isObjectRecord(fallbackContext)
        ? sanitizeRecordObject(fallbackContext)
        : {};
      const pickString = (...values) => {
        for (const value of values) {
          const normalizedValue = String(value || "").trim();
          if (normalizedValue) {
            return normalizedValue;
          }
        }
        return "";
      };
      const pickTimestamp = (...values) => {
        for (const value of values) {
          const normalizedValue = Number(value);
          if (Number.isFinite(normalizedValue) && normalizedValue > 0) {
            return normalizedValue;
          }
        }
        return 0;
      };
      const normalizedSaveReason = pickString(
        normalizedSource.saveReason,
        normalizedFallback.saveReason
      ).slice(0, 80);
      return {
        sourceTabId:
          pickString(
            normalizedSource.sourceTabId,
            normalizedFallback.sourceTabId
          ) || sourceId,
        threadId: pickString(
          normalizedSource.threadId,
          normalizedFallback.threadId
        ),
        page: pickString(normalizedSource.page, normalizedFallback.page),
        saveReason: normalizedSaveReason || "read_progress_update",
        documentVisibilityState:
          pickString(
            normalizedSource.documentVisibilityState,
            normalizedFallback.documentVisibilityState
          ) || document.visibilityState,
        hadConfirmedVisiblePost:
          normalizedSource.hadConfirmedVisiblePost === true ||
          normalizedFallback.hadConfirmedVisiblePost === true,
        createdAt:
          pickTimestamp(
            normalizedSource.createdAt,
            normalizedFallback.createdAt
          ) || now(),
        initiatedWhileHidden:
          normalizedSource.initiatedWhileHidden === true ||
          normalizedFallback.initiatedWhileHidden === true,
        saveKind: "real_reading",
      };
    };
    const normalizeReadProgressData = (progress) => {
      if (!progress || typeof progress !== "object" || Array.isArray(progress)) {
        return { normalizedProgress: {}, hasLegacyType: Boolean(progress) };
      }
      const normalizedProgress = {};
      let hasLegacyType = false;
      Object.keys(progress).forEach((threadId) => {
        const record = progress[threadId];
        if (!record || typeof record !== "object" || Array.isArray(record)) {
          hasLegacyType = true;
          return;
        }
        const normalizedRecord = { ...record };
        if (
          Object.prototype.hasOwnProperty.call(
            normalizedRecord,
            "lastReadFloor"
          ) &&
          normalizedRecord.lastReadFloor !== undefined &&
          normalizedRecord.lastReadFloor !== null
        ) {
          const parsedFloor = parseInt(normalizedRecord.lastReadFloor, 10);
          if (Number.isFinite(parsedFloor) && parsedFloor > 0) {
            const normalizedFloor = String(parsedFloor);
            if (normalizedRecord.lastReadFloor !== normalizedFloor) {
              hasLegacyType = true;
            }
            normalizedRecord.lastReadFloor = normalizedFloor;
          } else {
            hasLegacyType = true;
            delete normalizedRecord.lastReadFloor;
          }
        }
        // 历史 bug 修复：主楼没有数字楼层时，旧解析把发帖时间（“发表于 2026-11-27 …”）
        // 当成楼层，写出 page=1 / floor=2026 的记录，让该帖进度永远无法前进。
        // 第 1 页不可能有 1990+ 楼，这类值只可能是年份，就地修回 1 楼（正常解析下主楼就是 1 楼）。
        const repairedFloor = parseInt(normalizedRecord.lastReadFloor, 10);
        const repairedPage = parseInt(String(normalizedRecord.page ?? ""), 10);
        if (
          repairedPage === 1 &&
          Number.isFinite(repairedFloor) &&
          repairedFloor >= 1990 &&
          repairedFloor <= 2100
        ) {
          normalizedRecord.lastReadFloor = "1";
          hasLegacyType = true;
        }
        const normalizedProvenance = normalizeStoredReadProgressProvenance(
          normalizedRecord.provenance,
          { threadId, page: normalizedRecord.page }
        );
        if (normalizedProvenance) {
          const rawProvenance = isObjectRecord(record.provenance)
            ? JSON.stringify(record.provenance)
            : "";
          if (rawProvenance !== JSON.stringify(normalizedProvenance)) {
            hasLegacyType = true;
          }
          normalizedRecord.provenance = normalizedProvenance;
        } else if (
          Object.prototype.hasOwnProperty.call(normalizedRecord, "provenance")
        ) {
          hasLegacyType = true;
          delete normalizedRecord.provenance;
        }
        normalizedProgress[threadId] = normalizedRecord;
      });
      return { normalizedProgress, hasLegacyType };
    };
    const normalizeReadProgressValue = (value) => {
      const { normalizedProgress, hasLegacyType } =
        normalizeReadProgressData(value);
      return { value: normalizedProgress, changed: hasLegacyType };
    };

    const upgradeImportedRecords = (type, importedData) => {
      const shouldNormalizeNumericId = type === "users" || type === "threads";
      if (!isObjectRecord(importedData)) {
        return { value: {}, transformed: Boolean(importedData) };
      }

      let transformed = false;
      const upgradedData = {};
      Object.keys(importedData).forEach((id) => {
        if (isUnsafeRecordKey(id)) {
          transformed = true;
          return;
        }
        const normalizedId = shouldNormalizeNumericId
          ? normalizeNumericId(id)
          : id;
        if (shouldNormalizeNumericId && !normalizedId) {
          transformed = true;
          return;
        }
        const targetId = normalizedId || id;
        if (targetId !== id) {
          transformed = true;
        }
        const item = importedData[id];
        let nextItem = null;
        if (isObjectRecord(item)) {
          nextItem = sanitizeRecordObject(item);
          if (hasUnsafeRecordKeys(item)) {
            transformed = true;
          }
        } else if (typeof item === "string" && item.trim()) {
          nextItem =
            type === "users"
              ? { name: item.trim() }
              : type === "threads"
                ? { title: item.trim() }
                : null;
          transformed = true;
        } else {
          transformed = true;
          return;
        }
        if (!nextItem || typeof nextItem !== "object") {
          transformed = true;
          return;
        }

        const parsedTimestamp = Number(nextItem.timestamp);
        if (!Number.isFinite(parsedTimestamp) || parsedTimestamp <= 0) {
          nextItem.timestamp = now();
          transformed = true;
        }
        if (type === "users") {
          if (typeof nextItem.blockThreads === "undefined") {
            nextItem.blockThreads = false;
            transformed = true;
          }
          if (!nextItem.name) {
            nextItem.name = `用户 #${targetId}`;
            transformed = true;
          }
        }
        if (type === "threads") {
          if (typeof nextItem.reason === "undefined") {
            nextItem.reason = "manual";
            transformed = true;
          }
          if (!nextItem.title) {
            nextItem.title = `帖子 #${targetId}`;
            transformed = true;
          }
        }

        const existingItem = upgradedData[targetId];
        if (!existingItem) {
          upgradedData[targetId] = nextItem;
          return;
        }
        if (
          (Number(nextItem.timestamp) || 0) >=
          (Number(existingItem.timestamp) || 0)
        ) {
          upgradedData[targetId] = nextItem;
        }
        transformed = true;
      });
      return { value: upgradedData, transformed };
    };
    const importRecordValue = (data, syncKey) => {
      const hasField = Object.prototype.hasOwnProperty.call(data, syncKey);
      const rawValue = hasField ? data[syncKey] : undefined;
      const isValidRecord = hasField && isObjectRecord(rawValue);
      return {
        value: isValidRecord ? sanitizeRecordObject(rawValue) : {},
        transformed:
          !isValidRecord || (isValidRecord && hasUnsafeRecordKeys(rawValue)),
      };
    };

    // 落盘前压缩阅读进度：只保留最近 7 天的 provenance。
    // 归一化本身不动 provenance（否则记录一过期就会触发回写，形成滚动写风暴），
    // 压缩只发生在写入路径，缓存与磁盘因此始终同形。
    const compactReadProgressStoredValue = (progress) => {
      if (!isObjectRecord(progress)) {
        return progress;
      }
      const cutoff = now() - READ_PROGRESS_PROVENANCE_RETENTION_MS;
      let compacted = null;
      Object.keys(progress).forEach((threadId) => {
        const record = progress[threadId];
        if (
          !isObjectRecord(record) ||
          !Object.prototype.hasOwnProperty.call(record, "provenance")
        ) {
          return;
        }
        const recordTimestamp = Number(record.timestamp) || 0;
        if (recordTimestamp <= 0 || recordTimestamp >= cutoff) {
          return;
        }
        if (!compacted) {
          compacted = { ...progress };
        }
        const nextRecord = { ...record };
        delete nextRecord.provenance;
        compacted[threadId] = nextRecord;
      });
      return compacted || progress;
    };

    const kindCatalog = Object.freeze({
      blockedThreads: Object.freeze({
        storageKey: "s1p_blocked_threads",
        syncKey: "threads",
        fallback: () => ({}),
        normalize: normalizeRecordValue,
        importValue: (data) =>
          upgradeImportedRecords("threads", data.threads || {}),
        mutationSource: "general",
        refreshIntents: Object.freeze(["blocked_threads"]),
      }),
      blockedUsers: Object.freeze({
        storageKey: "s1p_blocked_users",
        syncKey: "users",
        fallback: () => ({}),
        normalize: normalizeRecordValue,
        importValue: (data) => upgradeImportedRecords("users", data.users || {}),
        mutationSource: "general",
        refreshIntents: Object.freeze(["blocked_users"]),
      }),
      blockedPosts: Object.freeze({
        storageKey: "s1p_blocked_posts",
        syncKey: "blocked_posts",
        fallback: () => ({}),
        normalize: normalizeBlockedPostsValue,
        importValue: (data) => importRecordValue(data, "blocked_posts"),
        projectForSync: (value, options) =>
          options.compactBlockedPostsForSync
            ? buildBlockedPostsForSync(value)
            : value,
        mutationSource: "general",
        refreshIntents: Object.freeze(["blocked_posts", "thread_actions"]),
      }),
      userTags: Object.freeze({
        storageKey: "s1p_user_tags",
        syncKey: "user_tags",
        fallback: () => ({}),
        normalize: normalizeUserTagsValue,
        importValue: (data) => importRecordValue(data, "user_tags"),
        persistNormalizationOnRead: true,
        normalizationMessage: "S1 Plus: 正在将用户标记迁移到新版数据结构...",
        mutationSource: "general",
        refreshIntents: Object.freeze(["thread_actions"]),
      }),
      bookmarkedReplies: Object.freeze({
        storageKey: "s1p_bookmarked_replies",
        syncKey: "bookmarked_replies",
        fallback: () => ({}),
        normalize: normalizeRecordValue,
        importValue: (data) => importRecordValue(data, "bookmarked_replies"),
        projectForSync: (value, options) =>
          options.compactBookmarksForSync
            ? buildBookmarkedRepliesForSync(value)
            : value,
        mutationSource: "general",
        refreshIntents: Object.freeze(["thread_actions"]),
      }),
      titleFilterRules: Object.freeze({
        storageKey: "s1p_title_filter_rules",
        syncKey: "title_filter_rules",
        fallback: () => [],
        normalize: normalizeArrayValue,
        legacyStorageKey: "s1p_title_keywords",
        importValue: (data) => {
          if (Array.isArray(data.title_filter_rules)) {
            return { value: data.title_filter_rules, transformed: false };
          }
          if (Array.isArray(data.title_keywords)) {
            return {
              value: data.title_keywords.map((pattern) => ({
                pattern,
                enabled: true,
                id: `rule_${now()}_${random()}`,
              })),
              transformed: true,
            };
          }
          return { value: [], transformed: true };
        },
        mutationSource: "general",
        refreshIntents: Object.freeze(["title_filter_rules"]),
      }),
      readProgress: Object.freeze({
        storageKey: "s1p_read_progress",
        // 分片存储：物理键为 s1p_read_progress#<0..N-1>，逻辑键保持不变（信号、诊断、同步都用它）。
        storageShardCount: READ_PROGRESS_STORAGE_SHARD_COUNT,
        compactStoredValue: compactReadProgressStoredValue,
        syncKey: "read_progress",
        fallback: () => ({}),
        normalize: normalizeReadProgressValue,
        importValue: (data) => {
          const hasField = Object.prototype.hasOwnProperty.call(
            data,
            "read_progress"
          );
          const normalized = normalizeReadProgressValue(
            hasField ? data.read_progress : {}
          );
          return {
            value: normalized.value,
            transformed: normalized.changed || !hasField,
          };
        },
        persistNormalizationOnRead: true,
        normalizationMessage:
          "S1 Plus: 检测到旧版阅读进度类型，正在自动升级格式。",
        mutationSource: "read_progress",
        refreshIntents: Object.freeze(["read_progress"]),
      }),
    });
    const kindEntries = Object.entries(kindCatalog);
    const kindByStorageKey = new Map(
      kindEntries.map(([kind, definition]) => [definition.storageKey, kind])
    );
    const valueCache = new Map();
    const comparableCache = new Map();
    let crossTabBound = false;

    const getDefinition = (kind) => {
      const definition = kindCatalog[kind];
      if (!definition) {
        throw new Error(`Unknown Core Business Data kind: ${String(kind)}`);
      }
      return definition;
    };
    const normalizeKindValue = (definition, value) => {
      const normalized = definition.normalize(value);
      return normalized && typeof normalized === "object" && "value" in normalized
        ? normalized
        : { value: normalized, changed: false };
    };
    const setValueCache = (kind, value) => {
      valueCache.set(kind, {
        value,
        expiresAt: now() + CORE_DATA_CACHE_TTL_MS,
      });
    };
    const setComparableCache = (
      kind,
      value,
      { storageNeedsNormalization = false } = {}
    ) => {
      comparableCache.set(kind, {
        value: isComparableObjectValue(value)
          ? deepCloneSyncValue(value)
          : value,
        storageNeedsNormalization,
        expiresAt: now() + COMPARABLE_STORED_VALUE_CACHE_TTL_MS,
      });
    };
    const getStorageShardCount = (definition) => {
      const shardCount = Number(definition?.storageShardCount);
      return Number.isInteger(shardCount) && shardCount > 1 ? shardCount : 0;
    };
    const getStorageShardKeys = (definition, shardCount) =>
      Array.from(
        { length: shardCount },
        (_unused, index) => `${definition.storageKey}#${index}`
      );
    const getShardedRecordTimestamp = (record) => {
      if (!isObjectRecord(record)) {
        return 0;
      }
      const timestamp = Number(record.timestamp);
      if (Number.isFinite(timestamp) && timestamp > 0) {
        return timestamp;
      }
      const provenanceCreatedAt = Number(record.provenance?.createdAt);
      return Number.isFinite(provenanceCreatedAt) && provenanceCreatedAt > 0
        ? provenanceCreatedAt
        : 0;
    };
    const mergeShardedValue = (shardValues) => {
      const merged = {};
      shardValues.forEach((shardValue) => {
        if (!isObjectRecord(shardValue)) {
          return;
        }
        Object.keys(shardValue).forEach((recordKey) => {
          merged[recordKey] = shardValue[recordKey];
        });
      });
      return merged;
    };
    // 只写内容发生变化的分片：单次落盘 ≈ 总条数 / 分片数。
    const writeShardedStoredValue = (
      definition,
      shardKeys,
      nextValue,
      previousValue
    ) => {
      const shardCount = shardKeys.length;
      const nextBuckets = shardKeys.map(() => ({}));
      const previousBuckets = shardKeys.map(() => ({}));
      Object.keys(isObjectRecord(nextValue) ? nextValue : {}).forEach(
        (recordKey) => {
          nextBuckets[
            getCoreBusinessDataShardIndex(recordKey, shardCount)
          ][recordKey] = nextValue[recordKey];
        }
      );
      Object.keys(isObjectRecord(previousValue) ? previousValue : {}).forEach(
        (recordKey) => {
          previousBuckets[
            getCoreBusinessDataShardIndex(recordKey, shardCount)
          ][recordKey] = previousValue[recordKey];
        }
      );
      const writtenShardIndices = [];
      nextBuckets.forEach((bucket, index) => {
        if (areComparableValuesEqual(previousBuckets[index], bucket)) {
          return;
        }
        // 空分片写 null 而不是 {}：删空记录后不会留下 32 个空对象，读取侧把 null 当缺失。
        storageAdapter.setValue(
          shardKeys[index],
          Object.keys(bucket).length > 0 ? bucket : null
        );
        writtenShardIndices.push(index);
      });
      return writtenShardIndices;
    };
    // 旧版单键在读取时迁移：同一条记录取时间戳更新的一份，只补写受影响的分片。
    const readShardedStoredValue = (definition, shardCount) => {
      const shardKeys = getStorageShardKeys(definition, shardCount);
      const shardValues = shardKeys.map((shardKey) => {
        const shardValue = storageAdapter.getValue(shardKey, null);
        if (isObjectRecord(shardValue)) {
          return shardValue;
        }
        if (shardValue !== null && typeof shardValue !== "undefined") {
          // 分片键被外部写成非对象：清成 null，避免这半张表永远读不到、也永远不被重写。
          try {
            storageAdapter.setValue(shardKey, null);
          } catch (_) {
            // 清理失败时本次仍按空分片处理。
          }
        }
        return null;
      });
      const merged = mergeShardedValue(shardValues);
      const legacyValue = storageAdapter.getValue(definition.storageKey, null);
      if (legacyValue === null || typeof legacyValue === "undefined") {
        return merged;
      }
      const nextValue = { ...merged };
      if (isObjectRecord(legacyValue)) {
        Object.keys(legacyValue).forEach((recordKey) => {
          const legacyRecord = legacyValue[recordKey];
          if (!isObjectRecord(legacyRecord)) {
            return;
          }
          const currentRecord = nextValue[recordKey];
          // 同毫秒冲突时保留分片内容：分片是新版自己写的，旧键只可能来自尚未刷新的旧版本
          // 标签页；让旧值覆盖会把进度回退一档，而且回退值已经是规范形态，归一化不会再改回来。
          if (
            !isObjectRecord(currentRecord) ||
            getShardedRecordTimestamp(legacyRecord) >
              getShardedRecordTimestamp(currentRecord)
          ) {
            nextValue[recordKey] = legacyRecord;
          }
        });
      }
      // 迁移时直接写入归一化后的形态：否则首次读旧表会先写一遍原始值，再被
      // persistReadNormalization 整表重写一遍，大表首读的 I/O 会翻倍。
      const normalizedResult =
        typeof definition.normalize === "function"
          ? normalizeKindValue(definition, nextValue)
          : { value: nextValue, changed: false };
      // 迁移时顺手做一次落盘压缩：旧表里超过保留期的 provenance 不必等到
      // 下一次普通写入才剥掉，否则升级后整表还会多背 7 天的旧字段。
      const storedNextValue =
        typeof definition.compactStoredValue === "function"
          ? definition.compactStoredValue(normalizedResult.value)
          : normalizedResult.value;
      try {
        writeShardedStoredValue(
          definition,
          shardKeys,
          storedNextValue,
          merged
        );
        storageAdapter.setValue(definition.storageKey, null);
      } catch (_) {
        // 迁移写入失败时保留旧键，下次读取重试；本次仍返回合并后的结果。
      }
      // 迁移改写了磁盘内容：内容哈希必须失效；归一化确实改了东西时再记一条来源，
      // 口径与 persistReadNormalization 一致（只记来源，不触发同步）。
      invalidateLocalDataHash();
      if (normalizedResult.changed) {
        recordLocalMutation(definition.mutationSource, { triggerSync: false });
      }
      return storedNextValue;
    };
    const readStoredValue = (definition, { allowLegacy = false } = {}) => {
      const storageShardCount = getStorageShardCount(definition);
      if (storageShardCount) {
        return {
          rawValue: readShardedStoredValue(definition, storageShardCount),
          usedLegacyValue: false,
        };
      }
      const fallbackValue = definition.fallback();
      if (!allowLegacy || !definition.legacyStorageKey) {
        return {
          rawValue: storageAdapter.getValue(definition.storageKey, fallbackValue),
          usedLegacyValue: false,
        };
      }
      const storedValue = storageAdapter.getValue(definition.storageKey, null);
      if (storedValue !== null) {
        return { rawValue: storedValue, usedLegacyValue: false };
      }
      const legacyValue = storageAdapter.getValue(
        definition.legacyStorageKey,
        null
      );
      if (!Array.isArray(legacyValue)) {
        return { rawValue: fallbackValue, usedLegacyValue: false };
      }
      return {
        rawValue: legacyValue.map((pattern) => ({
          pattern,
          enabled: true,
          id: `rule_${now()}_${random()}`,
        })),
        usedLegacyValue: true,
      };
    };
    const getComparableValue = (kind, definition) => {
      const cachedEntry = comparableCache.get(kind);
      if (cachedEntry && now() < (Number(cachedEntry.expiresAt) || 0)) {
        return {
          value: cachedEntry.value,
          storageNeedsNormalization:
            cachedEntry.storageNeedsNormalization === true,
        };
      }
      const { rawValue, usedLegacyValue } = readStoredValue(definition, {
        allowLegacy: true,
      });
      const normalized = normalizeKindValue(definition, rawValue);
      const storageNeedsNormalization =
        usedLegacyValue || normalized.changed === true;
      setComparableCache(kind, normalized.value, {
        storageNeedsNormalization,
      });
      return {
        value: normalized.value,
        storageNeedsNormalization,
      };
    };
    const clearLegacyStorageValue = (definition) => {
      if (!definition.legacyStorageKey) {
        return false;
      }
      const legacyValue = storageAdapter.getValue(
        definition.legacyStorageKey,
        null
      );
      if (legacyValue === null) {
        return false;
      }
      storageAdapter.setValue(definition.legacyStorageKey, null);
      return true;
    };
    const emitCrossTabSignal = (definition) => {
      storageAdapter.setValue(CORE_DATA_CROSS_TAB_SIGNAL_KEY, {
        ts: now(),
        key: definition.storageKey,
        sender: sourceId,
        nonce: random(),
      });
    };
    const commitWrite = (
      kind,
      definition,
      value,
      { suppressSyncTrigger = false, forceWrite = false } = {}
    ) => {
      const normalized = normalizeKindValue(definition, value);
      // 落盘视图：比较、写入、缓存都用同一份，避免“内存带调试字段、磁盘不带”被误判成变更。
      const storedValue =
        typeof definition.compactStoredValue === "function"
          ? definition.compactStoredValue(normalized.value)
          : normalized.value;
      const current = getComparableValue(kind, definition);
      const valueChanged = hasComparableValueChanged(
        current.value,
        storedValue
      );
      if (
        !forceWrite &&
        !valueChanged &&
        !current.storageNeedsNormalization
      ) {
        clearLegacyStorageValue(definition);
        setValueCache(kind, storedValue);
        return {
          changed: false,
          value: storedValue,
          normalizationChanged: normalized.changed === true,
        };
      }

      invalidateLocalDataHash();
      const storageShardCount = getStorageShardCount(definition);
      if (storageShardCount) {
        // 落盘基线必须是“磁盘上的原样内容”。current.value 是归一化视图：
        // 当磁盘上是旧格式（storageNeedsNormalization）或强制回写时，拿它做比较
        // 会把“需要写”判成“没变化”，旧格式就永远写不下去；此时整片重写。
        const shardedWriteBaseline =
          forceWrite || current.storageNeedsNormalization === true
            ? null
            : current.value;
        const writtenShardIndices = writeShardedStoredValue(
          definition,
          getStorageShardKeys(definition, storageShardCount),
          storedValue,
          shardedWriteBaseline
        );
        if (writtenShardIndices.length > 0) {
          try {
            recordShardedWrite({ kind, writtenShardIndices });
          } catch (_) {
            // 诊断统计不得影响业务写入。
          }
        }
      } else {
        storageAdapter.setValue(definition.storageKey, storedValue);
      }
      clearLegacyStorageValue(definition);
      emitCrossTabSignal(definition);
      setComparableCache(kind, storedValue);
      setValueCache(kind, storedValue);
      if (!suppressSyncTrigger) {
        if (definition.mutationSource === "read_progress") {
          recordLocalMutation("read_progress");
        } else {
          recordLocalMutation();
        }
      }
      return {
        changed: true,
        value: storedValue,
        normalizationChanged: normalized.changed === true,
      };
    };
    const persistReadNormalization = (kind, definition, normalizedValue) => {
      if (definition.normalizationMessage) {
        console.log(definition.normalizationMessage);
      }
      commitWrite(kind, definition, normalizedValue, {
        suppressSyncTrigger: true,
        forceWrite: true,
      });
      recordLocalMutation(definition.mutationSource, { triggerSync: false });
    };
    const read = (kind, { fresh = false } = {}) => {
      const definition = getDefinition(kind);
      if (!fresh) {
        const cachedEntry = valueCache.get(kind);
        if (cachedEntry && now() < (Number(cachedEntry.expiresAt) || 0)) {
          return cachedEntry.value;
        }
      }

      const { rawValue, usedLegacyValue } = readStoredValue(definition, {
        allowLegacy: !fresh,
      });
      const normalized = normalizeKindValue(definition, rawValue);
      if (
        !fresh &&
        (usedLegacyValue ||
          (definition.persistNormalizationOnRead && normalized.changed))
      ) {
        persistReadNormalization(kind, definition, normalized.value);
      } else if (!fresh) {
        setValueCache(kind, normalized.value);
        setComparableCache(kind, normalized.value, {
          storageNeedsNormalization: normalized.changed === true,
        });
      }
      return normalized.value;
    };
    const write = (kind, value, { suppressSyncTrigger = false } = {}) => {
      const definition = getDefinition(kind);
      const operationId = kind === "readProgress" ? `s1p_storage_reading_${s1pLogContext().contextId || "page"}` : s1pNewDiagnosticOperation("storage");
      try {
        const result = commitWrite(kind, definition, value, { suppressSyncTrigger });
        s1pRecordDiagnosticEvent("storage.write", { module: "storage", operationId,
          status: result.changed ? "success" : "unchanged", message: result.changed ? "业务数据已保存" : "业务数据无变化，跳过写入",
          repeatKey: kind, details: { kind, changed: result.changed, normalizationChanged: result.normalizationChanged, suppressSyncTrigger } });
        return result;
      } catch (error) {
        s1pRecordDiagnosticEvent("storage.write_failed", { module: "storage", operationId, status: "failure",
          level: "error", message: "业务数据保存失败", details: { kind, error } });
        throw error;
      }
    };
    const projectForSync = ({
      fresh = false,
      source = null,
      compactBookmarksForSync = false,
      compactBlockedPostsForSync = true,
    } = {}) => {
      const options = {
        compactBookmarksForSync,
        compactBlockedPostsForSync,
      };
      const projection = {};
      const sourceData = isObjectRecord(source) ? source : null;
      kindEntries.forEach(([kind, definition]) => {
        const value = sourceData
          ? normalizeKindValue(
              definition,
              definition.importValue(sourceData).value
            ).value
          : read(kind, { fresh });
        projection[definition.syncKey] = definition.projectForSync
          ? definition.projectForSync(value, options)
          : value;
      });
      return projection;
    };
    // [ARCH-INV-3] 同步数据的唯一入口必须声明来源（origin）。
    // 合法来源由 importLocalData 内的常量枚举提供；缺省或未知一律抛错，
    // 这样新增的导入点不可能“悄悄”绕过来源声明。
    const SYNC_IMPORT_ORIGINS = Object.freeze({
      VALIDATED_REMOTE_SNAPSHOT: "validated_remote_snapshot",
      MERGED_PAYLOAD: "merged_payload",
      USER_JSON_IMPORT: "user_json_import",
    });
    const isKnownSyncImportOrigin = (origin) =>
      Object.values(SYNC_IMPORT_ORIGINS).includes(String(origin || ""));
    const importFromSync = (
      syncData,
      { suppressSyncTrigger = false, origin = "" } = {}
    ) => {
      if (!isKnownSyncImportOrigin(origin)) {
        throw new TypeError(
          `S1 Plus (Sync): importFromSync 必须声明合法来源（origin），收到 ${JSON.stringify(
              String(origin || "")
            )}。`
        );
      }
      const data = sanitizeRecordObject(syncData);
      const counts = {};
      let hasSuppressedSyncedDataTransform = false;
      let hasImportNormalizationAdjustments = false;
      kindEntries.forEach(([kind, definition]) => {
        const imported = definition.importValue(data);
        const writeResult = write(kind, imported.value, { suppressSyncTrigger });
        const transformed =
          imported.transformed === true ||
          writeResult.normalizationChanged === true;
        counts[kind] = Array.isArray(writeResult.value)
          ? writeResult.value.length
          : Object.keys(sanitizeRecordObject(writeResult.value)).length;
        if (transformed) {
          hasImportNormalizationAdjustments = true;
          if (suppressSyncTrigger) {
            hasSuppressedSyncedDataTransform = true;
          }
        }
      });
      return {
        counts,
        hasSuppressedSyncedDataTransform,
        hasImportNormalizationAdjustments,
      };
    };
    const publishDefinitionRefresh = (
      definitions,
      { applyImmediately = false } = {}
    ) => {
      const intents = [];
      const seenIntents = new Set();
      definitions.forEach((definition) => {
        definition.refreshIntents.forEach((intent) => {
          if (!seenIntents.has(intent)) {
            seenIntents.add(intent);
            intents.push(intent);
          }
        });
      });
      if (intents.length > 0) {
        publishRefreshIntents({ intents, applyImmediately });
      }
    };
    const syncFromStorage = ({
      kinds = null,
      applyImmediately = false,
      recordDiagnostics = true,
    } = {}) => {
      const requestedKinds = Array.isArray(kinds)
        ? kinds.filter((kind) => Object.prototype.hasOwnProperty.call(kindCatalog, kind))
        : kindEntries.map(([kind]) => kind);
      const changedKinds = [];
      const changedDefinitions = [];
      requestedKinds.forEach((kind) => {
        const definition = getDefinition(kind);
        const { rawValue, usedLegacyValue } = readStoredValue(definition, {
          allowLegacy: true,
        });
        const normalized = normalizeKindValue(definition, rawValue);
        const storedValue = normalized.value;
        const current = getComparableValue(kind, definition);
        if (hasComparableValueChanged(current.value, storedValue)) {
          changedKinds.push(kind);
          changedDefinitions.push(definition);
        }
        if (
          usedLegacyValue ||
          (definition.persistNormalizationOnRead && normalized.changed)
        ) {
          persistReadNormalization(kind, definition, storedValue);
        } else {
          setComparableCache(kind, storedValue, {
            storageNeedsNormalization: normalized.changed === true,
          });
          setValueCache(kind, storedValue);
        }
      });
      if (changedKinds.length > 0) {
        publishDefinitionRefresh(changedDefinitions, { applyImmediately });
        if (recordDiagnostics) {
          recordSnapshotResyncFn(
            changedDefinitions.map((definition) => definition.storageKey)
          );
        }
      }
      return {
        didSync: changedKinds.length > 0,
        changedKinds,
        applyMode: applyImmediately ? "immediate" : "scheduled",
      };
    };
    const parseSignalPayload = (rawValue) => {
      if (!isObjectRecord(rawValue)) {
        return { sender: "", key: "" };
      }
      return {
        sender: typeof rawValue.sender === "string" ? rawValue.sender : "",
        key: typeof rawValue.key === "string" ? rawValue.key.trim() : "",
      };
    };
    const bindCrossTab = () => {
      if (
        crossTabBound ||
        typeof storageAdapter.addValueChangeListener !== "function"
      ) {
        return false;
      }
      crossTabBound = true;
      kindEntries.forEach(([kind, definition]) => {
        if (getStorageShardCount(definition)) {
          // 分片只是整表的一部分，按分片归一化会把半张表当成整表；
          // 分片变更统一由下面的刷新信号触发整表重读。
          return;
        }
        storageAdapter.addValueChangeListener(
          definition.storageKey,
          (_key, _oldValue, newValue, isCrossContextChange) => {
            if (!isCrossContextChange) {
              return;
            }
            const normalized = normalizeKindValue(definition, newValue);
            if (definition.persistNormalizationOnRead && normalized.changed) {
              persistReadNormalization(kind, definition, normalized.value);
            } else {
              setComparableCache(kind, normalized.value, {
                storageNeedsNormalization: normalized.changed === true,
              });
              setValueCache(kind, normalized.value);
            }
            publishDefinitionRefresh([definition]);
          }
        );
      });
      storageAdapter.addValueChangeListener(
        CORE_DATA_CROSS_TAB_SIGNAL_KEY,
        (_key, _oldValue, newValue, isCrossContextChange) => {
          const signal = parseSignalPayload(newValue);
          if (signal.sender && signal.sender === sourceId) {
            return;
          }
          if (!signal.key || (!isCrossContextChange && !signal.sender)) {
            return;
          }
          const kind = kindByStorageKey.get(signal.key);
          if (kind) {
            syncFromStorage({ kinds: [kind] });
          }
        }
      );
      bridgeSignalKeys.forEach((key) => {
        storageAdapter.addValueChangeListener(
          key,
          (_key, _oldValue, newValue, isCrossContextChange) => {
            if (shouldHandleBridgeSignal(key, newValue, isCrossContextChange)) {
              publishBridgeRefresh(key);
            }
          }
        );
      });
      return true;
    };

    return Object.freeze({
      read,
      write,
      projectForSync,
      importFromSync,
      syncFromStorage,
      bindCrossTab,
    });
  };

  return s1pCreateCoreBusinessData;
};
