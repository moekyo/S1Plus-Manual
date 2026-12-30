import { deterministicSort } from "../../shared/hash.js";
import { normalizeCustomNavLinks, sanitizeRecordObject } from "../../shared/utils.js";
import {
  LOW_COMBAT_POWER_THRESHOLD_DEFAULT,
  normalizeLowCombatPowerThreshold,
} from "../../shared/low-combat-power.js";
import { hasComparableValueChanged } from "./index.js";
import { createPageEnhancementProjectionModule } from "../page-effects/projection.js";
import { createSettingsSemanticsModule } from "../page-effects/settings-semantics.js";

export const createSettingsModule = ({
  IMAGE_PREVIEW_DEFAULT_HEIGHT,
  IMAGE_PREVIEW_DEFAULT_WIDTH,
  S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
  SETTINGS_CACHE_TTL_MS,
  SETTINGS_CROSS_TAB_SIGNAL_KEY,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  getS1pPageEnhancementProjection,
  getS1pSyncSystem,
  invalidateLocalDataHashCache,
  normalizeBooleanWithDefault,
  normalizeBoundedIntegerValue,
  normalizeImagePreviewLimitValue,
  normalizeRemoteProbeText,
  normalizeS1pImageViewerDefaultZoomScalePercent,
  normalizeS1pImageViewerWheelMode,
  reconcileBackgroundSyncSchedulerForSettings,
  refreshTitleSyncStatusPresenceAndDisplay,
  s1pCancelPendingForegroundRemoteSyncForDisabledSetting,
  s1pCoreBusinessData,
  s1pNewDiagnosticOperation,
  s1pRecordDiagnosticEvent,
  syncVisibleRemoteFreshnessPollingForCurrentState,
}) => {
  const defaultSettings = {
    enablePostBlocking: true,
    hideLowCombatPowerPosts: false,
    lowCombatPowerThreshold: LOW_COMBAT_POWER_THRESHOLD_DEFAULT,
    enableGeneralSettings: true,
    enableUserBlocking: true,
    enableUserTagging: true,
    enableReadProgress: true,
    showReadIndicator: true,
    enableBookmarkReplies: true,
    readingProgressCleanupDays: 0,
    cleanupMode: 'auto',
    openInNewTab: {
      threadList: false,
      threadListInBackground: false,
      progress: false,
      progressInBackground: false,
      nav: false,
      navInBackground: false,
      threadDetail: false,
      threadDetailInBackground: false,
      postContentLinks: false,
      postContentLinksInBackground: false,
    },
    autoLinkPlainTextUrls: true,
    enableNavCustomization: true,
    changeLogoLink: true,
    hideBlacklistTip: true,
    hideSystemBlockedPosts: false,
    restoreBlockedContent: true,
    blockThreadsOnUserBlock: true,
    syncWithNativeBlacklist: true,
    showBlockedByKeywordList: false,
    showManuallyBlockedList: false,
    hideImagesByDefault: false,
    limitImagesBySize: true,
    useS1PlusImageViewer: true,
    imageViewerDefaultMode: "max-width",
    imageViewerDefaultZoomScalePercent:
      S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
    imageViewerWheelMode: S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM,
    imageViewerWheelZoomStepPercent:
      S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
    imageViewerWheelScrollStepPercent:
      S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
    imagePreviewMaxWidth: IMAGE_PREVIEW_DEFAULT_WIDTH,
    imagePreviewMaxHeight: IMAGE_PREVIEW_DEFAULT_HEIGHT,
    enhanceFloatingControls: true,
    recommendS1Nux: true,
    customTitleSuffix: " - STAGE1ₛₜ",
    customNavLinks: [
      { name: "论坛", href: "forum.php" },
      { name: "归墟", href: "forum-157-1.html" },
      { name: "漫区", href: "forum-6-1.html" },
      { name: "游戏", href: "forum-4-1.html" },
      { name: "影视", href: "forum-48-1.html" },
      { name: "PC数码", href: "forum-51-1.html" },
      { name: "黑名单", href: "home.php?mod=space&do=friend&view=blacklist" },
    ],
    syncRemoteEnabled: false,
    syncDailyFirstLoad: true,
    syncPerLoadCheckEnabled: false,
    syncAutoEnabled: true,
    syncCheckOnReturnToForeground: true,
    syncVisibleRemotePollingEnabled: false,
    syncShowAutoSyncIndicator: true,
    syncShowTitleSyncStatus: false,
    syncForcePullOnStartup: false, // <-- [新增] 新增功能开关
    syncBookmarkFullContent: false,
    syncDeviceId: "",
    syncRemoteGistId: "",
    syncRemotePat: "",
    syncLanEnabled: false,
    syncLanUrl: "",
    syncLanToken: "",
    syncTokenExpiryEnabled: false, // [新增] Token 过期提醒
    syncTokenExpiryDate: null,     // [新增] Token 过期时间戳
  };

  const normalizeS1pSyncTokenExpiryDate = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  };
  const S1P_TOKEN_EXPIRY_DAY_MS = 24 * 60 * 60 * 1000;
  const getS1pLocalCalendarDayNumber = (timestamp) => {
    const date = new Date(timestamp);
    return (
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) /
      S1P_TOKEN_EXPIRY_DAY_MS
    );
  };
  const getS1pTokenExpiryDaysLeft = (expiryTimestamp, now = Date.now()) => {
    const normalizedExpiryTimestamp = normalizeS1pSyncTokenExpiryDate(
      expiryTimestamp
    );
    if (normalizedExpiryTimestamp === null) {
      return null;
    }
    return (
      getS1pLocalCalendarDayNumber(normalizedExpiryTimestamp) -
      getS1pLocalCalendarDayNumber(now)
    );
  };
  const { s1pCreateSettingsSemantics } = createSettingsSemanticsModule({
    IMAGE_PREVIEW_DEFAULT_WIDTH,
    IMAGE_PREVIEW_DEFAULT_HEIGHT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
    S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
    normalizeImagePreviewLimitValue,
    normalizeBoundedIntegerValue,
    normalizeS1pImageViewerWheelMode,
    normalizeS1pImageViewerDefaultZoomScalePercent,
    normalizeBooleanWithDefault,
    normalizeS1pSyncTokenExpiryDate,
  });
  const s1pSettingsSemantics = s1pCreateSettingsSemantics({
    defaults: defaultSettings,
  });

  const buildNormalizedSettings = (rawSettings = {}) => {
    const saved = sanitizeRecordObject(rawSettings);
    const settings = { ...defaultSettings, ...saved };
    let migrationApplied = false;
    const migrationReasons = [];
    const getFirstDefinedValue = (...values) =>
      values.find((value) => typeof value !== "undefined");
    const resolveOpenInNewTabSetting = (fallbackValue, ...values) => {
      const resolvedValue = getFirstDefinedValue(...values);
      return typeof resolvedValue === "undefined"
        ? fallbackValue
        : resolvedValue;
    };
    const markMigration = (reason) => {
      migrationApplied = true;
      if (
        reason &&
        !migrationReasons.includes(reason)
      ) {
        migrationReasons.push(reason);
      }
    };
    const applyNormalizedBooleanSetting = (key, normalizedValue, migrationReason) => {
      if (settings[key] !== normalizedValue) {
        markMigration(migrationReason);
      }
      settings[key] = normalizedValue;
      return normalizedValue;
    };
    const normalizedDefaultCustomNavLinks = normalizeCustomNavLinks(
      defaultSettings.customNavLinks
    );
    const savedOpenInNewTab =
      saved.openInNewTab &&
        typeof saved.openInNewTab === "object" &&
        !Array.isArray(saved.openInNewTab)
        ? sanitizeRecordObject(saved.openInNewTab)
        : {};
    const legacyOpenInNewTabRootKeys = [
      "openThreadsInNewTab",
      "openThreadsInBackground",
      "openProgressInNewTab",
      "openProgressInBackground",
    ];
    const legacyOpenInNewTabNestedKeys = [
      "master",
      "threads",
      "threadsInBackground",
      "sidebar",
      "sidebarInBackground",
      "plainTextUrls",
      "plainTextUrlsInBackground",
    ];
    const legacyOpenInNewTabRootKeySet = new Set(legacyOpenInNewTabRootKeys);
    const legacyOpenInNewTabNestedKeySet = new Set(legacyOpenInNewTabNestedKeys);

    const hasLegacyOpenInNewTabRootKeys = legacyOpenInNewTabRootKeys.some(
      (key) => typeof saved[key] !== "undefined"
    );
    const hasLegacyOpenInNewTabNestedKeys = legacyOpenInNewTabNestedKeys.some(
      (key) => typeof savedOpenInNewTab[key] !== "undefined"
    );
    const hasLegacyOpenInNewTabPlainTextKeys =
      typeof savedOpenInNewTab.plainTextUrls !== "undefined" ||
      typeof savedOpenInNewTab.plainTextUrlsInBackground !== "undefined";
    const hasCurrentOpenInNewTabThreadDetailKeys =
      typeof savedOpenInNewTab.threadDetail !== "undefined" ||
      typeof savedOpenInNewTab.threadDetailInBackground !== "undefined";
    const hasCurrentOpenInNewTabPostContentKeys =
      typeof savedOpenInNewTab.postContentLinks !== "undefined" ||
      typeof savedOpenInNewTab.postContentLinksInBackground !== "undefined";
    const hasLegacyOpenInNewTabMaster =
      typeof savedOpenInNewTab.master !== "undefined";
    let normalizedOpenInNewTab = {
      ...defaultSettings.openInNewTab,
      ...savedOpenInNewTab,
    };

    if (hasLegacyOpenInNewTabRootKeys || hasLegacyOpenInNewTabNestedKeys) {
      const oldOpenTab = savedOpenInNewTab;
      normalizedOpenInNewTab = {
        ...defaultSettings.openInNewTab,
        threadList: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadList,
          oldOpenTab.threadList,
          oldOpenTab.threads,
          saved.openThreadsInNewTab
        ),
        threadListInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadListInBackground,
          oldOpenTab.threadListInBackground,
          oldOpenTab.threadsInBackground,
          saved.openThreadsInBackground
        ),
        progress: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.progress,
          oldOpenTab.progress,
          saved.openProgressInNewTab
        ),
        progressInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.progressInBackground,
          oldOpenTab.progressInBackground,
          saved.openProgressInBackground
        ),
        nav: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.nav,
          oldOpenTab.nav
        ),
        navInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.navInBackground,
          oldOpenTab.navInBackground
        ),
        threadDetail: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadDetail,
          oldOpenTab.threadDetail,
          oldOpenTab.postContentLinks,
          oldOpenTab.plainTextUrls
        ),
        threadDetailInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadDetailInBackground,
          oldOpenTab.threadDetailInBackground,
          oldOpenTab.postContentLinksInBackground,
          oldOpenTab.plainTextUrlsInBackground
        ),
        postContentLinks: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.postContentLinks,
          oldOpenTab.postContentLinks,
          oldOpenTab.plainTextUrls
        ),
        postContentLinksInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.postContentLinksInBackground,
          oldOpenTab.postContentLinksInBackground,
          oldOpenTab.plainTextUrlsInBackground
        ),
      };
      markMigration("open_in_new_tab_legacy_root_or_nested_keys");
    }
    if (
      !hasCurrentOpenInNewTabPostContentKeys &&
      hasLegacyOpenInNewTabPlainTextKeys
    ) {
      normalizedOpenInNewTab = {
        ...normalizedOpenInNewTab,
        postContentLinks: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.postContentLinks,
          savedOpenInNewTab.plainTextUrls
        ),
        postContentLinksInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.postContentLinksInBackground,
          savedOpenInNewTab.plainTextUrlsInBackground
        ),
      };
      markMigration("open_in_new_tab_legacy_plain_text_keys");
    }
    if (
      !hasCurrentOpenInNewTabThreadDetailKeys &&
      (hasCurrentOpenInNewTabPostContentKeys || hasLegacyOpenInNewTabPlainTextKeys)
    ) {
      normalizedOpenInNewTab = {
        ...normalizedOpenInNewTab,
        threadDetail: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadDetail,
          normalizedOpenInNewTab.postContentLinks
        ),
        threadDetailInBackground: resolveOpenInNewTabSetting(
          defaultSettings.openInNewTab.threadDetailInBackground,
          normalizedOpenInNewTab.postContentLinksInBackground
        ),
        // 旧版“其他论坛链接（含自动补链）”在拆分后优先迁移到帖子详情页链接，
        // 兜底的其他论坛链接回到默认值，避免升级后两项长期保持相同设置。
        postContentLinks: defaultSettings.openInNewTab.postContentLinks,
        postContentLinksInBackground:
          defaultSettings.openInNewTab.postContentLinksInBackground,
      };
      markMigration("open_in_new_tab_thread_detail_split");
    }
    if (hasLegacyOpenInNewTabMaster) {
      // 旧版由 master 总开关门控，迁移后需固化为各子开关，避免升级后行为突变。
      const legacyMasterEnabled = savedOpenInNewTab.master === true;
      normalizedOpenInNewTab = {
        ...normalizedOpenInNewTab,
        threadList:
          legacyMasterEnabled && normalizedOpenInNewTab.threadList === true,
        progress: legacyMasterEnabled && normalizedOpenInNewTab.progress === true,
        nav: legacyMasterEnabled && normalizedOpenInNewTab.nav === true,
        threadDetail:
          legacyMasterEnabled && normalizedOpenInNewTab.threadDetail === true,
        postContentLinks:
          legacyMasterEnabled && normalizedOpenInNewTab.postContentLinks === true,
      };
      markMigration("open_in_new_tab_legacy_master");
    }
    Object.keys(defaultSettings.openInNewTab).forEach((key) => {
      const normalizedValue = normalizeBooleanWithDefault(
        normalizedOpenInNewTab[key],
        defaultSettings.openInNewTab[key]
      );
      if (normalizedOpenInNewTab[key] !== normalizedValue) {
        markMigration(`open_in_new_tab_normalized_bool:${key}`);
      }
      normalizedOpenInNewTab[key] = normalizedValue;
    });
    settings.openInNewTab = normalizedOpenInNewTab;

    const normalizedSavedCustomNavLinks = normalizeCustomNavLinks(
      saved.customNavLinks
    );
    if (Array.isArray(saved.customNavLinks)) {
      settings.customNavLinks = normalizedSavedCustomNavLinks;
      if (
        JSON.stringify(deterministicSort(saved.customNavLinks)) !==
        JSON.stringify(deterministicSort(normalizedSavedCustomNavLinks))
      ) {
        markMigration("custom_nav_links_normalized");
      }
    } else {
      settings.customNavLinks = normalizedDefaultCustomNavLinks;
      if (typeof saved.customNavLinks !== "undefined") {
        markMigration("custom_nav_links_reset_to_default");
      }
    }

    const hasLegacyImplicitPerLoadCheckEnabled =
      typeof saved.syncPerLoadCheckEnabled === "undefined" &&
      saved.syncDailyFirstLoad === false &&
      saved.syncAutoEnabled !== false;
    const hasExistingSavedSettings = Object.keys(saved).length > 0;
    const shouldMigrateForegroundProbeSetting =
      typeof saved.syncCheckOnReturnToForeground === "undefined" &&
      hasExistingSavedSettings;
    const migratedForegroundProbeSettingEnabled =
      saved.syncRemoteEnabled === true && saved.syncAutoEnabled !== false;
    applyNormalizedBooleanSetting(
      "syncDailyFirstLoad",
      settings.syncDailyFirstLoad === true,
      "sync_daily_first_load_normalized"
    );

    const normalizedSyncPerLoadCheckEnabled = normalizeBooleanWithDefault(
      hasLegacyImplicitPerLoadCheckEnabled
        ? true
        : settings.syncPerLoadCheckEnabled,
      defaultSettings.syncPerLoadCheckEnabled
    );
    applyNormalizedBooleanSetting(
      "syncAutoEnabled",
      settings.syncAutoEnabled === true,
      "sync_auto_enabled_normalized"
    );
    const normalizedSyncCheckOnReturnToForeground = normalizeBooleanWithDefault(
      shouldMigrateForegroundProbeSetting
        ? migratedForegroundProbeSettingEnabled
        : settings.syncCheckOnReturnToForeground,
      defaultSettings.syncCheckOnReturnToForeground
    );
    const resolvedSyncAutoCheckMode =
      normalizedSyncPerLoadCheckEnabled === true
        ? "per_load"
        : normalizedSyncCheckOnReturnToForeground === true
          ? "foreground"
          : "off";
    applyNormalizedBooleanSetting(
      "syncPerLoadCheckEnabled",
      resolvedSyncAutoCheckMode === "per_load",
      "sync_per_load_check_enabled_normalized"
    );
    if (hasLegacyImplicitPerLoadCheckEnabled) {
      markMigration("sync_per_load_check_enabled_migrated_from_daily_toggle");
    }
    applyNormalizedBooleanSetting(
      "syncCheckOnReturnToForeground",
      resolvedSyncAutoCheckMode === "foreground",
      "sync_check_on_return_to_foreground_normalized"
    );
    applyNormalizedBooleanSetting(
      "syncVisibleRemotePollingEnabled",
      settings.syncVisibleRemotePollingEnabled === true,
      "sync_visible_remote_polling_enabled_normalized"
    );
    if (shouldMigrateForegroundProbeSetting) {
      markMigration("sync_check_on_return_to_foreground_migrated_from_sync_state");
    }
    if (
      normalizedSyncPerLoadCheckEnabled === true &&
      normalizedSyncCheckOnReturnToForeground === true
    ) {
      markMigration("sync_auto_check_mode_collapsed_to_per_load");
    }
    applyNormalizedBooleanSetting(
      "syncShowAutoSyncIndicator",
      settings.syncShowAutoSyncIndicator !== false,
      "sync_show_auto_sync_indicator_normalized"
    );
    applyNormalizedBooleanSetting(
      "syncShowTitleSyncStatus",
      settings.syncShowTitleSyncStatus === true,
      "sync_show_title_sync_status_normalized"
    );
    applyNormalizedBooleanSetting(
      "syncForcePullOnStartup",
      settings.syncDailyFirstLoad === true &&
        settings.syncForcePullOnStartup === true,
      "sync_force_pull_on_startup_normalized"
    );
    const normalizedTokenExpiryEnabled = settings.syncTokenExpiryEnabled === true;
    if (settings.syncTokenExpiryEnabled !== normalizedTokenExpiryEnabled) {
      markMigration("sync_token_expiry_enabled_normalized");
    }
    settings.syncTokenExpiryEnabled = normalizedTokenExpiryEnabled;

    const normalizedTokenExpiryDate = normalizeS1pSyncTokenExpiryDate(
      settings.syncTokenExpiryDate
    );
    if (!Object.is(settings.syncTokenExpiryDate, normalizedTokenExpiryDate)) {
      markMigration("sync_token_expiry_date_normalized");
    }
    settings.syncTokenExpiryDate = normalizedTokenExpiryDate;

    const normalizedSyncBookmarkFullContent =
      settings.syncBookmarkFullContent === true;
    if (
      settings.syncBookmarkFullContent !== normalizedSyncBookmarkFullContent
    ) {
      markMigration("sync_bookmark_full_content_normalized");
    }
    settings.syncBookmarkFullContent = normalizedSyncBookmarkFullContent;

    const normalizedSyncDeviceId = normalizeRemoteProbeText(
      settings.syncDeviceId,
      80
    );
    if (settings.syncDeviceId !== normalizedSyncDeviceId) {
      markMigration("sync_device_id_normalized");
    }
    settings.syncDeviceId = normalizedSyncDeviceId;

    applyNormalizedBooleanSetting(
      "syncLanEnabled",
      settings.syncLanEnabled === true,
      "sync_lan_enabled_normalized"
    );
    const normalizedSyncLanUrl = normalizeRemoteProbeText(
      settings.syncLanUrl,
      2048
    );
    if (settings.syncLanUrl !== normalizedSyncLanUrl) {
      markMigration("sync_lan_url_normalized");
    }
    settings.syncLanUrl = normalizedSyncLanUrl;
    const normalizedSyncLanToken = String(settings.syncLanToken || "")
      .trim()
      .slice(0, 512);
    if (settings.syncLanToken !== normalizedSyncLanToken) {
      markMigration("sync_lan_token_normalized");
    }
    settings.syncLanToken = normalizedSyncLanToken;

    const resolvedImageViewerDefaultMode =
      s1pSettingsSemantics.resolveImageViewerDefaultModeSetting(
        saved,
        defaultSettings.imageViewerDefaultMode
      );
    settings.imageViewerDefaultMode = resolvedImageViewerDefaultMode.value;
    if (resolvedImageViewerDefaultMode.usedLegacy) {
      markMigration("image_viewer_default_mode_migrated_from_full_display");
    }
    const imageSettingsNormalization =
      s1pSettingsSemantics.normalizeImageSettings(settings);
    Object.assign(settings, imageSettingsNormalization.values);
    imageSettingsNormalization.migrationReasons.forEach(markMigration);

    const autoLinkPlainTextUrlsSourceValue =
      typeof saved.autoLinkPlainTextUrls !== "undefined"
        ? settings.autoLinkPlainTextUrls
        : settings.autoLinkBilibiliPlainText;
    const normalizedAutoLinkPlainTextUrls = normalizeBooleanWithDefault(
      autoLinkPlainTextUrlsSourceValue,
      defaultSettings.autoLinkPlainTextUrls
    );
    if (
      settings.autoLinkPlainTextUrls !==
      normalizedAutoLinkPlainTextUrls
    ) {
      markMigration("auto_link_plain_text_urls_normalized");
    }
    settings.autoLinkPlainTextUrls = normalizedAutoLinkPlainTextUrls;
    applyNormalizedBooleanSetting(
      "hideLowCombatPowerPosts",
      settings.hideLowCombatPowerPosts === true,
      "hide_low_combat_power_posts_normalized"
    );
    const normalizedLowCombatPowerThreshold =
      normalizeLowCombatPowerThreshold(
        settings.lowCombatPowerThreshold,
        defaultSettings.lowCombatPowerThreshold
      );
    if (settings.lowCombatPowerThreshold !== normalizedLowCombatPowerThreshold) {
      markMigration("low_combat_power_threshold_normalized");
    }
    settings.lowCombatPowerThreshold = normalizedLowCombatPowerThreshold;
    applyNormalizedBooleanSetting(
      "restoreBlockedContent",
      normalizeBooleanWithDefault(
        settings.restoreBlockedContent,
        defaultSettings.restoreBlockedContent
      ),
      "restore_blocked_content_normalized"
    );
    if (Object.prototype.hasOwnProperty.call(settings, "autoLinkBilibiliPlainText")) {
      delete settings.autoLinkBilibiliPlainText;
      markMigration("auto_link_bilibili_plain_text_removed");
    }

    const legacyReadingProgressCleanupMode =
      typeof saved.readingProgressCleanupMode === "string"
        ? saved.readingProgressCleanupMode
        : "";
    const cleanupModeSource =
      typeof saved.cleanupMode === "string"
        ? saved.cleanupMode
        : legacyReadingProgressCleanupMode || settings.cleanupMode;
    const normalizedCleanupMode =
      String(cleanupModeSource).trim() === "manual" ? "manual" : "auto";
    if (settings.cleanupMode !== normalizedCleanupMode) {
      markMigration("cleanup_mode_normalized");
    }
    settings.cleanupMode = normalizedCleanupMode;
    if (
      Object.prototype.hasOwnProperty.call(settings, "readingProgressCleanupMode")
    ) {
      delete settings.readingProgressCleanupMode;
      markMigration("reading_progress_cleanup_mode_legacy_key_removed");
    }

    // 清理 settings 中已废弃/未知字段，仅保留当前版本支持的键。
    const allowedSettingKeys = new Set(Object.keys(defaultSettings));
    Object.keys(settings).forEach((key) => {
      if (!allowedSettingKeys.has(key)) {
        delete settings[key];
        if (legacyOpenInNewTabRootKeySet.has(key)) {
          markMigration(`open_in_new_tab_legacy_root_key_removed:${key}`);
        } else {
          markMigration(`legacy_setting_key_removed:${key}`);
        }
      }
    });
    if (
      settings.openInNewTab &&
      typeof settings.openInNewTab === "object" &&
      !Array.isArray(settings.openInNewTab)
    ) {
      const allowedOpenInNewTabKeys = new Set(
        Object.keys(defaultSettings.openInNewTab)
      );
      Object.keys(settings.openInNewTab).forEach((key) => {
        if (!allowedOpenInNewTabKeys.has(key)) {
          delete settings.openInNewTab[key];
          if (legacyOpenInNewTabNestedKeySet.has(key)) {
            markMigration(`open_in_new_tab_legacy_nested_key_removed:${key}`);
          } else {
            markMigration(`open_in_new_tab_unknown_nested_key_removed:${key}`);
          }
        }
      });
    }

    return { settings, migrationApplied, migrationReasons };
  };

  /*__S1P_TEST_HOOK_5__*/

  let settingsCacheValue = null;
  let settingsCacheExpiresAt = 0;
  let localSettingsWriteInFlightCount = 0;
  const cloneSettingsObject = (settings) => {
    if (!settings || typeof settings !== "object") {
      return buildNormalizedSettings({}).settings;
    }
    if (typeof structuredClone === "function") {
      return structuredClone(settings);
    }
    try {
      return JSON.parse(JSON.stringify(settings));
    } catch (error) {
      return buildNormalizedSettings(settings).settings;
    }
  };
  const setSettingsCache = (settings) => {
    settingsCacheValue = cloneSettingsObject(settings);
    settingsCacheExpiresAt = Date.now() + SETTINGS_CACHE_TTL_MS;
  };
  const invalidateSettingsCache = () => {
    settingsCacheValue = null;
    settingsCacheExpiresAt = 0;
  };
  const SETTINGS_FALLBACK_SYNC_POLL_MIN_INTERVAL_MS = 1500;
  const SETTINGS_FALLBACK_SYNC_POLL_MAX_INTERVAL_MS = 20 * 1000;
  const SETTINGS_FALLBACK_SYNC_POLL_BACKOFF_STEP_MS = 2500;
  const SETTINGS_FALLBACK_SYNC_SIGNAL_HEALTH_WINDOW_MS = 60 * 1000;
  const collectChangedSettingPaths = (
    previousSettings,
    nextSettings
  ) => {
    const changedPathSet = new Set();
    const visitPath = (previousValue, nextValue, path) => {
      if (!hasComparableValueChanged(previousValue, nextValue)) {
        return;
      }
      const previousIsPlainObject =
        previousValue &&
        typeof previousValue === "object" &&
        !Array.isArray(previousValue);
      const nextIsPlainObject =
        nextValue &&
        typeof nextValue === "object" &&
        !Array.isArray(nextValue);
      if (!previousIsPlainObject || !nextIsPlainObject) {
        if (path) {
          changedPathSet.add(path);
        }
        return;
      }
      const keys = new Set([
        ...Object.keys(previousValue),
        ...Object.keys(nextValue),
      ]);
      if (keys.size === 0 && path) {
        changedPathSet.add(path);
        return;
      }
      keys.forEach((key) => {
        const childPath = path ? `${path}.${key}` : key;
        visitPath(previousValue[key], nextValue[key], childPath);
      });
    };
    visitPath(previousSettings, nextSettings, "");
    return Array.from(changedPathSet);
  };
  const pendingSettingsCrossTabRefreshPaths = new Set();
  let pendingSettingsCrossTabNeedsFullApply = false;
  let settingsModalCrossTabSyncController = null;
  let lastSettingsCrossTabSignalReceivedAt = 0;
  let hasObservedSettingsCrossTabSignal = false;
  let settingsRuntimeAppliedSnapshot = null;
  const markSettingsRuntimeAppliedSnapshot = (settings) => {
    settingsRuntimeAppliedSnapshot = cloneSettingsObject(
      buildNormalizedSettings(settings).settings
    );
  };
  const hasSettingsRuntimeAppliedDrift = (nextSettings) => {
    if (!settingsRuntimeAppliedSnapshot) {
      return true;
    }
    return hasComparableValueChanged(settingsRuntimeAppliedSnapshot, nextSettings);
  };
  const parseSettingsCrossTabSignalPayload = (rawValue) => {
    if (
      rawValue &&
      typeof rawValue === "object" &&
      !Array.isArray(rawValue)
    ) {
      return {
        sender:
          typeof rawValue.sender === "string" ? rawValue.sender : "",
        ts: Number(rawValue.ts) || 0,
      };
    }
    return {
      sender: "",
      ts: Number(rawValue) || 0,
    };
  };
  const normalizeSettingChangedPath = (path) =>
    typeof path === "string" ? path.trim() : "";
  const appendSettingChangedPathsToSet = (targetSet, changedPaths = []) => {
    if (!(targetSet instanceof Set) || !Array.isArray(changedPaths)) {
      return;
    }
    changedPaths.forEach((path) => {
      const normalizedPath = normalizeSettingChangedPath(path);
      if (normalizedPath) {
        targetSet.add(normalizedPath);
      }
    });
  };
  const syncOpenSettingsModalFromCrossTab = ({
    changedPathSet = new Set(),
    forceFullApply = false,
  } = {}) => {
    if (!settingsModalCrossTabSyncController) {
      return;
    }
    if (
      typeof settingsModalCrossTabSyncController.sync !== "function" ||
      typeof settingsModalCrossTabSyncController.isAlive !== "function" ||
      !settingsModalCrossTabSyncController.isAlive()
    ) {
      settingsModalCrossTabSyncController = null;
      return;
    }
    try {
      settingsModalCrossTabSyncController.sync({ changedPathSet, forceFullApply });
    } catch (error) {
      console.warn(
        "S1 Plus: 跨标签设置面板同步失败，将在下次事件中重试。",
        error
      );
    }
  };
  const scheduleSettingsCrossTabRefresh = (changedPaths = []) => {
    if (Array.isArray(changedPaths) && changedPaths.length > 0) {
      appendSettingChangedPathsToSet(
        pendingSettingsCrossTabRefreshPaths,
        changedPaths
      );
    } else {
      pendingSettingsCrossTabNeedsFullApply = true;
    }
    scheduleCoreDataCrossTabRefresh("s1p_settings_refresh");
  };
  const stageSettingsCrossTabRefreshForImmediateRun = ({
    changedPaths = null,
    forceFullApply = false,
  } = {}) => {
    pendingSettingsCrossTabRefreshPaths.clear();
    pendingSettingsCrossTabNeedsFullApply = Boolean(forceFullApply);
    if (pendingSettingsCrossTabNeedsFullApply) {
      return;
    }
    if (!Array.isArray(changedPaths) || changedPaths.length === 0) {
      pendingSettingsCrossTabNeedsFullApply = true;
      return;
    }
    appendSettingChangedPathsToSet(pendingSettingsCrossTabRefreshPaths, changedPaths);
  };
  const queueSettingsCrossTabRefresh = ({
    changedPaths = null,
    forceFullApply = false,
    applyImmediately = false,
  } = {}) => {
    if (applyImmediately) {
      stageSettingsCrossTabRefreshForImmediateRun({
        changedPaths,
        forceFullApply,
      });
      runSettingsCrossTabRefresh();
      return;
    }
    if (forceFullApply || !Array.isArray(changedPaths) || changedPaths.length === 0) {
      scheduleSettingsCrossTabRefresh();
      return;
    }
    scheduleSettingsCrossTabRefresh(changedPaths);
  };
  const initializeSettingsCacheSync = () => {
    if (window.__s1pSettingsCacheSyncBound) {
      return;
    }
    window.__s1pSettingsCacheSyncBound = true;

    if (typeof GM_addValueChangeListener === "function") {
      GM_addValueChangeListener(
        "s1p_settings",
        (_key, oldValue, newValue, isCrossContextChange) => {
          const { settings: nextSettings } = buildNormalizedSettings(newValue);
          const currentSettingsSnapshot = getSettings();
          const differsFromCurrentCache = hasComparableValueChanged(
            currentSettingsSnapshot,
            nextSettings
          );

          // 某些油猴实现里 isCrossContextChange 在对象值上存在误报。
          // 兜底策略：若新值与当前缓存确有差异，仍按跨标签更新处理；
          // 但本标签页写入中的回调仍跳过，避免重复调度。
          if (
            !isCrossContextChange &&
            (localSettingsWriteInFlightCount > 0 || !differsFromCurrentCache)
          ) {
            return;
          }
          const { settings: previousSettings } = buildNormalizedSettings(
            oldValue &&
              typeof oldValue === "object" &&
              !Array.isArray(oldValue)
              ? oldValue
              : {}
          );
          setSettingsCache(nextSettings);
          if (hasComparableValueChanged(previousSettings, nextSettings)) {
            scheduleSettingsCrossTabRefresh(
              collectChangedSettingPaths(previousSettings, nextSettings)
            );
          } else if (differsFromCurrentCache) {
            // old/new 值无法可靠对比时，回退为全量刷新，保证关闭态也能收敛。
            scheduleSettingsCrossTabRefresh();
          }
        }
      );
    }
  };
  const pullSettingsFromStorageSnapshot = () =>
    buildNormalizedSettings(GM_getValue("s1p_settings", {})).settings;
  const syncSettingsFromStorageSnapshotIfNeeded = ({
    forceFullApply = false,
    applyImmediately = false,
    forceApplyWhenUnchanged = false,
  } = {}) => {
    if (localSettingsWriteInFlightCount > 0) {
      return false;
    }
    const cachedSettings = getSettings();
    const storedSettings = pullSettingsFromStorageSnapshot();
    if (!hasComparableValueChanged(cachedSettings, storedSettings)) {
      if (!forceApplyWhenUnchanged) {
        if (!(forceFullApply && hasSettingsRuntimeAppliedDrift(storedSettings))) {
          return false;
        }
      }
      queueSettingsCrossTabRefresh({
        forceFullApply: true,
        applyImmediately,
      });
      return true;
    }

    const changedPaths = collectChangedSettingPaths(cachedSettings, storedSettings);
    setSettingsCache(storedSettings);
    queueSettingsCrossTabRefresh({
      changedPaths,
      forceFullApply,
      applyImmediately,
    });
    return true;
  };
  const initializeSettingsFallbackSync = () => {
    if (window.__s1pSettingsFallbackSyncBound) {
      return;
    }
    window.__s1pSettingsFallbackSyncBound = true;
    let fallbackPollTimer = null;
    let fallbackPollIntervalMs = SETTINGS_FALLBACK_SYNC_POLL_MIN_INTERVAL_MS;
    const stopFallbackPoll = () => {
      if (fallbackPollTimer) {
        clearTimeout(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };
    const hasHealthyCrossTabSettingsSignalChannel = () => {
      if (!hasObservedSettingsCrossTabSignal) {
        return false;
      }
      return (
        Date.now() - lastSettingsCrossTabSignalReceivedAt <=
        SETTINGS_FALLBACK_SYNC_SIGNAL_HEALTH_WINDOW_MS
      );
    };

    const trySyncFromStorage = ({ forceFullApply = false } = {}) => {
      if (document.visibilityState === "hidden") {
        return false;
      }
      return syncSettingsFromStorageSnapshotIfNeeded({ forceFullApply });
    };

    const adjustFallbackPollInterval = ({ didSync = false } = {}) => {
      if (didSync || !hasHealthyCrossTabSettingsSignalChannel()) {
        fallbackPollIntervalMs = SETTINGS_FALLBACK_SYNC_POLL_MIN_INTERVAL_MS;
        return;
      }
      fallbackPollIntervalMs = Math.min(
        SETTINGS_FALLBACK_SYNC_POLL_MAX_INTERVAL_MS,
        fallbackPollIntervalMs + SETTINGS_FALLBACK_SYNC_POLL_BACKOFF_STEP_MS
      );
    };
    const scheduleNextFallbackPoll = () => {
      if (document.visibilityState !== "visible") {
        stopFallbackPoll();
        return;
      }
      stopFallbackPoll();
      fallbackPollTimer = setTimeout(() => {
        fallbackPollTimer = null;
        if (document.visibilityState !== "visible") {
          return;
        }
        const shouldForceFullApplyInPoll =
          !hasHealthyCrossTabSettingsSignalChannel();
        const didSync = trySyncFromStorage({
          forceFullApply: shouldForceFullApplyInPoll,
        });
        adjustFallbackPollInterval({ didSync });
        scheduleNextFallbackPoll();
      }, fallbackPollIntervalMs);
    };
    const resyncSettingsOnForeground = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      trySyncFromStorage({ forceFullApply: true });
      adjustFallbackPollInterval({ didSync: false });
      scheduleNextFallbackPoll();
    };

    scheduleNextFallbackPoll();

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        resyncSettingsOnForeground();
        return;
      }
      stopFallbackPoll();
    });
    window.addEventListener("focus", resyncSettingsOnForeground);
    window.addEventListener("pageshow", resyncSettingsOnForeground);
  };

  const { s1pCreatePageEnhancementProjection } = createPageEnhancementProjectionModule({
    s1pNewDiagnosticOperation: (...args) => s1pNewDiagnosticOperation(...args),
    s1pRecordDiagnosticEvent: (...args) => s1pRecordDiagnosticEvent(...args),
  });
  let coreDataCrossTabRefreshTimer = null;
  const pendingCoreDataRefreshIntents = new Set();
  const applySettingsRuntimeEffectsForPaths = ({
    changedPaths = [],
    settings = getSettings(),
    source = "cross_tab",
  } = {}) => {
    return getS1pPageEnhancementProjection().project({
      type: "settings",
      changedPaths,
      settings,
      origin: source,
    });
  };
  const runSettingsCrossTabRefresh = () => {
    const changedPathSet = new Set();
    appendSettingChangedPathsToSet(
      changedPathSet,
      Array.from(pendingSettingsCrossTabRefreshPaths)
    );
    pendingSettingsCrossTabRefreshPaths.clear();

    const forceFullApply = pendingSettingsCrossTabNeedsFullApply;
    pendingSettingsCrossTabNeedsFullApply = false;

    const settings = getSettings();
    const projection = getS1pPageEnhancementProjection().project({
      type: "settings",
      changedPaths: changedPathSet,
      settings,
      origin: "cross_tab",
      forceFull: forceFullApply || changedPathSet.size === 0,
    });
    if (projection.mode === "full") {
      syncVisibleRemoteFreshnessPollingForCurrentState();
      const appliedSettings = getSettings();
      reconcileBackgroundSyncSchedulerForSettings(appliedSettings);
      refreshTitleSyncStatusPresenceAndDisplay("settings_full_apply");
      markSettingsRuntimeAppliedSnapshot(appliedSettings);
      syncOpenSettingsModalFromCrossTab({
        changedPathSet,
        forceFullApply: true,
      });
      return true;
    }

    markSettingsRuntimeAppliedSnapshot(settings);
    reconcileBackgroundSyncSchedulerForSettings(settings);
    syncVisibleRemoteFreshnessPollingForCurrentState();
    syncOpenSettingsModalFromCrossTab({ changedPathSet });
    return false;
  };
  const runCoreDataCrossTabRefresh = () => {
    coreDataCrossTabRefreshTimer = null;
    if (pendingCoreDataRefreshIntents.size === 0) {
      return;
    }

    const refreshIntents = new Set(pendingCoreDataRefreshIntents);
    pendingCoreDataRefreshIntents.clear();

    if (refreshIntents.has(SETTINGS_CROSS_TAB_SIGNAL_KEY)) {
      refreshIntents.delete(SETTINGS_CROSS_TAB_SIGNAL_KEY);
      lastSettingsCrossTabSignalReceivedAt = Date.now();
      hasObservedSettingsCrossTabSignal = true;
      const didApplyFromSignal = syncSettingsFromStorageSnapshotIfNeeded({
        forceFullApply: true,
        applyImmediately: true,
        forceApplyWhenUnchanged: true,
      });
      if (didApplyFromSignal) {
        pendingSettingsCrossTabRefreshPaths.clear();
        pendingSettingsCrossTabNeedsFullApply = false;
        refreshIntents.delete("s1p_settings_refresh");
        if (refreshIntents.size === 0) {
          return;
        }
      }
    }

    if (refreshIntents.has("s1p_settings_refresh")) {
      const didRunFullSettingsApply = runSettingsCrossTabRefresh();
      refreshIntents.delete("s1p_settings_refresh");
      if (didRunFullSettingsApply && refreshIntents.size === 0) {
        return;
      }
    }

    getS1pPageEnhancementProjection().project({
      type: "core-data",
      settings: getSettings(),
      intents: refreshIntents,
    });
  };
  const ensureCoreDataCrossTabRefreshScheduled = (delayMs = 120) => {
    if (document.visibilityState === "hidden") {
      return;
    }
    if (coreDataCrossTabRefreshTimer) {
      return;
    }
    coreDataCrossTabRefreshTimer = setTimeout(runCoreDataCrossTabRefresh, delayMs);
  };
  const scheduleCoreDataCrossTabRefresh = (key) => {
    if (!key) {
      return;
    }
    pendingCoreDataRefreshIntents.add(key);
    ensureCoreDataCrossTabRefreshScheduled();
  };
  const publishCoreBusinessDataRefreshIntents = ({
    intents = [],
    applyImmediately = false,
  } = {}) => {
    intents.forEach((intent) => {
      if (intent) {
        pendingCoreDataRefreshIntents.add(intent);
      }
    });
    if (pendingCoreDataRefreshIntents.size === 0) {
      return;
    }
    if (!applyImmediately) {
      ensureCoreDataCrossTabRefreshScheduled();
      return;
    }
    if (coreDataCrossTabRefreshTimer) {
      clearTimeout(coreDataCrossTabRefreshTimer);
      coreDataCrossTabRefreshTimer = null;
    }
    runCoreDataCrossTabRefresh();
  };
  const syncCoreDataFromStorageSnapshotIfNeeded = (options = {}) =>
    s1pCoreBusinessData.syncFromStorage(options);
  const initializeCoreDataCacheSync = () => {
    if (window.__s1pCoreDataCacheSyncBound) {
      return;
    }
    window.__s1pCoreDataCacheSyncBound = true;
    s1pCoreBusinessData.bindCrossTab();
    document.addEventListener("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        pendingCoreDataRefreshIntents.size > 0 &&
        !coreDataCrossTabRefreshTimer
      ) {
        ensureCoreDataCrossTabRefreshScheduled(0);
      }
    });
  };
  /*__S1P_TEST_HOOK_6__*/
  const getSettings = () => {
    if (settingsCacheValue && Date.now() < settingsCacheExpiresAt) {
      return settingsCacheValue;
    }

    if (settingsCacheValue) {
      invalidateSettingsCache();
    }
    const saved = GM_getValue("s1p_settings", {});
    const { settings } = buildNormalizedSettings(saved);
    setSettingsCache(settings);
    return settingsCacheValue;
  };
  // 写操作请使用此函数，避免直接修改缓存对象。
  const getSettingsForWrite = () => cloneSettingsObject(getSettings());

  // [S1PLUS-ADD-ABOVE: saveSettings]
  /**
   * [NEW] 设置一个嵌套对象的值。
   * @param {object} obj - 要修改的对象。
   * @param {string} path - 属性路径，用点号分隔，例如 'openInNewTab.threadList'。
   * @param {any} value - 要设置的值。
   */
  const setNestedValue = (obj, path, value) => {
    const keys = path.split(".");
    let current = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (typeof current[keys[i]] === "undefined") {
        current[keys[i]] = {};
      }
      current = current[keys[i]];
    }
    current[keys[keys.length - 1]] = value;
  };

  const normalizeSaveSettingsOptions = (
    suppressSyncTriggerOrOptions = false,
    legacyMarkDataChangedWhenSuppressed = false
  ) => {
    if (
      typeof suppressSyncTriggerOrOptions === "object" &&
      suppressSyncTriggerOrOptions !== null
    ) {
      return {
        suppressSyncTrigger: Boolean(
          suppressSyncTriggerOrOptions.suppressSyncTrigger
        ),
        markDataChangedWhenSuppressed: Boolean(
          suppressSyncTriggerOrOptions.markDataChangedWhenSuppressed
        ),
        forceWrite: Boolean(suppressSyncTriggerOrOptions.forceWrite),
      };
    }
    return {
      suppressSyncTrigger: Boolean(suppressSyncTriggerOrOptions),
      markDataChangedWhenSuppressed: Boolean(
        legacyMarkDataChangedWhenSuppressed
      ),
      forceWrite: false,
    };
  };

  // [MODIFIED] 增加 suppressSyncTrigger 参数以阻止在特定情况下触发自动同步
  const saveSettings = (
    settings,
    suppressSyncTriggerOrOptions = false,
    legacyMarkDataChangedWhenSuppressed = false
  ) => {
    const { suppressSyncTrigger, markDataChangedWhenSuppressed, forceWrite } =
      normalizeSaveSettingsOptions(
        suppressSyncTriggerOrOptions,
        legacyMarkDataChangedWhenSuppressed
      );
    const normalizedSettings = buildNormalizedSettings(settings).settings;
    const currentSettings = getSettings();
    const s1pSettingsOperationId = s1pNewDiagnosticOperation("settings");
    const s1pChangedSettingKeys = Object.keys(normalizedSettings).filter((key) =>
      hasComparableValueChanged(currentSettings[key], normalizedSettings[key]));
    if (
      !forceWrite &&
      !hasComparableValueChanged(currentSettings, normalizedSettings)
    ) {
      setSettingsCache(normalizedSettings);
      s1pRecordDiagnosticEvent("settings.unchanged", { module: "settings", status: "unchanged",
        message: "设置无变化，跳过写入", repeatKey: "settings_unchanged" });
      return;
    }
    invalidateLocalDataHashCache();
    localSettingsWriteInFlightCount += 1;
    try {
      GM_setValue("s1p_settings", normalizedSettings);
      GM_setValue(SETTINGS_CROSS_TAB_SIGNAL_KEY, {
        ts: Date.now(),
        sender: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
        nonce: Math.random(),
      });
      setSettingsCache(normalizedSettings);
    } catch (error) {
      s1pRecordDiagnosticEvent("settings.save_failed", { module: "settings", operationId: s1pSettingsOperationId,
        status: "failure", level: "error", message: "设置保存失败", details: { error, changedKeys: s1pChangedSettingKeys } });
      throw error;
    } finally {
      localSettingsWriteInFlightCount = Math.max(
        0,
        localSettingsWriteInFlightCount - 1
      );
    }
    console.log("S1 Plus: Settings saved.");
    s1pRecordDiagnosticEvent("settings.saved", { module: "settings", operationId: s1pSettingsOperationId,
      status: "success", message: "设置已保存", details: { changedKeys: s1pChangedSettingKeys, suppressSyncTrigger, forceWrite } });
    const disabledForegroundRemoteSyncReason =
      currentSettings.syncRemoteEnabled === true &&
      normalizedSettings.syncRemoteEnabled !== true
        ? "remote_sync_disabled"
        : currentSettings.syncCheckOnReturnToForeground === true &&
            normalizedSettings.syncCheckOnReturnToForeground !== true
          ? "foreground_check_disabled"
          : "";
    if (disabledForegroundRemoteSyncReason) {
      s1pCancelPendingForegroundRemoteSyncForDisabledSetting(
        disabledForegroundRemoteSyncReason
      );
    }
    syncVisibleRemoteFreshnessPollingForCurrentState();
    reconcileBackgroundSyncSchedulerForSettings(normalizedSettings);
    if (!suppressSyncTrigger) {
      getS1pSyncSystem().recordLocalMutation();
    } else if (markDataChangedWhenSuppressed) {
      getS1pSyncSystem().recordLocalMutation("general", { triggerSync: false });
    }
  };

  const migrateLegacySettingsIfNeeded = () => {
    const saved = GM_getValue("s1p_settings", {});
    const { settings, migrationApplied, migrationReasons = [] } =
      buildNormalizedSettings(saved);
    if (!migrationApplied) {
      return false;
    }

    console.log("S1 Plus: 检测到旧版设置结构，正在执行一次性迁移...");
    if (migrationReasons.length > 0) {
      console.log("S1 Plus: 设置迁移原因:", migrationReasons.join(", "));
    }
    // 推进本地版本时间戳以避免“时间戳相同但内容不同”的假冲突，同时不触发自动推送。
    saveSettings(settings, {
      suppressSyncTrigger: true,
      markDataChangedWhenSuppressed: true,
      forceWrite: true,
    });
    console.log("S1 Plus: 设置迁移完成。");
    return true;
  };

  /*__S1P_TEST_HOOK_7__*/

  return {
    defaultSettings,
    normalizeS1pSyncTokenExpiryDate,
    getS1pTokenExpiryDaysLeft,
    s1pSettingsSemantics,
    buildNormalizedSettings,
    collectChangedSettingPaths,
    // `settingsModalCrossTabSyncController` 是模块内部的可变 `let`，必须以访问器导出：
    // 直接返回当前值会让入口把它解构成 `const`，setter 一赋值就报
    // `TypeError: Assignment to constant variable`（Phase 4.4 引入的真机崩溃）。
    getSettingsModalCrossTabSyncController: () => settingsModalCrossTabSyncController,
    setSettingsModalCrossTabSyncController: (value) => {
      settingsModalCrossTabSyncController = value;
    },
    markSettingsRuntimeAppliedSnapshot,
    parseSettingsCrossTabSignalPayload,
    initializeSettingsCacheSync,
    pullSettingsFromStorageSnapshot,
    syncSettingsFromStorageSnapshotIfNeeded,
    initializeSettingsFallbackSync,
    s1pCreatePageEnhancementProjection,
    applySettingsRuntimeEffectsForPaths,
    scheduleCoreDataCrossTabRefresh,
    publishCoreBusinessDataRefreshIntents,
    syncCoreDataFromStorageSnapshotIfNeeded,
    initializeCoreDataCacheSync,
    getSettings,
    getSettingsForWrite,
    setNestedValue,
    saveSettings,
    invalidateSettingsCache,
    migrateLegacySettingsIfNeeded,
  };
};
