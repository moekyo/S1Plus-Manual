import { sanitizeRecordObject } from "../../shared/utils.js";

export const createSettingsSemanticsModule = ({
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
}) => {
  const s1pCreateSettingsSemantics = ({ defaults }) => {
    const freezeDefinition = ({
      effectClass = "passive",
      runtimeIntents = [],
      modalTabs = [],
    } = {}) =>
      Object.freeze({
        effectClass,
        runtimeIntents: Object.freeze([...runtimeIntents]),
        modalTabs: Object.freeze([...modalTabs]),
      });
    const definitions = Object.freeze({
      enablePostBlocking: freezeDefinition({
        effectClass: "full",
        modalTabs: ["threads"],
      }),
      enableGeneralSettings: freezeDefinition({
        effectClass: "full",
        modalTabs: ["general-settings"],
      }),
      enableUserBlocking: freezeDefinition({
        effectClass: "full",
        modalTabs: ["users"],
      }),
      enableUserTagging: freezeDefinition({
        effectClass: "full",
        modalTabs: ["tags"],
      }),
      enableReadProgress: freezeDefinition({
        effectClass: "full",
        modalTabs: ["general-settings"],
      }),
      enableBookmarkReplies: freezeDefinition({
        effectClass: "full",
        modalTabs: ["bookmarks"],
      }),
      readingProgressCleanupDays: freezeDefinition({
        modalTabs: ["general-settings"],
      }),
      cleanupMode: freezeDefinition({ modalTabs: ["general-settings"] }),
      openInNewTab: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["global_link_behavior"],
        modalTabs: ["general-settings"],
      }),
      "openInNewTab.progress": freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["progress_buttons"],
        modalTabs: ["general-settings"],
      }),
      "openInNewTab.progressInBackground": freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["progress_buttons"],
        modalTabs: ["general-settings"],
      }),
      showReadIndicator: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["read_indicator"],
        modalTabs: ["general-settings"],
      }),
      autoLinkPlainTextUrls: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["plain_text_autolinks"],
        modalTabs: ["general-settings"],
      }),
      hideImagesByDefault: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: [
          "image_hiding",
          "image_toggle_buttons",
          "image_viewer_behavior",
        ],
        modalTabs: ["general-settings"],
      }),
      limitImagesBySize: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_size_limits", "image_viewer_behavior"],
        modalTabs: ["general-settings"],
      }),
      useS1PlusImageViewer: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_viewer_behavior"],
        modalTabs: ["general-settings"],
      }),
      imageViewerDefaultMode: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_viewer_transform"],
        modalTabs: ["general-settings"],
      }),
      imageViewerDefaultZoomScalePercent: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_viewer_transform"],
        modalTabs: ["general-settings"],
      }),
      imageViewerWheelMode: freezeDefinition({
        effectClass: "lightweight",
        modalTabs: ["general-settings"],
      }),
      imageViewerWheelZoomStepPercent: freezeDefinition({
        effectClass: "lightweight",
        modalTabs: ["general-settings"],
      }),
      imageViewerWheelScrollStepPercent: freezeDefinition({
        effectClass: "lightweight",
        modalTabs: ["general-settings"],
      }),
      imagePreviewMaxWidth: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_size_limits", "image_viewer_behavior"],
        modalTabs: ["general-settings"],
      }),
      imagePreviewMaxHeight: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["image_size_limits", "image_viewer_behavior"],
        modalTabs: ["general-settings"],
      }),
      hideSystemBlockedPosts: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["hide_system_blocked_posts"],
        modalTabs: ["general-settings"],
      }),
      restoreBlockedContent: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["restore_blocked_content"],
        modalTabs: ["general-settings"],
      }),
      recommendS1Nux: freezeDefinition({ modalTabs: ["general-settings"] }),
      enhanceFloatingControls: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["floating_controls"],
        modalTabs: ["general-settings"],
      }),
      changeLogoLink: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["interface_customizations"],
        modalTabs: ["general-settings"],
      }),
      hideBlacklistTip: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["interface_customizations"],
        modalTabs: ["general-settings"],
      }),
      customTitleSuffix: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["interface_customizations"],
        modalTabs: ["general-settings"],
      }),
      blockThreadsOnUserBlock: freezeDefinition({ modalTabs: ["threads"] }),
      hideLowCombatPowerPosts: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["low_combat_power_posts"],
        modalTabs: ["threads"],
      }),
      lowCombatPowerThreshold: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["low_combat_power_posts"],
        modalTabs: ["threads"],
      }),
      syncWithNativeBlacklist: freezeDefinition({
        modalTabs: ["threads", "users"],
      }),
      showBlockedByKeywordList: freezeDefinition({ modalTabs: ["threads"] }),
      showManuallyBlockedList: freezeDefinition({ modalTabs: ["threads"] }),
      enableNavCustomization: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["nav-settings"],
      }),
      customNavLinks: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["nav-settings"],
      }),
      syncRemoteEnabled: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["navbar_initialize", "title_sync_status"],
        modalTabs: ["sync"],
      }),
      syncRemoteGistId: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["navbar_sync_button"],
        modalTabs: ["sync"],
      }),
      syncRemotePat: freezeDefinition({
        effectClass: "lightweight",
        runtimeIntents: ["navbar_sync_button"],
        modalTabs: ["sync"],
      }),
      syncLanEnabled: freezeDefinition({ modalTabs: ["sync"] }),
      syncLanUrl: freezeDefinition({ modalTabs: ["sync"] }),
      syncLanToken: freezeDefinition({ modalTabs: ["sync"] }),
      syncDailyFirstLoad: freezeDefinition({
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["sync"],
      }),
      syncPerLoadCheckEnabled: freezeDefinition({
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["sync"],
      }),
      syncAutoEnabled: freezeDefinition({
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["sync"],
      }),
      syncCheckOnReturnToForeground: freezeDefinition({
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["sync"],
      }),
      syncVisibleRemotePollingEnabled: freezeDefinition({ modalTabs: ["sync"] }),
      syncShowAutoSyncIndicator: freezeDefinition({
        runtimeIntents: ["navbar_initialize"],
        modalTabs: ["sync"],
      }),
      syncShowTitleSyncStatus: freezeDefinition({
        runtimeIntents: ["navbar_initialize", "title_sync_status"],
        modalTabs: ["sync"],
      }),
      syncForcePullOnStartup: freezeDefinition({ modalTabs: ["sync"] }),
      syncBookmarkFullContent: freezeDefinition({ modalTabs: ["sync"] }),
      syncDeviceId: freezeDefinition({ modalTabs: ["sync"] }),
      syncTokenExpiryEnabled: freezeDefinition({ modalTabs: ["sync"] }),
      syncTokenExpiryDate: freezeDefinition({ modalTabs: ["sync"] }),
    });
    const effectClassPriority = Object.freeze({
      passive: 0,
      lightweight: 1,
      full: 2,
    });
    const isPathMatched = (changedPath, targetPath) =>
      changedPath === targetPath ||
      changedPath.startsWith(`${targetPath}.`) ||
      targetPath.startsWith(`${changedPath}.`);
    const resolveChangedPaths = (changedPaths = []) => {
      const normalizedPaths = Array.from(
        new Set(
          Array.from(changedPaths || [])
            .map((path) => String(path || "").trim())
            .filter(Boolean)
        )
      );
      let effectClass = "passive";
      const runtimeIntents = [];
      const modalTabs = [];
      const appendUnique = (target, values) => {
        values.forEach((value) => {
          if (!target.includes(value)) {
            target.push(value);
          }
        });
      };

      normalizedPaths.forEach((changedPath) => {
        const matches = Object.entries(definitions).filter(([targetPath]) =>
          isPathMatched(changedPath, targetPath)
        );
        if (matches.length === 0) {
          effectClass = "full";
          return;
        }
        matches.forEach(([, definition]) => {
          if (
            effectClassPriority[definition.effectClass] >
            effectClassPriority[effectClass]
          ) {
            effectClass = definition.effectClass;
          }
          appendUnique(runtimeIntents, definition.runtimeIntents);
          appendUnique(modalTabs, definition.modalTabs);
        });
      });

      return Object.freeze({
        effectClass,
        runtimeIntents: Object.freeze(runtimeIntents),
        modalTabs: Object.freeze(modalTabs),
      });
    };
    const projectSyncModal = (settingsSnapshot = {}) => {
      const settings = { ...defaults, ...sanitizeRecordObject(settingsSnapshot) };
      const autoCheckMode =
        settings.syncPerLoadCheckEnabled === true
          ? "per_load"
          : settings.syncCheckOnReturnToForeground === true
            ? "foreground"
            : "off";
      return Object.freeze({
        remoteEnabled: settings.syncRemoteEnabled === true,
        dailyFirstLoad: settings.syncDailyFirstLoad === true,
        autoCheckMode,
        autoEnabled: settings.syncAutoEnabled === true,
        visibleRemotePollingEnabled:
          settings.syncVisibleRemotePollingEnabled === true,
        showAutoSyncIndicator: settings.syncShowAutoSyncIndicator !== false,
        showTitleSyncStatus: settings.syncShowTitleSyncStatus === true,
        forcePullOnStartup: settings.syncForcePullOnStartup === true,
        bookmarkFullContent: settings.syncBookmarkFullContent === true,
        deviceId: String(settings.syncDeviceId || "").trim(),
        remoteGistId: String(settings.syncRemoteGistId || "").trim(),
        remotePat: String(settings.syncRemotePat || "").trim(),
        tokenExpiryEnabled: settings.syncTokenExpiryEnabled === true,
        tokenExpiryDate: normalizeS1pSyncTokenExpiryDate(
          settings.syncTokenExpiryDate
        ),
      });
    };
    const buildSyncSettingsPatch = (modalValues = {}) => {
      const values = sanitizeRecordObject(modalValues);
      const normalizedMode = String(values.autoCheckMode || "").trim();
      const dailyFirstLoad = values.dailyFirstLoad === true;
      return Object.freeze({
        syncRemoteEnabled: values.remoteEnabled === true,
        syncDailyFirstLoad: dailyFirstLoad,
        syncPerLoadCheckEnabled: normalizedMode === "per_load",
        syncCheckOnReturnToForeground: normalizedMode === "foreground",
        syncAutoEnabled: values.autoEnabled === true,
        syncVisibleRemotePollingEnabled:
          values.visibleRemotePollingEnabled === true,
        syncShowAutoSyncIndicator: values.showAutoSyncIndicator !== false,
        syncShowTitleSyncStatus: values.showTitleSyncStatus === true,
        syncForcePullOnStartup:
          dailyFirstLoad && values.forcePullOnStartup === true,
        syncBookmarkFullContent: values.bookmarkFullContent === true,
        syncDeviceId: String(values.deviceId || "").trim(),
        syncRemoteGistId: String(values.remoteGistId || "").trim(),
        syncRemotePat: String(values.remotePat || "").trim(),
        syncTokenExpiryEnabled: values.tokenExpiryEnabled === true,
        syncTokenExpiryDate: normalizeS1pSyncTokenExpiryDate(
          values.tokenExpiryDate
        ),
      });
    };
    const isValidImageViewerDefaultMode = (value) =>
      value === "full" || value === "original" || value === "max-width";
    const normalizeImageViewerDefaultMode = (value) =>
      isValidImageViewerDefaultMode(value) ? value : "max-width";
    const resolveImageViewerDefaultModeSetting = (
      sourceSettings = {},
      fallback = "max-width"
    ) => {
      const source = sanitizeRecordObject(sourceSettings);
      if (isValidImageViewerDefaultMode(source.imageViewerDefaultMode)) {
        return Object.freeze({
          value: source.imageViewerDefaultMode,
          usedLegacy: false,
        });
      }
      if (typeof source.imageViewerDefaultFullDisplay === "boolean") {
        return Object.freeze({
          value: source.imageViewerDefaultFullDisplay ? "full" : "max-width",
          usedLegacy: true,
        });
      }
      return Object.freeze({
        value: normalizeImageViewerDefaultMode(fallback),
        usedLegacy: false,
      });
    };
    const normalizeImageSettings = (settingsSnapshot = {}) => {
      const settings = { ...defaults, ...sanitizeRecordObject(settingsSnapshot) };
      const values = {};
      const migrationReasons = [];
      const normalize = (key, normalizedValue, migrationReason) => {
        values[key] = normalizedValue;
        if (!Object.is(settings[key], normalizedValue)) {
          migrationReasons.push(migrationReason);
        }
      };
      normalize(
        "limitImagesBySize",
        normalizeBooleanWithDefault(settings.limitImagesBySize, true),
        "limit_images_by_size_normalized"
      );
      normalize(
        "useS1PlusImageViewer",
        normalizeBooleanWithDefault(settings.useS1PlusImageViewer, true),
        "use_s1plus_image_viewer_normalized"
      );
      normalize(
        "imageViewerDefaultMode",
        normalizeImageViewerDefaultMode(settings.imageViewerDefaultMode),
        "image_viewer_default_mode_normalized"
      );
      normalize(
        "imageViewerDefaultZoomScalePercent",
        normalizeS1pImageViewerDefaultZoomScalePercent(
          settings.imageViewerDefaultZoomScalePercent
        ),
        "image_viewer_default_zoom_scale_percent_normalized"
      );
      normalize(
        "imageViewerWheelMode",
        normalizeS1pImageViewerWheelMode(settings.imageViewerWheelMode),
        "image_viewer_wheel_mode_normalized"
      );
      normalize(
        "imageViewerWheelZoomStepPercent",
        normalizeBoundedIntegerValue(
          settings.imageViewerWheelZoomStepPercent,
          S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
          S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
          S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT
        ),
        "image_viewer_wheel_zoom_step_percent_normalized"
      );
      normalize(
        "imageViewerWheelScrollStepPercent",
        normalizeBoundedIntegerValue(
          settings.imageViewerWheelScrollStepPercent,
          S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
          S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
          S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT
        ),
        "image_viewer_wheel_scroll_step_percent_normalized"
      );
      normalize(
        "imagePreviewMaxWidth",
        normalizeImagePreviewLimitValue(
          settings.imagePreviewMaxWidth,
          IMAGE_PREVIEW_DEFAULT_WIDTH
        ),
        "image_preview_max_width_normalized"
      );
      normalize(
        "imagePreviewMaxHeight",
        normalizeImagePreviewLimitValue(
          settings.imagePreviewMaxHeight,
          IMAGE_PREVIEW_DEFAULT_HEIGHT
        ),
        "image_preview_max_height_normalized"
      );
      return Object.freeze({
        values: Object.freeze(values),
        migrationReasons: Object.freeze(migrationReasons),
      });
    };

    return Object.freeze({
      resolveChangedPaths,
      projectSyncModal,
      buildSyncSettingsPatch,
      normalizeImageViewerDefaultMode,
      resolveImageViewerDefaultModeSetting,
      normalizeImageSettings,
    });
  };

  return {
    s1pCreateSettingsSemantics,
  };
};
