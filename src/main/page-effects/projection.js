export const createPageEnhancementProjectionModule = ({
  s1pNewDiagnosticOperation,
  s1pRecordDiagnosticEvent,
}) => {
  const s1pCreatePageEnhancementProjection = ({
    settingsSemantics,
    effects = {},
    scopeLimits = {},
  } = {}) => {
    const call = (effectName, ...args) => {
      const effect = effects?.[effectName];
      if (typeof effect !== "function") {
        throw new TypeError(
          `S1 Plus: Page Enhancement effect is unavailable: ${effectName}`
        );
      }
      return effect(...args);
    };
    const outcome = (type, mode) => Object.freeze({ type, mode });
    const isEnabled = (settings, key) => settings?.[key] === true;
    const shouldEnableReadProgress = (settings) =>
      isEnabled(settings, "enableGeneralSettings") &&
      isEnabled(settings, "enableReadProgress");
    const clearKeywordHiddenThreads = () =>
      call("clearKeywordHiddenThreads");

    const projectFull = (settings) => {
      const shouldEnablePostBlocking = isEnabled(
        settings,
        "enablePostBlocking"
      );
      const shouldEnableUserBlocking = isEnabled(
        settings,
        "enableUserBlocking"
      );
      let hasRestoredManagedVisibility = false;
      const ensureManagedVisibilityRestored = () => {
        if (hasRestoredManagedVisibility) {
          return;
        }
        call("restoreManagedVisibility", settings);
        hasRestoredManagedVisibility = true;
      };

      call("manageFloatingControls");
      if (shouldEnablePostBlocking) {
        call("hideBlockedThreads");
        call("hideThreadsByTitleKeyword");
        call("addBlockButtonsToThreads");
        call("applyUserThreadBlocklist");
        call("hideBlockedPosts");
      } else {
        ensureManagedVisibilityRestored();
        call("removeBlockButtonsFromThreads");
        clearKeywordHiddenThreads();
      }
      call("hideLowCombatPowerPosts");

      if (shouldEnableUserBlocking) {
        call("hideBlockedUsersPosts");
      } else {
        ensureManagedVisibilityRestored();
      }
      call("hideBlockedUserQuotes");
      call("hideBlockedUserRatings");
      call("hideBlockedUserNotifications");
      call("hideSystemBlockedPosts");
      call("refreshPostActions");
      if (call("addProfileHeaderBlockButton") !== true) {
        call("scheduleProfileHeaderBlockButtonRefresh", 900);
      }
      call("renameAuthorLinks");
      if (isEnabled(settings, "enableUserTagging")) {
        call("initializeTaggingPopover");
      }
      if (shouldEnableReadProgress(settings)) {
        call("addProgressJumpButtons");
      } else {
        call("removeProgressJumpButtons");
        call("clearReadIndicator");
      }
      call("applyInterfaceCustomizations");
      call("applyImageHiding");
      call("manageImageToggleAllButtons");
      call("applyImageSizeLimits");
      call("applyImageViewerBehavior");
      call("applyNuxDarkTextContrastFix");
      call("applyPlainTextUrlAutolinks");
      call("applyGlobalLinkBehavior");
      if (
        call("addNativeBlacklistImportButton") !== true &&
        call("isNativeBlacklistPage") === true
      ) {
        call("scheduleNativeBlacklistImportButtonRefresh", 700);
      }
      call("ensureMyThreadsQuickLink");
      call("attachReadingProgress");
      call("markRuntimeSnapshot", settings);
      try {
        call("autoSign");
      } catch (error) {
        call("logAutoSignError", error);
      }
    };

    const getConnectedScope = (nodes) =>
      Array.from(nodes || []).filter((node) =>
        call("isConnectedElement", node)
      );
    const canUseScope = (nodes, limit, requiresFull) =>
      !requiresFull &&
      nodes.length > 0 &&
      nodes.length <= Math.max(0, Number(limit) || 0);

    const projectMutation = (event, settings) => {
      const refresh = event.refresh || {};
      if (refresh.navbar === true) {
        call("logNavbarReset");
        call("initializeNavbar");
      }
      if (event.forceFull === true) {
        projectFull(settings);
        return outcome("mutation", "full");
      }

      const scopeSafety = event.scopeSafety || {};
      const scopes = event.scopes || {};
      const threadRows = getConnectedScope(scopes.threadRows);
      const postTables = getConnectedScope(scopes.postTables);
      const quoteScopes = getConnectedScope(scopes.quoteScopes);
      const ratingsScopes = getConnectedScope(scopes.ratingsScopes);
      const notificationScopes = getConnectedScope(scopes.notificationScopes);
      const canUseThreadScope = canUseScope(
        threadRows,
        scopeLimits.threadRows,
        scopeSafety.threadRequiresFull === true
      );
      const canUsePostScope = canUseScope(
        postTables,
        scopeLimits.postTables,
        scopeSafety.postRequiresFull === true
      );
      const canUseQuoteScope = canUseScope(
        quoteScopes,
        scopeLimits.quoteScopes,
        scopeSafety.quoteOverflow === true
      );
      const canUseRatingsScope = canUseScope(
        ratingsScopes,
        scopeLimits.ratingsScopes,
        scopeSafety.ratingsOverflow === true
      );
      const canUseNotificationScope = canUseScope(
        notificationScopes,
        scopeLimits.notificationScopes,
        scopeSafety.notificationOverflow === true
      );
      let usedScopedFallback = false;
      let usedFullFallback = false;
      let shouldRefreshGlobalLinkBehavior = false;

      if (refresh.threads === true) {
        if (isEnabled(settings, "enablePostBlocking")) {
          if (canUseThreadScope) {
            call("addBlockButtonsToThreadRows", threadRows);
            call("applyBlockedThreadVisibilityForRows", threadRows);
            call("applyKeywordThreadHidingForRows", threadRows, {
              rebuildHiddenState: false,
            });
            call("applyUserThreadBlocklistForRows", threadRows);
          } else {
            usedFullFallback = true;
            call("hideBlockedThreads");
            call("hideThreadsByTitleKeyword");
            call("addBlockButtonsToThreads");
            call("applyUserThreadBlocklist");
          }
        }
        if (shouldEnableReadProgress(settings)) {
          if (canUseThreadScope) {
            call("addProgressJumpButtonsForRows", threadRows);
          } else {
            usedFullFallback = true;
            call("addProgressJumpButtons");
          }
        }
        shouldRefreshGlobalLinkBehavior = true;
      }

      if (refresh.posts === true) {
        if (!canUsePostScope) {
          usedFullFallback = true;
        }
        if (isEnabled(settings, "enableUserBlocking")) {
          if (canUsePostScope) {
            call("hideBlockedUsersPostsInTables", postTables);
          } else {
            usedFullFallback = true;
            call("hideBlockedUsersPosts");
          }
          if (refresh.quotes === true) {
            const quoteRoots = canUseQuoteScope
              ? quoteScopes
              : canUsePostScope
                ? postTables
                : null;
            if (!canUseQuoteScope) {
              if (canUsePostScope) {
                usedScopedFallback = true;
              } else {
                usedFullFallback = true;
              }
            }
            call("hideBlockedUserQuotes", quoteRoots);
          }
          if (refresh.ratings === true) {
            const ratingsRoots = canUseRatingsScope
              ? ratingsScopes
              : canUsePostScope
                ? postTables
                : null;
            if (!canUseRatingsScope) {
              if (canUsePostScope) {
                usedScopedFallback = true;
              } else {
                usedFullFallback = true;
              }
            }
            call("hideBlockedUserRatings", ratingsRoots);
          }
          if (refresh.notifications === true) {
            const notificationRoots = canUseNotificationScope
              ? notificationScopes
              : null;
            if (!canUseNotificationScope) {
              usedFullFallback = true;
            }
            call("hideBlockedUserNotifications", notificationRoots);
          }
        }
        if (isEnabled(settings, "enablePostBlocking")) {
          if (canUsePostScope) {
            call("hideBlockedPostsInTables", postTables);
            call("hideLowCombatPowerPostsInTables", postTables);
          } else {
            usedFullFallback = true;
            call("hideBlockedPosts");
            call("hideLowCombatPowerPosts");
          }
        }
        if (isEnabled(settings, "hideSystemBlockedPosts")) {
          call("hideSystemBlockedPosts");
        }
        if (
          isEnabled(settings, "enableUserBlocking") ||
          isEnabled(settings, "enableUserTagging") ||
          isEnabled(settings, "enableBookmarkReplies") ||
          isEnabled(settings, "enablePostBlocking")
        ) {
          if (canUsePostScope) {
            postTables.forEach((postTable) =>
              call("addActionsToSinglePost", postTable)
            );
          } else {
            usedFullFallback = true;
            call("addActionsToPostFooter");
          }
        }
        call("addProfileHeaderBlockButton");
        call("renameAuthorLinks", canUsePostScope ? postTables : null);
        if (isEnabled(settings, "enableUserTagging")) {
          call("initializeTaggingPopover");
        }
        const postScope = canUsePostScope ? postTables : undefined;
        call("applyImageHiding", postScope);
        call("manageImageToggleAllButtons", postScope);
        call("applyImageSizeLimits", postScope);
        call("applyImageViewerBehavior", postScope);
        call("applyNuxDarkTextContrastFix", postScope);
        call("applyPlainTextUrlAutolinks", postScope);
        shouldRefreshGlobalLinkBehavior = true;
        call("attachReadingProgress", canUsePostScope ? postTables : null);
      }
      if (shouldRefreshGlobalLinkBehavior) {
        call("applyGlobalLinkBehavior");
      }
      call("ensureMyThreadsQuickLink");
      const mode = usedFullFallback
        ? "fallback-full"
        : usedScopedFallback
          ? "fallback-scoped"
          : "scoped";
      return outcome("mutation", mode);
    };

    const projectSettingsFeature = (changedPaths, settings) => {
      if (changedPaths.length !== 1) {
        return false;
      }
      const featureKey = changedPaths[0];
      const enabled = isEnabled(settings, featureKey);
      switch (featureKey) {
        case "enableGeneralSettings":
          call("applyInterfaceCustomizations");
          call("applyGlobalLinkBehavior");
          call("applyImageHiding");
          call("manageImageToggleAllButtons");
          call("applyImageSizeLimits");
          call("applyImageViewerBehavior");
          if (enabled) {
            call("addProgressJumpButtons");
          } else {
            call("removeProgressJumpButtons");
            call("clearReadIndicator");
          }
          return true;
        case "enablePostBlocking":
          call(
            enabled
              ? "addBlockButtonsToThreads"
              : "removeBlockButtonsFromThreads"
          );
          call("refreshPostActions");
          call(enabled ? "hideBlockedPosts" : "showBlockedPosts");
          call("hideLowCombatPowerPosts");
          return true;
        case "enableUserBlocking":
          call("refreshPostActions");
          call(enabled ? "hideBlockedUsersPosts" : "showBlockedUsers");
          call("hideBlockedUserQuotes");
          call("hideBlockedUserRatings");
          call("hideBlockedUserNotifications");
          return true;
        case "enableUserTagging":
        case "enableBookmarkReplies":
          call("refreshPostActions");
          return true;
        case "enableReadProgress":
          if (enabled) {
            call("addProgressJumpButtons");
            call("attachReadingProgress");
          } else {
            call("removeProgressJumpButtons");
            call("clearReadIndicator");
            call("resetReadingProgress");
          }
          return true;
        case "enableNavCustomization":
          call("initializeNavbar");
          return true;
        default:
          return false;
      }
    };

    const projectSettingsIntents = (runtimeIntents, settings, origin) => {
      const intents = new Set(runtimeIntents || []);
      if (intents.has("navbar_initialize")) {
        call("initializeNavbar");
      } else if (intents.has("navbar_sync_button")) {
        call("updateNavbarSyncButton");
      }
      if (intents.has("interface_customizations")) {
        call("applyInterfaceCustomizations");
      }
      if (intents.has("title_sync_status")) {
        call(
          "refreshTitleSyncStatus",
          origin === "settings_modal" ? "settings_saved" : "settings_changed"
        );
      }
      if (intents.has("floating_controls")) {
        call("manageFloatingControls");
      }
      if (intents.has("image_hiding")) {
        call("applyImageHiding");
      }
      if (intents.has("image_toggle_buttons")) {
        call("manageImageToggleAllButtons");
      }
      if (intents.has("image_size_limits")) {
        call("applyImageSizeLimits");
      }
      if (intents.has("image_viewer_behavior")) {
        call("applyImageViewerBehavior");
      }
      if (intents.has("image_viewer_transform")) {
        call("imageViewerDefaultTransform");
      }
      if (intents.has("global_link_behavior")) {
        call("applyGlobalLinkBehavior");
      }
      if (intents.has("plain_text_autolinks")) {
        call("applyPlainTextUrlAutolinks");
      }
      if (intents.has("progress_buttons")) {
        const shouldShowProgressButtons = shouldEnableReadProgress(settings);
        if (origin === "settings_modal") {
          call("removeProgressJumpButtons");
          if (shouldShowProgressButtons) {
            call("addProgressJumpButtons");
          }
        } else if (
          shouldShowProgressButtons &&
          call("isThreadListPage") === true
        ) {
          call("scheduleProgressJumpButtonsRefresh");
        }
      }
      if (intents.has("read_indicator")) {
        if (!isEnabled(settings, "showReadIndicator")) {
          call("clearReadIndicator");
        } else if (shouldEnableReadProgress(settings)) {
          call("attachReadingProgress");
        }
      }
      if (intents.has("hide_system_blocked_posts")) {
        call("hideSystemBlockedPosts");
      }
      if (intents.has("low_combat_power_posts")) {
        call("hideLowCombatPowerPosts");
      }
      if (intents.has("restore_blocked_content")) {
        call("applyInterfaceCustomizations");
      }
    };

    const projectSettings = (event, settings) => {
      const changedPaths = Array.from(event.changedPaths || [])
        .map((path) => String(path || "").trim())
        .filter(Boolean);
      const semantics = settingsSemantics.resolveChangedPaths(changedPaths);
      if (
        event.origin === "settings_modal" &&
        semantics.effectClass === "full" &&
        projectSettingsFeature(changedPaths, settings)
      ) {
        call("markRuntimeSnapshot", settings);
        return outcome("settings", "targeted-feature");
      }
      if (
        event.forceFull === true ||
        changedPaths.length === 0 ||
        semantics.effectClass === "full"
      ) {
        call("initializeNavbar");
        projectFull(settings);
        return outcome("settings", "full");
      }
      projectSettingsIntents(semantics.runtimeIntents, settings, event.origin);
      if (event.origin === "settings_modal") {
        call("markRuntimeSnapshot", settings);
      }
      return outcome("settings", "targeted");
    };

    const projectCoreData = (event, settings) => {
      const intents = new Set(Array.from(event.intents || []));
      if (intents.has("blocked_threads")) {
        if (isEnabled(settings, "enablePostBlocking")) {
          call("hideBlockedThreads");
          call("applyUserThreadBlocklist");
          call("hideThreadsByTitleKeyword");
        } else {
          call("restoreManagedVisibility", settings);
          clearKeywordHiddenThreads();
        }
      }
      if (intents.has("blocked_users")) {
        call("restoreManagedVisibility", settings);
        if (isEnabled(settings, "enableUserBlocking")) {
          call("hideBlockedUsersPosts");
        }
        call("hideBlockedUserQuotes");
        call("hideBlockedUserRatings");
        call("hideBlockedUserNotifications");
        if (isEnabled(settings, "enablePostBlocking")) {
          call("applyUserThreadBlocklist");
        }
      }
      if (intents.has("blocked_posts")) {
        call("restoreManagedVisibility", settings);
        if (isEnabled(settings, "enablePostBlocking")) {
          call("hideBlockedPosts");
        }
      }
      if (
        intents.has("read_progress") &&
        shouldEnableReadProgress(settings)
      ) {
        if (call("isThreadListPage") === true) {
          call("scheduleProgressJumpButtonsRefresh");
        } else if (call("hasPostTables") === true) {
          call("attachReadingProgress");
          if (isEnabled(settings, "showReadIndicator")) {
            call("refreshReadIndicatorFromProgress");
          }
        }
      }
      if (intents.has("title_filter_rules")) {
        if (isEnabled(settings, "enablePostBlocking")) {
          call("hideThreadsByTitleKeyword");
        } else {
          clearKeywordHiddenThreads();
        }
      }
      if (
        intents.has("thread_actions") &&
        (isEnabled(settings, "enableUserTagging") ||
          isEnabled(settings, "enableBookmarkReplies") ||
          isEnabled(settings, "enablePostBlocking")) &&
        call("hasPostTables") === true
      ) {
        call("refreshPostActions");
      }
      return outcome("core-data", "targeted");
    };

    const project = (event = {}) => {
      const type = String(event?.type || "full");
      const settings = event?.settings || {};
      switch (type) {
        case "mutation":
          return projectMutation(event, settings);
        case "settings":
          return projectSettings(event, settings);
        case "core-data":
          return projectCoreData(event, settings);
        case "full":
        default:
          projectFull(settings);
          return outcome("full", "full");
      }
    };

    return Object.freeze({ project: (event = {}) => {
      const operationId = s1pNewDiagnosticOperation("projection");
      const startedAt = Date.now();
      try {
        const result = project(event);
        s1pRecordDiagnosticEvent("projection.completed", { module: "page", operationId,
          status: "success", message: "页面功能投影已完成", verbose: event.type === "mutation",
          details: { type: event.type || "full", result, durationMs: Date.now() - startedAt } });
        return result;
      } catch (error) {
        s1pRecordDiagnosticEvent("projection.failed", { module: "page", operationId, level: "error",
          status: "failure", message: "页面功能投影失败", details: { type: event.type || "full", error } });
        throw error;
      }
    } });
  };

  return {
    s1pCreatePageEnhancementProjection,
  };
};
