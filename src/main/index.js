import { sha256, deterministicSort } from "../shared/hash.js";
import {
escapeHTML,
escapeAttr,
isAllowedAbsoluteUrl,
getSafeUrlAttributeValue,
isSafeUrlAttributeValue,
} from "../shared/sanitize.js";
import {
isObjectRecord,
UNSAFE_RECORD_KEYS,
isUnsafeRecordKey,
hasUnsafeRecordKeys,
sanitizeRecordObject,
normalizeCustomNavLinks,
normalizeNumericId,
extractUidFromProfileHref,
deepCloneSyncValue,
} from "../shared/utils.js";
import { createEditorPasteModule } from "./editor-paste/index.js";
import { createFloatingControlsManager } from "./floating-controls/index.js";
import { createDebugModule } from "./debug/index.js";
import { createNavbarModule, navbarLayoutDebugSnapshot } from "./navbar/index.js";
import { createImageViewerModule } from "./image-viewer/index.js";
import {
  getS1pLayoutViewportWidth,
  getS1pLayoutViewportHeight,
  initializeReloadScrollRestorationGuard,
  getPostHashTargetCandidateIds,
  getPostAnchorScrollOffsetPx,
  getPostHashAnchorScrollTop,
  initializePostHashAnchorAlignment,
} from "./page-effects/scroll-guard.js";
import {
  getPostTableById,
  OPEN_IN_NEW_TAB_CONTROL_CONFIGS,
  createDomEffectsModule,
} from "./page-effects/dom-effects.js";
import { createSettingsSemanticsModule } from "./page-effects/settings-semantics.js";
import { createPageEnhancementProjectionModule } from "./page-effects/projection.js";
import { createInitModule } from "./init/index.js";
import {
  isComparableObjectValue,
  areComparableValuesEqual,
  hasComparableValueChanged,
  getCoreBusinessDataShardIndex,
  s1pCreateCoreBusinessDataGmAdapter,
  s1pCreateCoreBusinessDataMemoryAdapter,
  createCoreBusinessDataFactory,
} from "./core-data/index.js";
import { createSyncResultPhasePolicyModule } from "./sync/result-phase-policy.js";
import { createSyncLifecycleAdapterModule } from "./sync/lifecycle-adapter.js";
import { createPendingDirtySchedulerModule } from "./sync/dirty-scheduler.js";
import { createTitleSyncStatusModule } from "./sync/title-status.js";
import { createSyncTransportModule } from "./sync/transport.js";
import { createSyncSystemFacadeModule } from "./sync/system-facade.js";
import { createReadingProgressUiModule } from "./core-data/reading-progress.js";
import {
configureThemeAssets,
isS1NuxEnabled,
s1pThemeCompatibilityReconcileCount,
NUX_DETECTION_RETRY_DELAYS,
resolveNuxRenderedThemeEvidence,
resolveS1pThemeState,
readS1pThemeState,
getCurrentS1pThemeState,
applyNuxSegmentedContrastFix,
applyNuxVineTabToneFix,
applyNuxTransitionIsolationFix,
applyNuxSettingsScrollbarThemeFix,
applyNuxDarkTextContrastFix,
reconcileS1pThemeState,
initializeS1pThemeSynchronization,
disposeS1pThemeSynchronization,
detectS1Nux,
} from "./theme/index.js";

const SCRIPT_VERSION = "7.2.6";
const SCRIPT_RELEASE_DATE = "2026-12-02";
// 调试面板入口分两套：本地开发版点版本号左侧的隐藏命中区，一次点击即可打开；
// 发布产物由 scripts/build-release-artifact.js 把这里翻成 false，回落到原来的
// 「页脚悬停 5 秒出现小圆点，再点击」入口。
const S1P_DEBUG_ENTRY_QUICK_ACCESS = true;

const S1P_STATIC_DATA_RESOURCE_NAME = "s1p-static-data";
const loadS1pStaticData = () => {
  if (typeof GM_getResourceText !== "function") {
    return {};
  }
  try {
    const parsed = JSON.parse(
      GM_getResourceText(S1P_STATIC_DATA_RESOURCE_NAME)
    );
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    return {};
  }
};
const S1P_STATIC_DATA = loadS1pStaticData();
const S1P_STATIC_ICONS =
  S1P_STATIC_DATA.icons && typeof S1P_STATIC_DATA.icons === "object"
    ? S1P_STATIC_DATA.icons
    : {};
const S1P_NAMED_STATIC_ICONS =
  S1P_STATIC_ICONS.named && typeof S1P_STATIC_ICONS.named === "object"
    ? S1P_STATIC_ICONS.named
    : {};
const S1P_UI_SHOWCASE_DATA =
  S1P_STATIC_DATA.uiShowcase &&
  typeof S1P_STATIC_DATA.uiShowcase === "object"
    ? S1P_STATIC_DATA.uiShowcase
    : {};
const getS1pStaticIcon = (name) =>
  typeof S1P_NAMED_STATIC_ICONS[name] === "string"
    ? S1P_NAMED_STATIC_ICONS[name]
    : "";
const S1P_UI_TEMPLATES =
  S1P_STATIC_DATA.templates &&
  typeof S1P_STATIC_DATA.templates === "object"
    ? S1P_STATIC_DATA.templates
    : {};
const getS1pUiTemplate = (name, replacements = {}) => {
  let template =
    typeof S1P_UI_TEMPLATES[name] === "string" ? S1P_UI_TEMPLATES[name] : "";
  if (!template) {
    return '<div class="s1p-settings-group">设置模板资源未加载，请更新 S1 Plus。</div>';
  }
  for (const [key, value] of Object.entries(replacements)) {
    template = template.replaceAll(`{{${key}}}`, () => String(value));
  }
  return template;
};

let s1pDiagnosticConsoleWrite = false;
let s1pPendingSyncTrace = null;
let s1pSyncTraceFlushTimer = null;
// A page lifecycle transition must fence the short lock-acquisition window.
// Running transactions keep their lease until their normal settlement/TTL.
let s1pSyncPageLifecycleUnloading = false;
let s1pSyncPageLifecycleGeneration = 0;
let s1pCancelPendingSyncLockAcquisitions = () => ({
  status: "skipped",
  reason: "lock_cancellation_not_ready",
});
const s1pIsSyncPageLifecycleUnloading = () =>
  s1pSyncPageLifecycleUnloading === true;
const s1pSetSyncPageLifecycleUnloading = (
  value,
  reason = "",
  { forceGeneration = false } = {}
) => {
  const unloading = value === true;
  const stateChanged = s1pSyncPageLifecycleUnloading !== unloading;
  s1pSyncPageLifecycleUnloading = unloading;
  const generation =
    stateChanged || forceGeneration
      ? ++s1pSyncPageLifecycleGeneration
      : s1pSyncPageLifecycleGeneration;
  if (!unloading) {
    return { status: "ready", reason: reason || "lifecycle_recovered", generation };
  }
  let cancellation = { status: "skipped", reason: "no_provisional_acquisition" };
  try {
    cancellation = s1pCancelPendingSyncLockAcquisitions({ reason, generation });
  } catch (error) {
    cancellation = { status: "failure", reason: "lock_cancellation_failed" };
    try {
      s1pRecordDiagnosticEvent("lock.acquisition_cancellation_failed", {
        module: "sync.lock",
        level: "error",
        status: "failure",
        reason: "lock_cancellation_failed",
        message: "页面生命周期切换时取消临时锁失败",
        details: { lifecycleReason: reason, lifecycleGeneration: generation, error },
      });
    } catch (_) {
      // Diagnostics must never prevent the lifecycle fence from being set.
    }
  }
  return { status: "unloading", reason: reason || "lifecycle_unload", generation, cancellation };
};






/**
 * 对受限场景中的 HTML 片段进行白名单清洗。
 * 仅保留允许标签与允许属性，剔除注释、事件处理器与 javascript: 链接。
 * @param {any} html
 * @param {string[]} allowedTags
 * @param {Record<string, string[]>} allowedAttrsByTag
 * @returns {string}
 */
const S1P_EMPTY_ATTR_SET = new Set();
const S1P_UNSAFE_STYLE_REGEX =
  /(expression\s*\(|javascript:|vbscript:|data\s*:\s*text\/html)/i;
const s1pCompileHtmlSanitizerPolicy = (allowedTags = [], allowedAttrsByTag = {}) => {
  const allowedTagSet = new Set(
    allowedTags.map((tag) => String(tag).toUpperCase())
  );
  const normalizedAllowedAttrsByTag = Object.create(null);
  Object.keys(allowedAttrsByTag).forEach((tag) => {
    normalizedAllowedAttrsByTag[String(tag).toUpperCase()] = new Set(
      (allowedAttrsByTag[tag] || []).map((attr) => String(attr).toLowerCase())
    );
  });
  return { allowedTagSet, normalizedAllowedAttrsByTag };
};

const s1pSanitizeHtmlWithPolicy = (html, policy) => {
  const rawHtml = String(html ?? "");
  if (!rawHtml) {
    return "";
  }
  const template = document.createElement("template");
  template.innerHTML = rawHtml;
  const { allowedTagSet, normalizedAllowedAttrsByTag } = policy;

  const sanitizeNode = (root) => {
    const children = Array.from(root.childNodes);
    for (let i = 0; i < children.length; i += 1) {
      const node = children[i];
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tagName = node.tagName.toUpperCase();
        if (!allowedTagSet.has(tagName)) {
          node.replaceWith(document.createTextNode(node.textContent || ""));
          continue;
        }

        const allowedAttrs =
          normalizedAllowedAttrsByTag[tagName] || S1P_EMPTY_ATTR_SET;
        const attrs = Array.from(node.attributes);
        for (let j = 0; j < attrs.length; j += 1) {
          const attr = attrs[j];
          const attrName = attr.name.toLowerCase();
          const attrValue = String(attr.value || "");

          if (attrName.startsWith("on")) {
            node.removeAttribute(attr.name);
            continue;
          }

          if (attrName === "href" || attrName === "xlink:href") {
            const safeUrlValue = getSafeUrlAttributeValue(attrValue, {
              allowEmpty: true,
            });
            if (safeUrlValue === null) {
              node.removeAttribute(attr.name);
              continue;
            }
            if (safeUrlValue !== attrValue) {
              node.setAttribute(attr.name, safeUrlValue);
            }
          }

          if (
            attrName === "style" &&
            S1P_UNSAFE_STYLE_REGEX.test(attrValue)
          ) {
            node.removeAttribute(attr.name);
            continue;
          }

          if (!allowedAttrs.has(attrName)) {
            node.removeAttribute(attr.name);
          }
        }

        sanitizeNode(node);
        continue;
      }

      if (node.nodeType === Node.COMMENT_NODE) {
        node.remove();
      }
    }
  };

  sanitizeNode(template.content);
  return template.innerHTML;
};

const sanitizeHtmlFragment = (html, allowedTags = [], allowedAttrsByTag = {}) =>
  s1pSanitizeHtmlWithPolicy(
    html,
    s1pCompileHtmlSanitizerPolicy(allowedTags, allowedAttrsByTag)
  );

const S1P_SUBTITLE_SANITIZE_POLICY = s1pCompileHtmlSanitizerPolicy(
  ["br", "strong", "b", "em", "i", "code", "p", "span"],
  {}
);
const sanitizeSubtitleHtml = (html) =>
  s1pSanitizeHtmlWithPolicy(html, S1P_SUBTITLE_SANITIZE_POLICY);

const S1P_INLINE_ACTION_LABEL_SANITIZE_POLICY = s1pCompileHtmlSanitizerPolicy(
  ["svg", "path", "span", "polyline", "circle"],
  {
    svg: [
      "xmlns",
      "viewbox",
      "fill",
      "width",
      "height",
      "style",
      "stroke",
      "stroke-width",
      "stroke-linecap",
      "stroke-linejoin",
    ],
    path: [
      "class",
      "d",
      "fill",
      "style",
      "stroke",
      "stroke-width",
      "stroke-linecap",
      "stroke-linejoin",
    ],
    span: ["class", "style"],
    polyline: [
      "points",
      "fill",
      "style",
      "stroke",
      "stroke-width",
      "stroke-linecap",
      "stroke-linejoin",
    ],
    circle: [
      "class",
      "cx",
      "cy",
      "r",
      "fill",
      "style",
      "stroke",
      "stroke-width",
      "stroke-linecap",
      "stroke-linejoin",
    ],
  }
);
const S1P_INLINE_ACTION_LABEL_CACHE_MAX = 256;
const s1pSanitizedInlineActionLabelCache = new Map();
const sanitizeInlineActionLabelHtml = (html) => {
  const key = String(html ?? "");
  if (!key) {
    return "";
  }
  const cached = s1pSanitizedInlineActionLabelCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const sanitized = s1pSanitizeHtmlWithPolicy(
    key,
    S1P_INLINE_ACTION_LABEL_SANITIZE_POLICY
  );
  if (s1pSanitizedInlineActionLabelCache.size >= S1P_INLINE_ACTION_LABEL_CACHE_MAX) {
    s1pSanitizedInlineActionLabelCache.clear();
  }
  s1pSanitizedInlineActionLabelCache.set(key, sanitized);
  return sanitized;
};

const setSanitizedIconHtml = (element, html) => {
  if (!element) return;
  element.innerHTML = sanitizeInlineActionLabelHtml(html);
};

const sanitizeAdvancedModalHtml = (html) =>
  sanitizeHtmlFragment(
    html,
    ["a", "br", "code", "div", "h2", "p", "span", "strong"],
    {
      a: ["class", "href", "rel", "target", "title"],
      br: [],
      code: ["class", "style"],
      div: ["class", "style"],
      h2: ["class", "style"],
      p: ["class", "style"],
      span: ["class", "style"],
      strong: ["class", "style"],
    }
  );

// --- [新增] 全局状态标志，用于防止启动时的同步竞态条件 ---
let isInitialSyncInProgress = false;
let syncDirtyDuringSync = false;
let syncDirtyNeedsFollowUpSync = false;
let syncDirtyTimestamp = 0;
let isBackgroundAutoSyncInProgress = false;
let manualSyncInFlightPromise = null;
let forceSyncInFlight = false;
let navbarPersistentSyncAlertDismissedSignature = null;
let hasPendingBackgroundSync = false;
let backgroundSyncRetryTimeout = null;
let lastForegroundProbeAt = 0;
let foregroundProbeInFlightPromise = null;
let foregroundRemoteSyncCheckInFlightPromise = null;
let foregroundProbeIndicatorDelayTimer = null;
let foregroundProbeIndicatorReleaseTimer = null;
let foregroundProbeIndicatorVisibleSince = 0;
let foregroundProbeIndicatorSource = "";
let foregroundProbeIndicatorReason = "";
let startupSyncUserInteractionAt = 0;
let lastUserInteractionAt = 0;
let visibleRemoteProbeTimer = null;
let currentVisibleProbeIntervalMs = 0;
let pendingAutoPullReloadTimer = null;
let pendingAutoPullReloadReason = "";
let foregroundRemoteSyncRetryTimer = null;
let foregroundRemoteSyncRetryDueAt = 0;
let foregroundRemoteSyncRetryAttempts = 0;
let foregroundRemoteSyncRetryReason = "";
let foregroundRemoteSyncRetryIndicatorReason = "";
let foregroundRemoteSyncRetryIndicatorOperation = "";
let foregroundRemoteSyncRetryExpectedRequestId = "";
let foregroundRemoteSyncRetryExpectedRemoteUpdatedAt = "";
let foregroundRemoteSyncRetryGeneration = 0;
let foregroundRemoteSyncRetryOwnerToken = null;
let foregroundRemoteSyncRetryOwnerSequence = 0;
let foregroundRemoteSyncRecoveryTimer = null;
let foregroundRemoteSyncRecoveryDueAt = 0;
let foregroundRemoteSyncRecoveryRequestId = "";
let foregroundFollowUpSoftBlockState = null;
let lastAutoSyncIndicatorDisplaySession = null;
let autoSyncIndicatorDisplaySessionHiddenAt = 0;
let defaultManualSyncIntentCoordinator = null;
let manualSyncIntentBoundaryHandler = null;
let manualSyncPriorityGateEvaluator = () => false;
let syncExecutionSettlementDepth = 0;
let manualSyncIntentBoundaryDeferred = false;
const activeRemoteSyncRequestHandles = new Set();
let remoteSyncCancelGeneration = 0;
let remoteSyncCancelReason = "manual_override";
let lastForegroundProbeFeedbackState = {
  key: "",
  timestamp: 0,
};

const isManualSyncActionBusy = () =>
  Boolean(manualSyncInFlightPromise || forceSyncInFlight);
let backgroundSyncRetryAttempts = 0;
let backgroundSyncLockHeartbeatTimer = null;
let manualSyncLockHeartbeatTimer = null;
let startupSyncLockHeartbeatTimer = null;
let foregroundFollowUpSyncLockHeartbeatTimer = null;
const syncLockHeartbeatAuthorityTokens = new Map();
// Keep the token that belongs to the latest local acquisition so convenience
// wrappers cannot release or renew a newer lock with an empty token.
const syncLockExecutionAuthorityTokens = new Map();
const syncLockRenewalFailureReasons = new Map();
let isAutoSignInFlight = false;
let s1pAutoSignRetryTimer = null;
let readingProgressModalEscHandler = null;
let settingsModalEscKeydownHandler = null;
const blurCurrentFocusSoon = (delayMs = 0) => {
  const safeDelayMs = Math.max(0, Number(delayMs) || 0);
  window.setTimeout(() => {
    window.requestAnimationFrame(() => {
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLElement) {
        activeElement.blur();
      }
    });
  }, safeDelayMs);
};
const blurFocusAfterEscClose = (settleDelayMs = 0) => {
  blurCurrentFocusSoon(0);
  const safeSettleDelayMs = Math.max(0, Number(settleDelayMs) || 0);
  if (safeSettleDelayMs > 0) {
    blurCurrentFocusSoon(safeSettleDelayMs + 24);
  }
};
const bindEscCloseForStyledModal = ({
  onClose,
  shouldHandle = null,
  blurAfterCloseMs = 0,
} = {}) => {
  if (typeof onClose !== "function") {
    return null;
  }
  const handler = (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (typeof shouldHandle === "function" && shouldHandle(event) !== true) {
      return;
    }
    event.preventDefault();
    onClose();
    blurFocusAfterEscClose(blurAfterCloseMs);
  };
  document.addEventListener("keydown", handler);
  return handler;
};
const unbindEscCloseForStyledModal = (handler) => {
  if (typeof handler !== "function") {
    return null;
  }
  document.removeEventListener("keydown", handler);
  return null;
};
const clearSettingsModalEscKeydownHandler = () => {
  settingsModalEscKeydownHandler = unbindEscCloseForStyledModal(
    settingsModalEscKeydownHandler
  );
};
const clearReadingProgressModalEscHandler = () => {
  readingProgressModalEscHandler = unbindEscCloseForStyledModal(
    readingProgressModalEscHandler
  );
};
const BACKGROUND_SYNC_OWNER_ID = `tab_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
const BACKGROUND_SYNC_LOCK_KEY = "s1p_background_sync_lock";
const BACKGROUND_SYNC_LOCK_TTL_MS = 45 * 1000;
const BACKGROUND_SYNC_LOCK_HEARTBEAT_MS = 10 * 1000;
const BACKGROUND_SYNC_LOCK_RETRY_DELAY_MS = 8 * 1000;
const BACKGROUND_SYNC_MAX_RETRY_ATTEMPTS = 120;
const BACKGROUND_SYNC_MAX_DRAIN_LOOPS = 3;
const GLOBAL_SYNC_LOCK_KEY = "s1p_sync_global_lock";
const SYNC_LOCK_MODE_MANUAL = "manual";
const SYNC_LOCK_MODE_BACKGROUND = "background";
const SYNC_LOCK_MODE_STARTUP = "startup";
const SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP = "foreground_followup";
const SYNC_PREEMPT_SCOPE_ALL = "all";
const SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY = "automatic_only";
const MANUAL_SYNC_LOCK_KEY = "s1p_manual_sync_lock";
const MANUAL_SYNC_LOCK_TTL_MS = 3 * 60 * 1000;
const MANUAL_SYNC_LOCK_HEARTBEAT_MS = 10 * 1000;
const STARTUP_SYNC_LOCK_KEY = "s1p_startup_sync_lock";
const STARTUP_SYNC_LOCK_TTL_MS = 3 * 60 * 1000;
const STARTUP_SYNC_LOCK_HEARTBEAT_MS = 10 * 1000;
const FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY =
  "s1p_foreground_followup_sync_lock";
const FOREGROUND_FOLLOWUP_SYNC_LOCK_TTL_MS = 45 * 1000;
const FOREGROUND_FOLLOWUP_SYNC_LOCK_HEARTBEAT_MS = 10 * 1000;
const SYNC_LOCK_VERIFY_DELAY_MS = 50;
// 持有者页面真正离开后，执行锁不再有任何续租来源。保留整段模式 TTL
// 只会让其他标签页（以及已登记的手动请求）空等三分钟，因此离场时把锁
// 的失效时间压缩到这个窗口：它只需覆盖已发出请求可能落地的最大时长。
const DEPARTED_SYNC_LOCK_RETAIN_TTL_MS = 45 * 1000;
// LAN 传输的 push 由 hub 做 baseVersion CAS，旧请求晚到只会 409 重试，
// 不存在覆盖风险；因此离场后只需留一个很短的收尾窗口，让别的标签页
// （以及用户手动推送）立刻接管，而不是干等 45 秒。
const DEPARTED_LAN_SYNC_LOCK_RETAIN_TTL_MS = 1500;

const REMOTE_SYNC_REQUEST_TIMEOUT_MS = 12 * 1000;
const REMOTE_SYNC_MAX_RETRIES = 2;
const REMOTE_SYNC_RETRY_BASE_DELAY_MS = 600;
const REMOTE_SYNC_RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const REMOTE_VERSION_CONFLICT_CODE = "REMOTE_VERSION_CHANGED";
const REMOTE_SYNC_CANCELLED_CODE = "REMOTE_SYNC_CANCELLED";
const REMOTE_SYNC_AUTH_REJECTED_CODE = "REMOTE_SYNC_AUTH_REJECTED";
const READ_PROGRESS_SYNC_DEBOUNCE_MS = 20 * 1000;
const READ_PROGRESS_SYNC_DEBOUNCE_LAN_MS = 1000;
const DEFAULT_SYNC_DEBOUNCE_MS = 5 * 1000;
const BACKGROUND_SYNC_DEBOUNCE_STATE_KEY =
  "s1p_background_sync_debounce_state";
const BACKGROUND_SYNC_DEBOUNCE_OWNER_LEASE_MS = 30 * 1000;
const BACKGROUND_SYNC_DEBOUNCE_OWNER_HEARTBEAT_MS = 10 * 1000;
const BACKGROUND_SYNC_DEBOUNCE_OWNER_RECOVERY_GRACE_MS = 50;
const BACKGROUND_SYNC_DEBOUNCE_MAX_WAIT_MS = 60 * 1000;
const BACKGROUND_SYNC_DEBOUNCE_FOLLOW_UP_SETTLE_MS = 600;
const BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT = 20;
const MANUAL_SYNC_INTENT_PHASE_QUEUED =
  "waiting_for_execution_boundary";
const MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION =
  "awaiting_confirmation";
const MANUAL_SYNC_INTENT_STALE_MS = 30 * 60 * 1000;
const SHARED_BACKGROUND_SYNC_RESCHEDULE_LOG_THROTTLE_MS = 5000;
const SYNC_CONFLICT_MODAL_COOLDOWN_MS = 2 * 60 * 1000;
const SYNC_CONFLICT_MODAL_COOLDOWN_GROUP_MAP = Object.freeze({
  background_conflict: "sync_conflict",
  startup_conflict: "sync_conflict",
  auto_conflict_paused: "sync_conflict",
  startup_local_newer: "sync_conflict",
  local_changed_during_sync: "sync_conflict",
});
const SYNC_DIAGNOSTICS_KEY = "s1p_sync_diagnostics";
const AUTO_SYNC_FAILURE_COUNT_KEY = "s1p_auto_sync_failure_count";
const AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY = "s1p_auto_sync_circuit_open_until";
const AUTO_SYNC_CONFLICT_PAUSE_KEY = "s1p_auto_sync_conflict_pause";
const PENDING_CLEANUP_INFO_KEY = "s1p_pending_cleanup_info";
const PENDING_AUTO_SYNC_KEY = "s1p_pending_auto_sync_request";
const PENDING_FOREGROUND_REMOTE_SYNC_KEY =
  "s1p_pending_foreground_remote_sync_request";
const PENDING_FOREGROUND_REMOTE_SYNC_CURRENT_KEY =
  `${PENDING_FOREGROUND_REMOTE_SYNC_KEY}:current`;
const PENDING_FOREGROUND_REMOTE_SYNC_RECORD_KEY_PREFIX =
  `${PENDING_FOREGROUND_REMOTE_SYNC_KEY}:record:`;
const PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX =
  `${PENDING_FOREGROUND_REMOTE_SYNC_KEY}:terminal:`;
const PENDING_FOREGROUND_REMOTE_SYNC_RECORD_RETENTION_MS =
  7 * 24 * 60 * 60 * 1000;
const LEGACY_PENDING_MANUAL_SYNC_INTENT_KEY =
  "s1p_pending_manual_sync_intent";
const LEGACY_PENDING_MANUAL_SYNC_INTENT_RECORD_KEY_PREFIX =
  "s1p_pending_manual_sync_intent:";
const LAST_LOCAL_DIRTY_PROVENANCE_KEY = "s1p_last_local_dirty_provenance";
const LAST_LOCAL_MODIFIED_KEY = "s1p_last_modified";
const LAST_SYNC_TIMESTAMP_KEY = "s1p_last_sync_timestamp";
const DEFERRED_STARTUP_SYNC_KEY = "s1p_deferred_startup_sync";
const STARTUP_AUTO_SYNC_LAST_TS_KEY = "s1p_startup_auto_sync_last_ts";
const SYNC_TRIGGER_SOURCE_DAILY_STARTUP = "daily_startup";
const SYNC_TRIGGER_SOURCE_PER_LOAD = "per_load";
const SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE = "page_load_visible";
const SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME = "foreground_resume";
const SYNC_TRIGGER_SOURCE_VISIBLE_POLL = "visible_poll";
const SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH = "background_push";
const SYNC_TRIGGER_SOURCE_MANUAL_SYNC = "manual_sync";
const AUTO_SYNC_MODE_BACKGROUND = "background";
const AUTO_SYNC_MODE_STARTUP = "startup";
const AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP = "foreground_followup";
const AUTO_SYNC_CLEAN_STATE_COOLDOWN_MS = 5 * 60 * 1000;
const AUTO_SYNC_CLEAN_STATE_LOG_THROTTLE_MS = 30 * 1000;
const FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_TAB = "tab";
const FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_THREAD = "thread";
const FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON =
  "foreground_soft_block_waiting_for_change";
const FOREGROUND_REMOTE_SYNC_RECOVERY_DELAY_MS = 600;
const FOREGROUND_REMOTE_SYNC_RECOVERY_LOCK_BUFFER_MS = 100;
const LEGACY_AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND = "background";
const LEGACY_AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_FOLLOWUP =
  "foreground_followup";
const AUTO_SYNC_INDICATOR_STATE_KEY = "s1p_auto_sync_indicator_state";
const AUTO_SYNC_INDICATOR_PHASE_IDLE = "idle";
const AUTO_SYNC_INDICATOR_PHASE_PENDING = "pending";
const AUTO_SYNC_INDICATOR_PHASE_RUNNING = "running";
const AUTO_SYNC_INDICATOR_PHASE_SUCCESS = "success";
const AUTO_SYNC_INDICATOR_PHASE_FAILURE = "failure";
const AUTO_SYNC_INDICATOR_PHASE_CONFLICT = "conflict";
const SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR = "navbar";
const SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE = "title";
const AUTO_SYNC_INDICATOR_OPERATION_SYNC = "sync";
const AUTO_SYNC_INDICATOR_OPERATION_PUSH = "push";
const AUTO_SYNC_INDICATOR_OPERATION_PULL = "pull";
const AUTO_SYNC_INDICATOR_OPERATION_PROBE = "probe";
const AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY =
  "foreground_probe_verification_retry";
const AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY =
  "foreground_probe_changed_retry";
const AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND =
  SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH;
const AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP =
  SYNC_TRIGGER_SOURCE_DAILY_STARTUP;
const AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD = SYNC_TRIGGER_SOURCE_PER_LOAD;
const AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE =
  SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE;
const AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME =
  SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME;
const AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL =
  SYNC_TRIGGER_SOURCE_VISIBLE_POLL;
const AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC =
  SYNC_TRIGGER_SOURCE_MANUAL_SYNC;
const AUTO_SYNC_INDICATOR_ENTER_DURATION_MS = 320;
const AUTO_SYNC_INDICATOR_EXIT_DURATION_MS = 260;
const AUTO_SYNC_INDICATOR_TRANSITION_CLEANUP_MS =
  Math.max(
    AUTO_SYNC_INDICATOR_ENTER_DURATION_MS,
    AUTO_SYNC_INDICATOR_EXIT_DURATION_MS
  ) + 40;
const AUTO_SYNC_INDICATOR_DEBUG_PANEL_ID = "s1p-auto-sync-debug-panel";
const AUTO_SYNC_INDICATOR_DEBUG_PHASE_OPTIONS = Object.freeze({
  allowRunning: true,
  allowPending: true,
});
const AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_PHASES = Object.freeze([
  AUTO_SYNC_INDICATOR_PHASE_IDLE,
  AUTO_SYNC_INDICATOR_PHASE_PENDING,
  AUTO_SYNC_INDICATOR_PHASE_RUNNING,
  AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
]);
const AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_STEPS = Object.freeze(
  AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_PHASES.map((phase) =>
    Object.freeze({ phase })
  )
);
const AUTO_SYNC_INDICATOR_DEBUG_PHASE_BUTTONS = Object.freeze([
  {
    label: "待机",
    action: "idle",
    phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
    reason: "debug_idle",
  },
  {
    label: "Pending",
    action: "pending",
    phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
    reason: "debug_pending",
  },
  {
    label: "Running",
    action: "running",
    phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
    reason: "debug_running",
  },
  {
    label: "Success",
    action: "success",
    phase: AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
    reason: "debug_success",
  },
  {
    label: "Failure",
    action: "failure",
    phase: AUTO_SYNC_INDICATOR_PHASE_FAILURE,
    reason: "debug_failure",
  },
  {
    label: "Conflict",
    action: "conflict",
    phase: AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
    reason: "debug_conflict",
  },
]);
const AUTO_SYNC_INDICATOR_DEBUG_SOURCE_BUTTONS = Object.freeze([
  {
    label: "后台推送",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
  },
  {
    label: "每日首次",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
  },
  {
    label: "每次加载",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD,
  },
  {
    label: "首次可见",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE,
  },
  {
    label: "回到前台",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
  },
  {
    label: "可见轮询",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL,
  },
  {
    label: "手动同步",
    action: `source:${AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC}`,
    source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
  },
]);
const AUTO_SYNC_INDICATOR_DEBUG_OPERATION_BUTTONS = Object.freeze([
  {
    label: "自动",
    action: "operation:auto",
    operation: "",
  },
  {
    label: "Sync",
    action: `operation:${AUTO_SYNC_INDICATOR_OPERATION_SYNC}`,
    operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
  },
  {
    label: "Push",
    action: `operation:${AUTO_SYNC_INDICATOR_OPERATION_PUSH}`,
    operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
  },
  {
    label: "Pull",
    action: `operation:${AUTO_SYNC_INDICATOR_OPERATION_PULL}`,
    operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
  },
  {
    label: "Probe",
    action: `operation:${AUTO_SYNC_INDICATOR_OPERATION_PROBE}`,
    operation: AUTO_SYNC_INDICATOR_OPERATION_PROBE,
  },
]);
const AUTO_SYNC_INDICATOR_DEBUG_SEQUENCE_BUTTONS = Object.freeze([
  {
    label: "待机 → Pending",
    action: "idleToPending",
    kind: "transition",
    steps: Object.freeze([
      Object.freeze({ phase: AUTO_SYNC_INDICATOR_PHASE_IDLE }),
      Object.freeze({ phase: AUTO_SYNC_INDICATOR_PHASE_PENDING }),
    ]),
    reason: "debug_idle_to_pending",
  },
  {
    label: "Push 待处理 → Running",
    action: "pushPendingToRunning",
    kind: "transition",
    steps: Object.freeze([
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      }),
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      }),
    ]),
    reason: "debug_push_pending_to_running",
  },
  {
    label: "Pull 待处理 → Running",
    action: "pullPendingToRunning",
    kind: "transition",
    steps: Object.freeze([
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      }),
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      }),
    ]),
    reason: "debug_pull_pending_to_running",
  },
  {
    label: "Probe → Pull",
    action: "probeToPull",
    kind: "transition",
    steps: Object.freeze([
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PROBE,
      }),
      Object.freeze({
        phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
        operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      }),
    ]),
    reason: "debug_probe_to_pull",
  },
  {
    label: "Running → Success",
    action: "runningToSuccess",
    kind: "transition",
    steps: Object.freeze([
      Object.freeze({ phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING }),
      Object.freeze({ phase: AUTO_SYNC_INDICATOR_PHASE_SUCCESS }),
    ]),
    reason: "debug_running_to_success",
  },
  {
    label: "整套 Demo",
    action: "demo",
    kind: "transition",
    steps: AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_STEPS,
    reason: "debug_sequence",
  },
]);
const AUTO_SYNC_INDICATOR_DEBUG_PANEL_GROUPS = Object.freeze([
  {
    label: "单状态",
    layoutClassName: "s1p-debug-panel-grid",
    buttons: AUTO_SYNC_INDICATOR_DEBUG_PHASE_BUTTONS.map(
      ({ label, action, kind = "" }) => ({
        label,
        action,
        kind,
      })
    ),
  },
  {
    label: "来源",
    layoutClassName: "s1p-debug-panel-grid",
    buttons: AUTO_SYNC_INDICATOR_DEBUG_SOURCE_BUTTONS.map(
      ({ label, action, source }) => ({
        label,
        action,
        kind: "utility",
        source,
      })
    ),
  },
  {
    label: "操作",
    layoutClassName: "s1p-debug-panel-grid",
    buttons: AUTO_SYNC_INDICATOR_DEBUG_OPERATION_BUTTONS.map(
      ({ label, action, operation }) => ({
        label,
        action,
        kind: "utility",
        operation,
      })
    ),
  },
  {
    label: "常看转场",
    buttons: AUTO_SYNC_INDICATOR_DEBUG_SEQUENCE_BUTTONS.map(
      ({ label, action, kind = "" }) => ({
        label,
        action,
        kind,
      })
    ),
  },
  {
    label: "控制",
    buttons: [
      { label: "停止循环", action: "stop", kind: "utility" },
      { label: "恢复真实状态", action: "clear", kind: "utility" },
    ],
  },
]);
const AUTO_SYNC_INDICATOR_PENDING_STALE_MS = 90 * 1000;
const AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS = 650;
const AUTO_SYNC_INDICATOR_PROBE_SHOW_DELAY_MS = 160;
const AUTO_SYNC_INDICATOR_PROBE_MIN_VISIBLE_MS = 560;
const AUTO_SYNC_INDICATOR_LOCK_DISPLAY_STALE_MS = 15 * 1000;
const AUTO_SYNC_INDICATOR_DISPLAY_SESSION_MERGE_WINDOW_MS = 30 * 1000;
const AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MIN_MS = 900;
const AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MAX_MS = 5 * 1000;
const AUTO_SYNC_INDICATOR_DISPLAY_SESSION_HIDDEN_STALE_MS = 60 * 1000;
const AUTO_SYNC_INDICATOR_SUCCESS_TTL_MS = 2400;
const AUTO_SYNC_INDICATOR_FAILURE_TTL_MS = 9000;
const AUTO_SYNC_INDICATOR_CONFLICT_TTL_MS = 12 * 1000;
const TITLE_SYNC_STATUS_ANIMATION_INTERVAL_MS = 500;
const TITLE_SYNC_STATUS_SUCCESS_TTL_MS = 2 * 60 * 1000;
const TITLE_SYNC_STATUS_FAILURE_TTL_MS = 5 * 60 * 1000;
const TITLE_SYNC_STATUS_CONFLICT_TTL_MS = 10 * 60 * 1000;
const TITLE_SYNC_STATUS_PRESENCE_TTL_MS = 2 * 60 * 1000;
const TITLE_SYNC_STATUS_OWNER_LEASE_MS = 25 * 1000;
const TITLE_SYNC_STATUS_HEARTBEAT_MS = 10 * 1000;
const TITLE_SYNC_STATUS_PRESENCE_REFRESH_MIN_MS = Math.floor(
  TITLE_SYNC_STATUS_PRESENCE_TTL_MS / 3
);
const TITLE_SYNC_STATUS_UNIFIED_STATE_DEBOUNCE_MS = 100;
const TITLE_SYNC_STATUS_CROSS_TAB_EVENT_DEBOUNCE_MS = 150;
const AUTO_SYNC_INDICATOR_DISPLAY_PHASE_CACHE_TTL_MS = 250;
const TITLE_SYNC_STATUS_PRESENCE_KEY = "s1p_title_sync_status_tabs";
const TITLE_SYNC_STATUS_TAB_PRESENCE_KEY_PREFIX =
  "s1p_title_sync_status_tab:";
const TITLE_SYNC_STATUS_PRESENCE_SIGNAL_KEY =
  "s1p_title_sync_status_presence_signal";
const TITLE_SYNC_STATUS_OWNER_KEY = "s1p_title_sync_status_owner";
const TITLE_SYNC_STATUS_FALLBACK_SIGNAL_KEY =
  "s1p_title_sync_status_signal";
const TITLE_SYNC_STATUS_RUNNING_PREFIXES = Object.freeze([
  "[同步中.]",
  "[同步中..]",
  "[同步中...]",
]);
const NAVBAR_SYNC_ALERT_SESSION_DISMISS_KEY =
  "s1p_nav_sync_alert_session_dismissed_signature";
const SETTINGS_CROSS_TAB_SIGNAL_KEY = "s1p_settings_refresh_signal";
const CORE_DATA_CROSS_TAB_SIGNAL_KEY = "s1p_core_data_refresh_signal";
const SYNC_RUNTIME_CONTEXT_ID = `s1p_context_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}`;
const SYNC_RUNTIME_SESSION_ID = `s1p_session_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}`;
const SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID = `s1p_tab_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}`;
const SYNC_RUNTIME_TAB_LINEAGE_KEY = "s1p_sync_runtime_tab_lineage_id";
const SYNC_RUNTIME_FALLBACK_TAB_LINEAGE_ID = `s1p_tab_lineage_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}`;
const BACKGROUND_OPEN_THREAD_HINTS_KEY = "s1p_background_open_thread_hints";
const BACKGROUND_OPEN_THREAD_HINT_TTL_MS = 5 * 60 * 1000;
const SYNC_BASELINE_STATE_KEY = "s1p_sync_baseline_state";
// [ARCH-INV-1] 本地内容单调递增代数：与基线代数相等即“内容与基线一致”。
// 这是调度层（清洁门禁 / 待同步回收 / 旧基线迁移）的唯一权威，
// 不再用 lastLocalMutationTs 与 lastSuccessfulSyncTs 两次独立时间比较。
const LOCAL_CONTENT_GENERATION_KEY = "s1p_local_content_generation";
const REMOTE_PROBE_INFO_KEY = "s1p_last_remote_probe_info";
const LAST_LOCAL_SESSION_REMOTE_WRITE_KEY =
  "s1p_last_local_session_remote_write";
const REMOTE_PROBE_SHARED_COOLDOWN_KEY = "s1p_remote_probe_shared_cooldown";
const REMOTE_PROBE_LOCK_KEY = "s1p_remote_probe_lock";
const REMOTE_PROBE_SHARED_COOLDOWN_MS = 45 * 1000;
const REMOTE_PROBE_LOCAL_COOLDOWN_MS = 12 * 1000;
const REMOTE_PROBE_LOCK_TTL_MS = 8 * 1000;
const REMOTE_PROBE_VISIBLE_POLL_ACTIVE_INTERVAL_MS = 4 * 60 * 1000;
const REMOTE_PROBE_VISIBLE_POLL_IDLE_INTERVAL_MS = 12 * 60 * 1000;
const REMOTE_PROBE_VISIBLE_POLL_IDLE_AFTER_MS = 15 * 60 * 1000;
const EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY =
  "s1p_remote_probe_equal_updated_at_verify_state";
const EQUAL_UPDATED_AT_PROBE_EQUAL_PROBE_VERIFY_DELAY_MS = 1200;
const EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_TTL_MS = 120 * 1000;
const AUTO_PULL_RELOAD_DELAY_MS = 3200;
const AUTO_PULL_RELOAD_TOAST_GRACE_MS = 600;
const SYNC_LOCK_LOST_CODE = "SYNC_LOCK_LOST";
const SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_KEY =
  "s1p_sync_conflict_modal_cooldown_lock";
const SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_TTL_MS = 1500;
const AUTO_SYNC_CIRCUIT_BREAKER_THRESHOLD = 3;
const AUTO_SYNC_CIRCUIT_OPEN_DURATION_MS = 10 * 60 * 1000;
const FOREGROUND_PROBE_FEEDBACK_COOLDOWN_MS = 15 * 1000;
const FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS = 1200;
const FOREGROUND_REMOTE_SYNC_RETRY_MAX_DELAY_MS = 30 * 1000;
const FOREGROUND_REMOTE_SYNC_RETRY_MAX_ATTEMPTS = 6;
const FOREGROUND_REMOTE_SYNC_RETRY_SETTLE_BUFFER_MS = 300;
const FOREGROUND_PROBE_INITIALIZATION_NOISE_GRACE_MS = 8 * 1000;
const LOCAL_SESSION_REMOTE_WRITE_TTL_MS = 5 * 60 * 1000;
const STARTUP_AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const FOREGROUND_PROBE_SOFT_BLOCK_REASON_PENDING_WRITE =
  "read_progress_pending_write";
const FOREGROUND_PROBE_SOFT_BLOCK_REASON_SYNC_DEBOUNCE =
  "read_progress_sync_debounce";
const FOREGROUND_PROBE_SOFT_BLOCK_REASON_INITIALIZATION_NOISE =
  "read_progress_initialization_noise";
const LOCAL_SYNC_DELTA_KIND_NO_CHANGE = "no_change";
const LOCAL_SYNC_DELTA_KIND_READ_PROGRESS_ONLY =
  "read_progress_only_changed";
const LOCAL_SYNC_DELTA_KIND_CORE_CHANGED = "core_changed";
const LOCAL_SYNC_DELTA_KIND_UNKNOWN = "unknown_changed";
const FOREGROUND_PROBE_SKIP_REASON_PENDING_RECOVERY_SETTLE =
  "pending_recovery_settle";
const CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE = "auto_expire_cleanup";
const CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE = "manual_single_delete";
const CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP = "manual_group_delete";
const CLEANUP_PROVENANCE_SOURCE_LEGACY_COUNT = "legacy_count_only";
const CLEANUP_SHORTCUT_ALLOWED_SOURCES = new Set([
  CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE,
  CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE,
  CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP,
]);
const CLEANUP_PROVENANCE_TTL_MS = 2 * 60 * 60 * 1000;
// 当时间戳相差过大时，不再自动依据“谁大谁新”做决策，转为冲突保护。
const SYNC_TIMESTAMP_SKEW_TOLERANCE_MS = 12 * 60 * 60 * 1000;
// 启动同步仅做一个很短的延时，让页面先完成首轮初始化。
// 若论坛首开慢加载但用户尚未实际操作页面，可放宽新鲜窗口，避免首次可见 probe
// 被误判为过期并静默跳过；一旦用户开始浏览，仍按基础窗口保护，避免晚到刷新。
const STARTUP_SYNC_DEFER_DELAY_MS = 80;
const STARTUP_SYNC_BASE_FRESH_WINDOW_MS = 4000;
const STARTUP_SYNC_IDLE_FRESH_WINDOW_MS = 15000;
const DOM_OBSERVER_DEBOUNCE_MS = 120;
const SETTINGS_CACHE_TTL_MS = 1000;
const CORE_DATA_CACHE_TTL_MS = 1000;
const COMPARABLE_STORED_VALUE_CACHE_TTL_MS = 1000;
const OBSERVER_INCREMENTAL_THREAD_ROW_LIMIT = 80;
const OBSERVER_INCREMENTAL_POST_TABLE_LIMIT = 80;
const OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT = 80;
const OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT = 80;
const OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT = 80;
// 帖子列表页阅读进度刷新防抖，避免跨标签高频更新导致频繁重绘。
const READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS = 120;
// 帖内工具栏图标默认悬浮提示延迟，避免扫过时频繁闪现。
const DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS = 350;
const GENERIC_TOOLTIP_TARGET_SELECTOR =
  ".s1p-user-tag-display, .s1p-user-remark-display, .s1p-history-tag-item, .s1p-has-tooltip";
const GENERIC_TOOLTIP_VIEWPORT_PADDING_PX = 10;
const GENERIC_TOOLTIP_GAP_PX = 8;
// 与 NUX 窄屏规则保持一致的断点。
const NARROW_SCREEN_MAX_WIDTH_PX = 909;
// 列表页阅读按钮悬停超过该时长后显示删除入口。
const READ_PROGRESS_DELETE_REVEAL_DELAY_MS = 1 * 1000;
// 线程页至少稳定停留这么久，才把当前可见楼层视作真实阅读。
const READ_PROGRESS_CONFIRM_VISIBLE_MS = 1500;
// 帖子页阅读进度持久化防抖：以内存批量累积为主，隐藏/卸载前仅提交已确认阅读会话的待写入。
const READ_PROGRESS_PERSIST_DEBOUNCE_MS = 5 * 1000;
const READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS = 1000;
// 阅读进度是唯一随“读过的帖子数”线性增长的业务数据。整表写入会让每次翻页
// 落盘 O(总条数) 字节；按 threadId 分片后，单次只写其中一片（约总条数的 1/32），
// 读路径仍是一次合并（32 次取值，整体走既有 1s 缓存）。
const READ_PROGRESS_STORAGE_SHARD_COUNT = 32;
// 阅读进度里的 provenance 只服务诊断（这条进度是怎么写进来的）。保留最近 7 天，
// 与同步锁回执同口径；更早的记录在落盘时剥掉，否则每条 365 B 里有 268 B 是历史调试字段。
const READ_PROGRESS_PROVENANCE_RETENTION_MS = 7 * 86400000;
const READ_PROGRESS_STARTUP_SUMMARY_LIMIT = 8;
// 同步诊断里保留最近几条阅读进度调试事件，便于复盘后台开帖页的生命周期。
const READ_PROGRESS_DEBUG_EVENT_LIMIT = 12;
// 同步过程 trace 会落到诊断面板，方便复盘一次同步从触发到收尾的完整路径。
const SYNC_TRACE_EVENT_LIMIT = 30;
// 调试开关：开启后输出阅读进度楼层解析与兜底链路日志。
const READ_PROGRESS_PARSE_DEBUG = false;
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
const GENERIC_TOOLTIP_KIND_COMPACT = "compact";
const GENERIC_TOOLTIP_KIND_OVERFLOW = "overflow";
const GENERIC_TOOLTIP_KIND_DOC = "doc";
const GENERIC_TOOLTIP_POSITION_FLOATING = "floating";
const GENERIC_TOOLTIP_POSITION_SIDE = "side";
const GENERIC_TOOLTIP_TEMPLATE_WIDTH_CACHE_LIMIT = 24;
const GENERIC_TOOLTIP_ANCHOR_HEALTHCHECK_MS = 160;
const GENERIC_TOOLTIP_DATASET_CONFIG_KEYS = {
  delay: "s1pTooltipDelay",
  maxWidth: "s1pTooltipMaxWidth",
  templateId: "s1pTooltipTemplate",
};
const DEFAULT_GENERIC_TOOLTIP_BEHAVIOR = Object.freeze({
  position: GENERIC_TOOLTIP_POSITION_FLOATING,
  waitForFonts: false,
  preserveOnPopoverHover: false,
  constrainHeight: false,
  measureWidth: false,
  hideOnPointerEventsNone: false,
});
const LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID = "link-open-mode-help";
const LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG = Object.freeze({
  delay: "120",
  maxWidth: "min(560px, calc(100vw - 20px))",
  templateId: LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID,
});
const SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID = "sync-auto-check-mode-help";
const SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG = Object.freeze({
  delay: "120",
  maxWidth: "min(560px, calc(100vw - 20px))",
  templateId: SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID,
});
const OPEN_IN_NEW_TAB_RULE_BY_LINK_TYPE = {
  sitewide_link: {
    openKey: "postContentLinks",
    backgroundKey: "postContentLinksInBackground",
  },
  progress_jump: {
    openKey: "progress",
    backgroundKey: "progressInBackground",
  },
  thread_list: {
    openKey: "threadList",
    backgroundKey: "threadListInBackground",
  },
  notification: {
    openKey: "threadList",
    backgroundKey: "threadListInBackground",
  },
  header: {
    openKey: "nav",
    backgroundKey: "navInBackground",
  },
  thread_detail: {
    openKey: "threadDetail",
    backgroundKey: "threadDetailInBackground",
  },
};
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
const LINK_OPEN_MODE_HELP_TOOLTIP_TEXT = "查看各分类的适用范围";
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
const SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT = "查看检查策略说明";
const applyTooltipDatasetConfig = (element, config = {}) => {
  if (!(element instanceof Element)) {
    return;
  }
  Object.entries(GENERIC_TOOLTIP_DATASET_CONFIG_KEYS).forEach(
    ([optionKey, datasetKey]) => {
      const normalizedValue = String(config?.[optionKey] || "").trim();
      if (normalizedValue) {
        element.dataset[datasetKey] = normalizedValue;
      } else {
        delete element.dataset[datasetKey];
      }
    }
  );
};
const clearTooltipDatasetConfig = (element) => {
  applyTooltipDatasetConfig(element);
};
const setCustomTooltip = (element, text) => {
  if (!(element instanceof Element)) {
    return;
  }
  clearTooltipDatasetConfig(element);
  const normalizedText = String(text ?? "");
  if (normalizedText) {
    element.classList.add("s1p-has-tooltip");
    element.dataset.fullTag = normalizedText;
  } else {
    element.classList.remove("s1p-has-tooltip");
    delete element.dataset.fullTag;
  }
  element.removeAttribute("title");
};
const setTemplateTooltip = (
  element,
  text,
  { templateId = "", delay = "", maxWidth = "" } = {}
) => {
  if (!(element instanceof Element)) {
    return;
  }
  setCustomTooltip(element, text);
  applyTooltipDatasetConfig(element, { templateId, delay, maxWidth });
};
const clearCustomTooltip = (element, restoreTitle = "") => {
  if (!(element instanceof Element)) {
    return;
  }
  element.classList.remove("s1p-has-tooltip");
  delete element.dataset.fullTag;
  clearTooltipDatasetConfig(element);
  const normalizedTitle = String(restoreTitle ?? "");
  if (normalizedTitle) {
    element.setAttribute("title", normalizedTitle);
  } else {
    element.removeAttribute("title");
  }
};
const MODAL_CLOSE_BUTTON_BASE_CLASS =
  "s1p-btn s1p-settings-close-btn s1p-has-tooltip";
const MODAL_CLOSE_BUTTON_ICON_SVG = getS1pStaticIcon("MODAL_CLOSE_BUTTON_ICON_SVG");
const createModalCloseButton = ({
  ariaLabel = "关闭窗口",
  tooltipText = ariaLabel,
  extraClassName = "",
  dataAction = "",
} = {}) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = [MODAL_CLOSE_BUTTON_BASE_CLASS, extraClassName]
    .filter(Boolean)
    .join(" ");
  button.setAttribute("aria-label", String(ariaLabel));
  setCustomTooltip(button, tooltipText);
  if (dataAction) {
    button.dataset.action = dataAction;
  }
  setSanitizedIconHtml(button, MODAL_CLOSE_BUTTON_ICON_SVG);
  return button;
};
const buildModalCloseButtonHtml = (options = {}) =>
  createModalCloseButton(options).outerHTML;
const NATIVE_BLACKLIST_VIEW_URL =
  "https://stage1st.com/2b/home.php?mod=space&do=friend&view=blacklist";
const NATIVE_BLACKLIST_IMPORT_BUTTON_ID = "s1p-native-blacklist-import-btn";
const NATIVE_BLACKLIST_IMPORT_HINT_ID = "s1p-native-blacklist-import-hint";
const NATIVE_BLACKLIST_IMPORTED_BADGE_CLASS = "s1p-native-imported-badge";
const NATIVE_BLACKLIST_IMPORTED_BADGE_ICON = getS1pStaticIcon("NATIVE_BLACKLIST_IMPORTED_BADGE_ICON");
const NATIVE_BLACKLIST_IMPORTED_BADGE_TITLE = "已在 S1 Plus 屏蔽列表";
// 阅读位置标识的正文留白与右侧安全间距。
const READ_INDICATOR_CONTENT_GAP_PX = 8;
const READ_INDICATOR_RIGHT_SAFE_GAP_PX = 14;
// 收藏内容在“压缩同步”模式下会截断为短预览（完整同步模式不受此限制）。
const BOOKMARK_SYNC_PREVIEW_MAX_LENGTH = 280;
const BOOKMARK_PANEL_PREVIEW_MAX_LENGTH = 150;
const SUPPORTS_CSS_HAS_SELECTOR = (() => {
  try {
    return Boolean(
      window.CSS &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("selector(:has(*))")
    );
  } catch (error) {
    return false;
  }
})();
const IMAGE_PREVIEW_LIMIT_MIN = 100;
const IMAGE_PREVIEW_LIMIT_MAX = 5000;
const IMAGE_PREVIEW_DEFAULT_WIDTH = 800;
const IMAGE_PREVIEW_DEFAULT_HEIGHT = 1200;
const IMAGE_PREVIEW_LIMIT_ROOT_CLASS = "s1p-limit-images-by-size-enabled";
const IMAGE_PREVIEW_LIMIT_IMAGE_CLASS = "s1p-size-limited-image";
const S1P_IMAGE_VIEWER_IMAGE_SELECTOR = "img.zoom, img[id^='aimg_']";
const IMAGE_PREVIEW_TITLE_DATA_KEY = "s1pOriginalTitle";
const IMAGE_PREVIEW_TITLE_HINT = "\u70b9\u51fb\u67e5\u770b\u539f\u56fe";
const S1P_IMAGE_VIEWER_MIN_SCALE = 0.08;
const S1P_IMAGE_VIEWER_MAX_SCALE = 8;
const S1P_IMAGE_VIEWER_ZOOM_STEP = 0.16;
const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT = 100;
const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT = 60;
const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT = 100;
const S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM = "zoom";
const S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL = "scroll";
const S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT = 6;
const S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT = 1;
const S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT = 18;
const S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT = 6;
const S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT = 1;
const S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT = 16;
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
const S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS = 180;
const S1P_IMAGE_VIEWER_OPEN_PANEL_DELAY_MS =
  S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS;
const S1P_IMAGE_VIEWER_CLOSE_OVERLAY_DELAY_MS =
  S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS;
const S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS = 220;
const S1P_IMAGE_VIEWER_SWITCH_OFFSET_PX = 36;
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
const normalizeImagePreviewLimitValue = (value, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  const rounded = Math.round(parsed);
  return Math.min(
    IMAGE_PREVIEW_LIMIT_MAX,
    Math.max(IMAGE_PREVIEW_LIMIT_MIN, rounded)
  );
};
const normalizeBoundedIntegerValue = (value, fallback, min, max) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  const safeMin = Number(min);
  const safeMax = Number(max);
  const rounded = Math.round(parsed);
  return Math.min(safeMax, Math.max(safeMin, rounded));
};
const normalizeS1pImageViewerWheelMode = (value) =>
  value === S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL
    ? S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL
    : S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM;
const normalizeS1pImageViewerDefaultZoomScalePercent = (value) =>
  normalizeBoundedIntegerValue(
    value,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT,
    S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT
  );
const normalizeBooleanWithDefault = (value, defaultValue = true) =>
  typeof value === "boolean" ? value : defaultValue;
const resolveImagePreviewLimitState = (rawSettings = {}) => {
  const source = sanitizeRecordObject(rawSettings);
  return {
    enableGeneralSettings: normalizeBooleanWithDefault(
      source.enableGeneralSettings,
      true
    ),
    limitImagesBySize: normalizeBooleanWithDefault(
      source.limitImagesBySize,
      true
    ),
    imagePreviewMaxWidth: normalizeImagePreviewLimitValue(
      source.imagePreviewMaxWidth,
      IMAGE_PREVIEW_DEFAULT_WIDTH
    ),
    imagePreviewMaxHeight: normalizeImagePreviewLimitValue(
      source.imagePreviewMaxHeight,
      IMAGE_PREVIEW_DEFAULT_HEIGHT
    ),
  };
};
const applyImagePreviewLimitRootState = (state = {}) => {
  const rootElement = document.documentElement;
  if (!rootElement) return;
  rootElement.style.setProperty(
    "--s1p-image-preview-max-width",
    `${state.imagePreviewMaxWidth}px`
  );
  rootElement.style.setProperty(
    "--s1p-image-preview-max-height",
    `${state.imagePreviewMaxHeight}px`
  );
  rootElement.classList.toggle(
    IMAGE_PREVIEW_LIMIT_ROOT_CLASS,
    state.enableGeneralSettings === true && state.limitImagesBySize === true
  );
};
const applyEarlyImagePreviewLimitRootState = () => {
  const rawSettings = GM_getValue("s1p_settings", {});
  const normalizedState = resolveImagePreviewLimitState(rawSettings);
  applyImagePreviewLimitRootState(normalizedState);
};
if (!IS_S1P_TEST_MODE) {
  applyEarlyImagePreviewLimitRootState();
}

let readProgressListRefreshTimer = null;
let pendingReadProgressDataForRefresh = null;

let localDataHashCache = {
  cacheKey: null,
  contentHash: null,
  baseContentHash: null,
};

/**
 * 计算数据对象的 SHA-256 哈希值。
 * @param {object} dataObject - 要计算哈希的数据对象 (即 `data` 字段的内容)。
 * @returns {Promise<string>} 计算出的哈希值。
 */
const calculateDataHash = async (dataObject) => {
  // 1. 深度排序对象键，确保序列化结果的确定性
  const sortedData = deterministicSort(dataObject);
  // 2. 序列化为JSON字符串
  const stringifiedData = JSON.stringify(sortedData);
  // 3. 计算SHA-256哈希
  return await sha256(stringifiedData);
};

const SVG_ICON_DELETE_DEFAULT = getS1pStaticIcon("SVG_ICON_DELETE_DEFAULT");
const SVG_ICON_DELETE_HOVER = getS1pStaticIcon("SVG_ICON_DELETE_HOVER");
const SVG_ICON_ARROW_MASK = getS1pStaticIcon("SVG_ICON_ARROW_MASK");
const SVG_ICON_HELP_CIRCLE = getS1pStaticIcon("SVG_ICON_HELP_CIRCLE");
const SVG_ICON_EYE = getS1pStaticIcon("SVG_ICON_EYE");
const SVG_ICON_EYE_SLASH = getS1pStaticIcon("SVG_ICON_EYE_SLASH");
const SVG_ICON_EXTERNAL_LINK = getS1pStaticIcon("SVG_ICON_EXTERNAL_LINK");

// --- 帖子楼层工具栏图标 ---
const TOOLBAR_ICONS =
  S1P_STATIC_ICONS.toolbar && typeof S1P_STATIC_ICONS.toolbar === "object"
    ? S1P_STATIC_ICONS.toolbar
    : {};

// --- 图片查看器图标 ---
const SVG_ICON_ZOOM_OUT = getS1pStaticIcon("SVG_ICON_ZOOM_OUT");
const SVG_ICON_ZOOM_IN = getS1pStaticIcon("SVG_ICON_ZOOM_IN");
const SVG_ICON_CHEVRON_UP = getS1pStaticIcon("SVG_ICON_CHEVRON_UP");
const SVG_ICON_CHEVRON_DOWN = getS1pStaticIcon("SVG_ICON_CHEVRON_DOWN");
const SVG_ICON_CHEVRON_LEFT = getS1pStaticIcon("SVG_ICON_CHEVRON_LEFT");
const SVG_ICON_CHEVRON_RIGHT = getS1pStaticIcon("SVG_ICON_CHEVRON_RIGHT");

// --- 同步状态图标 ---
const SVG_ICON_SYNC_SUCCESS = getS1pStaticIcon("SVG_ICON_SYNC_SUCCESS");
const SVG_ICON_SYNC_FAILURE = getS1pStaticIcon("SVG_ICON_SYNC_FAILURE");
const SVG_ICON_SYNC_IDLE = getS1pStaticIcon("SVG_ICON_SYNC_IDLE");
const SVG_ICON_SYNC_REFRESH = getS1pStaticIcon("SVG_ICON_SYNC_REFRESH");

// --- 通用 UI 图标 ---
const SVG_ICON_RESIZE_DIAGONAL = getS1pStaticIcon("SVG_ICON_RESIZE_DIAGONAL");
const SVG_ICON_SEARCH = getS1pStaticIcon("SVG_ICON_SEARCH");
const SVG_ICON_X_CIRCLE = getS1pStaticIcon("SVG_ICON_X_CIRCLE");
const SVG_ICON_GRID = getS1pStaticIcon("SVG_ICON_GRID");
const SVG_ICON_KEBAB = getS1pStaticIcon("SVG_ICON_KEBAB");
const SVG_ICON_CHECK = getS1pStaticIcon("SVG_ICON_CHECK");
const S1P_FULLSCREEN_MODAL_CLASS = "s1p-fullscreen-modal";
const S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS =
  "s1p-layered-modal-backdrop-open";
const S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS =
  "s1p-layered-modal-content-open";
const S1P_LAYERED_MODAL_OPENING_CLASS = "s1p-modal-opening";
const S1P_LAYERED_MODAL_CLOSING_CLASS = "s1p-modal-closing";
const S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS = 160;
const S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS = 170;
const S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS = 60;
const S1P_SETTINGS_SECONDARY_GLASS_CLASS = "s1p-settings-secondary-glass";
const S1P_SETTINGS_SECONDARY_MODAL_CLASS = "s1p-settings-secondary-modal";
const S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS =
  "s1p-settings-secondary-modal--detached";
const S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS = 200;
const S1P_DIALOG_CONTENT_CLASS = "s1p-dialog-content";
const S1P_DIALOG_CONTENT_SIZE_CLASS_NAMES = Object.freeze({
  compact: "s1p-dialog-content--compact",
  default: "s1p-dialog-content--default",
  wide: "s1p-dialog-content--wide",
  expanded: "s1p-dialog-content--expanded",
});
const S1P_FIRST_LEVEL_GLASS_CLASS = "s1p-first-level-glass";
const S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS =
  "s1p-first-level-glass--settings";
const S1P_FIRST_LEVEL_GLASS_CONFIRM_PRESET_CLASS =
  "s1p-first-level-glass--confirm";
const buildS1pFullscreenModalClassName = (...classNames) =>
  [S1P_FULLSCREEN_MODAL_CLASS, ...classNames]
    .filter(Boolean)
    .join(" ");
const buildSettingsSecondaryGlassClassName = (...classNames) =>
  [S1P_SETTINGS_SECONDARY_GLASS_CLASS, ...classNames]
    .filter(Boolean)
    .join(" ");
const buildSettingsSecondaryModalClassName = (...classNames) =>
  [S1P_SETTINGS_SECONDARY_MODAL_CLASS, ...classNames]
    .filter(Boolean)
    .join(" ");
const buildFirstLevelGlassClassName = (presetClassName, ...classNames) =>
  [...classNames, S1P_FIRST_LEVEL_GLASS_CLASS, presetClassName]
    .filter(Boolean)
    .join(" ");
const buildS1pDialogContentClassName = (
  surfaceContext,
  size = "default",
  ...classNames
) => {
  const sizeClassName =
    S1P_DIALOG_CONTENT_SIZE_CLASS_NAMES[size] ||
    S1P_DIALOG_CONTENT_SIZE_CLASS_NAMES.default;
  const structuralClassNames = [
    S1P_DIALOG_CONTENT_CLASS,
    sizeClassName,
    ...classNames,
  ];
  return surfaceContext?.isSettingsSecondaryModal
    ? buildSettingsSecondaryGlassClassName(...structuralClassNames)
    : buildFirstLevelGlassClassName(
      S1P_FIRST_LEVEL_GLASS_CONFIRM_PRESET_CLASS,
      ...structuralClassNames
    );
};
const isSettingsSecondaryGlassContext = (anchor = null) =>
  Boolean(
    anchor?.closest?.(
      `.s1p-modal, .${S1P_SETTINGS_SECONDARY_MODAL_CLASS}:not(.${S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS})`
    )
  );

const S1P_BASE_CSS_RESOURCE_NAME = "s1p-base-css";
const S1P_BASE_CSS_TOKEN_VALUES = Object.freeze({
  "__S1P_NARROW_SCREEN_MAX_WIDTH_PX_PLUS_1__": NARROW_SCREEN_MAX_WIDTH_PX + 1,
  "__S1P_NARROW_SCREEN_MAX_WIDTH_PX__": NARROW_SCREEN_MAX_WIDTH_PX,
  "__S1P_AUTO_SYNC_INDICATOR_ENTER_DURATION_MS__": AUTO_SYNC_INDICATOR_ENTER_DURATION_MS,
  "__S1P_AUTO_SYNC_INDICATOR_EXIT_DURATION_MS__": AUTO_SYNC_INDICATOR_EXIT_DURATION_MS,
  "__S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS__": S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
  "__S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS__": S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
  "__S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS__": S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS,
  "__S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS__": S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS,
  "__S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS__": S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS,
  "__S1P_SVG_ICON_ARROW_MASK__": SVG_ICON_ARROW_MASK,
  "__S1P_SVG_ICON_DELETE_DEFAULT__": SVG_ICON_DELETE_DEFAULT,
  "__S1P_SVG_ICON_DELETE_HOVER__": SVG_ICON_DELETE_HOVER,
  "__S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS__": S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS,
  "__S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS__": S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS,
  "__S1P_IMAGE_VIEWER_SWITCH_OFFSET_PX__": S1P_IMAGE_VIEWER_SWITCH_OFFSET_PX,
});
const loadS1pBaseCss = () => {
  if (typeof GM_getResourceText !== "function") {
    return "";
  }
  let cssText = "";
  try {
    cssText = GM_getResourceText(S1P_BASE_CSS_RESOURCE_NAME);
  } catch (error) {
    return "";
  }
  if (typeof cssText !== "string" || !cssText) {
    return "";
  }
  return Object.entries(S1P_BASE_CSS_TOKEN_VALUES).reduce(
    (resolvedCss, [token, value]) =>
      resolvedCss.split(token).join(String(value)),
    cssText
  );
};
const s1pBaseCssText = loadS1pBaseCss();
if (s1pBaseCssText) {
  GM_addStyle(s1pBaseCssText);
}

configureThemeAssets({ deleteHoverIcon: SVG_ICON_DELETE_HOVER });

let dynamicallyHiddenThreads = {};

// [ARCH-INV-1] 业务指纹缓存与内容哈希缓存同寿命：任何数据/设置写入都必须让两者一起失效，
// 这样缓存只影响性能、不影响“是否需要同步”的答案。
let localSyncBusinessFingerprintCache = {
  cacheKey: "",
  value: null,
};

const invalidateLocalSyncBusinessFingerprintCache = () => {
  localSyncBusinessFingerprintCache = { cacheKey: "", value: null };
};

// 代数域为 [1, ∞)：0 统一表示“缺失/未知”，避免与合法值混淆。
const getLocalContentGeneration = () =>
  Math.max(1, Math.floor(Number(GM_getValue(LOCAL_CONTENT_GENERATION_KEY, 0)) || 0));

// 唯一递增点：任何内容/设置写入都会经过 invalidateLocalDataHashCache，
// 因此“写入即推进代数”由写入漏斗保证，不依赖调用方记得打点。
//
// [ARCH-INV-1] GM 没有原子的 compare-and-set，这里用三点尽量逼近：
// 1) 单调下限取 max(已读代数+1, now)，使两个标签页同一次递增不可能算出同一个值；
// 2) 写入后回读校验，若被别的标签页覆盖则按对方值继续递增并重试；
// 3) 重试耗尽时至少返回回读值，保证返回的是“已被记录”的代数。
const LOCAL_CONTENT_GENERATION_BUMP_MAX_ATTEMPTS = 5;
const bumpLocalContentGeneration = () => {
  let lastSeen = getLocalContentGeneration();
  for (
    let attempt = 0;
    attempt < LOCAL_CONTENT_GENERATION_BUMP_MAX_ATTEMPTS;
    attempt += 1
  ) {
    const nextGeneration = Math.max(lastSeen + 1, Date.now());
    GM_setValue(LOCAL_CONTENT_GENERATION_KEY, nextGeneration);
    const readBack = Math.max(
      1,
      Math.floor(Number(GM_getValue(LOCAL_CONTENT_GENERATION_KEY, 0)) || 0)
    );
    if (readBack >= nextGeneration) {
      return readBack;
    }
    lastSeen = Math.max(lastSeen, readBack);
  }
  return Math.max(
    1,
    Math.floor(Number(GM_getValue(LOCAL_CONTENT_GENERATION_KEY, 0)) || 0)
  );
};

const invalidateLocalDataHashCache = () => {
  localDataHashCache = {
    cacheKey: null,
    contentHash: null,
    baseContentHash: null,
  };
  invalidateLocalSyncBusinessFingerprintCache();
  bumpLocalContentGeneration();
};

const SYNC_DIAGNOSTICS_DEFAULT = Object.freeze({
  lastAttemptTimestamp: 0,
  lastSuccessTimestamp: 0,
  lastFailureTimestamp: 0,
  lastFailureReason: "",
  consecutiveFailureCount: 0,
  lastActionType: "",
  lastConflictTimestamp: 0,
  lastProbeTimestamp: 0,
  lastProbeRemoteUpdatedAt: "",
  lastSyncedRemoteUpdatedAt: "",
  lastProbeResult: "",
  lastProbeTriggeredSync: false,
  lastProbeTriggeredSyncResult: "",
  lastProbeSameSessionRemoteWrite: false,
  lastProbeSameDeviceRemoteWrite: false,
  lastProbeWriterMatchKind: "",
  lastTriggerSource: "",
  lastPageVisibility: "",
  lastTabId: "",
  lastThreadId: "",
  lastLocalSyncDeviceId: "",
  lastRemoteWriterSummary: "",
  lastLocalHash: "",
  lastRemoteHash: "",
  lastBaselineHash: "",
  lastAppliedContentHash: "",
  lastLocalModified: 0,
  lastDirtySource: "",
  lastCleanupSource: "",
  lastPendingCleanupCount: 0,
  lastSyncResultKind: "",
  lastSyncResultCode: "",
  lastSyncBlockKind: "",
  lastSyncBlockReason: "",
  lastSyncTraceTimestamp: 0,
  lastSyncTraceScope: "",
  lastSyncTracePhase: "",
  lastSyncTraceStatus: "",
  lastSyncTraceSummary: "",
  syncTraceEvents: Object.freeze([]),
  lastForegroundProbeRetryAfterMs: 0,
  lastForegroundProbeRetryWaitUntil: 0,
  lastSharedSchedulerOwner: "",
  lastSharedSchedulerOwnerLeaseUntil: 0,
  lastSharedSchedulerDueAt: 0,
  lastSharedSchedulerMaxWaitUntil: 0,
  lastSharedSchedulerGeneration: 0,
  lastSharedSchedulerSources: "",
  lastSharedSchedulerThreadIds: Object.freeze([]),
  lastSharedSchedulerMaxLastModified: 0,
  lastSharedSchedulerCoveredGeneration: 0,
  lastSharedSchedulerCoveredLastModified: 0,
  lastSharedSchedulerDrainLoopCount: 0,
  lastSharedSchedulerRetainedNewerPending: false,
  lastSharedSchedulerCleanupResult: "",
  lastHadConfirmedVisiblePost: false,
  lastReadProgressStartupSnapshot: "",
  lastReadProgressConfirmationReason: "",
  lastReadProgressConfirmationTimestamp: 0,
  lastCoreDataSnapshotResyncTimestamp: 0,
  lastCoreDataSnapshotResyncKeys: Object.freeze([]),
  readProgressStartupSummaries: Object.freeze([]),
  readProgressDebugEvents: Object.freeze([]),
});
const normalizeSyncDiagnostics = (value) => {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  const normalizeTimestamp = (rawValue) => {
    const parsed = Number(rawValue);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const normalizeCount = (rawValue) => {
    const parsed = Number(rawValue);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  };
  const normalizeFlag = (rawValue) => rawValue === true;
  const normalizeText = (rawValue, maxLength = 220) =>
    String(rawValue || "")
      .replace(/\s+/g, " ")
      .replace(/[<>]/g, "")
      .slice(0, maxLength);
  const normalizeTextList = (
    rawValue,
    maxLength = 360,
    maxItems = READ_PROGRESS_DEBUG_EVENT_LIMIT
  ) =>
    (Array.isArray(rawValue) ? rawValue : [])
      .map((item) => normalizeText(item, maxLength))
      .filter(Boolean)
      .slice(-maxItems);
  const normalizePageshowKind = (rawValue) => {
    const normalized = String(rawValue || "").trim();
    return normalized === "persisted" || normalized === "normal"
      ? normalized
      : "";
  };
  const normalizeReadProgressStartupSummary = (rawValue) => {
    const source = sanitizeRecordObject(rawValue);
    const normalizeOptionalFlag = (flagValue) =>
      flagValue === true ? true : flagValue === false ? false : null;
    return {
      sessionKey: normalizeText(source.sessionKey, 180),
      tabId: normalizeText(source.tabId, 80),
      threadId: normalizeNumericId(source.threadId),
      page: normalizeText(source.page, 24),
      startedAt: normalizeTimestamp(source.startedAt),
      updatedAt: normalizeTimestamp(source.updatedAt),
      initialVisibility: normalizeSyncDiagnosticVisibility(
        source.initialVisibility
      ),
      initialFocus: normalizeOptionalFlag(source.initialFocus),
      initiatedWhileHidden: normalizeFlag(source.initiatedWhileHidden),
      passiveBackgroundOpened: normalizeFlag(source.passiveBackgroundOpened),
      firstVisibleCandidate: normalizeText(source.firstVisibleCandidate, 80),
      firstVisibleCandidateAt: normalizeTimestamp(
        source.firstVisibleCandidateAt
      ),
      firstVisibilityChange: normalizeSyncDiagnosticVisibility(
        source.firstVisibilityChange
      ),
      firstVisibilityChangeAt: normalizeTimestamp(
        source.firstVisibilityChangeAt
      ),
      firstPageshowKind: normalizePageshowKind(source.firstPageshowKind),
      firstPageshowAt: normalizeTimestamp(source.firstPageshowAt),
      firstFocusAt: normalizeTimestamp(source.firstFocusAt),
      firstConfirmationReason: normalizeText(
        source.firstConfirmationReason,
        80
      ),
      firstConfirmationAt: normalizeTimestamp(source.firstConfirmationAt),
      queuedWrite: normalizeFlag(source.queuedWrite),
      queuedWriteAt: normalizeTimestamp(source.queuedWriteAt),
      lastModifiedTriggered: normalizeFlag(source.lastModifiedTriggered),
      lastModifiedAt: normalizeTimestamp(source.lastModifiedAt),
      lastEventType: normalizeText(source.lastEventType, 80),
    };
  };
  const normalizeReadProgressStartupSummaryList = (
    rawValue,
    maxItems = READ_PROGRESS_STARTUP_SUMMARY_LIMIT
  ) =>
    (Array.isArray(rawValue) ? rawValue : [])
      .map((item) => normalizeReadProgressStartupSummary(item))
      .filter((item) => item.sessionKey)
      .sort(
        (left, right) =>
          (left.updatedAt || left.startedAt || 0) -
          (right.updatedAt || right.startedAt || 0)
      )
      .slice(-maxItems);

  return {
    lastAttemptTimestamp: normalizeTimestamp(source.lastAttemptTimestamp),
    lastSuccessTimestamp: normalizeTimestamp(source.lastSuccessTimestamp),
    lastFailureTimestamp: normalizeTimestamp(source.lastFailureTimestamp),
    lastFailureReason: normalizeText(source.lastFailureReason, 500),
    consecutiveFailureCount: normalizeCount(source.consecutiveFailureCount),
    lastActionType: normalizeText(source.lastActionType, 120),
    lastConflictTimestamp: normalizeTimestamp(source.lastConflictTimestamp),
    lastProbeTimestamp: normalizeTimestamp(source.lastProbeTimestamp),
    lastProbeRemoteUpdatedAt: normalizeText(
      source.lastProbeRemoteUpdatedAt,
      160
    ),
    lastSyncedRemoteUpdatedAt: normalizeText(
      source.lastSyncedRemoteUpdatedAt,
      160
    ),
    lastProbeResult: normalizeText(source.lastProbeResult, 120),
    lastProbeTriggeredSync: normalizeFlag(source.lastProbeTriggeredSync),
    lastProbeTriggeredSyncResult: normalizeText(
      source.lastProbeTriggeredSyncResult,
      220
    ),
    lastProbeSameSessionRemoteWrite: normalizeFlag(
      source.lastProbeSameSessionRemoteWrite
    ),
    lastProbeSameDeviceRemoteWrite: normalizeFlag(
      source.lastProbeSameDeviceRemoteWrite
    ),
    lastProbeWriterMatchKind: normalizeText(
      source.lastProbeWriterMatchKind,
      80
    ),
    lastTriggerSource: normalizeText(source.lastTriggerSource, 80),
    lastPageVisibility: normalizeText(source.lastPageVisibility, 32),
    lastTabId: normalizeText(source.lastTabId, 80),
    lastThreadId: normalizeText(source.lastThreadId, 40),
    lastLocalSyncDeviceId: normalizeText(source.lastLocalSyncDeviceId, 80),
    lastRemoteWriterSummary: normalizeText(source.lastRemoteWriterSummary, 220),
    lastLocalHash: normalizeText(source.lastLocalHash, 20),
    lastRemoteHash: normalizeText(source.lastRemoteHash, 20),
    lastBaselineHash: normalizeText(source.lastBaselineHash, 20),
    lastAppliedContentHash: normalizeText(source.lastAppliedContentHash, 20),
    lastLocalModified: normalizeTimestamp(source.lastLocalModified),
    lastDirtySource: normalizeText(source.lastDirtySource, 220),
    lastCleanupSource: normalizeText(source.lastCleanupSource, 80),
    lastPendingCleanupCount: normalizeCount(source.lastPendingCleanupCount),
    lastSyncResultKind: normalizeText(source.lastSyncResultKind, 60),
    lastSyncResultCode: normalizeText(source.lastSyncResultCode, 160),
    lastSyncBlockKind: normalizeText(source.lastSyncBlockKind, 60),
    lastSyncBlockReason: normalizeText(source.lastSyncBlockReason, 160),
    lastSyncTraceTimestamp: normalizeTimestamp(source.lastSyncTraceTimestamp),
    lastSyncTraceScope: normalizeText(source.lastSyncTraceScope, 80),
    lastSyncTracePhase: normalizeText(source.lastSyncTracePhase, 80),
    lastSyncTraceStatus: normalizeText(source.lastSyncTraceStatus, 80),
    lastSyncTraceSummary: normalizeText(source.lastSyncTraceSummary, 500),
    syncTraceEvents: normalizeTextList(
      source.syncTraceEvents,
      500,
      SYNC_TRACE_EVENT_LIMIT
    ),
    lastForegroundProbeRetryAfterMs: normalizeCount(
      source.lastForegroundProbeRetryAfterMs
    ),
    lastForegroundProbeRetryWaitUntil: normalizeTimestamp(
      source.lastForegroundProbeRetryWaitUntil
    ),
    lastSharedSchedulerOwner: normalizeText(
      source.lastSharedSchedulerOwner,
      120
    ),
    lastSharedSchedulerOwnerLeaseUntil: normalizeTimestamp(
      source.lastSharedSchedulerOwnerLeaseUntil
    ),
    lastSharedSchedulerDueAt: normalizeTimestamp(
      source.lastSharedSchedulerDueAt
    ),
    lastSharedSchedulerMaxWaitUntil: normalizeTimestamp(
      source.lastSharedSchedulerMaxWaitUntil
    ),
    lastSharedSchedulerGeneration: normalizeCount(
      source.lastSharedSchedulerGeneration
    ),
    lastSharedSchedulerSources: normalizeText(
      source.lastSharedSchedulerSources,
      220
    ),
    lastSharedSchedulerThreadIds: normalizeTextList(
      source.lastSharedSchedulerThreadIds,
      40,
      BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT
    ),
    lastSharedSchedulerMaxLastModified: normalizeTimestamp(
      source.lastSharedSchedulerMaxLastModified
    ),
    lastSharedSchedulerCoveredGeneration: normalizeCount(
      source.lastSharedSchedulerCoveredGeneration
    ),
    lastSharedSchedulerCoveredLastModified: normalizeTimestamp(
      source.lastSharedSchedulerCoveredLastModified
    ),
    lastSharedSchedulerDrainLoopCount: normalizeCount(
      source.lastSharedSchedulerDrainLoopCount
    ),
    lastSharedSchedulerRetainedNewerPending: normalizeFlag(
      source.lastSharedSchedulerRetainedNewerPending
    ),
    lastSharedSchedulerCleanupResult: normalizeText(
      source.lastSharedSchedulerCleanupResult,
      220
    ),
    lastHadConfirmedVisiblePost: normalizeFlag(
      source.lastHadConfirmedVisiblePost
    ),
    lastReadProgressStartupSnapshot: normalizeText(
      source.lastReadProgressStartupSnapshot,
      220
    ),
    lastReadProgressConfirmationReason: normalizeText(
      source.lastReadProgressConfirmationReason,
      80
    ),
    lastReadProgressConfirmationTimestamp: normalizeTimestamp(
      source.lastReadProgressConfirmationTimestamp
    ),
    lastCoreDataSnapshotResyncTimestamp: normalizeTimestamp(
      source.lastCoreDataSnapshotResyncTimestamp
    ),
    lastCoreDataSnapshotResyncKeys: normalizeTextList(
      source.lastCoreDataSnapshotResyncKeys,
      120,
      12
    ),
    readProgressStartupSummaries: normalizeReadProgressStartupSummaryList(
      source.readProgressStartupSummaries,
      READ_PROGRESS_STARTUP_SUMMARY_LIMIT
    ),
    readProgressDebugEvents: normalizeTextList(
      source.readProgressDebugEvents,
      360,
      READ_PROGRESS_DEBUG_EVENT_LIMIT
    ),
  };
};
const getSyncDiagnostics = () => {
  return normalizeSyncDiagnostics(
    { ...GM_getValue(SYNC_DIAGNOSTICS_KEY, SYNC_DIAGNOSTICS_DEFAULT), ...(s1pPendingSyncTrace || {}) }
  );
};

const saveSyncDiagnostics = (nextDiagnostics) => {
  const normalizedDiagnostics = normalizeSyncDiagnostics(nextDiagnostics);
  const currentDiagnostics = normalizeSyncDiagnostics(
    GM_getValue(SYNC_DIAGNOSTICS_KEY, SYNC_DIAGNOSTICS_DEFAULT)
  );
  if (!hasComparableValueChanged(currentDiagnostics, normalizedDiagnostics)) {
    return;
  }
  GM_setValue(SYNC_DIAGNOSTICS_KEY, normalizedDiagnostics);
};

const resetSyncDiagnostics = () => {
  s1pPendingSyncTrace = null;
  GM_setValue(SYNC_DIAGNOSTICS_KEY, { ...SYNC_DIAGNOSTICS_DEFAULT });
};

const s1pFlushSyncTrace = () => {
  if (s1pSyncTraceFlushTimer) clearTimeout(s1pSyncTraceFlushTimer);
  s1pSyncTraceFlushTimer = null;
  if (!s1pPendingSyncTrace) return;
  try {
    saveSyncDiagnostics({ ...GM_getValue(SYNC_DIAGNOSTICS_KEY, SYNC_DIAGNOSTICS_DEFAULT), ...s1pPendingSyncTrace });
    s1pPendingSyncTrace = null;
  } catch (_) { getS1pLogLoss().persistenceFailures += 1; }
};

const normalizeSyncDiagnosticText = (value, maxLength = 120) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[<>]/g, "")
    .slice(0, maxLength);

const normalizeSyncDiagnosticHash = (value) => {
  const normalized = String(value || "").trim();
  return normalized ? normalized.slice(0, 20) : "";
};

const normalizeLocalDirtyProvenance = (value) => {
  const source = sanitizeRecordObject(value);
  const lastModified = Number(source.lastModified);
  const createdAt = Number(source.createdAt);
  return {
    source: normalizeSyncDiagnosticText(source.source, 80) || "",
    lastModified:
      Number.isFinite(lastModified) && lastModified > 0
        ? Math.floor(lastModified)
        : 0,
    createdAt:
      Number.isFinite(createdAt) && createdAt > 0 ? Math.floor(createdAt) : 0,
    triggerSync: source.triggerSync === true,
    tabId: normalizeSyncDiagnosticText(source.tabId, 80) || "",
    threadId: normalizeNumericId(source.threadId) || "",
  };
};

const getLastLocalDirtyProvenance = () =>
  normalizeLocalDirtyProvenance(
    GM_getValue(LAST_LOCAL_DIRTY_PROVENANCE_KEY, null)
  );

const buildLocalDirtyProvenanceSummary = (provenance) => {
  const normalized = normalizeLocalDirtyProvenance(provenance);
  if (!normalized.source && !normalized.lastModified) {
    return "";
  }
  const parts = [
    `source=${normalized.source || "unknown"}`,
    `triggerSync=${normalized.triggerSync ? "yes" : "no"}`,
  ];
  if (normalized.lastModified) {
    parts.push(`lastModified=${normalized.lastModified}`);
  }
  if (normalized.threadId) {
    parts.push(`tid=${normalized.threadId}`);
  }
  if (normalized.tabId) {
    parts.push(`tab=${normalized.tabId}`);
  }
  return normalizeSyncDiagnosticText(parts.join(" | "), 220);
};

const recordLastLocalDirtyProvenance = ({
  source = "general",
  lastModified = 0,
  triggerSync = true,
  tabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  threadId = "",
  createdAt = Date.now(),
} = {}) => {
  const normalized = normalizeLocalDirtyProvenance({
    source,
    lastModified,
    triggerSync,
    tabId,
    threadId,
    createdAt,
  });
  if (!normalized.source && !normalized.lastModified) {
    GM_deleteValue(LAST_LOCAL_DIRTY_PROVENANCE_KEY);
    return normalized;
  }
  GM_setValue(LAST_LOCAL_DIRTY_PROVENANCE_KEY, normalized);
  return normalized;
};

const normalizeSyncDiagnosticVisibility = (value) => {
  const normalized = String(value || "").trim();
  if (
    normalized === "visible" ||
    normalized === "hidden" ||
    normalized === "prerender"
  ) {
    return normalized;
  }
  return "";
};
const formatReadProgressDebugTimestamp = (timestamp) => {
  const normalizedTimestamp = Number(timestamp);
  if (!Number.isFinite(normalizedTimestamp) || normalizedTimestamp <= 0) {
    return "—";
  }
  return new Date(normalizedTimestamp).toLocaleString("zh-CN", {
    hour12: false,
  });
};
const formatReadProgressDebugCompactTime = (timestamp) => {
  const normalizedTimestamp = Number(timestamp);
  if (!Number.isFinite(normalizedTimestamp) || normalizedTimestamp <= 0) {
    return "none";
  }
  return new Date(normalizedTimestamp).toLocaleTimeString("zh-CN", {
    hour12: false,
  });
};
const formatReadProgressStartupSummaryFocus = (value) => {
  if (value === true) {
    return "yes";
  }
  if (value === false) {
    return "no";
  }
  return "unknown";
};
const buildReadProgressStartupSummaryDisplay = (summary) => {
  if (!summary || typeof summary !== "object") {
    return "—";
  }
  const startedAt =
    formatReadProgressDebugTimestamp(summary.startedAt) || "—";
  const tabId =
    normalizeSyncDiagnosticText(summary.tabId, 80) || "unknown";
  const threadId = normalizeNumericId(summary.threadId) || "—";
  const page = normalizeSyncDiagnosticText(summary.page, 24) || "—";
  const initialVisibility = summary.initialVisibility || "unknown";
  const initialFocus = formatReadProgressStartupSummaryFocus(
    summary.initialFocus
  );
  const passiveBackground =
    summary.passiveBackgroundOpened === true ? "yes" : "no";
  const candidate = summary.firstVisibleCandidate
    ? `${summary.firstVisibleCandidate}@${formatReadProgressDebugCompactTime(
          summary.firstVisibleCandidateAt
        )}`
    : "none";
  const firstVisibilityChange = summary.firstVisibilityChange
    ? `${summary.firstVisibilityChange}@${formatReadProgressDebugCompactTime(
          summary.firstVisibilityChangeAt
        )}`
    : "none";
  const firstPageshow = summary.firstPageshowAt
    ? `${summary.firstPageshowKind || "normal"}@${formatReadProgressDebugCompactTime(
          summary.firstPageshowAt
        )}`
    : "none";
  const firstFocus = summary.firstFocusAt
    ? formatReadProgressDebugCompactTime(summary.firstFocusAt)
    : "none";
  const confirmation = summary.firstConfirmationReason
    ? `${summary.firstConfirmationReason}@${formatReadProgressDebugCompactTime(
          summary.firstConfirmationAt
        )}`
    : "none";
  const queuedWrite = summary.queuedWrite
    ? `yes@${formatReadProgressDebugCompactTime(summary.queuedWriteAt)}`
    : "no";
  const lastModified = summary.lastModifiedTriggered
    ? `yes@${formatReadProgressDebugCompactTime(summary.lastModifiedAt)}`
    : "no";
  return [
    startedAt,
    `tab=${tabId}`,
    `tid=${threadId}`,
    `page=${page}`,
    `init=${initialVisibility}/${initialFocus}`,
    `passive=${passiveBackground}`,
    `candidate=${candidate}`,
    `vischg=${firstVisibilityChange}`,
    `pageshow=${firstPageshow}`,
    `focus=${firstFocus}`,
    `confirm=${confirmation}`,
    `queued=${queuedWrite}`,
    `modified=${lastModified}`,
  ].join(" | ");
};
const mergeReadProgressStartupSummary = (
  currentSummary = null,
  patch = {}
) => {
  const current =
    currentSummary && typeof currentSummary === "object" ? currentSummary : {};
  const source = sanitizeRecordObject(patch);
  const chooseFirstTruthy = (...values) => {
    for (const value of values) {
      if (value) {
        return value;
      }
    }
    return "";
  };
  const chooseFirstTimestamp = (...values) => {
    for (const value of values) {
      const normalizedValue = Number(value);
      if (Number.isFinite(normalizedValue) && normalizedValue > 0) {
        return Math.floor(normalizedValue);
      }
    }
    return 0;
  };
  const chooseFlag = (...values) => {
    for (const value of values) {
      if (value === true || value === false) {
        return value;
      }
    }
    return null;
  };
  const updatedAt = Math.max(
    chooseFirstTimestamp(source.updatedAt),
    chooseFirstTimestamp(source.startedAt),
    chooseFirstTimestamp(current.updatedAt),
    chooseFirstTimestamp(current.startedAt),
    Date.now()
  );
  return {
    sessionKey: chooseFirstTruthy(source.sessionKey, current.sessionKey),
    tabId: chooseFirstTruthy(source.tabId, current.tabId),
    threadId: chooseFirstTruthy(
      normalizeNumericId(source.threadId),
      current.threadId
    ),
    page: chooseFirstTruthy(
      normalizeSyncDiagnosticText(source.page, 24),
      current.page
    ),
    startedAt: chooseFirstTimestamp(current.startedAt, source.startedAt),
    updatedAt,
    initialVisibility: chooseFirstTruthy(
      normalizeSyncDiagnosticVisibility(source.initialVisibility),
      current.initialVisibility
    ),
    initialFocus: chooseFlag(current.initialFocus, source.initialFocus),
    initiatedWhileHidden:
      current.initiatedWhileHidden === true || source.initiatedWhileHidden === true,
    passiveBackgroundOpened:
      current.passiveBackgroundOpened === true ||
      source.passiveBackgroundOpened === true,
    firstVisibleCandidate: chooseFirstTruthy(
      current.firstVisibleCandidate,
      normalizeSyncDiagnosticText(source.firstVisibleCandidate, 80)
    ),
    firstVisibleCandidateAt: chooseFirstTimestamp(
      current.firstVisibleCandidateAt,
      source.firstVisibleCandidateAt
    ),
    firstVisibilityChange: chooseFirstTruthy(
      current.firstVisibilityChange,
      normalizeSyncDiagnosticVisibility(source.firstVisibilityChange)
    ),
    firstVisibilityChangeAt: chooseFirstTimestamp(
      current.firstVisibilityChangeAt,
      source.firstVisibilityChangeAt
    ),
    firstPageshowKind: chooseFirstTruthy(
      current.firstPageshowKind,
      source.firstPageshowKind
    ),
    firstPageshowAt: chooseFirstTimestamp(
      current.firstPageshowAt,
      source.firstPageshowAt
    ),
    firstFocusAt: chooseFirstTimestamp(
      current.firstFocusAt,
      source.firstFocusAt
    ),
    firstConfirmationReason: chooseFirstTruthy(
      current.firstConfirmationReason,
      normalizeSyncDiagnosticText(source.firstConfirmationReason, 80)
    ),
    firstConfirmationAt: chooseFirstTimestamp(
      current.firstConfirmationAt,
      source.firstConfirmationAt
    ),
    queuedWrite: current.queuedWrite === true || source.queuedWrite === true,
    queuedWriteAt: chooseFirstTimestamp(
      current.queuedWriteAt,
      source.queuedWriteAt
    ),
    lastModifiedTriggered:
      current.lastModifiedTriggered === true ||
      source.lastModifiedTriggered === true,
    lastModifiedAt: chooseFirstTimestamp(
      current.lastModifiedAt,
      source.lastModifiedAt
    ),
    lastEventType: chooseFirstTruthy(
      normalizeSyncDiagnosticText(source.lastEventType, 80),
      current.lastEventType
    ),
  };
};
const updateReadProgressStartupSummaries = (currentSummaries, patch) => {
  const source = sanitizeRecordObject(patch);
  const sessionKey = normalizeSyncDiagnosticText(source.sessionKey, 180);
  if (!sessionKey) {
    return Array.isArray(currentSummaries) ? currentSummaries : [];
  }
  const nextSummaries = Array.isArray(currentSummaries)
    ? currentSummaries.slice()
    : [];
  const existingIndex = nextSummaries.findIndex(
    (item) => item && item.sessionKey === sessionKey
  );
  const mergedSummary = mergeReadProgressStartupSummary(
    existingIndex >= 0 ? nextSummaries[existingIndex] : null,
    source
  );
  if (existingIndex >= 0) {
    nextSummaries[existingIndex] = mergedSummary;
  } else {
    nextSummaries.push(mergedSummary);
  }
  return nextSummaries;
};
const buildReadProgressDebugEventSummary = ({
  eventType = "",
  detail = "",
  timestamp = Date.now(),
  pageVisibility = document.visibilityState,
  hasFocus = typeof document.hasFocus === "function" ? document.hasFocus() : null,
  tabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  threadId = "",
} = {}) => {
  const normalizedEventType =
    normalizeSyncDiagnosticText(eventType, 80) || "read_progress_event";
  const normalizedDetail = normalizeSyncDiagnosticText(detail, 200);
  const normalizedVisibility =
    normalizeSyncDiagnosticVisibility(pageVisibility) ||
    normalizeSyncDiagnosticVisibility(document.visibilityState) ||
    "unknown";
  const normalizedHasFocus =
    hasFocus === true ? "yes" : hasFocus === false ? "no" : "unknown";
  const normalizedTabId =
    normalizeSyncDiagnosticText(tabId, 80) ||
    normalizeSyncDiagnosticText(SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID, 80) ||
    "unknown";
  const normalizedThreadId = resolveSyncDiagnosticsThreadId(threadId);
  const parts = [
    formatReadProgressDebugTimestamp(timestamp),
    `tab=${normalizedTabId}`,
    `vis=${normalizedVisibility}`,
    `focus=${normalizedHasFocus}`,
  ];
  if (normalizedThreadId) {
    parts.push(`tid=${normalizedThreadId}`);
  }
  parts.push(normalizedEventType);
  if (normalizedDetail) {
    parts.push(normalizedDetail);
  }
  return parts.join(" | ");
};
const recordReadProgressDebugEvent = (eventType = "", options = {}) => {
  s1pRecordDiagnosticEvent(`reading.${eventType}`, { module: "reading",
    operationId: `s1p_reading_${s1pLogContext().contextId || "page"}_${options.threadId || ""}`,
    message: options.detail || eventType, reason: options.confirmationReason || eventType,
    repeatKey: eventType, details: options,
  });
  const {
    detail = "",
    timestamp = Date.now(),
    pageVisibility = document.visibilityState,
    hasFocus = typeof document.hasFocus === "function" ? document.hasFocus() : null,
    threadId = "",
    hadConfirmedVisiblePost = undefined,
    tabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    startupSnapshot = "",
    confirmationReason = "",
    confirmationTimestamp = 0,
    startupSummaryPatch = null,
    consoleDetails = null,
  } = options;
  const eventSummary = buildReadProgressDebugEventSummary({
    eventType,
    detail,
    timestamp,
    pageVisibility,
    hasFocus,
    tabId,
    threadId,
  });
  const current = getSyncDiagnostics();
  const nextDiagnostics = mergeSyncDiagnosticsContext(current, {
    pageVisibility,
    threadId,
    tabId,
    hadConfirmedVisiblePost,
  });
  if (Object.prototype.hasOwnProperty.call(options, "startupSnapshot")) {
    nextDiagnostics.lastReadProgressStartupSnapshot = normalizeSyncDiagnosticText(
      startupSnapshot,
      220
    );
  }
  if (Object.prototype.hasOwnProperty.call(options, "confirmationReason")) {
    nextDiagnostics.lastReadProgressConfirmationReason =
      normalizeSyncDiagnosticText(confirmationReason, 80);
    nextDiagnostics.lastReadProgressConfirmationTimestamp = Math.max(
      0,
      Math.floor(Number(confirmationTimestamp) || 0)
    );
  }
  if (startupSummaryPatch && typeof startupSummaryPatch === "object") {
    nextDiagnostics.readProgressStartupSummaries =
      updateReadProgressStartupSummaries(
        current.readProgressStartupSummaries,
        startupSummaryPatch
      );
  }
  nextDiagnostics.readProgressDebugEvents = [
    ...current.readProgressDebugEvents,
    eventSummary,
  ].slice(-READ_PROGRESS_DEBUG_EVENT_LIMIT);
  saveSyncDiagnostics(nextDiagnostics);
  if (READ_PROGRESS_PARSE_DEBUG || Date.now() < getS1pVerboseUntil()) {
    if (consoleDetails) {
      console.debug("S1 Plus (ReadProgressDebug):", eventSummary, consoleDetails);
    } else {
      console.debug("S1 Plus (ReadProgressDebug):", eventSummary);
    }
  }
};

const resolveSyncDiagnosticsThreadId = (threadId = "") => {
  const explicitThreadId = normalizeNumericId(threadId);
  if (explicitThreadId) {
    return explicitThreadId;
  }
  const currentThreadId =
    typeof getCurrentThreadId === "function" ? getCurrentThreadId() : "";
  const readingProgressContext =
    s1pReadingProgressSession.readState().context;
  return (
    normalizeNumericId(currentThreadId) ||
    normalizeNumericId(readingProgressContext?.threadId) ||
    ""
  );
};

const getSyncDiagnosticsReadProgressGuardState = () =>
  s1pReadingProgressSession.readState().guard;

const mergeSyncDiagnosticsContext = (current, options = {}) => {
  const cleanupInfo = Object.prototype.hasOwnProperty.call(
    options,
    "cleanupInfo"
  )
    ? normalizePendingCleanupInfo(options.cleanupInfo)
    : getPendingCleanupInfo();
  const readProgressGuard = Object.prototype.hasOwnProperty.call(
    options,
    "readProgressGuardState"
  )
    ? cloneForegroundFollowUpReadProgressGuardState(
        options.readProgressGuardState
      )
    : getSyncDiagnosticsReadProgressGuardState();
  const baselineState = getSyncBaselineState();
  const dirtyProvenance = Object.prototype.hasOwnProperty.call(
    options,
    "dirtyProvenance"
  )
    ? normalizeLocalDirtyProvenance(options.dirtyProvenance)
    : getLastLocalDirtyProvenance();
  const storedLastModified = Number(GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0));
  const resolvedTriggerSource =
    normalizeSyncTriggerSource(options.triggerSource, {
      reason: options.triggerReason,
    }) ||
    resolveSyncTriggerSourceFromReasonText(options.triggerReason) ||
    "";
  const resolvedRemoteWriterSummary =
    Object.prototype.hasOwnProperty.call(options, "remoteWriterSummary")
      ? normalizeSyncDiagnosticText(options.remoteWriterSummary, 220)
      : Object.prototype.hasOwnProperty.call(options, "remoteWriter")
        ? normalizeSyncDiagnosticText(
            buildRemoteSyncWriterSummary(options.remoteWriter),
            220
          )
        : current.lastRemoteWriterSummary || "";
  const resolvedLocalSyncDeviceId =
    Object.prototype.hasOwnProperty.call(options, "localSyncDeviceId")
      ? normalizeRemoteProbeText(options.localSyncDeviceId, 80)
      : getLocalSyncDeviceId() || current.lastLocalSyncDeviceId || "";
  const schedulerSnapshot = getBackgroundSyncSchedulerDiagnosticsSnapshot({
    schedulerContext: options.schedulerContext || options,
    cleanupResult: options.schedulerCleanupResult || options.cleanupResult,
    drainLoopCount: options.schedulerDrainLoopCount,
  });
  const foregroundRetryAfterMs = Math.max(
    0,
    Math.floor(
      Number(
        Object.prototype.hasOwnProperty.call(
          options,
          "foregroundProbeRetryAfterMs"
        )
          ? options.foregroundProbeRetryAfterMs
          : current.lastForegroundProbeRetryAfterMs
      ) || 0
    )
  );
  const foregroundRetryWaitUntil =
    normalizeRemoteProbeTimestamp(
      Object.prototype.hasOwnProperty.call(
        options,
        "foregroundProbeRetryWaitUntil"
      )
        ? options.foregroundProbeRetryWaitUntil
        : current.lastForegroundProbeRetryWaitUntil
    ) || 0;

  return {
    ...current,
    lastTriggerSource: Object.prototype.hasOwnProperty.call(
      options,
      "triggerSource"
    ) || Object.prototype.hasOwnProperty.call(options, "triggerReason")
      ? resolvedTriggerSource
      : current.lastTriggerSource || "",
    lastPageVisibility: Object.prototype.hasOwnProperty.call(
      options,
      "pageVisibility"
    )
      ? normalizeSyncDiagnosticVisibility(options.pageVisibility)
      : normalizeSyncDiagnosticVisibility(document.visibilityState) ||
        current.lastPageVisibility ||
        "",
    lastTabId: Object.prototype.hasOwnProperty.call(options, "tabId")
      ? normalizeSyncDiagnosticText(options.tabId, 80)
      : normalizeSyncDiagnosticText(SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID, 80),
    lastThreadId: resolveSyncDiagnosticsThreadId(options.threadId),
    lastLocalSyncDeviceId: resolvedLocalSyncDeviceId,
    lastRemoteWriterSummary: resolvedRemoteWriterSummary,
    lastLocalHash: Object.prototype.hasOwnProperty.call(options, "localHash")
      ? normalizeSyncDiagnosticHash(options.localHash)
      : current.lastLocalHash || "",
    lastRemoteHash: Object.prototype.hasOwnProperty.call(options, "remoteHash")
      ? normalizeSyncDiagnosticHash(options.remoteHash)
      : current.lastRemoteHash || "",
    lastBaselineHash: Object.prototype.hasOwnProperty.call(
      options,
      "baselineHash"
    )
      ? normalizeSyncDiagnosticHash(options.baselineHash)
      : normalizeSyncDiagnosticHash(baselineState?.contentHash) ||
        current.lastBaselineHash ||
        "",
    lastAppliedContentHash: Object.prototype.hasOwnProperty.call(
      options,
      "lastAppliedContentHash"
    )
      ? normalizeSyncDiagnosticHash(options.lastAppliedContentHash)
      : current.lastAppliedContentHash || "",
    lastLocalModified: Object.prototype.hasOwnProperty.call(
      options,
      "lastLocalModified"
    )
      ? normalizeRemoteProbeTimestamp(options.lastLocalModified)
      : dirtyProvenance.lastModified ||
        (Number.isFinite(storedLastModified) && storedLastModified > 0
          ? Math.floor(storedLastModified)
          : 0) ||
        current.lastLocalModified ||
        0,
    lastDirtySource: Object.prototype.hasOwnProperty.call(options, "dirtySource")
      ? normalizeSyncDiagnosticText(options.dirtySource, 220)
      : buildLocalDirtyProvenanceSummary(dirtyProvenance) ||
        current.lastDirtySource ||
        "",
    lastCleanupSource: normalizeCleanupProvenanceSource(options.cleanupSource) ||
      cleanupInfo?.source ||
      "",
    lastPendingCleanupCount: Math.max(
      0,
      Math.floor(
        Number(
          Object.prototype.hasOwnProperty.call(options, "pendingCleanupCount")
            ? options.pendingCleanupCount
            : cleanupInfo?.deletedCount
        ) || 0
      )
    ),
    lastSyncResultKind: Object.prototype.hasOwnProperty.call(
      options,
      "syncResultKind"
    )
      ? normalizeSyncDiagnosticText(options.syncResultKind, 60)
      : current.lastSyncResultKind || "",
    lastSyncResultCode: Object.prototype.hasOwnProperty.call(
      options,
      "syncResultCode"
    )
      ? normalizeSyncDiagnosticText(options.syncResultCode, 160)
      : current.lastSyncResultCode || "",
    lastSyncBlockKind: Object.prototype.hasOwnProperty.call(
      options,
      "syncBlockKind"
    )
      ? normalizeSyncDiagnosticText(options.syncBlockKind, 60)
      : current.lastSyncBlockKind || "",
    lastSyncBlockReason: Object.prototype.hasOwnProperty.call(
      options,
      "syncBlockReason"
    )
      ? normalizeSyncDiagnosticText(options.syncBlockReason, 160)
      : current.lastSyncBlockReason || "",
    lastForegroundProbeRetryAfterMs: foregroundRetryAfterMs,
    lastForegroundProbeRetryWaitUntil: foregroundRetryWaitUntil,
    lastSharedSchedulerOwner:
      schedulerSnapshot.owner || current.lastSharedSchedulerOwner || "",
    lastSharedSchedulerOwnerLeaseUntil:
      schedulerSnapshot.ownerLeaseUntil ||
      current.lastSharedSchedulerOwnerLeaseUntil ||
      0,
    lastSharedSchedulerDueAt:
      schedulerSnapshot.dueAt || current.lastSharedSchedulerDueAt || 0,
    lastSharedSchedulerMaxWaitUntil:
      schedulerSnapshot.maxWaitUntil ||
      current.lastSharedSchedulerMaxWaitUntil ||
      0,
    lastSharedSchedulerGeneration:
      schedulerSnapshot.generation ||
      current.lastSharedSchedulerGeneration ||
      0,
    lastSharedSchedulerSources:
      schedulerSnapshot.sources || current.lastSharedSchedulerSources || "",
    lastSharedSchedulerThreadIds:
      schedulerSnapshot.threadIds.length > 0
        ? schedulerSnapshot.threadIds
        : current.lastSharedSchedulerThreadIds || [],
    lastSharedSchedulerMaxLastModified:
      schedulerSnapshot.maxLastModified ||
      current.lastSharedSchedulerMaxLastModified ||
      0,
    lastSharedSchedulerCoveredGeneration:
      schedulerSnapshot.coveredGeneration ||
      current.lastSharedSchedulerCoveredGeneration ||
      0,
    lastSharedSchedulerCoveredLastModified:
      schedulerSnapshot.coveredLastModified ||
      current.lastSharedSchedulerCoveredLastModified ||
      0,
    lastSharedSchedulerDrainLoopCount:
      schedulerSnapshot.drainLoopCount ||
      current.lastSharedSchedulerDrainLoopCount ||
      0,
    lastSharedSchedulerRetainedNewerPending:
      schedulerSnapshot.retainedNewerPending ||
      current.lastSharedSchedulerRetainedNewerPending === true,
    lastSharedSchedulerCleanupResult:
      schedulerSnapshot.cleanupResult ||
      current.lastSharedSchedulerCleanupResult ||
      "",
    lastHadConfirmedVisiblePost: Object.prototype.hasOwnProperty.call(
      options,
      "hadConfirmedVisiblePost"
    )
      ? options.hadConfirmedVisiblePost === true
      : readProgressGuard?.hasConfirmedVisiblePost === true,
  };
};

const getStableSyncResultCode = ({
  action = "",
  reason = "",
  fallback = "",
} = {}) => {
  const normalizedAction = normalizeRemoteProbeText(action, 120) || "";
  const normalizedReason = normalizeRemoteProbeText(reason, 160) || "";
  if (normalizedAction === "skipped_push_on_startup") {
    return normalizedReason === "local_changed_during_sync"
      ? "local_changed_during_sync"
      : "startup_local_newer";
  }
  if (normalizedAction === "cleanup_shortcut_push") {
    return "cleanup_shortcut_applied";
  }
  return normalizedAction || normalizedReason || fallback;
};

const REMOTE_PROBE_INFO_DEFAULT = Object.freeze({
  lastObservedRemoteUpdatedAt: null,
  lastObservedAt: 0,
  lastSyncedRemoteUpdatedAt: null,
});
const LOCAL_SESSION_REMOTE_WRITE_DEFAULT = Object.freeze({
  deviceId: "",
  sessionId: "",
  sourceTabId: "",
  threadId: "",
  action: "",
  remoteUpdatedAt: null,
  contentHash: "",
  syncMode: "",
  createdAt: 0,
});
const REMOTE_PROBE_SHARED_COOLDOWN_DEFAULT = Object.freeze({
  lastObservedRemoteUpdatedAt: null,
  lastObservedAt: 0,
  checkedBy: "",
});

const normalizeRemoteProbeUpdatedAt = (rawValue) => {
  const normalized = String(rawValue || "").trim();
  return normalized || null;
};
const normalizeRemoteProbeTimestamp = (rawValue) => {
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
};
const normalizeRemoteProbeText = (rawValue, maxLength = 120) =>
  String(rawValue || "")
    .replace(/\s+/g, " ")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLength);
const getLocalSyncDeviceId = (settingsSnapshot = null) => {
  const sourceSettings =
    settingsSnapshot && typeof settingsSnapshot === "object"
      ? settingsSnapshot
      : typeof getSettings === "function"
        ? getSettings()
        : null;
  return normalizeRemoteProbeText(sourceSettings?.syncDeviceId, 80);
};
const normalizeRemoteSyncLastWriter = (value) => {
  const source = sanitizeRecordObject(value);
  const deviceId = normalizeRemoteProbeText(source.deviceId, 80);
  const createdAt = normalizeRemoteProbeTimestamp(source.createdAt);
  if (!deviceId || !createdAt) {
    return null;
  }
  return {
    deviceId,
    sessionId: normalizeRemoteProbeText(source.sessionId, 120),
    sourceTabId: normalizeRemoteProbeText(source.sourceTabId, 80),
    threadId: normalizeNumericId(source.threadId) || "",
    action: normalizeRemoteProbeText(source.action, 80),
    syncMode: normalizeRemoteProbeText(source.syncMode, 60),
    remoteUpdatedAt: normalizeRemoteProbeUpdatedAt(source.remoteUpdatedAt),
    createdAt,
  };
};
const normalizeRemoteSyncMeta = (value) => {
  const source = sanitizeRecordObject(value);
  const lastWriter = normalizeRemoteSyncLastWriter(source.lastWriter);
  return lastWriter ? { lastWriter } : null;
};
const getRemoteSyncLastWriter = (remoteGistObject) =>
  normalizeRemoteSyncMeta(remoteGistObject?.syncMeta)?.lastWriter || null;
const buildRemoteSyncWriterMetadata = (
  {
    action = "",
    syncMode = "",
    threadId = "",
    sourceTabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    sessionId = SYNC_RUNTIME_SESSION_ID,
    deviceId = "",
    remoteUpdatedAt = null,
    createdAt = Date.now(),
  } = {},
  settingsSnapshot = null
) => {
  const resolvedDeviceId =
    normalizeRemoteProbeText(deviceId, 80) || getLocalSyncDeviceId(settingsSnapshot);
  if (!resolvedDeviceId) {
    return null;
  }
  return normalizeRemoteSyncLastWriter({
    deviceId: resolvedDeviceId,
    sessionId,
    sourceTabId,
    threadId,
    action,
    syncMode,
    remoteUpdatedAt,
    createdAt,
  });
};
const attachRemoteSyncMetaToDataObject = (dataObject, writer = null) => {
  const normalizedDataObject = sanitizeRecordObject(dataObject);
  const normalizedWriter = normalizeRemoteSyncLastWriter(writer);
  if (!normalizedWriter) {
    const nextDataObject = { ...normalizedDataObject };
    delete nextDataObject.syncMeta;
    return nextDataObject;
  }
  return {
    ...normalizedDataObject,
    syncMeta: {
      lastWriter: normalizedWriter,
    },
  };
};
const getNormalizedRemoteProbeState = (key, fallbackValue, normalizeState) =>
  normalizeState(GM_getValue(key, fallbackValue));
const getRemoteProbeStateSignature = (value) =>
  JSON.stringify(deterministicSort(value));
const setNormalizedRemoteProbeState = ({
  key,
  nextValue,
  merge = true,
  getCurrentState,
  normalizeState,
}) => {
  const currentState = getCurrentState();
  const source = sanitizeRecordObject(nextValue);
  const normalized = normalizeState(
    merge ? { ...currentState, ...source } : source
  );
  if (
    getRemoteProbeStateSignature(currentState) !==
    getRemoteProbeStateSignature(normalized)
  ) {
    GM_setValue(key, normalized);
  }
  return normalized;
};

const normalizeRemoteProbeInfo = (value) => {
  const source = sanitizeRecordObject(value);
  return {
    lastObservedRemoteUpdatedAt: normalizeRemoteProbeUpdatedAt(
      source.lastObservedRemoteUpdatedAt
    ),
    lastObservedAt: normalizeRemoteProbeTimestamp(source.lastObservedAt),
    lastSyncedRemoteUpdatedAt: normalizeRemoteProbeUpdatedAt(
      source.lastSyncedRemoteUpdatedAt
    ),
  };
};
const getLastRemoteProbeInfo = () =>
  getNormalizedRemoteProbeState(
    REMOTE_PROBE_INFO_KEY,
    REMOTE_PROBE_INFO_DEFAULT,
    normalizeRemoteProbeInfo
  );

const setLastRemoteProbeInfo = (nextValue, { merge = true } = {}) => {
  return setNormalizedRemoteProbeState({
    key: REMOTE_PROBE_INFO_KEY,
    nextValue,
    merge,
    getCurrentState: getLastRemoteProbeInfo,
    normalizeState: normalizeRemoteProbeInfo,
  });
};

const normalizeLocalSessionRemoteWrite = (value, now = Date.now()) => {
  const source = sanitizeRecordObject(value);
  const createdAt = normalizeRemoteProbeTimestamp(source.createdAt);
  if (
    !createdAt ||
    now - createdAt > LOCAL_SESSION_REMOTE_WRITE_TTL_MS
  ) {
    return { ...LOCAL_SESSION_REMOTE_WRITE_DEFAULT };
  }
  return {
    deviceId: normalizeRemoteProbeText(source.deviceId, 80),
    sessionId:
      normalizeRemoteProbeText(source.sessionId, 120) || SYNC_RUNTIME_SESSION_ID,
    sourceTabId:
      normalizeSyncDiagnosticText(source.sourceTabId, 80) ||
      SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId: normalizeNumericId(source.threadId) || "",
    action: normalizeRemoteProbeText(source.action, 80),
    remoteUpdatedAt: normalizeRemoteProbeUpdatedAt(source.remoteUpdatedAt),
    contentHash: normalizeSyncDiagnosticHash(source.contentHash),
    syncMode: normalizeRemoteProbeText(source.syncMode, 60),
    createdAt,
  };
};

const getLastLocalSessionRemoteWrite = () =>
  normalizeLocalSessionRemoteWrite(
    GM_getValue(
      LAST_LOCAL_SESSION_REMOTE_WRITE_KEY,
      LOCAL_SESSION_REMOTE_WRITE_DEFAULT
    )
  );

const setLastLocalSessionRemoteWrite = (nextValue = {}) => {
  const normalized = normalizeLocalSessionRemoteWrite(nextValue);
  const hasMeaningfulWrite =
    Boolean(normalized.remoteUpdatedAt) && normalized.createdAt > 0;
  if (!hasMeaningfulWrite) {
    GM_deleteValue(LAST_LOCAL_SESSION_REMOTE_WRITE_KEY);
    return { ...LOCAL_SESSION_REMOTE_WRITE_DEFAULT };
  }
  GM_setValue(LAST_LOCAL_SESSION_REMOTE_WRITE_KEY, normalized);
  return normalized;
};

const isPushLikeSyncAction = (action = "") => {
  switch (normalizeRemoteProbeText(action, 80)) {
    case "pushed_initial":
    case "pushed":
    case "merged_read_progress":
    case "cleanup_shortcut_push":
    case "initial_push_seed":
    case "smart_progress_push":
    case "smart_merge_pull":
    case "manual_push":
    case "force_push":
    case "manual_force_push_repair":
      return true;
    default:
      return false;
  }
};

const recordLocalSessionRemoteWrite = ({
  action = "",
  remoteUpdatedAt = null,
  contentHash = "",
  threadId = "",
  syncMode = "",
  deviceId = "",
  sessionId = SYNC_RUNTIME_SESSION_ID,
  sourceTabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  createdAt = Date.now(),
} = {}) => {
  if (!isPushLikeSyncAction(action)) {
    return { ...LOCAL_SESSION_REMOTE_WRITE_DEFAULT };
  }
  const normalizedWrite = setLastLocalSessionRemoteWrite({
    deviceId: normalizeRemoteProbeText(deviceId, 80) || getLocalSyncDeviceId(),
    sessionId,
    sourceTabId,
    threadId,
    action,
    remoteUpdatedAt,
    contentHash,
    syncMode,
    createdAt,
  });
  rememberAutoSyncIndicatorDisplaySessionFromRemoteWrite(normalizedWrite);
  return normalizedWrite;
};

const recordSuccessfulRemoteWriteIfNeeded = ({
  action = "",
  remoteUpdatedAt = null,
  contentHash = "",
  threadId = "",
  syncMode = "",
  deviceId = "",
  sessionId = SYNC_RUNTIME_SESSION_ID,
} = {}) => {
  const normalizedRemoteUpdatedAt =
    normalizeRemoteProbeUpdatedAt(remoteUpdatedAt);
  if (!normalizedRemoteUpdatedAt) {
    return { ...LOCAL_SESSION_REMOTE_WRITE_DEFAULT };
  }
  return recordLocalSessionRemoteWrite({
    action,
    remoteUpdatedAt: normalizedRemoteUpdatedAt,
    contentHash,
    threadId,
    syncMode,
    deviceId,
    sessionId,
  });
};

const getMatchingLocalSessionRemoteWrite = ({
  remoteUpdatedAt = null,
  now = Date.now(),
} = {}) => {
  const normalizedRemoteUpdatedAt = normalizeRemoteProbeUpdatedAt(remoteUpdatedAt);
  if (!normalizedRemoteUpdatedAt) {
    return null;
  }
  const recentWrite = getLastLocalSessionRemoteWrite();
  if (
    recentWrite.remoteUpdatedAt &&
    now - recentWrite.createdAt <= LOCAL_SESSION_REMOTE_WRITE_TTL_MS &&
    recentWrite.remoteUpdatedAt === normalizedRemoteUpdatedAt
  ) {
    return recentWrite;
  }
  return null;
};
const isRecentRemoteSyncWriter = (writer, now = Date.now()) => {
  if (!writer || typeof writer !== "object") {
    return false;
  }
  return now - (Number(writer.createdAt) || 0) <= LOCAL_SESSION_REMOTE_WRITE_TTL_MS;
};
const isLocalSessionWriteConsistentWithRemoteWriter = (
  recentWrite,
  remoteWriter
) => {
  if (!recentWrite || !remoteWriter || typeof remoteWriter !== "object") {
    return true;
  }
  const recentDeviceId = normalizeRemoteProbeText(recentWrite.deviceId, 80);
  const recentSessionId = normalizeRemoteProbeText(recentWrite.sessionId, 120);
  const recentSourceTabId = normalizeSyncDiagnosticText(
    recentWrite.sourceTabId,
    80
  );
  if (
    recentDeviceId &&
    remoteWriter.deviceId &&
    recentDeviceId !== normalizeRemoteProbeText(remoteWriter.deviceId, 80)
  ) {
    return false;
  }
  if (
    recentSessionId &&
    remoteWriter.sessionId &&
    recentSessionId !==
      normalizeRemoteProbeText(remoteWriter.sessionId, 120)
  ) {
    return false;
  }
  if (
    recentSourceTabId &&
    remoteWriter.sourceTabId &&
    recentSourceTabId !==
      normalizeSyncDiagnosticText(remoteWriter.sourceTabId, 80)
  ) {
    return false;
  }
  return true;
};
const resolveRecentRemoteWriteMatch = ({
  remoteUpdatedAt = null,
  remoteWriter = null,
  settingsSnapshot = null,
  now = Date.now(),
} = {}) => {
  const normalizedRemoteWriter = normalizeRemoteSyncLastWriter(remoteWriter);
  const localDeviceId = getLocalSyncDeviceId(settingsSnapshot);
  let sameSessionRemoteWriteCandidate = getMatchingLocalSessionRemoteWrite({
    remoteUpdatedAt,
    now,
  });
  if (sameSessionRemoteWriteCandidate && normalizedRemoteWriter) {
    const recentWriteForConsistency = getLastLocalSessionRemoteWrite();
    if (
      !isLocalSessionWriteConsistentWithRemoteWriter(
        recentWriteForConsistency,
        normalizedRemoteWriter
      )
    ) {
      sameSessionRemoteWriteCandidate = null;
    }
  }
  const sameSessionRemoteWrite = sameSessionRemoteWriteCandidate;
  const sameDeviceRemoteWrite = Boolean(
    localDeviceId &&
      normalizedRemoteWriter?.deviceId &&
      localDeviceId === normalizedRemoteWriter.deviceId &&
      isRecentRemoteSyncWriter(normalizedRemoteWriter, now)
  );
  return {
    localDeviceId,
    remoteWriter: normalizedRemoteWriter,
    sameSessionRemoteWrite,
    sameDeviceRemoteWrite,
  };
};
const buildRecentRemoteWriteResultContext = (match = null) => ({
  remoteWriter: match?.remoteWriter || null,
  sameSessionRemoteWrite: Boolean(match?.sameSessionRemoteWrite),
  sameDeviceRemoteWrite: match?.sameDeviceRemoteWrite === true,
});
const getSameMachineRemoteWriteKind = (match = null) => {
  if (match?.sameSessionRemoteWrite === true || match?.sameSessionRemoteWrite) {
    return "same_session_write";
  }
  if (match?.sameDeviceRemoteWrite === true) {
    return "same_device_write";
  }
  return "";
};
const getRemoteWriteMatchKind = (match = null) => {
  const sameMachineKind = getSameMachineRemoteWriteKind(match);
  if (sameMachineKind) {
    return sameMachineKind;
  }
  if (match?.remoteWriter) {
    return "external_remote_change";
  }
  return "";
};
const getSyncResultRemoteWriteMatchKind = (syncResult = null) => {
  if (!syncResult || typeof syncResult !== "object") {
    return "";
  }
  const sameMachineKind = getSameMachineRemoteWriteKind(syncResult);
  if (sameMachineKind) {
    return sameMachineKind;
  }
  if (syncResult.remoteWriter) {
    return "external_remote_change";
  }
  return "";
};
const getForegroundRemoteChangeKind = ({
  syncRequestResult = null,
  sameSessionRemoteWrite = false,
  sameDeviceRemoteWrite = false,
  remoteWriter = null,
} = {}) => {
  if (
    syncRequestResult?.status === "success" &&
    syncRequestResult?.action === "no_change"
  ) {
    return "hash_equal_after_resync";
  }
  return (
    getRemoteWriteMatchKind({
      sameSessionRemoteWrite,
      sameDeviceRemoteWrite,
      remoteWriter,
    }) || "external_remote_change"
  );
};
const getForegroundProbeRefreshSuppressReason = (
  syncResult = null,
  remoteChangeKind = ""
) => {
  if (!syncResult || typeof syncResult !== "object") {
    return "";
  }
  const explicitReason = normalizeRemoteProbeText(
    syncResult.foregroundRefreshSuppressReason,
    120
  );
  if (explicitReason) {
    return explicitReason;
  }
  const normalizedChangeKind = normalizeRemoteProbeText(remoteChangeKind, 120);
  if (syncResult.status === "success" && syncResult.action === "no_change") {
    return "hash_equal_after_resync";
  }
  if (normalizedChangeKind === "hash_equal_after_resync") {
    return "hash_equal_after_resync";
  }
  if (
    syncResult.sameSessionRemoteWrite === true ||
    syncResult.sameDeviceRemoteWrite === true ||
    normalizedChangeKind === "same_session_write" ||
    normalizedChangeKind === "same_device_write"
  ) {
    return "same_machine_write";
  }
  return "";
};
const normalizeRemoteProbeSharedCooldownState = (value) => {
  const source = sanitizeRecordObject(value);
  return {
    lastObservedRemoteUpdatedAt: normalizeRemoteProbeUpdatedAt(
      source.lastObservedRemoteUpdatedAt
    ),
    lastObservedAt: normalizeRemoteProbeTimestamp(source.lastObservedAt),
    checkedBy: normalizeRemoteProbeText(source.checkedBy, 120),
  };
};
const getRemoteProbeSharedCooldownState = () =>
  getNormalizedRemoteProbeState(
    REMOTE_PROBE_SHARED_COOLDOWN_KEY,
    REMOTE_PROBE_SHARED_COOLDOWN_DEFAULT,
    normalizeRemoteProbeSharedCooldownState
  );

const setRemoteProbeSharedCooldownState = (
  nextValue,
  { merge = true } = {}
) =>
  setNormalizedRemoteProbeState({
    key: REMOTE_PROBE_SHARED_COOLDOWN_KEY,
    nextValue,
    merge,
    getCurrentState: getRemoteProbeSharedCooldownState,
    normalizeState: normalizeRemoteProbeSharedCooldownState,
  });

const getRemoteProbeSharedCooldownRemainingMs = (now = Date.now()) => {
  const lastObservedAt = getRemoteProbeSharedCooldownState().lastObservedAt;
  if (!lastObservedAt) {
    return 0;
  }
  return Math.max(
    0,
    REMOTE_PROBE_SHARED_COOLDOWN_MS - (now - lastObservedAt)
  );
};

const isRemoteProbeSharedCooldownActive = (now = Date.now()) =>
  getRemoteProbeSharedCooldownRemainingMs(now) > 0;

const getForegroundProbeLocalCooldownRemainingMs = (now = Date.now()) => {
  if (!lastForegroundProbeAt) {
    return 0;
  }
  return Math.max(0, REMOTE_PROBE_LOCAL_COOLDOWN_MS - (now - lastForegroundProbeAt));
};

const isForegroundProbeLocalCooldownActive = (now = Date.now()) =>
  getForegroundProbeLocalCooldownRemainingMs(now) > 0;

const markForegroundProbeLocalAttempt = (timestamp = Date.now()) => {
  const normalizedTimestamp = normalizeRemoteProbeTimestamp(timestamp) || Date.now();
  lastForegroundProbeAt = normalizedTimestamp;
  return normalizedTimestamp;
};

const recordRemoteProbeObservation = ({
  remoteUpdatedAt = null,
  observedAt = Date.now(),
  checkedBy = BACKGROUND_SYNC_OWNER_ID,
} = {}) => {
  const normalizedObservedAt =
    normalizeRemoteProbeTimestamp(observedAt) || Date.now();
  const normalizedRemoteUpdatedAt =
    normalizeRemoteProbeUpdatedAt(remoteUpdatedAt);
  const normalizedCheckedBy =
    normalizeRemoteProbeText(checkedBy, 120) || BACKGROUND_SYNC_OWNER_ID;

  const nextProbeInfo = setLastRemoteProbeInfo({
    lastObservedRemoteUpdatedAt: normalizedRemoteUpdatedAt,
    lastObservedAt: normalizedObservedAt,
  });
  const nextSharedCooldown = setRemoteProbeSharedCooldownState({
    lastObservedRemoteUpdatedAt: normalizedRemoteUpdatedAt,
    lastObservedAt: normalizedObservedAt,
    checkedBy: normalizedCheckedBy,
  });

  return {
    probeInfo: nextProbeInfo,
    sharedCooldown: nextSharedCooldown,
  };
};

const getEqualUpdatedAtProbeVerificationPlan = ({
  remoteUpdatedAt = null,
  now = Date.now(),
} = {}) => {
  const normalizedRemoteUpdatedAt =
    normalizeRemoteProbeUpdatedAt(remoteUpdatedAt);
  if (!normalizedRemoteUpdatedAt) {
    return { shouldVerify: false, delayMs: 0, reason: "missing_updated_at" };
  }
  const verifyState = GM_getValue(
    EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY,
    null
  );
  if (
    verifyState &&
    typeof verifyState === "object" &&
    verifyState.remoteUpdatedAt === normalizedRemoteUpdatedAt
  ) {
    const stateAge = now - Number(verifyState.scheduledAt || 0);
    if (stateAge <= EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_TTL_MS) {
      return { shouldVerify: false, delayMs: 0, reason: "already_scheduled" };
    }
    GM_deleteValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY);
  }
  const recentWrite = getLastLocalSessionRemoteWrite();
  const hasRecentRemoteWrite =
    Boolean(recentWrite.remoteUpdatedAt) &&
    now - Number(recentWrite.createdAt || 0) <=
      LOCAL_SESSION_REMOTE_WRITE_TTL_MS;
  const baselineState = getSyncBaselineState();
  const baselineRecentlySaved =
    Boolean(baselineState?.savedAt) &&
    now - Number(baselineState.savedAt || 0) <= 10000;
  if (!hasRecentRemoteWrite && !baselineRecentlySaved) {
    return {
      shouldVerify: false,
      delayMs: 0,
      reason: "no_suspicious_condition",
    };
  }
  GM_setValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY, {
    remoteUpdatedAt: normalizedRemoteUpdatedAt,
    scheduledAt: now,
    status: "scheduled",
  });
  const delayMs = baselineRecentlySaved
    ? 3000
    : EQUAL_UPDATED_AT_PROBE_EQUAL_PROBE_VERIFY_DELAY_MS +
      Math.floor(Math.random() * 800);
  return { shouldVerify: true, delayMs };
};

const getForegroundProbeDiagnosticResult = (result) => {
  const normalizedStatus =
    normalizeRemoteProbeText(result?.status, 80) || "unknown";
  if (normalizedStatus === "unchanged" || normalizedStatus === "changed") {
    return normalizedStatus;
  }
  if (normalizedStatus === "failure") {
    const normalizedReason =
      normalizeRemoteProbeText(result?.reason, 80) || "";
    return normalizedReason ? `failure_${normalizedReason}` : "failure";
  }
  if (normalizedStatus !== "skipped") {
    return normalizedStatus;
  }

  switch (result?.reason) {
    case "local_cooldown":
      return "throttled_local_cooldown";
    case "shared_cooldown":
      return "throttled_shared_cooldown";
    case "disabled":
    case "foreground_check_disabled":
      return "skipped_disabled";
    case "conflict_paused":
      return "skipped_conflict_pause";
    case "circuit_open":
      return "skipped_circuit_open";
    case "sync_lock_active":
    case "foreground_sync_in_flight":
      return "skipped_active_sync";
    case "probe_in_flight":
      return "skipped_probe_in_flight";
    case "probe_lock_unavailable":
      return "skipped_probe_lock_unavailable";
    case "followup_retry_pending":
      return "skipped_followup_retry_pending";
    case "remote_updated_at_missing":
      return "skipped_remote_metadata_missing";
    default: {
      const normalizedReason =
        normalizeRemoteProbeText(result?.reason, 80) || "unknown";
      return `skipped_${normalizedReason}`;
    }
  }
};

const formatForegroundProbeSyncResultForDiagnostics = (syncResult) => {
  if (!syncResult || typeof syncResult !== "object") {
    return "";
  }

  const normalizedStatus =
    normalizeRemoteProbeText(syncResult.status, 40) || "unknown";
  if (normalizedStatus === "success") {
    const normalizedAction =
      normalizeRemoteProbeText(syncResult.action, 60) || "unknown";
    const normalizedReason = normalizeRemoteProbeText(syncResult.reason, 80);
    return normalizedReason
      ? `success:${normalizedAction}:${normalizedReason}`
      : `success:${normalizedAction}`;
  }
  if (normalizedStatus === "blocked") {
    const blockLevel =
      normalizeRemoteProbeText(syncResult.blockLevel, 40) || "soft";
    const normalizedReason =
      normalizeRemoteProbeText(syncResult.reason, 120) || "generic";
    return `blocked:${blockLevel}:${normalizedReason}`;
  }
  if (normalizedStatus === "failure") {
    const errorText = sanitizeDiagnosticText(syncResult.error || "unknown", 140);
    return `failure:${errorText || "unknown"}`;
  }
  const normalizedReason =
    normalizeRemoteProbeText(syncResult.reason, 120) || "generic";
  return `${normalizedStatus}:${normalizedReason}`;
};

const recordForegroundProbeDiagnostics = ({
  timestamp = Date.now(),
  remoteUpdatedAt = null,
  result = "unknown",
  probeResult = null,
  syncRequestResult = null,
  triggeredSync = false,
  triggeredSyncResult = "",
  lastSyncedRemoteUpdatedAt = null,
  sameSessionRemoteWrite = false,
  sameDeviceRemoteWrite = false,
  writerMatchKind = "",
  remoteWriter = null,
  triggerSource = "",
  triggerReason = "",
} = {}) => {
  const current = getSyncDiagnostics();
  const latestProbeInfo = getLastRemoteProbeInfo();
  const normalizedTimestamp =
    normalizeRemoteProbeTimestamp(timestamp) || Date.now();
  const normalizedRemoteUpdatedAt = normalizeRemoteProbeUpdatedAt(
    remoteUpdatedAt
  );
  const normalizedLastSyncedRemoteUpdatedAt =
    normalizeRemoteProbeUpdatedAt(lastSyncedRemoteUpdatedAt) ||
    latestProbeInfo.lastSyncedRemoteUpdatedAt ||
    current.lastSyncedRemoteUpdatedAt ||
    "";
  let nextDiagnostics = mergeSyncDiagnosticsContext(current, {
    triggerSource,
    triggerReason,
    localHash: current.lastLocalHash,
    remoteHash: current.lastRemoteHash,
    baselineHash: current.lastBaselineHash,
  });
  const normalizedSyncStatus =
    normalizeRemoteProbeText(syncRequestResult?.status, 40) || "";
  if (normalizedSyncStatus === "success") {
    nextDiagnostics = mergeSyncDiagnosticsContext(nextDiagnostics, {
      syncResultKind: "success",
      syncResultCode: getStableSyncResultCode({
        action: syncRequestResult?.action,
        reason: syncRequestResult?.reason,
        fallback: "foreground_probe_sync_success",
      }),
      syncBlockKind: "",
      syncBlockReason: "",
    });
  } else if (normalizedSyncStatus === "blocked") {
    const normalizedBlockReason =
      normalizeRemoteProbeText(syncRequestResult?.reason, 160) ||
      "foreground_probe_blocked";
    nextDiagnostics = mergeSyncDiagnosticsContext(nextDiagnostics, {
      syncResultKind: "blocked",
      syncResultCode: normalizedBlockReason,
      syncBlockKind:
        normalizeRemoteProbeText(syncRequestResult?.blockLevel, 60) || "soft",
      syncBlockReason: normalizedBlockReason,
    });
  } else if (normalizedSyncStatus === "conflict") {
    const normalizedConflictReason =
      normalizeRemoteProbeText(syncRequestResult?.reason, 160) ||
      "foreground_probe_conflict";
    nextDiagnostics = mergeSyncDiagnosticsContext(nextDiagnostics, {
      syncResultKind: "conflict",
      syncResultCode: normalizedConflictReason,
      syncBlockKind: "hard",
      syncBlockReason: normalizedConflictReason,
    });
  } else if (normalizedSyncStatus === "failure") {
    nextDiagnostics = mergeSyncDiagnosticsContext(nextDiagnostics, {
      syncResultKind: "failure",
      syncResultCode:
        sanitizeDiagnosticText(syncRequestResult?.error || "unknown", 160) ||
        "foreground_probe_failure",
      syncBlockKind: "",
      syncBlockReason: "",
    });
  } else {
    nextDiagnostics = mergeSyncDiagnosticsContext(nextDiagnostics, {
      syncResultKind: "probe",
      syncResultCode:
        normalizeRemoteProbeText(result, 160) ||
        getForegroundProbeDiagnosticResult(probeResult),
      syncBlockKind: "",
      syncBlockReason: "",
    });
  }
  const retryAfterMs = Math.max(
    0,
    Math.floor(
      Number(
        syncRequestResult?.retryAfterMs ||
          probeResult?.retryAfterMs ||
          probeResult?.retryPlan?.retryAfterMs ||
          0
      ) || 0
    )
  );
  const retryWaitUntil =
    normalizeRemoteProbeTimestamp(syncRequestResult?.retryWaitUntil) ||
    normalizeRemoteProbeTimestamp(probeResult?.retryWaitUntil) ||
    (retryAfterMs > 0 ? normalizedTimestamp + retryAfterMs : 0);

  saveSyncDiagnostics({
    ...nextDiagnostics,
    lastProbeTimestamp: normalizedTimestamp,
    lastProbeRemoteUpdatedAt:
      normalizedRemoteUpdatedAt || current.lastProbeRemoteUpdatedAt || "",
    lastSyncedRemoteUpdatedAt: normalizedLastSyncedRemoteUpdatedAt,
    lastProbeResult: normalizeRemoteProbeText(result, 120),
    lastProbeTriggeredSync: triggeredSync === true,
    lastProbeTriggeredSyncResult: sanitizeDiagnosticText(
      triggeredSyncResult,
      220
    ),
    lastProbeSameSessionRemoteWrite: sameSessionRemoteWrite === true,
    lastProbeSameDeviceRemoteWrite: sameDeviceRemoteWrite === true,
    lastProbeWriterMatchKind: normalizeSyncDiagnosticText(writerMatchKind, 80),
    lastForegroundProbeRetryAfterMs: retryAfterMs,
    lastForegroundProbeRetryWaitUntil: retryWaitUntil,
    lastRemoteWriterSummary:
      normalizeSyncDiagnosticText(buildRemoteSyncWriterSummary(remoteWriter), 220) ||
      nextDiagnostics.lastRemoteWriterSummary ||
      "",
  });
};

const normalizeRemoteProbeLockValue = (value) => {
  const source = sanitizeRecordObject(value);
  const owner = normalizeRemoteProbeText(source.owner, 120);
  const timestamp = normalizeRemoteProbeTimestamp(source.timestamp);
  const reason = normalizeRemoteProbeText(source.reason, 160);
  if (!owner || !timestamp) {
    return null;
  }
  return { owner, timestamp, reason };
};
const getRemoteProbeLockValue = () =>
  normalizeRemoteProbeLockValue(GM_getValue(REMOTE_PROBE_LOCK_KEY, null));

const isRemoteProbeLockValid = (lock, now = Date.now()) =>
  Boolean(
    lock &&
    typeof lock.timestamp === "number" &&
    now - lock.timestamp < REMOTE_PROBE_LOCK_TTL_MS
  );

const setRemoteProbeLockValue = ({
  owner = BACKGROUND_SYNC_OWNER_ID,
  timestamp = Date.now(),
  reason = "",
} = {}) => {
  const normalized = normalizeRemoteProbeLockValue({
    owner,
    timestamp,
    reason,
  });
  if (!normalized) {
    return null;
  }
  GM_setValue(REMOTE_PROBE_LOCK_KEY, normalized);
  return normalized;
};

const releaseRemoteProbeLockValue = (
  owner = BACKGROUND_SYNC_OWNER_ID,
  expectedTimestamp = 0
) => {
  const currentLock = getRemoteProbeLockValue();
  if (!currentLock) {
    return false;
  }
  if (owner && currentLock.owner !== owner) {
    return false;
  }
  if (expectedTimestamp && currentLock.timestamp !== expectedTimestamp) {
    return false;
  }
  GM_deleteValue(REMOTE_PROBE_LOCK_KEY);
  return true;
};

const clearRemoteProbeState = () => {
  [
    REMOTE_PROBE_INFO_KEY,
    REMOTE_PROBE_SHARED_COOLDOWN_KEY,
    REMOTE_PROBE_LOCK_KEY,
  ].forEach((key) => GM_deleteValue(key));
};

const formatSyncTime = (timestamp) => {
  if (!timestamp || timestamp <= 0) return "—";
  return new Date(timestamp).toLocaleString("zh-CN", { hour12: false });
};

const formatRemoteProbeUpdatedAtForDisplay = (value) => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "—";
  }
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) {
    return normalized;
  }
  return new Date(parsed).toLocaleString("zh-CN", { hour12: false });
};
const buildRemoteSyncWriterSummary = (writer) => {
  const normalizedWriter = normalizeRemoteSyncLastWriter(writer);
  if (!normalizedWriter) {
    return "";
  }
  const parts = [
    `设备=${normalizedWriter.deviceId}`,
    `动作=${getAutoSyncCompletionActionDescription(
        normalizedWriter.action || "unknown"
      )}`,
    `模式=${getSyncTraceScopeLabel(
        normalizedWriter.syncMode
          ? `${normalizedWriter.syncMode}_auto_sync`
          : "auto_sync"
      )}`,
  ];
  if (normalizedWriter.threadId) {
    parts.push(`帖子=${normalizedWriter.threadId}`);
  }
  if (normalizedWriter.sessionId) {
    parts.push(`会话=${normalizedWriter.sessionId}`);
  }
  if (normalizedWriter.sourceTabId) {
    parts.push(`标签=${normalizedWriter.sourceTabId}`);
  }
  parts.push(`时间=${formatSyncTime(normalizedWriter.createdAt)}`);
  return parts.join(" | ");
};

const formatProbeTriggeredSyncForDisplay = (diagnostics) => {
  if (!diagnostics.lastProbeTimestamp) {
    return "—";
  }
  return diagnostics.lastProbeTriggeredSync ? "是" : "否";
};

const formatSyncDiagnosticYesNo = (value) => (value === true ? "是" : "否");

const formatSyncDiagnosticHashForDisplay = (value) => {
  const normalized = String(value || "").trim();
  return normalized || "—";
};

const getSyncDiagnosticTriggerSourceLabel = (source) => {
  const normalizedSource = normalizeSyncTriggerSource(source);
  if (!normalizedSource) {
    return "";
  }
  const sourceLabel = getAutoSyncIndicatorSourceLabel(normalizedSource);
  if (sourceLabel && sourceLabel !== "自动同步") {
    return sourceLabel;
  }
  switch (normalizedSource) {
    case LEGACY_AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND:
    case AUTO_SYNC_MODE_BACKGROUND:
      return "后台自动同步";
    case LEGACY_AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_FOLLOWUP:
    case AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP:
      return "前台补同步";
    case AUTO_SYNC_MODE_STARTUP:
      return "启动同步";
    default:
      return getAutoSyncCompletionReasonDescription(normalizedSource);
  }
};

const formatSyncDiagnosticTriggerSource = (source) => {
  return getSyncDiagnosticTriggerSourceLabel(source) || "—";
};

const sanitizeDiagnosticText = (text, maxLength = 220) =>
  String(text || "")
    .replace(/\s+/g, " ")
    .replace(/[<>]/g, "")
    .slice(0, maxLength);

const formatSyncDiagnosticDuration = (durationMs) => {
  const normalizedMs = Math.max(0, Math.floor(Number(durationMs) || 0));
  if (!normalizedMs) {
    return "—";
  }
  if (normalizedMs < 1000) {
    return `${normalizedMs}ms`;
  }
  return `${Math.ceil(normalizedMs / 1000)}s`;
};

const formatSyncSchedulerSources = (sources = null) => {
  const normalizedSources =
    typeof normalizeBackgroundSyncDebounceSources === "function"
      ? normalizeBackgroundSyncDebounceSources(sources)
      : sanitizeRecordObject(sources);
  const entries = Object.keys(normalizedSources)
    .sort()
    .map((source) => {
      const count = Math.max(
        0,
        Math.floor(Number(normalizedSources[source]) || 0)
      );
      return count > 0
        ? `${formatSyncDiagnosticTriggerSource(source)}=${count}`
        : "";
    })
    .filter(Boolean);
  return entries.length > 0 ? entries.join(", ") : "";
};

const getReadableSyncDiagnosticCodePart = (part = "") => {
  const normalized = normalizeSyncDiagnosticText(part, 120);
  if (!normalized) {
    return "";
  }
  const scopeLabel = getSyncTraceScopeLabel(
    normalized === "background"
      ? "background_auto_sync"
      : normalized === "startup"
        ? "startup_auto_sync"
        : normalized === "foreground_followup"
          ? "foreground_followup_sync"
          : normalized
  );
  if (scopeLabel && scopeLabel !== normalized) {
    return scopeLabel;
  }
  const statusLabel = getSyncTraceStatusLabel(normalized);
  if (statusLabel && statusLabel !== normalized) {
    return statusLabel;
  }
  const actionLabel = getSyncTraceActionValueLabel(normalized);
  if (actionLabel && actionLabel !== normalized) {
    return actionLabel;
  }
  const reasonLabel = getSyncTraceReasonValueLabel(normalized);
  if (reasonLabel && reasonLabel !== normalized) {
    return reasonLabel;
  }
  switch (normalized) {
    case "attempt":
      return "尝试";
    case "soft":
      return "软阻断";
    case "hard":
      return "硬阻断";
    case "probe":
      return "云端探测";
    default:
      return normalized;
  }
};

const formatSyncDiagnosticCodeLabel = (value = "") => {
  const normalized = normalizeSyncDiagnosticText(value, 220);
  if (!normalized) {
    return "—";
  }
  return normalized
    .split(":")
    .map((part) => getReadableSyncDiagnosticCodePart(part))
    .filter(Boolean)
    .join(" / ");
};

const formatSyncDiagnosticVisibilityLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "visible":
      return "前台可见";
    case "hidden":
      return "后台隐藏";
    case "prerender":
      return "预渲染";
    default:
      return value || "—";
  }
};

const getBackgroundSyncSchedulerDiagnosticsSnapshot = ({
  schedulerContext = null,
  cleanupResult = null,
  drainLoopCount = 0,
} = {}) => {
  const now = Date.now();
  const sharedState =
    typeof getBackgroundSyncDebounceState === "function"
      ? getBackgroundSyncDebounceState()
      : null;
  const normalizedContext =
    typeof normalizeBackgroundSyncSchedulerContext === "function"
      ? normalizeBackgroundSyncSchedulerContext(schedulerContext || {})
      : {};
  const normalizedCleanup =
    cleanupResult && typeof cleanupResult === "object"
      ? cleanupResult
      : {};
  const pendingCleanup = normalizedCleanup.pendingCleanup || {};
  const sharedDebounceCleanup = normalizedCleanup.sharedDebounceCleanup || {};
  const retainedNewerPending =
    pendingCleanup.status === "retained" ||
    sharedDebounceCleanup.status === "retained" ||
    normalizedCleanup.followUpQueued === true;
  const cleanupParts = [];
  if (pendingCleanup.status) {
    cleanupParts.push(
      `待同步=${formatSyncDiagnosticCodeLabel(pendingCleanup.status)}:${
          getAutoSyncCompletionReasonDescription(pendingCleanup.reason)
        }`
    );
  }
  if (sharedDebounceCleanup.status) {
    cleanupParts.push(
      `共享调度=${formatSyncDiagnosticCodeLabel(sharedDebounceCleanup.status)}:${
          getAutoSyncCompletionReasonDescription(sharedDebounceCleanup.reason)
        }`
    );
  }
  if (normalizedCleanup.followUpQueued === true) {
    cleanupParts.push("后续同步=已排队");
  }

  return {
    owner: sharedState?.ownerTabId || "",
    ownerLeaseUntil: sharedState?.ownerLeaseUntil || 0,
    ownerLeaseRemainingMs:
      sharedState?.ownerLeaseUntil > now
        ? sharedState.ownerLeaseUntil - now
        : 0,
    dueAt: sharedState?.dueAt || normalizedContext.scheduledDueAt || 0,
    maxWaitUntil: sharedState?.maxWaitUntil || 0,
    generation:
      sharedState?.generation || normalizedContext.debounceGeneration || 0,
    sources: formatSyncSchedulerSources(sharedState?.sources),
    threadIds: Array.isArray(sharedState?.threadIds)
      ? sharedState.threadIds
      : [],
    maxLastModified:
      sharedState?.maxLastModified ||
      normalizedContext.intendedMaxLastModified ||
      0,
    coveredGeneration:
      Math.max(
        0,
        Math.floor(
          Number(
            normalizedCleanup.debounceGeneration ||
              normalizedContext.debounceGeneration ||
              0
          ) || 0
        )
      ),
    coveredLastModified:
      Number(normalizedCleanup.coveredLastModified) ||
      Number(normalizedCleanup.coveredLocalLastUpdated) ||
      0,
    drainLoopCount: Math.max(0, Math.floor(Number(drainLoopCount) || 0)),
    retainedNewerPending,
    cleanupResult: cleanupParts.join(" | "),
  };
};

// ---- 阅读进度分片写入统计（只读诊断） ----
// 用途：判断「同一个分片是否被反复写入」（U/D）。U/D 越高，惰性压实（热写层）摊得越薄；
// 接近 1 说明每次更新都落在不同分片，压实要重写的分片数和更新数一样多，收益趋近于零。
// 每个标签页把自己的统计落在独立 GM 键（隐藏/卸载时写一次），读取时跨标签页汇总；
// 只做诊断，不参与任何业务判断。
const READ_PROGRESS_WRITE_STATS_GM_PREFIX = "s1p_read_progress_write_stats:";
const READ_PROGRESS_WRITE_STATS_TAB_SESSION_KEY =
  "s1p_read_progress_write_stats_tab";
const READ_PROGRESS_WRITE_STATS_RETENTION_MS = 7 * 86400000;
const READ_PROGRESS_WRITE_STATS_WINDOW = 64;
let s1pReadProgressWriteStats = null;
let s1pReadProgressWriteStatsTabKey = "";

const normalizeReadProgressWriteStatsRecent = (rawRecent) =>
  (Array.isArray(rawRecent) ? rawRecent : [])
    .map((entry) => {
      if (!isObjectRecord(entry)) {
        return null;
      }
      const timestamp = Number(entry.t) || 0;
      const shardIndices = (Array.isArray(entry.s) ? entry.s : [])
        .map((index) => Number(index))
        .filter((index) => Number.isInteger(index) && index >= 0);
      return timestamp > 0 && shardIndices.length > 0
        ? { t: timestamp, s: shardIndices }
        : null;
    })
    .filter(Boolean)
    .slice(-READ_PROGRESS_WRITE_STATS_WINDOW);

const normalizeReadProgressWriteStatsRecord = (rawValue) => {
  const source = isObjectRecord(rawValue) ? rawValue : {};
  return {
    updatedAt: Number(source.updatedAt) || 0,
    operations: Math.max(0, Math.floor(Number(source.operations) || 0)),
    shardWrites: Math.max(0, Math.floor(Number(source.shardWrites) || 0)),
    recent: normalizeReadProgressWriteStatsRecent(source.recent),
  };
};

// 同一标签页跨页面用 sessionStorage 记住自己的统计键；落盘只写自己的键，互不覆盖。
const getReadProgressWriteStatsTabKey = () => {
  if (s1pReadProgressWriteStatsTabKey) {
    return s1pReadProgressWriteStatsTabKey;
  }
  let storedKey = "";
  try {
    storedKey = String(
      window.sessionStorage?.getItem(
        READ_PROGRESS_WRITE_STATS_TAB_SESSION_KEY
      ) || ""
    );
  } catch (_) {
    storedKey = "";
  }
  if (storedKey.startsWith(READ_PROGRESS_WRITE_STATS_GM_PREFIX)) {
    s1pReadProgressWriteStatsTabKey = storedKey;
    return storedKey;
  }
  const generatedKey = `${READ_PROGRESS_WRITE_STATS_GM_PREFIX}${Date.now()}:${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  try {
    window.sessionStorage?.setItem(
      READ_PROGRESS_WRITE_STATS_TAB_SESSION_KEY,
      generatedKey
    );
  } catch (_) {
    // sessionStorage 不可用时退化为每页一个键，由保留期清理兜底。
  }
  s1pReadProgressWriteStatsTabKey = generatedKey;
  return generatedKey;
};

const getReadProgressWriteStats = () => {
  if (s1pReadProgressWriteStats) {
    return s1pReadProgressWriteStats;
  }
  const saved = normalizeReadProgressWriteStatsRecord(
    GM_getValue(getReadProgressWriteStatsTabKey(), null)
  );
  // 自己键里的旧条目同样按保留期过滤，避免「本页窗口」混进 7 天前的样本。
  const now = Date.now();
  s1pReadProgressWriteStats = {
    operations: saved.operations,
    shardWrites: saved.shardWrites,
    recent: saved.recent.filter(
      (entry) => now - entry.t <= READ_PROGRESS_WRITE_STATS_RETENTION_MS
    ),
  };
  return s1pReadProgressWriteStats;
};

// 过期按记录里的 updatedAt 判断：键名里的时间戳是标签页「生成统计键」的时刻，
// 拿它当 TTL 会让活得久的标签页刚发布就被自己删掉，也会长期保留早已失联的旧键。
const isReadProgressWriteStatsStale = (key, record, now = Date.now()) => {
  const updatedAt = Number(record?.updatedAt) || 0;
  if (updatedAt > 0) {
    return now - updatedAt > READ_PROGRESS_WRITE_STATS_RETENTION_MS;
  }
  const keyStamp = Number(
    String(key)
      .slice(READ_PROGRESS_WRITE_STATS_GM_PREFIX.length)
      .split(":")[0]
  );
  // 键名也解析不出时间：当作脏键清掉，避免这类键永远留在存储里。
  return Number.isFinite(keyStamp) && keyStamp > 0
    ? now - keyStamp > READ_PROGRESS_WRITE_STATS_RETENTION_MS
    : true;
};

const pruneStaleReadProgressWriteStats = () => {
  if (typeof GM_listValues !== "function") {
    return;
  }
  let keys = [];
  try {
    keys = GM_listValues();
  } catch (_) {
    return;
  }
  const now = Date.now();
  keys
    .filter(
      (key) =>
        typeof key === "string" &&
        key.startsWith(READ_PROGRESS_WRITE_STATS_GM_PREFIX)
    )
    .forEach((key) => {
      const record = normalizeReadProgressWriteStatsRecord(
        GM_getValue(key, null)
      );
      if (!isReadProgressWriteStatsStale(key, record, now)) {
        return;
      }
      try {
        GM_deleteValue(key);
      } catch (_) {
        // 清理失败只影响键数量。
      }
    });
};

// 只在隐藏/卸载时落盘一次，避免诊断统计本身变成写入来源。
const publishReadProgressWriteStats = () => {
  const stats = getReadProgressWriteStats();
  if (stats.operations <= 0) {
    return;
  }
  try {
    GM_setValue(getReadProgressWriteStatsTabKey(), {
      updatedAt: Date.now(),
      operations: stats.operations,
      shardWrites: stats.shardWrites,
      recent: stats.recent.slice(-READ_PROGRESS_WRITE_STATS_WINDOW),
    });
  } catch (_) {
    return;
  }
  pruneStaleReadProgressWriteStats();
};

const recordReadProgressShardWriteStats = ({
  kind = "",
  writtenShardIndices = [],
} = {}) => {
  if (kind !== "readProgress") {
    return;
  }
  const indices = Array.isArray(writtenShardIndices)
    ? writtenShardIndices.filter(
        (index) => Number.isInteger(index) && index >= 0
      )
    : [];
  if (indices.length === 0) {
    return;
  }
  const stats = getReadProgressWriteStats();
  stats.operations += 1;
  stats.shardWrites += indices.length;
  stats.recent.push({ t: Date.now(), s: indices });
  if (stats.recent.length > READ_PROGRESS_WRITE_STATS_WINDOW) {
    stats.recent.splice(
      0,
      stats.recent.length - READ_PROGRESS_WRITE_STATS_WINDOW
    );
  }
};

const resetReadProgressWriteStats = () => {
  s1pReadProgressWriteStats = {
    operations: 0,
    shardWrites: 0,
    recent: [],
  };
  try {
    GM_deleteValue(getReadProgressWriteStatsTabKey());
  } catch (_) {
    // 忽略清理失败。
  }
};

// 汇总：本页内存 + 其他标签页已落盘的记录。
const collectReadProgressWriteStats = () => {
  const own = getReadProgressWriteStats();
  const ownKey = getReadProgressWriteStatsTabKey();
  const now = Date.now();
  const recent = own.recent.slice();
  let operations = own.operations;
  let shardWrites = own.shardWrites;
  let tabs = own.operations > 0 ? 1 : 0;
  if (typeof GM_listValues === "function") {
    let keys = [];
    try {
      keys = GM_listValues();
    } catch (_) {
      keys = [];
    }
    keys
      .filter(
        (key) =>
          typeof key === "string" &&
          key.startsWith(READ_PROGRESS_WRITE_STATS_GM_PREFIX) &&
          key !== ownKey
      )
      .forEach((key) => {
        const record = normalizeReadProgressWriteStatsRecord(
          GM_getValue(key, null)
        );
        if (record.operations <= 0) {
          return;
        }
        if (isReadProgressWriteStatsStale(key, record, now)) {
          return;
        }
        operations += record.operations;
        shardWrites += record.shardWrites;
        tabs += 1;
        record.recent.forEach((entry) => recent.push(entry));
      });
  }
  recent.sort((left, right) => left.t - right.t);
  return {
    operations,
    shardWrites,
    tabs,
    ownOperations: own.operations,
    ownRecent: own.recent.slice(-READ_PROGRESS_WRITE_STATS_WINDOW),
    recent: recent.slice(-READ_PROGRESS_WRITE_STATS_WINDOW),
  };
};

const summarizeReadProgressRecentWrites = (recent) => {
  const shardIndices = new Set();
  (Array.isArray(recent) ? recent : []).forEach((entry) => {
    entry.s.forEach((index) => shardIndices.add(index));
  });
  const operations = Array.isArray(recent) ? recent.length : 0;
  const shards = shardIndices.size;
  return {
    operations,
    shards,
    ratio: shards > 0 ? operations / shards : 0,
  };
};
const describeReadProgressRecentWrites = (summary) =>
  summary.operations > 0
    ? `${summary.operations} 次 / ${summary.shards} 片（U/D≈${summary.ratio.toFixed(1)}）`
    : "尚无写入";

const buildReadProgressWriteStatsRows = () => {
  const stats = collectReadProgressWriteStats();
  // 本页窗口才是「惰性压实」的决策依据：压实由每个标签页各自触发，
  // 把不同标签页的写入合并成一个窗口会人为压低 U/D。
  const ownWindow = summarizeReadProgressRecentWrites(stats.ownRecent);
  const allWindow = summarizeReadProgressRecentWrites(stats.recent);
  return [
    [
      "阅读进度分片写入",
      `本页 ${describeReadProgressRecentWrites(
          ownWindow
        )}｜全体 ${describeReadProgressRecentWrites(allWindow)}`,
    ],
    [
      "阅读进度写入累计",
      `${stats.operations} 次 / ${stats.shardWrites} 片次 · ${stats.tabs} 个标签页（本页 ${stats.ownOperations} 次）`,
    ],
  ];
};

const bindReadProgressWriteStatsPublish = () => {
  if (
    typeof document === "undefined" ||
    typeof document.addEventListener !== "function"
  ) {
    return;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      publishReadProgressWriteStats();
    }
  });
  if (
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    window.addEventListener("pagehide", () => {
      publishReadProgressWriteStats();
    });
  }
};
bindReadProgressWriteStatsPublish();

// 阅读进度观察器的运行计数：用来区分「没挂上楼层」「挂上但回调没来」「回调来了但楼层解析失败」
// 这三种沉默失败——它们都不会产生任何日志，排查时只能靠计数。
const s1pReadProgressObserverStats = {
  observeCalls: 0,
  callbacks: 0,
  parseFailures: 0,
};
const buildReadProgressObserverStatsRow = () => [
  "阅读进度观察器",
  `累计挂载 ${s1pReadProgressObserverStats.observeCalls} 个楼层 / 回调 ${s1pReadProgressObserverStats.callbacks} 次 / 累计解析失败 ${s1pReadProgressObserverStats.parseFailures} 次`,
];

const buildSyncDiagnosticsRows = (diagnostics) => {
  const schedulerSnapshot = getBackgroundSyncSchedulerDiagnosticsSnapshot();
  const schedulerOwner =
    schedulerSnapshot.owner || diagnostics.lastSharedSchedulerOwner || "";
  const schedulerOwnerLeaseUntil =
    schedulerSnapshot.ownerLeaseUntil ||
    diagnostics.lastSharedSchedulerOwnerLeaseUntil ||
    0;
  const schedulerDueAt =
    schedulerSnapshot.dueAt || diagnostics.lastSharedSchedulerDueAt || 0;
  const schedulerMaxWaitUntil =
    schedulerSnapshot.maxWaitUntil ||
    diagnostics.lastSharedSchedulerMaxWaitUntil ||
    0;
  const schedulerGeneration =
    schedulerSnapshot.generation ||
    diagnostics.lastSharedSchedulerGeneration ||
    0;
  const schedulerSources =
    schedulerSnapshot.sources || diagnostics.lastSharedSchedulerSources || "";
  const schedulerThreadIds =
    schedulerSnapshot.threadIds.length > 0
      ? schedulerSnapshot.threadIds
      : diagnostics.lastSharedSchedulerThreadIds || [];
  const schedulerMaxLastModified =
    schedulerSnapshot.maxLastModified ||
    diagnostics.lastSharedSchedulerMaxLastModified ||
    0;
  const rows = [
    ["最近动作", formatSyncDiagnosticCodeLabel(diagnostics.lastActionType)],
    ["最近尝试", formatSyncTime(diagnostics.lastAttemptTimestamp)],
    ["最近成功", formatSyncTime(diagnostics.lastSuccessTimestamp)],
    ["最近冲突", formatSyncTime(diagnostics.lastConflictTimestamp)],
    ["最近失败", formatSyncTime(diagnostics.lastFailureTimestamp)],
    ["连续失败", String(diagnostics.consecutiveFailureCount || 0)],
    [
      "最近触发源",
      formatSyncDiagnosticTriggerSource(diagnostics.lastTriggerSource),
    ],
    [
      "页面可见性",
      formatSyncDiagnosticVisibilityLabel(diagnostics.lastPageVisibility),
    ],
    ["标签页 ID", diagnostics.lastTabId || "—"],
    ["帖子 ID", diagnostics.lastThreadId || "—"],
    ["本机设备 ID", diagnostics.lastLocalSyncDeviceId || "—"],
    ["最近远端写入", diagnostics.lastRemoteWriterSummary || "—"],
    [
      "最近结果类型",
      formatSyncDiagnosticCodeLabel(diagnostics.lastSyncResultKind),
    ],
    [
      "最近结果码",
      formatSyncDiagnosticCodeLabel(diagnostics.lastSyncResultCode),
    ],
    ["最近过程时间", formatSyncTime(diagnostics.lastSyncTraceTimestamp)],
    [
      "最近过程范围",
      diagnostics.lastSyncTraceScope
        ? getSyncTraceScopeLabel(diagnostics.lastSyncTraceScope)
        : "—",
    ],
    [
      "最近过程阶段",
      diagnostics.lastSyncTracePhase
        ? getSyncTracePhaseLabel(diagnostics.lastSyncTracePhase)
        : "—",
    ],
    [
      "最近过程状态",
      diagnostics.lastSyncTraceStatus
        ? getSyncTraceStatusLabel(diagnostics.lastSyncTraceStatus)
        : "—",
    ],
    ["最近过程摘要", diagnostics.lastSyncTraceSummary || "—"],
    [
      "最近阻断级别",
      formatSyncDiagnosticCodeLabel(diagnostics.lastSyncBlockKind),
    ],
    [
      "最近阻断原因",
      formatSyncDiagnosticCodeLabel(diagnostics.lastSyncBlockReason),
    ],
    [
      "前台重试等待",
      diagnostics.lastForegroundProbeRetryAfterMs
        ? formatSyncDiagnosticDuration(diagnostics.lastForegroundProbeRetryAfterMs)
        : "—",
    ],
    [
      "前台重试时间",
      formatSyncTime(diagnostics.lastForegroundProbeRetryWaitUntil),
    ],
    ["共享调度负责标签", schedulerOwner || "—"],
    [
      "共享调度租约",
      schedulerOwnerLeaseUntil
        ? `${formatSyncTime(schedulerOwnerLeaseUntil)} (${formatSyncDiagnosticDuration(
              schedulerSnapshot.ownerLeaseRemainingMs
            )})`
        : "—",
    ],
    ["共享调度执行时间", formatSyncTime(schedulerDueAt)],
    ["共享调度最长等待", formatSyncTime(schedulerMaxWaitUntil)],
    [
      "共享调度代次",
      schedulerGeneration ? String(schedulerGeneration) : "—",
    ],
    ["共享调度来源", schedulerSources || "—"],
    [
      "共享调度帖子",
      schedulerThreadIds.length > 0 ? schedulerThreadIds.join(", ") : "—",
    ],
    ["共享调度最大修改", formatSyncTime(schedulerMaxLastModified)],
    [
      "共享调度已覆盖",
      diagnostics.lastSharedSchedulerCoveredGeneration ||
      diagnostics.lastSharedSchedulerCoveredLastModified
        ? `代次=${diagnostics.lastSharedSchedulerCoveredGeneration || 0} | ${formatSyncTime(
              diagnostics.lastSharedSchedulerCoveredLastModified
            )}`
        : "—",
    ],
    [
      "共享调度队列轮次",
      diagnostics.lastSharedSchedulerDrainLoopCount
        ? String(diagnostics.lastSharedSchedulerDrainLoopCount)
        : "—",
    ],
    [
      "共享调度保留 newer pending",
      formatSyncDiagnosticYesNo(
        diagnostics.lastSharedSchedulerRetainedNewerPending
      ),
    ],
    [
      "共享调度清理结果",
      diagnostics.lastSharedSchedulerCleanupResult || "—",
    ],
    ["待处理清理来源", diagnostics.lastCleanupSource || "—"],
    ["待处理清理数量", String(diagnostics.lastPendingCleanupCount || 0)],
    ["本地哈希", formatSyncDiagnosticHashForDisplay(diagnostics.lastLocalHash)],
    ["远端哈希", formatSyncDiagnosticHashForDisplay(diagnostics.lastRemoteHash)],
    [
      "基线哈希",
      formatSyncDiagnosticHashForDisplay(diagnostics.lastBaselineHash),
    ],
    [
      "最近应用哈希",
      formatSyncDiagnosticHashForDisplay(diagnostics.lastAppliedContentHash),
    ],
    ["最近本地修改", formatSyncTime(diagnostics.lastLocalModified)],
    ["最近本地变更来源", diagnostics.lastDirtySource || "—"],
    [
      "已确认可见楼层",
      formatSyncDiagnosticYesNo(diagnostics.lastHadConfirmedVisiblePost),
    ],
    ["阅读启动快照", diagnostics.lastReadProgressStartupSnapshot || "—"],
    [
      "最近阅读确认",
      diagnostics.lastReadProgressConfirmationReason
        ? `${formatSyncTime(
              diagnostics.lastReadProgressConfirmationTimestamp
            )} | ${diagnostics.lastReadProgressConfirmationReason}`
        : "—",
    ],
    [
      "最近核心数据收敛",
      diagnostics.lastCoreDataSnapshotResyncTimestamp
        ? `${formatSyncTime(
              diagnostics.lastCoreDataSnapshotResyncTimestamp
            )} | ${
              diagnostics.lastCoreDataSnapshotResyncKeys.length > 0
                ? diagnostics.lastCoreDataSnapshotResyncKeys.join(", ")
                : "—"
            }`
        : "—",
    ],
    ["最近探测", formatSyncTime(diagnostics.lastProbeTimestamp)],
    [
      "最近探测远端版本",
      formatRemoteProbeUpdatedAtForDisplay(diagnostics.lastProbeRemoteUpdatedAt),
    ],
    [
      "最近已同步远端版本",
      formatRemoteProbeUpdatedAtForDisplay(
        diagnostics.lastSyncedRemoteUpdatedAt
      ),
    ],
    ["最近探测结果", formatSyncDiagnosticCodeLabel(diagnostics.lastProbeResult)],
    [
      "最近探测是否同机会话写入",
      formatSyncDiagnosticYesNo(diagnostics.lastProbeSameSessionRemoteWrite),
    ],
    [
      "最近探测是否同设备写入",
      formatSyncDiagnosticYesNo(diagnostics.lastProbeSameDeviceRemoteWrite),
    ],
    [
      "最近探测写入来源",
      diagnostics.lastProbeWriterMatchKind
        ? getSyncTraceRemoteChangeKindLabel(diagnostics.lastProbeWriterMatchKind)
        : "—",
    ],
    [
      "探测是否触发安全同步",
      formatProbeTriggeredSyncForDisplay(diagnostics),
    ],
    [
      "最近探测后同步结果",
      formatSyncDiagnosticCodeLabel(diagnostics.lastProbeTriggeredSyncResult),
    ],
    [
      "失败原因",
      diagnostics.lastFailureReason
        ? sanitizeDiagnosticText(diagnostics.lastFailureReason, 500)
        : "—",
    ],
  ];
  rows.push(...buildReadProgressWriteStatsRows());
  rows.push(buildReadProgressObserverStatsRow());
  const syncTraceEvents = Array.isArray(diagnostics.syncTraceEvents)
    ? diagnostics.syncTraceEvents.slice().reverse()
    : [];
  if (syncTraceEvents.length === 0) {
    rows.push(["同步过程", "—"]);
  } else {
    syncTraceEvents.forEach((eventSummary, index) => {
      rows.push([`同步过程 ${index + 1}`, eventSummary]);
    });
  }
  const startupSummaries = Array.isArray(diagnostics.readProgressStartupSummaries)
    ? diagnostics.readProgressStartupSummaries.slice().reverse()
    : [];
  if (startupSummaries.length === 0) {
    rows.push(["启动摘要", "—"]);
  } else {
    startupSummaries.forEach((summary, index) => {
      rows.push([
        `启动摘要 ${index + 1}`,
        buildReadProgressStartupSummaryDisplay(summary),
      ]);
    });
  }
  const debugEvents = Array.isArray(diagnostics.readProgressDebugEvents)
    ? diagnostics.readProgressDebugEvents.slice().reverse()
    : [];
  if (debugEvents.length === 0) {
    rows.push(["阅读调试", "—"]);
    return rows;
  }
  debugEvents.forEach((eventSummary, index) => {
    rows.push([`阅读调试 ${index + 1}`, eventSummary]);
  });
  return rows;
};

const getSyncIndicatorDirectionalPhaseLabel = (phase = "") => {
  switch (normalizeAutoSyncIndicatorPhase(phase, { allowRunning: true })) {
    case AUTO_SYNC_INDICATOR_PHASE_RUNNING:
      return "执行中";
    case AUTO_SYNC_INDICATOR_PHASE_PENDING:
      return "待处理";
    case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
      return "成功";
    case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
      return "失败";
    case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
      return "冲突";
    case AUTO_SYNC_INDICATOR_PHASE_IDLE:
    default:
      return "待命";
  }
};

const describeSyncIndicatorDirectionalSlot = (slot = null) => {
  if (!slot || slot.active !== true) {
    return "待命";
  }
  const phaseLabel = getSyncIndicatorDirectionalPhaseLabel(slot.state);
  const reason = String(slot.reason || "");
  return reason ? `${phaseLabel}(${reason})` : phaseLabel;
};

// 实时方向行：诊断快照必须能同时看到拉取/推送两个方向，
// 否则“云端已拉取 + 待推送”这种组合在快照里会被单值状态吞掉。
const buildSyncIndicatorDirectionalDiagnosticRow = () => {
  let projection = null;
  try {
    projection = s1pSyncSystem.readState({
      surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
      allowCache: false,
    });
  } catch (error) {
    projection = null;
  }
  const directional = projection?.directional;
  if (!directional) {
    return ["同步方向", "—"];
  }
  return [
    "同步方向",
    `拉取=${describeSyncIndicatorDirectionalSlot(directional.pull)} | 推送=${describeSyncIndicatorDirectionalSlot(directional.push)}`,
  ];
};

const buildSyncDiagnosticsSummary = () => {
  const diagnostics = getSyncDiagnostics();
  const lines = [
    `S1 Plus 同步诊断快照`,
    `版本: ${SCRIPT_VERSION} (${SCRIPT_RELEASE_DATE})`,
    ...buildSyncDiagnosticsRows(diagnostics).map(
      ([label, value]) => `${label}: ${value}`
    ),
    (() => {
      const [label, value] = buildSyncIndicatorDirectionalDiagnosticRow();
      return `${label}: ${value}`;
    })(),
  ];
  return lines.join("\n");
};

const getSyncTraceScopeLabel = (scope = "") => {
  switch (String(scope || "").trim()) {
    case "startup_orchestrator":
      return "启动同步编排器";
    case "startup_auto_sync":
      return "每日首次同步";
    case "per_load_sync":
      return "每次加载同步";
    case "foreground_probe":
      return "自动拉取检查";
    case "foreground_followup_sync":
      return "前台补同步";
    case "background_auto_sync":
      return "后台自动同步";
    case "shared_background_scheduler":
      return "共享后台调度";
    case "auto_sync":
      return "自动同步检查";
    case "remote_probe":
      return "云端元数据读取";
    case "remote_fetch":
      return "云端同步文件读取";
    case "remote_push":
      return "云端推送";
    case "manual_sync":
      return "手动同步";
    case "force_push":
      return "强制推送";
    case "force_pull":
      return "强制拉取";
    case "clean_state_fence":
      return "干净状态跳过";
    default:
      return normalizeSyncDiagnosticText(scope, 80) || "同步";
  }
};

const getSyncTracePhaseLabel = (phase = "") => {
  switch (String(phase || "").trim()) {
    case "startup_orchestrator_decision":
      return "启动编排决策";
    case "daily_startup_sync_skipped":
      return "每日首次同步跳过";
    case "per_load_sync_skipped":
      return "每次加载检查跳过";
    case "initial_foreground_probe_skipped":
      return "首次可见检查跳过";
    case "foreground_probe_start":
      return "自动拉取检查开始";
    case "foreground_probe_lock_acquired":
      return "已取得探测锁";
    case "foreground_probe_fetch_metadata":
      return "读取云端更新时间";
    case "foreground_probe_metadata_done":
      return "云端更新时间读取完成";
    case "foreground_probe_followup_start":
      return "触发前台补同步";
    case "foreground_probe_followup_result":
      return "前台补同步返回";
    case "foreground_probe_followup_blocked":
      return "前台补同步暂缓";
    case "foreground_pending_attempt_started":
      return "前台待处理尝试开始";
    case "foreground_pending_attempt_ignored":
      return "旧前台待处理尝试已忽略";
    case "foreground_pending_result_ignored":
      return "旧前台待处理结果已忽略";
    case "foreground_pending_recovery_suppressed":
      return "前台待处理已抑制";
    case "foreground_probe_soft_block_suppressed":
      return "重复前台补同步已抑制";
    case "foreground_pending_soft_block_cleared":
      return "前台暂缓已解除";
    case "foreground_pending_soft_block_clear_ignored":
      return "旧前台暂缓解除已忽略";
    case "remote_fetch_start":
      return "云端读取开始";
    case "remote_fetch_done":
      return "云端读取完成";
    case "remote_fetch_error":
      return "云端读取失败";
    case "remote_push_start":
      return "云端推送开始";
    case "remote_push_done":
      return "云端推送完成";
    case "remote_push_confirmed_after_error":
      return "云端推送已确认";
    case "remote_push_error":
      return "云端推送失败";
    case "remote_push_conflict":
      return "云端推送冲突";
    case "background_request_queued":
      return "后台请求入队";
    case "background_request_waiting":
      return "后台请求等待";
    case "background_request_skipped":
      return "后台请求跳过";
    case "background_retry_scheduled":
      return "后台重试排队";
    case "background_retry_skipped":
      return "后台重试跳过";
    case "background_push_waiting":
      return "后台推送等待";
    case "background_run_start":
      return "后台同步开始";
    case "background_result_handling":
      return "后台结果处理";
    case "pending_recovery_scheduled":
      return "遗留变更补发";
    case "shared_scheduler_scheduled":
      return "共享调度已登记";
    case "shared_scheduler_triggered":
      return "共享调度已触发";
    case "shared_scheduler_rescheduled":
      return "共享调度已延后";
    case "shared_scheduler_skipped":
    case "shared_scheduler_due_skipped":
      return "共享调度跳过";
    case "auto_sync_start":
      return "自动同步开始";
    case "auto_sync_fetch_remote":
      return "读取云端数据";
    case "auto_sync_fetch_remote_done":
      return "云端数据读取完成";
    case "auto_sync_decision":
      return "同步决策";
    case "auto_sync_action_start":
      return "同步动作开始";
    case "auto_sync_safety_pause":
      return "安全暂停";
    case "auto_sync_soft_block":
      return "软阻断";
    case "auto_sync_conflict_analysis":
      return "冲突分析";
    case "startup_lock_acquired":
      return "启动同步锁取得";
    case "startup_lock_released":
      return "启动同步锁释放";
    case "foreground_followup_lock_acquired":
      return "前台补同步锁取得";
    case "foreground_followup_lock_released":
      return "前台补同步锁释放";
    case "manual_sync_lock_acquired":
      return "手动同步锁取得";
    case "manual_sync_lock_released":
      return "手动同步锁释放";
    case "manual_sync_lock_released_for_choice":
      return "等待选择前释放锁";
    case "manual_sync_lock_reacquired":
      return "选择动作重新取锁";
    case "manual_sync_start":
      return "手动同步开始";
    case "manual_sync_remote_loaded":
      return "手动同步读取云端";
    case "manual_sync_decision":
      return "手动同步决策";
    case "manual_sync_waiting_user_choice":
      return "等待用户选择";
    case "manual_sync_action_success":
      return "手动动作成功";
    case "manual_sync_action_failure":
      return "手动动作失败";
    case "manual_sync_action_conflict":
      return "手动动作冲突";
    case "lock.acquisition_started":
      return "同步锁获取开始";
    case "lock.acquired":
      return "同步锁已取得";
    case "lock.acquisition_canceled":
      return "临时锁获取已取消";
    case "lock.acquisition_cancellation_failed":
      return "临时锁取消失败";
    case "lock.acquisition_failed":
      return "同步锁获取失败";
    case "lock.released":
      return "同步锁已释放";
    case "lock.release_not_owned":
      return "同步锁清理时已不持有";
    case "lock.expired_cleanup":
      return "同步锁过期后已清理";
    case "lock.release_failed":
      return "同步锁释放失败";
    case "sync.transaction_failed":
    case "transaction_failed":
      return "同步事务失败";
    case "sync.transaction_skipped":
    case "transaction_skipped":
      return "同步事务跳过";
    case "sync.cleanup_failed":
    case "cleanup_failed":
      return "同步收尾失败";
    case "lock.expired_observed":
      return "观察到同步锁过期";
    case "force_push_start":
      return "强制推送开始";
    case "force_push_export_done":
      return "本地数据导出完成";
    case "force_pull_start":
      return "强制拉取开始";
    case "complete":
      return "收尾";
    default:
      return normalizeSyncDiagnosticText(phase, 80) || "事件";
  }
};

const getSyncTraceStatusLabel = (status = "") => {
  switch (String(status || "").trim()) {
    case "running":
      return "执行中";
    case "scheduled":
      return "已排队";
    case "cleared":
      return "已清理";
    case "retained":
      return "已保留";
    case "waiting":
      return "等待中";
    case "triggered":
      return "已触发";
    case "success":
      return "成功";
    case "failure":
      return "失败";
    case "conflict":
      return "冲突";
    case "blocked":
      return "已暂缓";
    case "skipped":
      return "已跳过";
    case "unchanged":
      return "无变化";
    case "changed":
      return "发现变化";
    case "released":
      return "已释放";
    case "expired":
      return "已过期";
    case "acquiring":
      return "归属校验中";
    case "not_owned":
      return "清理时已不持有";
    case "unknown":
      return "未知";
    default:
      return normalizeSyncDiagnosticText(status, 80);
  }
};

const getSyncTraceDetailKeyLabel = (key = "") => {
  switch (String(key || "").trim()) {
    case "action":
    case "followupAction":
      return "动作";
    case "reason":
      return "原因";
    case "triggerReason":
      return "触发原因";
    case "followupReason":
      return "后续原因";
    case "blockReason":
      return "阻断原因";
    case "blockAction":
      return "阻断动作";
    case "blockLevel":
      return "阻断级别";
    case "blockAt":
      return "阻断时间";
    case "beforePerformReason":
      return "前置跳过原因";
    case "conflictReason":
      return "冲突原因";
    case "status":
    case "followupStatus":
      return "状态";
    case "source":
    case "requestSource":
      return "来源";
    case "triggerSource":
      return "触发源";
    case "scope":
      return "范围";
    case "mode":
    case "syncMode":
      return "同步模式";
    case "direction":
      return "方向";
    case "operation":
      return "操作";
    case "elapsedMs":
      return "耗时";
    case "delayMs":
      return "延迟";
    case "retryAfterMs":
      return "重试等待";
    case "cooldownMs":
      return "冷却时间";
    case "today":
      return "今日";
    case "lastSyncDate":
      return "上次每日同步";
    case "hasDeferredStartupSync":
      return "有顺延同步";
    case "isInitialSetup":
      return "初始化设置";
    case "suppressInitialMessage":
      return "静默启动提示";
    case "syncPerLoadCheckEnabled":
      return "每次加载检查启用";
    case "syncRemoteEnabled":
      return "远程同步启用";
    case "metadataOnly":
      return "仅读元数据";
    case "hasSyncFile":
      return "有同步文件";
    case "remoteEmpty":
      return "云端为空";
    case "fileTruncated":
      return "文件被截断";
    case "updatedAt":
      return "云端更新时间";
    case "remoteUpdatedAt":
      return "当前云端版本";
    case "expectedRemoteUpdatedAt":
      return "预期云端版本";
    case "actualRemoteUpdatedAt":
      return "实际云端版本";
    case "lastObservedRemoteUpdatedAt":
      return "最近观测云端版本";
    case "lastSyncedRemoteUpdatedAt":
      return "最近已同步云端版本";
    case "lastStartupAutoSyncAt":
      return "上次启动同步";
    case "lastSuccessfulSyncTs":
      return "最近成功同步";
    case "lastLocalMutationTs":
      return "最近本地改动";
    case "timeSinceLastSync":
      return "距上次同步";
    case "localUpdatedAt":
    case "lastUpdated":
      return "本地更新时间";
    case "localHash":
      return "本地哈希";
    case "remoteHash":
      return "云端哈希";
    case "baselineHash":
      return "基线哈希";
    case "contentHash":
      return "内容哈希";
    case "remoteChangeKind":
    case "writerMatchKind":
      return "云端变化归因";
    case "localChangeKind":
      return "本地变更类型";
    case "localDeltaReason":
      return "本地变更依据";
    case "pendingSources":
      return "待同步来源";
    case "backgroundDebounceSources":
      return "后台防抖来源";
    case "sharedDebounceCovered":
      return "共享调度覆盖";
    case "sameSessionRemoteWrite":
      return "同会话写入";
    case "sameDeviceRemoteWrite":
      return "同设备写入";
    case "pendingExists":
      return "有待同步请求";
    case "pendingMaxLastModified":
      return "待同步最大修改";
    case "backgroundDebounceExists":
      return "有后台防抖";
    case "backgroundDebounceMaxLastModified":
      return "后台防抖最大修改";
    case "generation":
    case "currentGeneration":
    case "expectedGeneration":
      return "调度代次";
    case "lifecycleGeneration":
    case "lifecycleGenerationAtAcquire":
      return "生命周期代次";
    case "unloadDisposition":
      return "页面离开处置";
    case "lifecycleReason":
      return "生命周期原因";
    case "cancellationReason":
      return "取消原因";
    case "terminalEvent":
      return "终态事件";
    case "terminalReason":
      return "终态原因";
    case "terminalEvidence":
      return "终态证据";
    case "terminalEvents":
      return "终态事件链";
    case "lockTerminalEvent":
      return "锁终态事件";
    case "lockTerminalStatus":
      return "锁终态状态";
    case "lockTerminalReason":
      return "锁终态原因";
    case "lockTerminalAt":
      return "锁终态时间";
    case "lockTerminalEvidence":
      return "锁终态证据";
    case "transactionTerminalEvent":
      return "事务终态事件";
    case "transactionTerminalStatus":
      return "事务终态状态";
    case "transactionTerminalReason":
      return "事务终态原因";
    case "transactionTerminalAt":
      return "事务终态时间";
    case "transactionTerminalEvidence":
      return "事务终态证据";
    case "cleanupTerminalEvent":
      return "收尾终态事件";
    case "cleanupTerminalStatus":
      return "收尾终态状态";
    case "cleanupTerminalReason":
      return "收尾终态原因";
    case "cleanupTerminalAt":
      return "收尾终态时间";
    case "cleanupTerminalEvidence":
      return "收尾终态证据";
    case "observedExpiryAt":
      return "观察到过期时间";
    case "evidenceSources":
      return "证据来源";
    case "sharedReceiptCount":
      return "共享回执数";
    case "modeLockValidAtRelease":
      return "释放时模式锁有效";
    case "globalLockValidAtRelease":
      return "释放时全局锁有效";
    case "lockReadFailed":
      return "锁状态读取失败";
    case "modeReleaseFailed":
      return "模式锁删除失败";
    case "globalReleaseFailed":
      return "全局锁删除失败";
    case "lockMode":
      return "占用锁模式";
    case "lockOwner":
      return "占用锁持有者";
    case "lockExecutionId":
      return "占用锁执行 ID";
    case "lockOperationId":
      return "占用锁操作 ID";
    case "lockStage":
      return "占用锁阶段";
    case "lockAcquiredAt":
      return "占用锁取得时间";
    case "lockExpiresAt":
      return "占用锁过期时间";
    case "lockRemainingMs":
      return "占用锁剩余时间";
    case "isOwner":
      return "本页负责执行";
    case "ownerTabId":
    case "currentOwnerTabId":
    case "tabId":
      return "标签页";
    case "dueAt":
    case "scheduledDueAt":
      return "计划执行";
    case "maxWaitUntil":
      return "最长等待到";
    case "maxLastModified":
      return "最大修改时间";
    case "retryCount":
      return "重试次数";
    case "drainCount":
      return "队列轮次";
    case "triggeredSync":
      return "已触发后续同步";
    case "triggeredSyncResult":
      return "后续同步结果";
    case "syncRequestResult":
      return "后续同步结果";
    case "retryPlan":
      return "重试计划";
    case "refreshPlan":
      return "刷新计划";
    case "snapshotResyncResult":
      return "本地快照收敛";
    case "settingsSnapshotResynced":
      return "设置快照已收敛";
    case "checkedBy":
      return "检查标签";
    case "pausedAt":
      return "暂停时间";
    case "until":
      return "恢复时间";
    case "failureState":
      return "失败保护";
    case "remoteWriter":
      return "远端写入";
    case "threadId":
      return "帖子 ID";
    case "requestId":
      return "请求 ID";
    case "lastAttemptAt":
      return "最近尝试时间";
    case "lastSeenAt":
      return "最近观测时间";
    case "previousBlockReason":
      return "之前阻断原因";
    case "previousBlockAt":
      return "之前阻断时间";
    case "error":
      return "错误";
    case "stage":
      return "阶段";
    default:
      return normalizeSyncDiagnosticText(key, 40);
  }
};

const getSyncTraceActionValueLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "run_fresh_startup_flow":
      return "执行启动同步流程";
    case "resume_deferred_daily_startup":
      return "补执行顺延的每日首次同步";
    case "defer_daily_startup":
      return "顺延每日首次同步";
    case "skip_stale_startup_only_checks":
      return "跳过过期启动检查";
    case "push":
    case "pushed":
      return "推送";
    case "pull":
    case "pulled":
      return "拉取";
    case "force_pull":
    case "force_pulled":
      return "强制拉取";
    case "force_push":
      return "强制推送";
    case "skip_push_on_startup":
      return "启动安全模式暂缓推送";
    case "merge_read_progress":
      return "合并阅读进度并回写云端";
    case "skip_push_on_foreground_followup":
      return "前台检查暂缓推送";
    case "probe_soft_block_suppressed":
      return "沿用现有暂缓，跳过重复补同步";
    case "no_change":
      return "无变化";
    case "probe_gate_blocked":
      return "探测门禁暂缓";
    default:
      return getAutoSyncCompletionActionDescription(value);
  }
};

const getSyncTraceRemoteChangeKindLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "same_session_write":
      return "同一浏览会话刚写入";
    case "same_device_write":
      return "同设备刚写入";
    case "external_remote_change":
      return "其他设备或会话写入";
    case "hash_equal_after_resync":
      return "本地快照收敛后哈希一致";
    case "same_machine_write":
      return "同机写入";
    default:
      return getAutoSyncCompletionReasonDescription(value);
  }
};

const getSyncTraceRefreshPolicyLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "reload_now":
      return "立即刷新";
    case "thread_soft_prompt":
      return "帖子页软提示";
    case "settings_dirty":
      return "设置面板有未保存修改";
    case "remote_change_suppressed":
      return "已抑制自动刷新";
    case "foreground_probe_suppressed":
      return "前台探测已抑制刷新";
    case "same_machine_suppressed":
      return "同机写入已抑制刷新";
    default:
      return getAutoSyncCompletionReasonDescription(value);
  }
};

const getSyncTracePageTypeLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "generic":
      return "普通页面";
    case "thread_detail":
      return "帖子详情页";
    case "lightweight_list":
      return "列表页";
    case "settings_modal":
      return "设置面板";
    default:
      return normalizeSyncDiagnosticText(value, 80) || "未知页面";
  }
};

const getSyncTraceApplyModeLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case "immediate":
      return "立即应用";
    case "scheduled":
      return "排队应用";
    default:
      return normalizeSyncDiagnosticText(value, 80) || "未知";
  }
};

const getSyncTraceOperationValueLabel = (value = "") => {
  switch (String(value || "").trim()) {
    case AUTO_SYNC_INDICATOR_OPERATION_SYNC:
      return "同步";
    case AUTO_SYNC_INDICATOR_OPERATION_PUSH:
      return "推送";
    case AUTO_SYNC_INDICATOR_OPERATION_PULL:
      return "拉取";
    case AUTO_SYNC_INDICATOR_OPERATION_PROBE:
      return "探测";
    default:
      return getSyncTraceActionValueLabel(value);
  }
};

const getSyncTraceStageLabel = (value = "") => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "";
  }
  const stagePartLabels = {
    auto_sync: "自动同步",
    background: "后台",
    startup: "启动",
    foreground_followup: "前台补同步",
    before: "执行前",
    after: "执行后",
    unknown: "未知阶段",
    acquiring: "等待锁归属校验",
    transaction_start: "事务开始前",
    page_unloading_before_transaction: "页面离开，事务未开始",
    fetch_remote_data: "读取云端数据",
    export_local_data_initial_push: "导出本地数据用于初始化推送",
    push_initial_data: "初始化推送",
    validate_remote_data: "校验云端数据",
    export_local_data: "导出本地数据",
    push_latest_local_data: "推送最新本地数据",
    calc_local_comparable_hash: "计算本地可比哈希",
    calc_remote_comparable_hash: "计算云端可比哈希",
    apply_merged_payload: "应用合并数据",
    push_merged_read_progress: "推送合并后的阅读进度",
    apply_force_pull_remote_data: "应用强制拉取数据",
    apply_pull_remote_data: "应用拉取数据",
    return_no_change: "返回无变化结果",
    return_conflict: "返回冲突结果",
    return_skip_push_on_startup: "返回启动暂缓推送结果",
    return_skip_push_on_foreground_followup: "返回前台暂缓推送结果",
  };
  return normalized
    .split(":")
    .filter(Boolean)
    .map((part) => stagePartLabels[part] || normalizeSyncDiagnosticText(part, 80))
    .filter(Boolean)
    .join(" / ");
};

const getSyncTraceReasonValueLabel = (value = "") => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "";
  }
  const separatorIndex = normalized.indexOf(":");
  if (separatorIndex > 0) {
    const prefix = normalized.slice(0, separatorIndex);
    const suffix = normalized.slice(separatorIndex + 1);
    const suffixLabel = getAutoSyncCompletionReasonDescription(suffix);
    switch (prefix) {
      case "foreground_probe":
        return `自动拉取检查：${suffixLabel}`;
      case "remote_probe_changed":
        return `云端版本变化：${suffixLabel}`;
      case "same_machine_conflict":
        return `同机归因冲突：${getSyncTraceRemoteChangeKindLabel(suffix)}`;
      default:
        return `${getAutoSyncCompletionReasonDescription(prefix)}：${suffixLabel}`;
    }
  }
  return getAutoSyncCompletionReasonDescription(normalized);
};

const formatSyncTraceNumericValue = (key = "", value = 0) => {
  const normalized = Number(value);
  if (!Number.isFinite(normalized)) {
    return "";
  }
  if (/At$|Ts$|Until$/i.test(String(key || "")) && normalized > 1000000000000) {
    return formatSyncTime(normalized);
  }
  if (/Ms$/.test(String(key || "")) || key === "timeSinceLastSync") {
    return formatSyncDiagnosticDuration(normalized);
  }
  return String(normalized);
};

const getSyncTraceObjectValueLabel = (key = "", rawValue = null) => {
  const source = sanitizeRecordObject(rawValue);
  switch (String(key || "").trim()) {
    case "syncRequestResult":
      return [
        source.status ? `状态=${getSyncTraceStatusLabel(source.status)}` : "",
        source.action ? `动作=${getSyncTraceActionValueLabel(source.action)}` : "",
        source.reason
          ? `原因=${getAutoSyncCompletionReasonDescription(source.reason)}`
          : "",
      ]
        .filter(Boolean)
        .join("，");
    case "retryPlan":
      return [
        source.status ? `状态=${getSyncTraceStatusLabel(source.status)}` : "",
        source.retryAfterMs
          ? `等待=${formatSyncDiagnosticDuration(source.retryAfterMs)}`
          : "",
        source.reason
          ? `原因=${getAutoSyncCompletionReasonDescription(source.reason)}`
          : "",
      ]
        .filter(Boolean)
        .join("，");
    case "refreshPlan":
      return [
        source.policy ? `策略=${getSyncTraceRefreshPolicyLabel(source.policy)}` : "",
        source.pageType ? `页面=${getSyncTracePageTypeLabel(source.pageType)}` : "",
        Object.prototype.hasOwnProperty.call(source, "shouldReload")
          ? `刷新=${source.shouldReload === true ? "是" : "否"}`
          : "",
        source.remoteChangeKind
          ? `归因=${getSyncTraceRemoteChangeKindLabel(source.remoteChangeKind)}`
          : "",
      ]
        .filter(Boolean)
        .join("，");
    case "snapshotResyncResult":
      return [
        Object.prototype.hasOwnProperty.call(source, "didSync")
          ? `已收敛=${source.didSync === true ? "是" : "否"}`
          : "",
        Array.isArray(source.changedKinds)
          ? `变更类型=${source.changedKinds.length}`
          : Array.isArray(source.changedKeys)
            ? `变更键=${source.changedKeys.length}`
          : "",
        source.applyMode
          ? `应用=${getSyncTraceApplyModeLabel(source.applyMode)}`
          : "",
      ]
        .filter(Boolean)
        .join("，");
    case "failureState":
      return [
        Object.prototype.hasOwnProperty.call(source, "open")
          ? `保护开启=${source.open === true ? "是" : "否"}`
          : "",
        source.until ? `恢复=${formatSyncTime(source.until)}` : "",
      ]
        .filter(Boolean)
        .join("，");
    case "remoteWriter":
      return buildRemoteSyncWriterSummary(source);
    default:
      return Object.keys(source).length > 0 ? "对象详情见复制内容" : "";
  }
};

const getSyncTraceDetailValueLabel = (key = "", rawValue = "") => {
  if (typeof rawValue === "boolean") {
    return rawValue ? "是" : "否";
  }
  if (typeof rawValue === "number") {
    return formatSyncTraceNumericValue(key, rawValue);
  }
  const value = String(rawValue || "").trim();
  if (!value) {
    return "";
  }
  switch (String(key || "").trim()) {
    case "action":
    case "followupAction":
    case "blockAction":
      return getSyncTraceActionValueLabel(value);
    case "reason":
    case "triggerReason":
    case "followupReason":
    case "blockReason":
    case "beforePerformReason":
    case "conflictReason":
    case "lifecycleReason":
    case "cancellationReason":
    case "terminalReason":
      return getSyncTraceReasonValueLabel(value);
    case "status":
    case "followupStatus":
    case "triggeredSyncResult":
      return getSyncTraceStatusLabel(value);
    case "triggerSource":
      return getSyncDiagnosticTriggerSourceLabel(value) || value;
    case "source":
    case "requestSource":
      if (value === "read_progress") {
        return "阅读进度";
      }
      if (value === "general") {
        return "普通数据";
      }
      return getSyncDiagnosticTriggerSourceLabel(value) || getSyncTraceReasonValueLabel(value);
    case "direction":
      return getSyncTraceOperationValueLabel(value);
    case "operation":
      return getSyncTraceOperationValueLabel(value);
    case "remoteChangeKind":
    case "writerMatchKind":
      return getSyncTraceRemoteChangeKindLabel(value);
    case "localChangeKind":
      switch (value) {
        case LOCAL_SYNC_DELTA_KIND_NO_CHANGE:
          return "无本地变更";
        case LOCAL_SYNC_DELTA_KIND_READ_PROGRESS_ONLY:
          return "仅阅读进度";
        case LOCAL_SYNC_DELTA_KIND_CORE_CHANGED:
          return "核心数据变更";
        case LOCAL_SYNC_DELTA_KIND_UNKNOWN:
          return "未知本地变更";
        default:
          return getSyncTraceReasonValueLabel(value);
      }
    case "localDeltaReason":
      return getSyncTraceReasonValueLabel(value);
    case "pendingSources":
    case "backgroundDebounceSources":
      return value
        .split(",")
        .map((item) =>
          getSyncTraceDetailValueLabel("source", item.trim()) || item.trim()
        )
        .filter(Boolean)
        .join("+");
    case "mode":
    case "syncMode":
      return getSyncTraceScopeLabel(
        value === "startup"
          ? "startup_auto_sync"
          : value === "background"
            ? "background_auto_sync"
            : value === "manual"
              ? "manual_sync"
              : value === "foreground_followup"
                ? "foreground_followup_sync"
              : value
      );
    case "pageType":
      return getSyncTracePageTypeLabel(value);
    case "policy":
      return getSyncTraceRefreshPolicyLabel(value);
    case "applyMode":
      return getSyncTraceApplyModeLabel(value);
    case "stage":
      return getSyncTraceStageLabel(value);
    case "terminalEvidence":
      switch (value) {
        case "explicit_owner_release":
          return "有持有者释放回执";
        case "explicit_acquisition_cancellation":
          return "有临时锁取消回执";
        case "explicit_acquisition_failure":
          return "有锁获取失败回执";
        case "explicit_acquisition_cancellation_failure":
          return "有临时锁取消失败回执";
        case "cleanup_without_current_ownership":
          return "清理时已不持有锁";
        case "ttl_expiry_cleanup":
          return "确认 TTL 过期后清理残留锁";
        case "explicit_lock_release_failure":
          return "有锁释放存储失败回执";
        case "explicit_transaction_failure":
          return "有事务失败回执";
        case "explicit_transaction_completion":
          return "有事务完成回执";
        case "explicit_cleanup_failure":
          return "有同步收尾失败回执";
        case "ttl_expiry_observed_without_owner_release_receipt":
          return "只观察到 TTL 过期，缺少持有者释放回执";
        case "no_terminal_evidence":
          return "没有终态证据";
        default:
          return value;
      }
    case "lockTerminalStatus":
    case "transactionTerminalStatus":
    case "cleanupTerminalStatus":
      return getSyncTraceStatusLabel(value);
    case "lockTerminalReason":
    case "transactionTerminalReason":
    case "cleanupTerminalReason":
      return getSyncTraceReasonValueLabel(value);
    case "lockTerminalEvent":
    case "transactionTerminalEvent":
    case "cleanupTerminalEvent":
      return getSyncTracePhaseLabel(value.replace(/^sync\./, "")) || value;
    case "lockTerminalEvidence":
    case "transactionTerminalEvidence":
    case "cleanupTerminalEvidence":
      return getSyncTraceDetailValueLabel("terminalEvidence", value);
    case "unloadDisposition":
      return value === "cancel_provisional_acquisition"
        ? "取消临时锁获取"
        : value === "retain_running_lock"
          ? "保留运行中执行锁"
          : normalizeSyncDiagnosticText(value, 160);
    case "terminalEvent":
      return getSyncTracePhaseLabel(value.replace(/^sync\./, "")) || value;
    default:
      return normalizeSyncDiagnosticText(value, 160);
  }
};

const recordSyncAttempt = (mode = "background", trigger = "auto") => {
  const current = getSyncDiagnostics();
  saveSyncDiagnostics({
    ...mergeSyncDiagnosticsContext(current, {
      triggerSource: trigger,
      syncResultKind: "attempt",
      syncResultCode: normalizeRemoteProbeText(trigger, 160) || "attempt",
      syncBlockKind: "",
      syncBlockReason: "",
    }),
    lastAttemptTimestamp: Date.now(),
    lastActionType: `${mode}:${trigger}:attempt`,
  });
};

const recordSyncSuccess = (action, mode = "background", options = {}) => {
  const current = getSyncDiagnostics();
  saveSyncDiagnostics({
    ...mergeSyncDiagnosticsContext(current, {
      ...options,
      syncResultKind: "success",
      syncResultCode: getStableSyncResultCode({
        action,
        reason: options.reason,
        fallback: "success",
      }),
      syncBlockKind: "",
      syncBlockReason: "",
    }),
    lastSuccessTimestamp: Date.now(),
    consecutiveFailureCount: 0,
    lastFailureReason: "",
    lastActionType: `${mode}:${action}`,
  });
};

const recordSyncFailure = (reason, mode = "background", options = {}) => {
  const current = getSyncDiagnostics();
  saveSyncDiagnostics({
    ...mergeSyncDiagnosticsContext(current, {
      ...options,
      syncResultKind: "failure",
      syncResultCode: sanitizeDiagnosticText(reason || "未知错误", 160),
      syncBlockKind: "",
      syncBlockReason: "",
    }),
    lastFailureTimestamp: Date.now(),
    lastFailureReason: sanitizeDiagnosticText(reason || "未知错误", 500),
    consecutiveFailureCount: (current.consecutiveFailureCount || 0) + 1,
    lastActionType: `${mode}:failure`,
  });
};

const recordSyncBlocked = (
  reason,
  mode = "background",
  level = "soft",
  options = {}
) => {
  const current = getSyncDiagnostics();
  saveSyncDiagnostics({
    ...mergeSyncDiagnosticsContext(current, {
      ...options,
      syncResultKind: "blocked",
      syncResultCode: normalizeRemoteProbeText(reason, 160) || "blocked",
      syncBlockKind: normalizeRemoteProbeText(level, 60) || "soft",
      syncBlockReason: normalizeRemoteProbeText(reason, 160) || "generic",
    }),
    lastActionType: `${mode}:blocked:${level || "soft"}:${reason || "generic"}`,
  });
};

const recordSyncConflict = (reason, mode = "background", options = {}) => {
  const current = getSyncDiagnostics();
  const normalizedReason =
    normalizeRemoteProbeText(reason, 160) || "conflict";
  const diagnosticResultCode =
    normalizeRemoteProbeText(options.syncResultCode, 160) || normalizedReason;
  const diagnosticBlockReason =
    normalizeRemoteProbeText(options.syncBlockReason, 160) || normalizedReason;
  saveSyncDiagnostics({
    ...mergeSyncDiagnosticsContext(current, {
      ...options,
      syncResultKind: "conflict",
      syncResultCode: diagnosticResultCode,
      syncBlockKind: "hard",
      syncBlockReason: diagnosticBlockReason,
    }),
    lastConflictTimestamp: Date.now(),
    lastActionType: `${mode}:conflict:${reason || "generic"}`,
  });
};

const buildSyncTraceDetailsSummary = (details = {}) => {
  const source = sanitizeRecordObject(details);
  const entries = Object.keys(source)
    .sort()
    .map((key) => {
      const normalizedKey = getSyncTraceDetailKeyLabel(key);
      if (!normalizedKey) {
        return "";
      }
      const rawValue = source[key];
      if (rawValue === null || typeof rawValue === "undefined" || rawValue === "") {
        return "";
      }
      let normalizedValue = "";
      if (
        typeof rawValue === "boolean" ||
        typeof rawValue === "number" ||
        typeof rawValue === "string"
      ) {
        normalizedValue = getSyncTraceDetailValueLabel(key, rawValue);
      } else {
        normalizedValue = getSyncTraceObjectValueLabel(key, rawValue);
      }
      return normalizedValue && normalizedValue !== "—"
        ? `${normalizedKey}=${normalizedValue}`
        : "";
    })
    .filter(Boolean)
    .slice(0, 10);
  return entries.join(", ");
};

const getSyncRuntimeContextPath = () => {
  try {
    const runtimeLocation =
      typeof window !== "undefined" && window.location
        ? window.location
        : typeof location !== "undefined"
          ? location
          : null;
    const pathname = normalizeSyncDiagnosticText(runtimeLocation?.pathname, 180);
    if (pathname) {
      return pathname;
    }
    const href = normalizeSyncDiagnosticText(runtimeLocation?.href, 500);
    if (!href) {
      return "";
    }
    return normalizeSyncDiagnosticText(new URL(href).pathname, 180);
  } catch (_) {
    return "";
  }
};

const getSyncRuntimeFrameKind = () => {
  try {
    const runtimeWindow = typeof window !== "undefined" ? window : null;
    if (!runtimeWindow) {
      return "unknown";
    }
    const topWindow = runtimeWindow.top || runtimeWindow;
    const selfWindow = runtimeWindow.self || runtimeWindow;
    return topWindow === selfWindow ? "top" : "frame";
  } catch (_) {
    return "unknown";
  }
};

const getSyncRuntimeNavigationType = () => {
  try {
    const entries =
      typeof performance !== "undefined" &&
      typeof performance.getEntriesByType === "function"
        ? performance.getEntriesByType("navigation")
        : [];
    return normalizeSyncDiagnosticText(entries?.[0]?.type, 40) || "unknown";
  } catch (_) {
    return "unknown";
  }
};

const getSyncRuntimeTabLineageId = () => {
  try {
    const storage =
      typeof window !== "undefined" ? window.sessionStorage : null;
    if (!storage) {
      return SYNC_RUNTIME_FALLBACK_TAB_LINEAGE_ID;
    }
    const storedId = normalizeSyncDiagnosticText(
      storage.getItem(SYNC_RUNTIME_TAB_LINEAGE_KEY),
      120
    );
    if (storedId) {
      return storedId;
    }
    storage.setItem(
      SYNC_RUNTIME_TAB_LINEAGE_KEY,
      SYNC_RUNTIME_FALLBACK_TAB_LINEAGE_ID
    );
    return SYNC_RUNTIME_FALLBACK_TAB_LINEAGE_ID;
  } catch (_) {
    return SYNC_RUNTIME_FALLBACK_TAB_LINEAGE_ID;
  }
};

const getSyncRuntimeContextInfo = () => ({
  contextId: SYNC_RUNTIME_CONTEXT_ID,
  sessionId: SYNC_RUNTIME_SESSION_ID,
  tabId: getSyncRuntimeTabLineageId(),
  runtimeId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  path: getSyncRuntimeContextPath(),
  visibilityState:
    normalizeSyncDiagnosticText(
      typeof document !== "undefined" ? document.visibilityState : "",
      40
    ) || "unknown",
  frame: getSyncRuntimeFrameKind(),
  navigationType: getSyncRuntimeNavigationType(),
});

const getSyncRuntimeContextSummary = () => {
  const context = getSyncRuntimeContextInfo();
  return [
    `context=${context.contextId}`,
    `tab=${context.tabId}`,
    `runtime=${context.runtimeId}`,
    context.path ? `path=${context.path}` : "",
    `visibility=${context.visibilityState}`,
    `frame=${context.frame}`,
    `navigation=${context.navigationType}`,
  ]
    .filter(Boolean)
    .join(", ");
};

const recordSyncTraceEvent = (phase = "", options = {}) => {
  try {
    const now = Number(options.timestamp) || Date.now();
    const scope = normalizeSyncDiagnosticText(options.scope, 80) || "sync";
    const normalizedPhase =
      normalizeSyncDiagnosticText(phase || options.phase, 80) || "event";
    const status = normalizeSyncDiagnosticText(options.status, 80);
    const message = normalizeSyncDiagnosticText(options.message, 260);
    const details = sanitizeRecordObject(options.details);
    const scopedMode = /manual|force/.test(scope) ? SYNC_LOCK_MODE_MANUAL
      : /background|scheduler/.test(scope) ? SYNC_LOCK_MODE_BACKGROUND
      : /startup|initial/.test(scope) ? SYNC_LOCK_MODE_STARTUP
      : /foreground_followup/.test(scope) ? SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP : "";
    const operationModeHint = details.mode || details.syncMode || "";
    const recentSettledOperation = [...s1pSyncOperations.values()]
      .filter((item) =>
        !item?.active &&
        item?.releasedAt &&
        now - item.releasedAt < 5000 &&
        (!operationModeHint || item.mode === operationModeHint)
      )
      .sort((left, right) => (right.releasedAt || 0) - (left.releasedAt || 0))[0];
    const candidateOperation = scopedMode ? s1pSyncOperations.get(scopedMode)
      : /^(remote_fetch|remote_push|auto_sync)$/.test(scope)
        ? [...s1pSyncOperations.values()].find((item) => item.active) || recentSettledOperation : null;
    const operation = candidateOperation && (candidateOperation.active ||
      /complete|release|result/.test(normalizedPhase) && now - (candidateOperation.releasedAt || 0) < 5000)
      ? candidateOperation : null;
    s1pSetSyncDiagnosticStage(operation, normalizedPhase);
    if (operation?.active && ["success", "failure", "conflict"].includes(status)) operation.lastOutcome = status;
    const repeatable = /scheduled|rescheduled|waiting|retry|skipped/.test(normalizedPhase) || status === "skipped";
    const repeatKey = options.repeatKey || (repeatable
      ? `${scope}:${normalizedPhase}:${details.reason || ""}:${details.lockReason || ""}:${details.owner || ""}:${details.generation || ""}`
      : "");
    const structured = s1pRecordDiagnosticEvent(`sync.${normalizedPhase}`, {
      module: "sync", operationId: options.operationId || operation?.operationId || "",
      timestamp: now, status, reason: details.reason || "", level: options.level || "log", message: options.message || message,
      details: { scope, phase: normalizedPhase, ...details },
      repeatKey,
    });
    if (structured?.repeated) return structured.entry.message;
    const detailSummary = buildSyncTraceDetailsSummary(details);
    const summaryParts = [
      formatSyncTime(now),
      getSyncRuntimeContextSummary(),
      getSyncTraceScopeLabel(scope),
      getSyncTracePhaseLabel(normalizedPhase),
      status ? `状态=${getSyncTraceStatusLabel(status) || status}` : "",
      message,
      detailSummary,
    ].filter(Boolean);
    const summary = normalizeSyncDiagnosticText(summaryParts.join(" | "), 500);
    const current = getSyncDiagnostics();
    const nextEvents = [
      ...(Array.isArray(current.syncTraceEvents)
        ? current.syncTraceEvents
        : []),
      summary,
    ].slice(-SYNC_TRACE_EVENT_LIMIT);
    s1pPendingSyncTrace = {
      lastSyncTraceTimestamp: now,
      lastSyncTraceScope: scope,
      lastSyncTracePhase: normalizedPhase,
      lastSyncTraceStatus: status,
      lastSyncTraceSummary: summary,
      syncTraceEvents: nextEvents,
    };
    if (!s1pSyncTraceFlushTimer) {
      s1pSyncTraceFlushTimer = setTimeout(s1pFlushSyncTrace, 1000);
      s1pSyncTraceFlushTimer?.unref?.();
    }

    if (options.logToConsole === false) {
      return summary;
    }
    const level = ["debug", "log", "warn", "error"].includes(options.level)
      ? options.level
      : "log";
    const baseConsoleMessage =
      normalizeSyncDiagnosticText(options.consoleMessage, 500) ||
      `S1 Plus (SyncTrace): ${summary}`;
    const consoleMessage =
      options.consoleMessage
        ? `${baseConsoleMessage} [${getSyncRuntimeContextSummary()}]${
              detailSummary && options.omitDetailsInConsole !== true
                ? ` 详情：${detailSummary}`
                : ""
            }`
        : baseConsoleMessage;
    s1pDiagnosticConsoleWrite = true;
    try { console[level](s1pSanitizeLogValue(consoleMessage)); }
    finally { s1pDiagnosticConsoleWrite = false; }
    return summary;
  } catch (_) {
    getS1pLogLoss().collectionFailures += 1;
    return "";
  }
};

const recordCoreDataSnapshotResync = (
  keys = [],
  timestamp = Date.now()
) => {
  const normalizedKeys = (Array.isArray(keys) ? keys : [])
    .map((key) => normalizeSyncDiagnosticText(key, 80))
    .filter(Boolean)
    .slice(0, 12);
  if (normalizedKeys.length === 0) {
    return false;
  }
  const current = getSyncDiagnostics();
  saveSyncDiagnostics({
    ...current,
    lastCoreDataSnapshotResyncTimestamp: timestamp,
    lastCoreDataSnapshotResyncKeys: normalizedKeys,
  });
  return true;
};

const getConflictModalCooldownLock = () => {
  const lock = GM_getValue(SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_KEY, null);
  if (
    lock &&
    typeof lock === "object" &&
    lock.owner &&
    typeof lock.timestamp === "number"
  ) {
    return lock;
  }
  return null;
};

const isConflictModalCooldownLockValid = (lock, now = Date.now()) =>
  Boolean(
    lock &&
    typeof lock.timestamp === "number" &&
    now - lock.timestamp < SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_TTL_MS
  );

const acquireConflictModalCooldownLock = async () => {
  const now = Date.now();
  const currentLock = getConflictModalCooldownLock();
  const currentLockIsValid = isConflictModalCooldownLockValid(currentLock, now);

  if (
    currentLockIsValid &&
    currentLock.owner !== BACKGROUND_SYNC_OWNER_ID
  ) {
    return false;
  }

  GM_setValue(SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_KEY, {
    owner: BACKGROUND_SYNC_OWNER_ID,
    timestamp: now,
  });

  return verifySyncLockOwnership(() => {
    const verifiedLock = getConflictModalCooldownLock();
    return Boolean(
      verifiedLock &&
      verifiedLock.owner === BACKGROUND_SYNC_OWNER_ID &&
      isConflictModalCooldownLockValid(verifiedLock)
    );
  });
};

const releaseConflictModalCooldownLock = () => {
  const currentLock = getConflictModalCooldownLock();
  if (currentLock && currentLock.owner === BACKGROUND_SYNC_OWNER_ID) {
    GM_deleteValue(SYNC_CONFLICT_MODAL_COOLDOWN_LOCK_KEY);
  }
};

const shouldShowConflictModal = async (type = "generic") => {
  if (!(await acquireConflictModalCooldownLock())) {
    return false;
  }

  try {
    const normalizedType = String(type || "generic");
    const cooldownGroup =
      SYNC_CONFLICT_MODAL_COOLDOWN_GROUP_MAP[normalizedType] || normalizedType;
    const key = `s1p_last_conflict_modal_ts_${cooldownGroup}`;
    const now = Date.now();
    const lastShown = GM_getValue(key, 0);
    if (now - lastShown < SYNC_CONFLICT_MODAL_COOLDOWN_MS) {
      return false;
    }
    GM_setValue(key, now);
    return true;
  } finally {
    releaseConflictModalCooldownLock();
  }
};

const getAutoSyncCircuitState = () => {
  const openUntil = GM_getValue(AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY, 0);
  const now = Date.now();
  if (openUntil > now) {
    return { open: true, until: openUntil };
  }
  if (openUntil > 0) {
    GM_deleteValue(AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY);
    GM_setValue(AUTO_SYNC_FAILURE_COUNT_KEY, 0);
  }
  return { open: false, until: 0 };
};

const resetAutoSyncFailureState = () => {
  GM_setValue(AUTO_SYNC_FAILURE_COUNT_KEY, 0);
  GM_deleteValue(AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY);
  renderNavbarPersistentSyncAlert();
};

const normalizeAutoSyncIndicatorPhase = (
  phase,
  { allowRunning = true, allowPending = true } = {}
) => {
  switch (String(phase || "").trim()) {
    case AUTO_SYNC_INDICATOR_PHASE_IDLE:
      return AUTO_SYNC_INDICATOR_PHASE_IDLE;
    case AUTO_SYNC_INDICATOR_PHASE_PENDING:
      return allowPending ? AUTO_SYNC_INDICATOR_PHASE_PENDING : "";
    case AUTO_SYNC_INDICATOR_PHASE_RUNNING:
      return allowRunning ? AUTO_SYNC_INDICATOR_PHASE_RUNNING : "";
    case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
      return AUTO_SYNC_INDICATOR_PHASE_SUCCESS;
    case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
      return AUTO_SYNC_INDICATOR_PHASE_FAILURE;
    case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
      return AUTO_SYNC_INDICATOR_PHASE_CONFLICT;
    default:
      return "";
  }
};

const isAutoSyncIndicatorActivePhase = (phase) =>
  phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING ||
  phase === AUTO_SYNC_INDICATOR_PHASE_PENDING;

const isAutoSyncIndicatorResultPhase = (phase) =>
  phase === AUTO_SYNC_INDICATOR_PHASE_SUCCESS ||
  phase === AUTO_SYNC_INDICATOR_PHASE_FAILURE ||
  phase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT;

const normalizeAutoSyncIndicatorOperation = (operation) => {
  switch (String(operation || "").trim()) {
    case AUTO_SYNC_INDICATOR_OPERATION_SYNC:
    case AUTO_SYNC_INDICATOR_OPERATION_PUSH:
    case AUTO_SYNC_INDICATOR_OPERATION_PULL:
    case AUTO_SYNC_INDICATOR_OPERATION_PROBE:
      return String(operation || "").trim();
    default:
      return "";
  }
};

const resolveSyncTriggerSourceFromReasonText = (reason = "") => {
  const normalizedReason = String(reason || "").trim();
  if (!normalizedReason) {
    return "";
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE}`)
  ) {
    return SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_VISIBLE_POLL ||
    normalizedReason === "visible_poll_active" ||
    normalizedReason === "visible_poll_idle" ||
    normalizedReason.endsWith(":visible_poll_active") ||
    normalizedReason.endsWith(":visible_poll_idle") ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_VISIBLE_POLL}`)
  ) {
    return SYNC_TRIGGER_SOURCE_VISIBLE_POLL;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME ||
    normalizedReason === "visibility" ||
    normalizedReason === "visibilitychange" ||
    normalizedReason === "pageshow" ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME}`) ||
    normalizedReason.endsWith(":visibility") ||
    normalizedReason.endsWith(":visibilitychange") ||
    normalizedReason.endsWith(":pageshow")
  ) {
    return SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_PER_LOAD ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_PER_LOAD}`)
  ) {
    return SYNC_TRIGGER_SOURCE_PER_LOAD;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_DAILY_STARTUP ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_DAILY_STARTUP}`)
  ) {
    return SYNC_TRIGGER_SOURCE_DAILY_STARTUP;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH}`)
  ) {
    return SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH;
  }

  if (
    normalizedReason === SYNC_TRIGGER_SOURCE_MANUAL_SYNC ||
    normalizedReason.endsWith(`:${SYNC_TRIGGER_SOURCE_MANUAL_SYNC}`)
  ) {
    return SYNC_TRIGGER_SOURCE_MANUAL_SYNC;
  }

  return "";
};

const normalizeSyncTriggerSource = (source, options = {}) => {
  const normalizedSource = String(source || "").trim();
  if (!normalizedSource) {
    return resolveSyncTriggerSourceFromReasonText(options.reason);
  }

  switch (normalizedSource) {
    case SYNC_TRIGGER_SOURCE_DAILY_STARTUP:
    case SYNC_TRIGGER_SOURCE_PER_LOAD:
    case SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE:
    case SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME:
    case SYNC_TRIGGER_SOURCE_VISIBLE_POLL:
    case SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH:
    case SYNC_TRIGGER_SOURCE_MANUAL_SYNC:
      return normalizedSource;
    case LEGACY_AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND:
      return SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH;
    case LEGACY_AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_FOLLOWUP:
      return (
        resolveSyncTriggerSourceFromReasonText(options.reason) ||
        SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME
      );
    default:
      return (
        resolveSyncTriggerSourceFromReasonText(normalizedSource) ||
        resolveSyncTriggerSourceFromReasonText(options.reason)
      );
  }
};

const normalizeAutoSyncIndicatorSource = (source) => {
  return normalizeSyncTriggerSource(source);
};

const isStartupModeAutoSyncIndicatorSource = (source) => {
  switch (normalizeAutoSyncIndicatorSource(source)) {
    case AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP:
    case AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD:
    case AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE:
    case AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME:
    case AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL:
      return true;
    default:
      return false;
  }
};

const getDefaultAutoSyncIndicatorOperationForSource = (
  source,
  reason = ""
) => {
  const normalizedReason = normalizeAutoSyncIndicatorReason(reason);
  if (
    normalizedReason === "foreground_probe_in_flight" ||
    normalizedReason ===
      AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY ||
    normalizedReason === AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY
  ) {
    return AUTO_SYNC_INDICATOR_OPERATION_PROBE;
  }
  switch (normalizeAutoSyncIndicatorSource(source)) {
    case AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND:
      return AUTO_SYNC_INDICATOR_OPERATION_PUSH;
    case AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP:
    case AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD:
    case AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE:
    case AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME:
    case AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL:
      return AUTO_SYNC_INDICATOR_OPERATION_SYNC;
    default:
      return AUTO_SYNC_INDICATOR_OPERATION_SYNC;
  }
};

const normalizeAutoSyncExecutionMode = (mode) => {
  switch (String(mode || "").trim()) {
    case AUTO_SYNC_MODE_STARTUP:
    case AUTO_SYNC_MODE_BACKGROUND:
    case AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP:
      return String(mode || "").trim();
    default:
      return "";
  }
};

const resolveAutoSyncExecutionOptions = (
  modeOrIsStartupSync = false,
  syncLockMode = null,
  triggerSource = ""
) => {
  const resolveFreshSnapshotDefault = (syncMode) =>
    syncMode === AUTO_SYNC_MODE_BACKGROUND ||
    syncMode === AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP;
  if (typeof modeOrIsStartupSync === "string") {
    const syncMode =
      normalizeAutoSyncExecutionMode(modeOrIsStartupSync) ||
      AUTO_SYNC_MODE_BACKGROUND;
    return {
      syncMode,
      syncLockMode,
      triggerSource,
      useFreshLocalSnapshot: resolveFreshSnapshotDefault(syncMode),
    };
  }

  if (isObjectRecord(modeOrIsStartupSync)) {
    const syncMode =
      normalizeAutoSyncExecutionMode(modeOrIsStartupSync.mode) ||
      (modeOrIsStartupSync.isStartupSync === true
        ? AUTO_SYNC_MODE_STARTUP
        : AUTO_SYNC_MODE_BACKGROUND);
    return {
      syncMode,
      syncLockMode: modeOrIsStartupSync.syncLockMode || null,
      triggerSource: String(modeOrIsStartupSync.triggerSource || ""),
      useFreshLocalSnapshot:
        typeof modeOrIsStartupSync.useFreshLocalSnapshot === "boolean"
          ? modeOrIsStartupSync.useFreshLocalSnapshot
          : resolveFreshSnapshotDefault(syncMode),
    };
  }

  const syncMode =
    modeOrIsStartupSync === true
      ? AUTO_SYNC_MODE_STARTUP
      : AUTO_SYNC_MODE_BACKGROUND;
  return {
    syncMode,
    syncLockMode,
    triggerSource,
    useFreshLocalSnapshot: resolveFreshSnapshotDefault(syncMode),
  };
};

const normalizeAutoSyncIndicatorReason = (reason) => {
  const normalized = String(reason || "").trim();
  return normalized ? normalized.slice(0, 160) : "";
};

const normalizeManualSyncIntent = (rawValue = null) => {
  const value = sanitizeRecordObject(rawValue);
  const direction =
    value.direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH
      ? AUTO_SYNC_INDICATOR_OPERATION_PUSH
      : value.direction === AUTO_SYNC_INDICATOR_OPERATION_PULL
        ? AUTO_SYNC_INDICATOR_OPERATION_PULL
        : "";
  const phase =
    value.phase === MANUAL_SYNC_INTENT_PHASE_QUEUED
      ? MANUAL_SYNC_INTENT_PHASE_QUEUED
      : value.phase === MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION
        ? MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION
        : "";
  const createdAt = Number(value.createdAt) || 0;
  if (!direction || !phase || createdAt <= 0) {
    return null;
  }
  return {
    version: 1,
    direction,
    createdAt,
    phase,
  };
};

const cleanupLegacyManualSyncIntentState = () => {
  const keys = new Set([LEGACY_PENDING_MANUAL_SYNC_INTENT_KEY]);
  if (typeof GM_listValues === "function") {
    try {
      GM_listValues().forEach((key) => {
        const normalizedKey = String(key || "");
        if (
          normalizedKey === LEGACY_PENDING_MANUAL_SYNC_INTENT_KEY ||
          normalizedKey.startsWith(
            LEGACY_PENDING_MANUAL_SYNC_INTENT_RECORD_KEY_PREFIX
          )
        ) {
          keys.add(normalizedKey);
        }
      });
    } catch (_) {
      // The known legacy mirror is still cleaned below.
    }
  }
  let deletedCount = 0;
  keys.forEach((key) => {
    try {
      if (typeof GM_deleteValue === "function") {
        GM_deleteValue(key);
        deletedCount += 1;
      }
    } catch (_) {
      // Legacy cleanup is best effort and never touches active sync state.
    }
  });
  return deletedCount;
};

cleanupLegacyManualSyncIntentState();

const getPendingManualSyncIntentForDisplay = (now = Date.now()) => {
  const intent = defaultManualSyncIntentCoordinator?.readIntent?.() || null;
  if (
    !intent ||
    now - intent.createdAt > MANUAL_SYNC_INTENT_STALE_MS
  ) {
    return null;
  }
  return intent;
};

const normalizeAutoSyncIndicatorState = (rawValue = null) => {
  const raw =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? rawValue
      : {};
  const phase =
    normalizeAutoSyncIndicatorPhase(raw.phase, { allowRunning: true }) ||
    AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const timestamp = Number(raw.timestamp) || 0;
  const token = typeof raw.token === "string" ? raw.token : "";
  const source = normalizeAutoSyncIndicatorSource(raw.source);
  const reason = normalizeAutoSyncIndicatorReason(raw.reason);
  const operation = normalizeAutoSyncIndicatorOperation(raw.operation);
  const isActivePhase = isAutoSyncIndicatorActivePhase(phase);

  const fallbackResolvedPhase =
    isActivePhase
      ? AUTO_SYNC_INDICATOR_PHASE_IDLE
      : normalizeAutoSyncIndicatorPhase(phase, {
          allowRunning: false,
          allowPending: false,
        }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;

  const lastResolvedPhase =
    normalizeAutoSyncIndicatorPhase(raw.lastResolvedPhase, {
      allowRunning: false,
      allowPending: false,
    }) || fallbackResolvedPhase;
  const lastResolvedTimestamp =
    Number(raw.lastResolvedTimestamp) || (isActivePhase ? 0 : timestamp);
  const lastResolvedSource =
    normalizeAutoSyncIndicatorSource(raw.lastResolvedSource) ||
    (isActivePhase ? "" : source);
  const lastResolvedReason =
    normalizeAutoSyncIndicatorReason(raw.lastResolvedReason) ||
    (isActivePhase ? "" : reason);
  // [ARCH-INV-2] 结算方向是方向槽位的权威：拉取结果与推送待办必须能同时成立。
  const lastResolvedOperation =
    normalizeAutoSyncIndicatorOperation(raw.lastResolvedOperation) ||
    (isActivePhase ? "" : operation);

  return {
    phase,
    timestamp,
    token,
    source,
    reason,
    operation,
    lastResolvedPhase,
    lastResolvedTimestamp,
    lastResolvedSource,
    lastResolvedReason,
    lastResolvedOperation,
  };
};

// [ARCH-INV-5] 运行态是“本进程的事实”，不落 GM：
// - persisted 只保存已结算结果（success/failure/conflict）供跨标签页交接；
// - running 只存在于内存，页面 reload 后自然消失，不存在“旧页面遗留 running”；
// - 其他标签页要判断是否有同步在跑，只能依据同步锁，而不是持久化的显示状态。
let autoSyncIndicatorRuntimeRunningState = null;

const getPersistedAutoSyncIndicatorState = () =>
  normalizeAutoSyncIndicatorState(
    GM_getValue(AUTO_SYNC_INDICATOR_STATE_KEY, null)
  );

const getAutoSyncIndicatorState = () =>
  autoSyncIndicatorRuntimeRunningState ||
  getPersistedAutoSyncIndicatorState();

// 仅供测试模拟“运行已经过了一段时间”；生产不可用。
const backdateAutoSyncIndicatorRuntimeRunningForTest = (ageMs = 0) => {
  if (!IS_S1P_TEST_MODE || !autoSyncIndicatorRuntimeRunningState) {
    return false;
  }
  autoSyncIndicatorRuntimeRunningState = {
    ...autoSyncIndicatorRuntimeRunningState,
    timestamp:
      Date.now() - Math.max(0, Number(ageMs) || 0),
  };
  return true;
};

const hasEnabledAutoSyncIndicatorPath = (settingsSnapshot = {}) =>
  Boolean(
    settingsSnapshot.syncRemoteEnabled === true &&
    settingsSnapshot.syncShowAutoSyncIndicator !== false &&
    (settingsSnapshot.syncDailyFirstLoad === true ||
      settingsSnapshot.syncPerLoadCheckEnabled === true ||
      settingsSnapshot.syncCheckOnReturnToForeground === true ||
      settingsSnapshot.syncAutoEnabled === true)
  );

const getAutoSyncIndicatorSourceForActiveLock = (
  now = Date.now(),
  fallbackSource = ""
) => {
  const normalizedFallback = normalizeAutoSyncIndicatorSource(fallbackSource);
  const globalLock = getGlobalSyncLockValue();
  const resolveSourceForMode = (mode) => {
    switch (mode) {
      case SYNC_LOCK_MODE_BACKGROUND:
        return AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
      case SYNC_LOCK_MODE_MANUAL:
        return AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC;
      case SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP:
        return AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
      case SYNC_LOCK_MODE_STARTUP:
        return isStartupModeAutoSyncIndicatorSource(normalizedFallback)
          ? normalizedFallback
          : AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP;
      default:
        return normalizedFallback || AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
    }
  };

  if (isGlobalSyncLockValid(globalLock, now)) {
    return resolveSourceForMode(globalLock.mode);
  }
  if (isModeSyncLockValid(getBackgroundSyncLockValue(), BACKGROUND_SYNC_LOCK_TTL_MS, now)) {
    return AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
  }
  if (isModeSyncLockValid(getManualSyncLockValue(), MANUAL_SYNC_LOCK_TTL_MS, now)) {
    return AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC;
  }
  if (
    isModeSyncLockValid(
      getForegroundFollowUpSyncLockValue(),
      FOREGROUND_FOLLOWUP_SYNC_LOCK_TTL_MS,
      now
    )
  ) {
    return AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
  }
  if (isModeSyncLockValid(getStartupSyncLockValue(), STARTUP_SYNC_LOCK_TTL_MS, now)) {
    return normalizedFallback || AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP;
  }
  return normalizedFallback || AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
};

const isAutoSyncIndicatorLockFreshForDisplay = (
  lock,
  now = Date.now()
) => {
  const timestamp = Number(lock?.timestamp) || 0;
  return Boolean(
    timestamp > 0 &&
      now - timestamp <= AUTO_SYNC_INDICATOR_LOCK_DISPLAY_STALE_MS
  );
};

const getAutoSyncIndicatorActiveLockDisplayState = (
  now = Date.now(),
  fallbackSource = ""
) => {
  const globalLock = getGlobalSyncLockValue();
  if (
    isGlobalSyncLockValid(globalLock, now) &&
    isAutoSyncIndicatorLockFreshForDisplay(globalLock, now)
  ) {
    return {
      isActive: true,
      source: getAutoSyncIndicatorSourceForActiveLock(now, fallbackSource),
      timestamp: Number(globalLock.timestamp) || 0,
    };
  }
  const backgroundLock = getBackgroundSyncLockValue();
  if (
    isModeSyncLockValid(backgroundLock, BACKGROUND_SYNC_LOCK_TTL_MS, now) &&
    isAutoSyncIndicatorLockFreshForDisplay(backgroundLock, now)
  ) {
    return {
      isActive: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      timestamp: Number(backgroundLock.timestamp) || 0,
    };
  }
  const manualLock = getManualSyncLockValue();
  if (
    isModeSyncLockValid(manualLock, MANUAL_SYNC_LOCK_TTL_MS, now) &&
    isAutoSyncIndicatorLockFreshForDisplay(manualLock, now)
  ) {
    return {
      isActive: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
      timestamp: Number(manualLock.timestamp) || 0,
    };
  }
  const foregroundFollowUpLock = getForegroundFollowUpSyncLockValue();
  if (
    isModeSyncLockValid(
      foregroundFollowUpLock,
      FOREGROUND_FOLLOWUP_SYNC_LOCK_TTL_MS,
      now
    ) &&
    isAutoSyncIndicatorLockFreshForDisplay(foregroundFollowUpLock, now)
  ) {
    return {
      isActive: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
      timestamp: Number(foregroundFollowUpLock.timestamp) || 0,
    };
  }
  const startupLock = getStartupSyncLockValue();
  if (
    isModeSyncLockValid(startupLock, STARTUP_SYNC_LOCK_TTL_MS, now) &&
    isAutoSyncIndicatorLockFreshForDisplay(startupLock, now)
  ) {
    const fallback = normalizeAutoSyncIndicatorSource(fallbackSource);
    return {
      isActive: true,
      source: isStartupModeAutoSyncIndicatorSource(fallback)
        ? fallback
        : AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
      timestamp: Number(startupLock.timestamp) || 0,
    };
  }
  return { isActive: false, source: "" };
};

const clearForegroundProbeIndicatorDelayTimer = () => {
  if (foregroundProbeIndicatorDelayTimer) {
    clearTimeout(foregroundProbeIndicatorDelayTimer);
    foregroundProbeIndicatorDelayTimer = null;
  }
};

const clearForegroundProbeIndicatorReleaseTimer = () => {
  if (foregroundProbeIndicatorReleaseTimer) {
    clearTimeout(foregroundProbeIndicatorReleaseTimer);
    foregroundProbeIndicatorReleaseTimer = null;
  }
};

const resetForegroundProbeIndicatorDisplayState = () => {
  foregroundProbeIndicatorVisibleSince = 0;
  foregroundProbeIndicatorSource = "";
  foregroundProbeIndicatorReason = "";
};

const getForegroundProbeIndicatorDisplayState = (now = Date.now()) => {
  const visibleSince = Number(foregroundProbeIndicatorVisibleSince) || 0;
  if (!visibleSince) {
    return { isVisible: false, isHolding: false, remainingMs: 0 };
  }
  const elapsedMs = Math.max(0, now - visibleSince);
  const remainingMs = Math.max(
    0,
    AUTO_SYNC_INDICATOR_PROBE_MIN_VISIBLE_MS - elapsedMs
  );
  const isVisible = Boolean(foregroundProbeInFlightPromise || remainingMs > 0);
  if (!isVisible) {
    return { isVisible: false, isHolding: false, remainingMs: 0 };
  }
  return {
    isVisible: true,
    isHolding: remainingMs > 0,
    remainingMs,
    source:
      normalizeAutoSyncIndicatorSource(foregroundProbeIndicatorSource) ||
      AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
    reason:
      normalizeAutoSyncIndicatorReason(foregroundProbeIndicatorReason) ||
      "foreground_probe_in_flight",
  };
};

const scheduleForegroundProbeIndicatorDisplay = (source = "", reason = "") => {
  clearForegroundProbeIndicatorDelayTimer();
  clearForegroundProbeIndicatorReleaseTimer();
  resetForegroundProbeIndicatorDisplayState();
  foregroundProbeIndicatorSource =
    normalizeAutoSyncIndicatorSource(source) ||
    AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
  foregroundProbeIndicatorReason = "foreground_probe_in_flight";

  foregroundProbeIndicatorDelayTimer = setTimeout(() => {
    foregroundProbeIndicatorDelayTimer = null;
    if (
      !foregroundProbeInFlightPromise ||
      foregroundRemoteSyncCheckInFlightPromise ||
      hasAnyActiveSyncLock()
    ) {
      resetForegroundProbeIndicatorDisplayState();
      return;
    }
    foregroundProbeIndicatorVisibleSince = Date.now();
    refreshAutoSyncIndicatorRuntimeDisplay(
      reason || "foreground_probe_visible"
    );
  }, AUTO_SYNC_INDICATOR_PROBE_SHOW_DELAY_MS);
};

const settleForegroundProbeIndicatorDisplay = (
  reason = "foreground_probe_finished"
) => {
  clearForegroundProbeIndicatorDelayTimer();
  clearForegroundProbeIndicatorReleaseTimer();
  const hadVisibleProbe = Boolean(foregroundProbeIndicatorVisibleSince);
  const displayState = getForegroundProbeIndicatorDisplayState();
  if (!displayState.isVisible) {
    resetForegroundProbeIndicatorDisplayState();
    if (hadVisibleProbe) {
      refreshAutoSyncIndicatorRuntimeDisplay(reason);
    }
    return;
  }
  if (displayState.remainingMs > 0) {
    foregroundProbeIndicatorReleaseTimer = setTimeout(() => {
      foregroundProbeIndicatorReleaseTimer = null;
      resetForegroundProbeIndicatorDisplayState();
      refreshAutoSyncIndicatorRuntimeDisplay("foreground_probe_released");
    }, displayState.remainingMs + 20);
    refreshAutoSyncIndicatorRuntimeDisplay(reason);
    return;
  }
  resetForegroundProbeIndicatorDisplayState();
  refreshAutoSyncIndicatorRuntimeDisplay(reason);
};

const isAutoSyncIndicatorPendingTimestampFresh = (
  timestamp,
  now = Date.now()
) => {
  const normalizedTimestamp = Number(timestamp) || 0;
  return Boolean(
    normalizedTimestamp > 0 &&
      now - normalizedTimestamp < AUTO_SYNC_INDICATOR_PENDING_STALE_MS
  );
};

const getAutoSyncRuntimePendingDisplayState = (now = Date.now()) => {
  const manualIntent = getPendingManualSyncIntentForDisplay(now);
  if (manualIntent) {
    return {
      hasPending: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
      reason:
        manualIntent.phase === MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION
          ? "manual_override_awaiting_confirmation"
        : "manual_override_waiting_execution",
      operation: manualIntent.direction,
      sources: {},
      isManualOverride: true,
    };
  }
  const foregroundRetryRemainingMs =
    typeof getForegroundRemoteSyncRetryRemainingMs === "function"
      ? getForegroundRemoteSyncRetryRemainingMs(now)
      : 0;
  const foregroundRetryPendingState =
    foregroundRetryRemainingMs > 0
      ? {
          hasPending: true,
          source:
            normalizeSyncTriggerSource(foregroundRemoteSyncRetryReason) ||
            AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
          reason:
            foregroundRemoteSyncRetryIndicatorReason ||
            "foreground_followup_retry",
          operation: foregroundRemoteSyncRetryIndicatorOperation,
          sources: {},
        }
      : null;
  if (
    foregroundRetryPendingState?.operation ===
    AUTO_SYNC_INDICATOR_OPERATION_PULL
  ) {
    return foregroundRetryPendingState;
  }
  const foregroundPending =
    typeof getPendingForegroundRemoteSyncRequest === "function"
      ? getPendingForegroundRemoteSyncRequest()
      : null;
  const sharedState =
    typeof getBackgroundSyncDebounceState === "function"
      ? getBackgroundSyncDebounceState()
      : null;
  const pendingRequestForNeed =
    typeof getPendingAutoSyncRequest === "function"
      ? getPendingAutoSyncRequest()
      : GM_getValue(PENDING_AUTO_SYNC_KEY, null);
  // [ARCH-INV-1] 待推送 = 这次差异已被登记为待同步事件（调度事实）∧ 内容确实
  // 异于基线（唯一真相）。
  // - 内容等于基线 → 无论水印/调度状态多新鲜都不显示（消除陈旧的假 pending）；
  // - 内容不同但从未登记同步（受抑制的内部写入）→ 不显示，保持旧行为；
  // - 两者都成立 → 必须显示，不受共享调度所有权/水印新鲜度影响。
  // 业务指纹比较可能较重，只在存在已登记同步事件时才计算。
  const hasRegisteredSyncEvent = Boolean(
    backgroundSyncRetryTimeout ||
      hasPendingBackgroundSync ||
      (pendingRequestForNeed && typeof pendingRequestForNeed === "object") ||
      sharedState
  );
  const resolveForegroundPendingState = () => {
    if (foregroundRetryPendingState) {
      return foregroundRetryPendingState;
    }
    if (
      foregroundPending &&
      !isTerminalForegroundRemoteSyncSoftBlock(foregroundPending)
    ) {
      return {
        hasPending: true,
        source: AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
        reason: "foreground_remote_update_pending",
        operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
        sources: {},
      };
    }
    return null;
  };
  // [ARCH-INV-1] 显示层的内容判定同样是三值，而不是“指纹不可用就退回时间戳推断内容”：
  //   true  = 内容确实异于基线 → 显示待推送（精确指纹优先，其次内容代数）
  //   false = 内容等于基线     → 本地推送方向不成立
  //   null  = 内容事实不可得   → 只保留“已登记同步事件”的存活兜底（迁移期，见 LEGACY_FALLBACK）
  const resolveContentDirtyForDisplay = () => {
    const syncNeed =
      typeof deriveSyncNeed === "function" ? deriveSyncNeed({ now }) : null;
    if (syncNeed && syncNeed.available === true) {
      return {
        dirty: syncNeed.push.needed === true,
        reason: syncNeed.push.reason || "local_content_changed",
        sources: syncNeed.push.sources,
        authority: "fingerprint",
      };
    }
    const generationDirtyState = isLocalContentDirtySinceBaseline();
    if (generationDirtyState.known === true) {
      return {
        dirty: generationDirtyState.dirty === true,
        reason: generationDirtyState.reason,
        sources: buildAutoSyncIndicatorSingleSourceMap("general"),
        authority: "generation",
      };
    }
    return { dirty: null, reason: "content_truth_unavailable", sources: {}, authority: "unknown" };
  };
  if (hasRegisteredSyncEvent) {
    const contentDirtyState = resolveContentDirtyForDisplay();
    if (contentDirtyState.dirty === true) {
      return {
        hasPending: true,
        source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        reason: contentDirtyState.reason || "local_content_changed",
        sources: contentDirtyState.sources,
      };
    }
    if (contentDirtyState.dirty === false) {
      // 内容已回到基线：本地推送方向不成立，但前台/云端方向的待处理事实仍然保留。
      return (
        resolveForegroundPendingState() || {
          hasPending: false,
          source: "",
          reason: "",
          sources: {},
        }
      );
    }
  }
  if (
    sharedState &&
    isAutoSyncIndicatorPendingTimestampFresh(
      Number(sharedState.maxWaitUntil) || Number(sharedState.dueAt) || 0,
      now
    )
  ) {
    return {
      hasPending: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason: sharedState.reason || "shared_background_debounce",
      sources: sharedState.sources,
    };
  }

  if (backgroundSyncRetryTimeout || hasPendingBackgroundSync) {
    return {
      hasPending: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason: backgroundSyncRetryTimeout ? "background_retry" : "background_queue",
      sources: buildAutoSyncIndicatorSingleSourceMap("general"),
    };
  }

  const pending =
    typeof getPendingAutoSyncRequest === "function"
      ? getPendingAutoSyncRequest()
      : GM_getValue(PENDING_AUTO_SYNC_KEY, null);
  if (
    pending &&
    typeof pending === "object" &&
    isAutoSyncIndicatorPendingTimestampFresh(
      pending.lastDirtyAt ||
        pending.createdAt ||
        pending.maxLastModified ||
        pending.lastModified,
      now
    )
  ) {
    return {
      hasPending: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason:
        normalizePendingAutoSyncSource(pending.source) || "pending_auto_sync",
      sources: buildAutoSyncIndicatorSingleSourceMap(
        normalizePendingAutoSyncSource(pending.source) || "general"
      ),
    };
  }

  if (foregroundRetryPendingState) {
    return foregroundRetryPendingState;
  }

  if (foregroundPending && !isTerminalForegroundRemoteSyncSoftBlock(foregroundPending)) {
    return {
      hasPending: true,
      source: AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
      reason: "foreground_remote_update_pending",
      operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
      sources: {},
    };
  }

  return { hasPending: false, source: "", reason: "", sources: {} };
};

const getAutoSyncRuntimeRunningDisplayState = (
  now = Date.now(),
  stateInput = null,
  options = {}
) => {
  const state = stateInput
    ? normalizeAutoSyncIndicatorState(stateInput)
    : getAutoSyncIndicatorState();
  const probeDisplayState = getForegroundProbeIndicatorDisplayState(now);
  if (probeDisplayState.isHolding) {
    return {
      isRunning: true,
      source: probeDisplayState.source,
      reason: probeDisplayState.reason,
      operation: AUTO_SYNC_INDICATOR_OPERATION_PROBE,
    };
  }
  const activeLockDisplayState = getAutoSyncIndicatorActiveLockDisplayState(
    now,
    state.source
  );
  const stateIsResolved = !isAutoSyncIndicatorActivePhase(state.phase);
  const lastStateIsResolved = !isAutoSyncIndicatorActivePhase(
    state.lastResolvedPhase
  );
  const resolvedIndicatorTimestamp = Math.max(
    stateIsResolved ? Number(state.timestamp) || 0 : 0,
    lastStateIsResolved ? Number(state.lastResolvedTimestamp) || 0 : 0
  );
  const activeLockIsOlderThanResolvedIndicator =
    resolvedIndicatorTimestamp >
    (Number(activeLockDisplayState.timestamp) || 0);
  if (
    activeLockDisplayState.isActive &&
    !activeLockIsOlderThanResolvedIndicator
  ) {
    const activeLockSource = activeLockDisplayState.source;
    if (
      options.suppressForeignBackgroundLockWhenPending === true &&
      activeLockSource === AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND &&
      !isSyncLockOwned(SYNC_LOCK_MODE_BACKGROUND, now)
    ) {
      return { isRunning: false, source: "", reason: "" };
    }
    const stateSource = normalizeAutoSyncIndicatorSource(state.source);
    const activeLockOperation =
      (
        stateSource && stateSource === activeLockSource
          ? normalizeAutoSyncIndicatorOperation(state.operation)
          : ""
      ) ||
      (isStartupModeAutoSyncIndicatorSource(activeLockSource)
        ? AUTO_SYNC_INDICATOR_OPERATION_SYNC
        : "");
    return {
      isRunning: true,
      source: activeLockSource,
      reason: state.reason || "sync_lock_active",
      operation: activeLockOperation,
    };
  }
  if (foregroundRemoteSyncCheckInFlightPromise) {
    return {
      isRunning: true,
      source:
        (
          isStartupModeAutoSyncIndicatorSource(state.source)
            ? normalizeAutoSyncIndicatorSource(state.source)
            : ""
        ) || AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
      reason: "foreground_followup_in_flight",
      operation:
        normalizeAutoSyncIndicatorOperation(state.operation) ||
        AUTO_SYNC_INDICATOR_OPERATION_SYNC,
    };
  }
  if (probeDisplayState.isVisible && foregroundProbeInFlightPromise) {
    return {
      isRunning: true,
      source: probeDisplayState.source,
      reason: probeDisplayState.reason,
      operation: AUTO_SYNC_INDICATOR_OPERATION_PROBE,
    };
  }
  return { isRunning: false, source: "", reason: "" };
};

const hasActivePendingAutoSyncRequest = () => {
  return getAutoSyncRuntimePendingDisplayState().hasPending === true;
};

const getAutoSyncIndicatorResolvedTtlMs = (phase, options = {}) => {
  if (options.ttlProfile === "title") {
    switch (phase) {
      case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
        return TITLE_SYNC_STATUS_SUCCESS_TTL_MS;
      case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
        return TITLE_SYNC_STATUS_FAILURE_TTL_MS;
      case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
        return TITLE_SYNC_STATUS_CONFLICT_TTL_MS;
      default:
        return 0;
    }
  }
  switch (phase) {
    case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
      return AUTO_SYNC_INDICATOR_SUCCESS_TTL_MS;
    case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
      return AUTO_SYNC_INDICATOR_FAILURE_TTL_MS;
    case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
      return AUTO_SYNC_INDICATOR_CONFLICT_TTL_MS;
    default:
      return 0;
  }
};

let autoSyncIndicatorWriteInFlightCount = 0;
let autoSyncIndicatorDisplayPhaseCache = null;
let autoSyncIndicatorDeferredResolveTimer = null;
let autoSyncIndicatorDeferredResolveToken = "";
let autoSyncIndicatorDeferredResolveDueAt = 0;

const invalidateAutoSyncIndicatorDisplayPhaseCache = () => {
  autoSyncIndicatorDisplayPhaseCache = null;
};

const normalizeAutoSyncIndicatorLocalChangeSources = (value = null) => {
  const raw = sanitizeRecordObject(value);
  const normalizedSources = {};
  Object.keys(raw).forEach((key) => {
    const normalizedKey =
      normalizeSyncDiagnosticText(key, 80) || "general";
    const count = Math.max(0, Math.floor(Number(raw[key]) || 0));
    if (count > 0) {
      normalizedSources[normalizedKey] =
        (normalizedSources[normalizedKey] || 0) + count;
    }
  });
  return normalizedSources;
};

const buildAutoSyncIndicatorSingleSourceMap = (source = "") => {
  const normalizedSource =
    normalizeSyncDiagnosticText(source, 80) || "general";
  return normalizedSource ? { [normalizedSource]: 1 } : {};
};

const normalizeAutoSyncIndicatorDisplaySessionThreadIds = (value = []) => {
  const items = Array.isArray(value) ? value : [value];
  const seen = new Set();
  const threadIds = [];
  items.forEach((item) => {
    const threadId =
      normalizeNumericId(item) || normalizeSyncDiagnosticText(item, 40);
    if (!threadId || seen.has(threadId)) {
      return;
    }
    seen.add(threadId);
    threadIds.push(threadId);
  });
  return threadIds.slice(0, BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT);
};

const clearLastAutoSyncIndicatorDisplaySession = () => {
  if (!lastAutoSyncIndicatorDisplaySession) {
    autoSyncIndicatorDisplaySessionHiddenAt = 0;
    return null;
  }
  lastAutoSyncIndicatorDisplaySession = null;
  autoSyncIndicatorDisplaySessionHiddenAt = 0;
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  return null;
};

const normalizeAutoSyncIndicatorDisplaySession = (
  session = null,
  now = Date.now()
) => {
  if (!session || typeof session !== "object" || Array.isArray(session)) {
    return null;
  }
  const direction =
    normalizeAutoSyncIndicatorOperation(session.direction) ||
    getAutoSyncIndicatorOperationFromSyncAction(session.action);
  if (
    direction !== AUTO_SYNC_INDICATOR_OPERATION_PUSH &&
    direction !== AUTO_SYNC_INDICATOR_OPERATION_PULL
  ) {
    return null;
  }
  const completedAt =
    normalizeRemoteProbeTimestamp(session.completedAt) ||
    normalizeRemoteProbeTimestamp(session.createdAt) ||
    now;
  if (now - completedAt > AUTO_SYNC_INDICATOR_DISPLAY_SESSION_MERGE_WINDOW_MS) {
    return null;
  }
  const source =
    normalizeAutoSyncIndicatorSource(session.source) ||
    (direction === AUTO_SYNC_INDICATOR_OPERATION_PULL
      ? AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME
      : AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND);
  const kind =
    direction === AUTO_SYNC_INDICATOR_OPERATION_PULL
      ? "remote_pull_session"
      : "local_push_session";
  return {
    kind,
    direction,
    source,
    reason:
      normalizeAutoSyncIndicatorReason(session.reason) ||
      normalizeRemoteProbeText(session.action, 120) ||
      "",
    threadIds: normalizeAutoSyncIndicatorDisplaySessionThreadIds(
      session.threadIds || session.threadId
    ),
    startedAt:
      normalizeRemoteProbeTimestamp(session.startedAt) || completedAt,
    completedAt,
    remoteUpdatedAt: normalizeRemoteProbeUpdatedAt(session.remoteUpdatedAt),
    contentHash: normalizeRemoteProbeText(session.contentHash, 120) || "",
    sameSessionWrite: session.sameSessionWrite !== false,
    settlingStartedAt:
      normalizeRemoteProbeTimestamp(session.settlingStartedAt) || 0,
  };
};

const getLastAutoSyncIndicatorDisplaySession = (now = Date.now()) => {
  const visibilityState =
    typeof document !== "undefined"
      ? document.visibilityState || "visible"
      : "visible";
  if (visibilityState === "hidden") {
    if (!autoSyncIndicatorDisplaySessionHiddenAt) {
      autoSyncIndicatorDisplaySessionHiddenAt = now;
    }
    return normalizeAutoSyncIndicatorDisplaySession(
      lastAutoSyncIndicatorDisplaySession,
      now
    );
  }
  if (
    autoSyncIndicatorDisplaySessionHiddenAt > 0 &&
    now - autoSyncIndicatorDisplaySessionHiddenAt >
      AUTO_SYNC_INDICATOR_DISPLAY_SESSION_HIDDEN_STALE_MS
  ) {
    return clearLastAutoSyncIndicatorDisplaySession();
  }
  autoSyncIndicatorDisplaySessionHiddenAt = 0;
  const normalized = normalizeAutoSyncIndicatorDisplaySession(
    lastAutoSyncIndicatorDisplaySession,
    now
  );
  if (!normalized) {
    return clearLastAutoSyncIndicatorDisplaySession();
  }
  lastAutoSyncIndicatorDisplaySession = normalized;
  return { ...normalized };
};

const setLastAutoSyncIndicatorDisplaySession = (session = null) => {
  const normalized = normalizeAutoSyncIndicatorDisplaySession(session);
  if (!normalized) {
    return clearLastAutoSyncIndicatorDisplaySession();
  }
  lastAutoSyncIndicatorDisplaySession = normalized;
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  return { ...normalized };
};

const rememberAutoSyncIndicatorDisplaySessionFromRemoteWrite = (
  write = null
) => {
  const normalizedWrite = normalizeLocalSessionRemoteWrite(write);
  if (!isPushLikeSyncAction(normalizedWrite.action)) {
    return null;
  }
  const normalizedSyncMode = normalizeSyncDiagnosticText(
    normalizedWrite.syncMode,
    40
  );
  if (
    normalizedSyncMode === SYNC_TRIGGER_SOURCE_MANUAL_SYNC ||
    normalizedSyncMode === "manual" ||
    normalizeRemoteProbeText(normalizedWrite.action, 80).startsWith("manual_")
  ) {
    return clearLastAutoSyncIndicatorDisplaySession();
  }
  return setLastAutoSyncIndicatorDisplaySession({
    kind: "local_push_session",
    direction: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
    reason: normalizedWrite.action || "local_push",
    threadId: normalizedWrite.threadId,
    startedAt: normalizedWrite.createdAt,
    completedAt: normalizedWrite.createdAt,
    remoteUpdatedAt: normalizedWrite.remoteUpdatedAt,
    contentHash: normalizedWrite.contentHash,
    sameSessionWrite: true,
  });
};

const hasAutoSyncIndicatorLocalPendingSource = (pendingState = null) =>
  Boolean(
    pendingState &&
      pendingState.hasPending === true &&
      normalizeAutoSyncIndicatorSource(pendingState.source) ===
        AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND
  );

const markAutoSyncIndicatorDisplaySessionSettlingStarted = (
  session,
  now = Date.now()
) => {
  if (!session || session.sameSessionWrite !== true) {
    return 0;
  }
  const settlingStartedAt =
    Number(session.settlingStartedAt) > 0
      ? Number(session.settlingStartedAt)
      : now;
  lastAutoSyncIndicatorDisplaySession = {
    ...session,
    settlingStartedAt,
  };
  return settlingStartedAt;
};

const canInheritAutoSyncIndicatorPushSettling = (
  session = null,
  now = Date.now()
) =>
  Boolean(
    session &&
      session.direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH &&
      session.sameSessionWrite === true &&
      now - (Number(session.completedAt) || 0) <=
        AUTO_SYNC_INDICATOR_DISPLAY_SESSION_MERGE_WINDOW_MS
  );

const shouldShowAutoSyncIndicatorSettling = (
  session = null,
  now = Date.now(),
  options = {}
) => {
  if (!canInheritAutoSyncIndicatorPushSettling(session, now)) {
    return false;
  }
  const settlingStartedAt =
    options.startFromNow === true
      ? markAutoSyncIndicatorDisplaySessionSettlingStarted(session, now)
      : Number(session.completedAt) || now;
  return (
    now - settlingStartedAt <=
    AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MAX_MS
  );
};

const applyAutoSyncIndicatorDisplaySession = (
  resolvedState,
  {
    now = Date.now(),
    pendingState = null,
    runningState = null,
    canShowPending = false,
  } = {}
) => {
  const phase =
    normalizeAutoSyncIndicatorPhase(resolvedState?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const source = normalizeAutoSyncIndicatorSource(
    resolvedState?.displaySource || resolvedState?.source
  );
  const reason = normalizeAutoSyncIndicatorReason(
    resolvedState?.displayReason || resolvedState?.reason
  );
  const operation = resolveAutoSyncIndicatorDisplayOperation(resolvedState);
  const pendingSources = normalizeAutoSyncIndicatorLocalChangeSources(
    pendingState?.sources
  );
  const withSession = (
    nextState,
    {
      kind = "",
      direction = "",
      substate = "",
      sources = pendingSources,
      session = null,
    } = {}
  ) => ({
    ...nextState,
    displaySessionKind: kind,
    displayDominantDirection: direction,
    displaySubstate: substate,
    displayPendingSources: normalizeAutoSyncIndicatorLocalChangeSources(
      sources
    ),
    displaySessionStartedAt: Number(session?.startedAt) || 0,
    displaySessionCompletedAt: Number(session?.completedAt) || 0,
    displaySessionSettlingStartedAt: Number(session?.settlingStartedAt) || 0,
    displaySessionRemoteUpdatedAt: session?.remoteUpdatedAt || "",
  });

  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_FAILURE ||
    phase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT ||
    source === AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC
  ) {
    clearLastAutoSyncIndicatorDisplaySession();
    return withSession(resolvedState, {
      kind:
        source === AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC
          ? "manual_session"
          : "blocked_session",
      direction:
        phase === AUTO_SYNC_INDICATOR_PHASE_FAILURE ||
        phase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT
          ? "blocked"
          : operation || AUTO_SYNC_INDICATOR_OPERATION_SYNC,
      substate:
          phase === AUTO_SYNC_INDICATOR_PHASE_FAILURE ||
          phase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT
          ? "blocked"
          : phase === AUTO_SYNC_INDICATOR_PHASE_PENDING
            ? "pending"
            : "running",
    });
  }

  if (operation === AUTO_SYNC_INDICATOR_OPERATION_PULL) {
    clearLastAutoSyncIndicatorDisplaySession();
    return withSession(resolvedState, {
      kind: "remote_pull_session",
      direction: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      substate:
        phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING ? "running" : "pending",
    });
  }

  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
    operation === AUTO_SYNC_INDICATOR_OPERATION_PUSH
  ) {
    return withSession(resolvedState, {
      kind: "local_push_session",
      direction: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      substate: "running",
    });
  }

  const hasLocalPending =
    canShowPending && hasAutoSyncIndicatorLocalPendingSource(pendingState);
  if (hasLocalPending) {
    return withSession(
      {
        ...resolvedState,
        displayPhase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        displaySource: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        displayReason:
          normalizeAutoSyncIndicatorReason(pendingState.reason) ||
          reason ||
          "local_pending_push",
        displayOperation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      },
      {
        kind: "local_push_session",
        direction: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
        substate: "pending",
      }
    );
  }

  const lastSession = getLastAutoSyncIndicatorDisplaySession(now);
  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_PENDING &&
    reason ===
      AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY &&
    shouldShowAutoSyncIndicatorSettling(lastSession, now, {
      startFromNow: true,
    })
  ) {
    const settlingSession =
      getLastAutoSyncIndicatorDisplaySession(now) || lastSession;
    return withSession(
      {
        ...resolvedState,
        displayPhase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        displaySource:
          settlingSession.source || AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        displayReason: "push_settling_verification",
        displayOperation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      },
      {
        kind: "local_push_session",
        direction: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
        substate: "settling",
        session: settlingSession,
      }
    );
  }

  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_IDLE &&
    shouldShowAutoSyncIndicatorSettling(lastSession, now) &&
    now - (Number(lastSession?.completedAt) || 0) <
      AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MIN_MS
  ) {
    return withSession(
      {
        ...resolvedState,
        displayPhase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        displaySource:
          lastSession.source || AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        displayReason: "push_settling",
        displayOperation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      },
      {
        kind: "local_push_session",
        direction: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
        substate: "settling",
        session: lastSession,
      }
    );
  }

  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
    operation === AUTO_SYNC_INDICATOR_OPERATION_PROBE
  ) {
    return withSession(resolvedState, {
      kind: "cloud_probe_session",
      direction: AUTO_SYNC_INDICATOR_OPERATION_PROBE,
      substate: "running",
    });
  }

  if (
    reason === AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY ||
    runningState?.operation === AUTO_SYNC_INDICATOR_OPERATION_PROBE
  ) {
    return withSession(resolvedState, {
      kind: "cloud_probe_session",
      direction:
        operation === AUTO_SYNC_INDICATOR_OPERATION_PROBE
          ? AUTO_SYNC_INDICATOR_OPERATION_PROBE
          : AUTO_SYNC_INDICATOR_OPERATION_SYNC,
      substate:
        phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING ? "running" : "pending",
    });
  }

  if (phase === AUTO_SYNC_INDICATOR_PHASE_SUCCESS) {
    const storedOperation =
      normalizeAutoSyncIndicatorOperation(resolvedState.operation);
    if (
      storedOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
      storedOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL
    ) {
      return withSession(resolvedState, {
        kind:
          storedOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH
            ? "local_push_session"
            : "remote_pull_session",
        direction: storedOperation,
        substate: "done",
      });
    }
    const lastSession = getLastAutoSyncIndicatorDisplaySession(now);
    if (lastSession) {
      return withSession(resolvedState, {
        kind: lastSession.kind,
        direction: lastSession.direction,
        substate: "done",
      });
    }
  }

  return withSession(resolvedState, {
    kind: "",
    direction: isAutoSyncIndicatorActivePhase(phase)
      ? operation || AUTO_SYNC_INDICATOR_OPERATION_SYNC
      : "",
    substate: phase,
  });
};

// Equal-updated-at verification is a conservative safety retry. Keep the retry,
// but avoid exposing it as a separate navbar pending state.
const shouldSuppressAutoSyncIndicatorEqualVerificationDisplay = (
  displayState = null
) => {
  const phase =
    normalizeAutoSyncIndicatorPhase(displayState?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const reason = normalizeAutoSyncIndicatorReason(
    displayState?.displayReason || displayState?.reason
  );
  if (
    phase !== AUTO_SYNC_INDICATOR_PHASE_PENDING ||
    reason !== AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY
  ) {
    return false;
  }
  return !(
    displayState?.displaySessionKind === "local_push_session" &&
    displayState?.displaySubstate === "settling"
  );
};

const shouldSuppressAutoSyncIndicatorProbeDisplayForTitle = (
  displayState = null,
  { ttlProfile = "" } = {}
) => {
  if (ttlProfile !== "title") {
    return false;
  }
  const phase =
    normalizeAutoSyncIndicatorPhase(displayState?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const operation =
    normalizeAutoSyncIndicatorOperation(displayState?.displayOperation) ||
    normalizeAutoSyncIndicatorOperation(
      displayState?.displayDominantDirection
    ) ||
    normalizeAutoSyncIndicatorOperation(displayState?.operation);
  return Boolean(
    phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
      operation === AUTO_SYNC_INDICATOR_OPERATION_PROBE &&
      displayState?.displaySessionKind === "cloud_probe_session"
  );
};

const getAutoSyncIndicatorLiveRunnerOwnerIdForTitle = (now = Date.now()) =>
  isSyncLockOwned(SYNC_LOCK_MODE_BACKGROUND, now) ? BACKGROUND_SYNC_OWNER_ID : "";

const shouldSuppressAutoSyncIndicatorRunningForTitle = (
  displayState = null,
  { ttlProfile = "", now = Date.now() } = {}
) => {
  if (ttlProfile !== "title") {
    return false;
  }
  const phase =
    normalizeAutoSyncIndicatorPhase(displayState?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  if (phase !== AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
    return false;
  }
  return !getAutoSyncIndicatorLiveRunnerOwnerIdForTitle(now);
};

const buildSilentAutoSyncIndicatorIdleDisplayState = (displayState = {}) => ({
  ...displayState,
  displayPhase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
  displaySource: "",
  displayReason: "",
  displayOperation: "",
  displaySessionKind: "",
  displayDominantDirection: "",
  displaySubstate: AUTO_SYNC_INDICATOR_PHASE_IDLE,
  displayPendingSources: {},
  displaySessionStartedAt: 0,
  displaySessionCompletedAt: 0,
  displaySessionSettlingStartedAt: 0,
  displaySessionRemoteUpdatedAt: "",
  displayLiveRunnerOwnerId: "",
});

const clearAutoSyncIndicatorDeferredResolve = () => {
  if (autoSyncIndicatorDeferredResolveTimer) {
    clearTimeout(autoSyncIndicatorDeferredResolveTimer);
    autoSyncIndicatorDeferredResolveTimer = null;
  }
  autoSyncIndicatorDeferredResolveToken = "";
  autoSyncIndicatorDeferredResolveDueAt = 0;
};

const getAutoSyncIndicatorMinimumRunningDelayMs = (stateInput = null) => {
  const state = normalizeAutoSyncIndicatorState(stateInput);
  if (state.phase !== AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
    return 0;
  }
  const startedAt = Number(state.timestamp) || 0;
  if (!startedAt) {
    return 0;
  }
  const elapsedMs = Date.now() - startedAt;
  return Math.max(
    0,
    AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS - elapsedMs
  );
};

const shouldDeferAutoSyncIndicatorResolvedPhase = (
  current,
  requestedPhase,
  options = {}
) =>
  options.skipMinVisibleDelay !== true &&
  isAutoSyncIndicatorResultPhase(requestedPhase) &&
  getAutoSyncIndicatorMinimumRunningDelayMs(current) > 0;

const scheduleAutoSyncIndicatorDeferredResolve = ({
  token = "",
  phase = "",
  source = "",
  reason = "",
  operation = "",
  delayMs = 0,
} = {}) => {
  clearAutoSyncIndicatorDeferredResolve();
  const normalizedPhase = normalizeAutoSyncIndicatorPhase(phase, {
    allowRunning: false,
    allowPending: false,
  });
  if (!normalizedPhase) {
    return false;
  }
  const normalizedDelayMs =
    Math.max(0, Math.floor(Number(delayMs) || 0)) + 20;
  autoSyncIndicatorDeferredResolveToken = String(token || "");
  autoSyncIndicatorDeferredResolveDueAt = Date.now() + normalizedDelayMs;
  autoSyncIndicatorDeferredResolveTimer = setTimeout(() => {
    autoSyncIndicatorDeferredResolveTimer = null;
    autoSyncIndicatorDeferredResolveDueAt = 0;
    const expectedToken = autoSyncIndicatorDeferredResolveToken;
    autoSyncIndicatorDeferredResolveToken = "";
    const current = getAutoSyncIndicatorState();
    if (expectedToken && current.token !== expectedToken) {
      return;
    }
    setAutoSyncIndicatorResolvedPhase(normalizedPhase, {
      source,
      reason,
      operation,
      skipMinVisibleDelay: true,
    });
  }, normalizedDelayMs);
  return true;
};

const getAutoSyncIndicatorDeferredResolveRemainingMs = (now = Date.now()) => {
  if (!autoSyncIndicatorDeferredResolveTimer) {
    return 0;
  }
  return Math.max(0, autoSyncIndicatorDeferredResolveDueAt - now);
};

const persistAutoSyncIndicatorState = (nextState) => {
  const normalized = normalizeAutoSyncIndicatorState(nextState);
  // [ARCH-INV-5] 运行时守卫：运行态绝不落盘。
  // 这条不变量此前只有静态文本检查，`phase:"running"` 之类的写法可以绕过；
  // 现在由唯一写入点直接拒绝，任何调用方都无法把 RUNNING 持久化。
  if (normalized.phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
    console.warn(
      "S1 Plus (Sync): 已阻止把运行态写入持久化指示器状态（运行态必须留在内存）。"
    );
    return autoSyncIndicatorRuntimeRunningState || normalized;
  }
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  autoSyncIndicatorWriteInFlightCount += 1;
  try {
    GM_setValue(AUTO_SYNC_INDICATOR_STATE_KEY, normalized);
  } finally {
    autoSyncIndicatorWriteInFlightCount = Math.max(
      0,
      autoSyncIndicatorWriteInFlightCount - 1
    );
  }
  renderNavbarAutoSyncIndicator(normalized);
  notifyTitleSyncStatusUnifiedStateChanged("auto_sync_indicator_state");
  return normalized;
};

const buildAutoSyncIndicatorLastResolvedSnapshot = (stateInput = null) => {
  const current = stateInput
    ? normalizeAutoSyncIndicatorState(stateInput)
    : getAutoSyncIndicatorState();
  const currentResolvedPhase = normalizeAutoSyncIndicatorPhase(current.phase, {
    allowRunning: false,
    allowPending: false,
  });
  const isActivePhase = isAutoSyncIndicatorActivePhase(current.phase);

  return {
    lastResolvedPhase: isActivePhase
      ? current.lastResolvedPhase || AUTO_SYNC_INDICATOR_PHASE_IDLE
      : current.lastResolvedPhase ||
        currentResolvedPhase ||
        AUTO_SYNC_INDICATOR_PHASE_IDLE,
    lastResolvedTimestamp: isActivePhase
      ? current.lastResolvedTimestamp || current.timestamp || 0
      : current.lastResolvedTimestamp || current.timestamp || 0,
    lastResolvedSource: isActivePhase
      ? current.lastResolvedSource || ""
      : current.lastResolvedSource || current.source || "",
    lastResolvedReason: isActivePhase
      ? current.lastResolvedReason || ""
      : current.lastResolvedReason || current.reason || "",
  };
};

// [ARCH-INV-2] 同步是双通道：投影必须同时暴露 pull / push 两个独立槽位。
// 单值 displayPhase 只是兼容视图（由方向槽位与结果态共同派生），不再承担“哪个方向”的权威。
// [ARCH-INV-2] 同步是双通道：投影必须同时暴露 pull / push 两个独立槽位。
// 槽位从“选择结果 + 运行时事实”派生，不读取 displayState（避免循环依赖）；
// 结果槽位来自“已结算的方向”，因此拉取成功与推送待办可同时成立。
const buildSyncIndicatorDirectionalState = ({
  state = null,
  selection = null,
  pendingState = null,
  runningState = null,
  canShowPending = false,
  now = Date.now(),
} = {}) => {
  const selectionPhase =
    normalizeAutoSyncIndicatorPhase(selection?.phase, { allowRunning: true }) ||
    AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const selectionOperation = normalizeAutoSyncIndicatorOperation(
    selection?.operation
  );
  const selectionIsRunning =
    selectionPhase === AUTO_SYNC_INDICATOR_PHASE_RUNNING;
  const selectionIsPending =
    selectionPhase === AUTO_SYNC_INDICATOR_PHASE_PENDING;
  const selectionIsResult = isAutoSyncIndicatorResultPhase(selectionPhase);
  const pendingSources = normalizeAutoSyncIndicatorLocalChangeSources(
    pendingState?.sources
  );
  const pendingOperation =
    normalizeAutoSyncIndicatorOperation(pendingState?.operation) ||
    AUTO_SYNC_INDICATOR_OPERATION_PUSH;
  const runningSource = runningState?.source || state?.source || "";
  const runningReason = runningState?.reason || state?.reason || "";
  const pendingSource = pendingState?.source || state?.source || "";
  const pendingReason = pendingState?.reason || state?.reason || "";
  const resolveResultForDirection = (direction) => {
    const currentPhase = normalizeAutoSyncIndicatorPhase(state?.phase, {
      allowRunning: true,
    });
    const currentOperation = normalizeAutoSyncIndicatorOperation(
      state?.operation
    );
    if (
      isAutoSyncIndicatorResultPhase(currentPhase) &&
      currentOperation === direction
    ) {
      return {
        phase: currentPhase,
        source: state?.source || "",
        reason: state?.reason || "",
        since: Number(state?.timestamp) || 0,
      };
    }
    const lastPhase = normalizeAutoSyncIndicatorPhase(
      state?.lastResolvedPhase
    );
    const lastOperation = normalizeAutoSyncIndicatorOperation(
      state?.lastResolvedOperation
    );
    if (
      isAutoSyncIndicatorResultPhase(lastPhase) &&
      lastOperation === direction
    ) {
      return {
        phase: lastPhase,
        source: state?.lastResolvedSource || "",
        reason: state?.lastResolvedReason || "",
        since: Number(state?.lastResolvedTimestamp) || 0,
      };
    }
    return null;
  };
  const buildSlot = ({
    active = false,
    state = AUTO_SYNC_INDICATOR_PHASE_IDLE,
    source = "",
    reason = "",
    operation = "",
    sources = null,
    since = 0,
  } = {}) =>
    Object.freeze({
      active: active === true,
      state,
      source: normalizeAutoSyncIndicatorSource(source),
      reason: normalizeAutoSyncIndicatorReason(reason),
      operation: normalizeAutoSyncIndicatorOperation(operation),
      sources: Object.freeze(
        normalizeAutoSyncIndicatorLocalChangeSources(sources)
      ),
      since: Number(since) || 0,
    });

  const pullRunning =
    selectionIsRunning &&
    selectionOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL;
  const pushRunning =
    selectionIsRunning &&
    selectionOperation !== AUTO_SYNC_INDICATOR_OPERATION_PULL;
  const pullPending =
    selectionIsPending &&
    canShowPending === true &&
    pendingOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL;
  const pushPending =
    selectionIsPending &&
    canShowPending === true &&
    pendingOperation !== AUTO_SYNC_INDICATOR_OPERATION_PULL;
  const selectionResult = selectionIsResult
    ? {
        phase: selectionPhase,
        source: selection?.source || "",
        reason: selection?.reason || "",
        since: Number(state?.timestamp) || now,
      }
    : null;
  const pushResult =
    resolveResultForDirection(AUTO_SYNC_INDICATOR_OPERATION_PUSH) ||
    (selectionOperation !== AUTO_SYNC_INDICATOR_OPERATION_PULL
      ? selectionResult
      : null);
  const pullResult =
    resolveResultForDirection(AUTO_SYNC_INDICATOR_OPERATION_PULL) ||
    (selectionOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL
      ? selectionResult
      : null);

  return Object.freeze({
    pull: buildSlot({
      active: pullRunning || pullPending || Boolean(pullResult),
      state: pullRunning
        ? AUTO_SYNC_INDICATOR_PHASE_RUNNING
        : pullPending
          ? AUTO_SYNC_INDICATOR_PHASE_PENDING
          : pullResult
            ? pullResult.phase
            : AUTO_SYNC_INDICATOR_PHASE_IDLE,
      source: pullRunning
        ? runningSource
        : pullPending
          ? pendingSource
          : pullResult
            ? pullResult.source
            : "",
      reason: pullRunning
        ? runningReason
        : pullPending
          ? pendingReason
          : pullResult
            ? pullResult.reason
            : "",
      operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      sources: pullPending ? pendingSources : null,
      since:
        Number(pullResult?.since) || Number(selection?.since) || now,
    }),
    push: buildSlot({
      active: pushRunning || pushPending || Boolean(pushResult),
      state: pushRunning
        ? AUTO_SYNC_INDICATOR_PHASE_RUNNING
        : pushPending
          ? AUTO_SYNC_INDICATOR_PHASE_PENDING
          : pushResult
            ? pushResult.phase
            : AUTO_SYNC_INDICATOR_PHASE_IDLE,
      source: pushRunning
        ? runningSource
        : pushPending
          ? pendingSource
          : pushResult
            ? pushResult.source
            : "",
      reason: pushRunning
        ? runningReason
        : pushPending
          ? pendingReason
          : pushResult
            ? pushResult.reason
            : "",
      operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      sources: pushPending ? pendingSources : null,
      since:
        Number(pushResult?.since) || Number(selection?.since) || now,
    }),
  });
};


const projectSyncIndicatorState = (
  stateInput = null,
  options = {}
) => {
  const ttlProfile = options.ttlProfile === "title" ? "title" : "indicator";
  const canUseCache = options.allowCache === true && !stateInput;
  if (
    canUseCache &&
    autoSyncIndicatorDisplayPhaseCache &&
    autoSyncIndicatorDisplayPhaseCache.expiresAt > Date.now() &&
    autoSyncIndicatorDisplayPhaseCache.ttlProfile === ttlProfile
  ) {
    return { ...autoSyncIndicatorDisplayPhaseCache.state };
  }
  const state = stateInput
    ? normalizeAutoSyncIndicatorState(stateInput)
    : getAutoSyncIndicatorState();
  const now = Date.now();
  const pendingState = getAutoSyncRuntimePendingDisplayState(now);
  const hasPendingRequest = pendingState.hasPending === true;
  const hasConflictPause = Boolean(getActiveAutoSyncConflictPause());
  const hasOpenCircuit = getAutoSyncCircuitState().open;
  const canShowPending = hasPendingRequest && !hasConflictPause && !hasOpenCircuit;
  const runningState = getAutoSyncRuntimeRunningDisplayState(now, state, {
    suppressForeignBackgroundLockWhenPending:
      ttlProfile !== "title" && canShowPending,
  });
  const buildDisplayState = (
    displayPhase,
    displaySource = "",
    displayReason = "",
    displayOperationOverride = ""
  ) => {
    const normalizedDisplaySource =
      normalizeAutoSyncIndicatorSource(displaySource);
    const normalizedDisplayReason =
      normalizeAutoSyncIndicatorReason(displayReason);
    const stateSource = normalizeAutoSyncIndicatorSource(state.source);
    const overrideOperation =
      normalizeAutoSyncIndicatorOperation(displayOperationOverride);
    let displayOperation =
      overrideOperation || normalizeAutoSyncIndicatorOperation(state.operation);
    if (isAutoSyncIndicatorActivePhase(displayPhase)) {
      if (
        !overrideOperation &&
        displayOperation &&
        normalizedDisplaySource &&
        stateSource &&
        normalizedDisplaySource !== stateSource
      ) {
        displayOperation = "";
      }
      if (!displayOperation) {
        displayOperation = getDefaultAutoSyncIndicatorOperationForSource(
          normalizedDisplaySource,
          normalizedDisplayReason
        );
      }
    } else {
      displayOperation = "";
    }
    return {
      ...state,
      displayPhase,
      displaySource: normalizedDisplaySource,
      displayReason: normalizedDisplayReason,
      displayOperation,
    };
  };
  // [ARCH-INV-2] 单值 displayPhase 只保留为兼容视图：它的选择政策收敛到唯一解析器，
  // 不再散落在多个 return 分支里；方向槽位从同一份选择 + 运行时事实派生，
  // 因此不再依赖 displayState（解除“槽位依赖展示决策”的循环依赖）。
  const resolveWithTtl = (phase, timestamp, source, reason) => {
    const normalizedPhase = normalizeAutoSyncIndicatorPhase(phase, {
      allowRunning: false,
      allowPending: false,
    });
    if (!normalizedPhase || normalizedPhase === AUTO_SYNC_INDICATOR_PHASE_IDLE) {
      return {
        phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
        source: "",
        reason: "",
      };
    }
    if (
      normalizedPhase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT &&
      getActiveAutoSyncConflictPause()
    ) {
      return {
        phase: AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
        source: normalizeAutoSyncIndicatorSource(source),
        reason: normalizeAutoSyncIndicatorReason(reason),
      };
    }
    const ttlMs = getAutoSyncIndicatorResolvedTtlMs(normalizedPhase, {
      ttlProfile,
    });
    if (ttlMs <= 0) {
      return {
        phase: normalizedPhase,
        source: normalizeAutoSyncIndicatorSource(source),
        reason: normalizeAutoSyncIndicatorReason(reason),
      };
    }
    if (now - (Number(timestamp) || 0) <= ttlMs) {
      return {
        phase: normalizedPhase,
        source: normalizeAutoSyncIndicatorSource(source),
        reason: normalizeAutoSyncIndicatorReason(reason),
      };
    }
    return {
      phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
      source: "",
      reason: "",
    };
  };

  const resolveSyncIndicatorDisplaySelection = () => {
    if (pendingState.isManualOverride === true) {
      return {
        branch: "manual_override_pending",
        phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
        source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
        reason: pendingState.reason,
        operation: pendingState.operation,
      };
    }
    if (runningState.isRunning) {
      return {
        branch: "running_lock",
        phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
        source: runningState.source,
        reason: runningState.reason || state.reason,
        operation: runningState.operation,
      };
    }
    const buildPendingSelection = (branch) => ({
      branch,
      phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
      source:
        pendingState.source ||
        state.source ||
        AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason: pendingState.reason || state.reason,
      operation: pendingState.operation,
    });
    const buildResultSelection = (fallbackState, branch) => ({
      branch,
      phase: fallbackState.phase,
      source: fallbackState.source,
      reason: fallbackState.reason,
      operation: "",
    });
    if (state.phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
      const runningStartedAt = Number(state.timestamp) || 0;
      const runningVisibleMs = runningStartedAt
        ? now - runningStartedAt
        : AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS;
      if (runningVisibleMs < AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS) {
        return {
          branch: "running_min_visible",
          phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
          source: state.source,
          reason: state.reason,
          operation: "",
        };
      }
      if (autoSyncIndicatorWriteInFlightCount > 0) {
        return {
          branch: "running_write_in_flight",
          phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
          source: state.source,
          reason: state.reason,
          operation: "",
        };
      }
      const canUseLastResolvedFallback = !(
        ttlProfile === "title" &&
        Number(state.lastResolvedTimestamp) < Number(state.timestamp)
      );
      const fallbackState = canUseLastResolvedFallback
        ? resolveWithTtl(
            state.lastResolvedPhase,
            state.lastResolvedTimestamp,
            state.lastResolvedSource,
            state.lastResolvedReason
          )
        : {
            phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
            source: "",
            reason: "",
          };
      if (
        fallbackState.phase === AUTO_SYNC_INDICATOR_PHASE_IDLE &&
        canShowPending
      ) {
        return buildPendingSelection("running_fallback_pending");
      }
      return buildResultSelection(fallbackState, "running_fallback_ttl");
    }
    if (state.phase === AUTO_SYNC_INDICATOR_PHASE_PENDING) {
      if (canShowPending) {
        return buildPendingSelection("pending_keep");
      }
      const fallbackState = resolveWithTtl(
        state.lastResolvedPhase,
        state.lastResolvedTimestamp,
        state.lastResolvedSource,
        state.lastResolvedReason
      );
      return buildResultSelection(fallbackState, "pending_fallback_ttl");
    }
    if (canShowPending) {
      return buildPendingSelection("pending_runtime");
    }
    const resolvedState = resolveWithTtl(
      state.phase,
      state.timestamp,
      state.source,
      state.reason
    );
    return buildResultSelection(resolvedState, "resolved_ttl");
  };

  const buildIdleDirectionalSelection = () => ({
    branch: "suppressed_idle",
    phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
    source: "",
    reason: "",
    operation: "",
  });

  const finishDisplayState = (selection) => {
    const resolvedState = buildDisplayState(
      selection.phase,
      selection.source,
      selection.reason,
      selection.operation
    );
    let displayState = applyAutoSyncIndicatorDisplaySession(resolvedState, {
      now,
      pendingState,
      runningState,
      canShowPending,
    });
    if (
      ttlProfile === "title" &&
      displayState.displayPhase === AUTO_SYNC_INDICATOR_PHASE_RUNNING
    ) {
      const liveRunnerOwnerId = getAutoSyncIndicatorLiveRunnerOwnerIdForTitle(
        now
      );
      if (liveRunnerOwnerId) {
        displayState = {
          ...displayState,
          displayLiveRunnerOwnerId: liveRunnerOwnerId,
        };
      }
    }
    const shouldSuppressDisplay =
      shouldSuppressAutoSyncIndicatorEqualVerificationDisplay(displayState) ||
      shouldSuppressAutoSyncIndicatorProbeDisplayForTitle(displayState, {
        ttlProfile,
      }) ||
      shouldSuppressAutoSyncIndicatorRunningForTitle(displayState, {
        ttlProfile,
        now,
      });
    const visibleDisplayState = shouldSuppressDisplay
      ? buildSilentAutoSyncIndicatorIdleDisplayState(displayState)
      : displayState;
    // [ARCH-INV-2] 双向槽位是投影的必填字段：拉取成功与推送待办可以同时成立。
    const directionalState = buildSyncIndicatorDirectionalState({
      state,
      selection: shouldSuppressDisplay
        ? buildIdleDirectionalSelection()
        : selection,
      pendingState,
      runningState,
      canShowPending,
      now,
    });
    const finalDisplayState = Object.freeze({
      ...visibleDisplayState,
      directional: directionalState,
    });
    if (canUseCache) {
      autoSyncIndicatorDisplayPhaseCache = {
        expiresAt:
          Date.now() + AUTO_SYNC_INDICATOR_DISPLAY_PHASE_CACHE_TTL_MS,
        ttlProfile,
        state: { ...finalDisplayState },
      };
    }
    return finalDisplayState;
  };

  return finishDisplayState(resolveSyncIndicatorDisplaySelection());
};


const resolveTitleSyncIndicatorProjectionPhase = (projectedState = null) => {
  const state =
    projectedState &&
    typeof projectedState === "object" &&
    !Array.isArray(projectedState)
      ? projectedState
      : {};
  const displayPhase =
    normalizeAutoSyncIndicatorPhase(state.displayPhase, {
      allowRunning: true,
      allowPending: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  if (
    displayPhase === AUTO_SYNC_INDICATOR_PHASE_IDLE ||
    displayPhase === AUTO_SYNC_INDICATOR_PHASE_PENDING
  ) {
    return displayPhase;
  }
  const sessionKind = String(state.displaySessionKind || "");
  const originalOperation = normalizeAutoSyncIndicatorOperation(
    state.operation
  );
  const displayOperation = normalizeAutoSyncIndicatorOperation(
    state.displayOperation
  );
  const displayDominantDirection = normalizeAutoSyncIndicatorOperation(
    state.displayDominantDirection
  );
  const originalSource = normalizeAutoSyncIndicatorSource(state.source);
  const displaySource = normalizeAutoSyncIndicatorSource(
    state.displaySource
  );
  const hasSourceMismatch = Boolean(
    originalSource && displaySource && originalSource !== displaySource
  );
  const hasDefaultedBackgroundPush = Boolean(
    hasSourceMismatch &&
      displaySource === AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND &&
      originalOperation !== AUTO_SYNC_INDICATOR_OPERATION_PUSH &&
      (sessionKind === "local_push_session" ||
        displayDominantDirection === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
        displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH)
  );
  if (
    hasDefaultedBackgroundPush ||
    originalOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL ||
    originalOperation === AUTO_SYNC_INDICATOR_OPERATION_PROBE
  ) {
    return AUTO_SYNC_INDICATOR_PHASE_IDLE;
  }
  let direction = "";
  if (sessionKind === "local_push_session") {
    direction = AUTO_SYNC_INDICATOR_OPERATION_PUSH;
  } else if (sessionKind === "remote_pull_session") {
    direction = AUTO_SYNC_INDICATOR_OPERATION_PULL;
  } else if (sessionKind === "cloud_probe_session") {
    direction = AUTO_SYNC_INDICATOR_OPERATION_PROBE;
  }
  direction =
    direction ||
    displayDominantDirection ||
    displayOperation ||
    originalOperation;
  if (
    !direction &&
    !hasSourceMismatch &&
    (displaySource || originalSource) ===
      AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND
  ) {
    direction = AUTO_SYNC_INDICATOR_OPERATION_PUSH;
  }
  if (displayPhase === AUTO_SYNC_INDICATOR_PHASE_CONFLICT) {
    return direction === AUTO_SYNC_INDICATOR_OPERATION_PULL ||
      direction === AUTO_SYNC_INDICATOR_OPERATION_PROBE
      ? AUTO_SYNC_INDICATOR_PHASE_IDLE
      : displayPhase;
  }
  return direction === AUTO_SYNC_INDICATOR_OPERATION_PUSH
    ? displayPhase
    : AUTO_SYNC_INDICATOR_PHASE_IDLE;
};

const readSyncIndicatorStateProjection = ({
  surface = SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
  state = null,
  allowCache = false,
} = {}) => {
  const normalizedSurface =
    surface === SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE
      ? SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE
      : SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR;
  const projectedState = projectSyncIndicatorState(state, {
    allowCache,
    ttlProfile:
      normalizedSurface === SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE
        ? "title"
        : "indicator",
  });
  if (
    normalizedSurface === SYNC_INDICATOR_STATE_PROJECTION_SURFACE_TITLE &&
    resolveTitleSyncIndicatorProjectionPhase(projectedState) !==
      projectedState.displayPhase
  ) {
    return {
      ...buildSilentAutoSyncIndicatorIdleDisplayState(projectedState),
      projectionSurface: normalizedSurface,
    };
  }
  return {
    ...projectedState,
    projectionSurface: normalizedSurface,
  };
};

const buildAutoSyncIndicatorResolvedState = ({
  current,
  requestedPhase = "",
  source = "",
  reason = "",
  operation = "",
  token = "",
}) => {
  const resolvedPhase =
    requestedPhase ||
    current.lastResolvedPhase ||
    AUTO_SYNC_INDICATOR_PHASE_IDLE;
  let resolvedSource = "";
  let resolvedReason = "";

  if (resolvedPhase !== AUTO_SYNC_INDICATOR_PHASE_IDLE) {
    if (requestedPhase) {
      resolvedSource =
        normalizeAutoSyncIndicatorSource(source) ||
        current.source ||
        current.lastResolvedSource ||
        "";
      resolvedReason =
        normalizeAutoSyncIndicatorReason(reason) ||
        current.reason ||
        current.lastResolvedReason ||
        "";
    } else {
      resolvedSource = current.lastResolvedSource || "";
      resolvedReason = current.lastResolvedReason || "";
    }
  }

  const now = Date.now();
  return {
    phase: resolvedPhase,
    timestamp: now,
    token: token || current.token || "",
    source: resolvedSource,
    reason: resolvedReason,
    operation: normalizeAutoSyncIndicatorOperation(operation),
    lastResolvedPhase: resolvedPhase,
    lastResolvedTimestamp: now,
    lastResolvedSource: resolvedSource,
    lastResolvedReason: resolvedReason,
    lastResolvedOperation:
      normalizeAutoSyncIndicatorOperation(operation) ||
      normalizeAutoSyncIndicatorOperation(current.operation) ||
      "",
  };
};

const setAutoSyncIndicatorPendingState = (
  source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
  reason = "background_queue",
  options = {}
) => {
  const current = getAutoSyncIndicatorState();
  if (current.phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING) {
    return false;
  }

  const now = Date.now();
  const resolvedSource =
    normalizeAutoSyncIndicatorSource(source) ||
    AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
  const normalizedReason = normalizeAutoSyncIndicatorReason(reason);
  const normalizedOperation = normalizeAutoSyncIndicatorOperation(
    options.operation
  );
  // 对高频 pending 触发做短时去重，避免跨标签 GM 写入风暴。
  if (
    current.phase === AUTO_SYNC_INDICATOR_PHASE_PENDING &&
    now - (Number(current.timestamp) || 0) < 1000 &&
    current.source === resolvedSource &&
    current.reason === normalizedReason &&
    current.operation === normalizedOperation
  ) {
    return false;
  }
  const lastResolvedSnapshot = buildAutoSyncIndicatorLastResolvedSnapshot(current);
  clearAutoSyncIndicatorDeferredResolve();
  persistAutoSyncIndicatorState({
    phase: AUTO_SYNC_INDICATOR_PHASE_PENDING,
    timestamp: now,
    token: current.token || "",
    source: resolvedSource,
    reason: normalizedReason,
    operation: normalizedOperation,
    ...lastResolvedSnapshot,
  });
  return true;
};

const setAutoSyncIndicatorPendingPhase = (
  reason = "background_queue",
  options = {}
) =>
  setAutoSyncIndicatorPendingState(
    AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
    reason,
    {
      operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
      ...options,
    }
  );

const startAutoSyncIndicatorCycle = (source = "", options = {}) => {
  const current = getAutoSyncIndicatorState();
  const resolvedSource =
    normalizeAutoSyncIndicatorSource(source) ||
    AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
  const lastResolvedSnapshot = buildAutoSyncIndicatorLastResolvedSnapshot(current);
  const token = `${BACKGROUND_SYNC_OWNER_ID}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;
  clearAutoSyncIndicatorDeferredResolve();
  autoSyncIndicatorRuntimeRunningState = {
    phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING,
    timestamp: Date.now(),
    token,
    source: resolvedSource,
    reason: normalizeAutoSyncIndicatorReason(options.reason),
    operation:
      normalizeAutoSyncIndicatorOperation(options.operation) ||
      getDefaultAutoSyncIndicatorOperationForSource(
        resolvedSource,
        options.reason
      ),
    ...lastResolvedSnapshot,
  };
  return token;
};

const finishAutoSyncIndicatorCycle = (token, phase, options = {}) => {
  if (!token) {
    return false;
  }
  const current = getAutoSyncIndicatorState();
  const persistedState = getPersistedAutoSyncIndicatorState();
  // 运行期只有本进程知道；如果期间其他标签页已写入更新的结果，放弃本次收尾，
  // 避免覆盖别人的结果（running 不落盘后仍需保留这条跨标签页仲裁）。
  const persistedWasOverwrittenByOther =
    autoSyncIndicatorRuntimeRunningState !== null &&
    persistedState.token !== current.token &&
    Number(persistedState.timestamp) > Number(current.timestamp);
  if (persistedWasOverwrittenByOther) {
    autoSyncIndicatorRuntimeRunningState = null;
    return false;
  }
  const requestedPhase = normalizeAutoSyncIndicatorPhase(phase, {
    allowRunning: false,
    allowPending: false,
  });
  const persistResolvedState = (persistToken) => {
    clearAutoSyncIndicatorDeferredResolve();
    // [ARCH-INV-5] 收尾即结束运行态；结果态才落盘。
    autoSyncIndicatorRuntimeRunningState = null;
    persistAutoSyncIndicatorState(
      buildAutoSyncIndicatorResolvedState({
        current,
        requestedPhase,
        source: options.source,
        reason: options.reason,
        operation: options.operation,
        token: persistToken || token,
      })
    );
    return true;
  };

  if (current.token !== token) {
    if (
      current.phase === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
      !hasAnyActiveSyncLock()
    ) {
      if (
        shouldDeferAutoSyncIndicatorResolvedPhase(
          current,
          requestedPhase,
          options
        )
      ) {
        return scheduleAutoSyncIndicatorDeferredResolve({
          token: current.token || token,
          phase: requestedPhase,
          source: options.source,
          reason: options.reason,
          operation: options.operation,
          delayMs: getAutoSyncIndicatorMinimumRunningDelayMs(current),
        });
      }
      return persistResolvedState(current.token || token);
    }
    return false;
  }

  if (shouldDeferAutoSyncIndicatorResolvedPhase(current, requestedPhase, options)) {
    return scheduleAutoSyncIndicatorDeferredResolve({
      token,
      phase: requestedPhase,
      source: options.source,
      reason: options.reason,
      operation: options.operation,
      delayMs: getAutoSyncIndicatorMinimumRunningDelayMs(current),
    });
  }

  return persistResolvedState(token);
};

const setAutoSyncIndicatorResolvedPhase = (phase, options = {}) => {
  autoSyncIndicatorRuntimeRunningState = null;
  const resolvedPhase = normalizeAutoSyncIndicatorPhase(phase, {
    allowRunning: false,
    allowPending: false,
  });
  if (!resolvedPhase) {
    return false;
  }
  const current = getAutoSyncIndicatorState();
  if (shouldDeferAutoSyncIndicatorResolvedPhase(current, resolvedPhase, options)) {
    return scheduleAutoSyncIndicatorDeferredResolve({
      token: current.token || "",
      phase: resolvedPhase,
      source: options.source,
      reason: options.reason,
      operation: options.operation,
      delayMs: getAutoSyncIndicatorMinimumRunningDelayMs(current),
    });
  }
  clearAutoSyncIndicatorDeferredResolve();
  persistAutoSyncIndicatorState(
    buildAutoSyncIndicatorResolvedState({
      current,
      requestedPhase: resolvedPhase,
      source: options.source,
      reason: options.reason,
      operation: options.operation,
    })
  );
  return true;
};

const refreshAutoSyncIndicatorRuntimeDisplay = (
  reason = "runtime_state_changed"
) => {
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  renderNavbarAutoSyncIndicator();
  notifyTitleSyncStatusUnifiedStateChanged(reason);
};

const refreshAutoSyncIndicatorAfterManualLockRelease = () => {
  refreshAutoSyncIndicatorRuntimeDisplay("manual_sync_lock_released");
  if (
    document.visibilityState === "visible" &&
    typeof recoverPendingForegroundRemoteSyncIfNeeded === "function"
  ) {
    recoverPendingForegroundRemoteSyncIfNeeded();
  }
};

const setAutoSyncIndicatorActiveOperation = (operation, options = {}) => {
  const normalizedOperation = normalizeAutoSyncIndicatorOperation(operation);
  if (!normalizedOperation) {
    return false;
  }
  const current = getAutoSyncIndicatorState();
  if (!isAutoSyncIndicatorActivePhase(current.phase)) {
    return false;
  }
  const nextSource =
    normalizeAutoSyncIndicatorSource(options.source) || current.source || "";
  const nextReason =
    normalizeAutoSyncIndicatorReason(options.reason) || current.reason || "";
  if (
    normalizedOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL ||
    nextSource === AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC
  ) {
    clearLastAutoSyncIndicatorDisplaySession();
  }
  if (
    current.operation === normalizedOperation &&
    current.source === nextSource &&
    current.reason === nextReason
  ) {
    return false;
  }
  const nextState = {
    ...current,
    timestamp: Date.now(),
    source: nextSource,
    reason: nextReason,
    operation: normalizedOperation,
  };
  // [ARCH-INV-5] 运行态只存在内存：更新运行中的方向必须写运行时状态，
  // 而不是走持久化边界（持久化边界会拒绝 RUNNING）。
  if (autoSyncIndicatorRuntimeRunningState) {
    autoSyncIndicatorRuntimeRunningState = nextState;
    invalidateAutoSyncIndicatorDisplayPhaseCache();
    renderNavbarAutoSyncIndicator(nextState);
    notifyTitleSyncStatusUnifiedStateChanged("auto_sync_indicator_state");
    return true;
  }
  persistAutoSyncIndicatorState(nextState);
  return true;
};

const getAutoSyncIndicatorOperationFromSyncAction = (action) => {
  switch (String(action || "").trim()) {
    case "pull":
    case "force_pull":
    case "pulled":
    case "force_pulled":
    case "initial_pull_recover":
    case "manual_pull":
      return AUTO_SYNC_INDICATOR_OPERATION_PULL;
    case "push":
    case "pushed":
    case "pushed_initial":
    case "force_push":
    case "initial_push_seed":
    case "manual_push":
    case "manual_force_push_repair":
    case "cleanup_shortcut_push":
    case "smart_progress_push":
    case "merge_read_progress":
    case "merged_read_progress":
    case "smart_merge_pull":
      return AUTO_SYNC_INDICATOR_OPERATION_PUSH;
    default:
      return "";
  }
};

const getAutoSyncIndicatorPhaseFromResult = (result = null) => {
  if (!result || typeof result !== "object") {
    return "";
  }
  switch (result.status) {
    case "success":
      if (result.action === "no_change") {
        return AUTO_SYNC_INDICATOR_PHASE_IDLE;
      }
      if (result.action === "skipped_push_on_startup") {
        return AUTO_SYNC_INDICATOR_PHASE_CONFLICT;
      }
      return AUTO_SYNC_INDICATOR_PHASE_SUCCESS;
    case "failure":
      return AUTO_SYNC_INDICATOR_PHASE_FAILURE;
    case "conflict":
      return AUTO_SYNC_INDICATOR_PHASE_CONFLICT;
    case "blocked":
      return "";
    case "skipped":
      if (result.reason === "conflict_paused") {
        return AUTO_SYNC_INDICATOR_PHASE_CONFLICT;
      }
      if (result.reason === "circuit_open") {
        return AUTO_SYNC_INDICATOR_PHASE_FAILURE;
      }
      return "";
    default:
      return "";
  }
};

const getAutoSyncIndicatorReasonFromResult = (result = null) => {
  if (!result || typeof result !== "object") {
    return "";
  }
  if (result.status === "success" && result.action === "skipped_push_on_startup") {
    return result.reason === "local_changed_during_sync"
      ? "local_changed_during_sync"
      : "startup_local_newer";
  }
  if (result.status === "blocked") {
    return normalizeAutoSyncIndicatorReason(result.reason);
  }
  return normalizeAutoSyncIndicatorReason(result.reason);
};

const resolveAutoSyncIndicatorDrainCompletion = ({
  currentPhase = "",
  currentReason = "",
  result = null,
  hadSuccessfulWrite = false,
  lastSuccessfulWriteAction = "",
  hadSuccessfulOperation = false,
  lastSuccessfulOperation = "",
} = {}) => {
  const resultAction = normalizeSyncDiagnosticText(result?.action, 80);
  const resultOperation =
    getAutoSyncIndicatorOperationFromSyncAction(result?.action);
  const isSuccessfulDirectionalResult =
    result?.status === "success" && Boolean(resultOperation);
  const nextHadSuccessfulOperation =
    hadSuccessfulOperation ||
    hadSuccessfulWrite ||
    Boolean(isSuccessfulDirectionalResult);
  const previousSuccessfulOperation =
    normalizeAutoSyncIndicatorOperation(lastSuccessfulOperation) ||
    normalizeAutoSyncIndicatorOperation(lastSuccessfulWriteAction);
  const nextLastSuccessfulOperation = isSuccessfulDirectionalResult
    ? resultOperation
    : previousSuccessfulOperation;
  const phaseFromResult = getAutoSyncIndicatorPhaseFromResult(result);
  const reasonFromResult = getAutoSyncIndicatorReasonFromResult(result);

  if (!phaseFromResult) {
    return {
      phase: currentPhase,
      reason: currentReason,
      hadSuccessfulWrite: nextHadSuccessfulOperation,
      hadSuccessfulOperation: nextHadSuccessfulOperation,
      lastSuccessfulWriteAction: nextLastSuccessfulOperation,
      lastSuccessfulOperation: nextLastSuccessfulOperation,
    };
  }

  if (
    phaseFromResult === AUTO_SYNC_INDICATOR_PHASE_IDLE &&
    resultAction === "no_change" &&
    nextHadSuccessfulOperation
  ) {
    return {
      phase: currentPhase || AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
      reason: currentReason || reasonFromResult,
      hadSuccessfulWrite: nextHadSuccessfulOperation,
      hadSuccessfulOperation: nextHadSuccessfulOperation,
      lastSuccessfulWriteAction: nextLastSuccessfulOperation,
      lastSuccessfulOperation: nextLastSuccessfulOperation,
    };
  }

  return {
    phase: phaseFromResult,
    reason: reasonFromResult || currentReason,
    hadSuccessfulWrite: nextHadSuccessfulOperation,
    hadSuccessfulOperation: nextHadSuccessfulOperation,
    lastSuccessfulWriteAction: nextLastSuccessfulOperation,
    lastSuccessfulOperation: nextLastSuccessfulOperation,
  };
};

const cloneForegroundFollowUpReadProgressGuardState = (state = null) => {
  if (!state || typeof state !== "object") {
    return null;
  }
  return {
    ...state,
    lastPersistedProvenance: isObjectRecord(state.lastPersistedProvenance)
      ? { ...state.lastPersistedProvenance }
      : null,
  };
};

const getCurrentForegroundFollowUpThreadContext = () => {
  const readingProgressContext =
    s1pReadingProgressSession.readState().context;
  const currentThreadId =
    normalizeNumericId(
      readingProgressContext?.threadId ||
        (typeof getCurrentThreadId === "function" ? getCurrentThreadId() : "")
    ) || "";
  let currentPage = "";
  if (
    readingProgressContext &&
    readingProgressContext.threadId === currentThreadId
  ) {
    currentPage = String(readingProgressContext.currentPage || "").trim();
  }
  if (!currentPage) {
    const currentHref = String(window.location?.href || "");
    const threadPageMatch = currentHref.match(/thread-\d+-(\d+)-/);
    if (threadPageMatch && threadPageMatch[1]) {
      currentPage = threadPageMatch[1];
    } else {
      const params = new URLSearchParams(String(window.location?.search || ""));
      currentPage = String(params.get("page") || "").trim();
    }
  }
  return {
    threadId: currentThreadId,
    page: currentPage || "",
  };
};

const getForegroundFollowUpSoftBlockBoundary = () => {
  const threadContext = getCurrentForegroundFollowUpThreadContext();
  const readProgressGuard =
    s1pReadingProgressSession.readState().guard;
  const lastPersistedThreadId =
    normalizeNumericId(readProgressGuard?.lastPersistedProvenance?.threadId) || "";
  const shouldUseThreadScope = Boolean(
    threadContext.threadId &&
      (
        readProgressGuard?.hasPendingWrite ||
        readProgressGuard?.isInSyncDebounceWindow ||
        readProgressGuard?.hasConfirmedVisiblePost ||
        readProgressGuard?.hasConfirmedReading ||
        lastPersistedThreadId === threadContext.threadId
      )
  );
  return {
    scope: shouldUseThreadScope
      ? FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_THREAD
      : FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_TAB,
    threadId: shouldUseThreadScope ? threadContext.threadId : "",
    page: shouldUseThreadScope ? threadContext.page : "",
    readProgressGuard: cloneForegroundFollowUpReadProgressGuardState(
      readProgressGuard
    ),
  };
};

const cloneForegroundFollowUpSoftBlockState = (state = null) => {
  if (!state || typeof state !== "object") {
    return null;
  }
  return {
    ...state,
    readProgressGuard: cloneForegroundFollowUpReadProgressGuardState(
      state.readProgressGuard
    ),
  };
};

// Phase 3: baseline / remote probe / hard pause 仍是全局共享状态；
// foreground follow-up 的 soft block 只保留在当前标签页运行时，并在帖子页补充 thread/page 上下文。
const getForegroundFollowUpSoftBlockState = () =>
  cloneForegroundFollowUpSoftBlockState(foregroundFollowUpSoftBlockState);

const clearForegroundFollowUpSoftBlock = () => {
  foregroundFollowUpSoftBlockState = null;
  return null;
};

const setForegroundFollowUpSoftBlock = ({
  reason = "local_changed_during_sync",
  triggerSource = SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
  triggerReason = "",
  syncAction = "",
} = {}) => {
  const boundary = getForegroundFollowUpSoftBlockBoundary();
  foregroundFollowUpSoftBlockState = {
    level: "soft",
    scope: boundary.scope,
    reason:
      normalizeRemoteProbeText(reason, 120) ||
      "foreground_followup_soft_block",
    triggerSource:
      normalizeSyncTriggerSource(triggerSource, { reason: triggerReason }) ||
      SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
    triggerReason: normalizeRemoteProbeText(triggerReason, 160) || "",
    syncAction: normalizeRemoteProbeText(syncAction, 80) || "",
    sourceTabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId: boundary.threadId,
    page: boundary.page,
    documentVisibilityState: document.visibilityState,
    createdAt: Date.now(),
    readProgressGuard: boundary.readProgressGuard,
  };
  return getForegroundFollowUpSoftBlockState();
};

const isForegroundProbeRetryableSoftBlockReason = (reason = "") => {
  const normalizedReason = normalizeRemoteProbeText(reason, 120);
  return (
    normalizedReason === FOREGROUND_PROBE_SOFT_BLOCK_REASON_PENDING_WRITE ||
    normalizedReason === FOREGROUND_PROBE_SOFT_BLOCK_REASON_SYNC_DEBOUNCE ||
    normalizedReason === FOREGROUND_PROBE_SOFT_BLOCK_REASON_INITIALIZATION_NOISE
  );
};

const getForegroundProbeRetryWaitUntil = (
  readProgressGuard,
  now = Date.now()
) => {
  if (!readProgressGuard || typeof readProgressGuard !== "object") {
    return 0;
  }

  const candidateTimestamps = [];
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  const pendingSaveDueAt = Number(readProgressGuard.pendingSaveDueAt) || 0;
  const pendingPersistDueAt = Number(readProgressGuard.pendingPersistDueAt) || 0;
  const syncDebounceDueAt = Number(readProgressGuard.syncDebounceDueAt) || 0;
  const lastPersistedAt = Number(readProgressGuard.lastPersistedAt) || 0;
  const initializationNoiseUntil =
    readProgressGuard.lastPersistWasInitializationNoise === true &&
    lastPersistedAt > 0
      ? lastPersistedAt + FOREGROUND_PROBE_INITIALIZATION_NOISE_GRACE_MS
      : 0;

  if (pendingSaveDueAt > normalizedNow) {
    candidateTimestamps.push(pendingSaveDueAt);
  }
  if (pendingPersistDueAt > normalizedNow) {
    candidateTimestamps.push(pendingPersistDueAt);
  }
  if (syncDebounceDueAt > normalizedNow) {
    candidateTimestamps.push(syncDebounceDueAt);
  }
  if (initializationNoiseUntil > normalizedNow) {
    candidateTimestamps.push(initializationNoiseUntil);
  }

  return candidateTimestamps.length > 0 ? Math.max(...candidateTimestamps) : 0;
};

const resolveForegroundProbeRetryDelayMs = (
  attempt = 0,
  preferredDelayMs = 0
) => {
  const exponentialDelayMs = Math.min(
    FOREGROUND_REMOTE_SYNC_RETRY_MAX_DELAY_MS,
    FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempt)
  );
  const normalizedPreferredDelayMs = Math.max(
    0,
    Math.floor(Number(preferredDelayMs) || 0)
  );
  if (!normalizedPreferredDelayMs) {
    return exponentialDelayMs;
  }
  return Math.max(
    exponentialDelayMs,
    Math.min(
      FOREGROUND_REMOTE_SYNC_RETRY_MAX_DELAY_MS,
      normalizedPreferredDelayMs
    )
  );
};

const getForegroundProbeGateBlockResult = ({
  triggerSource = SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
  triggerReason = "",
  now = Date.now(),
  readProgressGuardState = null,
} = {}) => {
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  const readProgressGuard = cloneForegroundFollowUpReadProgressGuardState(
    readProgressGuardState && typeof readProgressGuardState === "object"
      ? readProgressGuardState
      : s1pReadingProgressSession.readState().guard
  );
  if (manualSyncPriorityGateEvaluator()) {
    return {
      status: "blocked",
      blockLevel: "priority",
      blockScope: FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_TAB,
      reason: "manual_sync_intent_pending",
      action: "probe_gate_blocked",
      retryAfterMs: FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS,
      retryWaitUntil:
        normalizedNow + FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS,
      readProgressGuard,
      softBlockState: null,
    };
  }
  if (!readProgressGuard) {
    return null;
  }

  const retryWaitUntil = getForegroundProbeRetryWaitUntil(
    readProgressGuard,
    normalizedNow
  );
  let blockReason = "";
  if (readProgressGuard.hasPendingWrite) {
    blockReason = FOREGROUND_PROBE_SOFT_BLOCK_REASON_PENDING_WRITE;
  } else if (readProgressGuard.isInSyncDebounceWindow) {
    blockReason = FOREGROUND_PROBE_SOFT_BLOCK_REASON_SYNC_DEBOUNCE;
  } else if (
    readProgressGuard.lastPersistWasInitializationNoise === true &&
    retryWaitUntil > normalizedNow
  ) {
    blockReason = FOREGROUND_PROBE_SOFT_BLOCK_REASON_INITIALIZATION_NOISE;
  }

  if (!blockReason) {
    return null;
  }

  const retryAfterMs = resolveForegroundProbeRetryDelayMs(
    foregroundRemoteSyncRetryAttempts,
    retryWaitUntil > normalizedNow
      ? retryWaitUntil - normalizedNow + FOREGROUND_REMOTE_SYNC_RETRY_SETTLE_BUFFER_MS
      : FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS
  );
  const softBlockState = setForegroundFollowUpSoftBlock({
    reason: blockReason,
    triggerSource,
    triggerReason,
    syncAction: "probe_gate_blocked",
  });

  return {
    status: "blocked",
    blockLevel: "soft",
    blockScope:
      softBlockState?.scope || FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_TAB,
    reason: blockReason,
    action: "probe_gate_blocked",
    retryAfterMs,
    retryWaitUntil,
    readProgressGuard,
    softBlockState,
  };
};

const getAutoSyncConflictPauseState = () => {
  const saved = GM_getValue(AUTO_SYNC_CONFLICT_PAUSE_KEY, null);
  if (
    !saved ||
    typeof saved !== "object" ||
    saved.paused !== true
  ) {
    return { paused: false, reason: "", timestamp: 0 };
  }
  return {
    paused: true,
    reason: String(saved.reason || ""),
    timestamp: Number(saved.timestamp) || 0,
  };
};

const getNavbarPersistentSyncAlertDismissedSignature = () => {
  if (typeof navbarPersistentSyncAlertDismissedSignature === "string") {
    return navbarPersistentSyncAlertDismissedSignature;
  }
  let storedSignature = "";
  try {
    if (window.sessionStorage) {
      storedSignature = String(
        window.sessionStorage.getItem(NAVBAR_SYNC_ALERT_SESSION_DISMISS_KEY) || ""
      );
    }
  } catch (_) {
    storedSignature = "";
  }
  navbarPersistentSyncAlertDismissedSignature = storedSignature;
  return storedSignature;
};

const setNavbarPersistentSyncAlertDismissedSignature = (signature = "") => {
  const normalizedSignature = String(signature || "");
  navbarPersistentSyncAlertDismissedSignature = normalizedSignature;
  try {
    if (!window.sessionStorage) {
      return;
    }
    if (normalizedSignature) {
      window.sessionStorage.setItem(
        NAVBAR_SYNC_ALERT_SESSION_DISMISS_KEY,
        normalizedSignature
      );
    } else {
      window.sessionStorage.removeItem(NAVBAR_SYNC_ALERT_SESSION_DISMISS_KEY);
    }
  } catch (_) {
    // 忽略会话存储异常，降级为当前运行时内存态。
  }
};

const clearNavbarPersistentSyncAlertDismissedSignature = () => {
  setNavbarPersistentSyncAlertDismissedSignature("");
};

const setAutoSyncConflictPause = (reason = "generic") => {
  clearForegroundRemoteSyncRetryForCurrentOwner();
  clearForegroundFollowUpSoftBlock();
  clearAutoSyncRuntimeQueue();
  GM_setValue(AUTO_SYNC_CONFLICT_PAUSE_KEY, {
    paused: true,
    reason: String(reason || "generic"),
    timestamp: Date.now(),
  });
  renderNavbarPersistentSyncAlert();
};

const clearAutoSyncConflictPause = () => {
  clearForegroundFollowUpSoftBlock();
  GM_deleteValue(AUTO_SYNC_CONFLICT_PAUSE_KEY);
  renderNavbarPersistentSyncAlert();
};

const getActiveAutoSyncConflictPause = () => {
  const pauseState = getAutoSyncConflictPauseState();
  return pauseState.paused ? pauseState : null;
};

const registerAutoSyncFailure = (mode = "background") => {
  if (mode !== "background" && mode !== "startup") {
    return { count: 0, opened: false };
  }

  const nextCount = GM_getValue(AUTO_SYNC_FAILURE_COUNT_KEY, 0) + 1;
  GM_setValue(AUTO_SYNC_FAILURE_COUNT_KEY, nextCount);

  if (nextCount < AUTO_SYNC_CIRCUIT_BREAKER_THRESHOLD) {
    return { count: nextCount, opened: false };
  }

  const currentCircuit = getAutoSyncCircuitState();
  if (currentCircuit.open) {
    return { count: nextCount, opened: false, until: currentCircuit.until };
  }

  const until = Date.now() + AUTO_SYNC_CIRCUIT_OPEN_DURATION_MS;
  GM_setValue(AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY, until);
  showMessage(
    `自动同步连续失败 ${nextCount} 次，已暂停约 ${Math.round(
        AUTO_SYNC_CIRCUIT_OPEN_DURATION_MS / 60000
      )} 分钟。请先手动同步排查问题。`,
    false
  );
  renderNavbarPersistentSyncAlert();
  return { count: nextCount, opened: true, until };
};

const normalizePendingAutoSyncSource = (source = "general") =>
  normalizeSyncDiagnosticText(source, 80) || "general";

const normalizePendingAutoSyncTimestamp = (value) => {
  const normalized = Number(value);
  return Number.isFinite(normalized) && normalized > 0 ? normalized : 0;
};

const normalizePendingAutoSyncSources = (value) => {
  const source = sanitizeRecordObject(value);
  const normalizedSources = {};
  Object.keys(source).forEach((key) => {
    const normalizedKey = normalizePendingAutoSyncSource(key);
    const count = Math.max(0, Math.floor(Number(source[key]) || 0));
    if (count > 0) {
      normalizedSources[normalizedKey] =
        (normalizedSources[normalizedKey] || 0) + count;
    }
  });
  return normalizedSources;
};

const normalizePendingAutoSyncThreadIds = (value) => {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set();
  const threadIds = [];
  value.forEach((item) => {
    const threadId =
      normalizeNumericId(item) || normalizeSyncDiagnosticText(item, 40);
    if (!threadId || seen.has(threadId)) {
      return;
    }
    seen.add(threadId);
    threadIds.push(threadId);
  });
  return threadIds.slice(0, BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT);
};

const mergePendingAutoSyncSources = (pending, source) => {
  const sources = normalizePendingAutoSyncSources(pending?.sources);
  if (
    Object.keys(sources).length === 0 &&
    pending &&
    typeof pending.source === "string"
  ) {
    const legacySource = normalizePendingAutoSyncSource(pending.source);
    sources[legacySource] = (sources[legacySource] || 0) + 1;
  }
  const normalizedSource = normalizePendingAutoSyncSource(source);
  sources[normalizedSource] = (sources[normalizedSource] || 0) + 1;
  return sources;
};

const mergePendingAutoSyncThreadIds = (pending, threadId) => {
  const threadIds = normalizePendingAutoSyncThreadIds(pending?.threadIds);
  const normalizedThreadId =
    normalizeNumericId(threadId) ||
    normalizeSyncDiagnosticText(threadId, 40);
  if (normalizedThreadId && !threadIds.includes(normalizedThreadId)) {
    threadIds.push(normalizedThreadId);
  }
  return threadIds.slice(0, BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT);
};

const normalizePendingAutoSyncRequest = (value) => {
  if (!isObjectRecord(value)) {
    return null;
  }
  const lastModified = normalizePendingAutoSyncTimestamp(value.lastModified);
  const maxLastModified = Math.max(
    normalizePendingAutoSyncTimestamp(value.maxLastModified),
    lastModified
  );
  if (maxLastModified <= 0) {
    return null;
  }
  const createdAt = normalizePendingAutoSyncTimestamp(value.createdAt);
  const firstDirtyAt =
    normalizePendingAutoSyncTimestamp(value.firstDirtyAt) ||
    createdAt ||
    normalizePendingAutoSyncTimestamp(value.lastDirtyAt);
  const lastDirtyAt =
    normalizePendingAutoSyncTimestamp(value.lastDirtyAt) ||
    createdAt ||
    firstDirtyAt;
  const source = normalizePendingAutoSyncSource(value.source);
  const sources = normalizePendingAutoSyncSources(value.sources);
  if (Object.keys(sources).length === 0) {
    sources[source] = 1;
  }
  // [ARCH-INV-1] 待同步请求记录“登记时的内容代数”，供覆盖清理按内容判定；
  // 旧记录缺失时为 null，调用方必须保守地视为“未被覆盖”。
  // 代数域 [1, ∞)：0/非数字/非法一律视为“缺失”（旧记录）。
  const rawDirtyGeneration = Number(value.dirtyGeneration);
  const dirtyGeneration =
    value.dirtyGeneration === null || value.dirtyGeneration === undefined
      ? null
      : Number.isFinite(rawDirtyGeneration) && rawDirtyGeneration >= 1
        ? Math.floor(rawDirtyGeneration)
        : null;
  return {
    version: 1,
    source,
    lastModified: lastModified || maxLastModified,
    maxLastModified,
    createdAt,
    firstDirtyAt,
    lastDirtyAt,
    sources,
    threadIds: normalizePendingAutoSyncThreadIds(value.threadIds),
    dirtyGeneration,
  };
};

const getPendingAutoSyncRequest = () =>
  normalizePendingAutoSyncRequest(GM_getValue(PENDING_AUTO_SYNC_KEY, null));

const markPendingAutoSyncRequest = (
  source = "general",
  lastModified = null,
  options = {}
) => {
  const now = normalizePendingAutoSyncTimestamp(options.now) || Date.now();
  const existingPending = getPendingAutoSyncRequest();
  const normalizedSource = normalizePendingAutoSyncSource(source);
  const effectiveLastModified =
    normalizePendingAutoSyncTimestamp(lastModified) ||
    normalizePendingAutoSyncTimestamp(GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0)) ||
    now;
  const nextPending = {
    version: 1,
    source: normalizedSource,
    lastModified: effectiveLastModified,
    maxLastModified: Math.max(
      existingPending?.maxLastModified || 0,
      effectiveLastModified
    ),
    createdAt: existingPending?.createdAt || now,
    firstDirtyAt: existingPending?.firstDirtyAt || existingPending?.createdAt || now,
    lastDirtyAt: now,
    sources: mergePendingAutoSyncSources(existingPending, normalizedSource),
    threadIds: mergePendingAutoSyncThreadIds(
      existingPending,
      options.threadId
    ),
    // 同一请求可能被多次登记：取较高代数，保证“覆盖”判据单调不倒退。
    dirtyGeneration: Math.max(
      Number.isFinite(Number(existingPending?.dirtyGeneration))
        ? Number(existingPending.dirtyGeneration)
        : 0,
      getLocalContentGeneration()
    ),
  };
  GM_setValue(PENDING_AUTO_SYNC_KEY, nextPending);
  return nextPending;
};

const clearPendingAutoSyncRequest = () => {
  GM_deleteValue(PENDING_AUTO_SYNC_KEY);
};

const createPendingForegroundRemoteSyncRequestId = (timestamp) =>
  `${SYNC_RUNTIME_CONTEXT_ID}_${timestamp}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

const normalizePendingForegroundRemoteSyncRequest = (value) => {
  if (!isObjectRecord(value)) {
    return null;
  }
  const remoteUpdatedAt = normalizeRemoteProbeUpdatedAt(value.remoteUpdatedAt);
  if (!remoteUpdatedAt) {
    return null;
  }
  const createdAt =
    normalizePendingAutoSyncTimestamp(value.createdAt) || Date.now();
  const registrationCreatedAt =
    normalizePendingAutoSyncTimestamp(value.registrationCreatedAt) || createdAt;
  const normalized = {
    version: 1,
    requestId:
      normalizeSyncDiagnosticText(value.requestId, 160) ||
      `legacy_${createdAt}_${normalizeSyncDiagnosticText(remoteUpdatedAt, 120)}`,
    reason:
      normalizeRemoteProbeText(value.reason, 120) ||
      "remote_probe_changed",
    triggerSource:
      normalizeSyncTriggerSource(value.triggerSource) ||
      SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
    remoteUpdatedAt,
    createdAt,
    registrationCreatedAt,
    lastSeenAt:
      normalizePendingAutoSyncTimestamp(value.lastSeenAt) || createdAt,
    lastAttemptAt: normalizePendingAutoSyncTimestamp(value.lastAttemptAt),
    lastResultStatus: normalizeSyncDiagnosticText(value.lastResultStatus, 80),
    lastResultReason: normalizeRemoteProbeText(value.lastResultReason, 160),
    lastResultAction: normalizeSyncDiagnosticText(value.lastResultAction, 100),
    lastResultBlockLevel: normalizeSyncDiagnosticText(
      value.lastResultBlockLevel,
      60
    ),
    lastResultAt: normalizePendingAutoSyncTimestamp(value.lastResultAt),
    sourceContextId: normalizeSyncDiagnosticText(value.sourceContextId, 160),
    sourceTabId: normalizeSyncDiagnosticText(value.sourceTabId, 120),
  };
  const storageVersion = Number(value.storageVersion);
  if (Number.isSafeInteger(storageVersion) && storageVersion > 0) {
    normalized.storageVersion = storageVersion;
  }
  if (
    Object.prototype.hasOwnProperty.call(value, "registrationClock") &&
    hasValidPendingForegroundRemoteSyncRegistrationClock(
      value.registrationClock
    )
  ) {
    normalized.registrationClock =
      normalizePendingForegroundRemoteSyncRegistrationClock(
        value.registrationClock
      );
  }
  return normalized;
};

const isSamePendingForegroundRemoteSyncRequest = (leftInput, rightInput) => {
  const left = normalizePendingForegroundRemoteSyncRequest(leftInput);
  const right = normalizePendingForegroundRemoteSyncRequest(rightInput);
  return Boolean(
    left &&
      right &&
      left.requestId === right.requestId &&
      left.remoteUpdatedAt === right.remoteUpdatedAt
  );
};

const getPendingForegroundRemoteSyncRecordKey = (requestId) =>
  `${PENDING_FOREGROUND_REMOTE_SYNC_RECORD_KEY_PREFIX}${encodeURIComponent(
      String(requestId || "")
    )}`;

const getPendingForegroundRemoteSyncTerminalKey = (requestId) =>
  `${PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX}${encodeURIComponent(
      String(requestId || "")
    )}`;

const getPendingForegroundRemoteSyncTerminalCandidateKey = (
  requestId,
  candidateId
) =>
  `${PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX}${encodeURIComponent(
      String(requestId || "")
    )}:candidate:${encodeURIComponent(String(candidateId || ""))}`;

let pendingForegroundRemoteSyncTerminalCandidateSequence = 0;

const createPendingForegroundRemoteSyncTerminalCandidateId = () =>
  `${SYNC_RUNTIME_CONTEXT_ID}_${Date.now()}_${
      ++pendingForegroundRemoteSyncTerminalCandidateSequence
    }_${Math.random().toString(36).slice(2, 8)}`;

const getPendingForegroundRemoteSyncTerminalKindPriority = (terminalKind) => {
  const normalizedKind = normalizeSyncDiagnosticText(terminalKind, 80);
  if (normalizedKind === "completed") {
    return 3;
  }
  if (normalizedKind === "cancelled") {
    return 2;
  }
  if (normalizedKind) {
    return 1;
  }
  return 0;
};

let pendingForegroundRemoteSyncRegistrationClock = 0;

const normalizePendingForegroundRemoteSyncRegistrationClock = (value) => {
  const normalized = Number(value);
  return Number.isSafeInteger(normalized) && normalized >= 0
    ? normalized
    : 0;
};

const hasValidPendingForegroundRemoteSyncRegistrationClock = (value) => {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && value.trim())
  ) {
    return false;
  }
  const normalized = Number(value);
  return Number.isSafeInteger(normalized) && normalized >= 0;
};

const readPendingForegroundRemoteSyncRecordEnvelope = (requestId) => {
  const normalizedRequestId = normalizeSyncDiagnosticText(requestId, 160);
  if (!normalizedRequestId) {
    return null;
  }
  const rawRecord = GM_getValue(
    getPendingForegroundRemoteSyncRecordKey(normalizedRequestId),
    null
  );
  const pending = normalizePendingForegroundRemoteSyncRequest(rawRecord);
  if (!pending || pending.requestId !== normalizedRequestId) {
    return null;
  }
  return {
    key: getPendingForegroundRemoteSyncRecordKey(normalizedRequestId),
    pending,
    hasRegistrationClock:
      hasValidPendingForegroundRemoteSyncRegistrationClock(
        rawRecord.registrationClock
      ),
    storageVersion: Number.isSafeInteger(Number(rawRecord.storageVersion))
      ? Number(rawRecord.storageVersion)
      : 0,
    registrationClock: normalizePendingForegroundRemoteSyncRegistrationClock(
      rawRecord.registrationClock
    ),
  };
};

const decodePendingForegroundRemoteSyncStoredId = (key, prefix) => {
  try {
    return decodeURIComponent(key.slice(prefix.length));
  } catch (_) {
    return "";
  }
};

const readPendingForegroundRemoteSyncTerminalEnvelope = (key) => {
  const rawTerminal = GM_getValue(key, null);
  const encodedSuffix = key.slice(
    PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX.length
  );
  const candidateSeparator = encodedSuffix.indexOf(":candidate:");
  const encodedRequestId =
    candidateSeparator >= 0
      ? encodedSuffix.slice(0, candidateSeparator)
      : encodedSuffix;
  const pending = normalizePendingForegroundRemoteSyncRequest(rawTerminal);
  const requestId = normalizeSyncDiagnosticText(
    rawTerminal?.requestId ||
      decodePendingForegroundRemoteSyncStoredId(
        `${PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX}${encodedRequestId}`,
        PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX
      ),
    160
  );
  if (!pending || !requestId || pending.requestId !== requestId) {
    return null;
  }
  return {
    key,
    pending,
    hasRegistrationClock:
      hasValidPendingForegroundRemoteSyncRegistrationClock(
        rawTerminal.registrationClock
      ),
    registrationClock:
      normalizePendingForegroundRemoteSyncRegistrationClock(
        rawTerminal.registrationClock
      ),
    registrationCreatedAt:
      normalizePendingAutoSyncTimestamp(pending.registrationCreatedAt),
    terminalAt: normalizePendingAutoSyncTimestamp(rawTerminal.terminalAt),
    terminalKind:
      normalizeSyncDiagnosticText(rawTerminal.terminalKind, 80) ||
      "completed",
    terminalReason:
      normalizeRemoteProbeText(rawTerminal.terminalReason, 160) || "",
    terminalCandidateId:
      normalizeSyncDiagnosticText(rawTerminal.terminalCandidateId, 160) ||
      (candidateSeparator >= 0
        ? decodePendingForegroundRemoteSyncStoredId(
            encodedSuffix.slice(candidateSeparator + ":candidate:".length),
            ""
          )
        : "canonical"),
  };
};

const comparePendingForegroundRemoteSyncTerminalCandidates = (
  left,
  right
) => {
  const leftClock = normalizePendingForegroundRemoteSyncRegistrationClock(
    left.registrationClock
  );
  const rightClock = normalizePendingForegroundRemoteSyncRegistrationClock(
    right.registrationClock
  );
  if (leftClock !== rightClock) {
    return rightClock - leftClock;
  }
  if (left.hasRegistrationClock !== right.hasRegistrationClock) {
    return left.hasRegistrationClock ? -1 : 1;
  }
  const leftRegistrationAt = normalizePendingAutoSyncTimestamp(
    left.registrationCreatedAt
  );
  const rightRegistrationAt = normalizePendingAutoSyncTimestamp(
    right.registrationCreatedAt
  );
  if (leftRegistrationAt !== rightRegistrationAt) {
    return rightRegistrationAt - leftRegistrationAt;
  }
  const leftPriority = getPendingForegroundRemoteSyncTerminalKindPriority(
    left.terminalKind
  );
  const rightPriority = getPendingForegroundRemoteSyncTerminalKindPriority(
    right.terminalKind
  );
  if (leftPriority !== rightPriority) {
    return rightPriority - leftPriority;
  }
  const leftIsCanonical =
    left.key === getPendingForegroundRemoteSyncTerminalKey(
      left.pending.requestId
    );
  const rightIsCanonical =
    right.key === getPendingForegroundRemoteSyncTerminalKey(
      right.pending.requestId
    );
  if (leftIsCanonical !== rightIsCanonical) {
    // The canonical key is only a compatibility mirror. Prefer the
    // immutable candidate evidence when both values describe the same
    // terminal write, so compaction cannot erase the fence that rejects a
    // late mirror write.
    return leftIsCanonical ? 1 : -1;
  }
  const leftDescriptor = [
    left.terminalKind,
    left.terminalReason,
    left.terminalCandidateId,
    left.key,
  ].join("\u0000");
  const rightDescriptor = [
    right.terminalKind,
    right.terminalReason,
    right.terminalCandidateId,
    right.key,
  ].join("\u0000");
  if (leftDescriptor === rightDescriptor) {
    return 0;
  }
  return leftDescriptor < rightDescriptor ? -1 : 1;
};

const mergePendingForegroundRemoteSyncTerminalCandidates = (candidates) => {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }
  const winner = [...candidates].sort(
    comparePendingForegroundRemoteSyncTerminalCandidates
  )[0];
  return {
    ...winner,
    keys: candidates.map((candidate) => candidate.key),
  };
};

const readPendingForegroundRemoteSyncRecordStore = () => {
  if (typeof GM_listValues !== "function") {
    return null;
  }
  let keys = [];
  try {
    keys = GM_listValues();
  } catch (_) {
    return null;
  }
  if (!Array.isArray(keys)) {
    return null;
  }
  const recordKeys = keys.filter(
    (key) =>
      typeof key === "string" &&
      key.startsWith(PENDING_FOREGROUND_REMOTE_SYNC_RECORD_KEY_PREFIX)
  );
  const terminalKeys = keys.filter(
    (key) =>
      typeof key === "string" &&
      key.startsWith(PENDING_FOREGROUND_REMOTE_SYNC_TERMINAL_KEY_PREFIX)
  );
  const records = recordKeys
    .map((key) =>
      readPendingForegroundRemoteSyncRecordEnvelope(
        decodePendingForegroundRemoteSyncStoredId(
          key,
          PENDING_FOREGROUND_REMOTE_SYNC_RECORD_KEY_PREFIX
        )
      )
    )
    .filter(Boolean);
  const terminalGroups = new Map();
  terminalKeys.forEach((key) => {
    const terminal = readPendingForegroundRemoteSyncTerminalEnvelope(key);
    if (!terminal) {
      return;
    }
    const group = terminalGroups.get(terminal.pending.requestId) || [];
    group.push(terminal);
    terminalGroups.set(terminal.pending.requestId, group);
  });
  const terminals = Array.from(terminalGroups.values())
    .map(mergePendingForegroundRemoteSyncTerminalCandidates)
    .filter(Boolean);
  return { records, terminals };
};

const readPendingForegroundRemoteSyncTerminalRecord = (requestId) => {
  const normalizedRequestId = normalizeSyncDiagnosticText(requestId, 160);
  if (!normalizedRequestId) {
    return null;
  }
  const canonicalKey = getPendingForegroundRemoteSyncTerminalKey(
    normalizedRequestId
  );
  const rawCanonicalTerminal = GM_getValue(canonicalKey, null);
  const store = readPendingForegroundRemoteSyncRecordStore();
  if (store) {
    return (
      store.terminals.find(
        (terminal) => terminal.pending.requestId === normalizedRequestId
      ) || null
    );
  }
  const terminal = readPendingForegroundRemoteSyncTerminalEnvelope(canonicalKey);
  if (!terminal || terminal.pending.requestId !== normalizedRequestId) {
    return null;
  }
  return {
    ...terminal,
    rawTerminal: rawCanonicalTerminal,
    keys: [terminal.key],
  };
};

const getPendingForegroundRemoteSyncCurrentMarker = () => {
  const marker = GM_getValue(
    PENDING_FOREGROUND_REMOTE_SYNC_CURRENT_KEY,
    null
  );
  if (!isObjectRecord(marker) || marker.kind !== "current") {
    return null;
  }
  return {
    requestId: normalizeSyncDiagnosticText(marker.requestId, 160),
    remoteUpdatedAt: normalizeRemoteProbeUpdatedAt(marker.remoteUpdatedAt),
    registeredAt: normalizeRemoteProbeTimestamp(marker.registeredAt),
    hasRegistrationClock:
      hasValidPendingForegroundRemoteSyncRegistrationClock(
        marker.registrationClock
      ),
    registrationClock:
      normalizePendingForegroundRemoteSyncRegistrationClock(
        marker.registrationClock
      ),
    registrationCreatedAt:
      normalizePendingAutoSyncTimestamp(marker.registrationCreatedAt) ||
      normalizeRemoteProbeTimestamp(marker.registeredAt),
  };
};

const comparePendingForegroundRemoteSyncRequestIds = (left, right) => {
  if (left === right) {
    return 0;
  }
  return left > right ? -1 : 1;
};

const comparePendingForegroundRemoteSyncCandidates = (left, right) => {
  const leftClock = normalizePendingForegroundRemoteSyncRegistrationClock(
    left.registrationClock
  );
  const rightClock = normalizePendingForegroundRemoteSyncRegistrationClock(
    right.registrationClock
  );
  if (left.pending.requestId === right.pending.requestId) {
    const leftIsTerminal = left.kind === "terminal";
    const rightIsTerminal = right.kind === "terminal";
    if (leftIsTerminal !== rightIsTerminal) {
      return leftIsTerminal ? -1 : 1;
    }
  }
  if (leftClock !== rightClock) {
    return rightClock - leftClock;
  }
  if (left.hasRegistrationClock !== right.hasRegistrationClock) {
    return left.hasRegistrationClock ? -1 : 1;
  }
  const leftRegistrationAt =
    normalizePendingAutoSyncTimestamp(
      left.pending.registrationCreatedAt
    ) || normalizePendingAutoSyncTimestamp(left.pending.createdAt);
  const rightRegistrationAt =
    normalizePendingAutoSyncTimestamp(
      right.pending.registrationCreatedAt
    ) || normalizePendingAutoSyncTimestamp(right.pending.createdAt);
  return (
    rightRegistrationAt - leftRegistrationAt ||
    comparePendingForegroundRemoteSyncRequestIds(
      left.pending.requestId,
      right.pending.requestId
    )
  );
};

const readPendingForegroundRemoteSyncCandidates = () => {
  const store = readPendingForegroundRemoteSyncRecordStore();
  if (!store) {
    return null;
  }
  const records = store.records.map((record) => ({
    ...record,
    kind: "record",
  }));
  const terminals = store.terminals.map((terminal) => ({
    ...terminal,
    kind: "terminal",
  }));
  return {
    store,
    records,
    terminals,
    candidates: [...records, ...terminals],
  };
};

const publishPendingForegroundRemoteSyncSignal = (
  eventType,
  pendingInput = null
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  if (!pending) {
    return false;
  }
  GM_setValue(PENDING_FOREGROUND_REMOTE_SYNC_KEY, {
    storageVersion: 2,
    eventType: normalizeSyncDiagnosticText(eventType, 40) || "updated",
    requestId: pending.requestId,
    remoteUpdatedAt: pending.remoteUpdatedAt,
    sourceContextId: pending.sourceContextId,
    sourceTabId: pending.sourceTabId,
    timestamp: Date.now(),
  });
  return true;
};

const getNextPendingForegroundRemoteSyncRegistrationClock = () => {
  const candidatesState = readPendingForegroundRemoteSyncCandidates();
  if (!candidatesState) {
    return null;
  }
  const currentMarker = getPendingForegroundRemoteSyncCurrentMarker();
  const maximumClock = candidatesState.candidates.reduce(
    (maximum, candidate) =>
      Math.max(
        maximum,
        normalizePendingForegroundRemoteSyncRegistrationClock(
          candidate.registrationClock
        )
      ),
    Math.max(
      pendingForegroundRemoteSyncRegistrationClock,
      normalizePendingForegroundRemoteSyncRegistrationClock(
        currentMarker?.registrationClock
      )
    )
  );
  const nextClock = maximumClock + 1;
  pendingForegroundRemoteSyncRegistrationClock = nextClock;
  return nextClock;
};

// A pending intent that can never be settled must be abandoned instead of
// retained. A v3 record without an immutable registrationClock refuses every
// later write, including its own terminal, so keeping it makes each foreground
// resume replay a full follow-up sync and re-arm the pending indicator forever.
const abandonUnsettleablePendingForegroundRemoteSyncRequest = (
  pendingInput
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  if (!pending?.requestId) {
    return false;
  }
  const recordKey = getPendingForegroundRemoteSyncRecordKey(
    pending.requestId
  );
  // Record the raw stored shape before deleting it: once the record is gone
  // this is the only way to tell a missing clock key from a present-but-invalid
  // clock value, and both normalize to "no identity".
  const rawRecord = GM_getValue(recordKey, null);
  const isPlainRecord = Boolean(rawRecord) && typeof rawRecord === "object";
  GM_deleteValue(recordKey);
  const currentMarker = getPendingForegroundRemoteSyncCurrentMarker();
  if (currentMarker?.requestId === pending.requestId) {
    GM_deleteValue(PENDING_FOREGROUND_REMOTE_SYNC_CURRENT_KEY);
  }
  recordSyncTraceEvent("foreground_pending_identity_abandoned", {
    scope: "foreground_probe",
    status: "ignored",
    message:
      "无法结算的前台远端待处理缺少不可变身份，已放弃该意图以避免无限重跑",
    details: {
      requestId: pending.requestId,
      remoteUpdatedAt: pending.remoteUpdatedAt,
      storageVersion: pending.storageVersion || 0,
      rawRecordKeys: isPlainRecord ? Object.keys(rawRecord) : [],
      rawHasRegistrationClockKey: isPlainRecord
        ? Object.prototype.hasOwnProperty.call(
            rawRecord,
            "registrationClock"
          )
        : false,
      rawRegistrationClockType: isPlainRecord
        ? typeof rawRecord.registrationClock
        : "missing",
      rawRegistrationClockValue: isPlainRecord
        ? rawRecord.registrationClock
        : null,
      registrationCreatedAt: pending.registrationCreatedAt,
      createdAt: pending.createdAt,
      lastSeenAt: pending.lastSeenAt,
      triggerSource: pending.triggerSource,
      sourceContextId: pending.sourceContextId,
    },
  });
  return true;
};

const writePendingForegroundRemoteSyncTerminalRecord = (
  pendingInput,
  { terminalKind = "completed", reason = "completed" } = {}
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  if (!pending || typeof GM_listValues !== "function") {
    return null;
  }
  const existingTerminal = readPendingForegroundRemoteSyncTerminalRecord(
    pending.requestId
  );
  if (existingTerminal) {
    return existingTerminal.pending;
  }
  const existingRecord = readPendingForegroundRemoteSyncRecordEnvelope(
    pending.requestId
  );
  const pendingRegistrationClock = Object.prototype.hasOwnProperty.call(
    pending,
    "registrationClock"
  )
    ? normalizePendingForegroundRemoteSyncRegistrationClock(
        pending.registrationClock
      )
    : 0;
  const existingRecordRegistrationClock = existingRecord?.hasRegistrationClock
    ? existingRecord.registrationClock
    : 0;
  const hasRegistrationClock =
    Object.prototype.hasOwnProperty.call(pending, "registrationClock") ||
    Boolean(existingRecord?.hasRegistrationClock);
  const isV3WithoutRegistrationIdentity =
    !hasRegistrationClock &&
    ((pending.storageVersion || 0) >= 3 ||
      (existingRecord?.storageVersion || 0) >= 3);
  if (isV3WithoutRegistrationIdentity) {
    recordSyncTraceEvent("foreground_pending_terminal_identity_missing", {
      scope: "foreground_probe",
      status: "failure",
      message: "v3 前台远端请求缺少不可变 registrationClock，拒绝写入不安全终态",
      details: {
        requestId: pending.requestId,
        remoteUpdatedAt: pending.remoteUpdatedAt,
        storageVersion: pending.storageVersion || existingRecord?.storageVersion || 0,
        terminalKind:
          normalizeSyncDiagnosticText(terminalKind, 80) || "completed",
      },
    });
    abandonUnsettleablePendingForegroundRemoteSyncRequest(pending);
    return null;
  }
  const registrationClock = Math.max(
    pendingRegistrationClock,
    existingRecordRegistrationClock
  );
  const terminalRecord = {
    kind: "terminal",
    ...pending,
    storageVersion: 3,
    registrationCreatedAt:
      existingRecord?.pending.registrationCreatedAt ||
      pending.registrationCreatedAt,
    terminalKind:
      normalizeSyncDiagnosticText(terminalKind, 80) || "completed",
    terminalReason: normalizeRemoteProbeText(reason, 160) || "completed",
    terminalAt: Date.now(),
  };
  if (hasRegistrationClock) {
    terminalRecord.registrationClock = registrationClock;
  }
  const terminalCandidateId =
    createPendingForegroundRemoteSyncTerminalCandidateId();
  terminalRecord.terminalCandidateId = terminalCandidateId;
  // Keep the exact v2/v3 terminal key as a compatibility mirror, but make
  // the candidate key immutable. Readers merge every candidate, so a late
  // weaker mirror write cannot erase a stronger terminal outcome.
  GM_setValue(
    getPendingForegroundRemoteSyncTerminalCandidateKey(
      pending.requestId,
      terminalCandidateId
    ),
    terminalRecord
  );
  GM_setValue(
    getPendingForegroundRemoteSyncTerminalKey(pending.requestId),
    terminalRecord
  );
  publishPendingForegroundRemoteSyncSignal(
    terminalRecord.terminalKind,
    pending
  );
  return pending;
};

const writePendingForegroundRemoteSyncRecord = (
  pendingInput,
  { registerCurrent = false, eventType = "updated" } = {}
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  if (!pending) {
    return null;
  }
  if (typeof GM_listValues !== "function") {
    recordSyncTraceEvent("foreground_pending_storage_unsupported", {
      scope: "foreground_probe",
      status: "failure",
      message: "缺少 GM_listValues，拒绝使用不安全的前台远端共享读改写",
      details: {
        requestId: pending.requestId,
        remoteUpdatedAt: pending.remoteUpdatedAt,
        registerCurrent,
      },
    });
    return null;
  }
  if (readPendingForegroundRemoteSyncTerminalRecord(pending.requestId)) {
    recordSyncTraceEvent("foreground_pending_write_ignored_terminal", {
      scope: "foreground_probe",
      status: "ignored",
      message: "已完成或取消的前台远端请求拒绝迟到写入",
      details: {
        requestId: pending.requestId,
        remoteUpdatedAt: pending.remoteUpdatedAt,
        eventType,
      },
    });
    return null;
  }
  const existingRecord = readPendingForegroundRemoteSyncRecordEnvelope(
    pending.requestId
  );
  const pendingRegistrationClock = Object.prototype.hasOwnProperty.call(
    pending,
    "registrationClock"
  )
    ? normalizePendingForegroundRemoteSyncRegistrationClock(
        pending.registrationClock
      )
    : 0;
  const existingRecordRegistrationClock = existingRecord?.hasRegistrationClock
    ? existingRecord.registrationClock
    : 0;
  const hasPendingRegistrationClock = Object.prototype.hasOwnProperty.call(
    pending,
    "registrationClock"
  );
  if (
    !registerCurrent &&
    !hasPendingRegistrationClock &&
    !existingRecord?.hasRegistrationClock &&
    ((pending.storageVersion || 0) >= 3 ||
      (existingRecord?.storageVersion || 0) >= 3)
  ) {
    recordSyncTraceEvent("foreground_pending_record_identity_missing", {
      scope: "foreground_probe",
      status: "failure",
      message: "v3 前台远端请求缺少不可变 registrationClock，拒绝写入不安全 mutable record",
      details: {
        requestId: pending.requestId,
        remoteUpdatedAt: pending.remoteUpdatedAt,
        storageVersion: pending.storageVersion || existingRecord?.storageVersion || 0,
        eventType,
      },
    });
    abandonUnsettleablePendingForegroundRemoteSyncRequest(pending);
    return null;
  }
  const hasRegistrationClock =
    registerCurrent ||
    hasPendingRegistrationClock ||
    Boolean(existingRecord?.hasRegistrationClock);
  // A record promoted from a pre-v3 shape must receive an immutable identity in
  // the same write. Stamping storageVersion 3 without a registrationClock made
  // the record permanently unsettleable, because the guards above refuse every
  // later mutable write and every terminal for it.
  const registrationClock = hasRegistrationClock
    ? registerCurrent
      ? getNextPendingForegroundRemoteSyncRegistrationClock()
      : Math.max(pendingRegistrationClock, existingRecordRegistrationClock)
    : getNextPendingForegroundRemoteSyncRegistrationClock();
  if (registrationClock === null) {
    return null;
  }
  const storedRecord = {
    ...pending,
    storageVersion: 3,
    registrationClock,
    registrationCreatedAt:
      registerCurrent
        ? pending.registrationCreatedAt
        : existingRecord?.pending.registrationCreatedAt ||
          pending.registrationCreatedAt,
  };
  GM_setValue(
    getPendingForegroundRemoteSyncRecordKey(pending.requestId),
    storedRecord
  );
  if (registerCurrent) {
    GM_setValue(PENDING_FOREGROUND_REMOTE_SYNC_CURRENT_KEY, {
      storageVersion: 3,
      version: 1,
      kind: "current",
      requestId: pending.requestId,
      remoteUpdatedAt: pending.remoteUpdatedAt,
      registeredAt: pending.createdAt,
      registrationCreatedAt: pending.registrationCreatedAt,
      registrationClock,
    });
  }
  publishPendingForegroundRemoteSyncSignal(eventType, pending);
  return normalizePendingForegroundRemoteSyncRequest(storedRecord);
};

const prunePendingForegroundRemoteSyncRecords = (now = Date.now()) => {
  const candidatesState = readPendingForegroundRemoteSyncCandidates();
  if (!candidatesState) {
    return;
  }
  const cutoff = (normalizeRemoteProbeTimestamp(now) || Date.now()) -
    PENDING_FOREGROUND_REMOTE_SYNC_RECORD_RETENTION_MS;
  const selectedPending = getPendingForegroundRemoteSyncRequest();
  candidatesState.store.records.forEach((record) => {
    if (record.pending.requestId === selectedPending?.requestId) {
      return;
    }
    const lastActivityAt = Math.max(
      record.pending.createdAt || 0,
      record.pending.lastSeenAt || 0,
      record.pending.lastAttemptAt || 0,
      record.pending.lastResultAt || 0
    );
    if (lastActivityAt > 0 && lastActivityAt < cutoff) {
      GM_deleteValue(record.key);
    }
  });
  const terminalWinner = [...candidatesState.terminals].sort(
    comparePendingForegroundRemoteSyncCandidates
  )[0];
  const protectedTerminalKeys = new Set(
    terminalWinner
      ? [
          terminalWinner.key,
          getPendingForegroundRemoteSyncTerminalKey(
            terminalWinner.pending.requestId
          ),
        ]
      : []
  );
  candidatesState.store.terminals.forEach((terminal) => {
    (terminal.keys || [terminal.key]).forEach((key) => {
      if (!protectedTerminalKeys.has(key)) {
        GM_deleteValue(key);
      }
    });
  });
};

const clearForegroundRemoteSyncRetryIfBoundTo = (pendingInput = null) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  const ownerToken = foregroundRemoteSyncRetryOwnerToken;
  if (
    !pending ||
    !ownerToken ||
    !ownerToken.requestId ||
    pending.requestId !== ownerToken.requestId ||
    pending.remoteUpdatedAt !== ownerToken.remoteUpdatedAt
  ) {
    return false;
  }
  clearForegroundRemoteSyncRetry(ownerToken);
  return true;
};

const getPendingForegroundRemoteSyncRequest = () => {
  const candidatesState = readPendingForegroundRemoteSyncCandidates();
  const currentMarker = getPendingForegroundRemoteSyncCurrentMarker();
  if (candidatesState) {
    const { candidates } = candidatesState;
    if (candidates.length > 0) {
      const hasRegistrationMetadata = candidates.some(
        (candidate) => candidate.hasRegistrationClock
      );
      const selected = candidates
        .filter((candidate) =>
          !hasRegistrationMetadata && currentMarker?.requestId
            ? candidate.pending.requestId === currentMarker.requestId
            : true
        )
        .sort(comparePendingForegroundRemoteSyncCandidates)[0] ||
        candidates.sort(comparePendingForegroundRemoteSyncCandidates)[0];
      if (selected?.kind === "terminal") {
        return null;
      }
      return selected?.pending || null;
    }
    if (currentMarker?.requestId) {
      return null;
    }
    const legacyMirror = GM_getValue(PENDING_FOREGROUND_REMOTE_SYNC_KEY, null);
    if (legacyMirror?.storageVersion === 2) {
      return null;
    }
    return normalizePendingForegroundRemoteSyncRequest(legacyMirror);
  }

  // GM_listValues is required for the v2/v3 multi-record authority. A
  // missing capability must fail closed instead of silently returning a
  // possibly stale marker as if it were a compare-and-swap result.
  if (currentMarker?.requestId) {
    return null;
  }
  const legacyMirror = GM_getValue(PENDING_FOREGROUND_REMOTE_SYNC_KEY, null);
  if (legacyMirror?.storageVersion === 2) {
    return null;
  }
  return normalizePendingForegroundRemoteSyncRequest(legacyMirror);
};

const isTerminalForegroundRemoteSyncSoftBlock = (pendingInput = null) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  return Boolean(
    pending &&
      pending.lastResultStatus === "blocked" &&
      pending.lastResultBlockLevel === "soft" &&
      pending.lastResultReason &&
      !isForegroundProbeRetryableSoftBlockReason(pending.lastResultReason)
  );
};

const getForegroundRemoteSyncMutationIgnore = (current, latest) => {
  const terminal = current?.requestId
    ? readPendingForegroundRemoteSyncTerminalRecord(current.requestId)
    : null;
  return {
    reason: terminal
      ? "cancelled_foreground_remote_sync"
      : "newer_pending_foreground_remote_sync",
    message: terminal
      ? "旧前台远端结果已被取消或完成终态拒绝，新请求仍按权威状态处理"
      : "旧前台远端结果已忽略，新请求仍保留",
    terminalKind: terminal?.terminalKind || "",
    requestId: latest?.requestId || "",
    remoteUpdatedAt: latest?.remoteUpdatedAt || "",
  };
};

const clearPendingForegroundRemoteSyncSoftBlock = (
  reason = "local_state_changed"
) => {
  const current = getPendingForegroundRemoteSyncRequest();
  if (!isTerminalForegroundRemoteSyncSoftBlock(current)) {
    return { status: "skipped", reason: "no_foreground_soft_block" };
  }
  const next = {
    ...current,
    lastResultStatus: "",
    lastResultReason: "",
    lastResultAction: "",
    lastResultBlockLevel: "",
    lastResultAt: 0,
    lastAttemptAt: 0,
    lastSeenAt: Date.now(),
  };
  writePendingForegroundRemoteSyncRecord(next, {
    eventType: "soft_block_cleared",
  });
  const latest = getPendingForegroundRemoteSyncRequest();
  if (!isSamePendingForegroundRemoteSyncRequest(latest, current)) {
    const ignored = getForegroundRemoteSyncMutationIgnore(current, latest);
    recordSyncTraceEvent("foreground_pending_soft_block_clear_ignored", {
      scope: "foreground_probe",
      status: "retained",
      message: ignored.message,
      details: {
        requestId: current.requestId,
        remoteUpdatedAt: current.remoteUpdatedAt,
        retainedRequestId: ignored.requestId,
        retainedRemoteUpdatedAt: ignored.remoteUpdatedAt,
        terminalKind: ignored.terminalKind,
        reason: normalizeRemoteProbeText(reason, 120) || "local_state_changed",
      },
    });
    return {
      status: "ignored",
      reason: ignored.reason,
      requestId: ignored.requestId,
      remoteUpdatedAt: ignored.remoteUpdatedAt,
    };
  }
  clearForegroundFollowUpSoftBlock();
  clearForegroundRemoteSyncRetryIfBoundTo(current);
  if (
    !foregroundRemoteSyncRecoveryRequestId ||
    foregroundRemoteSyncRecoveryRequestId === current.requestId
  ) {
    clearForegroundRemoteSyncRecovery();
  }
  recordSyncTraceEvent("foreground_pending_soft_block_cleared", {
    scope: "foreground_probe",
    status: "cleared",
    message: "前台远端待处理的 soft block 已因新本地事实解除",
    details: {
      reason: normalizeRemoteProbeText(reason, 120) || "local_state_changed",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
      previousBlockReason: current.lastResultReason,
      previousBlockAt: current.lastResultAt || 0,
    },
  });
  return {
    status: "cleared",
    reason: normalizeRemoteProbeText(reason, 120) || "local_state_changed",
    requestId: current.requestId,
    remoteUpdatedAt: current.remoteUpdatedAt,
  };
};

const markPendingForegroundRemoteSyncAttempt = (expectedInput = null) => {
  const current = getPendingForegroundRemoteSyncRequest();
  const expected = normalizePendingForegroundRemoteSyncRequest(expectedInput);
  if (
    !current ||
    (expected && !isSamePendingForegroundRemoteSyncRequest(current, expected))
  ) {
    return {
      status: "retained",
      reason: "newer_pending_foreground_remote_sync",
      requestId: current?.requestId || "",
      remoteUpdatedAt: current?.remoteUpdatedAt || "",
    };
  }
  const attemptAt = Date.now();
  const next = {
    ...current,
    lastAttemptAt: attemptAt,
    lastResultStatus: "running",
    lastResultReason: "",
    lastResultAction: "",
    lastResultBlockLevel: "",
    lastResultAt: 0,
  };
  writePendingForegroundRemoteSyncRecord(next, {
    eventType: "attempt_started",
  });
  const latest = getPendingForegroundRemoteSyncRequest();
  if (!isSamePendingForegroundRemoteSyncRequest(latest, current)) {
    const ignored = getForegroundRemoteSyncMutationIgnore(current, latest);
    recordSyncTraceEvent("foreground_pending_attempt_ignored", {
      scope: "foreground_probe",
      status: "retained",
      message: ignored.message,
      details: {
        requestId: current.requestId,
        remoteUpdatedAt: current.remoteUpdatedAt,
        retainedRequestId: ignored.requestId,
        retainedRemoteUpdatedAt: ignored.remoteUpdatedAt,
        terminalKind: ignored.terminalKind,
      },
    });
    return {
      status: "ignored",
      reason: ignored.reason,
      requestId: ignored.requestId,
      remoteUpdatedAt: ignored.remoteUpdatedAt,
    };
  }
  recordSyncTraceEvent("foreground_pending_attempt_started", {
    scope: "foreground_probe",
    status: "running",
    message: "前台远端待处理开始一次执行尝试",
    details: {
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
      reason: current.reason,
      triggerSource: current.triggerSource,
      lastAttemptAt: attemptAt,
    },
    timestamp: attemptAt,
    repeatKey: [
      "foreground_pending_attempt_started",
      current.requestId,
      current.remoteUpdatedAt,
    ].join(":"),
  });
  return {
    status: "marked",
    reason: "foreground_remote_sync_attempt_started",
    requestId: current.requestId,
    remoteUpdatedAt: current.remoteUpdatedAt,
  };
};

const recordForegroundPendingSoftBlockSuppressed = (
  pendingInput = null,
  {
    source = "foreground_recovery",
    triggerSource = "",
    now = Date.now(),
  } = {}
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  if (!isTerminalForegroundRemoteSyncSoftBlock(pending)) {
    return false;
  }
  recordSyncTraceEvent("foreground_pending_recovery_suppressed", {
    scope: "foreground_probe",
    status: "blocked",
    message: "前台远端待处理已 soft block，等待本地或云端出现新事实",
    details: {
      reason: FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON,
      source: normalizeSyncDiagnosticText(source, 80),
      triggerSource: normalizeSyncTriggerSource(triggerSource) || "",
      requestId: pending.requestId,
      remoteUpdatedAt: pending.remoteUpdatedAt,
      blockReason: pending.lastResultReason,
      blockAction: pending.lastResultAction,
      blockLevel: pending.lastResultBlockLevel,
      blockAt: pending.lastResultAt || 0,
      lastAttemptAt: pending.lastAttemptAt || 0,
      lastSeenAt: pending.lastSeenAt || 0,
    },
    timestamp: normalizeRemoteProbeTimestamp(now) || Date.now(),
    repeatKey: [
      "foreground_pending_recovery_suppressed",
      pending.requestId,
      pending.remoteUpdatedAt,
      pending.lastResultReason,
    ].join(":"),
  });
  return true;
};

const markPendingForegroundRemoteSyncRequest = ({
  reason = "remote_probe_changed",
  triggerSource = SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
  remoteUpdatedAt = null,
  now = Date.now(),
} = {}) => {
  const normalizedRemoteUpdatedAt =
    normalizeRemoteProbeUpdatedAt(remoteUpdatedAt);
  if (!normalizedRemoteUpdatedAt) {
    return null;
  }
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  const existing = getPendingForegroundRemoteSyncRequest();
  clearForegroundRemoteSyncRetryIfBoundTo(existing);
  const nextRequest = {
    version: 1,
    requestId: createPendingForegroundRemoteSyncRequestId(normalizedNow),
    reason:
      normalizeRemoteProbeText(reason, 120) ||
      existing?.reason ||
      "remote_probe_changed",
    triggerSource:
      normalizeSyncTriggerSource(triggerSource) ||
      existing?.triggerSource ||
      SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
    remoteUpdatedAt: normalizedRemoteUpdatedAt,
    createdAt: normalizedNow,
    registrationCreatedAt: normalizedNow,
    lastSeenAt: normalizedNow,
    lastAttemptAt: 0,
    lastResultStatus: "",
    lastResultReason: "",
    lastResultAction: "",
    lastResultBlockLevel: "",
    lastResultAt: 0,
    sourceContextId: SYNC_RUNTIME_CONTEXT_ID,
    sourceTabId: getSyncRuntimeTabLineageId(),
  };
  const storedRequest = writePendingForegroundRemoteSyncRecord(nextRequest, {
    registerCurrent: true,
    eventType: "registered",
  });
  if (!storedRequest) {
    recordSyncTraceEvent("foreground_pending_registration_failed", {
      scope: "foreground_probe",
      status: "failure",
      message: "前台远端待处理注册因共享存储能力不足而停止",
      details: {
        requestId: nextRequest.requestId,
        remoteUpdatedAt: nextRequest.remoteUpdatedAt,
      },
    });
    return null;
  }
  prunePendingForegroundRemoteSyncRecords(normalizedNow);
  const authoritative = getPendingForegroundRemoteSyncRequest();
  if (!isSamePendingForegroundRemoteSyncRequest(authoritative, nextRequest)) {
    recordSyncTraceEvent("foreground_pending_registration_ignored", {
      scope: "foreground_probe",
      status: "retained",
      message: "迟到的前台远端旧注册已忽略，新请求仍保留",
      details: {
        requestId: nextRequest.requestId,
        remoteUpdatedAt: nextRequest.remoteUpdatedAt,
        retainedRequestId: authoritative?.requestId || "",
        retainedRemoteUpdatedAt: authoritative?.remoteUpdatedAt || "",
      },
    });
  } else {
    setAutoSyncIndicatorPendingState(
      AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
      "foreground_remote_update_pending",
      { operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC }
    );
  }
  return storedRequest;
};

const clearPendingForegroundRemoteSyncRequest = (
  expectedRequest = null,
  reason = "completed",
  { terminalKind = "completed" } = {}
) => {
  const current = getPendingForegroundRemoteSyncRequest();
  if (!current) {
    return { status: "skipped", reason: "no_pending_foreground_remote_sync" };
  }
  const expected = normalizePendingForegroundRemoteSyncRequest(expectedRequest);
  if (
    expected &&
    ((expected.requestId && expected.requestId !== current.requestId) ||
      (expected.remoteUpdatedAt &&
        expected.remoteUpdatedAt !== current.remoteUpdatedAt))
  ) {
    return {
      status: "retained",
      reason: "newer_pending_foreground_remote_sync",
      requestId: current.requestId,
    };
  }
  const terminal = writePendingForegroundRemoteSyncTerminalRecord(current, {
    terminalKind,
    reason,
  });
  if (!terminal) {
    recordSyncTraceEvent("foreground_pending_terminal_write_failed", {
      scope: "foreground_probe",
      status: "failure",
      message: "前台远端待处理无法写入取消或完成终态，保留原请求",
      details: {
        requestId: current.requestId,
        remoteUpdatedAt: current.remoteUpdatedAt,
        terminalKind,
        reason: normalizeRemoteProbeText(reason, 120) || "completed",
      },
    });
    return {
      status: "failure",
      reason: "foreground_pending_terminal_write_failed",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
    };
  }
  GM_deleteValue(
    getPendingForegroundRemoteSyncRecordKey(current.requestId)
  );
  GM_deleteValue(PENDING_FOREGROUND_REMOTE_SYNC_KEY);

  const pendingAfterDelete = getPendingForegroundRemoteSyncRequest();
  if (pendingAfterDelete) {
    recordSyncTraceEvent("foreground_pending_clear_race_retained", {
      scope: "foreground_probe",
      status: "retained",
      message: "清理旧前台远端待处理时检测到并发写入，已保留较新请求",
      details: {
        requestId: current.requestId,
        remoteUpdatedAt: current.remoteUpdatedAt,
        retainedRequestId: pendingAfterDelete.requestId,
        retainedRemoteUpdatedAt: pendingAfterDelete.remoteUpdatedAt,
        sourceContextId: pendingAfterDelete.sourceContextId,
        sourceTabId: pendingAfterDelete.sourceTabId,
      },
    });
    return {
      status: "retained",
      reason: "concurrent_pending_foreground_remote_sync",
      requestId: pendingAfterDelete.requestId,
      remoteUpdatedAt: pendingAfterDelete.remoteUpdatedAt,
    };
  }

  let recoveredPending = null;
  if (expected) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const latestProbeInfo = getLastRemoteProbeInfo();
      const latestRemoteUpdatedAt = normalizeRemoteProbeUpdatedAt(
        latestProbeInfo.lastObservedRemoteUpdatedAt
      );
      const latestObservedAt = normalizeRemoteProbeTimestamp(
        latestProbeInfo.lastObservedAt
      );
      if (
        !latestRemoteUpdatedAt ||
        latestObservedAt <= current.lastSeenAt ||
        (recoveredPending?.remoteUpdatedAt === latestRemoteUpdatedAt &&
          recoveredPending?.lastSeenAt === latestObservedAt)
      ) {
        break;
      }
      recoveredPending = markPendingForegroundRemoteSyncRequest({
        reason: "concurrent_remote_probe_recovery",
        triggerSource: current.triggerSource,
        remoteUpdatedAt: latestRemoteUpdatedAt,
        now: latestObservedAt,
      });
    }
  }
  if (recoveredPending) {
    recordSyncTraceEvent("foreground_pending_clear_race_recovered", {
      scope: "foreground_probe",
      status: "retained",
      message: "清理旧前台远端待处理时发现更新的远端观测，已重建待处理请求",
      details: {
        requestId: current.requestId,
        remoteUpdatedAt: current.remoteUpdatedAt,
        recoveredRequestId: recoveredPending.requestId,
        recoveredRemoteUpdatedAt: recoveredPending.remoteUpdatedAt,
        recoveredObservedAt: recoveredPending.lastSeenAt,
      },
    });
    return {
      status: "retained",
      reason: "concurrent_remote_probe_recovered",
      requestId: recoveredPending.requestId,
      remoteUpdatedAt: recoveredPending.remoteUpdatedAt,
    };
  }

  clearForegroundRemoteSyncRetryIfBoundTo(current);
  clearForegroundRemoteSyncRecovery();
  refreshAutoSyncIndicatorRuntimeDisplay(
    "foreground_remote_sync_pending_cleared"
  );
  return {
    status: "cleared",
    reason: normalizeRemoteProbeText(reason, 120) || "completed",
    requestId: current.requestId,
    remoteUpdatedAt: current.remoteUpdatedAt,
  };
};

const shouldRetainPendingForegroundRemoteSyncResult = (result) =>
  !isObjectRecord(result) || result.status !== "success";

const settlePendingForegroundRemoteSyncRequest = (
  expectedRequest = null,
  result = null
) => {
  const current = getPendingForegroundRemoteSyncRequest();
  if (!current) {
    return { status: "skipped", reason: "no_pending_foreground_remote_sync" };
  }
  const expected = normalizePendingForegroundRemoteSyncRequest(expectedRequest);
  if (
    expected &&
    !isSamePendingForegroundRemoteSyncRequest(current, expected)
  ) {
    return {
      status: "retained",
      reason: "newer_pending_foreground_remote_sync",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
    };
  }
  if (shouldRetainPendingForegroundRemoteSyncResult(result)) {
    const normalizedStatus =
      normalizeSyncDiagnosticText(result?.status, 80) || "unknown";
    const normalizedReason = normalizeRemoteProbeText(
      result?.reason,
      160
    );
    const normalizedAction = normalizeSyncDiagnosticText(
      result?.action,
      100
    );
    const normalizedBlockLevel = normalizeSyncDiagnosticText(
      result?.blockLevel,
      60
    );
    const resultAt = Date.now();
    const next = {
      ...current,
      lastAttemptAt: resultAt,
      lastResultStatus: normalizedStatus,
      lastResultReason: normalizedReason,
      lastResultAction: normalizedAction,
      lastResultBlockLevel: normalizedBlockLevel,
      lastResultAt: resultAt,
    };
    writePendingForegroundRemoteSyncRecord(next, {
      eventType: "settled",
    });
    const latest = getPendingForegroundRemoteSyncRequest();
    if (!isSamePendingForegroundRemoteSyncRequest(latest, current)) {
      const ignored = getForegroundRemoteSyncMutationIgnore(current, latest);
      recordSyncTraceEvent("foreground_pending_result_ignored", {
        scope: "foreground_probe",
        status: "retained",
        message: ignored.message,
        details: {
          requestId: current.requestId,
          remoteUpdatedAt: current.remoteUpdatedAt,
          resultStatus: normalizedStatus,
          resultReason: normalizedReason,
          retainedRequestId: ignored.requestId,
          retainedRemoteUpdatedAt: ignored.remoteUpdatedAt,
          terminalKind: ignored.terminalKind,
        },
      });
      return {
        status: "ignored",
        reason: ignored.reason,
        requestId: ignored.requestId,
        remoteUpdatedAt: ignored.remoteUpdatedAt,
      };
    }
    if (isTerminalForegroundRemoteSyncSoftBlock(next)) {
      recordForegroundPendingSoftBlockSuppressed(next, {
        source: "followup_result",
        triggerSource: current.triggerSource,
      });
    }
    return {
      status: "retained",
      reason: isTerminalForegroundRemoteSyncSoftBlock(next)
        ? FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON
        : "foreground_remote_sync_retryable",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
    };
  }
  return clearPendingForegroundRemoteSyncRequest(
    expectedRequest || current,
    result?.reason || result?.status || "completed"
  );
};

const getForegroundRemoteSyncCompletionDisposition = (
  pendingBeforeSync = null,
  pendingSettlement = null
) => {
  if (!pendingBeforeSync) {
    return "unbound";
  }
  if (
    pendingSettlement?.status === "skipped" &&
    pendingSettlement.reason === "no_pending_foreground_remote_sync"
  ) {
    return "cancelled";
  }
  if (
    pendingSettlement?.status === "ignored" &&
    pendingSettlement.reason === "cancelled_foreground_remote_sync"
  ) {
    return "cancelled";
  }
  if (
    ["ignored", "retained"].includes(pendingSettlement?.status) &&
    [
      "newer_pending_foreground_remote_sync",
      "concurrent_pending_foreground_remote_sync",
      "concurrent_remote_probe_recovered",
    ].includes(pendingSettlement.reason)
  ) {
    return "superseded";
  }
  return "current";
};

const isForegroundRemoteSyncCompletionCancelled = (
  pendingBeforeSync = null,
  pendingSettlement = null
) =>
  getForegroundRemoteSyncCompletionDisposition(
    pendingBeforeSync,
    pendingSettlement
  ) === "cancelled";

const isForegroundRemoteSyncCompletionStale = (
  pendingBeforeSync = null,
  pendingSettlement = null
) => {
  if (
    isForegroundRemoteSyncCompletionCancelled(
      pendingBeforeSync,
      pendingSettlement
    )
  ) {
    return true;
  }
  return (
    getForegroundRemoteSyncCompletionDisposition(
      pendingBeforeSync,
      pendingSettlement
    ) === "superseded"
  );
};

const recordForegroundRemoteSyncResultPhaseSkipped = ({
  source,
  pendingBeforeSync,
  pendingSettlement,
}) => {
  const disposition = getForegroundRemoteSyncCompletionDisposition(
    pendingBeforeSync,
    pendingSettlement
  );
  recordSyncTraceEvent("foreground_result_phase_skipped", {
    scope: "foreground_probe",
    status: "ignored",
    message:
      disposition === "cancelled"
        ? "已取消或完成终态的旧前台结果不再进入 Result Phase"
        : "已被新请求取代的旧前台结果不再进入 Result Phase",
    details: {
      source: normalizeSyncDiagnosticText(source, 80) || "foreground",
      disposition,
      requestId: pendingBeforeSync?.requestId || "",
      remoteUpdatedAt: pendingBeforeSync?.remoteUpdatedAt || "",
      settlementStatus: pendingSettlement?.status || "",
      settlementReason: pendingSettlement?.reason || "",
      retainedRequestId: pendingSettlement?.requestId || "",
      retainedRemoteUpdatedAt: pendingSettlement?.remoteUpdatedAt || "",
    },
  });
  return disposition;
};

const isPendingForegroundRemoteSyncCovered = (
  pendingInput = null,
  expectedRequestInput = null
) => {
  const pending = normalizePendingForegroundRemoteSyncRequest(pendingInput);
  const expectedRequest = normalizePendingForegroundRemoteSyncRequest(
    expectedRequestInput
  );
  if (
    !pending ||
    !expectedRequest ||
    !isSamePendingForegroundRemoteSyncRequest(pending, expectedRequest)
  ) {
    return false;
  }
  const baseline = getSyncBaselineState();
  const probeInfo = getLastRemoteProbeInfo();
  return [
    normalizeRemoteProbeUpdatedAt(baseline?.remoteUpdatedAt),
    normalizeRemoteProbeUpdatedAt(probeInfo.lastSyncedRemoteUpdatedAt),
  ].some((coveredRemoteUpdatedAt) =>
    coveredRemoteUpdatedAt === pending.remoteUpdatedAt
  );
};

const settlePendingForegroundRemoteSyncRequestIfCovered = (
  expectedRequestInput = null,
  reason = "baseline_covered"
) => {
  const expectedRequest = normalizePendingForegroundRemoteSyncRequest(
    expectedRequestInput
  );
  const current = getPendingForegroundRemoteSyncRequest();
  if (!current) {
    return { status: "skipped", reason: "no_pending_foreground_remote_sync" };
  }
  if (
    !expectedRequest ||
    !isSamePendingForegroundRemoteSyncRequest(current, expectedRequest)
  ) {
    return {
      status: "retained",
      reason: "newer_pending_foreground_remote_sync",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
    };
  }
  if (!isPendingForegroundRemoteSyncCovered(current, expectedRequest)) {
    return {
      status: "retained",
      reason: "baseline_does_not_cover_foreground_remote_sync",
      requestId: current.requestId,
      remoteUpdatedAt: current.remoteUpdatedAt,
    };
  }
  return clearPendingForegroundRemoteSyncRequest(expectedRequest, reason);
};

const clearForegroundRemoteSyncRecovery = () => {
  if (foregroundRemoteSyncRecoveryTimer) {
    clearTimeout(foregroundRemoteSyncRecoveryTimer);
    foregroundRemoteSyncRecoveryTimer = null;
  }
  foregroundRemoteSyncRecoveryDueAt = 0;
  foregroundRemoteSyncRecoveryRequestId = "";
};

const s1pCancelPendingForegroundRemoteSyncForDisabledSetting = (
  reason = "sync_disabled"
) => {
  const normalizedReason =
    normalizeRemoteProbeText(reason, 120) || "sync_disabled";
  clearForegroundRemoteSyncRecovery();
  clearForegroundRemoteSyncRetryForCurrentOwner();
  const pending = getPendingForegroundRemoteSyncRequest();
  if (!pending) {
    refreshAutoSyncIndicatorRuntimeDisplay(
      "foreground_remote_sync_disabled"
    );
    return {
      status: "skipped",
      reason: "no_pending_foreground_remote_sync",
    };
  }

  const result = clearPendingForegroundRemoteSyncRequest(
    null,
    normalizedReason,
    { terminalKind: "cancelled" }
  );
  clearForegroundRemoteSyncRecovery();
  refreshAutoSyncIndicatorRuntimeDisplay("foreground_remote_sync_disabled");
  recordSyncTraceEvent("foreground_pending_cancelled_by_settings", {
    scope: "foreground_probe",
    status: result.status,
    message: "同步设置已关闭，已取消前台远端待处理意图",
    details: {
      reason: normalizedReason,
      requestId: pending.requestId,
      remoteUpdatedAt: pending.remoteUpdatedAt,
    },
  });
  return result;
};

const getForegroundRemoteSyncRecoveryRemainingMs = (
  now = Date.now()
) => {
  if (!foregroundRemoteSyncRecoveryDueAt) {
    return 0;
  }
  return Math.max(
    0,
    foregroundRemoteSyncRecoveryDueAt -
      (normalizeRemoteProbeTimestamp(now) || Date.now())
  );
};

const scheduleForegroundRemoteSyncRecovery = (
  pendingInput = null,
  options = {}
) => {
  const pending =
    normalizePendingForegroundRemoteSyncRequest(pendingInput) ||
    getPendingForegroundRemoteSyncRequest();
  if (!pending) {
    return { status: "skipped", reason: "no_pending_foreground_remote_sync" };
  }
  if (document.visibilityState !== "visible") {
    return { status: "suppressed", reason: "document_hidden" };
  }
  if (isTerminalForegroundRemoteSyncSoftBlock(pending)) {
    clearForegroundRemoteSyncRecovery();
    recordForegroundPendingSoftBlockSuppressed(pending, {
      source: "recovery_schedule",
      triggerSource: pending.triggerSource,
      now: options.now,
    });
    refreshAutoSyncIndicatorRuntimeDisplay(
      "foreground_soft_block_waiting_for_change"
    );
    return {
      status: "blocked",
      reason: FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON,
      requestId: pending.requestId,
      remoteUpdatedAt: pending.remoteUpdatedAt,
      blockReason: pending.lastResultReason,
      blockAction: pending.lastResultAction,
      blockAt: pending.lastResultAt || 0,
    };
  }

  const now = normalizeRemoteProbeTimestamp(options.now) || Date.now();
  const activeLock = getActiveSyncLockSnapshot(now);
  const preferredDelayMs = Math.max(
    0,
    Math.floor(Number(options.preferredDelayMs) || 0)
  );
  const lockDelayMs = activeLock
    ? activeLock.remainingMs + FOREGROUND_REMOTE_SYNC_RECOVERY_LOCK_BUFFER_MS
    : 0;
  const delayMs = Math.max(
    lockDelayMs,
    preferredDelayMs || FOREGROUND_REMOTE_SYNC_RECOVERY_DELAY_MS
  );

  if (
    foregroundRemoteSyncRecoveryTimer &&
    foregroundRemoteSyncRecoveryRequestId === pending.requestId
  ) {
    return {
      status: "already_scheduled",
      reason: "pending_foreground_remote_sync_recovery",
      retryAfterMs: getForegroundRemoteSyncRecoveryRemainingMs(now),
      requestId: pending.requestId,
    };
  }

  clearForegroundRemoteSyncRecovery();
  foregroundRemoteSyncRecoveryRequestId = pending.requestId;
  foregroundRemoteSyncRecoveryDueAt = now + delayMs;
  setAutoSyncIndicatorPendingState(
    AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
    "foreground_remote_update_pending",
    { operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC }
  );
  foregroundRemoteSyncRecoveryTimer = setTimeout(async () => {
    foregroundRemoteSyncRecoveryTimer = null;
    foregroundRemoteSyncRecoveryDueAt = 0;
    foregroundRemoteSyncRecoveryRequestId = "";

    const latestPending = getPendingForegroundRemoteSyncRequest();
    if (!latestPending || latestPending.requestId !== pending.requestId) {
      return;
    }
    if (document.visibilityState !== "visible") {
      return;
    }
    if (isTerminalForegroundRemoteSyncSoftBlock(latestPending)) {
      clearForegroundRemoteSyncRecovery();
      recordForegroundPendingSoftBlockSuppressed(latestPending, {
        source: "recovery_timer",
        triggerSource: latestPending.triggerSource,
        now: Date.now(),
      });
      refreshAutoSyncIndicatorRuntimeDisplay(
        "foreground_soft_block_waiting_for_change"
      );
      return;
    }
    const currentLock = getActiveSyncLockSnapshot(Date.now());
    if (currentLock) {
      scheduleForegroundRemoteSyncRecovery(latestPending, {
        ...options,
        now: Date.now(),
        preferredDelayMs: currentLock.remainingMs +
          FOREGROUND_REMOTE_SYNC_RECOVERY_LOCK_BUFFER_MS,
      });
      return;
    }

    const requestForegroundRemoteSyncCheckFn =
      options.requestForegroundRemoteSyncCheck ||
      requestForegroundRemoteSyncCheck;
    const attempt = markPendingForegroundRemoteSyncAttempt(latestPending);
    if (attempt.status !== "marked") {
      refreshAutoSyncIndicatorRuntimeDisplay(
        "foreground_pending_attempt_generation_changed"
      );
      return;
    }
    let result;
    try {
      result = await requestForegroundRemoteSyncCheckFn(
        `pending_foreground_remote_sync:${latestPending.reason}`,
        options.requestForegroundRemoteSyncCheckOverrides || {}
      );
    } catch (error) {
      const pendingAfterError = getPendingForegroundRemoteSyncRequest();
      if (
        !isSamePendingForegroundRemoteSyncRequest(
          pendingAfterError,
          latestPending
        )
      ) {
        recordForegroundRemoteSyncResultPhaseSkipped({
          source: "recovery_error",
          pendingBeforeSync: latestPending,
          pendingSettlement: {
            status: "ignored",
            reason: pendingAfterError
              ? "newer_pending_foreground_remote_sync"
              : "cancelled_foreground_remote_sync",
            requestId: pendingAfterError?.requestId || "",
            remoteUpdatedAt: pendingAfterError?.remoteUpdatedAt || "",
          },
        });
        return;
      }
      const retryResult = scheduleForegroundRemoteSyncRetry(
        `pending_foreground_remote_sync:${latestPending.reason}`,
        {
          ...options,
          expectedPendingRequest: latestPending,
          preferredDelayMs: FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS,
        }
      );
      recordSyncTraceEvent("foreground_pending_recovery_failed", {
        scope: "foreground_probe",
        status: "failure",
        message: "跨上下文前台远端待处理恢复执行失败",
        details: {
          reason: latestPending.reason,
          remoteUpdatedAt: latestPending.remoteUpdatedAt,
          error: error?.message || String(error),
          retryStatus: retryResult?.status || "",
          retryAfterMs: retryResult?.retryAfterMs || 0,
        },
      });
      return;
    }

    const settled = settlePendingForegroundRemoteSyncRequest(
      latestPending,
      result
    );
    const pendingAfterSettlement = getPendingForegroundRemoteSyncRequest();
    recordSyncTraceEvent("foreground_pending_recovery_result", {
      scope: "foreground_probe",
      status: settled.status,
      message: "跨上下文前台远端待处理恢复执行完成",
      details: {
        reason: latestPending.reason,
        remoteUpdatedAt: latestPending.remoteUpdatedAt,
        recoveryStatus: result?.status || "unknown",
        recoveryReason: result?.reason || "",
        settlementStatus: settled.status,
        settlementReason: settled.reason || "",
        blockLevel: result?.blockLevel || "",
        action: result?.action || "",
        attemptAt: pendingAfterSettlement?.lastAttemptAt || 0,
        resultAt: pendingAfterSettlement?.lastResultAt || 0,
      },
    });

    if (
      isForegroundRemoteSyncCompletionStale(
        latestPending,
        settled
      )
    ) {
      recordForegroundRemoteSyncResultPhaseSkipped({
        source: "recovery",
        pendingBeforeSync: latestPending,
        pendingSettlement: settled,
      });
      return;
    }

    const remoteChangeKind = getForegroundRemoteChangeKind({
      syncRequestResult: result,
      sameSessionRemoteWrite: result?.sameSessionRemoteWrite === true,
      sameDeviceRemoteWrite: result?.sameDeviceRemoteWrite === true,
      remoteWriter: result?.remoteWriter || null,
    });
    const resultPhasePolicy =
      options.syncResultPhasePolicy || s1pSyncResultPhasePolicy;
    const outcome = await resultPhasePolicy.handle(result, {
      source: "foreground",
      remoteChangeContext: {
        remoteChangeKind,
        sameSessionRemoteWrite: result?.sameSessionRemoteWrite === true,
        sameDeviceRemoteWrite: result?.sameDeviceRemoteWrite === true,
        remoteWriter: result?.remoteWriter || null,
        showMessage: options.showMessage,
        locationObject: options.locationObject,
        setTimeoutFn: options.setTimeoutFn,
      },
      refreshOptions: {
        reason: `foreground_recovery:${latestPending.reason}`,
        showMessage: options.showMessage,
        messages: getAutoPullRefreshMessagesForSource(
          "foreground",
          result?.action,
          getSameDeviceRefreshMessageOptions(result)
        ),
        locationObject: options.locationObject,
        setTimeoutFn: options.setTimeoutFn,
      },
      scheduleRetry: (intent) =>
        scheduleForegroundRemoteSyncRetry(
          `pending_foreground_remote_sync:${latestPending.reason}`,
          {
            ...options,
            expectedPendingRequest: latestPending,
            preferredDelayMs: intent.delayMs,
          }
        ),
    });
    if (
      settled.status === "retained" &&
      !s1pHasScheduledSyncResultPhaseRetry(outcome.retryResult) &&
      (result?.status === "success" ||
        (result?.status === "blocked" &&
          result.blockLevel === "soft" &&
          isForegroundProbeRetryableSoftBlockReason(result.reason)) ||
        result?.reason === "foreground_followup_lock_unavailable" ||
        result?.reason === "sync_lock_active")
    ) {
      scheduleForegroundRemoteSyncRecovery(
        getPendingForegroundRemoteSyncRequest(),
        {
          ...options,
          now: Date.now(),
        }
      );
    }
  }, delayMs);

  return {
    status: "scheduled",
    reason: "pending_foreground_remote_sync_recovery",
    retryAfterMs: delayMs,
    requestId: pending.requestId,
    lock: activeLock,
  };
};

const recoverPendingForegroundRemoteSyncIfNeeded = (options = {}) => {
  const pending = getPendingForegroundRemoteSyncRequest();
  if (!pending) {
    return { status: "skipped", reason: "no_pending_foreground_remote_sync" };
  }

  const settings = options.settingsSnapshot || getSettings();
  if (settings.syncRemoteEnabled !== true) {
    return s1pCancelPendingForegroundRemoteSyncForDisabledSetting(
      "remote_sync_disabled"
    );
  }
  if (!settings.syncRemoteGistId || !settings.syncRemotePat) {
    return { status: "skipped", reason: "sync_not_ready" };
  }
  if (settings.syncCheckOnReturnToForeground !== true) {
    return s1pCancelPendingForegroundRemoteSyncForDisabledSetting(
      "foreground_check_disabled"
    );
  }
  if (getActiveAutoSyncConflictPause()) {
    return { status: "skipped", reason: "conflict_paused" };
  }
  if (document.visibilityState !== "visible") {
    return { status: "skipped", reason: "document_hidden" };
  }
  const isForegroundSyncInFlight = Boolean(
    foregroundProbeInFlightPromise || foregroundRemoteSyncCheckInFlightPromise
  );

  const activeLock = getActiveSyncLockSnapshot(
    normalizeRemoteProbeTimestamp(options.now) || Date.now()
  );
  const scheduled = scheduleForegroundRemoteSyncRecovery(pending, {
    ...options,
    preferredDelayMs: activeLock
      ? activeLock.remainingMs + FOREGROUND_REMOTE_SYNC_RECOVERY_LOCK_BUFFER_MS
      : isForegroundSyncInFlight
        ? FOREGROUND_REMOTE_SYNC_RECOVERY_DELAY_MS
        : options.preferredDelayMs,
  });
  if (scheduled.status !== "scheduled" && scheduled.status !== "already_scheduled") {
    return scheduled;
  }
  recordSyncTraceEvent("foreground_pending_recovery_scheduled", {
    scope: "foreground_probe",
    status: "scheduled",
    message: activeLock
      ? "检测到跨上下文遗留前台远端待处理，等待现有同步锁释放"
      : isForegroundSyncInFlight
        ? "检测到跨上下文遗留前台远端待处理，等待当前同步完成"
        : "检测到跨上下文遗留前台远端待处理，已安排恢复",
    details: {
      reason: pending.reason,
      triggerSource: pending.triggerSource,
      remoteUpdatedAt: pending.remoteUpdatedAt,
      requestId: pending.requestId,
      lockMode: activeLock?.mode || "",
      lockOwner: activeLock?.owner || "",
      lockRemainingMs: activeLock?.remainingMs || 0,
      retryAfterMs: scheduled.retryAfterMs || 0,
    },
  });
  return {
    ...scheduled,
    reason: activeLock
      ? "foreground_recovery_waiting_for_lock"
      : isForegroundSyncInFlight
        ? "foreground_recovery_waiting_for_in_flight"
        : "foreground_recovery_scheduled",
  };
};

const getCurrentDailySyncDateKey = () => new Date().toLocaleDateString("sv");

const normalizeDeferredStartupSyncRequest = (value) => {
  const source = sanitizeRecordObject(value);
  const date = typeof source.date === "string" ? source.date.trim() : "";
  if (!date) {
    return null;
  }
  return {
    date,
    createdAt: Number(source.createdAt) || 0,
    reason: normalizeRemoteProbeText(source.reason, 120) || "",
    scheduledBy:
      normalizeSyncTriggerSource(source.scheduledBy) ||
      SYNC_TRIGGER_SOURCE_DAILY_STARTUP,
  };
};

const getDeferredStartupSyncRequest = (
  today = getCurrentDailySyncDateKey()
) => {
  const normalized = normalizeDeferredStartupSyncRequest(
    GM_getValue(DEFERRED_STARTUP_SYNC_KEY, null)
  );
  if (!normalized) {
    return null;
  }
  if (normalized.date !== today) {
    GM_deleteValue(DEFERRED_STARTUP_SYNC_KEY);
    return null;
  }
  return normalized;
};

const markDeferredStartupSyncRequest = (
  reason = "startup_flow_delayed",
  today = getCurrentDailySyncDateKey(),
  scheduledBy = SYNC_TRIGGER_SOURCE_DAILY_STARTUP
) => {
  const normalizedReason =
    normalizeRemoteProbeText(reason, 120) || "startup_flow_delayed";
  const nextValue = {
    date: today,
    createdAt: Date.now(),
    reason: normalizedReason,
    scheduledBy:
      normalizeSyncTriggerSource(scheduledBy) ||
      SYNC_TRIGGER_SOURCE_DAILY_STARTUP,
  };
  GM_setValue(DEFERRED_STARTUP_SYNC_KEY, nextValue);
  return nextValue;
};

const clearDeferredStartupSyncRequest = () => {
  GM_deleteValue(DEFERRED_STARTUP_SYNC_KEY);
};

const markDailyStartupSyncCompletedForToday = (
  today = getCurrentDailySyncDateKey()
) => {
  GM_setValue("s1p_last_daily_sync_date", today);
  clearDeferredStartupSyncRequest();
};

const shouldRefreshStartupAutoSyncCooldown = (result = null) => {
  if (result?.status === "success") {
    return true;
  }
  if (result?.status !== "skipped") {
    return false;
  }
  return (
    result.reason === "daily_sync_already_completed" ||
    result.reason === "conflict_paused"
  );
};

const shouldClearDeferredStartupSyncOnResult = (
  syncResult,
  shouldResumeDeferredStartupSync
) => {
  if (!shouldResumeDeferredStartupSync) {
    return false;
  }
  return (
    syncResult.status === "conflict" ||
    syncResult.status === "success" ||
    (syncResult.status === "skipped" &&
      (
        syncResult.reason === "conflict_paused" ||
        syncResult.reason === "daily_sync_already_completed"
      ))
  );
};

const shouldDeferDailyStartupSyncForToday = (
  settingsSnapshot,
  today = getCurrentDailySyncDateKey(),
  lastSyncDate = GM_getValue("s1p_last_daily_sync_date", null)
) =>
  Boolean(
    settingsSnapshot &&
      settingsSnapshot.syncRemoteEnabled === true &&
      settingsSnapshot.syncDailyFirstLoad === true &&
      today !== lastSyncDate
  );

const markStartupSyncUserInteraction = (timestamp = Date.now()) => {
  startupSyncUserInteractionAt = Number(timestamp) || Date.now();
  return startupSyncUserInteractionAt;
};

const bindStartupSyncFreshnessActivityHooks = () => {
  if (window.__s1pStartupSyncFreshnessActivityBound) {
    return;
  }
  window.__s1pStartupSyncFreshnessActivityBound = true;
  const handleUserActivity = () => {
    markStartupSyncUserInteraction();
  };
  window.addEventListener("pointerdown", handleUserActivity, {
    capture: true,
    passive: true,
  });
  window.addEventListener("wheel", handleUserActivity, {
    capture: true,
    passive: true,
  });
  window.addEventListener("touchstart", handleUserActivity, {
    capture: true,
    passive: true,
  });
  document.addEventListener("keydown", handleUserActivity, true);
};

const getStartupSyncFreshnessState = (
  scheduledAt = Date.now(),
  options = {}
) => {
  const now = Number(options.now) || Date.now();
  const elapsedMs = now - scheduledAt;
  const today = getCurrentDailySyncDateKey();
  const deferredStartupSyncRequest = getDeferredStartupSyncRequest(today);
  const hasUserInteractionBeforeStartupDecision =
    startupSyncUserInteractionAt > 0 && startupSyncUserInteractionAt <= now;
  const visibilityState =
    typeof options.visibilityState === "string"
      ? options.visibilityState
      : document.visibilityState || "visible";
  const isWithinBaseFreshWindow =
    elapsedMs <= STARTUP_SYNC_BASE_FRESH_WINDOW_MS;
  const isWithinIdleFreshWindow =
    elapsedMs <= STARTUP_SYNC_IDLE_FRESH_WINDOW_MS;
  const canExtendFreshWindow =
    visibilityState === "visible" &&
    !hasUserInteractionBeforeStartupDecision &&
    isWithinIdleFreshWindow;
  return {
    elapsedMs,
    today,
    lastSyncDate: GM_getValue("s1p_last_daily_sync_date", null),
    deferredStartupSyncRequest,
    hasDeferredStartupSync: Boolean(deferredStartupSyncRequest),
    startupSyncUserInteractionAt,
    hasUserInteractionBeforeStartupDecision,
    visibilityState,
    freshnessWindowMs: canExtendFreshWindow
      ? STARTUP_SYNC_IDLE_FRESH_WINDOW_MS
      : STARTUP_SYNC_BASE_FRESH_WINDOW_MS,
    isStaleStartupFlow: !(isWithinBaseFreshWindow || canExtendFreshWindow),
  };
};

const getStartupSyncOrchestratorDecision = (
  scheduledAt = Date.now(),
  settingsSnapshot = getSettings(),
  options = {}
) => {
  const freshnessState = getStartupSyncFreshnessState(scheduledAt, options);
  if (!freshnessState.isStaleStartupFlow) {
    return {
      action: "run_fresh_startup_flow",
      freshnessState,
    };
  }

  if (freshnessState.hasDeferredStartupSync) {
    return {
      action: "resume_deferred_daily_startup",
      freshnessState,
    };
  }

  if (
    shouldDeferDailyStartupSyncForToday(
      settingsSnapshot,
      freshnessState.today,
      freshnessState.lastSyncDate
    )
  ) {
    return {
      action: "defer_daily_startup",
      freshnessState,
    };
  }

  return {
    action: "skip_stale_startup_only_checks",
    freshnessState,
  };
};

const isBackgroundSyncDebounceStateCoveringPendingRequest = (
  stateInput = null,
  pendingInput = null
) => {
  const state = normalizeBackgroundSyncDebounceState(stateInput);
  const pending = normalizePendingAutoSyncRequest(pendingInput);
  if (!state || !pending) {
    return false;
  }
  const pendingSources = Object.keys(pending.sources);
  if (pendingSources.length === 0) {
    return false;
  }
  const coversSources = pendingSources.every((source) =>
    isBackgroundSyncDebounceStateCoveringRequest(state, {
      source,
      lastModified: pending.maxLastModified,
    })
  );
  if (!coversSources) {
    return false;
  }
  return pending.threadIds.every((threadId) =>
    isBackgroundSyncDebounceStateCoveringRequest(state, {
      source: pending.source,
      lastModified: pending.maxLastModified,
      threadId,
    })
  );
};
const getPendingAutoSyncSharedDebounceCoverage = (
  pendingInput = null,
  now = Date.now(),
  options = {}
) => {
  const pending = normalizePendingAutoSyncRequest(pendingInput);
  const state = getBackgroundSyncDebounceState();
  if (!pending || !state) {
    return { covered: false, state: null, reason: "no_shared_debounce_state" };
  }
  if (!isBackgroundSyncDebounceStateCoveringPendingRequest(state, pending)) {
    return { covered: false, state, reason: "shared_debounce_not_covering" };
  }
  if (state.ownerTabId && state.ownerLeaseUntil > now) {
    recoverSharedBackgroundSyncDebounceOwnerIfNeeded(now, options);
    return { covered: true, state, reason: "covered_by_shared_debounce" };
  }
  if (tryAcquireBackgroundSyncDebounceOwner(state, now, options)) {
    return {
      covered: true,
      state: getBackgroundSyncDebounceState(),
      reason: "covered_by_recovered_shared_debounce_owner",
    };
  }
  return { covered: true, state, reason: "covered_by_shared_debounce" };
};

const recoverPendingBackgroundAutoSyncIfNeeded = () => {
  const pending = getPendingAutoSyncRequest();
  if (!pending) {
    return { status: "skipped", reason: "no_pending_auto_sync" };
  }

  const diagnostics = getSyncDiagnostics();
  const pendingDirtyAt = pending.lastDirtyAt || pending.createdAt || 0;
  if (
    diagnostics.lastConflictTimestamp > 0 &&
    pendingDirtyAt > 0 &&
    pendingDirtyAt <= diagnostics.lastConflictTimestamp
  ) {
    clearPendingAutoSyncRequest();
    return { status: "cleared", reason: "conflict_newer_than_pending" };
  }

  const settings = getSettings();
  if (
    !settings.syncRemoteEnabled ||
    !settings.syncAutoEnabled ||
    !getLocalSyncDeviceId(settings) ||
    !settings.syncRemoteGistId ||
    !settings.syncRemotePat
  ) {
    return { status: "skipped", reason: "sync_not_ready" };
  }

  if (getActiveAutoSyncConflictPause()) {
    return { status: "skipped", reason: "conflict_paused" };
  }

  const pendingLastModified = pending.maxLastModified || pending.lastModified || 0;
  const currentLastModified = GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0);
  const effectiveLastModified = Math.max(pendingLastModified, currentLastModified);
  const lastSyncTs = GM_getValue("s1p_last_sync_timestamp", 0);
  // [ARCH-INV-1] 只有“内容确实等于基线”才能丢弃待同步请求。
  // 旧实现用 effectiveLastModified <= lastSyncTs 直接删除请求，
  // 在时间戳漏打/回退时会把真实待推送内容静默丢掉。
  const localDirtyState = isLocalContentDirtySinceBaseline();

  if (localDirtyState.dirty !== true) {
    clearPendingAutoSyncRequest();
    return {
      status: "cleared",
      reason: "already_synced",
      localDirtyState,
    };
  }

  const sharedDebounceCoverage = pendingDirtyScheduler.recoverPending(pending);
  if (sharedDebounceCoverage.covered) {
    return {
      status: "skipped",
      reason: sharedDebounceCoverage.reason,
    };
  }

  if (
    isInitialSyncInProgress ||
    isBackgroundAutoSyncInProgress ||
    hasPendingBackgroundSync ||
    backgroundSyncRetryTimeout
  ) {
    return { status: "skipped", reason: "background_sync_busy" };
  }

  console.log(
    "S1 Plus: 检测到跨页面遗留的待同步变更，正在补发后台同步任务。"
  );
  recordSyncTraceEvent("pending_recovery_scheduled", {
    scope: "background_auto_sync",
    status: "scheduled",
    message: "检测到跨页面遗留待同步变更，已补发后台同步任务",
    details: {
      pendingLastModified,
      currentLastModified,
      effectiveLastModified,
      lastSyncTs,
      localDirtyReason: localDirtyState.reason,
      localGeneration: localDirtyState.currentGeneration,
      baselineGeneration: localDirtyState.baselineGeneration,
      delayMs: 600,
    },
  });
  requestBackgroundSyncRun("pending_recovery", 600);
  return {
    status: "scheduled",
    reason: "pending_recovery",
    delayMs: 600,
  };
};

const recoverPendingAutoSyncIfNeeded = (options = {}) => {
  const foregroundRecovery = recoverPendingForegroundRemoteSyncIfNeeded(
    options
  );
  const backgroundRecovery = recoverPendingBackgroundAutoSyncIfNeeded();
  const hasForegroundRecovery = !(
    foregroundRecovery?.status === "skipped" &&
    foregroundRecovery?.reason === "no_pending_foreground_remote_sync"
  );
  if (!hasForegroundRecovery) {
    return backgroundRecovery;
  }
  if (
    backgroundRecovery?.status === "skipped" &&
    backgroundRecovery?.reason === "no_pending_auto_sync"
  ) {
    return foregroundRecovery;
  }
  return {
    ...backgroundRecovery,
    foregroundRecovery,
  };
};

const triggerForegroundRemoteFreshnessProbe = (
  reason = "visibilitychange",
  overrides = {}
) => {
  if (document.visibilityState !== "visible") {
    return Promise.resolve(createForegroundTriggerSkippedResult("document_hidden"));
  }

  const checkRemoteFreshnessOnForegroundFn =
    overrides.checkRemoteFreshnessOnForeground || checkRemoteFreshnessOnForeground;
  const checkRemoteFreshnessOnForegroundOverrides =
    overrides.checkRemoteFreshnessOnForegroundOverrides || {};
  const probeTimestamp =
    Number.isFinite(checkRemoteFreshnessOnForegroundOverrides.now) &&
    checkRemoteFreshnessOnForegroundOverrides.now > 0
      ? Math.floor(checkRemoteFreshnessOnForegroundOverrides.now)
      : Date.now();

  return Promise.resolve(
    checkRemoteFreshnessOnForegroundFn(
      reason,
      checkRemoteFreshnessOnForegroundOverrides
    )
  ).catch((error) => {
    const errorMessage = error?.message || String(error);
    console.error(
      `S1 Plus: 前台远端更新探测触发失败(${reason}):`,
      error
    );
    return finalizeForegroundProbeResult(
      {
        status: "failure",
        reason: "probe_trigger_error",
        error: errorMessage,
      },
      {
        timestamp: probeTimestamp,
        triggerReason: reason,
        showMessage:
          checkRemoteFreshnessOnForegroundOverrides.showMessage ||
          overrides.showMessage,
      }
    );
  });
};

const createForegroundTriggerSkippedResult = (reason) => ({
  status: "skipped",
  reason,
});

const normalizeVisibleRemoteFreshnessTimestamp = (timestamp = Date.now()) =>
  normalizeRemoteProbeTimestamp(timestamp) || Date.now();

const isForegroundRemoteFreshnessCheckEnabled = (settingsSnapshot) =>
  Boolean(
    settingsSnapshot.syncRemoteEnabled &&
    settingsSnapshot.syncRemoteGistId &&
    settingsSnapshot.syncRemotePat &&
    settingsSnapshot.syncCheckOnReturnToForeground === true
  );

const isVisibleRemoteFreshnessPollingEnabled = (settingsSnapshot) =>
  isForegroundRemoteFreshnessCheckEnabled(settingsSnapshot) &&
  settingsSnapshot.syncVisibleRemotePollingEnabled === true;

const getVisibleRemoteFreshnessPollingMode = (intervalMs) => {
  if (intervalMs >= REMOTE_PROBE_VISIBLE_POLL_IDLE_INTERVAL_MS) {
    return "idle";
  }
  return "active";
};

const getVisibleRemoteFreshnessPollingReason = (intervalMs) => {
  if (getVisibleRemoteFreshnessPollingMode(intervalMs) === "idle") {
    return "visible_poll_idle";
  }
  return "visible_poll_active";
};

const createVisibleRemoteFreshnessActivityResult = (
  activityTimestamp,
  intervalMs
) => ({
  status: "recorded",
  lastUserInteractionAt: activityTimestamp,
  intervalMs: intervalMs || 0,
});

const stopVisibleRemoteFreshnessPollingWithReason = (reason) => {
  stopVisibleRemoteFreshnessPolling();
  return createForegroundTriggerSkippedResult(reason);
};

const markVisibleRemoteFreshnessUserActivity = (timestamp = Date.now()) => {
  const normalizedTimestamp =
    normalizeVisibleRemoteFreshnessTimestamp(timestamp);
  lastUserInteractionAt = normalizedTimestamp;
  return normalizedTimestamp;
};

const getVisibleRemoteFreshnessPollingIntervalMs = (now = Date.now()) => {
  const normalizedNow = normalizeVisibleRemoteFreshnessTimestamp(now);
  const inactivityMs = lastUserInteractionAt
    ? Math.max(0, normalizedNow - lastUserInteractionAt)
    : 0;
  if (inactivityMs >= REMOTE_PROBE_VISIBLE_POLL_IDLE_AFTER_MS) {
    return REMOTE_PROBE_VISIBLE_POLL_IDLE_INTERVAL_MS;
  }
  return REMOTE_PROBE_VISIBLE_POLL_ACTIVE_INTERVAL_MS;
};

const stopVisibleRemoteFreshnessPolling = () => {
  if (visibleRemoteProbeTimer) {
    clearTimeout(visibleRemoteProbeTimer);
    visibleRemoteProbeTimer = null;
  }
  currentVisibleProbeIntervalMs = 0;
  return { status: "stopped" };
};

const scheduleVisibleRemoteFreshnessPolling = (options = {}) => {
  const settingsSnapshot = options.settingsSnapshot || getSettings();
  const now = normalizeVisibleRemoteFreshnessTimestamp(options.now);
  if (options.resetActivity === true || !lastUserInteractionAt) {
    markVisibleRemoteFreshnessUserActivity(now);
  }

  if (document.visibilityState !== "visible") {
    return stopVisibleRemoteFreshnessPollingWithReason("document_hidden");
  }

  if (!isVisibleRemoteFreshnessPollingEnabled(settingsSnapshot)) {
    const reason =
      settingsSnapshot.syncCheckOnReturnToForeground === true
        ? "visible_polling_disabled"
        : "foreground_check_disabled";
    return stopVisibleRemoteFreshnessPollingWithReason(reason);
  }

  const intervalMs = getVisibleRemoteFreshnessPollingIntervalMs(now);
  const pollingMode = getVisibleRemoteFreshnessPollingMode(intervalMs);
  const pollReason = getVisibleRemoteFreshnessPollingReason(intervalMs);
  const checkRemoteFreshnessOnForegroundFn =
    options.checkRemoteFreshnessOnForeground || checkRemoteFreshnessOnForeground;
  const checkRemoteFreshnessOverrides =
    options.checkRemoteFreshnessOnForegroundOverrides || {};

  stopVisibleRemoteFreshnessPolling();
  currentVisibleProbeIntervalMs = intervalMs;
  visibleRemoteProbeTimer = setTimeout(async () => {
    visibleRemoteProbeTimer = null;
    currentVisibleProbeIntervalMs = 0;

    if (document.visibilityState !== "visible") {
      return;
    }

    try {
      await checkRemoteFreshnessOnForegroundFn(
        pollReason,
        checkRemoteFreshnessOverrides
      );
    } catch (error) {
      console.error(
        `S1 Plus: 可见页面远端更新轮询失败(${pollReason}):`,
        error
      );
    } finally {
      scheduleVisibleRemoteFreshnessPolling();
    }
  }, intervalMs);

  return {
    status: "scheduled",
    intervalMs,
    mode: pollingMode,
    lastUserInteractionAt,
  };
};

const syncVisibleRemoteFreshnessPollingForCurrentState = (options = {}) => {
  if (document.visibilityState !== "visible") {
    return stopVisibleRemoteFreshnessPolling();
  }
  return scheduleVisibleRemoteFreshnessPolling(options);
};

const handleVisibleRemoteFreshnessUserActivity = (options = {}) => {
  const now = normalizeVisibleRemoteFreshnessTimestamp(options.now);
  const previousIntervalMs = currentVisibleProbeIntervalMs;
  const activityTimestamp = markVisibleRemoteFreshnessUserActivity(now);

  if (document.visibilityState !== "visible" || !visibleRemoteProbeTimer) {
    return createVisibleRemoteFreshnessActivityResult(
      activityTimestamp,
      previousIntervalMs
    );
  }

  const nextIntervalMs = getVisibleRemoteFreshnessPollingIntervalMs(now);
  if (
    previousIntervalMs >= REMOTE_PROBE_VISIBLE_POLL_IDLE_INTERVAL_MS &&
    nextIntervalMs < previousIntervalMs
  ) {
    return scheduleVisibleRemoteFreshnessPolling({
      ...options,
      now,
    });
  }

  return createVisibleRemoteFreshnessActivityResult(
    activityTimestamp,
    previousIntervalMs
  );
};

let visibleRemoteFreshnessPollingActivityBinding = null;
const bindVisibleRemoteFreshnessPollingActivityHooks = () => {
  const existingBinding = visibleRemoteFreshnessPollingActivityBinding;
  if (existingBinding?.active) {
    existingBinding.leaseCount += 1;
    let released = false;
    return {
      status: "shared",
      reason: "activity_hooks_already_bound",
      dispose: () => {
        if (released) {
          return { status: "skipped", reason: "lease_already_released" };
        }
        released = true;
        return existingBinding.release();
      },
    };
  }
  window.__s1pVisibleRemoteFreshnessPollingActivityBound = true;

  const handleUserActivity = () => {
    handleVisibleRemoteFreshnessUserActivity();
  };

  window.addEventListener("pointerdown", handleUserActivity, {
    capture: true,
    passive: true,
  });
  document.addEventListener("keydown", handleUserActivity, true);
  window.addEventListener("scroll", handleUserActivity, {
    capture: true,
    passive: true,
  });
  const binding = {
    active: true,
    leaseCount: 1,
    release: null,
  };
  binding.release = () => {
    binding.leaseCount = Math.max(0, binding.leaseCount - 1);
    if (binding.leaseCount > 0) {
      return { status: "retained", reason: "activity_hooks_still_leased" };
    }
    binding.active = false;
    window.removeEventListener("pointerdown", handleUserActivity, true);
    document.removeEventListener("keydown", handleUserActivity, true);
    window.removeEventListener("scroll", handleUserActivity, true);
    window.__s1pVisibleRemoteFreshnessPollingActivityBound = false;
    if (visibleRemoteFreshnessPollingActivityBinding === binding) {
      visibleRemoteFreshnessPollingActivityBinding = null;
    }
    return { status: "unbound" };
  };
  visibleRemoteFreshnessPollingActivityBinding = binding;
  let released = false;
  return {
    status: "bound",
    dispose: () => {
      if (released) {
        return { status: "skipped", reason: "lease_already_released" };
      }
      released = true;
      return binding.release();
    },
  };
};

const getVisibleRemoteFreshnessPollingRuntimeState = () => ({
  lastUserInteractionAt,
  currentVisibleProbeIntervalMs,
  hasTimer: Boolean(visibleRemoteProbeTimer),
});

const clearPendingAutoPullReloadTimer = () => {
  if (pendingAutoPullReloadTimer) {
    clearTimeout(pendingAutoPullReloadTimer);
    pendingAutoPullReloadTimer = null;
  }
  pendingAutoPullReloadReason = "";
};

const getAutoPullRefreshContext = (options = {}) => {
  const doc = options.document || document;
  const href =
    typeof options.href === "string"
      ? options.href
      : String(window.location?.href || "");
  const search =
    typeof options.search === "string"
      ? options.search
      : String(window.location?.search || "");
  return {
    doc,
    href,
    search,
    searchParams: new URLSearchParams(search),
  };
};

const hasQueryableDocument = (doc) =>
  Boolean(doc && typeof doc.querySelector === "function");

const hasDirtySettingsModalEdits = (options = {}) => {
  const { doc } = getAutoPullRefreshContext(options);
  if (!hasQueryableDocument(doc)) {
    return false;
  }
  return Boolean(
    doc.querySelector(".s1p-modal[data-s1p-settings-has-dirty-edits='true']")
  );
};

const isAutoPullRefreshAction = (action) =>
  action === "pulled" ||
  action === "force_pulled" ||
  action === "merged_read_progress";

const isMergedReadProgressRefreshAction = (action) =>
  action === "merged_read_progress";

const shouldApplyAutoPullRefreshForSyncResult = (syncResult) =>
  Boolean(
    syncResult &&
    syncResult.status === "success" &&
    isAutoPullRefreshAction(syncResult.action)
  );

const isThreadDetailPageForAutoPullRefresh = (options = {}) => {
  const { doc, href, searchParams } = getAutoPullRefreshContext(options);
  if (
    hasQueryableDocument(doc) &&
    doc.querySelector("#postlist, #postlist table[id^='pid']")
  ) {
    return true;
  }
  if (/thread-\d+-/i.test(href)) {
    return true;
  }
  return (
    searchParams.get("mod") === "viewthread" ||
    Boolean(searchParams.get("tid") || searchParams.get("ptid"))
  );
};

const isLightweightListPageForAutoPullRefresh = (options = {}) => {
  const { doc, href, searchParams } = getAutoPullRefreshContext(options);
  if (
    hasQueryableDocument(doc) &&
    doc.querySelector(
      "#threadlist, #threadlisttableid, tbody[id^='normalthread_'], tbody[id^='stickthread_']"
    )
  ) {
    return true;
  }
  if (/forum-\d+-\d+\.html/i.test(href)) {
    return true;
  }
  return (
    searchParams.get("mod") === "forumdisplay" ||
    searchParams.get("mod") === "guide" ||
    (searchParams.get("mod") === "space" &&
      searchParams.get("do") === "thread")
  );
};

const normalizeBackgroundOpenThreadPage = (value) => {
  const parsed = parseInt(String(value || "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "1";
};

const parseThreadPageSignatureFromLocation = ({ href = "", search = "" } = {}) => {
  const normalizedHref = String(href || "").trim();
  const normalizedSearch = String(
    search || (normalizedHref.includes("?") ? normalizedHref.slice(normalizedHref.indexOf("?")) : "")
  ).trim();
  const threadMatch = normalizedHref.match(/thread-(\d+)-(\d+)-/i);
  if (threadMatch && threadMatch[1]) {
    return {
      threadId: threadMatch[1],
      page: normalizeBackgroundOpenThreadPage(threadMatch[2]),
    };
  }

  const searchParams = new URLSearchParams(
    normalizedSearch.startsWith("?")
      ? normalizedSearch.slice(1)
      : normalizedSearch
  );
  const threadId = String(
    searchParams.get("tid") || searchParams.get("ptid") || ""
  ).trim();
  if (!/^\d+$/.test(threadId)) {
    return {
      threadId: "",
      page: "1",
    };
  }
  return {
    threadId,
    page: normalizeBackgroundOpenThreadPage(searchParams.get("page")),
  };
};

const normalizeBackgroundOpenThreadHint = (value, now = Date.now()) => {
  const source = sanitizeRecordObject(value);
  const threadId = String(source.threadId || "").trim();
  if (!/^\d+$/.test(threadId)) {
    return null;
  }
  const createdAt = Number(source.createdAt) || 0;
  if (!createdAt || now - createdAt > BACKGROUND_OPEN_THREAD_HINT_TTL_MS) {
    return null;
  }
  const sessionId =
    normalizeSyncDiagnosticText(source.sessionId, 120) ||
    normalizeSyncDiagnosticText(
      `${SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID}_${threadId}_${createdAt}`,
      120
    );
  return {
    sessionId,
    openerTabId:
      normalizeSyncDiagnosticText(source.openerTabId, 80) ||
      SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId,
    page: normalizeBackgroundOpenThreadPage(source.page),
    href: normalizeSyncDiagnosticText(source.href, 260),
    createdAt,
  };
};

const getBackgroundOpenThreadHints = (now = Date.now()) => {
  const storedHints = GM_getValue(BACKGROUND_OPEN_THREAD_HINTS_KEY, []);
  return (Array.isArray(storedHints) ? storedHints : [])
    .map((item) => normalizeBackgroundOpenThreadHint(item, now))
    .filter(Boolean);
};

const saveBackgroundOpenThreadHints = (hints = []) => {
  const normalizedHints = (Array.isArray(hints) ? hints : [])
    .map((item) => normalizeBackgroundOpenThreadHint(item))
    .filter(Boolean);
  GM_setValue(BACKGROUND_OPEN_THREAD_HINTS_KEY, normalizedHints);
  return normalizedHints;
};

const registerBackgroundOpenThreadHintForUrl = (href) => {
  const hrefText = String(href || "").trim();
  if (
    !hrefText ||
    !isThreadDetailPageForAutoPullRefresh({
      document: null,
      href: hrefText,
      search: hrefText.includes("?") ? hrefText.slice(hrefText.indexOf("?")) : "",
    })
  ) {
    return null;
  }
  const signature = parseThreadPageSignatureFromLocation({ href: hrefText });
  if (!signature.threadId) {
    return null;
  }
  const createdAt = Date.now();
  const nextHint = normalizeBackgroundOpenThreadHint({
    sessionId: `${SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID}_${signature.threadId}_${signature.page}_${createdAt}`,
    openerTabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId: signature.threadId,
    page: signature.page,
    href: hrefText,
    createdAt,
  });
  if (!nextHint) {
    return null;
  }
  const nextHints = getBackgroundOpenThreadHints(createdAt);
  nextHints.push(nextHint);
  saveBackgroundOpenThreadHints(nextHints);
  return nextHint;
};

const consumeBackgroundOpenThreadHint = ({
  threadId = "",
  page = "1",
} = {}) => {
  const normalizedThreadId = String(threadId || "").trim();
  if (!/^\d+$/.test(normalizedThreadId)) {
    return null;
  }
  const normalizedPage = normalizeBackgroundOpenThreadPage(page);
  const now = Date.now();
  const hints = getBackgroundOpenThreadHints(now);
  const matchedIndex = hints.findIndex(
    (item) =>
      item.threadId === normalizedThreadId && item.page === normalizedPage
  );
  if (matchedIndex < 0) {
    if (hints.length > 0) {
      saveBackgroundOpenThreadHints(hints);
    }
    return null;
  }
  const [matchedHint] = hints.splice(matchedIndex, 1);
  saveBackgroundOpenThreadHints(hints);
  return matchedHint || null;
};

const getNormalizedAutoPullReloadDelayMs = (reloadDelayMs) =>
  Math.max(0, Number(reloadDelayMs) || AUTO_PULL_RELOAD_DELAY_MS);

const createAutoPullRefreshMessages = (
  reloadMessage,
  successLeadSentence,
  inlineReadProgressMessage = ""
) => ({
  reloadMessage,
  threadPageMessage: `${successLeadSentence}当前在帖子页，暂不自动刷新。`,
  dirtySettingsMessage: `${successLeadSentence}当前有未保存的设置编辑，暂不自动刷新。`,
  inlineReadProgressMessage:
    inlineReadProgressMessage ||
    `${successLeadSentence}当前页面阅读进度已更新。`,
});
const createSameDeviceAutoPullRefreshMessages = (
  deviceId = "",
  action = "pulled",
  sourceLabel = ""
) => {
  const normalizedDeviceId = normalizeRemoteProbeText(deviceId, 40);
  const sameDeviceLabel = normalizedDeviceId
    ? `同设备「${normalizedDeviceId}」`
    : "同设备";
  const leadPrefix = sourceLabel ? `${sourceLabel}检测到` : "检测到";
  if (action === "force_pulled") {
    return createAutoPullRefreshMessages(
      `${leadPrefix}${sameDeviceLabel}已同步更新，已按强制策略覆盖本地。正在刷新页面...`,
      `${leadPrefix}${sameDeviceLabel}已同步更新，已按强制策略覆盖本地。`
    );
  }
  if (action === "merged_read_progress") {
    return createAutoPullRefreshMessages(
      `${leadPrefix}${sameDeviceLabel}已同步更新，已保留本地阅读进度并完成自动合并。正在刷新页面...`,
      `${leadPrefix}${sameDeviceLabel}已同步更新，已保留本地阅读进度并完成自动合并。`,
      `${leadPrefix}${sameDeviceLabel}已同步阅读进度，已自动合并并更新当前页面。`
    );
  }
  return createAutoPullRefreshMessages(
    `${leadPrefix}${sameDeviceLabel}已同步更新，已自动拉取到本地。正在刷新页面...`,
    `${leadPrefix}${sameDeviceLabel}已同步更新，已自动拉取到本地。`
  );
};

const getDefaultAutoPullRefreshMessages = (
  action = "pulled",
  options = {}
) => {
  if (options.sameDeviceDeviceId) {
    return createSameDeviceAutoPullRefreshMessages(
      options.sameDeviceDeviceId,
      action
    );
  }
  if (action === "force_pulled") {
    return createAutoPullRefreshMessages(
      "启动同步已按强制策略使用云端备份覆盖本地。正在刷新页面...",
      "启动同步已按强制策略使用云端备份覆盖本地。"
    );
  }
  if (action === "merged_read_progress") {
    return createAutoPullRefreshMessages(
      "检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。正在刷新页面...",
      "检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。",
      "已保留本地阅读进度并完成自动合并，当前页面已更新。"
    );
  }
  return createAutoPullRefreshMessages(
    "检测到云端备份比当前页面更新，已自动拉取到本地。正在刷新页面...",
    "检测到云端备份比当前页面更新，已自动拉取到本地。"
  );
};

const getAutoPullRefreshMessagesForSource = (
  source = "generic",
  action = "pulled",
  options = {}
) => {
  switch (source) {
    case "background":
      if (options.sameDeviceDeviceId) {
        return createSameDeviceAutoPullRefreshMessages(
          options.sameDeviceDeviceId,
          action,
          "后台自动同步"
        );
      }
      if (action === "merged_read_progress") {
        return createAutoPullRefreshMessages(
          "后台自动同步检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。正在刷新页面...",
          "后台自动同步检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。",
          "后台自动同步已合并阅读进度，当前页面已更新。"
        );
      }
      return createAutoPullRefreshMessages(
        "后台自动同步发现云端备份较新，已自动拉取到本地。正在刷新页面...",
        "后台自动同步发现云端备份较新，已自动拉取到本地。"
      );
    case "daily":
      if (options.sameDeviceDeviceId) {
        return createSameDeviceAutoPullRefreshMessages(
          options.sameDeviceDeviceId,
          action,
          "每日首次同步"
        );
      }
      if (action === "merged_read_progress") {
        return createAutoPullRefreshMessages(
          "每日首次同步检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。正在刷新页面...",
          "每日首次同步检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。",
          "每日首次同步已合并阅读进度，当前页面已更新。"
        );
      }
      if (action === "force_pulled") {
        return getDefaultAutoPullRefreshMessages(action);
      }
      return createAutoPullRefreshMessages(
        "每日首次同步发现云端备份较新，已自动拉取到本地。正在刷新页面...",
        "每日首次同步发现云端备份较新，已自动拉取到本地。"
      );
    case "foreground":
      if (options.sameDeviceDeviceId) {
        return createSameDeviceAutoPullRefreshMessages(
          options.sameDeviceDeviceId,
          action,
          "前台检查"
        );
      }
      if (action === "merged_read_progress") {
        return createAutoPullRefreshMessages(
          "前台检查检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。正在刷新页面...",
          "前台检查检测到云端阅读进度变化，已保留本地阅读进度并完成自动合并。",
          "前台检查已合并阅读进度，当前页面已更新。"
        );
      }
      return createAutoPullRefreshMessages(
        "前台检查检测到云端备份比当前页面更新，已自动拉取到本地。正在刷新页面...",
        "前台检查检测到云端备份比当前页面更新，已自动拉取到本地。"
      );
    default:
      return getDefaultAutoPullRefreshMessages(action, options);
  }
};
const getSameDeviceRefreshMessageOptions = (syncResult = null) => {
  if (!syncResult?.sameDeviceRemoteWrite) {
    return {};
  }
  const sameDeviceDeviceId = normalizeRemoteProbeText(
    syncResult?.remoteWriter?.deviceId,
    40
  );
  return sameDeviceDeviceId ? { sameDeviceDeviceId } : {};
};

const getAutoPullRefreshPlan = (options = {}) => {
  const reloadDelayMs = getNormalizedAutoPullReloadDelayMs(
    options.reloadDelayMs
  );
  if (isMergedReadProgressRefreshAction(options.action)) {
    let pageType = "generic";
    if (isThreadDetailPageForAutoPullRefresh(options)) {
      pageType = "thread_detail";
    } else if (isLightweightListPageForAutoPullRefresh(options)) {
      pageType = "lightweight_list";
    }
    return {
      policy: "read_progress_merged_inline",
      pageType,
      shouldReload: false,
      reloadDelayMs,
    };
  }
  if (hasDirtySettingsModalEdits(options)) {
    return {
      policy: "settings_dirty",
      pageType: "settings_modal",
      shouldReload: false,
      reloadDelayMs,
    };
  }
  if (isThreadDetailPageForAutoPullRefresh(options)) {
    if (options.allowThreadSoftPrompt === false) {
      return {
        policy: "reload_now",
        pageType: "thread_detail",
        shouldReload: true,
        reloadDelayMs,
      };
    }
    return {
      policy: "thread_soft_prompt",
      pageType: "thread_detail",
      shouldReload: false,
      reloadDelayMs,
    };
  }
  if (isLightweightListPageForAutoPullRefresh(options)) {
    return {
      policy: "reload_now",
      pageType: "lightweight_list",
      shouldReload: true,
      reloadDelayMs,
    };
  }
  return {
    policy: "reload_now",
    pageType: "generic",
    shouldReload: true,
    reloadDelayMs,
  };
};

const isSoftAutoPullRefreshNotificationPlan = (plan = null) =>
  plan?.policy === "thread_soft_prompt" ||
  plan?.policy === "settings_dirty";

const getAutoPullRefreshDecisionSource = (context = {}) =>
  normalizeRemoteProbeText(context.source, 80) ||
  normalizeRemoteProbeText(context.triggerSource, 80) ||
  "generic";

const createSuppressedRemoteChangeRefreshPlan = (
  syncResult = null,
  {
    policy = "remote_change_suppressed",
    suppressReason = "",
    remoteChangeKind = "",
    pageType = "generic",
  } = {}
) => {
  const action = syncResult?.action || "unknown";
  const normalizedSuppressReason =
    normalizeRemoteProbeText(suppressReason, 120) || policy;
  return {
    policy,
    pageType,
    shouldReload: false,
    action,
    remoteChangeKind,
    reloadSchedule: {
      status: "suppressed",
      reason: normalizedSuppressReason,
    },
  };
};

const logSuppressedRemoteChangeDecision = (
  decision = null,
  syncResult = null,
  context = {}
) => {
  if (!decision?.refreshPlan) {
    return;
  }
  const reason = normalizeRemoteProbeText(decision.reason, 120);
  if (reason === "same_machine_write") {
    console.log("S1 Plus: 同机归因自动刷新已抑制", {
      action: syncResult?.action || decision.action || "unknown",
      source: decision.source || getAutoPullRefreshDecisionSource(context),
      sameSessionRemoteWrite:
        syncResult?.sameSessionRemoteWrite === true ||
        context.sameSessionRemoteWrite === true,
      sameDeviceRemoteWrite:
        syncResult?.sameDeviceRemoteWrite === true ||
        context.sameDeviceRemoteWrite === true,
      deviceId:
        syncResult?.remoteWriter?.deviceId ||
        context.remoteWriter?.deviceId ||
        "",
    });
    return;
  }
  if (decision.refreshPlan.policy === "foreground_probe_suppressed") {
    console.log("S1 Plus: 前台探测刷新策略已跳过", {
      action: syncResult?.action || decision.action || "unknown",
      suppressReason: reason || decision.refreshPlan.reloadSchedule?.reason || "",
      remoteChangeKind: decision.refreshPlan.remoteChangeKind || "",
      sameSessionRemoteWrite:
        syncResult?.sameSessionRemoteWrite === true ||
        context.sameSessionRemoteWrite === true,
      sameDeviceRemoteWrite:
        syncResult?.sameDeviceRemoteWrite === true ||
        context.sameDeviceRemoteWrite === true,
      deviceId:
        syncResult?.remoteWriter?.deviceId ||
        context.remoteWriter?.deviceId ||
        "",
    });
  }
};

const decideWhatToDoWithRemoteChange = (syncResult, context = {}) => {
  const source = getAutoPullRefreshDecisionSource(context);
  const remoteChangeKind =
    normalizeRemoteProbeText(context.remoteChangeKind, 120) ||
    normalizeRemoteProbeText(syncResult?.remoteChangeKind, 120) ||
    "";
  const shouldReturnSuppressedPlan =
    source === "foreground" || context.createSuppressedPlan === true;
  const explicitSuppressReason =
    normalizeRemoteProbeText(context.suppressReason, 120) ||
    (
      shouldReturnSuppressedPlan
        ? getForegroundProbeRefreshSuppressReason(syncResult, remoteChangeKind)
        : ""
    );
  const isSameMachineWrite =
    syncResult?.sameSessionRemoteWrite === true ||
    syncResult?.sameDeviceRemoteWrite === true ||
    context.sameSessionRemoteWrite === true ||
    context.sameDeviceRemoteWrite === true ||
    remoteChangeKind === "same_session_write" ||
    remoteChangeKind === "same_device_write";

  if (!shouldApplyAutoPullRefreshForSyncResult(syncResult)) {
    if (isSameMachineWrite && syncResult?.action === "no_change") {
      const suppressedPolicy =
        source === "foreground"
          ? "foreground_probe_suppressed"
          : "same_machine_suppressed";
      const suppressedReason = explicitSuppressReason || "same_machine_write";
      return {
        shouldApply: false,
        shouldReload: false,
        shouldNotify: false,
        suppressMessage: true,
        reason: suppressedReason,
        source,
        action: "no_change",
        refreshPlan: createSuppressedRemoteChangeRefreshPlan(syncResult, {
          policy: suppressedPolicy,
          suppressReason: suppressedReason,
          remoteChangeKind,
        }),
      };
    }
    const reason =
      explicitSuppressReason ||
      normalizeRemoteProbeText(syncResult?.reason, 120) ||
      normalizeRemoteProbeText(syncResult?.action, 120) ||
      "not_applicable";
    return {
      shouldApply: false,
      shouldReload: false,
      shouldNotify: false,
      suppressMessage: true,
      reason,
      source,
      action: syncResult?.action || "unknown",
      refreshPlan:
        shouldReturnSuppressedPlan && explicitSuppressReason
          ? createSuppressedRemoteChangeRefreshPlan(syncResult, {
              policy: "foreground_probe_suppressed",
              suppressReason: explicitSuppressReason,
              remoteChangeKind,
            })
          : null,
    };
  }

  const action = syncResult.action || "pulled";
  const refreshPlan = getAutoPullRefreshPlan({
    ...context,
    action,
    allowThreadSoftPrompt: action === "merged_read_progress",
  });
  const shouldNotify =
    refreshPlan.shouldReload || isSoftAutoPullRefreshNotificationPlan(refreshPlan);
  if (isSameMachineWrite && refreshPlan.policy !== "settings_dirty") {
    if (
      isMergedReadProgressRefreshAction(action) &&
      refreshPlan.policy === "read_progress_merged_inline"
    ) {
      return {
        shouldApply: true,
        shouldReload: false,
        shouldNotify: false,
        suppressMessage: true,
        reason: "same_machine_read_progress_merged",
        source,
        action,
        refreshPlan,
      };
    }
    const suppressedPolicy =
      source === "foreground"
        ? "foreground_probe_suppressed"
        : "same_machine_suppressed";
    return {
      shouldApply: false,
      shouldReload: false,
      shouldNotify: false,
      suppressMessage: true,
      reason: "same_machine_write",
      source,
      action,
      refreshPlan: createSuppressedRemoteChangeRefreshPlan(syncResult, {
        policy: suppressedPolicy,
        suppressReason: "same_machine_write",
        remoteChangeKind,
      }),
    };
  }

  return {
    shouldApply: true,
    shouldReload: refreshPlan.shouldReload === true,
    shouldNotify,
    suppressMessage: !shouldNotify,
    reason: refreshPlan.policy,
    source,
    action,
    refreshPlan,
  };
};

const getAutoPullRefreshDisplayMessage = (plan, messages) => {
  if (plan.policy === "settings_dirty") {
    return messages.dirtySettingsMessage;
  }
  if (plan.policy === "read_progress_merged_inline") {
    return messages.inlineReadProgressMessage || messages.threadPageMessage;
  }
  return messages.threadPageMessage;
};

const applyReadProgressMergedInlineRefresh = (plan, options = {}) => {
  if (plan?.policy !== "read_progress_merged_inline") {
    return null;
  }
  if (plan.pageType !== "lightweight_list") {
    return {
      status: "skipped",
      reason: plan.pageType || "not_lightweight_list",
    };
  }
  const refreshReadProgressList =
    typeof options.refreshReadProgressList === "function"
      ? options.refreshReadProgressList
      : scheduleProgressJumpButtonsRefresh;
  if (typeof refreshReadProgressList !== "function") {
    return {
      status: "skipped",
      reason: "refresh_unavailable",
    };
  }
  refreshReadProgressList();
  return {
    status: "scheduled",
    reason: "read_progress_merged_inline",
  };
};

const getAutoPullRefreshReason = (options = {}, action = "pulled") =>
  options.reason || `auto_pull:${action}`;

const getAutoPullRefreshMessages = (options = {}, action = "pulled") => {
  const defaultMessages = getDefaultAutoPullRefreshMessages(action, options);
  if (!options.messages || typeof options.messages !== "object") {
    return defaultMessages;
  }
  return {
    ...defaultMessages,
    ...options.messages,
  };
};

const scheduleAutoPullReload = (options = {}) => {
  const locationObject = options.locationObject || window.location;
  const setTimeoutFn = options.setTimeoutFn || setTimeout;
  const reloadDelayMs = getNormalizedAutoPullReloadDelayMs(
    options.reloadDelayMs
  );
  const normalizedReason =
    normalizeRemoteProbeText(options.reason, 120) || "auto_pull";
  if (pendingAutoPullReloadTimer) {
    return {
      status: "already_scheduled",
      reloadDelayMs,
      reason: pendingAutoPullReloadReason || normalizedReason,
    };
  }

  pendingAutoPullReloadReason = normalizedReason;
  pendingAutoPullReloadTimer = setTimeoutFn(() => {
    pendingAutoPullReloadTimer = null;
    pendingAutoPullReloadReason = "";
    if (locationObject && typeof locationObject.reload === "function") {
      locationObject.reload();
    }
  }, reloadDelayMs);

  return {
    status: "scheduled",
    reloadDelayMs,
    reason: normalizedReason,
  };
};

const applyAutoPullRefreshPolicy = (options = {}) => {
  const action =
    options.action === "force_pulled" ||
    options.action === "merged_read_progress"
      ? options.action
      : "pulled";
  const messages = getAutoPullRefreshMessages(options, action);
  const showMessageFn = options.showMessage || showMessage;
  const shouldShowMessage = options.suppressMessage !== true;
  const plan =
    options.refreshPlan &&
    typeof options.refreshPlan === "object" &&
    typeof options.refreshPlan.policy === "string"
      ? options.refreshPlan
      : getAutoPullRefreshPlan(options);
  const refreshReason = getAutoPullRefreshReason(options, action);
  console.log("S1 Plus: 自动拉取刷新策略判定", {
    action,
    reason: refreshReason,
    policy: plan.policy,
    pageType: plan.pageType,
    shouldReload: plan.shouldReload,
    suppressMessage: shouldShowMessage ? "no" : "yes",
  });
  if (!plan.shouldReload) {
    const inlineRefresh = applyReadProgressMergedInlineRefresh(plan, options);
    if (shouldShowMessage) {
      showMessageFn(getAutoPullRefreshDisplayMessage(plan, messages), null);
    }
    return {
      ...plan,
      inlineRefresh,
      reloadSchedule: {
        status: "suppressed",
        reason: plan.policy,
      },
    };
  }

  // Keep the reload countdown behind the queued success state when a fast sync
  // is still honoring the indicator's minimum running time.
  const indicatorSettleDelayMs =
    getAutoSyncIndicatorDeferredResolveRemainingMs();
  const effectiveReloadDelayMs =
    plan.reloadDelayMs + indicatorSettleDelayMs;
  const reloadSchedule = scheduleAutoPullReload({
    reason: refreshReason,
    reloadDelayMs: effectiveReloadDelayMs,
    locationObject: options.locationObject,
    setTimeoutFn: options.setTimeoutFn,
  });
  if (reloadSchedule.status !== "already_scheduled" && shouldShowMessage) {
    const showReloadMessage = () => {
      showMessageFn(messages.reloadMessage, true, {
        durationMs: Math.max(
          3000,
          plan.reloadDelayMs + AUTO_PULL_RELOAD_TOAST_GRACE_MS
        ),
      });
    };
    if (indicatorSettleDelayMs > 0) {
      (options.setTimeoutFn || setTimeout)(
        showReloadMessage,
        indicatorSettleDelayMs
      );
    } else {
      showReloadMessage();
    }
  }
  return {
    ...plan,
    reloadSchedule: {
      ...reloadSchedule,
      indicatorSettleDelayMs,
    },
  };
};

const applyRefreshPolicyForSyncResult = (syncResult, options = {}) => {
  const decision =
    options.remoteChangeDecision ||
    decideWhatToDoWithRemoteChange(syncResult, options);

  if (!decision.shouldApply) {
    logSuppressedRemoteChangeDecision(decision, syncResult, options);
    return decision.refreshPlan || null;
  }

  const action = decision.action || syncResult?.action || "pulled";
  const suppressMessage = Object.prototype.hasOwnProperty.call(
    options,
    "suppressMessage"
  )
    ? options.suppressMessage
    : decision.suppressMessage;
  return applyAutoPullRefreshPolicy({
    ...options,
    action,
    suppressMessage,
    allowThreadSoftPrompt: action === "merged_read_progress",
    refreshPlan: decision.refreshPlan,
  });
};

const s1pNormalizeSyncResultPhaseSource = (source = "generic") => {
  switch (source) {
    case "background":
    case "daily_startup":
    case "per_load":
    case "foreground":
      return source;
    default:
      return "generic";
  }
};

const s1pGetSyncResultPhaseConflictPauseIntent = (result = null) => {
  if (result?.status === "conflict") {
    return {
      kind: "pause",
      reason:
        normalizeRemoteProbeText(result.reason, 120) || "sync_conflict",
    };
  }
  if (
    result?.status === "success" &&
    result.action === "skipped_push_on_startup"
  ) {
    return {
      kind: "pause",
      reason:
        result.reason === "local_changed_during_sync"
          ? "local_changed_during_sync"
          : "startup_local_newer",
    };
  }
  if (result?.status === "success") {
    return { kind: "clear", reason: "successful_sync" };
  }
  return null;
};

const s1pGetSyncResultPhaseRetryIntent = (
  result = null,
  { source = "generic" } = {}
) => {
  const normalizedSource = s1pNormalizeSyncResultPhaseSource(source);
  if (normalizedSource === "background") {
    if (
      result?.status === "failure" &&
      result.retryable !== false &&
      !result.failureState?.open
    ) {
      return {
        kind: "background",
        reason: "failure",
        delayMs: 1200,
      };
    }
    if (result?.status === "skipped" && result.reason === "lock_lost") {
      return {
        kind: "background",
        reason: "lock_lost",
        delayMs: 1200,
      };
    }
    return null;
  }
  if (normalizedSource !== "foreground") {
    return null;
  }
  const isRetryableFailure = Boolean(
    result?.status === "failure" &&
      result.retryable !== false &&
      !result.failureState?.open
  );
  const isRetryableSkip = Boolean(
    result?.status === "skipped" &&
      (result.reason === "foreground_followup_lock_unavailable" ||
        result.reason === "foreground_sync_in_flight" ||
        result.reason === "lock_lost")
  );
  const isRetryableSoftBlock = Boolean(
    result?.status === "blocked" &&
      result.blockLevel === "soft" &&
      isForegroundProbeRetryableSoftBlockReason(result.reason)
  );
  if (!isRetryableFailure && !isRetryableSkip && !isRetryableSoftBlock) {
    return null;
  }
  return {
    kind: "foreground",
    reason:
      normalizeRemoteProbeText(result.reason, 120) ||
      (isRetryableFailure ? "failure" : "retryable"),
    delayMs: isRetryableFailure
      ? FOREGROUND_REMOTE_SYNC_RETRY_BASE_DELAY_MS
      : Math.max(0, Number(result.retryAfterMs) || 0),
  };
};

const s1pGetSyncResultPhaseNotificationIntent = (
  result = null,
  { source = "generic", refreshIntent = null } = {}
) => {
  const normalizedSource = s1pNormalizeSyncResultPhaseSource(source);
  if (result?.status === "conflict") {
    return {
      kind:
        result.reason === "local_changed_during_sync"
          ? "conflict_local_changed_during_sync"
          : "conflict",
    };
  }
  if (result?.status === "failure") {
    return { kind: "failure" };
  }
  if (result?.status === "skipped") {
    switch (result.reason) {
      case "conflict_paused":
        return { kind: "conflict_paused" };
      case "lock_lost":
        return { kind: "lock_lost" };
      case "circuit_open":
        return { kind: "circuit_open" };
      default:
        return { kind: "none" };
    }
  }
  if (
    result?.status === "success" &&
    result.action === "skipped_push_on_startup"
  ) {
    return {
      kind:
        result.reason === "local_changed_during_sync"
          ? "startup_local_changed_during_sync"
          : "startup_local_newer",
    };
  }
  if (
    result?.status === "success" &&
    normalizedSource === "daily_startup" &&
    refreshIntent?.kind === "suppress" &&
    refreshIntent.decision?.reason !== "same_machine_write" &&
    !refreshIntent.decision?.refreshPlan &&
    result.action !== "pushed_initial"
  ) {
    return { kind: "success_current" };
  }
  return { kind: "none" };
};

const { s1pCreateSyncResultPhasePolicy } = createSyncResultPhasePolicyModule({
  applyRefreshPolicyForSyncResult,
  clearAutoSyncConflictPause,
  decideWhatToDoWithRemoteChange,
  logSuppressedRemoteChangeDecision,
  normalizeRemoteProbeText,
  s1pGetSyncResultPhaseConflictPauseIntent,
  s1pGetSyncResultPhaseNotificationIntent,
  s1pGetSyncResultPhaseRetryIntent,
  s1pNormalizeSyncResultPhaseSource,
  setAutoSyncConflictPause,
});

const s1pSyncResultPhasePolicy = s1pCreateSyncResultPhasePolicy();

const s1pHasScheduledSyncResultPhaseRetry = (retryResult) => {
  const status = String(retryResult?.status || "");
  return status === "scheduled" || status === "already_scheduled";
};

const hasScheduledAutoPullReload = (refreshPlan) => {
  const reloadStatus = String(refreshPlan?.reloadSchedule?.status || "");
  return reloadStatus === "scheduled" || reloadStatus === "already_scheduled";
};

const handleInitialForegroundRemoteFreshnessCheck = async (overrides = {}) => {
  const settings = overrides.settingsSnapshot || getSettings();
  if (!isForegroundRemoteFreshnessCheckEnabled(settings)) {
    recordSyncTraceEvent("initial_foreground_probe_skipped", {
      scope: "foreground_probe",
      status: "skipped",
      message: "首次可见自动拉取检查未启用",
    });
    return false;
  }
  if (document.visibilityState !== "visible") {
    recordSyncTraceEvent("initial_foreground_probe_skipped", {
      scope: "foreground_probe",
      status: "skipped",
      message: "首次可见自动拉取检查因页面不可见而跳过",
      details: { visibilityState: document.visibilityState || "" },
    });
    return false;
  }
  const triggerForegroundRemoteFreshnessProbeFn =
    overrides.triggerForegroundRemoteFreshnessProbe ||
    triggerForegroundRemoteFreshnessProbe;

  // 新开页面不会触发“回到前台”事件；这里补一次首次可见探测，
  // 同时继续复用共享冷却和跨标签锁，避免多标签重复请求云端。
  const probeResult = await triggerForegroundRemoteFreshnessProbeFn(
    SYNC_TRIGGER_SOURCE_PAGE_LOAD_VISIBLE,
    overrides.triggerForegroundRemoteFreshnessProbeOverrides || {}
  );
  return hasScheduledAutoPullReload(probeResult?.refreshPlan);
};

const isVisibleRemoteFreshnessPollingReason = (reason = "") => {
  const normalizedReason = normalizeRemoteProbeText(reason, 120);
  return (
    normalizedReason === SYNC_TRIGGER_SOURCE_VISIBLE_POLL ||
    normalizedReason === "visible_poll_active" ||
    normalizedReason === "visible_poll_idle"
  );
};

const shouldEmitForegroundProbeFeedback = (feedbackKey, now = Date.now()) => {
  const normalizedKey = normalizeRemoteProbeText(feedbackKey, 160);
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  if (!normalizedKey) {
    return false;
  }
  if (
    lastForegroundProbeFeedbackState.key === normalizedKey &&
    normalizedNow - lastForegroundProbeFeedbackState.timestamp <
    FOREGROUND_PROBE_FEEDBACK_COOLDOWN_MS
  ) {
    return false;
  }
  lastForegroundProbeFeedbackState = {
    key: normalizedKey,
    timestamp: normalizedNow,
  };
  return true;
};

const getForegroundProbeFeedbackDescriptor = (result) => {
  if (!result || typeof result !== "object") {
    return null;
  }

  if (result.status === "skipped") {
    return null;
  }

  if (result.status !== "changed") {
    return null;
  }

  const syncResult = result.syncRequestResult;
  if (!syncResult || typeof syncResult !== "object") {
    return null;
  }

  if (syncResult.status === "blocked") {
    return null;
  }

  if (
    syncResult.status === "success" &&
    syncResult.action === "skipped_push_on_startup"
  ) {
    return {
      key: "foreground_probe_local_changes_block_pull",
      message:
        "检测到云端有变化，但当前标签页还有未稳定的本地状态。已先暂停这次自动拉取；如需立即处理，请发起一次全局手动同步。",
      isSuccess: false,
      allowDuringPolling: true,
    };
  }

  if (syncResult.status === "conflict") {
    return {
      key: "foreground_probe_conflict_detected",
      message:
        "检测到云端与本地都可能已有变化，已暂停自动处理。请发起一次全局手动同步决定保留哪一侧。",
      isSuccess: false,
      allowDuringPolling: true,
    };
  }

  if (syncResult.status === "skipped") {
    return null;
  }

  return null;
};

const maybeShowForegroundProbeFeedback = (result, options = {}) => {
  const descriptor = getForegroundProbeFeedbackDescriptor(result);
  if (!descriptor) {
    return false;
  }

  const normalizedTriggerReason =
    normalizeRemoteProbeText(options.triggerReason, 120) || "";
  if (
    isVisibleRemoteFreshnessPollingReason(normalizedTriggerReason) &&
    descriptor.allowDuringPolling !== true
  ) {
    return false;
  }

  const now =
    normalizeRemoteProbeTimestamp(options.now) || Date.now();
  if (!shouldEmitForegroundProbeFeedback(descriptor.key, now)) {
    return false;
  }

  const showMessageFn = options.showMessage || showMessage;
  showMessageFn(descriptor.message, descriptor.isSuccess);
  return true;
};

const finalizeForegroundProbeResult = (result, options = {}) => {
  const normalizedTimestamp =
    normalizeRemoteProbeTimestamp(options.timestamp) || Date.now();
  const triggeredSyncResult =
    typeof options.triggeredSyncResult === "string"
      ? options.triggeredSyncResult
      : formatForegroundProbeSyncResultForDiagnostics(result?.syncRequestResult);
  const remoteUpdatedAt = Object.prototype.hasOwnProperty.call(
    options,
    "remoteUpdatedAt"
  )
    ? options.remoteUpdatedAt
    : result?.remoteUpdatedAt ?? result?.lastObservedRemoteUpdatedAt ?? null;
  const lastSyncedRemoteUpdatedAt = Object.prototype.hasOwnProperty.call(
    options,
    "lastSyncedRemoteUpdatedAt"
  )
    ? options.lastSyncedRemoteUpdatedAt
    : result?.lastSyncedRemoteUpdatedAt ?? null;

  recordForegroundProbeDiagnostics({
    timestamp: normalizedTimestamp,
    remoteUpdatedAt,
    result: getForegroundProbeDiagnosticResult(result),
    probeResult: result,
    syncRequestResult: result?.syncRequestResult,
    triggeredSync:
      typeof options.triggeredSync === "boolean"
        ? options.triggeredSync
        : Boolean(result?.syncRequestResult),
    triggeredSyncResult,
    lastSyncedRemoteUpdatedAt,
    sameSessionRemoteWrite:
      options.sameSessionRemoteWrite === true ||
      result?.sameSessionRemoteWrite === true,
    sameDeviceRemoteWrite:
      options.sameDeviceRemoteWrite === true ||
      result?.sameDeviceRemoteWrite === true,
    writerMatchKind:
      options.writerMatchKind || result?.writerMatchKind || result?.remoteChangeKind || "",
    remoteWriter: options.remoteWriter || result?.remoteWriter || null,
    triggerSource: options.triggerReason,
    triggerReason: options.triggerReason,
  });
  maybeShowForegroundProbeFeedback(result, {
    triggerReason: options.triggerReason,
    showMessage: options.showMessage,
    now: normalizedTimestamp,
  });
  return result;
};

const getPendingAutoSyncRecoveryFn = (overrides = {}) =>
  overrides.recoverPendingAutoSyncIfNeeded || recoverPendingAutoSyncIfNeeded;
const hasScheduledPendingAutoSyncRecovery = (result = null) =>
  [result?.status, result?.foregroundRecovery?.status].some(
    (status) => status === "scheduled" || status === "already_scheduled"
  );

const resyncForegroundStateFromStorageSnapshot = (
  overrides = {},
  { includeSettings = false, forceApplySettingsWhenUnchanged = false } = {}
) => {
  const syncCoreDataFromStorageSnapshotIfNeededFn =
    overrides.syncCoreDataFromStorageSnapshotIfNeeded ||
    syncCoreDataFromStorageSnapshotIfNeeded;
  const coreDataSnapshotResyncResult = syncCoreDataFromStorageSnapshotIfNeededFn({
    applyImmediately: true,
  });

  let settingsSnapshotResynced = false;
  if (includeSettings) {
    const syncSettingsFromStorageSnapshotIfNeededFn =
      overrides.syncSettingsFromStorageSnapshotIfNeeded ||
      syncSettingsFromStorageSnapshotIfNeeded;
    settingsSnapshotResynced = syncSettingsFromStorageSnapshotIfNeededFn({
      forceFullApply: forceApplySettingsWhenUnchanged,
      applyImmediately: true,
      forceApplyWhenUnchanged: forceApplySettingsWhenUnchanged,
    });
  }

  return {
    coreDataSnapshotResyncResult,
    settingsSnapshotResynced,
  };
};

const handlePendingAutoSyncRecoveryPageShow = (
  event,
  overrides = {}
) => {
  if (event && event.persisted) {
    console.log("S1 Plus: 检测到页面从 bfcache 恢复，检查待同步任务...");
    resyncForegroundStateFromStorageSnapshot(overrides);
  }
  const recoveryResult = getPendingAutoSyncRecoveryFn(overrides)(overrides);

  if (!(event && event.persisted)) {
    return Promise.resolve(
      createForegroundTriggerSkippedResult("pageshow_not_persisted")
    );
  }
  if (hasScheduledPendingAutoSyncRecovery(recoveryResult)) {
    return Promise.resolve({
      status: "skipped",
      reason: FOREGROUND_PROBE_SKIP_REASON_PENDING_RECOVERY_SETTLE,
      recoveryResult,
    });
  }

  return triggerForegroundRemoteFreshnessProbe(
    SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
    overrides
  );
};

const handlePendingAutoSyncRecoveryVisibilityChange = (overrides = {}) => {
  if (document.visibilityState !== "visible") {
    return Promise.resolve(createForegroundTriggerSkippedResult("document_hidden"));
  }

  const { coreDataSnapshotResyncResult } =
    resyncForegroundStateFromStorageSnapshot(overrides);
  const recoveryResult = getPendingAutoSyncRecoveryFn(overrides)(overrides);
  if (hasScheduledPendingAutoSyncRecovery(recoveryResult)) {
    return Promise.resolve({
      status: "skipped",
      reason: FOREGROUND_PROBE_SKIP_REASON_PENDING_RECOVERY_SETTLE,
      recoveryResult,
      coreDataSnapshotResyncResult,
    });
  }
  return triggerForegroundRemoteFreshnessProbe(
    SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
    overrides
  );
};

const s1pInitializePendingAutoSyncRecoverySupport = (adapter = {}) => {
  const bindActivityHooks =
    adapter.bindActivityHooks || bindVisibleRemoteFreshnessPollingActivityHooks;
  const bindForegroundPendingChange =
    adapter.bindForegroundPendingChange ||
    s1pBindForegroundRemoteSyncPendingChangeHook;
  const syncPolling =
    adapter.syncPolling || syncVisibleRemoteFreshnessPollingForCurrentState;
  const stopPolling = adapter.stopPolling || stopVisibleRemoteFreshnessPolling;
  const activityBinding = bindActivityHooks();
  const disposeActivityHooks =
    typeof activityBinding === "function"
      ? activityBinding
      : typeof activityBinding?.dispose === "function"
        ? activityBinding.dispose
        : null;
  let disposeForegroundPendingChange = null;
  try {
    const foregroundPendingChangeBinding = bindForegroundPendingChange();
    disposeForegroundPendingChange =
      typeof foregroundPendingChangeBinding === "function"
        ? foregroundPendingChangeBinding
        : typeof foregroundPendingChangeBinding?.dispose === "function"
          ? foregroundPendingChangeBinding.dispose
          : null;
    syncPolling({ resetActivity: true });
  } catch (error) {
    clearForegroundRemoteSyncRetryForCurrentOwner();
    clearForegroundRemoteSyncRecovery();
    disposeForegroundPendingChange?.();
    disposeActivityHooks?.();
    throw error;
  }
  let disposed = false;
  return {
    status: "initialized",
    dispose: () => {
      if (disposed) {
        return { status: "skipped", reason: "already_disposed" };
      }
      disposed = true;
      stopPolling();
      clearForegroundRemoteSyncRetryForCurrentOwner();
      clearForegroundRemoteSyncRecovery();
      disposeForegroundPendingChange?.();
      disposeActivityHooks?.();
      return { status: "disposed" };
    },
  };
};

const requestBackgroundSyncRun = (
  reason = "pending_update",
  delayMs = 0
) => {
  if (getActiveAutoSyncConflictPause()) {
    clearAutoSyncRuntimeQueue();
    recordSyncTraceEvent("background_request_skipped", {
      scope: "background_auto_sync",
      status: "skipped",
      message: "后台自动同步请求被冲突暂停拦截",
      details: { reason, blockReason: "conflict_paused" },
    });
    return;
  }

  const settings = getSettings();
  if (
    !settings.syncRemoteEnabled ||
    !settings.syncAutoEnabled ||
    !getLocalSyncDeviceId(settings) ||
    !settings.syncRemoteGistId ||
    !settings.syncRemotePat
  ) {
    clearAutoSyncRuntimeQueue();
    recordSyncTraceEvent("background_request_skipped", {
      scope: "background_auto_sync",
      status: "skipped",
      message: "后台自动同步请求被配置门禁拦截",
      details: { reason, blockReason: "sync_not_ready" },
    });
    return;
  }

  hasPendingBackgroundSync = true;
  setAutoSyncIndicatorPendingPhase(reason);
  recordSyncTraceEvent("background_request_queued", {
    scope: "background_auto_sync",
    status: "scheduled",
    message: "后台自动同步请求已进入本标签页队列",
    details: { reason, delayMs },
  });

  if (isInitialSyncInProgress || isBackgroundAutoSyncInProgress) {
    recordSyncTraceEvent("background_request_waiting", {
      scope: "background_auto_sync",
      status: "scheduled",
      message: "后台自动同步等待当前同步结束",
      details: {
        reason,
        isInitialSyncInProgress,
        isBackgroundAutoSyncInProgress,
      },
    });
    return;
  }

  if (backgroundSyncRetryTimeout) {
    clearTimeout(backgroundSyncRetryTimeout);
  }
  backgroundSyncRetryTimeout = setTimeout(() => {
    backgroundSyncRetryTimeout = null;
    triggerRemoteSyncPush(reason);
  }, Math.max(0, delayMs));
};

const syncLifecycleLocalMutationFinalizers = [];
let syncLifecycleCheckpointDepth = 0;
const isSyncLifecycleCheckpointActive = () =>
  syncLifecycleCheckpointDepth > 0;
const normalizeSyncLifecyclePhase = (phase = "") => {
  const normalized = String(phase || "").trim();
  return ["hidden", "visible", "pagehide", "beforeunload", "pageshow"].includes(
    normalized
  )
    ? normalized
    : "";
};
const registerSyncLifecycleLocalMutationFinalizer = (
  name = "",
  handler = null
) => {
  const normalizedName =
    normalizeSyncDiagnosticText(name, 80) ||
    `finalizer_${syncLifecycleLocalMutationFinalizers.length + 1}`;
  if (typeof handler !== "function") {
    return () => {};
  }
  const existingIndex = syncLifecycleLocalMutationFinalizers.findIndex(
    (item) => item.name === normalizedName
  );
  const entry = { name: normalizedName, handler };
  if (existingIndex >= 0) {
    syncLifecycleLocalMutationFinalizers[existingIndex] = entry;
  } else {
    syncLifecycleLocalMutationFinalizers.push(entry);
  }
  return () => {
    const index = syncLifecycleLocalMutationFinalizers.findIndex(
      (item) => item === entry
    );
    if (index >= 0) {
      syncLifecycleLocalMutationFinalizers.splice(index, 1);
    }
  };
};
const runSyncLifecycleLocalMutationFinalizers = (context = {}) => {
  const results = [];
  syncLifecycleLocalMutationFinalizers.forEach(({ name, handler }) => {
    try {
      const result = handler(context);
      results.push({
        name,
        status: result && result.status ? result.status : "completed",
        result: result && typeof result === "object" ? result : null,
      });
    } catch (error) {
      const errorMessage = error?.message || String(error);
      results.push({ name, status: "failure", error: errorMessage });
      recordSyncTraceEvent("sync_lifecycle_finalizer_failed", {
        scope: "sync_lifecycle_checkpoint",
        status: "failure",
        message: "同步生命周期本地收尾器执行失败",
        details: {
          name,
          phase: context.phase || "",
          reason: context.reason || "",
          error: errorMessage,
        },
        level: "error",
      });
    }
  });
  return results;
};

// [MODIFIED] 共享后台推送防抖调度器：跨标签合并 dirty，由一个 owner 标签页负责 timer。
let readProgressSyncDebounceDueAt = 0;
let readProgressSyncDebounceReason = "";
let sharedBackgroundSyncDebounceTimer = null;
let sharedBackgroundSyncDebounceTimerIsExternal = false;
let sharedBackgroundSyncDebounceTimerDueAt = 0;
let sharedBackgroundSyncDebounceTimerGeneration = 0;
let sharedBackgroundSyncDebounceHeartbeatTimer = null;
let sharedBackgroundSyncDebounceOwnerRecoveryTimer = null;
let sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal = false;
let sharedBackgroundSyncDebounceOwnerRecoveryTimerDueAt = 0;
let lastSharedBackgroundSyncRescheduleLogKey = "";
let lastSharedBackgroundSyncRescheduleLogAt = 0;

const clearReadProgressSyncDebounceState = () => {
  readProgressSyncDebounceDueAt = 0;
  readProgressSyncDebounceReason = "";
};
const setReadProgressSyncDebounceState = (dueAt, reason) => {
  readProgressSyncDebounceDueAt = Math.max(0, Number(dueAt) || 0);
  readProgressSyncDebounceReason = String(reason || "").trim();
};
const normalizeBackgroundSyncDebounceSource = (source = "general") =>
  String(source || "").trim() === "read_progress" ? "read_progress" : "general";
const getBackgroundSyncDebounceReason = (source = "general") =>
  normalizeBackgroundSyncDebounceSource(source) === "read_progress"
    ? "debounced_read_progress"
    : "debounced_local_change";
const getBackgroundSyncDebounceSettleMs = (source = "general") => {
  if (normalizeBackgroundSyncDebounceSource(source) !== "read_progress") {
    return DEFAULT_SYNC_DEBOUNCE_MS;
  }
  return isLanSyncTransportActive()
    ? READ_PROGRESS_SYNC_DEBOUNCE_LAN_MS
    : READ_PROGRESS_SYNC_DEBOUNCE_MS;
};
const normalizeBackgroundSyncDebounceTimestamp = (value) => {
  const normalized = Number(value);
  return Number.isFinite(normalized) && normalized > 0 ? normalized : 0;
};
const getBackgroundSyncDebounceTabId = (options = {}) =>
  normalizeSyncDiagnosticText(options.tabId, 120) ||
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID;
const shouldLogSharedBackgroundSyncReschedule = ({
  reason = "",
  lockIdentity = "",
  now = Date.now(),
} = {}) => {
  const normalizedReason =
    normalizeSyncDiagnosticText(reason, 80) || "unknown";
  const normalizedNow = Number(now) || Date.now();
  const key = `${normalizedReason}:${normalizeSyncDiagnosticText(lockIdentity, 240)}`;
  if (
    key === lastSharedBackgroundSyncRescheduleLogKey &&
    normalizedNow - lastSharedBackgroundSyncRescheduleLogAt <
      SHARED_BACKGROUND_SYNC_RESCHEDULE_LOG_THROTTLE_MS
  ) {
    return false;
  }
  lastSharedBackgroundSyncRescheduleLogKey = key;
  lastSharedBackgroundSyncRescheduleLogAt = normalizedNow;
  return true;
};
const normalizeBackgroundSyncDebounceSources = (value) => {
  const source = sanitizeRecordObject(value);
  const normalizedSources = {};
  Object.keys(source).forEach((key) => {
    const normalizedKey = normalizeBackgroundSyncDebounceSource(key);
    const count = Math.max(0, Math.floor(Number(source[key]) || 0));
    if (count > 0) {
      normalizedSources[normalizedKey] =
        (normalizedSources[normalizedKey] || 0) + count;
    }
  });
  return normalizedSources;
};
const normalizeBackgroundSyncDebounceThreadIds = (value) => {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set();
  const threadIds = [];
  value.forEach((item) => {
    const threadId =
      normalizeNumericId(item) || normalizeSyncDiagnosticText(item, 40);
    if (!threadId || seen.has(threadId)) {
      return;
    }
    seen.add(threadId);
    threadIds.push(threadId);
  });
  return threadIds.slice(0, BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT);
};
const normalizeBackgroundSyncDebounceState = (value) => {
  if (!isObjectRecord(value)) {
    return null;
  }
  const generation = Math.max(0, Math.floor(Number(value.generation) || 0));
  const dueAt = normalizeBackgroundSyncDebounceTimestamp(value.dueAt);
  const maxWaitUntil = normalizeBackgroundSyncDebounceTimestamp(
    value.maxWaitUntil
  );
  const firstDirtyAt = normalizeBackgroundSyncDebounceTimestamp(
    value.firstDirtyAt
  );
  const lastDirtyAt = normalizeBackgroundSyncDebounceTimestamp(
    value.lastDirtyAt
  );
  const maxLastModified = normalizeBackgroundSyncDebounceTimestamp(
    value.maxLastModified ?? value.lastModified
  );
  if (
    generation <= 0 ||
    dueAt <= 0 ||
    maxWaitUntil <= 0 ||
    firstDirtyAt <= 0 ||
    lastDirtyAt <= 0 ||
    maxLastModified <= 0
  ) {
    return null;
  }
  const sources = normalizeBackgroundSyncDebounceSources(value.sources);
  const reason =
    normalizeSyncDiagnosticText(value.reason, 80) ||
    (sources.general
      ? "debounced_local_change"
      : getBackgroundSyncDebounceReason("read_progress"));
  const rawDueSource = String(value.dueSource || "").trim();
  let dueSource = "read_progress";
  if (rawDueSource) {
    dueSource = normalizeBackgroundSyncDebounceSource(rawDueSource);
  } else if (reason === "debounced_local_change") {
    dueSource = "general";
  }
  // [ARCH-INV-1] 登记时的内容代数：覆盖清理按内容判定，缺失为 null（保守视为未覆盖）。
  // 代数域 [1, ∞)：0/非数字/非法一律视为“缺失”。
  const rawContentGeneration = Number(value.contentGeneration);
  const contentGeneration =
    value.contentGeneration === null ||
    value.contentGeneration === undefined
      ? null
      : Number.isFinite(rawContentGeneration) && rawContentGeneration >= 1
        ? Math.floor(rawContentGeneration)
        : null;
  return {
    version: 1,
    generation,
    contentGeneration,
    ownerTabId: normalizeSyncDiagnosticText(value.ownerTabId, 120),
    ownerLeaseUntil: normalizeBackgroundSyncDebounceTimestamp(
      value.ownerLeaseUntil
    ),
    dueAt,
    maxWaitUntil,
    firstDirtyAt,
    lastDirtyAt,
    maxLastModified,
    sources,
    threadIds: normalizeBackgroundSyncDebounceThreadIds(value.threadIds),
    reason,
    dueSource,
  };
};
const syncReadProgressDebounceStateFromSharedState = (stateInput = null) => {
  const state = stateInput
    ? normalizeBackgroundSyncDebounceState(stateInput)
    : getBackgroundSyncDebounceState();
  if (
    state &&
    state.dueSource === "read_progress" &&
    state.dueAt > Date.now()
  ) {
    setReadProgressSyncDebounceState(state.dueAt, state.reason);
    return;
  }
  clearReadProgressSyncDebounceState();
};
const getBackgroundSyncDebounceState = () =>
  normalizeBackgroundSyncDebounceState(
    GM_getValue(BACKGROUND_SYNC_DEBOUNCE_STATE_KEY, null)
  );
const setBackgroundSyncDebounceState = (state) => {
  const normalized = normalizeBackgroundSyncDebounceState(state);
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  if (!normalized) {
    GM_deleteValue(BACKGROUND_SYNC_DEBOUNCE_STATE_KEY);
    syncReadProgressDebounceStateFromSharedState(null);
    return null;
  }
  GM_setValue(BACKGROUND_SYNC_DEBOUNCE_STATE_KEY, normalized);
  syncReadProgressDebounceStateFromSharedState(normalized);
  return normalized;
};
const stopSharedBackgroundSyncDebounceOwnerHeartbeat = () => {
  if (sharedBackgroundSyncDebounceHeartbeatTimer) {
    clearInterval(sharedBackgroundSyncDebounceHeartbeatTimer);
    sharedBackgroundSyncDebounceHeartbeatTimer = null;
  }
};
const clearSharedBackgroundSyncDebounceTimer = ({
  stopHeartbeat = true,
} = {}) => {
  if (sharedBackgroundSyncDebounceTimer) {
    if (!sharedBackgroundSyncDebounceTimerIsExternal) {
      clearTimeout(sharedBackgroundSyncDebounceTimer);
    }
    sharedBackgroundSyncDebounceTimer = null;
  }
  sharedBackgroundSyncDebounceTimerIsExternal = false;
  sharedBackgroundSyncDebounceTimerDueAt = 0;
  sharedBackgroundSyncDebounceTimerGeneration = 0;
  if (stopHeartbeat) {
    stopSharedBackgroundSyncDebounceOwnerHeartbeat();
  }
};
const clearSharedBackgroundSyncDebounceOwnerRecoveryTimer = () => {
  if (sharedBackgroundSyncDebounceOwnerRecoveryTimer) {
    if (!sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal) {
      clearTimeout(sharedBackgroundSyncDebounceOwnerRecoveryTimer);
    }
    sharedBackgroundSyncDebounceOwnerRecoveryTimer = null;
  }
  sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal = false;
  sharedBackgroundSyncDebounceOwnerRecoveryTimerDueAt = 0;
};
const clearBackgroundSyncDebounceState = () => {
  clearSharedBackgroundSyncDebounceTimer();
  clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  GM_deleteValue(BACKGROUND_SYNC_DEBOUNCE_STATE_KEY);
  clearReadProgressSyncDebounceState();
};

let lastAutoSyncCleanStateFenceLogKey = "";
let lastAutoSyncCleanStateFenceLogAt = 0;

const normalizeAutoSyncCleanStateDirection = (direction = "") => {
  const normalized = String(direction || "").trim();
  return normalized === "push" || normalized === "pull" ? normalized : "";
};

const isAutoSyncCleanStateFenceSource = (source = "") => {
  const normalizedSource = normalizeSyncTriggerSource(source);
  // Local clean state can only prove that an automatic push is already covered.
  // It must not suppress metadata-only pull probes, because another device may
  // have updated the remote Gist while this tab stayed locally clean.
  return normalizedSource === SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH;
};

const getAutoSyncCleanStateSnapshot = (now = Date.now()) => {
  const pending = getPendingAutoSyncRequest();
  const debounceState = getBackgroundSyncDebounceState();
  const lastSuccessfulSyncTs =
    normalizePendingAutoSyncTimestamp(GM_getValue(LAST_SYNC_TIMESTAMP_KEY, 0));
  const lastLocalMutationTs =
    normalizePendingAutoSyncTimestamp(GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0));
  const pendingMaxLastModified =
    pending?.maxLastModified || pending?.lastModified || 0;
  const debounceMaxLastModified = debounceState?.maxLastModified || 0;
  return {
    now,
    lastSuccessfulSyncTs,
    lastLocalMutationTs,
    timeSinceLastSync: lastSuccessfulSyncTs > 0 ? now - lastSuccessfulSyncTs : 0,
    pending,
    pendingExists: Boolean(pending),
    pendingMaxLastModified,
    backgroundDebounceState: debounceState,
    backgroundDebounceExists: Boolean(debounceState),
    backgroundDebounceMaxLastModified: debounceMaxLastModified,
  };
};

const logAutoSyncCleanStateFenceSkip = ({
  direction = "",
  triggerSource = "",
  reason = "",
  snapshot = {},
} = {}) => {
  const now = Number(snapshot.now) || Date.now();
  const logKey = [
    normalizeAutoSyncCleanStateDirection(direction) || "unknown",
    normalizeSyncTriggerSource(triggerSource) || "unknown_source",
    normalizeRemoteProbeText(reason, 80) || "unknown_reason",
  ].join(":");
  if (
    logKey === lastAutoSyncCleanStateFenceLogKey &&
    now - lastAutoSyncCleanStateFenceLogAt <
      AUTO_SYNC_CLEAN_STATE_LOG_THROTTLE_MS
  ) {
    return;
  }
  lastAutoSyncCleanStateFenceLogKey = logKey;
  lastAutoSyncCleanStateFenceLogAt = now;
  emitSyncCompletionLog({
    scope: "clean_state_fence",
    scopeLabel: direction === "pull" ? "自动拉取检查" : "自动推送",
    outcome: "skipped",
    result: {
      status: "skipped",
      reason: "clean_state_fence",
      direction,
      triggerSource,
      triggerReason: reason,
    },
    details: {
      direction,
      triggerSource,
      reason,
      lastSuccessfulSyncTs: snapshot.lastSuccessfulSyncTs || 0,
      lastLocalMutationTs: snapshot.lastLocalMutationTs || 0,
      timeSinceLastSync: snapshot.timeSinceLastSync || 0,
      pendingExists: snapshot.pendingExists === true,
      pendingMaxLastModified: snapshot.pendingMaxLastModified || 0,
      backgroundDebounceExists: snapshot.backgroundDebounceExists === true,
      backgroundDebounceMaxLastModified:
        snapshot.backgroundDebounceMaxLastModified || 0,
    },
  });
};

const shouldSkipAutoSyncDueToCleanState = ({
  direction = "",
  triggerSource = "",
  reason = "",
  now = Date.now(),
  allowCoveredBackgroundDebounceState = false,
} = {}) => {
  const normalizedDirection = normalizeAutoSyncCleanStateDirection(direction);
  const normalizedTriggerSource = normalizeSyncTriggerSource(triggerSource);
  if (
    !normalizedDirection ||
    !isAutoSyncCleanStateFenceSource(normalizedTriggerSource)
  ) {
    return { skip: false, reason: "not_auto_clean_state_source" };
  }

  const snapshot = getAutoSyncCleanStateSnapshot(now);
  const lastSuccessfulSyncTs = snapshot.lastSuccessfulSyncTs;
  if (lastSuccessfulSyncTs <= 0) {
    return { skip: false, reason: "no_successful_sync" };
  }
  if (snapshot.pendingExists) {
    return { skip: false, reason: "pending_auto_sync_request_exists", snapshot };
  }
  if (
    snapshot.backgroundDebounceExists &&
    !(
      allowCoveredBackgroundDebounceState === true &&
      snapshot.backgroundDebounceMaxLastModified <= lastSuccessfulSyncTs
    )
  ) {
    return { skip: false, reason: "background_debounce_state_exists", snapshot };
  }
  // [ARCH-INV-1] 不再比较“本地改动时间 vs 上次同步时间”两个独立时钟，
  // 改用“当前内容代数是否等于基线代数”——只有一个权威，无法被时钟偏移/漏打点绕过。
  const localDirtyState = isLocalContentDirtySinceBaseline();
  if (localDirtyState.dirty) {
    return {
      skip: false,
      reason: localDirtyState.reason || "local_content_dirty_since_baseline",
      snapshot,
      localDirtyState,
    };
  }
  if (
    normalizedDirection === "pull" &&
    snapshot.timeSinceLastSync > AUTO_SYNC_CLEAN_STATE_COOLDOWN_MS
  ) {
    return { skip: false, reason: "pull_cooldown_elapsed", snapshot };
  }

  const result = {
    status: "skipped",
    reason: "clean_state_fence",
    direction: normalizedDirection,
    triggerSource: normalizedTriggerSource,
    triggerReason: normalizeRemoteProbeText(reason, 120) || "",
    lastSuccessfulSyncTs,
    lastLocalMutationTs: snapshot.lastLocalMutationTs,
    timeSinceLastSync: snapshot.timeSinceLastSync,
    pendingExists: snapshot.pendingExists,
    backgroundDebounceExists: snapshot.backgroundDebounceExists,
  };
  logAutoSyncCleanStateFenceSkip({
    direction: normalizedDirection,
    triggerSource: normalizedTriggerSource,
    reason,
    snapshot,
  });
  return {
    skip: true,
    reason: "clean_state_fence",
    snapshot,
    result,
  };
};

const mergeBackgroundSyncDebounceSources = (state, source) => {
  const normalizedSource = normalizeBackgroundSyncDebounceSource(source);
  const sources = normalizeBackgroundSyncDebounceSources(state?.sources);
  sources[normalizedSource] = (sources[normalizedSource] || 0) + 1;
  return sources;
};
const mergeBackgroundSyncDebounceThreadIds = (state, threadId) => {
  const threadIds = normalizeBackgroundSyncDebounceThreadIds(state?.threadIds);
  const normalizedThreadId =
    normalizeNumericId(threadId) ||
    normalizeSyncDiagnosticText(threadId, 40);
  if (normalizedThreadId && !threadIds.includes(normalizedThreadId)) {
    threadIds.push(normalizedThreadId);
  }
  return threadIds.slice(0, BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT);
};
const isBackgroundSyncDebounceRequestAllowed = ({
  settingsSnapshot = null,
  conflictPauseState = undefined,
} = {}) => {
  const settings =
    settingsSnapshot && typeof settingsSnapshot === "object"
      ? settingsSnapshot
      : getSettings();
  if (
    !settings.syncRemoteEnabled ||
    !settings.syncAutoEnabled ||
    !getLocalSyncDeviceId(settings) ||
    !settings.syncRemoteGistId ||
    !settings.syncRemotePat
  ) {
    return { allowed: false, reason: "sync_not_ready" };
  }
  const activeConflictPause =
    conflictPauseState === undefined
      ? getActiveAutoSyncConflictPause()
      : conflictPauseState;
  if (activeConflictPause) {
    return { allowed: false, reason: "conflict_paused" };
  }
  return { allowed: true, reason: "" };
};
const calculateBackgroundSyncDebounceDueAt = ({
  currentState = null,
  source = "general",
  now = Date.now(),
  maxWaitUntil = 0,
} = {}) => {
  const normalizedSource = normalizeBackgroundSyncDebounceSource(source);
  const candidateDueAt =
    now + getBackgroundSyncDebounceSettleMs(normalizedSource);
  const boundedDueAt = Math.min(candidateDueAt, maxWaitUntil || candidateDueAt);
  if (normalizedSource === "general") {
    return {
      dueAt: boundedDueAt,
      reason: getBackgroundSyncDebounceReason("general"),
      dueSource: "general",
    };
  }
  if (
    currentState?.dueSource === "general" ||
    currentState?.reason === "debounced_local_change"
  ) {
    return {
      dueAt: currentState.dueAt,
      reason: currentState.reason,
      dueSource: "general",
    };
  }
  return {
    dueAt: boundedDueAt,
    reason: getBackgroundSyncDebounceReason("read_progress"),
    dueSource: "read_progress",
  };
};
const startSharedBackgroundSyncDebounceOwnerHeartbeat = ({
  tabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
} = {}) => {
  if (sharedBackgroundSyncDebounceHeartbeatTimer) {
    clearInterval(sharedBackgroundSyncDebounceHeartbeatTimer);
  }
  sharedBackgroundSyncDebounceHeartbeatTimer = setInterval(() => {
    if (!refreshBackgroundSyncDebounceOwnerLease({ tabId })) {
      stopSharedBackgroundSyncDebounceOwnerHeartbeat();
    }
  }, BACKGROUND_SYNC_DEBOUNCE_OWNER_HEARTBEAT_MS);
};
const scheduleSharedBackgroundSyncDebounceTimer = (
  stateInput = null,
  options = {}
) => {
  const state =
    normalizeBackgroundSyncDebounceState(stateInput) ||
    getBackgroundSyncDebounceState();
  const now = Number(options.now) || Date.now();
  const tabId = getBackgroundSyncDebounceTabId(options);
  if (!state || state.ownerTabId !== tabId) {
    return false;
  }
  const readiness = isBackgroundSyncDebounceRequestAllowed(options);
  if (!readiness.allowed) {
    clearBackgroundSyncDebounceState();
    return false;
  }

  clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
  const delayMs = Math.max(0, state.dueAt - now);
  clearSharedBackgroundSyncDebounceTimer({ stopHeartbeat: false });
  sharedBackgroundSyncDebounceTimerDueAt = state.dueAt;
  sharedBackgroundSyncDebounceTimerGeneration = state.generation;

  const context = {
    generation: state.generation,
    dueAt: state.dueAt,
    maxLastModified: state.maxLastModified,
    reason: state.reason,
    ownerTabId: state.ownerTabId,
  };
  if (typeof options.scheduleTimer === "function") {
    sharedBackgroundSyncDebounceTimer = options.scheduleTimer(delayMs, context);
    sharedBackgroundSyncDebounceTimerIsExternal = true;
    return true;
  }

  sharedBackgroundSyncDebounceTimer = setTimeout(() => {
    sharedBackgroundSyncDebounceTimer = null;
    sharedBackgroundSyncDebounceTimerIsExternal = false;
    sharedBackgroundSyncDebounceTimerDueAt = 0;
    const expectedGeneration = sharedBackgroundSyncDebounceTimerGeneration;
    sharedBackgroundSyncDebounceTimerGeneration = 0;
    handleSharedBackgroundSyncDebounceDue({
      expectedGeneration,
      scheduledDueAt: state.dueAt,
      tabId,
    });
  }, delayMs);
  sharedBackgroundSyncDebounceTimerIsExternal = false;
  startSharedBackgroundSyncDebounceOwnerHeartbeat({ tabId });
  return true;
};
const tryAcquireBackgroundSyncDebounceOwner = (
  stateInput = null,
  now = Date.now(),
  options = {}
) => {
  const currentState =
    normalizeBackgroundSyncDebounceState(stateInput) ||
    getBackgroundSyncDebounceState();
  if (!currentState) {
    return false;
  }
  const tabId = getBackgroundSyncDebounceTabId(options);
  const ownerLeaseIsValid =
    currentState.ownerTabId &&
    currentState.ownerTabId !== tabId &&
    currentState.ownerLeaseUntil > now;
  if (ownerLeaseIsValid) {
    return false;
  }
  const nextState = {
    ...currentState,
    ownerTabId: tabId,
    ownerLeaseUntil: now + BACKGROUND_SYNC_DEBOUNCE_OWNER_LEASE_MS,
  };
  setBackgroundSyncDebounceState(nextState);
  const verifiedState = getBackgroundSyncDebounceState();
  const acquired = Boolean(
    verifiedState &&
      verifiedState.ownerTabId === tabId &&
      verifiedState.generation === nextState.generation
  );
  if (!acquired) {
    return false;
  }
  scheduleSharedBackgroundSyncDebounceTimer(verifiedState, {
    ...options,
    now,
    tabId,
  });
  return true;
};
const refreshBackgroundSyncDebounceOwnerLease = (options = {}) => {
  const state = getBackgroundSyncDebounceState();
  const tabId = getBackgroundSyncDebounceTabId(options);
  if (!state || state.ownerTabId !== tabId) {
    return false;
  }
  setBackgroundSyncDebounceState({
    ...state,
    ownerLeaseUntil:
      (Number(options.now) || Date.now()) +
      BACKGROUND_SYNC_DEBOUNCE_OWNER_LEASE_MS,
  });
  return true;
};
const releaseBackgroundSyncDebounceOwner = (options = {}) => {
  const state = getBackgroundSyncDebounceState();
  const tabId = getBackgroundSyncDebounceTabId(options);
  clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
  if (!state || state.ownerTabId !== tabId) {
    return {
      status: "skipped",
      reason: "owner_release_failed",
    };
  }
  clearSharedBackgroundSyncDebounceTimer();
  setBackgroundSyncDebounceState({
    ...state,
    ownerTabId: "",
    ownerLeaseUntil: 0,
  });
  return {
    status: "released",
    reason: "owner_handoff",
  };
};
const scheduleSharedBackgroundSyncDebounceOwnerRecoveryTimer = (
  stateInput = null,
  options = {}
) => {
  const state =
    normalizeBackgroundSyncDebounceState(stateInput) ||
    getBackgroundSyncDebounceState();
  const now = Number(options.now) || Date.now();
  const tabId = getBackgroundSyncDebounceTabId(options);
  clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
  if (
    !state ||
    document.visibilityState !== "visible" ||
    !state.ownerTabId ||
    state.ownerTabId === tabId ||
    state.ownerLeaseUntil <= now
  ) {
    return false;
  }

  const recoveryDueAt =
    state.ownerLeaseUntil + BACKGROUND_SYNC_DEBOUNCE_OWNER_RECOVERY_GRACE_MS;
  const delayMs = Math.max(0, recoveryDueAt - now);
  sharedBackgroundSyncDebounceOwnerRecoveryTimerDueAt = recoveryDueAt;

  const context = {
    generation: state.generation,
    ownerTabId: state.ownerTabId,
    ownerLeaseUntil: state.ownerLeaseUntil,
    dueAt: state.dueAt,
    recoveryDueAt,
    reason: state.reason,
  };
  const runRecovery = () => {
    sharedBackgroundSyncDebounceOwnerRecoveryTimer = null;
    sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal = false;
    sharedBackgroundSyncDebounceOwnerRecoveryTimerDueAt = 0;
    if (document.visibilityState !== "visible") {
      return;
    }
    const latestState = getBackgroundSyncDebounceState();
    if (!latestState || latestState.generation !== state.generation) {
      return;
    }
    const recoveryNow = Date.now();
    if (
      latestState.ownerTabId &&
      latestState.ownerTabId !== tabId &&
      latestState.ownerLeaseUntil > recoveryNow
    ) {
      scheduleSharedBackgroundSyncDebounceOwnerRecoveryTimer(latestState, {
        ...options,
        now: recoveryNow,
        tabId,
      });
      return;
    }
    if (latestState.ownerTabId === tabId) {
      scheduleSharedBackgroundSyncDebounceTimer(latestState, {
        ...options,
        now: recoveryNow,
        tabId,
      });
      return;
    }
    const acquired = tryAcquireBackgroundSyncDebounceOwner(
      latestState,
      recoveryNow,
      {
        ...options,
        now: recoveryNow,
        tabId,
      }
    );
    recordSyncTraceEvent("shared_scheduler_owner_recovery", {
      scope: "shared_background_scheduler",
      status: acquired ? "scheduled" : "skipped",
      message: acquired
        ? "共享后台调度 owner 租约过期，当前可见页已接管"
        : "共享后台调度 owner 租约过期，但当前可见页接管失败",
      details: {
        reason: acquired ? "owner_lease_expired" : "owner_recovery_failed",
        generation: latestState.generation,
        previousOwnerTabId: latestState.ownerTabId,
        dueAt: latestState.dueAt,
        ownerLeaseUntil: latestState.ownerLeaseUntil,
      },
    });
  };

  if (typeof options.scheduleRecoveryTimer === "function") {
    sharedBackgroundSyncDebounceOwnerRecoveryTimer =
      options.scheduleRecoveryTimer(delayMs, context, runRecovery);
    sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal = true;
    return true;
  }

  sharedBackgroundSyncDebounceOwnerRecoveryTimer = setTimeout(
    runRecovery,
    delayMs
  );
  sharedBackgroundSyncDebounceOwnerRecoveryTimerIsExternal = false;
  return true;
};
const recoverSharedBackgroundSyncDebounceOwnerIfNeeded = (
  now = Date.now(),
  options = {}
) => {
  const state = getBackgroundSyncDebounceState();
  const tabId = getBackgroundSyncDebounceTabId(options);
  if (!state) {
    clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
    return { status: "skipped", reason: "no_shared_debounce_state" };
  }
  if (state.ownerTabId === tabId) {
    const scheduled = scheduleSharedBackgroundSyncDebounceTimer(state, {
      ...options,
      now,
      tabId,
    });
    if (scheduled) {
      queueSharedBackgroundSyncDebounceHiddenFallback("recovery_hidden_owner", {
        ...options,
        now,
        tabId,
      });
    }
    return {
      status: scheduled ? "scheduled" : "skipped",
      reason: scheduled ? "current_tab_owner_timer_scheduled" : "timer_failed",
    };
  }
  if (state.ownerTabId && state.ownerLeaseUntil > now) {
    const scheduled = scheduleSharedBackgroundSyncDebounceOwnerRecoveryTimer(
      state,
      {
        ...options,
        now,
        tabId,
      }
    );
    return {
      status: scheduled ? "scheduled" : "skipped",
      reason: scheduled ? "owner_lease_watch" : "active_other_owner",
      currentOwnerTabId: state.ownerTabId,
    };
  }
  const acquired = tryAcquireBackgroundSyncDebounceOwner(state, now, {
    ...options,
    now,
    tabId,
  });
  if (acquired) {
    queueSharedBackgroundSyncDebounceHiddenFallback("recovery_hidden_takeover", {
      ...options,
      now,
      tabId,
    });
  }
  return {
    status: acquired ? "scheduled" : "skipped",
    reason: acquired ? "owner_recovered" : "owner_acquire_failed",
  };
};
const handleSharedBackgroundSyncDebounceDue = (options = {}) => {
  const now = Number(options.now) || Date.now();
  const tabId = getBackgroundSyncDebounceTabId(options);
  const forceDue = options.forceDue === true;
  const state = getBackgroundSyncDebounceState();
  if (!state) {
    recordSyncTraceEvent("shared_scheduler_due_skipped", {
      scope: "shared_background_scheduler",
      status: "skipped",
      message: "共享后台调度到期但状态不存在",
      details: { reason: "no_shared_debounce_state" },
    });
    return {
      status: "skipped",
      reason: "no_shared_debounce_state",
    };
  }
  if (state.ownerTabId !== tabId) {
    recordSyncTraceEvent("shared_scheduler_due_skipped", {
      scope: "shared_background_scheduler",
      status: "skipped",
      message: "共享后台调度到期但当前标签页不是 owner",
      details: {
        reason: "not_owner",
        currentOwnerTabId: state.ownerTabId,
        tabId,
        generation: state.generation,
      },
    });
    return {
      status: "skipped",
      reason: "not_owner",
      currentOwnerTabId: state.ownerTabId,
    };
  }
  if (
    Number(options.expectedGeneration) > 0 &&
    state.generation !== Number(options.expectedGeneration)
  ) {
    recordSyncTraceEvent("shared_scheduler_due_skipped", {
      scope: "shared_background_scheduler",
      status: "skipped",
      message: "共享后台调度到期但 generation 已过期",
      details: {
        reason: "stale_generation",
        currentGeneration: state.generation,
        expectedGeneration: Number(options.expectedGeneration),
      },
    });
    return {
      status: "skipped",
      reason: "stale_generation",
      currentGeneration: state.generation,
      expectedGeneration: Number(options.expectedGeneration),
    };
  }
  if (!forceDue && state.dueAt > now) {
    scheduleSharedBackgroundSyncDebounceTimer(state, {
      ...options,
      now,
      tabId,
    });
    recordSyncTraceEvent("shared_scheduler_rescheduled", {
      scope: "shared_background_scheduler",
      status: "scheduled",
      message: "共享后台调度尚未到期，已重新设置 timer",
      details: {
        reason: "not_due",
        generation: state.generation,
        delayMs: state.dueAt - now,
      },
    });
    return {
      status: "scheduled",
      reason: "not_due",
      delayMs: state.dueAt - now,
    };
  }
  if (hasAnyActiveSyncLock(now)) {
    const activeSyncLock = getActiveSyncLockSnapshot(now);
    const retryDelayMs = 1000;
    const retryState = setBackgroundSyncDebounceState({
      ...state,
      dueAt: now + retryDelayMs,
      ownerLeaseUntil: now + BACKGROUND_SYNC_DEBOUNCE_OWNER_LEASE_MS,
    });
    scheduleSharedBackgroundSyncDebounceTimer(retryState, {
      ...options,
      now,
      tabId,
    });
    if (
      shouldLogSharedBackgroundSyncReschedule({
        reason: "sync_lock_active",
        lockIdentity: [
          activeSyncLock?.mode || "",
          activeSyncLock?.owner || "",
          activeSyncLock?.executionId || activeSyncLock?.operationId || "",
          activeSyncLock?.stage || "",
        ].join(":"),
        now,
      })
    ) {
      recordSyncTraceEvent("shared_scheduler_rescheduled", {
        scope: "shared_background_scheduler",
        status: "scheduled",
        message: "共享后台调度因同步锁占用延后",
        details: {
          reason: "sync_lock_active",
          generation: state.generation,
          delayMs: retryDelayMs,
          lockMode: activeSyncLock?.mode || "",
          lockOwner: activeSyncLock?.owner || "",
          lockExecutionId: activeSyncLock?.executionId || "",
          lockOperationId: activeSyncLock?.operationId || "",
          lockStage: activeSyncLock?.stage || "",
          lockAcquiredAt: activeSyncLock?.acquiredAt || 0,
          lockExpiresAt: activeSyncLock?.expiresAt || 0,
          lockRemainingMs: activeSyncLock?.remainingMs || 0,
        },
        repeatKey: [
          "shared_scheduler_rescheduled",
          "sync_lock_active",
          activeSyncLock?.mode || "",
          activeSyncLock?.owner || "",
          activeSyncLock?.operationId || activeSyncLock?.executionId || "",
          activeSyncLock?.stage || "",
        ].join(":"),
      });
    }
    return {
      status: "scheduled",
      reason: "sync_lock_active",
      delayMs: retryDelayMs,
    };
  }

  const cleanStateFence = shouldSkipAutoSyncDueToCleanState({
    direction: "push",
    triggerSource: SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH,
    reason: state.reason,
    now,
    allowCoveredBackgroundDebounceState: true,
  });
  if (cleanStateFence.skip) {
    clearBackgroundSyncDebounceState();
    return {
      ...cleanStateFence.result,
      generation: state.generation,
      maxLastModified: state.maxLastModified,
    };
  }

  const schedulerContext = {
    debounceGeneration: state.generation,
    intendedMaxLastModified: state.maxLastModified,
    scheduledDueAt: state.dueAt,
    schedulerReason: state.reason,
  };
  clearBackgroundSyncDebounceState();
  const triggerFn =
    typeof options.triggerRemoteSyncPush === "function"
      ? options.triggerRemoteSyncPush
      : triggerRemoteSyncPush;
  recordSyncTraceEvent("shared_scheduler_triggered", {
    scope: "shared_background_scheduler",
    status: "triggered",
    message: "共享后台调度到期，触发后台同步",
    details: {
      reason: state.reason,
      generation: state.generation,
      maxLastModified: state.maxLastModified,
      scheduledDueAt: state.dueAt,
      triggerReason:
        normalizeSyncDiagnosticText(options.triggerReason, 80) ||
        (forceDue ? "force_due" : ""),
      forcedDue: forceDue,
    },
  });
  triggerFn(state.reason, schedulerContext);
  return {
    status: "triggered",
    reason: state.reason,
    generation: state.generation,
    maxLastModified: state.maxLastModified,
  };
};
const scheduleBackgroundSyncDebounceFollowUp = (
  scheduleFollowUp,
  context = {}
) => {
  if (typeof scheduleFollowUp !== "function") {
    return false;
  }
  return scheduleFollowUp(BACKGROUND_SYNC_DEBOUNCE_FOLLOW_UP_SETTLE_MS, {
    reason: "newer_dirty_follow_up",
    ...context,
  }) !== false;
};
const getPendingAutoSyncRequestMaxLastModified = (pending) => {
  const normalizedPending = normalizePendingAutoSyncRequest(pending);
  if (!normalizedPending) {
    return 0;
  }
  return normalizedPending.maxLastModified || normalizedPending.lastModified || 0;
};
// [ARCH-INV-1] 覆盖判定优先用“内容代数”：待同步请求登记时的代数 <= 本次同步覆盖的代数
// 才算真正被覆盖。旧记录没有代数时退回时间戳比较（迁移期），并且一律保守：
// 无法证明被覆盖就保留请求。
const isPendingRequestCoveredBySync = (
  pending,
  { coveredLastModified = 0, coveredContentGeneration = 0 } = {}
) => {
  const pendingHasGeneration =
    pending?.dirtyGeneration !== null &&
    pending?.dirtyGeneration !== undefined &&
    Number.isFinite(Number(pending.dirtyGeneration));
  const coveredGeneration = Number(coveredContentGeneration);
  const coveredHasGeneration =
    Number.isFinite(coveredGeneration) && coveredGeneration > 0;
  if (pendingHasGeneration) {
    // 待同步请求知道自己的代数，但本次同步没有代数证据 → 无法证明被覆盖，
    // 保守保留（绝不能退回时间戳比较，那会断言“已覆盖”）。
    if (!coveredHasGeneration) {
      return false;
    }
    return Number(pending.dirtyGeneration) <= coveredGeneration;
  }
  // 旧记录：两边都不知道代数，才退回时间戳（迁移期）。
  return (
    getPendingAutoSyncRequestMaxLastModified(pending) <=
    Number(coveredLastModified || 0)
  );
};

const clearPendingAutoSyncRequestIfCovered = (
  coveredLastModified,
  context = {}
) => {
  const pending = getPendingAutoSyncRequest();
  if (!pending) {
    return { status: "skipped", reason: "no_pending_auto_sync" };
  }
  const coveredContentGeneration = Math.max(
    0,
    Math.floor(Number(context.coveredContentGeneration) || 0)
  );
  const pendingMaxLastModified =
    getPendingAutoSyncRequestMaxLastModified(pending);
  const isCovered = isPendingRequestCoveredBySync(pending, {
    coveredLastModified,
    coveredContentGeneration,
  });
  const coverageEvidence = {
    coveredLastModified: Number(coveredLastModified || 0),
    coveredContentGeneration,
    pendingDirtyGeneration: Number.isFinite(
      Number(pending.dirtyGeneration)
    )
      ? Number(pending.dirtyGeneration)
      : null,
    pendingMaxLastModified,
  };
  if (isCovered) {
    const latestPending = getPendingAutoSyncRequest();
    if (
      latestPending &&
      !isPendingRequestCoveredBySync(latestPending, {
        coveredLastModified,
        coveredContentGeneration,
      })
    ) {
      const latestPendingMaxLastModified =
        getPendingAutoSyncRequestMaxLastModified(latestPending);
      const followUpScheduled = scheduleBackgroundSyncDebounceFollowUp(
        context.scheduleFollowUp,
        {
          debounceGeneration: context.debounceGeneration,
          pendingMaxLastModified: latestPendingMaxLastModified,
          coveredLastModified: Number(coveredLastModified || 0),
        }
      );
      return {
        status: "retained",
        reason: "concurrent_pending_dirty",
        pendingMaxLastModified: latestPendingMaxLastModified,
        followUpScheduled,
        coverageEvidence,
      };
    }
    clearPendingAutoSyncRequest();
    return {
      status: "cleared",
      reason: "covered",
      pendingMaxLastModified,
      coverageEvidence,
    };
  }
  const followUpScheduled = scheduleBackgroundSyncDebounceFollowUp(
    context.scheduleFollowUp,
    {
      debounceGeneration: context.debounceGeneration,
      pendingMaxLastModified,
      coveredLastModified: Number(coveredLastModified || 0),
    }
  );
  return {
    status: "retained",
    reason: "newer_pending",
    pendingMaxLastModified,
    followUpScheduled,
    coverageEvidence,
  };
};
const isSharedDebounceStateCoveredBySync = (
  state,
  { coveredGeneration = 0, coveredLastModified = 0, coveredContentGeneration = 0 } = {}
) => {
  if (!state || state.generation !== coveredGeneration) {
    return false;
  }
  const stateHasGeneration =
    state.contentGeneration !== null &&
    state.contentGeneration !== undefined &&
    Number.isFinite(Number(state.contentGeneration));
  const syncGeneration = Number(coveredContentGeneration);
  const coveredHasGeneration =
    Number.isFinite(syncGeneration) && syncGeneration > 0;
  if (stateHasGeneration) {
    // 与待同步请求同理：无法证明被覆盖就保留。
    if (!coveredHasGeneration) {
      return false;
    }
    return Number(state.contentGeneration) <= syncGeneration;
  }
  return state.maxLastModified <= coveredLastModified;
};

const clearSharedBackgroundSyncDebounceIfCovered = ({
  generation = 0,
  coveredLastModified = 0,
  coveredContentGeneration = 0,
  scheduleFollowUp = null,
} = {}) => {
  const state = getBackgroundSyncDebounceState();
  if (!state) {
    return { status: "skipped", reason: "no_shared_debounce_state" };
  }
  const coveredGeneration = Math.max(0, Math.floor(Number(generation) || 0));
  const coveredLocalLastModified = Number(coveredLastModified || 0);
  const coverageOptions = {
    coveredGeneration,
    coveredLastModified: coveredLocalLastModified,
    coveredContentGeneration: Math.max(
      0,
      Math.floor(Number(coveredContentGeneration) || 0)
    ),
  };
  if (isSharedDebounceStateCoveredBySync(state, coverageOptions)) {
    const latestState = getBackgroundSyncDebounceState();
    if (
      latestState &&
      !isSharedDebounceStateCoveredBySync(latestState, coverageOptions)
    ) {
      const followUpScheduled = scheduleBackgroundSyncDebounceFollowUp(
        scheduleFollowUp,
        {
          generation: latestState?.generation || 0,
          coveredGeneration,
          maxLastModified: latestState?.maxLastModified || 0,
          coveredLastModified: coveredLocalLastModified,
        }
      );
      return {
        status: "retained",
        reason: "concurrent_shared_dirty",
        generation: latestState?.generation || 0,
        maxLastModified: latestState?.maxLastModified || 0,
        followUpScheduled,
      };
    }
    clearBackgroundSyncDebounceState();
    return {
      status: "cleared",
      reason: "covered",
      generation: coveredGeneration,
    };
  }
  const followUpScheduled = scheduleBackgroundSyncDebounceFollowUp(
    scheduleFollowUp,
    {
      generation: state.generation,
      coveredGeneration,
      maxLastModified: state.maxLastModified,
      coveredLastModified: coveredLocalLastModified,
    }
  );
  return {
    status: "retained",
    reason:
      state.generation !== coveredGeneration
        ? "newer_generation"
        : "newer_dirty",
    generation: state.generation,
    maxLastModified: state.maxLastModified,
    followUpScheduled,
  };
};
const normalizeBackgroundSyncSchedulerContext = (context = {}) => {
  if (!isObjectRecord(context)) {
    return {
      debounceGeneration: 0,
      intendedMaxLastModified: 0,
      scheduledDueAt: 0,
      schedulerReason: "",
    };
  }
  return {
    debounceGeneration: Math.max(
      0,
      Math.floor(Number(context.debounceGeneration) || 0)
    ),
    intendedMaxLastModified: normalizeBackgroundSyncDebounceTimestamp(
      context.intendedMaxLastModified
    ),
    scheduledDueAt: normalizeBackgroundSyncDebounceTimestamp(
      context.scheduledDueAt
    ),
    schedulerReason: normalizeSyncDiagnosticText(context.schedulerReason, 80),
  };
};
const resolveBackgroundSyncSchedulerContextForRun = (context = {}) => {
  const normalizedContext = normalizeBackgroundSyncSchedulerContext(context);
  const sharedState = getBackgroundSyncDebounceState();
  const pending = getPendingAutoSyncRequest();
  return {
    debounceGeneration:
      normalizedContext.debounceGeneration || sharedState?.generation || 0,
    intendedMaxLastModified:
      normalizedContext.intendedMaxLastModified ||
      sharedState?.maxLastModified ||
      pending?.maxLastModified ||
      pending?.lastModified ||
      0,
    scheduledDueAt:
      normalizedContext.scheduledDueAt || sharedState?.dueAt || 0,
    schedulerReason:
      normalizedContext.schedulerReason || sharedState?.reason || "",
  };
};
const getCoveredLastModifiedFromSyncResult = (result = null) => {
  if (!isObjectRecord(result)) {
    return 0;
  }
  return Math.max(
    normalizeBackgroundSyncDebounceTimestamp(result.coveredLastModified),
    normalizeBackgroundSyncDebounceTimestamp(result.coveredLocalLastUpdated)
  );
};
const getCoveredContentGenerationFromSyncResult = (result = null) => {
  if (!isObjectRecord(result)) {
    return 0;
  }
  return Math.max(
    0,
    Math.floor(Number(result.coveredLocalContentGeneration) || 0)
  );
};
const cleanupBackgroundSchedulerAfterSuccess = (
  result,
  schedulerContext = {},
  options = {}
) => {
  const coveredLastModified = getCoveredLastModifiedFromSyncResult(result);
  const coveredContentGeneration =
    getCoveredContentGenerationFromSyncResult(result);
  if (coveredLastModified <= 0) {
    return {
      status: "skipped",
      reason: "missing_covered_last_modified",
    };
  }

  const resolvedContext =
    resolveBackgroundSyncSchedulerContextForRun(schedulerContext);
  let followUpQueued = false;
  const scheduleFollowUpOnce = (delayMs, followUpContext = {}) => {
    if (followUpQueued) {
      return false;
    }
    followUpQueued = true;
    if (typeof options.scheduleFollowUp === "function") {
      options.scheduleFollowUp(delayMs, followUpContext);
    } else {
      requestBackgroundSyncRun(
        followUpContext.reason || "newer_dirty_follow_up",
        delayMs
      );
    }
    return true;
  };
  const pendingCleanup = clearPendingAutoSyncRequestIfCovered(
    coveredLastModified,
    {
      debounceGeneration: resolvedContext.debounceGeneration,
      coveredContentGeneration,
      scheduleFollowUp: scheduleFollowUpOnce,
    }
  );
  const sharedDebounceCleanup = clearSharedBackgroundSyncDebounceIfCovered({
    generation: resolvedContext.debounceGeneration,
    coveredLastModified,
    coveredContentGeneration,
    scheduleFollowUp: scheduleFollowUpOnce,
  });
  const latestLocalModified = normalizePendingAutoSyncTimestamp(
    GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0)
  );
  const durablePendingMax = getPendingAutoSyncRequestMaxLastModified(
    getPendingAutoSyncRequest()
  );
  const durableSharedMax =
    getBackgroundSyncDebounceState()?.maxLastModified || 0;
  let concurrentDirtyRecovery = {
    status: "skipped",
    reason: "no_lost_concurrent_dirty",
  };
  // [ARCH-INV-1] “同步期间又有新内容”以内容代数为权威；时间戳只作旧数据兜底。
  const latestContentGeneration = getLocalContentGeneration();
  const hasConcurrentGenerationDirty =
    coveredContentGeneration > 0 &&
    latestContentGeneration > coveredContentGeneration;
  const hasConcurrentTimestampDirty =
    coveredContentGeneration <= 0 &&
    latestLocalModified > coveredLastModified;
  if (
    (hasConcurrentGenerationDirty || hasConcurrentTimestampDirty) &&
    (hasConcurrentGenerationDirty ||
      Math.max(durablePendingMax, durableSharedMax) < latestLocalModified) &&
    !getPendingAutoSyncRequest() &&
    !getBackgroundSyncDebounceState()
  ) {
    const latestDirtyProvenance = getLastLocalDirtyProvenance();
    const hasMatchingProvenance =
      latestDirtyProvenance.lastModified === latestLocalModified;
    const recoveredPending = markPendingAutoSyncRequest(
      hasMatchingProvenance ? latestDirtyProvenance.source : "general",
      latestLocalModified,
      {
        threadId: hasMatchingProvenance
          ? latestDirtyProvenance.threadId
          : "",
      }
    );
    concurrentDirtyRecovery = {
      status: "recovered",
      reason: "last_modified_newer_than_cleanup",
      maxLastModified: recoveredPending.maxLastModified,
      followUpScheduled: scheduleFollowUpOnce(
        BACKGROUND_SYNC_DEBOUNCE_FOLLOW_UP_SETTLE_MS,
        {
          reason: "concurrent_dirty_recovery",
          coveredLastModified,
          maxLastModified: recoveredPending.maxLastModified,
        }
      ),
    };
  }

  return {
    status: "completed",
    coveredLastModified,
    coveredContentGeneration,
    latestContentGeneration,
    debounceGeneration: resolvedContext.debounceGeneration,
    intendedMaxLastModified: resolvedContext.intendedMaxLastModified,
    pendingCleanup,
    sharedDebounceCleanup,
    concurrentDirtyRecovery,
    followUpQueued,
  };
};
const recordBackgroundSchedulerCleanupDiagnostics = ({
  schedulerContext = {},
  cleanupResult = null,
  drainLoopCount = 0,
} = {}) => {
  const normalizedCleanup =
    cleanupResult && typeof cleanupResult === "object" ? cleanupResult : null;
  if (!normalizedCleanup) {
    return false;
  }
  const current = getSyncDiagnostics();
  saveSyncDiagnostics(
    mergeSyncDiagnosticsContext(current, {
      schedulerContext,
      schedulerCleanupResult: normalizedCleanup,
      schedulerDrainLoopCount: drainLoopCount,
    })
  );
  return true;
};
const isBackgroundSyncDebounceStateCoveringRequest = (
  stateInput,
  {
    source = "general",
    lastModified = 0,
    threadId = "",
    expectedGeneration = 0,
  } = {}
) => {
  const state = normalizeBackgroundSyncDebounceState(stateInput);
  if (!state) {
    return false;
  }
  const minGeneration = Math.max(
    0,
    Math.floor(Number(expectedGeneration) || 0)
  );
  if (minGeneration > 0 && state.generation < minGeneration) {
    return false;
  }
  const normalizedSource = normalizeBackgroundSyncDebounceSource(source);
  if ((state.sources[normalizedSource] || 0) <= 0) {
    return false;
  }
  const normalizedLastModified =
    normalizeBackgroundSyncDebounceTimestamp(lastModified);
  if (
    normalizedLastModified > 0 &&
    state.maxLastModified < normalizedLastModified
  ) {
    return false;
  }
  const normalizedThreadId =
    normalizeNumericId(threadId) ||
    normalizeSyncDiagnosticText(threadId, 40);
  if (
    normalizedThreadId &&
    !state.threadIds.includes(normalizedThreadId) &&
    state.threadIds.length < BACKGROUND_SYNC_DEBOUNCE_THREAD_ID_LIMIT
  ) {
    return false;
  }
  return true;
};
const requestSharedBackgroundSyncDebounce = (
  request = {},
  options = {}
) => {
  const now = Number(options.now) || Date.now();
  const readiness = isBackgroundSyncDebounceRequestAllowed(options);
  if (!readiness.allowed) {
    clearBackgroundSyncDebounceState();
    recordSyncTraceEvent("shared_scheduler_skipped", {
      scope: "shared_background_scheduler",
      status: "skipped",
      message: "共享后台调度请求被门禁拦截",
      details: {
        reason: readiness.reason,
        requestSource: request.source,
      },
    });
    return { status: "skipped", reason: readiness.reason };
  }

  const source = normalizeBackgroundSyncDebounceSource(request.source);
  const requestLastModified =
    normalizeBackgroundSyncDebounceTimestamp(request.lastModified) ||
    GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0) ||
    now;
  const tabId = getBackgroundSyncDebounceTabId(options);
  let savedState = null;
  let dueDecision = null;
  let retryCount = 0;
  const maxWriteAttempts = 3;

  for (let attempt = 0; attempt < maxWriteAttempts; attempt += 1) {
    const currentState = getBackgroundSyncDebounceState();
    const firstDirtyAt = currentState?.firstDirtyAt || now;
    let maxWaitUntil =
      currentState?.maxWaitUntil ||
      firstDirtyAt + BACKGROUND_SYNC_DEBOUNCE_MAX_WAIT_MS;
    const maxLastModified = Math.max(
      currentState?.maxLastModified || 0,
      requestLastModified
    );
    dueDecision = calculateBackgroundSyncDebounceDueAt({
      currentState,
      source,
      now,
      maxWaitUntil,
    });
    const forceDelayMs = Math.max(0, Number(options.forceDelayMs) || 0);
    if (forceDelayMs > 0) {
      const forcedDueAt = now + forceDelayMs;
      maxWaitUntil = Math.max(maxWaitUntil, forcedDueAt);
      dueDecision = {
        dueAt: forcedDueAt,
        reason:
          normalizeSyncDiagnosticText(options.forceReason, 80) ||
          dueDecision.reason,
        dueSource: source,
      };
    }
    const currentOwnerIsReusable =
      currentState?.ownerTabId &&
      currentState.ownerTabId !== tabId &&
      currentState.ownerLeaseUntil > now;
    const nextState = {
      version: 1,
      // 取较高代数：同一批 dirty 的覆盖判据只能单调前进。
      contentGeneration: Math.max(
        Number.isFinite(Number(currentState?.contentGeneration))
          ? Number(currentState.contentGeneration)
          : 0,
        getLocalContentGeneration()
      ),
      generation: (currentState?.generation || 0) + 1,
      ownerTabId: currentOwnerIsReusable
        ? currentState.ownerTabId
        : tabId,
      ownerLeaseUntil: currentOwnerIsReusable
        ? currentState.ownerLeaseUntil
        : now + BACKGROUND_SYNC_DEBOUNCE_OWNER_LEASE_MS,
      dueAt: dueDecision.dueAt,
      maxWaitUntil,
      firstDirtyAt,
      lastDirtyAt: now,
      maxLastModified,
      sources: mergeBackgroundSyncDebounceSources(currentState, source),
      threadIds: mergeBackgroundSyncDebounceThreadIds(
        currentState,
        request.threadId
      ),
      reason: dueDecision.reason,
      dueSource: dueDecision.dueSource,
    };

    setBackgroundSyncDebounceState(nextState);
    const verifiedState = getBackgroundSyncDebounceState();
    if (
      isBackgroundSyncDebounceStateCoveringRequest(verifiedState, {
        source,
        lastModified: requestLastModified,
        threadId: request.threadId,
        expectedGeneration: nextState.generation,
      })
    ) {
      savedState = verifiedState;
      break;
    }
    retryCount += 1;
  }

  if (!savedState) {
    const latestState = getBackgroundSyncDebounceState();
    if (
      isBackgroundSyncDebounceStateCoveringRequest(latestState, {
        source,
        lastModified: requestLastModified,
        threadId: request.threadId,
      })
    ) {
      savedState = latestState;
    }
  }
  if (!savedState) {
    recordSyncTraceEvent("shared_scheduler_skipped", {
      scope: "shared_background_scheduler",
      status: "skipped",
      message: "共享后台调度状态写入竞争失败，改用本地重试兜底",
      details: {
        reason: "scheduler_state_write_lost",
        source,
        requestLastModified,
        retryCount,
      },
    });
    return {
      status: "skipped",
      reason: "scheduler_state_write_lost",
      retryCount,
    };
  }
  setAutoSyncIndicatorPendingPhase(savedState?.reason || dueDecision.reason);
  const isOwner = Boolean(savedState && savedState.ownerTabId === tabId);
  if (isOwner) {
    const ownerTimerScheduled = scheduleSharedBackgroundSyncDebounceTimer(
      savedState,
      {
        ...options,
        now,
        tabId,
      }
    );
    if (ownerTimerScheduled) {
      queueSharedBackgroundSyncDebounceHiddenFallback("request_hidden_owner", {
        ...options,
        now,
        tabId,
      });
    }
  }
  recordSyncTraceEvent("shared_scheduler_scheduled", {
    scope: "shared_background_scheduler",
    status: "scheduled",
    message: isOwner
      ? "共享后台调度已登记，本标签页负责执行"
      : "共享后台调度已登记，等待 owner 标签页执行",
    details: {
      reason: savedState?.reason || dueDecision.reason,
      source,
      isOwner,
      generation: savedState?.generation || 0,
      dueAt: savedState?.dueAt || 0,
      maxWaitUntil: savedState?.maxWaitUntil || 0,
      maxLastModified: savedState?.maxLastModified || 0,
      retryCount,
    },
  });
  return {
    status: "scheduled",
    reason: savedState?.reason || dueDecision.reason,
    isOwner,
    state: savedState,
    retryCount,
  };
};
const s1pCreateSchedulerOwnerHandoffFence = () => {
  let generation = 0;
  return Object.freeze({
    begin: (nextGeneration) => {
      generation = Math.max(0, Number(nextGeneration) || 0);
      return generation;
    },
    cancel: () => {
      generation = 0;
    },
    shouldIgnore: (state, { pageUnloading = false } = {}) => {
      if (!state) {
        generation = 0;
        return false;
      }
      if (pageUnloading) {
        return true;
      }
      if (!state.ownerTabId && state.generation === generation) {
        return generation > 0;
      }
      generation = 0;
      return false;
    },
  });
};
let sharedBackgroundSyncDebouncePageUnloading = false;
const sharedBackgroundSyncDebounceHandoffFence =
  s1pCreateSchedulerOwnerHandoffFence();
const handleSharedBackgroundSyncDebounceStateChange = (newValue) => {
  const state = normalizeBackgroundSyncDebounceState(newValue);
  syncReadProgressDebounceStateFromSharedState(state);
  if (!state) {
    sharedBackgroundSyncDebounceHandoffFence.cancel();
    clearSharedBackgroundSyncDebounceTimer();
    clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
    return;
  }
  if (
    sharedBackgroundSyncDebounceHandoffFence.shouldIgnore(state, {
      pageUnloading: sharedBackgroundSyncDebouncePageUnloading,
    })
  ) {
    clearSharedBackgroundSyncDebounceTimer();
    clearSharedBackgroundSyncDebounceOwnerRecoveryTimer();
    return;
  }
  const now = Date.now();
  if (state.ownerTabId === SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID) {
    scheduleSharedBackgroundSyncDebounceTimer(state, {
      now,
      tabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    });
    queueSharedBackgroundSyncDebounceHiddenFallback("storage_hidden_owner");
    return;
  }
  clearSharedBackgroundSyncDebounceTimer();
  if (!state.ownerTabId || state.ownerLeaseUntil <= now) {
    const acquired = tryAcquireBackgroundSyncDebounceOwner(state, now);
    if (acquired) {
      queueSharedBackgroundSyncDebounceHiddenFallback(
        "storage_hidden_takeover"
      );
    }
    return;
  }
  scheduleSharedBackgroundSyncDebounceOwnerRecoveryTimer(state, { now });
};
let sharedBackgroundSyncDebounceHiddenFlushTask = null;
const scheduleSharedBackgroundSyncDebounceHiddenFlushTask = (callback) => {
  if (typeof MessageChannel === "function") {
    const channel = new MessageChannel();
    let cancelled = false;
    const cleanup = () => {
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
    };
    channel.port1.onmessage = () => {
      if (cancelled) {
        return;
      }
      cleanup();
      callback();
    };
    channel.port2.postMessage(null);
    return {
      cancel: () => {
        cancelled = true;
        cleanup();
      },
    };
  }

  const timer = setTimeout(callback, 0);
  return {
    cancel: () => clearTimeout(timer),
  };
};
const clearSharedBackgroundSyncDebounceHiddenFlushTimer = () => {
  if (sharedBackgroundSyncDebounceHiddenFlushTask) {
    sharedBackgroundSyncDebounceHiddenFlushTask.cancel();
    sharedBackgroundSyncDebounceHiddenFlushTask = null;
  }
};
const flushSharedBackgroundSyncDebounceForHiddenPage = (options = {}) => {
  const now = Number(options.now) || Date.now();
  const tabId = getBackgroundSyncDebounceTabId(options);
  let state = getBackgroundSyncDebounceState();
  if (!state) {
    return { status: "skipped", reason: "no_shared_debounce_state" };
  }
  if (
    state.ownerTabId &&
    state.ownerTabId !== tabId &&
    state.ownerLeaseUntil > now
  ) {
    return {
      status: "skipped",
      reason: "owned_by_active_other_tab",
      currentOwnerTabId: state.ownerTabId,
    };
  }
  if (state.ownerTabId !== tabId) {
    const acquired = tryAcquireBackgroundSyncDebounceOwner(state, now, {
      ...options,
      tabId,
    });
    if (!acquired) {
      return { status: "skipped", reason: "owner_acquire_failed" };
    }
    state = getBackgroundSyncDebounceState();
  }
  if (!state || state.ownerTabId !== tabId) {
    return { status: "skipped", reason: "not_owner_after_acquire" };
  }
  return handleSharedBackgroundSyncDebounceDue({
    ...options,
    now,
    tabId,
    expectedGeneration: state.generation,
    forceDue: true,
    triggerReason:
      normalizeSyncDiagnosticText(options.triggerReason, 80) ||
      "visibility_hidden_flush",
  });
};
const queueSharedBackgroundSyncDebounceHiddenFlush = (
  triggerReason = "visibility_hidden_flush",
  options = {}
) => {
  clearSharedBackgroundSyncDebounceHiddenFlushTimer();
  sharedBackgroundSyncDebounceHiddenFlushTask =
    scheduleSharedBackgroundSyncDebounceHiddenFlushTask(() => {
      sharedBackgroundSyncDebounceHiddenFlushTask = null;
      if (sharedBackgroundSyncDebouncePageUnloading) {
        return;
      }
      const result = flushSharedBackgroundSyncDebounceForHiddenPage({
        ...options,
        triggerReason,
      });
      if (result?.status === "triggered") {
        return;
      }
      if (
        result?.status === "skipped" &&
        result.reason !== "no_shared_debounce_state" &&
        result.reason !== "owned_by_active_other_tab"
      ) {
        recordSyncTraceEvent("shared_scheduler_hidden_flush_skipped", {
          scope: "shared_background_scheduler",
          status: "skipped",
          message: "页面隐藏时补发共享后台调度未执行",
          details: {
            reason: result.reason || "",
            triggerReason,
          },
        });
      }
    });
};
const queueSharedBackgroundSyncDebounceHiddenFallback = (
  triggerReason = "hidden_owner_fallback",
  options = {}
) => {
  if (
    document.visibilityState === "visible" ||
    isSyncLifecycleCheckpointActive()
  ) {
    return false;
  }
  queueSharedBackgroundSyncDebounceHiddenFlush(triggerReason, options);
  return true;
};
const shouldHandoffSharedBackgroundSyncDebounceOwnerAfterCheckpoint = (
  schedulerResult = null
) => {
  if (!schedulerResult || schedulerResult.status === "triggered") {
    return false;
  }
  return ![
    "no_shared_debounce_state",
    "owned_by_active_other_tab",
    "clean_state_fence",
  ].includes(schedulerResult.reason);
};
const handoffSharedBackgroundSyncDebounceOwnerForLifecycleCheckpoint = ({
  reason = "",
  phase = "",
  now = Date.now(),
  tabId = SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  schedulerResult = null,
} = {}) => {
  if (
    !["hidden", "pagehide", "beforeunload"].includes(phase) ||
    !shouldHandoffSharedBackgroundSyncDebounceOwnerAfterCheckpoint(
      schedulerResult
    )
  ) {
    return { status: "skipped", reason: "handoff_not_needed" };
  }
  const state = getBackgroundSyncDebounceState();
  if (!state || state.ownerTabId !== tabId) {
    return {
      status: "skipped",
      reason: state ? "not_owner" : "no_shared_debounce_state",
    };
  }
  sharedBackgroundSyncDebounceHandoffFence.begin(state.generation);
  const handoffResult = pendingDirtyScheduler.handoff({ tabId, now });
  if (handoffResult.status !== "released") {
    sharedBackgroundSyncDebounceHandoffFence.cancel();
  }
  if (handoffResult.status === "released") {
    recordSyncTraceEvent("sync_lifecycle_owner_handoff", {
      scope: "sync_lifecycle_checkpoint",
      status: "scheduled",
      message: "生命周期收尾已释放共享后台调度 owner，等待其他页面接管",
      details: {
        reason,
        phase,
        schedulerReason: schedulerResult?.reason || "",
        generation: state.generation,
        dueAt: state.dueAt,
        maxLastModified: state.maxLastModified,
      },
    });
  }
  return handoffResult;
};
const runSyncLifecycleCheckpoint = (
  reason = "visibilitychange",
  options = {}
) => {
  const phase =
    normalizeSyncLifecyclePhase(options.phase) ||
    (document.visibilityState === "visible" ? "visible" : "hidden");
  const now = Number(options.now) || Date.now();
  const tabId = getBackgroundSyncDebounceTabId(options);
  const normalizedReason =
    normalizeSyncDiagnosticText(reason, 80) || "visibilitychange";
  const context = {
    ...options,
    reason: normalizedReason,
    phase,
    now,
    tabId,
    visibilityState: document.visibilityState,
  };
  syncLifecycleCheckpointDepth += 1;
  try {
    const finalizerResults = runSyncLifecycleLocalMutationFinalizers(context);
    let schedulerResult = { status: "skipped", reason: "phase_not_hidden" };
    let handoffResult = { status: "skipped", reason: "handoff_not_needed" };

    if (phase === "hidden") {
      schedulerResult = pendingDirtyScheduler.flush({
        ...options,
        now,
        tabId,
        triggerReason: normalizedReason,
      });
      handoffResult =
        handoffSharedBackgroundSyncDebounceOwnerForLifecycleCheckpoint({
          reason: normalizedReason,
          phase,
          now,
          tabId,
          schedulerResult,
        });
    } else if (phase === "pagehide" || phase === "beforeunload") {
      clearSharedBackgroundSyncDebounceHiddenFlushTimer();
      schedulerResult = {
        status: "skipped",
        reason: "lifecycle_unload_handoff",
      };
      handoffResult =
        handoffSharedBackgroundSyncDebounceOwnerForLifecycleCheckpoint({
          reason: normalizedReason,
          phase,
          now,
          tabId,
          schedulerResult,
        });
    } else if (phase === "visible" || phase === "pageshow") {
      const recoveryResult = pendingDirtyScheduler.recover({
        ...options,
        now,
        tabId,
      });
      schedulerResult = {
        status: recoveryResult.status,
        reason: recoveryResult.reason,
        recoveryResult,
      };
    }

    return {
      status: "completed",
      reason: normalizedReason,
      phase,
      finalizerResults,
      schedulerResult,
      handoffResult,
    };
  } finally {
    syncLifecycleCheckpointDepth = Math.max(
      0,
      syncLifecycleCheckpointDepth - 1
    );
  }
};
let sharedBackgroundSyncDebounceStateChangeBinding = null;
let foregroundRemoteSyncPendingChangeBinding = null;
const s1pBindSharedBackgroundSyncDebounceStateChangeHook = () => {
  if (typeof GM_addValueChangeListener !== "function") {
    return { status: "skipped", reason: "listener_unavailable" };
  }
  const binding = sharedBackgroundSyncDebounceStateChangeBinding;
  if (binding?.active) {
    binding.leaseCount += 1;
    let released = false;
    return {
      status: "shared",
      reason: "listener_already_bound",
      dispose: () => {
        if (released) {
          return { status: "skipped", reason: "lease_already_released" };
        }
        released = true;
        return binding.release();
      },
    };
  }
  const nextBinding = {
    active: true,
    leaseCount: 1,
    listenerId: null,
    release: null,
  };
  nextBinding.listenerId = GM_addValueChangeListener(
    BACKGROUND_SYNC_DEBOUNCE_STATE_KEY,
    (_key, _oldValue, newValue) => {
      if (!nextBinding.active) {
        return;
      }
      handleSharedBackgroundSyncDebounceStateChange(newValue);
    }
  );
  nextBinding.release = () => {
    nextBinding.leaseCount = Math.max(0, nextBinding.leaseCount - 1);
    if (nextBinding.leaseCount > 0) {
      return { status: "retained", reason: "listener_still_leased" };
    }
    nextBinding.active = false;
    if (
      typeof GM_removeValueChangeListener === "function" &&
      nextBinding.listenerId !== null &&
      nextBinding.listenerId !== undefined
    ) {
      GM_removeValueChangeListener(nextBinding.listenerId);
    }
    if (sharedBackgroundSyncDebounceStateChangeBinding === nextBinding) {
      sharedBackgroundSyncDebounceStateChangeBinding = null;
    }
    return { status: "unbound" };
  };
  sharedBackgroundSyncDebounceStateChangeBinding = nextBinding;
  let released = false;
  return {
    status: "bound",
    dispose: () => {
      if (released) {
        return { status: "skipped", reason: "lease_already_released" };
      }
      released = true;
      return nextBinding.release();
    },
  };
};
const s1pBindForegroundRemoteSyncPendingChangeHook = () => {
  if (typeof GM_addValueChangeListener !== "function") {
    return { status: "skipped", reason: "listener_unavailable" };
  }
  const binding = foregroundRemoteSyncPendingChangeBinding;
  if (binding?.active) {
    binding.leaseCount += 1;
    let released = false;
    return {
      status: "shared",
      reason: "listener_already_bound",
      dispose: () => {
        if (released) {
          return { status: "skipped", reason: "lease_already_released" };
        }
        released = true;
        return binding.release();
      },
    };
  }
  const nextBinding = {
    active: true,
    leaseCount: 1,
    listenerId: null,
    release: null,
  };
  nextBinding.listenerId = GM_addValueChangeListener(
    PENDING_FOREGROUND_REMOTE_SYNC_KEY,
    (_key, _oldValue, newValue, _isCrossContextChange) => {
      if (!nextBinding.active) {
        return;
      }
      const signal = normalizePendingForegroundRemoteSyncRequest(newValue);
      const pending = getPendingForegroundRemoteSyncRequest();
      if (
        signal?.sourceContextId === SYNC_RUNTIME_CONTEXT_ID &&
        signal.requestId === pending?.requestId
      ) {
        return;
      }
      if (!pending) {
        if (foregroundRemoteSyncRetryOwnerToken) {
          clearForegroundRemoteSyncRetryForCurrentOwner();
        }
        clearForegroundRemoteSyncRecovery();
        recordSyncTraceEvent("foreground_pending_cross_context_signal", {
          scope: "foreground_probe",
          status: "cleared",
          message: "跨上下文前台远端待处理已完成或清理",
        });
        return;
      }
      if (
        foregroundRemoteSyncRetryOwnerToken?.requestId &&
        (pending.requestId !== foregroundRemoteSyncRetryOwnerToken.requestId ||
          pending.remoteUpdatedAt !==
            foregroundRemoteSyncRetryOwnerToken.remoteUpdatedAt)
      ) {
        clearForegroundRemoteSyncRetryForCurrentOwner();
      }
      const recoveryResult = recoverPendingForegroundRemoteSyncIfNeeded();
      recordSyncTraceEvent("foreground_pending_cross_context_signal", {
        scope: "foreground_probe",
        status: recoveryResult?.status || "unknown",
        message: "收到跨上下文前台远端待处理通知",
        details: {
          requestId: pending.requestId,
          remoteUpdatedAt: pending.remoteUpdatedAt,
          sourceContextId: pending.sourceContextId,
          sourceTabId: pending.sourceTabId,
          recoveryStatus: recoveryResult?.status || "unknown",
          recoveryReason: recoveryResult?.reason || "",
        },
      });
    }
  );
  nextBinding.release = () => {
    nextBinding.leaseCount = Math.max(0, nextBinding.leaseCount - 1);
    if (nextBinding.leaseCount > 0) {
      return { status: "retained", reason: "listener_still_leased" };
    }
    nextBinding.active = false;
    if (
      typeof GM_removeValueChangeListener === "function" &&
      nextBinding.listenerId !== null &&
      nextBinding.listenerId !== undefined
    ) {
      GM_removeValueChangeListener(nextBinding.listenerId);
    }
    if (foregroundRemoteSyncPendingChangeBinding === nextBinding) {
      foregroundRemoteSyncPendingChangeBinding = null;
    }
    return { status: "unbound" };
  };
  foregroundRemoteSyncPendingChangeBinding = nextBinding;
  let released = false;
  return {
    status: "bound",
    dispose: () => {
      if (released) {
        return { status: "skipped", reason: "lease_already_released" };
      }
      released = true;
      return nextBinding.release();
    },
  };
};
const { s1pCreateSyncLifecycleAdapter } = createSyncLifecycleAdapterModule({
  clearSharedBackgroundSyncDebounceHiddenFlushTimer,
  getPendingDirtyScheduler: () => pendingDirtyScheduler,
  handlePendingAutoSyncRecoveryPageShow,
  handlePendingAutoSyncRecoveryVisibilityChange,
  normalizeSyncLifecyclePhase,
  recordSyncTraceEvent,
  runSyncLifecycleCheckpoint,
  s1pBindSharedBackgroundSyncDebounceStateChangeHook,
  s1pInitializePendingAutoSyncRecoverySupport,
  s1pSetSyncPageLifecycleUnloading,
  setSharedBackgroundSyncDebouncePageUnloading: (value) => {
    sharedBackgroundSyncDebouncePageUnloading = value;
  },
  stopVisibleRemoteFreshnessPolling,
  syncVisibleRemoteFreshnessPollingForCurrentState,
});
const s1pSyncLifecycleAdapter = s1pCreateSyncLifecycleAdapter();
const getBackgroundSyncDebounceRuntimeStateForTest = () => ({
  hasOwnerTimer: Boolean(sharedBackgroundSyncDebounceTimer),
  ownerTimerDueAt: sharedBackgroundSyncDebounceTimerDueAt,
  ownerTimerGeneration: sharedBackgroundSyncDebounceTimerGeneration,
  ownerHeartbeatActive: Boolean(sharedBackgroundSyncDebounceHeartbeatTimer),
  hasOwnerRecoveryTimer: Boolean(
    sharedBackgroundSyncDebounceOwnerRecoveryTimer
  ),
  ownerRecoveryTimerDueAt: sharedBackgroundSyncDebounceOwnerRecoveryTimerDueAt,
});
const getBackgroundAutoSyncRuntimeStateForTest = () => ({
  hasPendingBackgroundSync,
  hasLocalRetryTimer: Boolean(backgroundSyncRetryTimeout),
  isBackgroundAutoSyncInProgress,
  isInitialSyncInProgress,
  backgroundSyncRetryAttempts,
  manualSyncLockHeartbeatActive: Boolean(manualSyncLockHeartbeatTimer),
  backgroundSyncLockHeartbeatActive: Boolean(backgroundSyncLockHeartbeatTimer),
  startupSyncLockHeartbeatActive: Boolean(startupSyncLockHeartbeatTimer),
  foregroundFollowUpSyncLockHeartbeatActive: Boolean(
    foregroundFollowUpSyncLockHeartbeatTimer
  ),
});
const seedSyncRuntimeStateForManualOverrideTest = (state = {}) => {
  if (!IS_S1P_TEST_MODE) {
    return getBackgroundAutoSyncRuntimeStateForTest();
  }
  const source = sanitizeRecordObject(state);
  hasPendingBackgroundSync = source.hasPendingBackgroundSync === true;
  isBackgroundAutoSyncInProgress =
    source.isBackgroundAutoSyncInProgress === true;
  isInitialSyncInProgress = source.isInitialSyncInProgress === true;
  backgroundSyncRetryAttempts =
    Math.max(0, Math.floor(Number(source.backgroundSyncRetryAttempts) || 0));

  if (backgroundSyncRetryTimeout) {
    clearTimeout(backgroundSyncRetryTimeout);
    backgroundSyncRetryTimeout = null;
  }
  if (source.hasLocalRetryTimer === true) {
    backgroundSyncRetryTimeout = setTimeout(() => {}, 60 * 1000);
  }

  const seedHeartbeat = (currentTimer, enabled) => {
    if (currentTimer) {
      clearInterval(currentTimer);
    }
    return enabled === true ? setInterval(() => {}, 60 * 1000) : null;
  };
  manualSyncLockHeartbeatTimer = seedHeartbeat(
    manualSyncLockHeartbeatTimer,
    source.manualSyncLockHeartbeatActive
  );
  backgroundSyncLockHeartbeatTimer = seedHeartbeat(
    backgroundSyncLockHeartbeatTimer,
    source.backgroundSyncLockHeartbeatActive
  );
  startupSyncLockHeartbeatTimer = seedHeartbeat(
    startupSyncLockHeartbeatTimer,
    source.startupSyncLockHeartbeatActive
  );
  foregroundFollowUpSyncLockHeartbeatTimer = seedHeartbeat(
    foregroundFollowUpSyncLockHeartbeatTimer,
    source.foregroundFollowUpSyncLockHeartbeatActive
  );
  return getBackgroundAutoSyncRuntimeStateForTest();
};
const s1pScheduleLocalBackgroundSyncRetryFallback = (fallbackDelayMs) => {
  hasPendingBackgroundSync = true;
  if (backgroundSyncRetryTimeout) {
    clearTimeout(backgroundSyncRetryTimeout);
  }
  backgroundSyncRetryTimeout = setTimeout(() => {
    backgroundSyncRetryTimeout = null;
    if (isInitialSyncInProgress || isBackgroundAutoSyncInProgress) {
      backgroundSyncRetryAttempts += 1;
      if (
        backgroundSyncRetryAttempts >= BACKGROUND_SYNC_MAX_RETRY_ATTEMPTS
      ) {
        console.warn(
          "S1 Plus: 后台同步重试达到上限，已暂停当前重试链，等待下一次同步触发。"
        );
        return;
      }
      s1pScheduleBackgroundSyncRetry(fallbackDelayMs);
      return;
    }
    backgroundSyncRetryAttempts = 0;
    triggerRemoteSyncPush("background_retry");
  }, fallbackDelayMs);
};
const { createPendingDirtyScheduler } = createPendingDirtySchedulerModule({
  LAST_LOCAL_MODIFIED_KEY,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  cleanupBackgroundSchedulerAfterSuccess,
  clearBackgroundSyncDebounceState,
  flushSharedBackgroundSyncDebounceForHiddenPage,
  getBackgroundSyncDebounceRuntimeStateForTest,
  getBackgroundSyncDebounceState,
  getPendingAutoSyncRequest,
  getPendingAutoSyncSharedDebounceCoverage,
  getSettings: () => getSettings(),
  handleSharedBackgroundSyncDebounceDue,
  isBackgroundSyncDebounceRequestAllowed,
  markPendingAutoSyncRequest,
  normalizeBackgroundSyncDebounceSource,
  normalizeBackgroundSyncDebounceTimestamp,
  recoverSharedBackgroundSyncDebounceOwnerIfNeeded,
  releaseBackgroundSyncDebounceOwner,
  requestSharedBackgroundSyncDebounce,
});
const pendingDirtyScheduler = createPendingDirtyScheduler({
  clock: () => Date.now(),
  tabId: () => SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  settings: () => getSettings(),
  scheduleFallback: s1pScheduleLocalBackgroundSyncRetryFallback,
});
const clearAutoSyncRuntimeQueue = () => {
  hasPendingBackgroundSync = false;
  if (backgroundSyncRetryTimeout) {
    clearTimeout(backgroundSyncRetryTimeout);
    backgroundSyncRetryTimeout = null;
  }
  clearReadProgressSyncDebounceState();
  pendingDirtyScheduler.reset();
};
const reconcileBackgroundSyncSchedulerForSettings = (
  settingsSnapshot = null
) => {
  const readiness = isBackgroundSyncDebounceRequestAllowed({
    settingsSnapshot,
  });
  if (readiness.allowed) {
    return { status: "ready" };
  }
  clearAutoSyncRuntimeQueue();
  return { status: "cleared", reason: readiness.reason };
};
const debouncedTriggerRemoteSyncPush = ({
  source = "general",
  lastModified = null,
  threadId = null,
} = {}) => {
  const readingProgressContext =
    s1pReadingProgressSession.readState().context;
  return pendingDirtyScheduler.queue({
    source,
    lastModified:
      typeof lastModified === "number"
        ? lastModified
        : GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0),
    threadId:
      threadId ||
      (typeof getCurrentThreadId === "function" && getCurrentThreadId()) ||
      readingProgressContext?.threadId ||
      "",
  });
};

// 只有在数据实际变动时才更新时间戳；可按需仅更新时间戳而不触发自动同步
const s1pRecordLocalMutation = (
  source = "general",
  { triggerSync = true } = {}
) => {
  const currentLastModified = GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0);
  const nextLastModified = Math.max(Date.now(), currentLastModified + 1);
  clearPendingForegroundRemoteSyncSoftBlock("local_mutation");
  const readingProgressContext =
    s1pReadingProgressSession.readState().context;
  recordLastLocalDirtyProvenance({
    source,
    lastModified: nextLastModified,
    triggerSync,
    tabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId:
      (typeof getCurrentThreadId === "function" && getCurrentThreadId()) ||
      readingProgressContext?.threadId ||
      "",
  });
  const recordReadProgressLastModifiedDebug = (phase) => {
    if (source !== "read_progress") {
      return;
    }
    s1pReadingProgressSession.recordLocalMutation({
      phase,
      triggerSync,
    });
  };
  const currentThreadIdForDirty =
    (typeof getCurrentThreadId === "function" && getCurrentThreadId()) ||
    readingProgressContext?.threadId ||
    "";
  // 如果初始同步正在进行，不直接丢弃信号，改为记录 dirty 标记并在同步后补跑。
  if (isInitialSyncInProgress) {
    recordReadProgressLastModifiedDebug("initial_sync_in_progress");
    syncDirtyDuringSync = true;
    syncDirtyTimestamp = Math.max(syncDirtyTimestamp, nextLastModified);
    if (triggerSync) {
      const readiness = isBackgroundSyncDebounceRequestAllowed();
      if (!readiness.allowed) {
        clearAutoSyncRuntimeQueue();
        console.log(
          `S1 Plus: 同步进行中检测到本地变更，但后台自动同步不可用(${readiness.reason})，已停止共享调度。`
        );
        return {
          status: "recorded",
          source,
          lastModified: nextLastModified,
          syncRequested: false,
          reason: readiness.reason,
        };
      }
      syncDirtyNeedsFollowUpSync = true;
      hasPendingBackgroundSync = true;
      const schedulerResult = pendingDirtyScheduler.queue(
        {
          source,
          lastModified: nextLastModified,
          threadId: currentThreadIdForDirty,
        },
        { defer: true }
      );
      setAutoSyncIndicatorPendingPhase(`${source}_dirty_during_sync`);
      console.log(
        "S1 Plus: 同步进行中检测到本地变更，已记录为待补同步任务。"
      );
      return {
        status: "recorded",
        source,
        lastModified: nextLastModified,
        syncRequested: true,
        schedulerResult,
      };
    } else {
      console.log(
        "S1 Plus: 同步进行中检测到仅本地时间戳修正，已记录但不会触发补同步。"
      );
    }
    return {
      status: "recorded",
      source,
      lastModified: nextLastModified,
      syncRequested: false,
    };
  }
  GM_setValue(LAST_LOCAL_MODIFIED_KEY, nextLastModified);
  recordReadProgressLastModifiedDebug("written");
  if (triggerSync) {
    const readiness = isBackgroundSyncDebounceRequestAllowed();
    if (!readiness.allowed) {
      clearAutoSyncRuntimeQueue();
      return {
        status: "recorded",
        source,
        lastModified: nextLastModified,
        syncRequested: false,
        reason: readiness.reason,
      };
    }
    const schedulerResult = debouncedTriggerRemoteSyncPush({
      source,
      lastModified: nextLastModified,
      threadId: currentThreadIdForDirty,
    });
    return {
      status: "recorded",
      source,
      lastModified: nextLastModified,
      syncRequested: true,
      schedulerResult,
    };
  }
  return {
    status: "recorded",
    source,
    lastModified: nextLastModified,
    syncRequested: false,
  };
};

const DEBUG_DIAGNOSTICS_AUTO_REFRESH_MS = 2000;
let debugDiagnosticsAutoRefreshTimer = null;

const isDebugDiagnosticsPanelVisible = (panel) => {
  if (!panel || panel.isConnected === false) return false;
  const embed = panel.closest?.("[data-s1p-debug-diagnostics-embed]");
  if (embed && embed.classList.contains("is-collapsed")) return false;
  const pane = panel.closest?.("[data-s1p-debug-tab-pane]");
  if (pane && !pane.classList.contains("is-active")) return false;
  const unified = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (unified && unified.classList.contains("s1p-hidden")) return false;
  return true;
};

// 面板开着的时候每 2 秒自检一次：行内容不变不重绘，避免滚动时闪烁。
const scheduleDebugDiagnosticsAutoRefresh = () => {
  if (debugDiagnosticsAutoRefreshTimer) return;
  if (typeof setTimeout !== "function") return;
  debugDiagnosticsAutoRefreshTimer = setTimeout(() => {
    debugDiagnosticsAutoRefreshTimer = null;
    const panel = document.getElementById(DEBUG_SYNC_DIAGNOSTICS_PANEL_ID);
    if (!isDebugDiagnosticsPanelVisible(panel)) return;
    updateSyncDiagnosticsPanel();
  }, DEBUG_DIAGNOSTICS_AUTO_REFRESH_MS);
};

// [NEW] 更新上次同步时间的显示
const updateSyncDiagnosticsPanel = () => {
  const panel = document.getElementById(DEBUG_SYNC_DIAGNOSTICS_PANEL_ID);
  if (!panel) return;

  const diagnostics = getSyncDiagnostics();
  const rows = buildSyncDiagnosticsRows(diagnostics);
  const signature = JSON.stringify(rows);
  if (panel.dataset && panel.dataset.s1pDiagnosticsSignature === signature) {
    scheduleDebugDiagnosticsAutoRefresh();
    return;
  }
  if (panel.dataset) {
    panel.dataset.s1pDiagnosticsSignature = signature;
  }

  panel.textContent = "";
  rows.forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className =
      "s1p-debug-console-log-line s1p-debug-panel-status s1p-debug-diagnostics-row";

    const labelEl = document.createElement("span");
    labelEl.textContent = String(label ?? "");

    const valueEl = document.createElement("strong");
    valueEl.textContent = String(value ?? "");

    row.appendChild(labelEl);
    row.appendChild(valueEl);
    panel.appendChild(row);
  });
  scheduleDebugDiagnosticsAutoRefresh();
};

const updateLastSyncTimeDisplay = () => {
  const container = document.querySelector("#s1p-last-sync-time-container");
  if (!container) {
    updateSyncDiagnosticsPanel();
    return;
  }
  const lastSyncTs = GM_getValue("s1p_last_sync_timestamp", 0);

  if (lastSyncTs > 0) {
    container.textContent = `上次成功同步于: ${new Date(lastSyncTs).toLocaleString(
        "zh-CN",
        { hour12: false }
      )}`;
  } else {
    container.textContent = "尚未进行过远程同步。";
  }
  updateSyncDiagnosticsPanel();
};

/**
 * 从当前页面获取 formhash，用于安全验证。
 * @returns {string|null} 成功则返回 formhash 字符串，否则返回 null。
 */
const getFormhash = () => {
  const formhashInput = document.querySelector('input[name="formhash"]');
  if (formhashInput && formhashInput.value) {
    return formhashInput.value;
  }
  console.error("S1 Plus: 未能获取到 formhash，无法同步论坛黑名单。");
  return null;
};

const normalizeUsernameInput = (value) => {
  const firstLine = String(value ?? "").split(/\r?\n/)[0] || "";
  return firstLine.trim().replace(/^@+/, "");
};

const extractUidFromSpaceUrl = (url) => {
  const rawUrl = String(url || "");
  if (!rawUrl) {
    return "";
  }

  const uidFromProfileHref = extractUidFromProfileHref(rawUrl);
  if (uidFromProfileHref) {
    return uidFromProfileHref;
  }

  const uidFromQueryMatch = rawUrl.match(/[?&]uid=(\d+)/);
  if (uidFromQueryMatch && uidFromQueryMatch[1]) {
    return uidFromQueryMatch[1];
  }

  try {
    const parsedUrl = new URL(rawUrl, window.location.origin);
    return normalizeNumericId(parsedUrl.searchParams.get("uid"));
  } catch (error) {
    return "";
  }
};

const findUidByUsernameFromLinks = (links, username) => {
  const normalizedUsername = normalizeUsernameInput(username);
  if (!normalizedUsername || !links) {
    return "";
  }

  for (const link of Array.from(links)) {
    if (!(link instanceof Element)) {
      continue;
    }
    const linkName = normalizeUsernameInput(link.textContent);
    if (linkName !== normalizedUsername) {
      continue;
    }
    const uid = extractUidFromSpaceUrl(
      link.getAttribute("href") || link.href || ""
    );
    if (uid) {
      return uid;
    }
  }
  return "";
};

const findUidByUsernameInHtml = (htmlText, username) => {
  const sourceHtml = String(htmlText || "");
  if (!sourceHtml) {
    return "";
  }
  try {
    const parser = new DOMParser();
    const htmlDoc = parser.parseFromString(sourceHtml, "text/html");

    const matchedUid = findUidByUsernameFromLinks(
      htmlDoc.querySelectorAll('a[href*="space-uid-"], a[href*="uid="]'),
      username
    );
    if (matchedUid) {
      return matchedUid;
    }

    const canonicalHref =
      htmlDoc.querySelector('link[rel="canonical"]')?.getAttribute("href") ||
      "";
    const canonicalUid = extractUidFromSpaceUrl(canonicalHref);
    if (canonicalUid) {
      return canonicalUid;
    }

    // 当页面内仅存在一个 UID 候选时，可安全地作为兜底。
    const uidCandidates = new Set();
    htmlDoc
      .querySelectorAll('a[href*="space-uid-"], a[href*="uid="]')
      .forEach((link) => {
        const uid = extractUidFromSpaceUrl(
          link.getAttribute("href") || link.href || ""
        );
        if (uid) {
          uidCandidates.add(uid);
        }
      });
    if (uidCandidates.size === 1) {
      return Array.from(uidCandidates)[0];
    }
  } catch (error) {
    console.warn("S1 Plus: 解析用户名查询结果失败。", error);
  }
  return "";
};

const requestUserProfileLookupPage = (url) =>
  new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: "GET",
      url,
      timeout: 10000,
      onload: (response) => {
        if (response.status >= 200 && response.status < 400) {
          resolve(response);
          return;
        }
        reject(new Error(`HTTP status ${response.status}`));
      },
      onerror: (error) => reject(error),
      ontimeout: () => reject(new Error("请求超时")),
    });
  });

const createUserLookupError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

const resolveUidByUsername = async (username) => {
  const normalizedUsername = normalizeUsernameInput(username);
  if (!normalizedUsername) {
    throw createUserLookupError("EMPTY_USERNAME", "用户名不能为空。");
  }

  const uidOnCurrentPage = findUidByUsernameFromLinks(
    document.querySelectorAll('a[href*="space-uid-"], a[href*="uid="]'),
    normalizedUsername
  );
  if (uidOnCurrentPage) {
    return uidOnCurrentPage;
  }

  const lookupUrls = [
    `home.php?mod=space&username=${encodeURIComponent(normalizedUsername)}`,
    `home.php?mod=space&uid=0&do=profile&username=${encodeURIComponent(
        normalizedUsername
      )}`,
    `space-username-${encodeURIComponent(normalizedUsername)}.html`,
  ];
  let hasSuccessfulResponse = false;
  let lastRequestError = null;

  for (const lookupUrl of lookupUrls) {
    try {
      const response = await requestUserProfileLookupPage(lookupUrl);
      hasSuccessfulResponse = true;

      const finalUrl = String(response.finalUrl || response.responseURL || "");
      const uidFromFinalUrl = extractUidFromSpaceUrl(finalUrl);
      if (uidFromFinalUrl) {
        return uidFromFinalUrl;
      }

      const redirectLocationMatch = String(response.responseHeaders || "").match(
        /^\s*location:\s*(.+)$/im
      );
      if (redirectLocationMatch && redirectLocationMatch[1]) {
        const uidFromLocation = extractUidFromSpaceUrl(
          redirectLocationMatch[1].trim()
        );
        if (uidFromLocation) {
          return uidFromLocation;
        }
      }

      const uidFromHtml = findUidByUsernameInHtml(
        response.responseText,
        normalizedUsername
      );
      if (uidFromHtml) {
        return uidFromHtml;
      }
    } catch (error) {
      lastRequestError = error;
    }
  }

  if (hasSuccessfulResponse) {
    throw createUserLookupError(
      "UID_NOT_FOUND",
      `未找到用户名为 ${normalizedUsername} 的用户。`
    );
  }
  const requestError = createUserLookupError(
    "LOOKUP_REQUEST_FAILED",
    "用户名查询请求失败。"
  );
  requestError.cause = lastRequestError;
  throw requestError;
};

const buildUserBlockConfirmText = (settings = getSettings()) => {
  const baseText =
    settings.blockThreadsOnUserBlock === true
      ? "屏蔽用户并隐藏其主题帖？"
      : "确认屏蔽该用户？";
  return settings.syncWithNativeBlacklist === true
    ? `${baseText} (将同步至论坛黑名单)`
    : baseText;
};

const showUserBlockResultMessage = (
  userName,
  nativeSyncSucceeded,
  settings = getSettings()
) => {
  const displayName = String(userName || "该用户");
  if (nativeSyncSucceeded) {
    showMessage(
      settings.syncWithNativeBlacklist === true
        ? `已屏蔽用户 ${displayName} 并同步至论坛黑名单。`
        : `已屏蔽用户 ${displayName}。`,
      true
    );
    return;
  }
  showMessage(`已屏蔽用户 ${displayName}，但同步论坛黑名单失败。`, false);
};

const isNativeBlacklistPage = () => {
  if (!/\/home\.php$/i.test(String(window.location.pathname || ""))) {
    return false;
  }
  const searchParams = new URLSearchParams(window.location.search);
  return (
    searchParams.get("mod") === "space" &&
    searchParams.get("do") === "friend" &&
    searchParams.get("view") === "blacklist"
  );
};

const getNativeBlacklistPaginationInfo = (root = document) => {
  const searchParams = new URLSearchParams(window.location.search);
  let currentPage = Number.parseInt(searchParams.get("page") || "1", 10);
  if (!Number.isFinite(currentPage) || currentPage <= 0) {
    currentPage = 1;
  }

  const currentPageFromPager = Number.parseInt(
    String(root.querySelector(".pg strong")?.textContent || ""),
    10
  );
  if (Number.isFinite(currentPageFromPager) && currentPageFromPager > 0) {
    currentPage = currentPageFromPager;
  }

  let totalPages = currentPage;
  const totalPageText = String(
    root.querySelector(".pg label span[title*='页']")?.getAttribute("title") ||
    root.querySelector(".pg label span")?.textContent ||
    ""
  );
  const totalPageMatch = totalPageText.match(/(\d+)\s*页/);
  if (totalPageMatch && totalPageMatch[1]) {
    const parsedTotalPage = Number.parseInt(totalPageMatch[1], 10);
    if (Number.isFinite(parsedTotalPage) && parsedTotalPage > 0) {
      totalPages = parsedTotalPage;
    }
  }
  return { currentPage, totalPages };
};

const buildNativeBlacklistImportHintText = (root = document) => {
  const paginationInfo = getNativeBlacklistPaginationInfo(root);
  return paginationInfo.totalPages > 1
    ? `当前第 ${paginationInfo.currentPage}/${paginationInfo.totalPages} 页，可逐页导入。`
    : "将当前页系统黑名单导入脚本。";
};

const getNativeBlacklistCardUserMeta = (listItem) => {
  if (!(listItem instanceof Element)) {
    return {
      userId: "",
      userName: "",
    };
  }

  // 黑名单卡片结构里，用户名链接是 h4 的直接子节点；
  // “黑名单除名”在 h4 > span.y 里，不能拿它当用户名。
  const headingProfileLink = listItem.querySelector("h4 > a");
  const uidFallbackLink = listItem.querySelector(
    '.avt a[href*="space-uid-"], .avt a[href*="mod=space&uid="], .avt a[href*="uid="]'
  );
  const uidReferenceLink = headingProfileLink || uidFallbackLink;
  const fallbackUidMatch = String(listItem.id || "").match(/^friend_(\d+)_li$/);

  const userId = normalizeNumericId(
    extractUidFromSpaceUrl(
      uidReferenceLink?.getAttribute("href") || uidReferenceLink?.href || ""
    ) || (fallbackUidMatch && fallbackUidMatch[1])
  );
  const userName = normalizeUsernameInput(headingProfileLink?.textContent || "");

  return {
    userId,
    userName,
  };
};

const resolveNativeBlacklistCardActionBar = (listItem) => {
  if (!(listItem instanceof Element)) {
    return null;
  }
  // 黑名单卡片里第一个 `.xg1` 是底部操作行；
  // 互动弹层是额外节点，不作为标识挂载点。
  for (const child of Array.from(listItem.children)) {
    if (
      child instanceof Element &&
      child.tagName === "DIV" &&
      child.classList.contains("xg1")
    ) {
      return child;
    }
  }
  return null;
};

const collectNativeBlacklistUsersFromPage = (root = document) => {
  const userMap = new Map();
  root.querySelectorAll('#friend_ul li[id^="friend_"]').forEach((listItem) => {
    const { userId, userName } = getNativeBlacklistCardUserMeta(listItem);
    if (!userId || !userName) {
      return;
    }
    if (!userMap.has(userId)) {
      userMap.set(userId, userName);
    }
  });

  return Array.from(userMap.entries()).map(([id, name]) => ({ id, name }));
};

const updateNativeBlacklistImportedBadges = (root = document) => {
  if (!isNativeBlacklistPage()) {
    return 0;
  }

  const blockedUsers = getBlockedUsers();
  const blockedUserIdSet = new Set(
    Object.keys(blockedUsers)
      .map((id) => normalizeNumericId(id))
      .filter(Boolean)
  );
  const blockedUserNameSet = new Set();
  Object.values(blockedUsers).forEach((entry) => {
    const normalizedName = normalizeUsernameInput(entry?.name);
    if (normalizedName) {
      blockedUserNameSet.add(normalizedName);
    }
  });

  let markedCount = 0;
  root.querySelectorAll('#friend_ul li[id^="friend_"]').forEach((listItem) => {
    if (!(listItem instanceof Element)) {
      return;
    }
    const { userId, userName } = getNativeBlacklistCardUserMeta(listItem);
    const shouldMarkAsImported = Boolean(
      (userId && blockedUserIdSet.has(userId)) ||
        (userName && blockedUserNameSet.has(userName))
    );

    const existingBadges = Array.from(
      listItem.querySelectorAll(`.${NATIVE_BLACKLIST_IMPORTED_BADGE_CLASS}`)
    );

    if (shouldMarkAsImported) {
      let badge = existingBadges[0];
      if (!(badge instanceof Element)) {
        badge = document.createElement("span");
        badge.className = NATIVE_BLACKLIST_IMPORTED_BADGE_CLASS;
      }
      const actionBar = resolveNativeBlacklistCardActionBar(listItem);
      if (actionBar) {
        actionBar.appendChild(badge);
      } else {
        listItem.appendChild(badge);
      }
      setSanitizedIconHtml(badge, NATIVE_BLACKLIST_IMPORTED_BADGE_ICON);
      badge.classList.add("s1p-has-tooltip");
      badge.dataset.fullTag = NATIVE_BLACKLIST_IMPORTED_BADGE_TITLE;
      badge.dataset.s1pTooltipDelay = "120";
      badge.removeAttribute("title");
      existingBadges.slice(1).forEach((node) => node.remove());
      markedCount += 1;
    } else {
      existingBadges.forEach((node) => node.remove());
    }
  });

  return markedCount;
};

const importNativeBlacklistUsersFromCurrentPage = () => {
  const usersToImport = collectNativeBlacklistUsersFromPage(document);
  if (usersToImport.length === 0) {
    return {
      hasEntries: false,
      hasChanges: false,
      addedCount: 0,
      updatedCount: 0,
      duplicatedByIdCount: 0,
      duplicatedByNameCount: 0,
    };
  }

  const settings = getSettings();
  const blockedUsers = getBlockedUsers();
  const nextBlockedUsers = { ...blockedUsers };
  const blockedNameSet = new Set();
  Object.values(nextBlockedUsers).forEach((entry) => {
    const normalizedName = normalizeUsernameInput(entry?.name);
    if (normalizedName) {
      blockedNameSet.add(normalizedName);
    }
  });

  let addedCount = 0;
  let updatedCount = 0;
  let duplicatedByIdCount = 0;
  let duplicatedByNameCount = 0;
  const importTimestamp = Date.now();

  usersToImport.forEach((item, index) => {
    const userId = normalizeNumericId(item.id);
    const userName = normalizeUsernameInput(item.name);
    if (!userId || !userName) {
      return;
    }

    const existingItem = nextBlockedUsers[userId];
    if (existingItem) {
      let shouldUpdateExistingItem = false;
      let nextExistingItem = existingItem;

      const existingName = String(existingItem?.name || "");
      const shouldRefreshName =
        !normalizeUsernameInput(existingName) ||
        /^用户\s*#\d+$/.test(existingName);
      if (shouldRefreshName && existingName !== userName) {
        nextExistingItem = { ...nextExistingItem, name: userName };
        shouldUpdateExistingItem = true;
      }
      if (existingItem.addedToNativeBlacklist !== true) {
        nextExistingItem = {
          ...nextExistingItem,
          addedToNativeBlacklist: true,
        };
        shouldUpdateExistingItem = true;
      }

      if (shouldUpdateExistingItem) {
        nextBlockedUsers[userId] = nextExistingItem;
        blockedNameSet.add(userName);
        updatedCount += 1;
      } else {
        duplicatedByIdCount += 1;
      }
      return;
    }

    if (blockedNameSet.has(userName)) {
      duplicatedByNameCount += 1;
      return;
    }

    nextBlockedUsers[userId] = {
      name: userName,
      timestamp: importTimestamp + index,
      blockThreads: settings.blockThreadsOnUserBlock === true,
      addedToNativeBlacklist: true,
    };
    blockedNameSet.add(userName);
    addedCount += 1;
  });

  const hasChanges = addedCount > 0 || updatedCount > 0;
  if (hasChanges) {
    saveBlockedUsers(nextBlockedUsers);
    hideBlockedUsersPosts();
    hideBlockedUserQuotes();
    hideBlockedUserRatings();
    hideBlockedUserNotifications();
    if (settings.enablePostBlocking) {
      applyUserThreadBlocklist();
    }
  }
  updateNativeBlacklistImportedBadges(document);

  return {
    hasEntries: true,
    hasChanges,
    addedCount,
    updatedCount,
    duplicatedByIdCount,
    duplicatedByNameCount,
  };
};

const ensureNativeBlacklistImportButton = () => {
  if (!isNativeBlacklistPage()) {
    return false;
  }

  const blacklistForm = document.querySelector('form[name="blackform"]');
  const addButton = blacklistForm?.querySelector(
    'button[name="blacklistsubmit_btn"]'
  );
  if (!(addButton instanceof Element)) {
    updateNativeBlacklistImportedBadges(document);
    return false;
  }
  const actionCell = addButton.parentElement;
  if (!(actionCell instanceof Element)) {
    updateNativeBlacklistImportedBadges(document);
    return false;
  }

  let importBtn = actionCell.querySelector(`#${NATIVE_BLACKLIST_IMPORT_BUTTON_ID}`);
  if (!(importBtn instanceof Element)) {
    importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.id = NATIVE_BLACKLIST_IMPORT_BUTTON_ID;
    importBtn.className = "pn vm s1p-native-blacklist-import-btn";
    importBtn.innerHTML = "<em>导入本页到 S1 Plus</em>";

    importBtn.addEventListener("click", () => {
      if (importBtn.disabled) {
        return;
      }

      importBtn.disabled = true;
      showMessage("正在导入当前页论坛黑名单...", null);
      try {
        const result = importNativeBlacklistUsersFromCurrentPage();
        if (!result.hasEntries) {
          showMessage("当前页面未检测到可导入的黑名单用户。", false);
          return;
        }

        const latestPaginationInfo = getNativeBlacklistPaginationInfo(document);
        const pageSuffix =
          latestPaginationInfo.totalPages > 1
            ? `第 ${latestPaginationInfo.currentPage}/${latestPaginationInfo.totalPages} 页`
            : "当前页";
        const continueHint =
          latestPaginationInfo.totalPages > 1 &&
          latestPaginationInfo.currentPage < latestPaginationInfo.totalPages
            ? " 请继续翻页后重复导入。"
            : "";

        if (!result.hasChanges) {
          showMessage(`${pageSuffix}导入完成：无新增，均已存在。${continueHint}`, true);
          return;
        }

        showMessage(
          `${pageSuffix}导入完成：新增 ${result.addedCount}，更新 ${result.updatedCount}，重复UID ${result.duplicatedByIdCount}，重名跳过 ${result.duplicatedByNameCount}。${continueHint}`,
          true
        );
      } catch (error) {
        console.error("S1 Plus: 导入论坛黑名单失败。", error);
        showMessage("导入失败，请稍后重试。", false);
      } finally {
        importBtn.disabled = false;
      }
    });
    addButton.insertAdjacentElement("afterend", importBtn);
  }

  let importHint = actionCell.querySelector(`#${NATIVE_BLACKLIST_IMPORT_HINT_ID}`);
  if (!(importHint instanceof Element)) {
    importHint = document.createElement("span");
    importHint.id = NATIVE_BLACKLIST_IMPORT_HINT_ID;
    importHint.className = "s1p-native-blacklist-import-hint";
    importBtn.insertAdjacentElement("afterend", importHint);
  }
  importHint.textContent = buildNativeBlacklistImportHintText(document);
  updateNativeBlacklistImportedBadges(document);
  return true;
};

/**
 * 异步将指定用户添加到论坛黑名单。
 * @param {string} username - 要屏蔽的用户名。
 * @param {string} formhash - 安全验证令牌。
 * @returns {Promise<void>}
 */
const addToNativeBlacklist = (username, formhash) => {
  return new Promise((resolve, reject) => {
    const url = "home.php?mod=spacecp&ac=friend&op=blacklist&start=";
    const postData = `username=${encodeURIComponent(
        username
      )}&formhash=${formhash}&blacklistsubmit_btn=true&blacklistsubmit=true`;
    const refererUrl =
      "https://stage1st.com/2b/home.php?mod=spacecp&ac=friend&op=blacklist";

    GM_xmlhttpRequest({
      method: "POST",
      url: url,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: refererUrl,
      },
      data: postData,
      onload: (response) => {
        const responseText = String(response.responseText || "");
        if (
          response.status === 200 &&
          responseText.includes("操作成功")
        ) {
          console.log(`S1 Plus: 已成功将用户 ${username} 同步到论坛黑名单。`);
          resolve();
        } else {
          console.error(`S1 Plus: 同步论坛黑名单失败 (添加)。`, response);
          reject(
            new Error(`HTTP status ${response.status} 或未找到成功标识`)
          );
        }
      },
      onerror: (error) => {
        console.error("S1 Plus: 同步论坛黑名单网络请求失败 (添加)", error);
        reject(error);
      },
    });
  });
};

/**
 * 异步将指定用户从论坛黑名单中移除。
 * @param {string} uid - 要取消屏蔽的用户ID。
 * @param {string} formhash - 安全验证令牌。
 * @returns {Promise<void>}
 */
const removeFromNativeBlacklist = (uid, formhash) => {
  return new Promise((resolve, reject) => {
    // 根据用户提供的网络日志，精确模拟请求
    const url = `home.php?mod=spacecp&ac=friend&op=blacklist&subop=delete&uid=${uid}`;
    const refererUrl = NATIVE_BLACKLIST_VIEW_URL;

    GM_xmlhttpRequest({
      method: "GET",
      url: url,
      headers: {
        Referer: refererUrl,
      },
      onload: (response) => {
        const responseText = String(response.responseText || "");
        // [最终修正] 采用用户发现的通用成功标识 "操作成功"
        if (
          response.status === 200 &&
          responseText.includes("操作成功")
        ) {
          console.log(`S1 Plus: 已成功将 UID:${uid} 从论坛黑名单同步移除。`);
          resolve();
        } else {
          console.error(`S1 Plus: 同步论坛黑名单失败 (移除)。`, response);
          reject(
            new Error(`HTTP status ${response.status} 或未找到成功标识`)
          );
        }
      },
      onerror: (error) => {
        console.error("S1 Plus: 同步论坛黑名单网络请求失败 (移除)", error);
        reject(error);
      },
    });
  });
};

// --- 数据处理 & 核心功能 ---
const s1pCreateCoreBusinessData = createCoreBusinessDataFactory({
  BOOKMARK_SYNC_PREVIEW_MAX_LENGTH,
  COMPARABLE_STORED_VALUE_CACHE_TTL_MS,
  CORE_DATA_CACHE_TTL_MS,
  CORE_DATA_CROSS_TAB_SIGNAL_KEY,
  READ_PROGRESS_PROVENANCE_RETENTION_MS,
  READ_PROGRESS_STORAGE_SHARD_COUNT,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  s1pLogContext: (...args) => s1pLogContext(...args),
  s1pNewDiagnosticOperation: (...args) => s1pNewDiagnosticOperation(...args),
  s1pRecordDiagnosticEvent: (...args) => s1pRecordDiagnosticEvent(...args),
});
// [ARCH-INV-3] core 业务数据工厂只在这个闭包里创建：原始门面不会成为模块级绑定；
// 导入原语一次性取走后即不可再取，闭包外的代码无法再获得它。
const s1pSyncImportBoundary = (() => {
  const facade = s1pCreateCoreBusinessData({
  storageAdapter: s1pCreateCoreBusinessDataGmAdapter(),
  sourceId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  invalidateLocalDataHash: () => invalidateLocalDataHashCache(),
  recordLocalMutation: (...args) => s1pSyncSystem.recordLocalMutation(...args),
  publishRefreshIntents: (payload) =>
    publishCoreBusinessDataRefreshIntents(payload),
  publishBridgeRefresh: (key) => scheduleCoreDataCrossTabRefresh(key),
  recordSnapshotResync: (keys) => recordCoreDataSnapshotResync(keys),
  recordShardedWrite: (payload) => recordReadProgressShardWriteStats(payload),
  bridgeSignalKeys: [SETTINGS_CROSS_TAB_SIGNAL_KEY],
  shouldHandleBridgeSignal: (_key, newValue, isCrossContextChange) => {
    const signalPayload = parseSettingsCrossTabSignalPayload(newValue);
    if (
      signalPayload.sender &&
      signalPayload.sender === SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID
    ) {
      return false;
    }
    return Boolean(isCrossContextChange || signalPayload.sender);
  },
});
  const { importFromSync: importPayload, ...publicFacade } = facade;
  if (typeof importPayload !== "function") {
    throw new TypeError(
      "S1 Plus (Sync): core business data 未提供 importFromSync 原语。"
    );
  }
  let remainingImportPayload = importPayload;
  return Object.freeze({
    publicFacade: Object.freeze(publicFacade),
    // 一次性取得：第二次调用只会返回 null，因此初始化之后无人能再拿到原语。
    takeImportPayload: () => {
      const nextPayload = remainingImportPayload;
      remainingImportPayload = null;
      return nextPayload;
    },
  });
})();
const s1pCoreBusinessData = s1pSyncImportBoundary.publicFacade;
/*__S1P_TEST_HOOK_1__*/
const getBlockedThreads = () => s1pCoreBusinessData.read("blockedThreads");
const saveBlockedThreads = (threads, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("blockedThreads", threads, {
    suppressSyncTrigger,
  });
const getBlockedUsers = () => s1pCoreBusinessData.read("blockedUsers");
const saveBlockedUsers = (users, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("blockedUsers", users, { suppressSyncTrigger });
const saveUserTags = (tags, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("userTags", tags, { suppressSyncTrigger });
// [NEW] Bookmarked Replies data functions
const getBookmarkedReplies = () =>
  s1pCoreBusinessData.read("bookmarkedReplies");
const saveBookmarkedReplies = (replies, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("bookmarkedReplies", replies, {
    suppressSyncTrigger,
  });
const normalizeBookmarkTextForPreview = (text) => {
  const rawText = String(text ?? "");
  if (!rawText) {
    return "";
  }
  // 仅处理前部窗口，避免对超长正文在同步路径做全量扫描。
  const windowedText =
    rawText.length > BOOKMARK_SYNC_PREVIEW_MAX_LENGTH * 4
      ? rawText.slice(0, BOOKMARK_SYNC_PREVIEW_MAX_LENGTH * 4)
      : rawText;
  return windowedText.trim().replace(/\n{3,}/g, "\n\n");
};
const buildBookmarkContentPreview = (text) => {
  const normalized = normalizeBookmarkTextForPreview(text);
  if (!normalized) {
    return "";
  }
  if (normalized.length <= BOOKMARK_SYNC_PREVIEW_MAX_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, BOOKMARK_SYNC_PREVIEW_MAX_LENGTH)}...`;
};
const resolveBookmarkContentFields = (bookmarkItem) => {
  const postContent = String(bookmarkItem?.postContent || "");
  const contentPreview = String(bookmarkItem?.contentPreview || "");
  return {
    postContent,
    contentPreview,
    displayContent: postContent || contentPreview,
    hasPostContent: postContent.length > 0,
  };
};

// [NEW] Blocked Posts data functions
const getBlockedPosts = () => s1pCoreBusinessData.read("blockedPosts");
const saveBlockedPosts = (posts, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("blockedPosts", posts, { suppressSyncTrigger });

const getUserTags = () => s1pCoreBusinessData.read("userTags");

const getTitleFilterRules = () =>
  s1pCoreBusinessData.read("titleFilterRules");

/**
 * [NEW] 检测本地“价值数据”是否为空 (屏蔽、标记、收藏等)
 * 用于优化首次开启同步时的体验
 * @returns {boolean}
 */
const isLocalDataEmpty = () => {
  const threadCount = Object.keys(getBlockedThreads()).length;
  const userCount = Object.keys(getBlockedUsers()).length;
  const tagCount = Object.keys(getUserTags()).length;
  const bookmarkCount = Object.keys(getBookmarkedReplies()).length;
  const postCount = Object.keys(getBlockedPosts()).length;
  const ruleCount = getTitleFilterRules().length;

  return (
    threadCount === 0 &&
    userCount === 0 &&
    tagCount === 0 &&
    bookmarkCount === 0 &&
    postCount === 0 &&
    ruleCount === 0
  );
};
const saveTitleFilterRules = (rules, suppressSyncTrigger = false) =>
  s1pCoreBusinessData.write("titleFilterRules", rules, {
    suppressSyncTrigger,
  });

const blockThread = (id, title, reason = "manual") => {
  const b = getBlockedThreads();
  if (b[id]) return;
  b[id] = { title, timestamp: Date.now(), reason };
  saveBlockedThreads(b);
  hideThread(id);
};
const unblockThread = (id) => {
  const b = getBlockedThreads();
  delete b[id];
  saveBlockedThreads(b);
  showThread(id);
};
const hideThread = (id) => {
  (
    document.getElementById(`normalthread_${id}`) ||
    document.getElementById(`stickthread_${id}`)
  )?.setAttribute("style", "display: none !important");
};
const showThread = (id) => {
  (
    document.getElementById(`normalthread_${id}`) ||
    document.getElementById(`stickthread_${id}`)
  )?.removeAttribute("style");
};
const THREAD_ROW_DOM_SELECTOR =
  'tbody[id^="normalthread_"], tbody[id^="stickthread_"]';
const getThreadRowsFromScope = (rows = null) => {
  if (Array.isArray(rows)) {
    return rows.filter(
      (row) =>
        row instanceof Element &&
        row.isConnected &&
        row.matches(THREAD_ROW_DOM_SELECTOR)
    );
  }
  if (rows instanceof Element) {
    if (rows.matches(THREAD_ROW_DOM_SELECTOR)) {
      return [rows];
    }
    return Array.from(rows.querySelectorAll(THREAD_ROW_DOM_SELECTOR));
  }
  return Array.from(document.querySelectorAll(THREAD_ROW_DOM_SELECTOR));
};
const applyBlockedThreadVisibilityForRows = (rows = null) => {
  const blockedThreads = getBlockedThreads();
  getThreadRowsFromScope(rows).forEach((row) => {
    const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
    if (!threadId) return;
    if (blockedThreads[threadId]) {
      hideThread(threadId);
    } else {
      showThread(threadId);
    }
  });
};
const hideBlockedThreads = () => {
  applyBlockedThreadVisibilityForRows();
};

const blockUser = async (id, name, remark = "") => {
  // [优化] 函数变为异步并返回布尔值
  const settings = getSettings();
  const b = getBlockedUsers();
  const shouldSyncToNativeBlacklist = settings.syncWithNativeBlacklist === true;
  b[id] = {
    name,
    timestamp: Date.now(),
    blockThreads: settings.blockThreadsOnUserBlock,
    // [修复] 仅在论坛黑名单同步成功后再标记为 true。
    addedToNativeBlacklist: false,
    remark: remark, // [新增] 用户备注
  };
  saveBlockedUsers(b);

  let nativeSyncSucceeded = !shouldSyncToNativeBlacklist;
  if (shouldSyncToNativeBlacklist) {
    const formhash = getFormhash();
    if (!formhash) {
      nativeSyncSucceeded = false;
    } else {
      try {
        await addToNativeBlacklist(name, formhash);
        nativeSyncSucceeded = true;
      } catch (e) {
        nativeSyncSucceeded = false;
      }
    }

    if (nativeSyncSucceeded) {
      const latestBlockedUsers = getBlockedUsers();
      const latestUser = latestBlockedUsers[id];
      if (latestUser) {
        // 避免直接修改缓存对象，防止“同值短路”误判导致状态未落盘。
        const nextBlockedUsers = {
          ...latestBlockedUsers,
          [id]: {
            ...latestUser,
            addedToNativeBlacklist: true,
          },
        };
        saveBlockedUsers(nextBlockedUsers);
      }
    }
  }

  hideUserPosts(id);
  hideBlockedUserQuotes();
  hideBlockedUserRatings();
  hideBlockedUserNotifications();
  if (b[id].blockThreads) applyUserThreadBlocklist();
  return nativeSyncSucceeded;
};

const unblockUser = async (id) => {
  // [优化] 函数变为异步并返回布尔值
  const b = getBlockedUsers();
  // [修改] 先获取要删除的用户数据
  const userToUnblock = b[id];

  // 如果用户不存在，直接返回成功
  if (!userToUnblock) return true;

  // 先执行论坛端移除，成功后再落地本地删除，避免本地/论坛状态分裂。
  if (userToUnblock.addedToNativeBlacklist === true) {
    const formhash = getFormhash();
    if (!formhash) {
      return false;
    }
    try {
      await removeFromNativeBlacklist(id, formhash);
    } catch (e) {
      return false; // 同步失败
    }
  }

  // 论坛端移除成功（或无需移除）后，再从脚本存储中删除用户
  delete b[id];
  saveBlockedUsers(b);

  showUserPosts(id);
  hideBlockedUserQuotes();
  hideBlockedUserRatings();
  hideBlockedUserNotifications();
  unblockThreadsByUser(id);
  return true; // 全部成功
};

// [NEW] Block specific post/floor functions
const blockPost = (postId, threadId, threadTitle, floor, authorId, authorName, postContent) => {
  const normalizedPostId = normalizeNumericId(postId);
  if (!normalizedPostId) {
    return false;
  }
  const b = getBlockedPosts();
  b[normalizedPostId] = {
    postId: normalizedPostId,
    threadId: normalizeNumericId(threadId) || "unknown_thread",
    threadTitle: String(threadTitle || ""),
    floor: String(floor || ""),
    authorId: normalizeNumericId(authorId) || "",
    authorName: String(authorName || ""),
    postContent: String(postContent || ""),
    timestamp: Date.now(),
  };
  saveBlockedPosts(b);
  hidePost(normalizedPostId);
  return true;
};

const unblockPost = (postId) => {
  const normalizedPostId = normalizeNumericId(postId);
  if (!normalizedPostId) return true;
  const b = getBlockedPosts();
  if (!b[normalizedPostId]) return true;
  delete b[normalizedPostId];
  saveBlockedPosts(b);
  showPost(normalizedPostId);
  return true;
};

const hidePost = (postId) => {
  const postTable = getPostTableById(postId);
  if (postTable) {
    postTable.setAttribute("style", "display: none !important");
  }
};

const showPost = (postId) => {
  const postTable = getPostTableById(postId);
  if (postTable) {
    postTable.removeAttribute("style");
  }
};

const hideBlockedPosts = () => {
  const settings = getSettings();
  if (!settings.enablePostBlocking) return;
  Object.keys(getBlockedPosts()).forEach(hidePost);
};

const hideBlockedPostsInTables = (postTables = []) => {
  const settings = getSettings();
  if (!settings.enablePostBlocking || !Array.isArray(postTables)) return;

  const blockedPostIdSet = new Set(Object.keys(getBlockedPosts()));
  if (blockedPostIdSet.size === 0) return;

  postTables.forEach((postTable) => {
    if (!(postTable instanceof Element)) return;
    const postIdMatch = postTable.id ? postTable.id.match(/^pid(\d+)$/) : null;
    const postId = postIdMatch ? postIdMatch[1] : null;
    if (postId && blockedPostIdSet.has(postId)) {
      postTable.setAttribute("style", "display: none !important");
    }
  });
};

const hideSystemBlockedPosts = () => {
  const settings = getSettings();
  const shouldHideSystemBlocked =
    settings.enableGeneralSettings === true &&
    settings.hideSystemBlockedPosts === true;
  document.documentElement.classList.toggle(
    "s1p-hide-system-blocked-enabled",
    shouldHideSystemBlocked
  );

  // `:has` 在旧内核可能不支持，兜底为运行时 class 标记隐藏。
  if (SUPPORTS_CSS_HAS_SELECTOR) {
    if (!shouldHideSystemBlocked) {
      document
        .querySelectorAll("table.plhin.s1p-system-blocked-fallback-hidden")
        .forEach((postTable) =>
          postTable.classList.remove("s1p-system-blocked-fallback-hidden")
        );
    }
    return;
  }

  document.querySelectorAll("table.plhin").forEach((postTable) => {
    const hasLockedPost = Boolean(postTable.querySelector(".locked"));
    postTable.classList.toggle(
      "s1p-system-blocked-fallback-hidden",
      shouldHideSystemBlocked && hasLockedPost
    );
  });
};

// [FIX] 更精确地定位帖子作者，避免错误隐藏被评分的帖子
const hideUserPosts = (id) => {
  const normalizedUserId = normalizeNumericId(id);
  if (!normalizedUserId) return;
  document
    .querySelectorAll('.authi a[href*="space-uid-"]')
    .forEach((link) => {
      if (extractUidFromProfileHref(link.href) !== normalizedUserId) {
        return;
      }
      link
        .closest("table.plhin")
        ?.setAttribute("style", "display: none !important");
    });
};
const showUserPosts = (id) => {
  const normalizedUserId = normalizeNumericId(id);
  if (!normalizedUserId) return;
  document
    .querySelectorAll('.authi a[href*="space-uid-"]')
    .forEach((link) => {
      if (extractUidFromProfileHref(link.href) !== normalizedUserId) {
        return;
      }
      link.closest("table.plhin")?.removeAttribute("style");
    });
};

const hideBlockedUsersPosts = () => {
  const blockedUserIdSet = new Set(Object.keys(getBlockedUsers()));
  if (blockedUserIdSet.size === 0) return;

  // 单次扫描帖子，避免“按用户多次全表查询”在大页上的额外开销。
  document.querySelectorAll("table.plhin").forEach((postTable) => {
    const userLink = postTable.querySelector('.authi a[href*="space-uid-"]');
    if (!userLink) return;

    const uidMatch = userLink.href.match(/space-uid-(\d+)/);
    if (uidMatch && uidMatch[1] && blockedUserIdSet.has(uidMatch[1])) {
      postTable.setAttribute("style", "display: none !important");
    }
  });
};

const hideBlockedUsersPostsInTables = (postTables = []) => {
  const settings = getSettings();
  if (!settings.enableUserBlocking || !Array.isArray(postTables)) return;

  const blockedUserIdSet = new Set(Object.keys(getBlockedUsers()));
  if (blockedUserIdSet.size === 0) return;

  postTables.forEach((postTable) => {
    if (!(postTable instanceof Element)) return;
    const userLink = postTable.querySelector('.authi a[href*="space-uid-"]');
    if (!userLink) return;

    const uidMatch = userLink.href.match(/space-uid-(\d+)/);
    if (uidMatch && uidMatch[1] && blockedUserIdSet.has(uidMatch[1])) {
      postTable.setAttribute("style", "display: none !important");
    }
  });
};

const restoreManagedVisibilityAfterDataImport = (settings = getSettings()) => {
  const shouldApplyPostBlocking = settings.enablePostBlocking === true;
  const shouldApplyUserBlocking = settings.enableUserBlocking === true;
  const blockedThreadIdSet = shouldApplyPostBlocking
    ? new Set(Object.keys(getBlockedThreads()))
    : new Set();
  const blockedPostIdSet = shouldApplyPostBlocking
    ? new Set(Object.keys(getBlockedPosts()))
    : new Set();
  const blockedUserIdSet = shouldApplyUserBlocking
    ? new Set(Object.keys(getBlockedUsers()))
    : new Set();

  document
    .querySelectorAll('tbody[id^="normalthread_"], tbody[id^="stickthread_"]')
    .forEach((row) => {
      const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
      if (!threadId || !blockedThreadIdSet.has(threadId)) {
        row.removeAttribute("style");
      }
    });

  document.querySelectorAll("table.plhin").forEach((postTable) => {
    const postIdMatch = postTable.id ? postTable.id.match(/^pid(\d+)$/) : null;
    const postId = postIdMatch ? postIdMatch[1] : null;

    const userLink = postTable.querySelector('.authi a[href*="space-uid-"]');
    const uidMatch = userLink ? userLink.href.match(/space-uid-(\d+)/) : null;
    const authorId = uidMatch && uidMatch[1] ? uidMatch[1] : null;

    const shouldRemainHidden =
      (postId && blockedPostIdSet.has(postId)) ||
      (authorId && blockedUserIdSet.has(authorId));

    if (!shouldRemainHidden) {
      postTable.removeAttribute("style");
    }
  });
};

const normalizeScopeRoots = (scopeRoots) => {
  if (Array.isArray(scopeRoots)) {
    return scopeRoots.filter((root) => root instanceof Element);
  }
  if (scopeRoots instanceof Element) {
    return [scopeRoots];
  }
  return null;
};

const collectNodesByScope = (scopeRoots, selector) => {
  const roots = normalizeScopeRoots(scopeRoots);
  if (roots === null) {
    return Array.from(document.querySelectorAll(selector));
  }

  const visited = new Set();
  const nodes = [];
  const addNode = (node) => {
    if (!(node instanceof Element) || visited.has(node)) return;
    visited.add(node);
    nodes.push(node);
  };

  roots.forEach((root) => {
    if (root.matches(selector)) {
      addNode(root);
    }
    root.querySelectorAll(selector).forEach(addNode);
  });

  return nodes;
};
const setInlineToggleExpandedState = (toggleElement, isExpanded) => {
  if (!(toggleElement instanceof HTMLButtonElement)) {
    return;
  }
  toggleElement.textContent = isExpanded ? "点击折叠" : "点击展开";
  toggleElement.classList.toggle("is-expanded", isExpanded);
  toggleElement.setAttribute("aria-expanded", String(isExpanded));
};

const hideBlockedUserQuotes = (scopeRoots = null) => {
  const settings = getSettings();
  const blockedUsers = getBlockedUsers();
  const blockedUserNameSet = settings.enableUserBlocking
    ? new Set(Object.values(blockedUsers).map((u) => u.name))
    : new Set();

  if (!settings.enableUserBlocking || blockedUserNameSet.size === 0) {
    const wrappedQuotes = collectNodesByScope(scopeRoots, ".s1p-quote-wrapper");
    for (let i = 0; i < wrappedQuotes.length; i += 1) {
      const wrapper = wrappedQuotes[i];
      const quoteElement = wrapper.querySelector(":scope > div.quote");
      if (!quoteElement) {
        if (wrapper.childNodes.length === 0) {
          const placeholder = wrapper.previousElementSibling;
          if (
            placeholder &&
            placeholder.classList.contains("s1p-quote-placeholder")
          ) {
            placeholder.remove();
          }
          wrapper.remove();
        }
        continue;
      }
      if (!wrapper.parentNode) {
        continue;
      }
      const placeholder = wrapper.previousElementSibling;
      if (
        placeholder &&
        placeholder.classList.contains("s1p-quote-placeholder")
      ) {
        placeholder.remove();
      }
      wrapper.parentNode.insertBefore(quoteElement, wrapper);
      wrapper.remove();
    }
    return;
  }

  const targetQuotes = collectNodesByScope(scopeRoots, "div.quote");
  targetQuotes.forEach((quoteElement) => {
    const quoteAuthorElement = quoteElement.querySelector(
      'blockquote font[color="#999999"]'
    );
    if (!quoteAuthorElement) return;

    const text = quoteAuthorElement.textContent.trim();
    const match = text.match(/^(.*)\s发表于\s.*$/);
    if (!match || !match[1]) return;

    const authorName = match[1];
    const isBlocked =
      settings.enableUserBlocking && blockedUserNameSet.has(authorName);

    const wrapper = quoteElement.parentElement.classList.contains(
      "s1p-quote-wrapper"
    )
      ? quoteElement.parentElement
      : null;

    if (isBlocked) {
      if (!wrapper) {
        const newWrapper = document.createElement("div");
        newWrapper.className = "s1p-quote-wrapper";
        quoteElement.parentNode.insertBefore(newWrapper, quoteElement);
        newWrapper.appendChild(quoteElement);
        newWrapper.style.maxHeight = "0";

        const newPlaceholder = document.createElement("div");
        newPlaceholder.className = "s1p-quote-placeholder";
        const quotePlaceholderText = document.createElement("span");
        quotePlaceholderText.textContent = "一条来自已屏蔽用户的引用已被隐藏。";
        const quoteToggle = document.createElement("button");
        quoteToggle.type = "button";
        quoteToggle.className = "s1p-quote-toggle s1p-inline-toggle-btn";
        setInlineToggleExpandedState(quoteToggle, false);
        newPlaceholder.appendChild(quotePlaceholderText);
        newPlaceholder.appendChild(quoteToggle);
        newWrapper.parentNode.insertBefore(newPlaceholder, newWrapper);

        quoteToggle.addEventListener("click", function () {
          const isCollapsed = newWrapper.style.maxHeight === "0px";
          if (isCollapsed) {
            const style = window.getComputedStyle(quoteElement);
            const marginTop = parseFloat(style.marginTop);
            const marginBottom = parseFloat(style.marginBottom);
            newWrapper.style.maxHeight =
              quoteElement.offsetHeight + marginTop + marginBottom + "px";
          } else {
            newWrapper.style.maxHeight = "0px";
          }
          setInlineToggleExpandedState(this, isCollapsed);
        });
      }
    } else {
      if (wrapper) {
        const placeholder = wrapper.previousElementSibling;
        if (
          placeholder &&
          placeholder.classList.contains("s1p-quote-placeholder")
        ) {
          placeholder.remove();
        }
        wrapper.parentNode.insertBefore(quoteElement, wrapper);
        wrapper.remove();
      }
    }
  });
};

// [MODIFIED] 函数现在可以同时处理隐藏和显示，是一个完整的“刷新”功能
const hideBlockedUserRatings = (scopeRoots = null) => {
  const settings = getSettings();
  const isUserBlockingEnabled = settings.enableUserBlocking === true;
  const blockedUserIdSet = new Set(Object.keys(getBlockedUsers()));
  const ratingAuthorIdCache = new Map();
  const getRatingAuthorId = (row) => {
    if (!(row instanceof Element)) {
      return "";
    }
    if (ratingAuthorIdCache.has(row)) {
      return ratingAuthorIdCache.get(row);
    }
    const userLink = row.querySelector('a[href*="space-uid-"], a[href*="uid="]');
    const authorId = userLink
      ? extractUidFromSpaceUrl(
          userLink.getAttribute("href") || userLink.href || ""
        )
      : "";
    ratingAuthorIdCache.set(row, authorId);
    return authorId;
  };
  const targetRows = collectNodesByScope(scopeRoots, "tbody.ratl_l tr");
  targetRows.forEach((row) => {
    const authorId = getRatingAuthorId(row);
    if (!authorId) return;

    const isBlocked = isUserBlockingEnabled && blockedUserIdSet.has(authorId);
    const nextDisplay = isBlocked ? "none" : "";
    if (row.style.display !== nextDisplay) {
      row.style.display = nextDisplay;
    }
  });

  const targetRateBlocks =
    scopeRoots === null
      ? Array.from(document.querySelectorAll("dl.rate"))
      : collectNodesByScope(scopeRoots, "dl.rate");
  targetRateBlocks.forEach((rateBlock) => {
    const ratingRows = Array.from(rateBlock.querySelectorAll("tbody.ratl_l tr"));
    if (ratingRows.length === 0) {
      rateBlock.classList.remove("s1p-hidden-blocked-rating-block");
      return;
    }

    const hasAnyUnblockedRating = ratingRows.some((row) => {
      const authorId = getRatingAuthorId(row);
      if (!authorId) {
        return true;
      }
      return !blockedUserIdSet.has(authorId);
    });

    rateBlock.classList.toggle(
      "s1p-hidden-blocked-rating-block",
      isUserBlockingEnabled && !hasAnyUnblockedRating
    );
  });
};

// [修改 V2] 隐藏来自已屏蔽用户的消息提醒 (占位符替换模式)
const hideBlockedUserNotifications = (scopeRoots = null) => {
  const noticeContainer = document.querySelector(".xld.xlda");
  if (!noticeContainer) return;

  const settings = getSettings();
  const isUserBlockingEnabled = settings.enableUserBlocking === true;

  const blockedUserIdSet = new Set(Object.keys(getBlockedUsers()));
  const targetElements =
    scopeRoots === null
      ? Array.from(
        noticeContainer.querySelectorAll(
          "dl.cl, .s1p-notification-placeholder + .s1p-notification-wrapper"
        )
      )
      : (() => {
        const scopeNodes = collectNodesByScope(
          scopeRoots,
          [
            "dl.cl",
            ".s1p-notification-wrapper",
            ".s1p-notification-placeholder",
            ".xld.xlda",
          ].join(", ")
        );
        const visited = new Set();
        const nodes = [];
        const addNode = (node) => {
          if (!(node instanceof Element) || visited.has(node)) return;
          if (!noticeContainer.contains(node)) return;
          visited.add(node);
          nodes.push(node);
        };

        scopeNodes.forEach((node) => {
          if (node.matches("dl.cl, .s1p-notification-wrapper")) {
            addNode(node);
          }
          if (node.matches(".s1p-notification-placeholder")) {
            const next = node.nextElementSibling;
            if (
              next &&
              next.classList.contains("s1p-notification-wrapper")
            ) {
              addNode(next);
            }
          }
        });

        return nodes;
      })();

  // 遍历所有提醒元素或已存在的占位符的下一个元素
  targetElements.forEach((element) => {
    let dlElement;
    // 确定我们正在处理的是原始dl还是wrapper内的dl
    if (element.classList.contains("s1p-notification-wrapper")) {
      dlElement = element.querySelector("dl.cl");
    } else {
      dlElement = element;
    }

    if (!dlElement) return;

    const userLink = dlElement.querySelector('a[href*="space-uid-"]');
    if (!userLink) return;

    const uidMatch = userLink.href.match(/space-uid-(\d+)/);
    const authorId = uidMatch ? uidMatch[1] : null;
    const isBlocked =
      isUserBlockingEnabled && authorId && blockedUserIdSet.has(authorId);

    const wrapper = dlElement.parentElement.classList.contains(
      "s1p-notification-wrapper"
    )
      ? dlElement.parentElement
      : null;

    if (isBlocked) {
      if (!wrapper) {
        // 需要屏蔽，但尚未被包装 -> 执行包装和隐藏
        const newWrapper = document.createElement("div");
        newWrapper.className = "s1p-notification-wrapper";
        dlElement.parentNode.insertBefore(newWrapper, dlElement);
        newWrapper.appendChild(dlElement);

        // 关键：先获取高度，再设置为0，以便动画生效
        const initialHeight = dlElement.scrollHeight;
        newWrapper.style.maxHeight = initialHeight + "px"; // 确保初始状态正确

        requestAnimationFrame(() => {
          newWrapper.style.maxHeight = "0px";
        });

        const placeholder = document.createElement("div");
        placeholder.className = "s1p-notification-placeholder";
        const notificationPlaceholderText = document.createElement("span");
        notificationPlaceholderText.textContent =
          "一条来自已屏蔽用户的提醒已被隐藏。";
        const notificationToggle = document.createElement("button");
        notificationToggle.type = "button";
        notificationToggle.className =
          "s1p-notification-toggle s1p-inline-toggle-btn";
        setInlineToggleExpandedState(notificationToggle, false);
        placeholder.appendChild(notificationPlaceholderText);
        placeholder.appendChild(notificationToggle);
        newWrapper.parentNode.insertBefore(placeholder, newWrapper);

        notificationToggle.addEventListener("click", function () {
          const isCollapsed = newWrapper.style.maxHeight === "0px";
          if (isCollapsed) {
            newWrapper.style.maxHeight = dlElement.scrollHeight + "px";
          } else {
            newWrapper.style.maxHeight = "0px";
          }
          setInlineToggleExpandedState(this, isCollapsed);
        });
      }
    } else {
      if (wrapper) {
        // 不需要屏蔽，但已被包装 -> 解除包装
        const placeholder = wrapper.previousElementSibling;
        if (
          placeholder &&
          placeholder.classList.contains("s1p-notification-placeholder")
        ) {
          placeholder.remove();
        }
        wrapper.parentNode.insertBefore(dlElement, wrapper);
        wrapper.remove();
      }
    }
  });
};

const normalizePatternAsKeyword = (pattern) =>
  String(pattern || "")
    .replace(/\\(.)/g, "$1")
    .replace(/[.*+?^${}()|[\]\\]/g, "")
    .trim();
const TITLE_RULE_MAX_REGEX_LENGTH = 160;
const TITLE_RULE_MAX_QUANTIFIER_COUNT = 12;
const TITLE_RULE_MAX_REPEAT_UPPER_BOUND = 200;
const TITLE_RULE_MATCH_TITLE_MAX_LENGTH = 160;
const getRegexPatternRiskReason = (pattern) => {
  const raw = String(pattern || "");
  if (!raw) return "空规则";
  if (raw.length > TITLE_RULE_MAX_REGEX_LENGTH) {
    return "规则长度过长";
  }
  if (/\\[1-9]/.test(raw)) {
    return "包含反向引用";
  }
  if (/\(\?/.test(raw)) {
    return "包含高级分组/断言";
  }

  let escaped = false;
  let inCharClass = false;
  let quantifierCount = 0;
  let previousToken = "none";

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
      previousToken = "literal";
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") {
        inCharClass = false;
        previousToken = "literal";
      }
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      previousToken = "literal";
      continue;
    }
    if (ch === "(" || ch === ")" || ch === "|") {
      return "包含分组或管道";
    }
    if (ch === ".") {
      previousToken = "wildcard";
      continue;
    }
    if (ch === "*" || ch === "+" || ch === "?") {
      quantifierCount += 1;
      if (previousToken === "wildcard") {
        return "对通配符使用了贪婪量词";
      }
      previousToken = "quantifier";
      continue;
    }
    if (ch === "{") {
      const endIndex = raw.indexOf("}", i + 1);
      if (endIndex === -1) {
        return "量词语法不完整";
      }
      const body = raw.slice(i + 1, endIndex).trim();
      if (!/^\d+(?:,\d*)?$/.test(body)) {
        return "包含非标准量词";
      }
      const parts = body.split(",");
      const min = parseInt(parts[0], 10);
      const max =
        parts.length > 1 && parts[1] !== ""
          ? parseInt(parts[1], 10)
          : null;
      if (!Number.isFinite(min) || min > TITLE_RULE_MAX_REPEAT_UPPER_BOUND) {
        return "量词上限过大";
      }
      if (
        max !== null &&
        (!Number.isFinite(max) ||
          max > TITLE_RULE_MAX_REPEAT_UPPER_BOUND ||
          max < min)
      ) {
        return "量词范围不安全";
      }
      quantifierCount += 1;
      if (previousToken === "wildcard") {
        return "对通配符使用了范围量词";
      }
      previousToken = "quantifier";
      i = endIndex;
      continue;
    }

    previousToken = "literal";
  }

  if (inCharClass || escaped) {
    return "规则语法不完整";
  }
  if (quantifierCount > TITLE_RULE_MAX_QUANTIFIER_COUNT) {
    return "量词数量过多";
  }
  return "";
};
let titleRuleMatcherCacheSignature = "";
let titleRuleMatcherCache = [];
const buildTitleRuleMatcherCacheSignature = (rules) =>
  rules
    .map((r) => `${String(r.id || "")}\u0001${String(r.pattern || "")}`)
    .join("\u0002");
const getCompiledTitleRuleMatchers = (rules) => {
  const signature = buildTitleRuleMatcherCacheSignature(rules);
  if (signature === titleRuleMatcherCacheSignature) {
    return titleRuleMatcherCache;
  }

  const compiled = rules
    .map((r) => {
      const pattern = String(r.pattern || "");
      const riskReason = getRegexPatternRiskReason(pattern);
      if (riskReason) {
        const keyword = normalizePatternAsKeyword(pattern);
        if (!keyword) {
          console.warn(
            `S1 Plus: 屏蔽规则 "${pattern}" 已拒绝（${riskReason}），且无法安全降级为关键词，已忽略。`
          );
          return null;
        }
        console.warn(
          `S1 Plus: 屏蔽规则 "${pattern}" 已拒绝（${riskReason}），已降级为关键词匹配。`
        );
        return {
          pattern,
          test: (title) => title.includes(keyword),
        };
      }
      try {
        const regex = new RegExp(pattern, "u");
        return {
          pattern,
          test: (title) =>
            regex.test(
              String(title || "").slice(0, TITLE_RULE_MATCH_TITLE_MAX_LENGTH)
            ),
        };
      } catch (e) {
        console.error(
          `S1 Plus: 屏蔽规则 "${pattern}" 不是一个有效的正则表达式，将被忽略。`,
          e
        );
        return null;
      }
    })
    .filter(Boolean);
  titleRuleMatcherCacheSignature = signature;
  titleRuleMatcherCache = compiled;
  return compiled;
};

const applyKeywordThreadHidingForRows = (
  rows = null,
  { rebuildHiddenState = true } = {}
) => {
  const rules = getTitleFilterRules().filter((r) => r.enabled && r.pattern);
  const matchers = getCompiledTitleRuleMatchers(rules);
  const targetRows = getThreadRowsFromScope(rows);
  const nextHiddenThreads = rebuildHiddenState
    ? {}
    : { ...dynamicallyHiddenThreads };

  targetRows.forEach((row) => {
    const titleElement = row.querySelector("th a.s.xst");
    if (!titleElement) return;

    const title = titleElement.textContent.trim();
    const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
    if (!threadId) return;
    let isHidden = false;

    if (matchers.length > 0) {
      const matchingRule = matchers.find((r) => r.test(title));
      if (matchingRule) {
        nextHiddenThreads[threadId] = {
          title,
          pattern: matchingRule.pattern,
        };
        row.classList.add("s1p-hidden-by-keyword");
        isHidden = true;
      }
    }

    if (!isHidden) {
      row.classList.remove("s1p-hidden-by-keyword");
      delete nextHiddenThreads[threadId];
    }
  });
  dynamicallyHiddenThreads = nextHiddenThreads;
};

const hideThreadsByTitleKeyword = () => {
  applyKeywordThreadHidingForRows(null, { rebuildHiddenState: true });
};

const getReadProgress = () => s1pCoreBusinessData.read("readProgress");

const normalizeReadProgressSaveReason = (reason) => {
  const normalizedReason = String(reason || "").trim();
  return normalizedReason ? normalizedReason.slice(0, 80) : "";
};

const normalizeReadProgressProvenance = (
  provenance,
  fallbackContext = {},
  { allowCreate = false } = {}
) => {
  if (!isObjectRecord(provenance)) {
    if (!allowCreate) {
      return null;
    }
    if (!isObjectRecord(fallbackContext)) {
      return null;
    }
  }
  if (!isObjectRecord(provenance) && !isObjectRecord(fallbackContext)) {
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

  const sourceTabId = pickString(
    normalizedSource.sourceTabId,
    normalizedFallback.sourceTabId
  );
  const threadId = pickString(
    normalizedSource.threadId,
    normalizedFallback.threadId
  );
  const page = pickString(normalizedSource.page, normalizedFallback.page);
  const saveReason = normalizeReadProgressSaveReason(
    pickString(normalizedSource.saveReason, normalizedFallback.saveReason)
  );
  const documentVisibilityState = pickString(
    normalizedSource.documentVisibilityState,
    normalizedFallback.documentVisibilityState
  );
  const createdAt =
    pickTimestamp(normalizedSource.createdAt, normalizedFallback.createdAt) ||
    Date.now();

  return {
    sourceTabId: sourceTabId || SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    threadId,
    page,
    saveReason: saveReason || "read_progress_update",
    documentVisibilityState: documentVisibilityState || document.visibilityState,
    hadConfirmedVisiblePost:
      normalizedSource.hadConfirmedVisiblePost === true ||
      normalizedFallback.hadConfirmedVisiblePost === true,
    createdAt,
    initiatedWhileHidden:
      normalizedSource.initiatedWhileHidden === true ||
      normalizedFallback.initiatedWhileHidden === true,
    saveKind: "real_reading",
  };
};

const parseReadProgressOrderNumber = (value) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const compareReadProgressRecords = (leftRecord, rightRecord) => {
  const leftPage = parseReadProgressOrderNumber(leftRecord?.page);
  const rightPage = parseReadProgressOrderNumber(rightRecord?.page);
  if (leftPage !== rightPage) {
    return leftPage - rightPage;
  }

  const leftFloor = parseReadProgressOrderNumber(leftRecord?.lastReadFloor);
  const rightFloor = parseReadProgressOrderNumber(rightRecord?.lastReadFloor);
  if (leftFloor !== rightFloor) {
    return leftFloor - rightFloor;
  }

  const leftTs = Number(leftRecord?.timestamp) || 0;
  const rightTs = Number(rightRecord?.timestamp) || 0;
  return leftTs - rightTs;
};

const mergeReadProgressMaps = (localProgress, remoteProgress) => {
  const localNormalized = sanitizeRecordObject(localProgress);
  const remoteNormalized = sanitizeRecordObject(remoteProgress);
  const merged = { ...remoteNormalized };

  Object.keys(localNormalized).forEach((threadId) => {
    const localRecord = localNormalized[threadId];
    const remoteRecord = merged[threadId];
    if (!remoteRecord) {
      merged[threadId] = localRecord;
      return;
    }

    if (compareReadProgressRecords(localRecord, remoteRecord) >= 0) {
      merged[threadId] = localRecord;
    }
  });

  return merged;
};
// [ARCH-INV-3] 合并载荷同样只能由唯一生产者创建并打 brand，边界拒绝任何未 brand 的
// 合并载荷；brand 的写入点是本文件唯一一处（静态检查锁定），外部无法伪造。
const MERGED_SYNC_PAYLOAD_BRANDS = new WeakSet();
const brandMergedSyncPayload = (payload) => {
  if (isObjectRecord(payload)) {
    MERGED_SYNC_PAYLOAD_BRANDS.add(payload);
  }
  return payload;
};
const isBrandedMergedSyncPayload = (payload) =>
  Boolean(
    payload &&
      typeof payload === "object" &&
      MERGED_SYNC_PAYLOAD_BRANDS.has(payload)
  );

const buildMergedReadProgressPayload = async (
  localDataObject,
  remoteDataObject
) => {
  const projectionOptions = {
    compactBookmarksForSync: false,
    compactBlockedPostsForSync: false,
  };
  const localCoreData = s1pCoreBusinessData.projectForSync({
    ...projectionOptions,
    source: localDataObject?.data,
  });
  const remoteCoreData = s1pCoreBusinessData.projectForSync({
    ...projectionOptions,
    source: remoteDataObject?.data,
  });
  const mergedReadProgress = mergeReadProgressMaps(
    localCoreData.read_progress,
    remoteCoreData.read_progress
  );
  const mergedData = {
    ...(isObjectRecord(localDataObject?.data)
      ? localDataObject.data
      : sanitizeRecordObject(remoteDataObject?.data)),
    read_progress: mergedReadProgress,
  };
  const mergedLastUpdated = Math.max(
    Number(localDataObject?.lastUpdated) || 0,
    Number(remoteDataObject?.lastUpdated) || 0,
    Date.now()
  );
  const mergedContentHash = await calculateDataHash(mergedData);
  const mergedPayload = {
    version: 5.0,
    lastUpdated: mergedLastUpdated,
    lastUpdatedFormatted: new Date(mergedLastUpdated).toLocaleString(
      "zh-CN",
      { hour12: false }
    ),
    data: mergedData,
    contentHash: mergedContentHash,
    baseContentHash: localDataObject?.baseContentHash || null,
  };
  return {
    payload: brandMergedSyncPayload(mergedPayload),
    contentHash: mergedContentHash,
  };
};
const buildComparableDataWithoutReadProgress = (dataObject) => {
  const sourceData = isObjectRecord(dataObject) ? dataObject : {};
  const comparableData = { ...sourceData };
  delete comparableData.read_progress;
  comparableData.bookmarked_replies =
    s1pCoreBusinessData.projectForSync({
      source: sourceData,
      compactBookmarksForSync: true,
      compactBlockedPostsForSync: false,
    }).bookmarked_replies;
  return comparableData;
};
const calculateComparableBaseHashWithoutReadProgress = async (dataObject) =>
  calculateDataHash(buildComparableDataWithoutReadProgress(dataObject));
const shortHashForLog = (hashValue) => {
  if (typeof hashValue !== "string" || !hashValue) {
    return "n/a";
  }
  return hashValue.slice(0, 10);
};

const saveReadProgress = (progress, suppressSyncTrigger = false) => {
  return s1pCoreBusinessData.write("readProgress", progress, {
    suppressSyncTrigger,
  });
};

const migrateLegacyReadProgressData = () =>
  s1pCoreBusinessData.read("readProgress");

const shouldAdvanceThreadProgress = (
  currentProgress,
  nextPageNumber,
  nextFloorNumber
) => {
  if (!currentProgress) {
    return true;
  }

  const currentPage = parseInt(currentProgress.page, 10) || 0;
  const currentFloor = parseInt(currentProgress.lastReadFloor, 10) || 0;

  if (nextPageNumber > currentPage) {
    return true;
  }
  if (nextPageNumber < currentPage) {
    return false;
  }

  return nextFloorNumber > currentFloor;
};

const buildReadProgressProvenance = (
  threadId,
  page,
  {
    saveReason = "",
    documentVisibilityState = document.visibilityState,
    hadConfirmedVisiblePost = false,
    initiatedWhileHidden = false,
    createdAt = Date.now(),
  } = {}
) =>
  normalizeReadProgressProvenance(
    {
      sourceTabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
      threadId,
      page,
      saveReason,
      documentVisibilityState,
      hadConfirmedVisiblePost,
      createdAt,
      initiatedWhileHidden,
    },
    {
      threadId,
      page,
    },
    { allowCreate: true }
  );

const normalizeCleanupProvenanceSource = (value) => {
  const normalized = String(value || "").trim();
  switch (normalized) {
    case CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE:
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE:
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP:
    case CLEANUP_PROVENANCE_SOURCE_LEGACY_COUNT:
      return normalized;
    default:
      return "";
  }
};

const normalizeCleanupModeAtCreation = (value) => {
  const normalized = String(value || "").trim();
  return normalized === "auto" || normalized === "manual" ? normalized : "";
};

const normalizeCleanupThreadIds = (value) => {
  const rawIds = Array.isArray(value)
    ? value
    : typeof value === "string" && value
      ? [value]
      : [];
  return Array.from(
    new Set(rawIds.map((item) => normalizeNumericId(item)).filter(Boolean))
  ).sort((left, right) => Number(left) - Number(right));
};

const normalizePendingCleanupInfo = (rawValue) => {
  const legacyCount = Math.max(0, Math.floor(Number(rawValue) || 0));
  if (legacyCount > 0 && !isObjectRecord(rawValue)) {
    return {
      source: CLEANUP_PROVENANCE_SOURCE_LEGACY_COUNT,
      cleanupModeAtCreation: "",
      createdAt: 0,
      deletedCount: legacyCount,
      threadIds: [],
      initiatedFromThreadId: "",
      basisHashBefore: "",
      basisHashAfter: "",
    };
  }

  const sourceValue = sanitizeRecordObject(rawValue);
  const source = normalizeCleanupProvenanceSource(sourceValue.source);
  const deletedCount = Math.max(
    0,
    Math.floor(Number(sourceValue.deletedCount) || 0)
  );
  if (deletedCount <= 0) {
    return null;
  }

  return {
    source: source || CLEANUP_PROVENANCE_SOURCE_LEGACY_COUNT,
    cleanupModeAtCreation: normalizeCleanupModeAtCreation(
      sourceValue.cleanupModeAtCreation
    ),
    createdAt: Math.max(0, Math.floor(Number(sourceValue.createdAt) || 0)),
    deletedCount,
    threadIds: normalizeCleanupThreadIds(sourceValue.threadIds),
    initiatedFromThreadId: normalizeNumericId(sourceValue.initiatedFromThreadId),
    basisHashBefore:
      typeof sourceValue.basisHashBefore === "string"
        ? sourceValue.basisHashBefore
        : "",
    basisHashAfter:
      typeof sourceValue.basisHashAfter === "string"
        ? sourceValue.basisHashAfter
        : "",
  };
};

const getPendingCleanupInfo = () =>
  normalizePendingCleanupInfo(GM_getValue(PENDING_CLEANUP_INFO_KEY, null));

const clearPendingCleanupInfo = () => {
  GM_deleteValue(PENDING_CLEANUP_INFO_KEY);
};

const setPendingCleanupInfo = (value) => {
  const normalized = normalizePendingCleanupInfo(value);
  if (!normalized) {
    clearPendingCleanupInfo();
    return null;
  }
  GM_setValue(PENDING_CLEANUP_INFO_KEY, normalized);
  return normalized;
};

const calculateReadProgressDataHash = async (progress) => {
  const projectedData = s1pCoreBusinessData.projectForSync({
    source: { read_progress: progress },
    compactBookmarksForSync: false,
    compactBlockedPostsForSync: false,
  });
  return calculateDataHash(projectedData.read_progress);
};

const buildPendingCleanupInfo = async ({
  source = "",
  cleanupModeAtCreation = "",
  deletedCount = 0,
  threadIds = [],
  initiatedFromThreadId = "",
  beforeProgress = {},
  afterProgress = {},
  createdAt = Date.now(),
} = {}) => {
  const normalizedSource = normalizeCleanupProvenanceSource(source);
  const normalizedDeletedCount = Math.max(
    0,
    Math.floor(Number(deletedCount) || 0)
  );
  if (!normalizedSource || normalizedDeletedCount <= 0) {
    return null;
  }

  const [basisHashBefore, basisHashAfter] = await Promise.all([
    calculateReadProgressDataHash(beforeProgress),
    calculateReadProgressDataHash(afterProgress),
  ]);

  return normalizePendingCleanupInfo({
    source: normalizedSource,
    cleanupModeAtCreation,
    createdAt,
    deletedCount: normalizedDeletedCount,
    threadIds,
    initiatedFromThreadId,
    basisHashBefore,
    basisHashAfter,
  });
};

const recordPendingCleanupInfo = async ({
  source = "",
  cleanupModeAtCreation = "",
  deletedCount = 0,
  threadIds = [],
  initiatedFromThreadId = "",
  beforeProgress = {},
  afterProgress = {},
  createdAt = Date.now(),
} = {}) => {
  try {
    const nextValue = await buildPendingCleanupInfo({
      source,
      cleanupModeAtCreation,
      deletedCount,
      threadIds,
      initiatedFromThreadId,
      beforeProgress,
      afterProgress,
      createdAt,
    });
    return setPendingCleanupInfo(nextValue);
  } catch (error) {
    console.warn("S1 Plus: cleanup provenance 构建失败，回退到兼容模式。", error);
    return setPendingCleanupInfo({
      source: CLEANUP_PROVENANCE_SOURCE_LEGACY_COUNT,
      cleanupModeAtCreation,
      createdAt,
      deletedCount,
      threadIds,
      initiatedFromThreadId,
    });
  }
};

const isPendingCleanupInfoExpired = (cleanupInfo, now = Date.now()) => {
  const createdAt = Math.max(0, Math.floor(Number(cleanupInfo?.createdAt) || 0));
  if (createdAt <= 0) {
    return false;
  }
  return now - createdAt > CLEANUP_PROVENANCE_TTL_MS;
};

const isPendingCleanupRelevantToThread = (cleanupInfo, currentThreadId = "") => {
  const normalizedCurrentThreadId = normalizeNumericId(currentThreadId);
  if (!normalizedCurrentThreadId) {
    return true;
  }
  const normalizedCleanupInfo = normalizePendingCleanupInfo(cleanupInfo);
  if (!normalizedCleanupInfo) {
    return false;
  }
  if (normalizedCleanupInfo.initiatedFromThreadId === normalizedCurrentThreadId) {
    return true;
  }
  return normalizedCleanupInfo.threadIds.includes(normalizedCurrentThreadId);
};

const getCleanupSyncMessageBundle = (cleanupInfo = null) => {
  const normalizedCleanupInfo = normalizePendingCleanupInfo(cleanupInfo);
  const deletedCount = Math.max(
    0,
    Math.floor(Number(normalizedCleanupInfo?.deletedCount) || 0)
  );
  switch (normalizedCleanupInfo?.source) {
    case CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE:
      return {
        syncingMessage: "已自动清理过期阅读记录，正在同步至云端...",
        successMessage: "过期阅读记录已同步到云端。",
        noticeText: `检测到最近自动清理了 <strong>${deletedCount}</strong> 条过期阅读记录。`,
      };
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE:
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP:
      return {
        syncingMessage: "已删除的阅读记录正在同步至云端...",
        successMessage: "已删除的阅读记录已同步到云端。",
        noticeText: `检测到最近手动删除了 <strong>${deletedCount}</strong> 条阅读记录。`,
      };
    default:
      return {
        syncingMessage: "检测到阅读记录变更，正在同步至云端...",
        successMessage: "阅读记录变更已同步到云端。",
        noticeText:
          deletedCount > 0
            ? `检测到最近有 <strong>${deletedCount}</strong> 条阅读记录被删除。`
            : "",
      };
  }
};

const buildSyncNoticeHtml = (
  descriptor = null,
  { extraClassName = "s1p-notice-top16" } = {}
) => {
  if (!descriptor || typeof descriptor !== "object") {
    return "";
  }
  const titleHtml = String(descriptor.titleHtml || "").trim();
  const bodyHtml = String(descriptor.bodyHtml || "").trim();
  const detailHtml = String(descriptor.detailHtml || "").trim();
  if (!titleHtml && !bodyHtml && !detailHtml) {
    return "";
  }
  const noticeClassName = ["s1p-notice"];
  if (extraClassName) {
    noticeClassName.push(
      ...String(extraClassName)
        .split(/\s+/)
        .filter(Boolean)
    );
  }
  const contentParts = [];
  if (titleHtml) {
    contentParts.push(`<strong>${titleHtml}</strong>`);
  }
  if (bodyHtml) {
    contentParts.push(`<p>${bodyHtml}</p>`);
  }
  if (detailHtml) {
    contentParts.push(`<p>${detailHtml}</p>`);
  }
  return `
      <div class="${noticeClassName.join(" ")}">
        <div class="s1p-notice-icon"></div>
        <div class="s1p-notice-content">${contentParts.join("")}</div>
      </div>
    `;
};

const getCleanupNoticeDescriptor = (
  cleanupInfo = null,
  { currentThreadId = "" } = {}
) => {
  const normalizedCleanupInfo = normalizePendingCleanupInfo(cleanupInfo);
  if (!normalizedCleanupInfo) {
    return null;
  }

  const deletedCount = Math.max(
    0,
    Math.floor(Number(normalizedCleanupInfo.deletedCount) || 0)
  );
  const deletedCountHtml = `<strong>${deletedCount}</strong>`;
  const normalizedCurrentThreadId = normalizeNumericId(currentThreadId);
  const isRelevantToCurrentThread = isPendingCleanupRelevantToThread(
    normalizedCleanupInfo,
    normalizedCurrentThreadId
  );
  let bodyHtml = "";
  let detailHtml = "";
  let preflightHtml = "";

  switch (normalizedCleanupInfo.source) {
    case CLEANUP_PROVENANCE_SOURCE_AUTO_EXPIRE:
      bodyHtml = `最近自动清理了 ${deletedCountHtml} 条过期阅读记录。`;
      if (normalizedCurrentThreadId && !isRelevantToCurrentThread) {
        detailHtml =
          "这条 cleanup provenance 来自当前帖子之外的阅读记录变更，只会作为本次全局手动同步的附带信息，不代表当前帖子被自动清理。";
        preflightHtml =
          "检测到一条来自当前帖子之外的自动 cleanup 记录，会一并比较，但不会当成当前帖子的异常。";
      } else {
        detailHtml =
          "这是一条阅读进度 cleanup provenance，会与原始触发原因并列展示，不会改写当前同步提示的来由。";
        preflightHtml =
          "检测到最近一次自动 cleanup provenance，会和其他同步原因一起比较，不会单独覆盖当前提示。";
      }
      break;
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE:
    case CLEANUP_PROVENANCE_SOURCE_MANUAL_GROUP:
      bodyHtml = `最近手动删除了 ${deletedCountHtml} 条阅读记录。`;
      if (normalizedCurrentThreadId && !isRelevantToCurrentThread) {
        detailHtml =
          "这条删除记录来自当前帖子之外的阅读进度变更，只会作为本次全局手动同步的附带信息，不代表当前帖子发生了自动清理。";
        preflightHtml =
          "检测到最近一次手动删除来自当前帖子之外，会一并比较，但不会把它解释成当前帖子的 cleanup 问题。";
      } else {
        detailHtml =
          "这是最近一次阅读记录删除来源，会与原始触发原因并列展示，不会把当前同步问题改写成“自动清理”。";
        preflightHtml =
          "检测到最近一次阅读记录删除来源，会与云端变化和其他差异一起进入全局手动同步判断。";
      }
      break;
    default:
      bodyHtml =
        deletedCount > 0
          ? `最近有 ${deletedCountHtml} 条阅读记录被删除。`
          : "最近检测到阅读记录删除来源。";
      detailHtml =
        "这条 cleanup 记录会作为本次全局手动同步的附带信息，不会覆盖原始触发原因。";
      preflightHtml =
        "检测到最近存在阅读记录删除来源，会和其他同步差异一起比较。";
      break;
  }

  return {
    titleHtml: "另有 cleanup 记录",
    bodyHtml,
    detailHtml,
    preflightHtml,
    isRelevantToCurrentThread,
  };
};

const getManualSyncRootCauseDescriptor = ({
  syncDecision = null,
  conflictPauseState = null,
} = {}) => {
  const pauseReason = String(conflictPauseState?.reason || "").trim();
  if (pauseReason === "local_changed_during_sync") {
    return {
      titleHtml: "原始触发原因",
      bodyHtml:
        "自动同步期间检测到本地改动，为避免覆盖较新的本地数据，已暂停自动处理。",
      detailHtml:
        "接下来发起的是一次全局手动同步，会比较整套 S1 Plus 数据，而不是只处理当前帖子。",
    };
  }
  if (pauseReason === "startup_local_newer") {
    return {
      titleHtml: "原始触发原因",
      bodyHtml:
        "启动时发现本地数据比云端更新，自动推送已暂停，等待您进行一次全局手动判断。",
      detailHtml:
        "这次会比较整套 S1 Plus 数据的去向，而不是只处理当前帖子里的单个异常。",
    };
  }
  if (pauseReason) {
    return {
      titleHtml: "原始触发原因",
      bodyHtml:
        "自动同步检测到本地与云端可能同时发生了变化，已暂停自动处理以等待人工决定。",
      detailHtml:
        "这次需要决定的是整套 S1 Plus 数据的保留方向，不是只处理当前帖子。",
    };
  }

  if (syncDecision && String(syncDecision.action || "") === "conflict") {
    return {
      titleHtml: "当前需要您决定的全局同步原因",
      bodyHtml:
        "本地与云端都可能已有更新，自动同步无法安全判定新旧，所以需要您手动决定保留哪一侧。",
      detailHtml:
        "这里比较的是整套 S1 Plus 数据，而不是只处理当前帖子或当前页上的一个局部问题。",
    };
  }

  if (syncDecision && syncDecision.localNewer === true) {
    return {
      titleHtml: "本次同步作用域",
      bodyHtml:
        "当前对比结果偏向本地侧较新，但这仍是一轮全局手动同步判断。",
      detailHtml:
        "会综合比较阅读进度、cleanup 删除来源和其他 S1 Plus 数据，不只处理当前帖子。",
    };
  }

  if (syncDecision && typeof syncDecision === "object") {
    return {
      titleHtml: "本次同步作用域",
      bodyHtml:
        "当前对比结果偏向云端侧较新，但这次操作仍是一次全局手动同步。",
      detailHtml:
        "会综合比较阅读进度、cleanup 删除来源和其他 S1 Plus 数据，而不是只处理当前帖子。",
    };
  }

  return {
    titleHtml: "本次同步作用域",
    bodyHtml:
      "这会发起一次全局手动同步，统一比较本地与云端的整套 S1 Plus 数据。",
    detailHtml: "即使您是从当前帖子页进入，也不是只处理这个帖子。",
  };
};

const createManualSyncPreflightHtml = ({
  currentThreadId = "",
  pendingCleanupInfo = null,
  triggerDescriptor = null,
} = {}) => {
  const cleanupDescriptor = getCleanupNoticeDescriptor(pendingCleanupInfo, {
    currentThreadId,
  });
  const triggerLeadHtml = String(triggerDescriptor?.preflightLeadHtml || "").trim();
  const cleanupLeadHtml = cleanupDescriptor?.preflightHtml
    ? cleanupDescriptor.preflightHtml
    : "当前没有待处理的 cleanup 删除来源，但这次仍会比较全部阅读进度差异。";

  return `
      <p><strong>这不是只处理当前帖子。</strong> 将发起一次全局手动同步，统一比较本地与云端的整套 S1 Plus 数据。</p>
      <p><strong>当前原因：</strong>${triggerLeadHtml || "会先检查云端最新版本，再决定是拉取、推送还是提示冲突。"}</p>
      <p><strong>会一起检查：</strong>云端变化、阅读进度，以及最近的 cleanup 删除来源。</p>
      <p><strong>cleanup 删除：</strong>${cleanupLeadHtml}</p>
    `;
};

const evaluateCleanupSyncShortcut = async ({
  pendingCleanupInfo = undefined,
  localDataObject = null,
  remoteDataObject = null,
  versionDecision = null,
  currentThreadId = "",
  activeConflictPause = undefined,
  now = Date.now(),
} = {}) => {
  const cleanupInfo =
    pendingCleanupInfo === undefined
      ? getPendingCleanupInfo()
      : normalizePendingCleanupInfo(pendingCleanupInfo);
  const resolvedConflictPause =
    activeConflictPause === undefined
      ? typeof getActiveAutoSyncConflictPause === "function"
        ? getActiveAutoSyncConflictPause()
        : null
      : activeConflictPause;

  const blocked = (reason, extra = {}) => ({
    allowed: false,
    reason,
    cleanupInfo,
    ...extra,
  });

  if (!cleanupInfo) {
    return blocked("no_pending_cleanup");
  }
  if (!CLEANUP_SHORTCUT_ALLOWED_SOURCES.has(cleanupInfo.source)) {
    return blocked("cleanup_source_not_allowed");
  }
  if (isPendingCleanupInfoExpired(cleanupInfo, now)) {
    return blocked("cleanup_info_expired");
  }
  if (resolvedConflictPause) {
    return blocked("active_conflict_pause");
  }
  if (!localDataObject || !remoteDataObject) {
    return blocked("missing_sync_payload");
  }
  if (!(versionDecision && versionDecision.localNewer === true)) {
    return blocked("cleanup_not_local_newer");
  }
  if (String(versionDecision.action || "") !== "push") {
    return blocked("cleanup_not_push_action");
  }
  if (
    !localDataObject.baseContentHash ||
    !remoteDataObject.baseContentHash ||
    localDataObject.baseContentHash !== remoteDataObject.baseContentHash
  ) {
    return blocked("cleanup_base_hash_mismatch");
  }
  if (!isPendingCleanupRelevantToThread(cleanupInfo, currentThreadId)) {
    return blocked("cleanup_unrelated_to_current_thread");
  }

  const [localReadProgressHash, remoteReadProgressHash] = await Promise.all([
    calculateReadProgressDataHash(localDataObject?.data?.read_progress || {}),
    calculateReadProgressDataHash(remoteDataObject?.data?.read_progress || {}),
  ]);

  if (cleanupInfo.basisHashAfter !== localReadProgressHash) {
    return blocked("cleanup_local_basis_mismatch", { localReadProgressHash });
  }
  if (cleanupInfo.basisHashBefore !== remoteReadProgressHash) {
    return blocked("cleanup_remote_basis_mismatch", { remoteReadProgressHash });
  }

  return {
    allowed: true,
    reason: "cleanup_shortcut_allowed",
    cleanupInfo,
    localReadProgressHash,
    remoteReadProgressHash,
  };
};

// 删除单个帖子阅读记录（用于列表页悬停删除入口）
const deleteThreadReadProgress = async (threadId) => {
  const normalizedThreadId = normalizeNumericId(threadId);
  if (!normalizedThreadId) return false;

  s1pReadingProgressSession.discard(normalizedThreadId);

  const progress = getReadProgress();
  if (!Object.prototype.hasOwnProperty.call(progress, normalizedThreadId)) {
    return false;
  }

  const nextProgress = { ...progress };
  delete nextProgress[normalizedThreadId];

  const createdAt = Date.now();
  await recordPendingCleanupInfo({
    source: CLEANUP_PROVENANCE_SOURCE_MANUAL_SINGLE,
    cleanupModeAtCreation: getSettings().cleanupMode,
    createdAt,
    deletedCount: 1,
    threadIds: [normalizedThreadId],
    initiatedFromThreadId:
      typeof getCurrentThreadId === "function" ? getCurrentThreadId() : "",
    beforeProgress: progress,
    afterProgress: nextProgress,
  });
  saveReadProgress(nextProgress, false);
  scheduleProgressJumpButtonsRefresh(nextProgress);
  return true;
};

/**
 * 按时间区间分组阅读记录
 * @param {Object} progress - 阅读进度数据对象
 * @returns {Array} 分组后的数组，每个元素包含 label, count, ageRange, records
 */
const groupReadProgressByTime = (progress) => {
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  // 定义时间区间（从新到旧）
  const timeRanges = [
    { label: "今天", minDays: 0, maxDays: 1 },
    { label: "本周", minDays: 1, maxDays: 7 },
    { label: "本月", minDays: 7, maxDays: 30 },
    { label: "3个月内", minDays: 30, maxDays: 90 },
    { label: "6个月内", minDays: 90, maxDays: 180 },
    { label: "1年内", minDays: 180, maxDays: 365 },
    { label: "1年以上", minDays: 365, maxDays: Infinity },
  ];

  // 初始化分组
  const groups = timeRanges.map((range) => ({
    label: range.label,
    count: 0,
    ageRange: [range.minDays * DAY_MS, range.maxDays * DAY_MS],
    records: [],
  }));

  // 遍历阅读记录，分配到对应的时间组
  for (const threadId in progress) {
    if (Object.prototype.hasOwnProperty.call(progress, threadId)) {
      const record = progress[threadId];
      if (!record.timestamp) continue;

      const age = now - record.timestamp;

      // 找到对应的时间组
      for (let i = 0; i < timeRanges.length; i++) {
        const range = timeRanges[i];
        if (age >= range.minDays * DAY_MS && age < range.maxDays * DAY_MS) {
          groups[i].count++;
          groups[i].records.push({ threadId, ...record });
          break;
        }
      }
    }
  }

  // 只返回有记录的分组
  return groups.filter((group) => group.count > 0);
};

const formatReadProgressPeriodDate = (timestamp, withDay = false) => {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  const yearMonthText = `${date.getFullYear()}年${date.getMonth() + 1}月`;
  return withDay ? `${yearMonthText}${date.getDate()}日` : yearMonthText;
};

const formatReadProgressPeriodRange = (
  startTimestamp,
  endTimestamp,
  withDay = false
) => {
  const startText = formatReadProgressPeriodDate(startTimestamp, withDay);
  const endText = formatReadProgressPeriodDate(endTimestamp, withDay);
  return startText === endText ? startText : `${startText} - ${endText}`;
};

const getReadProgressGroupPeriodText = (
  groupLabel,
  ageRange,
  now = Date.now()
) => {
  if (!Array.isArray(ageRange) || ageRange.length < 2) return "";

  const [minAge, maxAge] = ageRange;
  const latestTimestamp = now - minAge;
  const hasUpperBound = Number.isFinite(maxAge);
  const earliestTimestamp = hasUpperBound ? now - maxAge + 1 : Number.NaN;

  // 更细粒度展示短周期分组
  if (groupLabel === "今天") {
    return formatReadProgressPeriodDate(latestTimestamp, true);
  }
  if (groupLabel === "本周" && hasUpperBound) {
    return formatReadProgressPeriodRange(
      earliestTimestamp,
      latestTimestamp,
      true
    );
  }

  const latestText = formatReadProgressPeriodDate(latestTimestamp);

  if (!hasUpperBound) {
    return `早于 ${latestText}`;
  }

  return formatReadProgressPeriodRange(earliestTimestamp, latestTimestamp);
};

const applyUserThreadBlocklistForRows = (rows = null) => {
  const blockedUsers = getBlockedUsers();
  const usersToBlockThreads = new Set(
    Object.keys(blockedUsers).filter((uid) => blockedUsers[uid].blockThreads)
  );
  if (usersToBlockThreads.size === 0) return;

  getThreadRowsFromScope(rows).forEach((row) => {
    const authorLink = row.querySelector(
      'td.by cite a[href*="space-uid-"]'
    );
    if (authorLink) {
      const uidMatch = authorLink.href.match(/space-uid-(\d+)\.html/);
      const authorId = uidMatch ? uidMatch[1] : null;
      if (authorId && usersToBlockThreads.has(authorId)) {
        const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
        const titleElement = row.querySelector("th a.s.xst");
        if (threadId && titleElement) {
          blockThread(
            threadId,
            titleElement.textContent.trim(),
            `user_${authorId}`
          );
        }
      }
    }
  });
};

const applyUserThreadBlocklist = () => {
  applyUserThreadBlocklistForRows();
};

const unblockThreadsByUser = (userId) => {
  const allBlockedThreads = getBlockedThreads();
  const reason = `user_${userId}`;
  Object.keys(allBlockedThreads).forEach((threadId) => {
    if (allBlockedThreads[threadId].reason === reason) {
      unblockThread(threadId);
    }
  });
};

const updatePostImageButtonState = (postContainer) => {
  const toggleButton = postContainer.querySelector(
    ".s1p-image-toggle-all-btn"
  );
  if (!toggleButton) return;

  const totalImages = postContainer.querySelectorAll(
    ".s1p-image-container"
  ).length;
  if (totalImages <= 1) {
    const container = toggleButton.closest(".s1p-image-toggle-all-container");
    if (container) container.remove();
    return;
  }

  const hiddenImages = postContainer.querySelectorAll(
    ".s1p-image-container.hidden"
  ).length;

  if (hiddenImages > 0) {
    toggleButton.textContent = `显示本楼所有图片 (${hiddenImages}/${totalImages})`;
  } else {
    toggleButton.textContent = `隐藏本楼所有图片 (${totalImages}/${totalImages})`;
  }
};

const manageImageToggleAllButtons = (postTables = null) => {
  const settings = getSettings();
  const shouldHideImagesByDefault =
    settings.enableGeneralSettings === true &&
    settings.hideImagesByDefault === true;
  const targetPostTables = Array.isArray(postTables)
    ? postTables.filter((table) => table instanceof Element)
    : Array.from(document.querySelectorAll("table.plhin"));

  // 如果没有开启“默认隐藏图片”，则移除所有切换按钮并直接返回
  if (!shouldHideImagesByDefault) {
    const containers =
      postTables === null
        ? document.querySelectorAll(".s1p-image-toggle-all-container")
        : targetPostTables.reduce((acc, table) => {
          acc.push(...table.querySelectorAll(".s1p-image-toggle-all-container"));
          return acc;
        }, []);
    containers.forEach((el) => el.remove());
    return;
  }

  targetPostTables.forEach((postContainer) => {
    const imageContainers = postContainer.querySelectorAll(
      ".s1p-image-container"
    );
    const postContentArea = postContainer.querySelector("td.t_f");

    if (!postContentArea) return;

    let toggleButtonContainer = postContainer.querySelector(
      ".s1p-image-toggle-all-container"
    );

    if (imageContainers.length <= 1) {
      if (toggleButtonContainer) toggleButtonContainer.remove();
      return;
    }

    if (!toggleButtonContainer) {
      toggleButtonContainer = document.createElement("div");
      toggleButtonContainer.className = "s1p-image-toggle-all-container";

      const toggleButton = document.createElement("button");
      toggleButton.className = "s1p-image-toggle-all-btn";
      toggleButtonContainer.appendChild(toggleButton);

      toggleButton.addEventListener("click", (e) => {
        e.preventDefault();
        const imagesInPost = postContainer.querySelectorAll(
          ".s1p-image-container"
        );
        const shouldShowAll = postContainer.querySelector(
          ".s1p-image-container.hidden"
        );

        if (shouldShowAll) {
          imagesInPost.forEach((container) => {
            container.classList.remove("hidden");
            container.dataset.manualShow = "true";
          });
        } else {
          imagesInPost.forEach((container) => {
            container.classList.add("hidden");
            delete container.dataset.manualShow;
          });
        }
        updatePostImageButtonState(postContainer);
      });

      postContentArea.prepend(toggleButtonContainer);
    }

    updatePostImageButtonState(postContainer);
  });
};

const restoreImagePreviewTitle = (img) => {
  if (!(img instanceof HTMLImageElement)) {
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(img.dataset, IMAGE_PREVIEW_TITLE_DATA_KEY)) {
    return;
  }
  const originalTitle = String(img.dataset[IMAGE_PREVIEW_TITLE_DATA_KEY] || "");
  clearCustomTooltip(img, originalTitle);
  delete img.dataset[IMAGE_PREVIEW_TITLE_DATA_KEY];
};
const buildImagePreviewTitleWithHint = (originalTitle) => {
  if (!originalTitle) {
    return IMAGE_PREVIEW_TITLE_HINT;
  }
  if (originalTitle.includes(IMAGE_PREVIEW_TITLE_HINT)) {
    return originalTitle;
  }
  return `${originalTitle} | ${IMAGE_PREVIEW_TITLE_HINT}`;
};
const applyImageSizeLimits = (postTables = null) => {
  const settings = getSettings();
  const normalizedState = resolveImagePreviewLimitState(settings);
  applyImagePreviewLimitRootState(normalizedState);

  const targetPostTables = Array.isArray(postTables)
    ? postTables.filter((table) => table instanceof Element)
    : null;
  const collectBySelector = (selector) => {
    if (!targetPostTables) {
      return Array.from(document.querySelectorAll(selector));
    }
    const collected = [];
    const seen = new Set();
    targetPostTables.forEach((table) => {
      if (!(table instanceof Element)) return;
      if (table.matches(selector) && !seen.has(table)) {
        seen.add(table);
        collected.push(table);
      }
      table.querySelectorAll(selector).forEach((node) => {
        if (seen.has(node)) return;
        seen.add(node);
        collected.push(node);
      });
    });
    return collected;
  };
  const targetImages = collectBySelector(
    "div.t_fsz img.zoom, div.t_fsz img[id^='aimg_']"
  );

  if (!targetPostTables) {
    const targetImageSet = new Set(targetImages);
    document
      .querySelectorAll(`img.${IMAGE_PREVIEW_LIMIT_IMAGE_CLASS}`)
      .forEach((img) => {
        if (!(img instanceof HTMLImageElement) || targetImageSet.has(img)) {
          return;
        }
        img.classList.remove(IMAGE_PREVIEW_LIMIT_IMAGE_CLASS);
        restoreImagePreviewTitle(img);
      });
  }

  const shouldLimitImages =
    normalizedState.enableGeneralSettings === true &&
    normalizedState.limitImagesBySize === true;

  targetImages.forEach((img) => {
    if (!(img instanceof HTMLImageElement)) {
      return;
    }

    if (!shouldLimitImages) {
      img.classList.remove(IMAGE_PREVIEW_LIMIT_IMAGE_CLASS);
      restoreImagePreviewTitle(img);
      return;
    }

    if (!Object.prototype.hasOwnProperty.call(img.dataset, IMAGE_PREVIEW_TITLE_DATA_KEY)) {
      img.dataset[IMAGE_PREVIEW_TITLE_DATA_KEY] = img.getAttribute("title") || "";
    }
    const originalTitle = String(img.dataset[IMAGE_PREVIEW_TITLE_DATA_KEY] || "");
    const nextTitle = buildImagePreviewTitleWithHint(originalTitle);
    img.classList.add(IMAGE_PREVIEW_LIMIT_IMAGE_CLASS);
    setCustomTooltip(img, nextTitle);
  });
};

// --- [新增] 修改“只看该作者”为“只看该用户”的函数 ---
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
} = createImageViewerModule({
  blurFocusAfterEscClose,
  buildModalCloseButtonHtml,
  S1P_IMAGE_VIEWER_IMAGE_SELECTOR,
  S1P_IMAGE_VIEWER_MIN_SCALE,
  S1P_IMAGE_VIEWER_MAX_SCALE,
  S1P_IMAGE_VIEWER_ZOOM_STEP,
  S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT,
  S1P_IMAGE_VIEWER_WHEEL_DELTA_REFERENCE_PX,
  S1P_IMAGE_VIEWER_WHEEL_DELTA_MAX_UNITS,
  S1P_IMAGE_VIEWER_SCROLL_STEP_RATIO,
  S1P_IMAGE_VIEWER_SCROLL_STEP_MIN_PX,
  S1P_IMAGE_VIEWER_SCROLL_STEP_MAX_PX,
  S1P_IMAGE_VIEWER_BUTTON_ZOOM_ANIMATION_MS,
  S1P_IMAGE_VIEWER_BUTTON_SCROLL_ANIMATION_MS,
  S1P_IMAGE_VIEWER_BUTTON_HOLD_DELAY_MS,
  S1P_IMAGE_VIEWER_BUTTON_ZOOM_REPEAT_INTERVAL_MS,
  S1P_IMAGE_VIEWER_BUTTON_SCROLL_REPEAT_INTERVAL_MS,
  S1P_IMAGE_VIEWER_OPEN_CLOSE_ANIMATION_MS,
  S1P_IMAGE_VIEWER_OPEN_PANEL_DELAY_MS,
  S1P_IMAGE_VIEWER_CLOSE_OVERLAY_DELAY_MS,
  S1P_IMAGE_VIEWER_SWITCH_ANIMATION_MS,
  S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MS,
  S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MIN_MS,
  S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_MAX_MS,
  S1P_IMAGE_VIEWER_SWITCH_LOAD_TIMEOUT_EWMA_FACTOR,
  S1P_IMAGE_VIEWER_SWITCH_RETRY_MAX,
  S1P_IMAGE_VIEWER_SWITCH_RETRY_BASE_DELAY_MS,
  S1P_IMAGE_DOWNLOAD_RETRY_MAX,
  S1P_IMAGE_DOWNLOAD_RETRY_BASE_DELAY_MS,
  S1P_IMAGE_VIEWER_NAV_AUTO_HIDE_MS,
  S1P_IMAGE_VIEWER_NAV_LEAVE_HIDE_MS,
  S1P_IMAGE_VIEWER_NAV_MOVE_THROTTLE_MS,
  normalizeBoundedIntegerValue,
  normalizeS1pImageViewerWheelMode,
  normalizeS1pImageViewerDefaultZoomScalePercent,
  SVG_ICON_ZOOM_OUT,
  SVG_ICON_ZOOM_IN,
  SVG_ICON_CHEVRON_UP,
  SVG_ICON_CHEVRON_DOWN,
  SVG_ICON_CHEVRON_LEFT,
  SVG_ICON_CHEVRON_RIGHT,
  S1P_LAYERED_MODAL_BACKDROP_OPEN_CLASS,
  S1P_LAYERED_MODAL_CONTENT_OPEN_CLASS,
  S1P_LAYERED_MODAL_OPENING_CLASS,
  S1P_LAYERED_MODAL_CLOSING_CLASS,
  S1P_LAYERED_MODAL_BACKDROP_ANIMATION_MS,
  S1P_LAYERED_MODAL_CONTENT_ENTER_DELAY_MS,
  S1P_LAYERED_MODAL_ANIMATION_FALLBACK_GAP_MS,
  S1P_SETTINGS_SECONDARY_MODAL_BACKDROP_ANIMATION_MS,
  buildS1pFullscreenModalClassName,
  buildSettingsSecondaryModalClassName,
  sleep: (...args) => sleep(...args),
  getSettings: (...args) => getSettings(...args),
  showMessage: (...args) => showMessage(...args),
});

const {
  renameAuthorLinks,
  applyImageHiding,
  applyPlainTextUrlAutolinks,
  applyGlobalLinkBehavior,
} = createDomEffectsModule({
  setSanitizedIconHtml,
  OPEN_IN_NEW_TAB_RULE_BY_LINK_TYPE,
  TOOLBAR_ICONS,
  registerBackgroundOpenThreadHintForUrl,
  updatePostImageButtonState,
  isPrimaryUnmodifiedClick,
  getSettings: (...args) => getSettings(...args),
});

const getSyncedSettings = (settings = null) => {
  const sourceSettings = settings || getSettings();
  const {
    syncRemoteGistId,
    syncRemotePat,
    syncDeviceId,
    syncLanEnabled,
    syncLanUrl,
    syncLanToken,
    ...syncedSettings
  } = sourceSettings;
  return syncedSettings;
};

const hasSyncedSettingsChanged = (previousSettings, nextSettings) =>
  hasComparableValueChanged(
    getSyncedSettings(previousSettings),
    getSyncedSettings(nextSettings)
  );

const buildExportLocalDataSnapshot = ({
  useFreshSnapshot = false,
  compactBookmarksForSync = null,
  compactBlockedPostsForSync = true,
} = {}) => {
  const currentSettings = useFreshSnapshot
    ? pullSettingsFromStorageSnapshot()
    : getSettings();
  const syncedSettings = getSyncedSettings(currentSettings);
  const shouldCompactBookmarksForSync =
    typeof compactBookmarksForSync === "boolean"
      ? compactBookmarksForSync
      : currentSettings.syncBookmarkFullContent !== true;

  return {
    settings: syncedSettings,
    ...s1pCoreBusinessData.projectForSync({
      fresh: useFreshSnapshot,
      compactBookmarksForSync: shouldCompactBookmarksForSync,
      compactBlockedPostsForSync,
    }),
  };
};

// [MODIFIED] 导出数据对象，采用新的嵌套结构并包含内容哈希
const exportLocalDataObject = async (
  {
    compactBookmarksForSync = null,
    compactBlockedPostsForSync = true,
    useFreshSnapshot = false,
  } = {}
) => {
  const data = buildExportLocalDataSnapshot({
    useFreshSnapshot,
    compactBookmarksForSync,
    compactBlockedPostsForSync,
  });
  const dataSnapshot = deepCloneSyncValue(data);
  const lastUpdated = GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0);
  const lastUpdatedFormatted = new Date(lastUpdated).toLocaleString("zh-CN", {
    hour12: false,
  });
  const cacheKey = useFreshSnapshot ? `${lastUpdated}:fresh` : String(lastUpdated);
  let contentHash = localDataHashCache.contentHash;
  let baseContentHash = localDataHashCache.baseContentHash;

  if (localDataHashCache.cacheKey !== cacheKey || !contentHash || !baseContentHash) {
    contentHash = await calculateDataHash(dataSnapshot);
    const dataForBaseHash = { ...dataSnapshot };
    delete dataForBaseHash.read_progress;
    baseContentHash = await calculateDataHash(dataForBaseHash);
    localDataHashCache = {
      cacheKey,
      contentHash,
      baseContentHash,
    };
  }

  return {
    version: 5.0, // 版本号升级
    lastUpdated,
    lastUpdatedFormatted,
    contentHash,
    baseContentHash, // 新增基础哈希
    data: dataSnapshot,
  };
};

const exportLocalData = async () =>
  JSON.stringify(
    await exportLocalDataObject({
      compactBookmarksForSync: false,
      compactBlockedPostsForSync: false,
    }),
    null,
    2
  );

// [MODIFIED] 导入数据，兼容新旧两种数据结构，并增加控制选项
// [ARCH-INV-3] 本地数据导入同样必须声明来源；这是“远端数据/用户备份”进入存储的唯一通道。
const LOCAL_IMPORT_ORIGIN_VALIDATED_REMOTE = "validated_remote_snapshot";
const LOCAL_IMPORT_ORIGIN_MERGED_PAYLOAD = "merged_payload";
const LOCAL_IMPORT_ORIGIN_USER_JSON = "user_json_import";
const isKnownLocalImportOrigin = (origin) =>
  [
    LOCAL_IMPORT_ORIGIN_VALIDATED_REMOTE,
    LOCAL_IMPORT_ORIGIN_MERGED_PAYLOAD,
    LOCAL_IMPORT_ORIGIN_USER_JSON,
  ].includes(String(origin || ""));

// [ARCH-INV-3] 导入实现被包在闭包里，原语通过一次性取用参数注入：
// 初始化之后 `takeImportPayload()` 只会返回 null，模块作用域内没有任何可达路径
// 能再次取得导入原语。
const importLocalData = ((importPayloadPrivate) => (jsonStr, options = {}) => {
  const s1pImportOperationId = s1pNewDiagnosticOperation("import");
  s1pRecordDiagnosticEvent("import.started", { module: "import", operationId: s1pImportOperationId,
    status: "running", message: "开始导入数据", details: { inputLength: typeof jsonStr === "string" ? jsonStr.length : null } });
  const {
    suppressPostSync = false,
    suppressSyncTrigger = suppressPostSync,
    origin = "",
  } = options;
  if (!isKnownLocalImportOrigin(origin)) {
    throw new TypeError(
      `S1 Plus (Sync): importLocalData 必须声明合法来源（origin），收到 ${JSON.stringify(
          String(origin || "")
        )}。`
    );
  }
  try {
    invalidateLocalDataHashCache();

    // [S1P-FIX-A] 导入前重置观察器和绑定标记，避免导入后阅读进度跟踪中断。
    s1pReadingProgressSession.reset({ clearObservedMarkers: true });
    console.log("S1 Plus: 已在导入数据前重置阅读进度观察器。");

    const imported = JSON.parse(jsonStr);
    if (!isObjectRecord(imported)) {
      throw new Error("无效数据格式");
    }

    const dataToImportSource =
      imported.data && imported.version >= 4.0 ? imported.data : imported;
    if (!isObjectRecord(dataToImportSource)) {
      throw new Error("无效数据格式");
    }
    const dataToImport = sanitizeRecordObject(dataToImportSource);

    let threadsImported = 0,
      usersImported = 0,
      progressImported = 0,
      rulesImported = 0,
      tagsImported = 0,
      bookmarksImported = 0,
      postsImported = 0;
    let hasSuppressedSyncedDataTransform = false;
    let hasImportNormalizationAdjustments = false;

    if (dataToImport.settings) {
      const importedSettings = sanitizeRecordObject(dataToImport.settings);
      const hadUnsafeImportedSettingsKeys = hasUnsafeRecordKeys(
        dataToImport.settings
      );
      delete importedSettings.syncRemoteGistId;
      delete importedSettings.syncRemotePat;
      delete importedSettings.syncDeviceId;
      delete importedSettings.syncLanEnabled;
      delete importedSettings.syncLanUrl;
      delete importedSettings.syncLanToken;
      const {
        settings: mergedSettingsForImport,
        migrationApplied: settingsTransformedDuringImport,
      } = buildNormalizedSettings({ ...getSettings(), ...importedSettings });
      if (suppressSyncTrigger) {
        const importedSyncedSettings = deterministicSort(
          getSyncedSettings(importedSettings)
        );
        const mergedSyncedSettings = deterministicSort(
          getSyncedSettings(mergedSettingsForImport)
        );
        if (
          JSON.stringify(importedSyncedSettings) !==
          JSON.stringify(mergedSyncedSettings)
        ) {
          hasSuppressedSyncedDataTransform = true;
        }
        if (settingsTransformedDuringImport) {
          hasSuppressedSyncedDataTransform = true;
        }
        if (hadUnsafeImportedSettingsKeys) {
          hasSuppressedSyncedDataTransform = true;
        }
      }
      if (settingsTransformedDuringImport || hadUnsafeImportedSettingsKeys) {
        hasImportNormalizationAdjustments = true;
      }
      saveSettings(
        mergedSettingsForImport,
        { suppressSyncTrigger }
      );
    }

    // [ARCH-INV-3] 导入原语只能从这里取得（公开门面已不再暴露它）。
    // [ARCH-INV-3] 使用闭包注入的私有原语（模块作用域已无法取得）。
    const coreBusinessDataImport = importPayloadPrivate(
      dataToImport,
      { suppressSyncTrigger, origin }
    );
    threadsImported = coreBusinessDataImport.counts.blockedThreads;
    usersImported = coreBusinessDataImport.counts.blockedUsers;
    postsImported = coreBusinessDataImport.counts.blockedPosts;
    tagsImported = coreBusinessDataImport.counts.userTags;
    bookmarksImported = coreBusinessDataImport.counts.bookmarkedReplies;
    rulesImported = coreBusinessDataImport.counts.titleFilterRules;
    progressImported = coreBusinessDataImport.counts.readProgress;
    if (coreBusinessDataImport.hasSuppressedSyncedDataTransform) {
      hasSuppressedSyncedDataTransform = true;
    }
    if (coreBusinessDataImport.hasImportNormalizationAdjustments) {
      hasImportNormalizationAdjustments = true;
    }

    const importedLastUpdated = Number(imported.lastUpdated);
    const currentLastModified =
      Number(GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0)) || 0;
    const maxAllowedImportedLastUpdated =
      Date.now() + SYNC_TIMESTAMP_SKEW_TOLERANCE_MS;
    const normalizedImportedLastUpdated =
      Number.isFinite(importedLastUpdated) && importedLastUpdated > 0
        ? Math.min(importedLastUpdated, maxAllowedImportedLastUpdated)
        : Date.now();
    const safeLastUpdated = suppressSyncTrigger
      ? normalizedImportedLastUpdated
      : Math.max(normalizedImportedLastUpdated, currentLastModified + 1);
    GM_setValue(LAST_LOCAL_MODIFIED_KEY, safeLastUpdated);
    if (suppressSyncTrigger && hasSuppressedSyncedDataTransform) {
      s1pSyncSystem.recordLocalMutation("general", { triggerSync: false });
    }

    const importedSettingsSnapshot = getSettings();
    restoreManagedVisibilityAfterDataImport(importedSettingsSnapshot);

    if (importedSettingsSnapshot.enablePostBlocking) {
      hideBlockedThreads();
      hideBlockedPosts();
      applyUserThreadBlocklist();
      hideThreadsByTitleKeyword();
    } else {
      document.querySelectorAll(".s1p-hidden-by-keyword").forEach((row) => {
        row.classList.remove("s1p-hidden-by-keyword");
      });
      dynamicallyHiddenThreads = {};
    }

    if (importedSettingsSnapshot.enableUserBlocking) {
      hideBlockedUsersPosts();
    }
    // 引用/提醒/评分函数本身会根据开关决定“隐藏或恢复”，导入后统一刷新可避免残留状态。
    hideBlockedUserQuotes();
    hideBlockedUserRatings();
    hideBlockedUserNotifications();
    initializeNavbar();
    applyInterfaceCustomizations();

    // [S1P-FIX-B] 只有在非抑制模式下（例如手动编辑文本框导入）才触发后续同步，修复强制拉取后的冗余操作问题。
    if (!suppressPostSync) {
      s1pSyncSystem.requestSync({
        kind: "background_push",
      });
    }

    const normalizationNotice = hasImportNormalizationAdjustments
      ? " 检测到导入内容包含无效 ID 或旧格式字段，已自动修正/忽略；若修正后与当前数据等价，后续手动同步可能提示“数据已最新”。"
      : "";
    const autoSyncNotice = !suppressPostSync
      ? " 已按当前配置请求后台自动同步（若远程同步已开启）。"
      : "";
    s1pRecordDiagnosticEvent("import.completed", { module: "import", operationId: s1pImportOperationId,
      status: "success", message: "数据导入完成", details: { threadsImported, usersImported, tagsImported,
        bookmarksImported, postsImported, rulesImported, progressImported, hasImportNormalizationAdjustments, suppressPostSync } });
    return {
      success: true,
      message: `成功导入 ${threadsImported} 条帖子、${usersImported} 条用户、${tagsImported} 条标记、${bookmarksImported} 条收藏、${postsImported} 条楼层屏蔽、${rulesImported} 条标题规则、${progressImported} 条阅读进度及相关设置。${normalizationNotice}${autoSyncNotice}`,
    };
  } catch (e) {
    s1pRecordDiagnosticEvent("import.failed", { module: "import", operationId: s1pImportOperationId,
      status: "failure", level: "error", message: "数据导入失败", details: { error: e } });
    return { success: false, message: `导入失败: ${e.message}` };
  } finally {
    s1pReadingProgressSession.attach();
  }
})(s1pSyncImportBoundary.takeImportPayload());

// [ARCH-INV-1] 同步需求是“本地业务快照 vs 基线业务快照”的派生结果，不是可存储的
// 状态、也不是由时间水印推导。指纹只覆盖业务字段（阅读进度只取 page/floor/postId），
// 因此同层重写、provenance 时间戳变化都不会把内容判成“脏”。
const SYNC_BUSINESS_FINGERPRINT_VERSION = 1;

const projectReadProgressBusinessValue = (readProgress) => {
  const source = sanitizeRecordObject(readProgress);
  const projected = {};
  Object.keys(source).forEach((threadId) => {
    const record = source[threadId];
    if (!isObjectRecord(record)) {
      return;
    }
    projected[threadId] = {
      postId: String(record.postId || ""),
      page: String(record.page || ""),
      lastReadFloor: String(record.lastReadFloor || ""),
    };
  });
  return projected;
};

const computeSyncBusinessFingerprint = (value) => {
  const text = JSON.stringify(deterministicSort(value === undefined ? {} : value));
  let low = 0x811c9dc5;
  let high = 0x01000193;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    low = Math.imul(low ^ code, 16777619) >>> 0;
    high = Math.imul(high ^ (code + index), 2246822519) >>> 0;
  }
  return `v${SYNC_BUSINESS_FINGERPRINT_VERSION}_${low
      .toString(16)
      .padStart(8, "0")}${high.toString(16).padStart(8, "0")}`;
};

const buildSyncBusinessFingerprintPair = (dataObject) => {
  const data = isObjectRecord(dataObject) ? dataObject : {};
  const { read_progress: readProgress, ...rest } = data;
  return Object.freeze({
    baseFingerprint: computeSyncBusinessFingerprint(rest),
    progressFingerprint: computeSyncBusinessFingerprint(
      projectReadProgressBusinessValue(readProgress)
    ),
  });
};

// 缓存只影响性能：cacheKey 失配时重算，不会返回错误答案。
const getLocalSyncBusinessFingerprint = ({ useFreshSnapshot = false } = {}) => {
  const cacheKey = `${GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0) || 0}:${
      useFreshSnapshot ? "fresh" : "cached"
    }`;
  if (
    localSyncBusinessFingerprintCache.cacheKey === cacheKey &&
    localSyncBusinessFingerprintCache.value
  ) {
    return localSyncBusinessFingerprintCache.value;
  }
  let value;
  try {
    value = buildSyncBusinessFingerprintPair(
      buildExportLocalDataSnapshot({ useFreshSnapshot })
    );
  } catch (error) {
    value = null;
  }
  localSyncBusinessFingerprintCache = { cacheKey, value };
  return value;
};

const getSyncNeedChangedSources = ({ baseChanged = false } = {}) => {
  const provenance = getLastLocalDirtyProvenance();
  const provenanceSource = normalizePendingAutoSyncSource(
    provenance?.source
  );
  if (!baseChanged) {
    return Object.freeze({ read_progress: 1 });
  }
  return Object.freeze({
    [provenanceSource && provenanceSource !== "read_progress"
      ? provenanceSource
      : "general"]: 1,
  });
};

// [ARCH-INV-1/INV-2] 唯一派生出口。返回冻结的双方向槽位结构，显示层只消费它。
const deriveSyncNeed = ({ now = Date.now(), dataObject = null } = {}) => {
  const baseline = getSyncBaselineState();
  const baselineBaseFingerprint = String(
    baseline?.localBaseFingerprint || ""
  );
  const baselineProgressFingerprint = String(
    baseline?.localProgressFingerprint || ""
  );
  const hasBaselineFingerprint = Boolean(
    baselineBaseFingerprint || baselineProgressFingerprint
  );
  const fingerprintAuthority =
    String(baseline?.fingerprintSource || "live") === "snapshot";
  if (!baseline || !hasBaselineFingerprint) {
    return Object.freeze({
      version: SYNC_BUSINESS_FINGERPRINT_VERSION,
      available: false,
      authoritative: false,
      reason: "baseline_fingerprint_missing",
      localFingerprint: "",
      baselineFingerprint: "",
      push: Object.freeze({
        needed: false,
        reason: "baseline_fingerprint_missing",
        sources: Object.freeze({}),
        changed: Object.freeze({ base: false, progress: false }),
      }),
      pull: Object.freeze({
        needed: false,
        reason: "requires_remote_probe",
      }),
      now,
    });
  }
  // 传入快照时用它（同步决策路径），否则用缓存的本机快照（渲染路径）。
  const localFingerprint = isObjectRecord(dataObject)
    ? buildSyncBusinessFingerprintPair(dataObject.data)
    : getLocalSyncBusinessFingerprint();
  if (!localFingerprint) {
    return Object.freeze({
      version: SYNC_BUSINESS_FINGERPRINT_VERSION,
      available: false,
      authoritative: false,
      reason: "local_fingerprint_unavailable",
      localFingerprint: "",
      baselineFingerprint: `${baselineBaseFingerprint}|${baselineProgressFingerprint}`,
      push: Object.freeze({
        needed: false,
        reason: "local_fingerprint_unavailable",
        sources: Object.freeze({}),
        changed: Object.freeze({ base: false, progress: false }),
      }),
      pull: Object.freeze({
        needed: false,
        reason: "requires_remote_probe",
      }),
      now,
    });
  }
  const baseChanged =
    localFingerprint.baseFingerprint !== baselineBaseFingerprint;
  const progressChanged =
    localFingerprint.progressFingerprint !== baselineProgressFingerprint;
  const pushNeeded = baseChanged || progressChanged;
  return Object.freeze({
    version: SYNC_BUSINESS_FINGERPRINT_VERSION,
    available: true,
    authoritative: fingerprintAuthority,
    reason: pushNeeded
      ? baseChanged
        ? "local_business_content_changed"
        : "local_read_progress_changed"
      : "local_content_matches_baseline",
    localFingerprint: `${localFingerprint.baseFingerprint}|${localFingerprint.progressFingerprint}`,
    baselineFingerprint: `${baselineBaseFingerprint}|${baselineProgressFingerprint}`,
    push: Object.freeze({
      needed: pushNeeded,
      reason: pushNeeded
        ? baseChanged
          ? "local_business_content_changed"
          : "local_read_progress_changed"
        : "local_content_matches_baseline",
      sources: pushNeeded
        ? getSyncNeedChangedSources({ baseChanged })
        : Object.freeze({}),
      changed: Object.freeze({
        base: baseChanged,
        progress: progressChanged,
      }),
    }),
    pull: Object.freeze({
      needed: false,
      reason: "requires_remote_probe",
    }),
    now,
  });
};

const buildSyncBaselineStateForDataPair = ({
  localDataObject = null,
  remoteDataObject = null,
  remoteUpdatedAt = null,
  syncedDataObject = null,
} = {}) => {
  const localContentHash =
    typeof localDataObject?.contentHash === "string" &&
      localDataObject.contentHash
      ? localDataObject.contentHash
      : null;
  const remoteContentHash =
    typeof remoteDataObject?.contentHash === "string" &&
      remoteDataObject.contentHash
      ? remoteDataObject.contentHash
      : localContentHash;
  // syncedDataObject 表示“云端已确认拥有的业务内容”；合并式拉取后基线的本地侧
  // 必须记录云端内容，才能让派生需求显式产出 push（INV-4）。
  const fingerprintPair = buildSyncBusinessFingerprintPair(
    isObjectRecord(syncedDataObject?.data)
      ? syncedDataObject.data
      : localDataObject?.data
  );
  return {
    contentHash: localContentHash || remoteContentHash,
    localContentHash: localContentHash || remoteContentHash,
    remoteContentHash,
    remoteUpdatedAt,
    localBaseFingerprint: fingerprintPair.baseFingerprint,
    localProgressFingerprint: fingerprintPair.progressFingerprint,
  };
};

const buildImportedSyncBaselineState = async ({
  remoteDataObject = null,
  remoteUpdatedAt = null,
  exportOptions = {},
} = {}) => {
  // [ARCH-INV-1] exportLocalDataObject 内部有 await（哈希）：必须与内容读取同一 tick
  // 抓取代数，否则再导出期间落地的写入会被这条基线吸收成“已同步”。
  const coveredContentGeneration = getLocalContentGeneration();
  const importedLocalDataObject = await exportLocalDataObject({
    ...(exportOptions || {}),
    useFreshSnapshot: true,
  });
  return {
    ...buildSyncBaselineStateForDataPair({
      localDataObject: importedLocalDataObject,
      remoteDataObject,
      remoteUpdatedAt,
    }),
    localContentGeneration: coveredContentGeneration,
  };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createRemoteVersionConflictError = (message, details = {}) => {
  const error = new Error(message);
  error.code = REMOTE_VERSION_CONFLICT_CODE;
  Object.assign(error, details);
  return error;
};

const createRemoteSyncCancelledError = (reason = "manual_override") => {
  const error = new Error("同步请求已取消。");
  error.code = REMOTE_SYNC_CANCELLED_CODE;
  error.cancelReason = reason;
  return error;
};

const createRemoteSyncAuthRejectedError = (sourceError = {}, operation = "") => {
  const error = new Error(
    "GitHub Token 已失效或已过期，请在“设置同步”中更新 Token 后重新保存。"
  );
  error.code = REMOTE_SYNC_AUTH_REJECTED_CODE;
  error.status = Number(sourceError?.status) || 401;
  error.response = sourceError?.response;
  error.operation = operation;
  return error;
};

const s1pIsRemoteSyncCredentialRejectionError = (error = {}) => {
  const status = Number(error?.status);
  return (
    error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE ||
    error?.credentialRejected === true ||
    status === 401 ||
    (status === 403 && error?.retryable !== true)
  );
};

const assertRemoteSyncNotCancelled = (generation) => {
  if (remoteSyncCancelGeneration !== generation) {
    throw createRemoteSyncCancelledError(remoteSyncCancelReason);
  }
};

const cancelActiveRemoteSyncRequests = (
  reason = "manual_override",
  { abortActive = true } = {}
) => {
  remoteSyncCancelReason =
    normalizeSyncDiagnosticText(reason, 80) || "manual_override";
  remoteSyncCancelGeneration += 1;
  let cancelledCount = 0;
  if (abortActive) {
    activeRemoteSyncRequestHandles.forEach((requestHandle) => {
      if (!requestHandle || typeof requestHandle.abort !== "function") {
        return;
      }
      cancelledCount += 1;
      try {
        requestHandle.abort();
      } catch (error) {
        console.warn("S1 Plus: 取消同步请求失败。", error);
      }
    });
    activeRemoteSyncRequestHandles.clear();
  }
  recordSyncTraceEvent("remote_requests_cancelled", {
    scope: "manual_override",
    status: "skipped",
    message: abortActive
      ? "用户直接拉取/推送已取消仍在等待的远端请求"
      : "用户直接拉取/推送已取消尚未发出的远端重试",
    details: {
      reason: remoteSyncCancelReason,
      cancelledCount,
      abortActive,
    },
  });
  return cancelledCount;
};

const gmRequestWithTimeout = (requestOptions) =>
  new Promise((resolve, reject) => {
    let settled = false;
    let requestHandle = null;
    const cleanupRequestHandle = () => {
      if (requestHandle) {
        activeRemoteSyncRequestHandles.delete(requestHandle);
      }
    };
    const resolveOnce = (value) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanupRequestHandle();
      resolve(value);
    };
    const rejectOnce = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanupRequestHandle();
      reject(error);
    };

    try {
      requestHandle = GM_xmlhttpRequest({
        timeout: REMOTE_SYNC_REQUEST_TIMEOUT_MS,
        ...requestOptions,
        onload: (response) => {
          resolveOnce(response);
        },
        ontimeout: () => {
          const timeoutError = new Error("请求超时。");
          timeoutError.retryable = true;
          timeoutError.code = "REQUEST_TIMEOUT";
          rejectOnce(timeoutError);
        },
        onerror: () => {
          const networkError = new Error("网络请求失败。");
          networkError.retryable = true;
          rejectOnce(networkError);
        },
        onabort: () => {
          rejectOnce(createRemoteSyncCancelledError(remoteSyncCancelReason));
        },
      });
    } catch (error) {
      rejectOnce(error);
      return;
    }

    if (
      !settled &&
      requestHandle &&
      typeof requestHandle.abort === "function"
    ) {
      activeRemoteSyncRequestHandles.add(requestHandle);
    }
  });

const runRemoteRequestWithRetry = async (requestOptions, options = {}) => {
  const s1pOwnerOperation = [...s1pSyncOperations.values()].find((item) => item.active);
  const s1pRequestOperationId = s1pNewDiagnosticOperation("network");
  const s1pRequestStartedAt = Date.now();
  const s1pTraceRequest = (event, status, details = {}) => {
    s1pSetSyncDiagnosticStage(s1pOwnerOperation, `network.${event}`);
    s1pRecordDiagnosticEvent(`network.${event}`, { module: "network", operationId: s1pRequestOperationId,
      parentOperationId: s1pOwnerOperation?.operationId || "", status,
      level: status === "failure" ? "error" : "log", message: {
        attempt: "发起远端请求", completed: "远端请求成功", retry: "远端请求失败，等待重试", failed: "远端请求失败", cancelled: "远端请求已取消",
      }[event] || event,
      details: { method: requestOptions.method || "GET", url: requestOptions.url,
        elapsedMs: Date.now() - s1pRequestStartedAt, ...details } });
  };
  const startingCancelGeneration = remoteSyncCancelGeneration;
  const sleepFn =
    typeof options.sleep === "function" ? options.sleep : sleep;
  const retryBaseDelayMs =
    Number.isFinite(Number(options.retryBaseDelayMs)) &&
    Number(options.retryBaseDelayMs) >= 0
      ? Number(options.retryBaseDelayMs)
      : REMOTE_SYNC_RETRY_BASE_DELAY_MS;
  const retryJitterMs =
    Number.isFinite(Number(options.retryJitterMs)) &&
    Number(options.retryJitterMs) >= 0
      ? Number(options.retryJitterMs)
      : 200;
  let attempt = 0;
  while (attempt <= REMOTE_SYNC_MAX_RETRIES) {
    assertRemoteSyncNotCancelled(startingCancelGeneration);
    try {
      s1pTraceRequest("attempt", "running", { attempt, timeoutMs: requestOptions.timeout || REMOTE_SYNC_REQUEST_TIMEOUT_MS });
      const response = await gmRequestWithTimeout(requestOptions);
      assertRemoteSyncNotCancelled(startingCancelGeneration);
      if (response.status >= 200 && response.status < 300) {
        s1pTraceRequest("completed", "success", { attempt, httpStatus: response.status });
        return response;
      }

      const httpError = new Error(`HTTP ${response.status}`);
      httpError.status = response.status;
      httpError.response = response;
      const responseTextLower = String(response.responseText || "").toLowerCase();
      const isRetryableGitHubRateLimit403 =
        response.status === 403 &&
        (responseTextLower.includes("secondary rate limit") ||
          responseTextLower.includes("api rate limit exceeded") ||
          responseTextLower.includes("retry after"));
      httpError.retryable =
        REMOTE_SYNC_RETRYABLE_STATUS.has(response.status) ||
        isRetryableGitHubRateLimit403;
      httpError.credentialRejected =
        response.status === 401 ||
        (response.status === 403 && !isRetryableGitHubRateLimit403);
      throw httpError;
    } catch (error) {
      if (error?.code === REMOTE_SYNC_CANCELLED_CODE) {
        s1pTraceRequest("cancelled", "cancelled", { attempt, code: error.code });
        throw error;
      }
      const canRetry =
        attempt < REMOTE_SYNC_MAX_RETRIES &&
        (error.retryable || REMOTE_SYNC_RETRYABLE_STATUS.has(error.status));

      if (!canRetry) {
        s1pTraceRequest("failed", "failure", { attempt, error, httpStatus: error.status, code: error.code });
        throw error;
      }

      const backoffMs =
        retryBaseDelayMs * Math.pow(2, attempt) +
        Math.floor(Math.random() * retryJitterMs);
      s1pTraceRequest("retry", "retrying", { attempt, backoffMs, httpStatus: error.status, code: error.code });
      await sleepFn(backoffMs);
      assertRemoteSyncNotCancelled(startingCancelGeneration);
      attempt += 1;
    }
  }
};

const getSyncBaselineState = () => {
  const saved = GM_getValue(SYNC_BASELINE_STATE_KEY, null);
  if (!saved || typeof saved !== "object") {
    return null;
  }
  const contentHash =
    typeof saved.contentHash === "string" && saved.contentHash
      ? saved.contentHash
      : null;
  const remoteUpdatedAt =
    typeof saved.remoteUpdatedAt === "string" && saved.remoteUpdatedAt
      ? saved.remoteUpdatedAt
      : null;
  if (!contentHash) {
    return null;
  }
  const savedAt = Number.isFinite(Number(saved.savedAt))
    ? Number(saved.savedAt)
    : 0;
  const localContentHash =
    typeof saved.localContentHash === "string" && saved.localContentHash
      ? saved.localContentHash
      : contentHash;
  const remoteContentHash =
    typeof saved.remoteContentHash === "string" && saved.remoteContentHash
      ? saved.remoteContentHash
      : contentHash;
  // [ARCH-INV-1] 基线同时记录业务指纹（云端已确认的本地业务内容），缺失表示旧版基线，
  // 此时派生需求不可用，显示层退回保守判断。
  const localBaseFingerprint =
    typeof saved.localBaseFingerprint === "string"
      ? saved.localBaseFingerprint
      : "";
  const localProgressFingerprint =
    typeof saved.localProgressFingerprint === "string"
      ? saved.localProgressFingerprint
      : "";
  const fingerprintSource =
    saved.fingerprintSource === "snapshot" ? "snapshot" : "live";
  // null 表示旧版基线没有代数信息；代数域为 [1, ∞)，0/非数字一律视为缺失。
  // 调度层对“缺失”保守判脏，对“相等”判干净。
  const rawGeneration = Number(saved.localContentGeneration);
  // 代数域为 [1, ∞)：0/非数字都表示“旧基线没有代数信息”。
  const localContentGeneration =
    Number.isFinite(rawGeneration) && rawGeneration >= 1
      ? Math.floor(rawGeneration)
      : null;
  return {
    contentHash,
    localContentHash,
    remoteContentHash,
    remoteUpdatedAt,
    savedAt,
    localBaseFingerprint,
    localProgressFingerprint,
    fingerprintSource,
    localContentGeneration,
  };
};

// [ARCH-INV-1] 只有“先导出本地快照、再推送该快照”的动作，基线才描述导出时的内容。
// 含导入的动作（拉取/强制拉取/合并回写）基线描述的是导入后的内容，
// 若绑定导出前代数，会让成功拉取后立刻判脏（每次拉取多跑一次同步）。
const SYNC_IMPORT_BASED_ACTIONS = Object.freeze([
  "pulled",
  "force_pulled",
  "merged_read_progress",
  "initial_pull_recover",
  "manual_pull",
]);
const isImportBasedSyncAction = (action = "") =>
  SYNC_IMPORT_BASED_ACTIONS.includes(String(action || "").trim());

// [ARCH-INV-1] 基线写入被封装在独立闭包：内部原语不再是模块级标识符，
// 外部代码既无法调用、也无法别名/间接调用它——这是“物理不可达”，不是文本约定。
// 只有经 `commitSyncedBaseline`（覆盖代数必填）才能写入基线。
const syncBaselineBoundary = (() => {
  // 内部原语：仅本闭包可见。
  const setSyncBaselineState = ({
      contentHash = null,
      localContentHash = null,
      remoteContentHash = null,
      remoteUpdatedAt = null,
      localBaseFingerprint = "",
      localProgressFingerprint = "",
      localContentGeneration = null,
    } = {}) => {
      const normalizedContentHash =
        typeof contentHash === "string" && contentHash ? contentHash : null;
      const normalizedLocalContentHash =
        typeof localContentHash === "string" && localContentHash
          ? localContentHash
          : null;
      const normalizedRemoteContentHash =
        typeof remoteContentHash === "string" && remoteContentHash
          ? remoteContentHash
          : null;
      const nextContentHash =
        normalizedContentHash ||
        normalizedLocalContentHash ||
        normalizedRemoteContentHash;
      const nextLocalContentHash =
        normalizedLocalContentHash || nextContentHash;
      const nextRemoteContentHash =
        normalizedRemoteContentHash || nextContentHash;
      const nextRemoteUpdatedAt =
        typeof remoteUpdatedAt === "string" && remoteUpdatedAt
          ? remoteUpdatedAt
          : null;

      // [ARCH-INV-1] 显式指纹优先（例如合并式拉取要用“云端内容”作为基线本地侧）；
      // 否则以调用时刻的本地业务内容为准，这是“刚刚被同步出去的本地快照”语义。
      const hasExplicitFingerprint = Boolean(
        localBaseFingerprint || localProgressFingerprint
      );
      // 只给一侧指纹会让另一侧永远“变化”，产生永久待推送：缺的一侧现取补齐。
      const explicitFingerprintPair = hasExplicitFingerprint
        ? (() => {
            const localPair =
              getLocalSyncBusinessFingerprint() ||
              Object.freeze({ baseFingerprint: "", progressFingerprint: "" });
            return Object.freeze({
              baseFingerprint: String(
                localBaseFingerprint || localPair.baseFingerprint || ""
              ),
              progressFingerprint: String(
                localProgressFingerprint || localPair.progressFingerprint || ""
              ),
            });
          })()
        : null;
      const resolvedFingerprintPair =
        explicitFingerprintPair ||
        getLocalSyncBusinessFingerprint() ||
        Object.freeze({ baseFingerprint: "", progressFingerprint: "" });

      GM_setValue(SYNC_BASELINE_STATE_KEY, {
        contentHash: nextContentHash,
        localContentHash: nextLocalContentHash,
        remoteContentHash: nextRemoteContentHash,
        remoteUpdatedAt: nextRemoteUpdatedAt,
        localBaseFingerprint: resolvedFingerprintPair.baseFingerprint,
        localProgressFingerprint: resolvedFingerprintPair.progressFingerprint,
        // snapshot=真实快照对产出的指纹（可作引擎权威）；live=调用时现取（仅显示参考）
        fingerprintSource: explicitFingerprintPair ? "snapshot" : "live",
        // [ARCH-INV-1] 覆盖代数在**生产环境是必填**：缺省时不能用“此刻代数”冒充
        // “被同步内容的代数”（那正是 false-clean 的来源）。缺省时保守写 0（=脏）并报错；
        // 测试模式保留旧默认，避免与既有用例的“基线=当前内容”语义冲突。
        localContentGeneration: (() => {
          if (
            localContentGeneration === null ||
            localContentGeneration === undefined
          ) {
            // 测试模式保留旧默认（既有用例语义）；生产环境直接抛错，
            // 因为“缺省 = 写 0”会和“0 = 缺失”的域定义冲突，且无法表达语义。
            if (IS_S1P_TEST_MODE) {
              return getLocalContentGeneration();
            }
            throw new TypeError(
              "S1 Plus (Sync): 写同步基线时缺少覆盖内容代数（生产环境必须显式提供）。"
            );
          }
          const parsed = Number(localContentGeneration);
          return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
        })(),
        savedAt: Date.now(),
      });
      if (nextRemoteUpdatedAt) {
        setLastRemoteProbeInfo({
          lastSyncedRemoteUpdatedAt: nextRemoteUpdatedAt,
        });
        saveSyncDiagnostics({
          ...mergeSyncDiagnosticsContext(getSyncDiagnostics(), {
            baselineHash: shortHashForLog(nextContentHash),
            baselineLocalHash: shortHashForLog(nextLocalContentHash),
            baselineRemoteHash: shortHashForLog(nextRemoteContentHash),
            lastAppliedContentHash: shortHashForLog(nextContentHash),
          }),
          lastAppliedContentHash: shortHashForLog(nextContentHash),
          lastSyncedRemoteUpdatedAt: nextRemoteUpdatedAt,
        });
      }
    };

  const commitSyncedBaseline = ({
      syncBaseline = null,
      coveredContentGeneration = undefined,
      reason = "",
    } = {}) => {
      if (!isObjectRecord(syncBaseline)) {
        throw new TypeError(
          "S1 Plus (Sync): commitSyncedBaseline 需要基线对象。"
        );
      }
      if (
        coveredContentGeneration === null ||
        coveredContentGeneration === undefined
      ) {
        throw new TypeError(
          `S1 Plus (Sync): commitSyncedBaseline 缺少覆盖内容代数（reason=${
              normalizeSyncDiagnosticText(reason, 60) || "unknown"
            }）。`
        );
      }
      const parsedGeneration = Number(coveredContentGeneration);
      if (!Number.isFinite(parsedGeneration) || parsedGeneration < 1) {
        throw new TypeError(
          "S1 Plus (Sync): commitSyncedBaseline 的覆盖内容代数无效。"
        );
      }
      setSyncBaselineState({
        ...syncBaseline,
        localContentGeneration: Math.floor(parsedGeneration),
      });
      return getSyncBaselineState();
    };

  return Object.freeze({
    commitSyncedBaseline,
    // 仅测试模式暴露内部原语，供既有用例以“基线=当前内容”语义写入。
    ...(IS_S1P_TEST_MODE
      ? { setSyncBaselineStateForTest: setSyncBaselineState }
      : {}),
  });
})();
const commitSyncedBaseline = syncBaselineBoundary.commitSyncedBaseline;

// [ARCH-INV-1] 调度层唯一的“本地是否有内容待同步”判定。
// 与基线代数相等即干净；缺失基线/缺失代数一律保守判脏，
// 因为 false-dirty 只会多跑一次同步（随后算出 no_change 并 rebase），
// 而 false-clean 会真正丢推送。
const isLocalContentDirtySinceBaseline = () => {
  const baseline = getSyncBaselineState();
  const currentGeneration = getLocalContentGeneration();
  if (!baseline) {
    return Object.freeze({
      dirty: true,
      known: false,
      authority: "unknown",
      reason: "baseline_missing",
      currentGeneration,
      baselineGeneration: 0,
    });
  }
  // 注意 Number(null) === 0：必须先判断“缺失”，否则旧基线会被当成代数 0。
  const hasBaselineGeneration =
    baseline.localContentGeneration !== null &&
    baseline.localContentGeneration !== undefined;
  const rawBaselineGeneration = hasBaselineGeneration
    ? Number(baseline.localContentGeneration)
    : NaN;
  if (!Number.isFinite(rawBaselineGeneration)) {
    // 中间版本写过的基线：有业务指纹、没有代数。此时指纹本身就是内容权威，
    // 用它可以避免“显示判干净、调度保守判脏”的不一致（否则每次触发都多跑一次同步）。
    const fingerprintNeed =
      typeof deriveSyncNeed === "function" ? deriveSyncNeed() : null;
    if (fingerprintNeed && fingerprintNeed.available === true) {
      const dirtyByFingerprint = fingerprintNeed.push.needed === true;
      return Object.freeze({
        dirty: dirtyByFingerprint,
        known: true,
        authority: "fingerprint",
        reason: dirtyByFingerprint
          ? "fingerprint_local_content_changed"
          : "fingerprint_content_matches_baseline",
        currentGeneration,
        baselineGeneration: null,
      });
    }
    return Object.freeze({
      dirty: true,
      known: false,
      authority: "unknown",
      reason: "baseline_generation_missing",
      currentGeneration,
      baselineGeneration: null,
    });
  }
  // 解析层已把 <1 映射为 null，因此这里只会是 >= 1 的有限数。
  const baselineGeneration = Math.floor(rawBaselineGeneration);
  const dirty = currentGeneration !== baselineGeneration;
  return Object.freeze({
    dirty,
    known: true,
    authority: "generation",
    reason: dirty ? "local_content_changed_since_baseline" : "local_content_matches_baseline",
    currentGeneration,
    baselineGeneration,
  });
};

const getSyncDeltaSourceNames = (sources = {}) =>
  Object.keys(sanitizeRecordObject(sources))
    .map((source) => normalizePendingAutoSyncSource(source))
    .filter(Boolean)
    .sort();

const buildLocalSyncDeltaSourceContext = ({
  pendingRequest = undefined,
  backgroundDebounceState = undefined,
  dirtyProvenance = undefined,
} = {}) => {
  const pending =
    pendingRequest === undefined
      ? getPendingAutoSyncRequest()
      : normalizePendingAutoSyncRequest(pendingRequest);
  const debounceState =
    backgroundDebounceState === undefined
      ? getBackgroundSyncDebounceState()
      : normalizeBackgroundSyncDebounceState(backgroundDebounceState);
  const provenance =
    dirtyProvenance === undefined
      ? getLastLocalDirtyProvenance()
      : normalizeLocalDirtyProvenance(dirtyProvenance);
  const pendingSources = getSyncDeltaSourceNames(pending?.sources);
  const backgroundDebounceSources = getSyncDeltaSourceNames(
    debounceState?.sources
  );
  const dirtySource = normalizePendingAutoSyncSource(provenance?.source);
  const signalSources = [
    ...pendingSources,
    ...backgroundDebounceSources,
    dirtySource,
  ].filter(Boolean);
  const onlyReadProgressSignals =
    signalSources.length > 0 &&
    signalSources.every((source) => source === "read_progress");
  return {
    pending,
    debounceState,
    dirtyProvenance: provenance,
    pendingSources,
    backgroundDebounceSources,
    dirtySource,
    onlyReadProgressSignals,
    sharedDebounceCovered: isBackgroundSyncDebounceStateCoveringPendingRequest(
      debounceState,
      pending
    ),
  };
};

const classifyLocalSyncDelta = ({
  localDataObject = null,
  remoteDataObject = null,
  pendingRequest = undefined,
  backgroundDebounceState = undefined,
  dirtyProvenance = undefined,
} = {}) => {
  const sourceContext = buildLocalSyncDeltaSourceContext({
    pendingRequest,
    backgroundDebounceState,
    dirtyProvenance,
  });
  const localHash =
    typeof localDataObject?.contentHash === "string"
      ? localDataObject.contentHash
      : "";
  const remoteHash =
    typeof remoteDataObject?.contentHash === "string"
      ? remoteDataObject.contentHash
      : "";
  const localBaseHash =
    typeof localDataObject?.baseContentHash === "string"
      ? localDataObject.baseContentHash
      : "";
  const remoteBaseHash =
    typeof remoteDataObject?.baseContentHash === "string"
      ? remoteDataObject.baseContentHash
      : "";
  const baseHashesComparable = Boolean(localBaseHash && remoteBaseHash);
  const baseHashesEqual =
    baseHashesComparable && localBaseHash === remoteBaseHash;

  if (localHash && remoteHash && localHash === remoteHash) {
    return {
      kind: LOCAL_SYNC_DELTA_KIND_NO_CHANGE,
      reason: "hash_equal",
      strictReadProgressOnly: false,
      ...sourceContext,
    };
  }

  if (baseHashesEqual) {
    return {
      kind: LOCAL_SYNC_DELTA_KIND_READ_PROGRESS_ONLY,
      reason: "base_hash_equal_without_read_progress",
      strictReadProgressOnly: true,
      ...sourceContext,
    };
  }

  if (baseHashesComparable) {
    return {
      kind: LOCAL_SYNC_DELTA_KIND_CORE_CHANGED,
      reason: "base_hash_changed_without_read_progress",
      strictReadProgressOnly: false,
      ...sourceContext,
    };
  }

  if (sourceContext.onlyReadProgressSignals) {
    return {
      kind: LOCAL_SYNC_DELTA_KIND_UNKNOWN,
      reason: "read_progress_sources_only",
      strictReadProgressOnly: false,
      ...sourceContext,
    };
  }

  return {
    kind: LOCAL_SYNC_DELTA_KIND_UNKNOWN,
    reason: "missing_comparable_base_hash",
    strictReadProgressOnly: false,
    ...sourceContext,
  };
};

const getLocalSyncDeltaTraceDetails = (classification = null) => {
  if (!classification || typeof classification !== "object") {
    return {};
  }
  return {
    localChangeKind: classification.kind || LOCAL_SYNC_DELTA_KIND_UNKNOWN,
    localDeltaReason: classification.reason || "local_delta_unknown",
    pendingSources: classification.pendingSources?.join(",") || "",
    backgroundDebounceSources:
      classification.backgroundDebounceSources?.join(",") || "",
    sharedDebounceCovered: classification.sharedDebounceCovered === true,
  };
};

const decideSyncActionByVersion = ({
  localDataObject,
  remoteDataObject,
  remoteUpdatedAt = undefined,
  syncMode = AUTO_SYNC_MODE_BACKGROUND,
  forcePullOnStartup = false,
  localDeltaClassification = null,
}) => {
  const resolvedSyncMode =
    normalizeAutoSyncExecutionMode(syncMode) || AUTO_SYNC_MODE_BACKGROUND;
  const isStartupSync = resolvedSyncMode === AUTO_SYNC_MODE_STARTUP;
  const localNewerAction =
    resolvedSyncMode === AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP
      ? "skip_push_on_foreground_followup"
      : isStartupSync
        ? "skip_push_on_startup"
        : "push";
  const localDelta =
    localDeltaClassification && typeof localDeltaClassification === "object"
      ? localDeltaClassification
      : classifyLocalSyncDelta({ localDataObject, remoteDataObject });
  if (
    !localDataObject ||
    !remoteDataObject ||
    remoteDataObject.contentHash === localDataObject.contentHash
  ) {
    return { action: "no_change", reason: "hash_equal", localNewer: false };
  }

  const baselineState = getSyncBaselineState();
  if (baselineState) {
    const baselineLocalContentHash =
      baselineState.localContentHash || baselineState.contentHash;
    const baselineRemoteContentHash =
      baselineState.remoteContentHash || baselineState.contentHash;
    // [ARCH-INV-1] “本地是否有待推送变更”在引擎与显示之间共用同一份纯派生，
    // 避免 contentHash（含阅读进度时间戳/来源等易变字段）成为第二套权威。
    const localSyncNeed = deriveSyncNeed({ dataObject: localDataObject });
    const localChanged =
      localSyncNeed.available === true &&
      localSyncNeed.authoritative === true
        ? localSyncNeed.push.needed
        : localDataObject.contentHash !== baselineLocalContentHash;
    const remoteChangedByHash =
      typeof remoteDataObject.contentHash === "string" &&
        remoteDataObject.contentHash
        ? remoteDataObject.contentHash !== baselineRemoteContentHash
        : null;
    const hasComparableRemoteUpdatedAt =
      typeof remoteUpdatedAt === "string" &&
      remoteUpdatedAt &&
      typeof baselineState.remoteUpdatedAt === "string" &&
      baselineState.remoteUpdatedAt;
    const remoteChangedByUpdatedAt = hasComparableRemoteUpdatedAt
      ? remoteUpdatedAt !== baselineState.remoteUpdatedAt
      : false;

    if (remoteChangedByHash === true) {
      if (localChanged) {
        return {
          action: "conflict",
          reason: "both_changed_since_baseline",
          localNewer: false,
        };
      }
      if (isStartupSync && forcePullOnStartup) {
        return {
          action: "force_pull",
          reason: "startup_force_pull_with_remote_change",
          localNewer: false,
        };
      }
      return {
        action: "pull",
        reason: "remote_changed_since_baseline",
        localNewer: false,
      };
    }

    if (remoteChangedByHash === false) {
      if (localChanged) {
        if (
          isStartupSync &&
          localDelta.strictReadProgressOnly === true
        ) {
          return {
            action: "merge_read_progress",
            reason: "startup_read_progress_only_changed",
            localNewer: true,
            localChangeKind: localDelta.kind,
            localDeltaReason: localDelta.reason,
          };
        }
        return {
          action: localNewerAction,
          reason: remoteChangedByUpdatedAt
            ? "local_changed_with_remote_timestamp_drift"
            : "local_changed_since_baseline",
          localNewer: true,
        };
      }
      return {
        action: "no_change",
        reason: remoteChangedByUpdatedAt
          ? "hash_equal_with_remote_timestamp_drift"
          : "hash_equal_since_baseline",
        localNewer: false,
      };
    }

    // 哈希不可用时回退到 updated_at 比较（兼容极端旧数据/异常数据）。
    if (hasComparableRemoteUpdatedAt) {
      if (localChanged && remoteChangedByUpdatedAt) {
        return {
          action: "conflict",
          reason: "both_changed_since_baseline_by_updated_at",
          localNewer: false,
        };
      }
      if (!localChanged && remoteChangedByUpdatedAt) {
        if (isStartupSync && forcePullOnStartup) {
          return {
            action: "force_pull",
            reason: "startup_force_pull_with_remote_change",
            localNewer: false,
          };
        }
        return {
          action: "pull",
          reason: "remote_changed_since_baseline",
          localNewer: false,
        };
      }
      if (localChanged && !remoteChangedByUpdatedAt) {
        if (
          isStartupSync &&
          localDelta.strictReadProgressOnly === true
        ) {
          return {
            action: "merge_read_progress",
            reason: "startup_read_progress_only_changed",
            localNewer: true,
            localChangeKind: localDelta.kind,
            localDeltaReason: localDelta.reason,
          };
        }
        return {
          action: localNewerAction,
          reason: "local_changed_since_baseline",
          localNewer: true,
        };
      }
    }

    return {
      action: "conflict",
      reason: "baseline_indicates_no_change_but_hash_diff",
      localNewer: false,
    };
  }

  const localTs = Number(localDataObject.lastUpdated);
  const remoteTs = Number(remoteDataObject.lastUpdated);
  const hasComparableTimestamps =
    Number.isFinite(localTs) &&
    localTs > 0 &&
    Number.isFinite(remoteTs) &&
    remoteTs > 0;

  if (!hasComparableTimestamps) {
    if (isStartupSync && forcePullOnStartup) {
      return {
        action: "force_pull",
        reason: "startup_force_pull_without_comparable_timestamps",
        localNewer: false,
      };
    }
    return {
      action: "conflict",
      reason: "insufficient_version_ordering",
      localNewer: false,
    };
  }

  if (localTs === remoteTs) {
    return {
      action: "conflict",
      reason: "timestamps_match_hash_diff",
      localNewer: false,
    };
  }

  if (Math.abs(localTs - remoteTs) > SYNC_TIMESTAMP_SKEW_TOLERANCE_MS) {
    return {
      action: "conflict",
      reason: "clock_skew_suspected",
      localNewer: localTs > remoteTs,
    };
  }

  if (isStartupSync && forcePullOnStartup) {
    return {
      action: "force_pull",
      reason: "startup_force_pull",
      localNewer: false,
    };
  }

  if (remoteTs > localTs) {
    return {
      action: "pull",
      reason: "timestamp_remote_newer",
      localNewer: false,
    };
  }

  return {
    action: localNewerAction,
    reason: "timestamp_local_newer",
    localNewer: true,
  };
};

const getSyncLockModeProfile = (mode) => {
  switch (mode) {
    case SYNC_LOCK_MODE_MANUAL:
      return {
        lockKey: MANUAL_SYNC_LOCK_KEY,
        displayName: "手动同步",
        ttlMs: MANUAL_SYNC_LOCK_TTL_MS,
        heartbeatMs: MANUAL_SYNC_LOCK_HEARTBEAT_MS,
        getHeartbeatTimer: () => manualSyncLockHeartbeatTimer,
        setHeartbeatTimer: (timer) => {
          manualSyncLockHeartbeatTimer = timer;
        },
        getHeartbeatAuthorityToken: () =>
          syncLockHeartbeatAuthorityTokens.get(mode) || "",
        setHeartbeatAuthorityToken: (token) => {
          if (token) {
            syncLockHeartbeatAuthorityTokens.set(mode, token);
          } else {
            syncLockHeartbeatAuthorityTokens.delete(mode);
          }
        },
      };
    case SYNC_LOCK_MODE_BACKGROUND:
      return {
        lockKey: BACKGROUND_SYNC_LOCK_KEY,
        displayName: "后台同步",
        ttlMs: BACKGROUND_SYNC_LOCK_TTL_MS,
        heartbeatMs: BACKGROUND_SYNC_LOCK_HEARTBEAT_MS,
        getHeartbeatTimer: () => backgroundSyncLockHeartbeatTimer,
        setHeartbeatTimer: (timer) => {
          backgroundSyncLockHeartbeatTimer = timer;
        },
        getHeartbeatAuthorityToken: () =>
          syncLockHeartbeatAuthorityTokens.get(mode) || "",
        setHeartbeatAuthorityToken: (token) => {
          if (token) {
            syncLockHeartbeatAuthorityTokens.set(mode, token);
          } else {
            syncLockHeartbeatAuthorityTokens.delete(mode);
          }
        },
      };
    case SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP:
      return {
        lockKey: FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY,
        displayName: "前台补同步",
        ttlMs: FOREGROUND_FOLLOWUP_SYNC_LOCK_TTL_MS,
        heartbeatMs: FOREGROUND_FOLLOWUP_SYNC_LOCK_HEARTBEAT_MS,
        getHeartbeatTimer: () => foregroundFollowUpSyncLockHeartbeatTimer,
        setHeartbeatTimer: (timer) => {
          foregroundFollowUpSyncLockHeartbeatTimer = timer;
        },
        getHeartbeatAuthorityToken: () =>
          syncLockHeartbeatAuthorityTokens.get(mode) || "",
        setHeartbeatAuthorityToken: (token) => {
          if (token) {
            syncLockHeartbeatAuthorityTokens.set(mode, token);
          } else {
            syncLockHeartbeatAuthorityTokens.delete(mode);
          }
        },
      };
    case SYNC_LOCK_MODE_STARTUP:
      return {
        lockKey: STARTUP_SYNC_LOCK_KEY,
        displayName: "启动同步",
        ttlMs: STARTUP_SYNC_LOCK_TTL_MS,
        heartbeatMs: STARTUP_SYNC_LOCK_HEARTBEAT_MS,
        getHeartbeatTimer: () => startupSyncLockHeartbeatTimer,
        setHeartbeatTimer: (timer) => {
          startupSyncLockHeartbeatTimer = timer;
        },
        getHeartbeatAuthorityToken: () =>
          syncLockHeartbeatAuthorityTokens.get(mode) || "",
        setHeartbeatAuthorityToken: (token) => {
          if (token) {
            syncLockHeartbeatAuthorityTokens.set(mode, token);
          } else {
            syncLockHeartbeatAuthorityTokens.delete(mode);
          }
        },
      };
    default:
      return null;
  }
};

const getModeSyncLockValue = (mode) => {
  const profile = getSyncLockModeProfile(mode);
  if (!profile) {
    return null;
  }
  const lock = GM_getValue(profile.lockKey, null);
  if (
    lock &&
    typeof lock === "object" &&
    lock.owner &&
    typeof lock.timestamp === "number"
  ) {
    return lock;
  }
  return null;
};
const getManualSyncLockValue = () =>
  getModeSyncLockValue(SYNC_LOCK_MODE_MANUAL);
const getBackgroundSyncLockValue = () =>
  getModeSyncLockValue(SYNC_LOCK_MODE_BACKGROUND);
const getForegroundFollowUpSyncLockValue = () =>
  getModeSyncLockValue(SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP);
const getStartupSyncLockValue = () =>
  getModeSyncLockValue(SYNC_LOCK_MODE_STARTUP);

const getGlobalSyncLockValue = () => {
  const lock = GM_getValue(GLOBAL_SYNC_LOCK_KEY, null);
  const ttlMs = Number(lock?.ttlMs);
  if (
    lock &&
    typeof lock === "object" &&
    lock.owner &&
    typeof lock.timestamp === "number" &&
    typeof lock.mode === "string" &&
    Number.isFinite(ttlMs) &&
    ttlMs > 0
  ) {
    return {
      owner: lock.owner,
      timestamp: lock.timestamp,
      mode: lock.mode,
      ttlMs,
      retainUntil: Number(lock.retainUntil) || 0,
      token: normalizeSyncDiagnosticText(lock.token, 160),
      operationId: normalizeSyncDiagnosticText(lock.operationId, 160),
      acquiredAt: Number(lock.acquiredAt) || 0,
      stage: normalizeSyncDiagnosticText(lock.stage, 120),
      contextId: normalizeSyncDiagnosticText(lock.contextId, 160),
    };
  }
  return null;
};

// 锁的自然失效时间由「最近一次续租 + 模式 TTL」决定；离场的持有者会写入
// retainUntil 把上限压缩到在途请求窗口，所有有效性判断都必须尊重它。
const getSyncLockEffectiveExpiresAt = (lock, ttlMs) => {
  const baseExpiresAt = (Number(lock?.timestamp) || 0) + (Number(ttlMs) || 0);
  const retainUntil = Number(lock?.retainUntil) || 0;
  return retainUntil > 0
    ? Math.min(baseExpiresAt, retainUntil)
    : baseExpiresAt;
};

const isModeSyncLockValid = (lock, ttlMs, now = Date.now()) =>
  Boolean(lock && now < getSyncLockEffectiveExpiresAt(lock, ttlMs));

const isGlobalSyncLockValid = (lock, now = Date.now()) =>
  Boolean(lock && now < getSyncLockEffectiveExpiresAt(lock, lock.ttlMs));

const hasActiveOtherModeSyncLock = (currentMode, now = Date.now()) => {
  return [
    SYNC_LOCK_MODE_MANUAL,
    SYNC_LOCK_MODE_BACKGROUND,
    SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP,
    SYNC_LOCK_MODE_STARTUP,
  ].some((mode) => {
    const profile = getSyncLockModeProfile(mode);
    return Boolean(
      mode !== currentMode &&
        profile &&
        isModeSyncLockValid(getModeSyncLockValue(mode), profile.ttlMs, now)
    );
  });
};

const hasAnyActiveSyncLock = (now = Date.now()) => {
  if (hasActiveOtherModeSyncLock("", now)) {
    return true;
  }
  return isGlobalSyncLockValid(getGlobalSyncLockValue(), now);
};

const s1pReadSyncLockEvidence = (now = Date.now()) => {
  const modes = [SYNC_LOCK_MODE_MANUAL, SYNC_LOCK_MODE_BACKGROUND, SYNC_LOCK_MODE_STARTUP, SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP];
  const rows = modes.map((mode) => {
    const profile = getSyncLockModeProfile(mode);
    return { key: profile.lockKey, lock: getModeSyncLockValue(mode), ttlMs: profile.ttlMs, mode };
  });
  const globalLock = getGlobalSyncLockValue();
  rows.push({ key: GLOBAL_SYNC_LOCK_KEY, lock: globalLock, ttlMs: globalLock?.ttlMs, mode: globalLock?.mode });
  return rows.filter(({ lock }) => lock).map(({ key, lock, ttlMs, mode }) => ({
    key, mode, owner: lock.owner, executionId: lock.token || "legacy_without_execution_id",
    operationId: lock.operationId || "", contextId: lock.contextId || "",
    acquiredAt: lock.acquiredAt || null, renewedAt: lock.timestamp,
    expiresAt: getSyncLockEffectiveExpiresAt(lock, ttlMs),
    remainingMs: Math.max(0, getSyncLockEffectiveExpiresAt(lock, ttlMs) - now),
    retainUntil: Number(lock.retainUntil) || null,
    heldMs: lock.acquiredAt ? Math.max(0, now - lock.acquiredAt) : null,
    stage: lock.stage || "unknown", active: isModeSyncLockValid(lock, ttlMs, now),
  }));
};

const S1P_LOCK_RECEIPT_PREFIX = "s1p_sync_lock_receipt:";
const s1pReadSharedLockReceipts = () => {
  const cutoff = Date.now() - 7 * 86400000;
  const receipts = [];
  const identities = new Set();
  const append = (receipt) => {
    const normalized = s1pNormalizeSharedLockReceiptRecord(receipt);
    if (!normalized || Number(normalized.at) < cutoff) return;
    const identity = s1pGetSharedLockReceiptIdentity(normalized);
    if (identity && identities.has(identity)) return;
    if (identity) identities.add(identity);
    receipts.push(normalized);
  };
  try {
    const legacy = GM_getValue("s1p_sync_lock_history", []);
    if (Array.isArray(legacy)) legacy.slice(-80).forEach(append);
  } catch (_) {
    getS1pLogLoss().collectionFailures += 1;
  }
  if (typeof GM_listValues === "function") {
    let keys = [];
    try {
      keys = GM_listValues()
        .filter((key) => typeof key === "string" && key.startsWith(S1P_LOCK_RECEIPT_PREFIX))
        .sort();
    } catch (_) {
      getS1pLogLoss().collectionFailures += 1;
    }
    for (const key of keys.slice(-256)) {
      try {
        append(GM_getValue(key, null));
      } catch (_) {
        getS1pLogLoss().collectionFailures += 1;
      }
    }
  }
  return receipts.sort((a, b) => Number(a.at) - Number(b.at)).slice(-256);
};

const s1pWriteSharedLockReceipt = (receipt) => {
  const normalized = s1pNormalizeSharedLockReceiptRecord(receipt);
  if (!normalized) return false;
  try {
    if (typeof GM_listValues !== "function") {
      const history = GM_getValue("s1p_sync_lock_history", []);
      GM_setValue("s1p_sync_lock_history", [
        ...(Array.isArray(history) ? history.slice(-79) : []),
        normalized,
      ]);
      return true;
    }
    // Each immutable event has its own key: concurrent writers never replace one another.
    const key = `${S1P_LOCK_RECEIPT_PREFIX}${Date.now()}:${s1pNewDiagnosticOperation("receipt")}`;
    GM_setValue(key, normalized);
    let keys = [];
    try {
      keys = GM_listValues()
        .filter((item) => typeof item === "string" && item.startsWith(S1P_LOCK_RECEIPT_PREFIX))
        .sort();
    } catch (_) {
      getS1pLogLoss().collectionFailures += 1;
      return true;
    }
    const cutoff = Date.now() - 7 * 86400000;
    keys.forEach((item, index) => {
      const timestamp = Number(item.slice(S1P_LOCK_RECEIPT_PREFIX.length).split(":")[0]);
      if (index < keys.length - 256 || !Number.isFinite(timestamp) || timestamp < cutoff) {
        try {
          GM_deleteValue(item);
        } catch (_) {
          getS1pLogLoss().collectionFailures += 1;
        }
      }
    });
    return true;
  } catch (_) {
    getS1pLogLoss().persistenceFailures += 1;
    return false;
  }
};

const s1pRecordLockEvidence = (event, evidence, options = {}) => {
  try {
    const recorded = s1pRecordDiagnosticEvent(event, {
      module: "sync.lock", operationId: evidence.operationId || "", ...options,
      details: { ...evidence, ...(options.details || {}) },
    });
    // Small, best-effort cross-tab receipts, never used for sync decisions.
    if (options.receipt && !recorded?.repeated) {
      const receipt = s1pSanitizeLogValue({ event, at: Date.now(), ...evidence,
        reason: options.reason || "", details: options.details || {} });
      s1pWriteSharedLockReceipt(receipt);
    }
  } catch (_) { getS1pLogLoss().collectionFailures += 1; }
};

const s1pObserveSyncLocks = (now = Date.now()) => {
  try {
    const rows = s1pReadSyncLockEvidence(now);
    for (const row of rows) {
      const previous = s1pObservedLocks.get(row.key);
      const changed = !previous || previous.executionId !== row.executionId || previous.owner !== row.owner;
      if (!row.active && (changed || previous.active)) {
        const relatedOperation = [...s1pSyncOperations.values()].find((operation) =>
          operation?.active && operation.executionId === row.executionId
        );
        if (relatedOperation) {
          relatedOperation.lastOutcome = "expired_observed";
          relatedOperation.expiredObservedAt = now;
        }
        s1pRecordLockEvidence("lock.expired_observed", row, { message: "观察到同步锁 TTL 已过期", reason: "ttl_elapsed", receipt: true });
      } else if (row.active && changed) {
        s1pRecordLockEvidence("lock.owner_observed", row, { message: "观察到同步锁持有者", reason: "owner_changed" });
      } else if (row.active && previous.renewedAt !== row.renewedAt && now - (previous.reportedAt || 0) >= 30000) {
        s1pRecordLockEvidence("lock.renewal_observed", row, { message: "观察到持有者仍在续租", reason: "lease_renewed" });
      } else {
        s1pObservedLocks.set(row.key, { ...row, reportedAt: previous?.reportedAt || now });
        continue;
      }
      s1pObservedLocks.set(row.key, { ...row, reportedAt: now });
    }
    for (const [key, previous] of s1pObservedLocks) {
      if (!rows.some((row) => row.key === key)) {
        s1pRecordLockEvidence("lock.removal_observed", previous, {
          message: "观察到锁记录被移除；是否正常释放以持有者回执为准", reason: "record_removed" });
        s1pObservedLocks.delete(key);
      }
    }
  } catch (_) { getS1pLogLoss().collectionFailures += 1; }
};

const s1pSyncDiagnosticMetadata = (mode) => {
  const operation = s1pSyncOperations.get(mode);
  return operation ? { operationId: operation.operationId, acquiredAt: operation.acquiredAt,
    stage: operation.stage, contextId: s1pLogContext().contextId || "" } : {};
};

const s1pSetSyncDiagnosticStage = (operation, stage) => {
  if (!operation?.active) return;
  if (operation.stage !== stage) operation.stageChangedAt = Date.now();
  operation.stage = stage;
};

const s1pRejectSyncLock = (mode, reason) => {
  try {
    s1pObserveSyncLocks();
    const locks = s1pReadSyncLockEvidence();
    const refusal = { reason, locks, at: Date.now() };
    s1pLockRefusals.set(mode, refusal);
    s1pRecordDiagnosticEvent("lock.acquire_refused", { module: "sync.lock", status: "blocked", reason,
      message: reason === "manual_priority_pending" ? "自动同步未执行：本页面有优先手动请求" : "同步未执行：未取得执行锁",
      repeatKey: `${mode}:${reason}:${locks.filter((lock) => lock.active).map((lock) => lock.executionId).join(",")}`,
      details: { requestedMode: mode, locks, localManualPriority: manualSyncPriorityGateEvaluator() } });
  } catch (_) { getS1pLogLoss().collectionFailures += 1; }
  return false;
};

const getActiveSyncLockSnapshot = (now = Date.now()) => {
  s1pObserveSyncLocks(now);
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  const globalLock = getGlobalSyncLockValue();
  if (isGlobalSyncLockValid(globalLock, normalizedNow)) {
    const globalExpiresAt = getSyncLockEffectiveExpiresAt(
      globalLock,
      globalLock.ttlMs
    );
    return {
      mode: globalLock.mode,
      owner: globalLock.owner,
      timestamp: globalLock.timestamp,
      ttlMs: globalLock.ttlMs,
      retainUntil: globalLock.retainUntil || 0,
      expiresAt: globalExpiresAt,
      remainingMs: Math.max(0, globalExpiresAt - normalizedNow),
      source: "global",
      operationId: globalLock.operationId || "",
      executionId: globalLock.token || "",
      acquiredAt: globalLock.acquiredAt || 0,
      stage: globalLock.stage || "unknown",
    };
  }

  const activeModeLock = [
    SYNC_LOCK_MODE_MANUAL,
    SYNC_LOCK_MODE_BACKGROUND,
    SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP,
    SYNC_LOCK_MODE_STARTUP,
  ]
    .map((mode) => {
      const profile = getSyncLockModeProfile(mode);
      const lock = getModeSyncLockValue(mode);
      if (!profile || !isModeSyncLockValid(lock, profile.ttlMs, normalizedNow)) {
        return null;
      }
      const modeExpiresAt = getSyncLockEffectiveExpiresAt(lock, profile.ttlMs);
      return {
        mode,
        owner: lock.owner,
        timestamp: lock.timestamp,
        ttlMs: profile.ttlMs,
        retainUntil: Number(lock.retainUntil) || 0,
        expiresAt: modeExpiresAt,
        remainingMs: Math.max(0, modeExpiresAt - normalizedNow),
        source: "mode",
        operationId: lock.operationId || "",
        executionId: lock.token || "",
        acquiredAt: lock.acquiredAt || 0,
        stage: lock.stage || "unknown",
      };
    })
    .filter(Boolean)
    .sort((left, right) => right.expiresAt - left.expiresAt)[0];

  return activeModeLock || null;
};

const setGlobalSyncLock = (mode, timestamp, ttlMs, token = "") => {
  invalidateAutoSyncIndicatorDisplayPhaseCache();
  GM_setValue(GLOBAL_SYNC_LOCK_KEY, {
    owner: BACKGROUND_SYNC_OWNER_ID,
    mode,
    timestamp,
    ttlMs,
    ...s1pSyncDiagnosticMetadata(mode),
    ...(token ? { token } : {}),
  });
};

const refreshGlobalSyncLock = (mode, ttlMs, expectedToken = "") => {
  const currentLock = getGlobalSyncLockValue();
  if (
    !currentLock ||
    currentLock.owner !== BACKGROUND_SYNC_OWNER_ID ||
    currentLock.mode !== mode ||
    (expectedToken && currentLock.token !== expectedToken)
  ) {
    return false;
  }
  setGlobalSyncLock(mode, Date.now(), ttlMs, currentLock.token);
  return true;
};

const releaseGlobalSyncLock = (mode, expectedToken = "") => {
  const currentLock = getGlobalSyncLockValue();
  if (
    currentLock &&
    currentLock.owner === BACKGROUND_SYNC_OWNER_ID &&
    currentLock.mode === mode &&
    (!expectedToken || currentLock.token === expectedToken)
  ) {
    invalidateAutoSyncIndicatorDisplayPhaseCache();
    GM_deleteValue(GLOBAL_SYNC_LOCK_KEY);
  }
};

const getSyncExecutionAuthorityToken = (mode, expectedToken = "") =>
  expectedToken || syncLockExecutionAuthorityTokens.get(mode) || "";

const verifySyncLockOwnership = async (verifyFn) => {
  await sleep(SYNC_LOCK_VERIFY_DELAY_MS);
  return Boolean(typeof verifyFn === "function" && verifyFn());
};

const acquireRemoteProbeLock = async ({
  owner = BACKGROUND_SYNC_OWNER_ID,
  reason = "",
} = {}) => {
  if (s1pIsSyncPageLifecycleUnloading()) {
    return false;
  }
  const now = Date.now();
  const lifecycleGeneration = s1pSyncPageLifecycleGeneration;
  const currentLock = getRemoteProbeLockValue();
  if (isRemoteProbeLockValid(currentLock, now) && currentLock.owner !== owner) {
    return false;
  }

  const nextLock = setRemoteProbeLockValue({
    owner,
    timestamp: now,
    reason,
  });
  if (!nextLock) {
    return false;
  }

  const acquired = await verifySyncLockOwnership(() => {
    if (
      s1pIsSyncPageLifecycleUnloading() ||
      s1pSyncPageLifecycleGeneration !== lifecycleGeneration
    ) {
      return false;
    }
    const verifiedLock = getRemoteProbeLockValue();
    return (
      verifiedLock &&
      verifiedLock.owner === nextLock.owner &&
      verifiedLock.timestamp === nextLock.timestamp
    );
  });
  if (!acquired) {
    releaseRemoteProbeLockValue(owner, nextLock.timestamp);
  }
  return acquired;
};

const getSyncLockStateByMode = (mode) => {
  const profile = getSyncLockModeProfile(mode);
  return profile
    ? {
      getModeLock: () => getModeSyncLockValue(mode),
      ttlMs: profile.ttlMs,
    }
    : null;
};

const isSyncLockOwned = (
  mode,
  now = Date.now(),
  expectedToken = ""
) => {
  const state = getSyncLockStateByMode(mode);
  if (!state) {
    return false;
  }

  const modeLock = state.getModeLock();
  if (
    !modeLock ||
    modeLock.owner !== BACKGROUND_SYNC_OWNER_ID ||
    (expectedToken && modeLock.token !== expectedToken) ||
    !isModeSyncLockValid(modeLock, state.ttlMs, now)
  ) {
    return false;
  }

  const globalLock = getGlobalSyncLockValue();
  return Boolean(
    globalLock &&
    globalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
    globalLock.mode === mode &&
    (!expectedToken || globalLock.token === expectedToken) &&
    isGlobalSyncLockValid(globalLock, now)
  );
};

const getSyncLockModeDisplayName = (mode) =>
  getSyncLockModeProfile(mode)?.displayName || "同步";

const createSyncLockLostError = (mode, stage = "unknown") => {
  const error = new Error(
    `${getSyncLockModeDisplayName(mode)}锁已失效，任务已中止（阶段: ${stage}）。`
  );
  error.code = SYNC_LOCK_LOST_CODE;
  error.syncLockMode = mode;
  error.syncLockStage = stage;
  return error;
};

const assertSyncLockOwned = (
  mode,
  stage = "unknown",
  expectedToken = ""
) => {
  if (!mode) {
    return;
  }
  if (!isSyncLockOwned(mode, Date.now(), expectedToken)) {
    throw createSyncLockLostError(mode, stage);
  }
};

const acquireModeSyncLock = async (mode, options = {}) => {
  const profile = getSyncLockModeProfile(mode);
  if (!profile) {
    return s1pRejectSyncLock(mode, "unknown_lock_mode");
  }
  if (s1pIsSyncPageLifecycleUnloading()) {
    s1pRejectSyncLock(mode, "page_unloading");
    return options.returnAuthority === true ? null : false;
  }
  const shouldPreemptActiveSync =
    mode === SYNC_LOCK_MODE_MANUAL && options?.preemptActiveSync === true;
  const preemptScope =
    options?.preemptScope === SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY
      ? SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY
      : SYNC_PREEMPT_SCOPE_ALL;
  if (
    mode !== SYNC_LOCK_MODE_MANUAL &&
    manualSyncPriorityGateEvaluator()
  ) {
    return s1pRejectSyncLock(mode, "manual_priority_pending");
  }
  const isExecutionExcluded = (now = Date.now()) => {
    const currentLock = getModeSyncLockValue(mode);
    const lockIsValid = isModeSyncLockValid(currentLock, profile.ttlMs, now);
    const globalLock = getGlobalSyncLockValue();
    const globalLockIsValid = isGlobalSyncLockValid(globalLock, now);
    return Boolean(
      lockIsValid ||
      hasActiveOtherModeSyncLock(mode, now) ||
      (globalLockIsValid &&
          (globalLock.owner !== BACKGROUND_SYNC_OWNER_ID ||
            globalLock.mode !== mode))
    );
  };

  if (isExecutionExcluded()) {
    return s1pRejectSyncLock(mode, "active_execution_lock");
  }
  if (shouldPreemptActiveSync) {
    preemptActiveSyncForManualOverride(
      options.operation || "manual_override",
      { preemptScope }
    );
    if (isExecutionExcluded()) {
      return s1pRejectSyncLock(mode, "active_execution_after_preempt_check");
    }
  }

  const now = Date.now();
  const lockToken = `${BACKGROUND_SYNC_OWNER_ID}:${mode}:${now}:${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  const lifecycleGeneration = s1pSyncPageLifecycleGeneration;

  s1pObserveSyncLocks(now);
  const operation = { operationId: options.operationId || s1pNewDiagnosticOperation("sync"),
    mode,
    executionId: lockToken, acquiredAt: now, stage: "acquiring", stageChangedAt: now,
    lifecycleGeneration, transactionStarted: false, active: true, renewals: 0, lastReportedAt: now };
  s1pSyncOperations.set(mode, operation);

  s1pRecordLockEvidence("lock.acquisition_started", {
    ...operation,
    mode,
    owner: BACKGROUND_SYNC_OWNER_ID,
    ttlMs: profile.ttlMs,
  }, {
    message: "开始取得同步锁，正在等待归属校验",
    status: "running",
    reason: "awaiting_ownership_verification",
    receipt: true,
  });

  try {
    GM_setValue(profile.lockKey, {
      owner: BACKGROUND_SYNC_OWNER_ID,
      timestamp: now,
      token: lockToken,
      ...s1pSyncDiagnosticMetadata(mode),
    });
    setGlobalSyncLock(mode, now, profile.ttlMs, lockToken);
  } catch (error) {
    try {
      const modeLockAfterFailure = getModeSyncLockValue(mode);
      if (
        modeLockAfterFailure?.owner === BACKGROUND_SYNC_OWNER_ID &&
        modeLockAfterFailure.token === lockToken
      ) {
        GM_deleteValue(profile.lockKey);
      }
    } catch (_) {
      getS1pLogLoss().collectionFailures += 1;
    }
    try {
      releaseGlobalSyncLock(mode, lockToken);
    } catch (_) {
      getS1pLogLoss().collectionFailures += 1;
    }
    operation.active = false;
    operation.lastOutcome = "failure";
    operation.terminalEvent = "lock.acquisition_failed";
    operation.terminalStatus = "failure";
    operation.terminalReason = "lock_storage_write_failed";
    operation.failedAt = Date.now();
    s1pRecordLockEvidence("lock.acquisition_failed", {
      ...operation,
      mode,
      owner: BACKGROUND_SYNC_OWNER_ID,
      ttlMs: profile.ttlMs,
    }, {
      message: "写入同步锁失败，已清理可能留下的临时记录",
      level: "error",
      status: "failure",
      reason: "lock_storage_write_failed",
      receipt: true,
      details: { error },
    });
    throw error;
  }

  const acquired = await verifySyncLockOwnership(() => {
    if (
      s1pIsSyncPageLifecycleUnloading() ||
      s1pSyncPageLifecycleGeneration !== lifecycleGeneration
    ) {
      return false;
    }
    const verifiedModeLock = getModeSyncLockValue(mode);
    const verifiedGlobalLock = getGlobalSyncLockValue();
    return (
      verifiedModeLock &&
      verifiedModeLock.owner === BACKGROUND_SYNC_OWNER_ID &&
      verifiedModeLock.token === lockToken &&
      verifiedGlobalLock &&
      verifiedGlobalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
      verifiedGlobalLock.mode === mode &&
      verifiedGlobalLock.token === lockToken
    );
  });
  const lifecycleAborted =
    s1pIsSyncPageLifecycleUnloading() ||
    s1pSyncPageLifecycleGeneration !== lifecycleGeneration;
  if (!acquired) {
    const failureReason = lifecycleAborted
      ? "lifecycle_unload_before_lock_verified"
      : "ownership_verification_failed";
    if (!lifecycleAborted) {
      s1pRejectSyncLock(mode, failureReason);
    }
    if (operation.active) {
      if (lifecycleAborted) {
        operation.lastOutcome = "canceled";
        operation.cancellationReason = failureReason;
        operation.canceledAt = Date.now();
        s1pRecordLockEvidence("lock.acquisition_canceled", {
          ...operation,
          mode,
          owner: BACKGROUND_SYNC_OWNER_ID,
          ttlMs: profile.ttlMs,
        }, {
          message: "锁归属校验期间页面离开，已取消临时锁获取",
          status: "skipped",
          reason: failureReason,
          receipt: true,
        });
      }
      releaseModeSyncLock(mode, lockToken, failureReason);
    }
  } else {
    s1pLockRefusals.delete(mode);
    s1pSetSyncDiagnosticStage(operation, "transaction_start");
    syncLockExecutionAuthorityTokens.set(mode, lockToken);
    try {
      const verifiedModeLock = getModeSyncLockValue(mode);
      if (
        verifiedModeLock &&
        verifiedModeLock.owner === BACKGROUND_SYNC_OWNER_ID &&
        verifiedModeLock.token === lockToken
      ) {
        GM_setValue(profile.lockKey, {
          ...verifiedModeLock,
          ...s1pSyncDiagnosticMetadata(mode),
          token: lockToken,
        });
      }
      const verifiedGlobalLock = getGlobalSyncLockValue();
      if (
        verifiedGlobalLock &&
        verifiedGlobalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
        verifiedGlobalLock.mode === mode &&
        verifiedGlobalLock.token === lockToken
      ) {
        GM_setValue(GLOBAL_SYNC_LOCK_KEY, {
          ...verifiedGlobalLock,
          ...s1pSyncDiagnosticMetadata(mode),
          token: lockToken,
        });
      }
    } catch (error) {
      releaseModeSyncLock(mode, lockToken, "lock_stage_persist_failed");
      operation.lastOutcome = "failure";
      operation.terminalEvent = "lock.acquisition_failed";
      operation.terminalStatus = "failure";
      operation.terminalReason = "lock_stage_persist_failed";
      operation.failedAt = Date.now();
      s1pRecordLockEvidence("lock.acquisition_failed", {
        ...operation,
        mode,
        owner: BACKGROUND_SYNC_OWNER_ID,
        ttlMs: profile.ttlMs,
      }, {
        message: "写入同步锁阶段失败，已清理执行锁",
        level: "error",
        status: "failure",
        reason: "lock_stage_persist_failed",
        receipt: true,
        details: { error },
      });
      throw error;
    }
    s1pRecordLockEvidence("lock.acquired", { ...operation, mode, owner: BACKGROUND_SYNC_OWNER_ID, ttlMs: profile.ttlMs },
      { message: "已取得模式锁和全局锁", status: "running", receipt: true });
  }
  return options.returnAuthority === true
    ? acquired
      ? Object.freeze({
          mode,
          ownerId: BACKGROUND_SYNC_OWNER_ID,
          token: lockToken,
          timestamp: now,
          ttlMs: profile.ttlMs,
        })
      : null
    : acquired;
};

const refreshModeSyncLock = (mode, expectedToken = "") => {
  const profile = getSyncLockModeProfile(mode);
  if (!profile) {
    return false;
  }
  syncLockRenewalFailureReasons.delete(mode);
  try {
    const authorityToken = getSyncExecutionAuthorityToken(mode, expectedToken);
    const currentLock = getModeSyncLockValue(mode);
    if (
      !currentLock ||
      currentLock.owner !== BACKGROUND_SYNC_OWNER_ID ||
      (authorityToken && currentLock.token !== authorityToken)
    ) {
      return false;
    }
    if (!refreshGlobalSyncLock(mode, profile.ttlMs, authorityToken)) {
      return false;
    }
    const renewedAt = Date.now();
    // 续租即证明持有者仍然存活：必须清除离场时写入的保留窗口上限，
    // 否则从 bfcache/会话历史恢复的页面会被当成已过期而被其它页面接管。
    const { retainUntil: _departedRetainUntil, ...liveLockRecord } = currentLock;
    GM_setValue(profile.lockKey, {
      ...liveLockRecord,
      owner: BACKGROUND_SYNC_OWNER_ID,
      timestamp: renewedAt,
      ...s1pSyncDiagnosticMetadata(mode),
      ...(currentLock.token ? { token: currentLock.token } : {}),
    });
    const operation = s1pSyncOperations.get(mode);
    if (operation) {
      operation.renewals += 1;
      if (renewedAt - operation.lastReportedAt >= 30000) {
        operation.lastReportedAt = renewedAt;
        s1pRecordLockEvidence("lock.renewed", { ...operation, mode, owner: BACKGROUND_SYNC_OWNER_ID,
          heldMs: renewedAt - operation.acquiredAt, stageForMs: renewedAt - (operation.stageChangedAt || operation.acquiredAt), expiresAt: renewedAt + profile.ttlMs },
          { message: "同步仍在执行，锁已续租", receipt: true });
      }
    }
    return true;
  } catch (error) {
    const reason = "lock_storage_write_failed";
    syncLockRenewalFailureReasons.set(mode, { reason, error });
    const operation = s1pSyncOperations.get(mode);
    s1pRecordLockEvidence("lock.renewal_failed", {
      ...operation,
      mode,
      owner: BACKGROUND_SYNC_OWNER_ID,
      stage: operation?.stage || "unknown",
    }, {
      message: "续租同步锁时存储读写失败",
      level: "error",
      status: "failure",
      reason,
      receipt: true,
      details: { error },
    });
    return false;
  }
};

const releaseModeSyncLock = (mode, expectedToken = "", reason = "execution_settled") => {
  const profile = getSyncLockModeProfile(mode);
  if (!profile) {
    return;
  }
  const authorityToken = getSyncExecutionAuthorityToken(mode, expectedToken);
  let currentLock = null;
  let currentGlobalLock = null;
  let lockReadFailed = false;
  try {
    currentLock = getModeSyncLockValue(mode);
  } catch (_) {
    lockReadFailed = true;
  }
  try {
    currentGlobalLock = getGlobalSyncLockValue();
  } catch (_) {
    lockReadFailed = true;
  }
  const releaseTimestamp = Date.now();
  const operation = s1pSyncOperations.get(mode);
  const modeOwnershipMatches = Boolean(
    !lockReadFailed &&
      currentLock &&
      currentLock.owner === BACKGROUND_SYNC_OWNER_ID &&
      (!authorityToken || currentLock.token === authorityToken)
  );
  const globalOwnershipMatches = Boolean(
    !lockReadFailed &&
      currentGlobalLock &&
      currentGlobalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
      currentGlobalLock.mode === mode &&
      (!authorityToken || currentGlobalLock.token === authorityToken)
  );
  const modeLockValid = modeOwnershipMatches &&
    isModeSyncLockValid(currentLock, profile.ttlMs, releaseTimestamp);
  const globalLockValid = globalOwnershipMatches &&
    isGlobalSyncLockValid(currentGlobalLock, releaseTimestamp);
  const owned = modeLockValid && globalLockValid;
  const expiredOwnerRecord = modeOwnershipMatches && globalOwnershipMatches && !owned;
  let modeReleaseFailed = false;
  let globalReleaseFailed = false;
  if (!lockReadFailed && modeOwnershipMatches) {
    try {
      GM_deleteValue(profile.lockKey);
    } catch (_) {
      modeReleaseFailed = true;
    }
  }
  if (!lockReadFailed) {
    try {
      releaseGlobalSyncLock(mode, authorityToken);
    } catch (_) {
      globalReleaseFailed = true;
    }
  }
  const releaseStorageFailed =
    lockReadFailed || modeReleaseFailed || globalReleaseFailed;
  if (
    operation &&
    operation.active &&
    (!authorityToken || operation.executionId === authorityToken)
  ) {
    const releaseReason =
      lockReadFailed
        ? "lock_storage_read_failed"
        : modeReleaseFailed || globalReleaseFailed
          ? "lock_storage_delete_failed"
          : expiredOwnerRecord
            ? "ttl_expired_before_release"
            : reason === "execution_settled" && operation.lastOutcome
              ? `execution_${operation.lastOutcome}`
            : reason;
    const releaseEvent =
      releaseStorageFailed
        ? "lock.release_failed"
        : expiredOwnerRecord
          ? "lock.expired_cleanup"
          : owned
            ? "lock.released"
            : "lock.release_not_owned";
    const releaseStatus =
      releaseStorageFailed
        ? "failure"
        : expiredOwnerRecord
          ? "expired"
          : owned
            ? "released"
            : "not_owned";
    operation.active = false;
    operation.releasedAt = releaseTimestamp;
    operation.terminalEvent = releaseEvent;
    operation.terminalStatus = releaseStatus;
    operation.terminalReason = releaseReason;
    operation.modeLockValidAtRelease = modeLockValid;
    operation.globalLockValidAtRelease = globalLockValid;
    if (
      !authorityToken ||
      syncLockExecutionAuthorityTokens.get(mode) === authorityToken
    ) {
      syncLockExecutionAuthorityTokens.delete(mode);
    }
    s1pRecordLockEvidence(releaseEvent, {
      ...operation, mode, owner: BACKGROUND_SYNC_OWNER_ID, heldMs: releaseTimestamp - operation.acquiredAt,
    }, {
      message: lockReadFailed
        ? "读取同步锁状态失败，未能确认释放结果"
        : modeReleaseFailed || globalReleaseFailed
          ? "释放同步锁时存储删除失败"
        : expiredOwnerRecord
          ? "同步锁 TTL 已过期，已清理残留锁记录"
          : owned
            ? "执行结束，已释放同步锁"
            : "清理时已不持有模式锁",
      level: releaseStorageFailed ? "error" : "log",
      status: releaseStatus,
      reason: releaseReason,
      receipt: true,
      details: {
        modeLockValidAtRelease: modeLockValid,
        globalLockValidAtRelease: globalLockValid,
        lockReadFailed,
        modeReleaseFailed,
        globalReleaseFailed,
      },
    });
  }
};

s1pCancelPendingSyncLockAcquisitions = ({
  reason = "lifecycle_unload",
  generation = s1pSyncPageLifecycleGeneration,
} = {}) => {
  let canceledCount = 0;
  const canceledOperations = [];
  for (const [mode, operation] of s1pSyncOperations) {
    const beforeTransaction =
      operation?.stage === "acquiring" ||
      (operation?.stage === "transaction_start" &&
        operation.transactionStarted !== true);
    if (!operation?.active || !beforeTransaction) {
      continue;
    }
    try {
      const profile = getSyncLockModeProfile(mode);
      const modeLock = profile ? getModeSyncLockValue(mode) : null;
      const globalLock = getGlobalSyncLockValue();
      const ownsProvisionalLocks = Boolean(
        modeLock &&
          modeLock.owner === BACKGROUND_SYNC_OWNER_ID &&
          modeLock.token === operation.executionId &&
          globalLock &&
          globalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
          globalLock.mode === mode &&
          globalLock.token === operation.executionId
      );
      if (!ownsProvisionalLocks) {
        continue;
      }
      operation.lastOutcome = "canceled";
      operation.cancellationReason = operation.stage === "acquiring"
        ? "lifecycle_unload_before_lock_verified"
        : "lifecycle_unload_before_transaction";
      operation.canceledAt = Date.now();
      s1pRecordLockEvidence("lock.acquisition_canceled", {
        ...operation,
        mode,
        owner: BACKGROUND_SYNC_OWNER_ID,
        ttlMs: profile.ttlMs,
        lifecycleGeneration: generation,
      }, {
        message: "页面生命周期切换，已取消尚未确认归属的临时锁",
        status: "skipped",
        reason: operation.cancellationReason,
        receipt: true,
        details: { lifecycleReason: reason },
      });
      releaseModeSyncLock(
        mode,
        operation.executionId,
        "lifecycle_unload_before_transaction"
      );
      canceledCount += 1;
      canceledOperations.push(operation.operationId);
    } catch (error) {
      getS1pLogLoss().collectionFailures += 1;
      s1pRecordLockEvidence("lock.acquisition_cancellation_failed", {
        ...operation,
        mode,
        owner: BACKGROUND_SYNC_OWNER_ID,
        lifecycleGeneration: generation,
      }, {
        message: "页面生命周期切换时取消临时锁失败",
        level: "error",
        status: "failure",
        reason: "lock_cancellation_failed",
        receipt: true,
        details: { lifecycleReason: reason, error },
      });
    }
  }
  return {
    status: canceledCount ? "canceled" : "skipped",
    reason: canceledCount
      ? "lifecycle_unload_before_transaction"
      : "no_provisional_acquisition",
    count: canceledCount,
    operationIds: canceledOperations,
  };
};

// 页面真正离开时，已进入事务的执行锁不能立刻释放（在途请求可能已经写进
// 云端），但也再没有续租来源。这里由持有者自己把锁的失效时间压缩到
// DEPARTED_SYNC_LOCK_RETAIN_TTL_MS（LAN 更短），避免其它标签页空等整段模式 TTL。
// 只改写本页自己持有的记录，写入前按 owner + executionId 做 CAS。
const s1pRetainDepartedSyncLocksUntil = (
  now = Date.now(),
  {
    retainTtlMs = isLanSyncTransportActive()
      ? DEPARTED_LAN_SYNC_LOCK_RETAIN_TTL_MS
      : DEPARTED_SYNC_LOCK_RETAIN_TTL_MS,
  } = {}
) => {
  const retainUntil = now + (Number(retainTtlMs) || 0);
  if (!(retainUntil > now)) {
    return { status: "skipped", reason: "invalid_retain_window", count: 0 };
  }
  const retired = [];
  for (const [mode, operation] of s1pSyncOperations) {
    const provisional =
      operation?.stage === "acquiring" ||
      (operation?.stage === "transaction_start" &&
        operation.transactionStarted !== true);
    if (!operation?.active || provisional) {
      continue;
    }
    const profile = getSyncLockModeProfile(mode);
    if (!profile) {
      continue;
    }
    try {
      const modeLock = getModeSyncLockValue(mode);
      if (
        modeLock &&
        modeLock.owner === BACKGROUND_SYNC_OWNER_ID &&
        modeLock.token === operation.executionId
      ) {
        GM_setValue(profile.lockKey, {
          ...modeLock,
          retainUntil: Math.min(
            Number(modeLock.retainUntil) || Number.POSITIVE_INFINITY,
            retainUntil
          ),
        });
      }
      const globalLock = GM_getValue(GLOBAL_SYNC_LOCK_KEY, null);
      if (
        globalLock &&
        typeof globalLock === "object" &&
        globalLock.owner === BACKGROUND_SYNC_OWNER_ID &&
        globalLock.mode === mode &&
        globalLock.token === operation.executionId
      ) {
        GM_setValue(GLOBAL_SYNC_LOCK_KEY, {
          ...globalLock,
          retainUntil: Math.min(
            Number(globalLock.retainUntil) || Number.POSITIVE_INFINITY,
            retainUntil
          ),
        });
      }
    } catch (error) {
      getS1pLogLoss().persistenceFailures += 1;
      s1pRecordLockEvidence("lock.departed_retention_failed", {
        ...operation,
        mode,
        owner: BACKGROUND_SYNC_OWNER_ID,
        ttlMs: profile.ttlMs,
      }, {
        message: "页面离开时压缩执行锁保留窗口失败",
        level: "error",
        status: "failure",
        reason: "departed_lock_retention_failed",
        receipt: true,
        details: { retainUntil, error },
      });
      continue;
    }
    operation.retainUntil = retainUntil;
    retired.push({ mode, operationId: operation.operationId });
    s1pRecordLockEvidence("lock.departed_retention", {
      ...operation,
      mode,
      owner: BACKGROUND_SYNC_OWNER_ID,
      ttlMs: profile.ttlMs,
    }, {
      message: "持有者页面离开，执行锁保留窗口已压缩至在途请求时长",
      status: "retained",
      reason: "lifecycle_unload_retain_window_shortened",
      receipt: true,
      details: {
        retainUntil,
        retainTtlMs: retainUntil - now,
        unloadDisposition: "retain_running_lock_shortened",
      },
    });
  }
  return {
    status: retired.length ? "retained" : "skipped",
    reason: retired.length ? "departed_owner_retention_shortened" : "no_running_lock",
    count: retired.length,
    retainUntil,
    modes: retired.map((item) => item.mode),
  };
};

const stopModeSyncLockHeartbeat = (mode, expectedToken = "") => {
  const profile = getSyncLockModeProfile(mode);
  const authorityToken = getSyncExecutionAuthorityToken(mode, expectedToken);
  if (
    !profile ||
    (authorityToken &&
      profile.getHeartbeatAuthorityToken() !== authorityToken)
  ) {
    return false;
  }
  const timer = profile?.getHeartbeatTimer();
  if (timer) {
    clearInterval(timer);
    profile.setHeartbeatTimer(null);
  }
  profile.setHeartbeatAuthorityToken("");
  return true;
};

const startModeSyncLockHeartbeat = (mode, expectedToken = "") => {
  const profile = getSyncLockModeProfile(mode);
  if (!profile) {
    return;
  }
  const authorityToken = getSyncExecutionAuthorityToken(mode, expectedToken);
  const activeHeartbeatToken = profile.getHeartbeatAuthorityToken();
  stopModeSyncLockHeartbeat(mode, activeHeartbeatToken);
  profile.setHeartbeatAuthorityToken(authorityToken);
  profile.setHeartbeatTimer(
    setInterval(() => {
      if (!refreshModeSyncLock(mode, authorityToken)) {
        const refreshFailure = syncLockRenewalFailureReasons.get(mode);
        syncLockRenewalFailureReasons.delete(mode);
        const operation = s1pSyncOperations.get(mode);
        if (!refreshFailure) {
          let locks = [];
          try { locks = s1pReadSyncLockEvidence(); } catch (_) { }
          s1pRecordLockEvidence("lock.renewal_failed", { ...operation, mode, locks },
            { message: "锁续租失败", level: "warn", reason: "ownership_lost", receipt: true });
        }
        stopModeSyncLockHeartbeat(mode, authorityToken);
        console.warn(
          `S1 Plus: ${profile.displayName}锁续租失败，当前任务将中止。`
        );
      }
    }, profile.heartbeatMs)
  );
};

const acquireManualSyncLock = (options = {}) =>
  acquireModeSyncLock(SYNC_LOCK_MODE_MANUAL, options);
const releaseManualSyncLock = (authorityOrToken = "") =>
  releaseModeSyncLock(
    SYNC_LOCK_MODE_MANUAL,
    typeof authorityOrToken === "string"
      ? authorityOrToken
      : authorityOrToken?.token || ""
  );
const startManualSyncLockHeartbeat = (expectedToken = "") =>
  startModeSyncLockHeartbeat(SYNC_LOCK_MODE_MANUAL, expectedToken);
const stopManualSyncLockHeartbeat = (expectedToken = "") =>
  stopModeSyncLockHeartbeat(SYNC_LOCK_MODE_MANUAL, expectedToken);

const acquireManualSyncExecutionAuthority = async (options = {}) => {
  const authority = await acquireModeSyncLock(SYNC_LOCK_MODE_MANUAL, {
    ...options,
    returnAuthority: true,
  });
  if (!authority) {
    return null;
  }
  startManualSyncLockHeartbeat(authority.token);
  return authority;
};

const releaseManualSyncExecutionAuthority = (authority) => {
  const token = authority?.token || "";
  if (!token) {
    return false;
  }
  stopManualSyncLockHeartbeat(token);
  releaseManualSyncLock(authority);
  return true;
};

const acquireForegroundFollowUpSyncLock = () =>
  acquireModeSyncLock(SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP);
const releaseForegroundFollowUpSyncLock = () =>
  releaseModeSyncLock(SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP);
const startForegroundFollowUpSyncLockHeartbeat = () =>
  startModeSyncLockHeartbeat(SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP);
const stopForegroundFollowUpSyncLockHeartbeat = () =>
  stopModeSyncLockHeartbeat(SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP);

const acquireStartupSyncLock = () =>
  acquireModeSyncLock(SYNC_LOCK_MODE_STARTUP);
const releaseStartupSyncLock = () =>
  releaseModeSyncLock(SYNC_LOCK_MODE_STARTUP);
const startStartupSyncLockHeartbeat = () =>
  startModeSyncLockHeartbeat(SYNC_LOCK_MODE_STARTUP);
const stopStartupSyncLockHeartbeat = () =>
  stopModeSyncLockHeartbeat(SYNC_LOCK_MODE_STARTUP);

const getRunningSyncLockAdapter = (mode) => {
  if (!getSyncLockModeProfile(mode)) {
    return null;
  }
  let authorityToken = "";
  return {
    acquire: async () => {
      const authority = await acquireModeSyncLock(mode, {
        returnAuthority: true,
      });
      authorityToken = authority?.token || "";
      return authority;
    },
    startHeartbeat: () => startModeSyncLockHeartbeat(mode, authorityToken),
    stopHeartbeat: () => stopModeSyncLockHeartbeat(mode, authorityToken),
    release: (reason = "execution_settled") => {
      const expectedToken = authorityToken;
      authorityToken = "";
      return releaseModeSyncLock(mode, expectedToken, reason);
    },
  };
};

const recordRunningSyncCleanupFailure = ({
  mode = "",
  operationId = "",
  phase = "",
  reason = "cleanup_failed",
  error,
} = {}) => {
  const operation = mode ? s1pSyncOperations.get(mode) : null;
  const resolvedOperationId = operationId || operation?.operationId || "";
  const isLockRelease = phase === "lock_release";
  s1pRecordDiagnosticEvent(isLockRelease ? "lock.release_failed" : "sync.cleanup_failed", {
    module: isLockRelease ? "sync.lock" : "sync",
    operationId: resolvedOperationId,
    level: "error",
    status: "failure",
    reason,
    message: {
      heartbeat_stop: "停止同步锁心跳失败",
      lock_release: "释放同步锁调用失败，结果未知",
      after_release: "同步锁后清理失败",
      result_handling: "同步结果处理失败",
      manual_intent_boundary: "手动同步边界收敛失败",
    }[phase] || "同步收尾步骤失败",
    details: {
      mode,
      phase,
      stage: operation?.stage || "",
      error,
    },
  });
};

const runRunningSync = async (options = {}) => {
  const {
    mode,
    lockAdapter = getRunningSyncLockAdapter(mode),
    lockUnavailableResult = {
      status: "skipped",
      reason: "sync_lock_unavailable",
    },
    onLockUnavailable,
    runTransaction,
    afterRelease,
    handleResult,
  } = options;

  if (
    !lockAdapter ||
    typeof lockAdapter.acquire !== "function" ||
    typeof lockAdapter.startHeartbeat !== "function" ||
    typeof lockAdapter.stopHeartbeat !== "function" ||
    typeof lockAdapter.release !== "function" ||
    typeof runTransaction !== "function"
  ) {
    throw new Error("Running Sync 缺少有效的锁 adapter 或事务 implementation。");
  }
  if (s1pIsSyncPageLifecycleUnloading()) {
    s1pRecordDiagnosticEvent("sync.transaction_skipped", {
      module: "sync",
      status: "skipped",
      reason: "page_unloading",
      message: "页面正在离开，未尝试启动同步事务",
      details: {
        mode,
        lifecycleGeneration: s1pSyncPageLifecycleGeneration,
      },
    });
    return { status: "skipped", reason: "page_unloading" };
  }
  const lifecycleGenerationAtAcquire = s1pSyncPageLifecycleGeneration;
  const acquired = await lockAdapter.acquire();
  if (!acquired) {
    if (typeof onLockUnavailable === "function") {
      await onLockUnavailable();
    }
    return lockUnavailableResult;
  }

  const lifecycleAbort =
    s1pIsSyncPageLifecycleUnloading() ||
    s1pSyncPageLifecycleGeneration !== lifecycleGenerationAtAcquire;
  if (lifecycleAbort) {
    const operation = s1pSyncOperations.get(mode);
    if (operation) {
      operation.lastOutcome = "canceled";
      operation.cancellationReason = "page_unloading_before_transaction";
    }
    s1pRecordDiagnosticEvent("sync.transaction_skipped", {
      module: "sync",
      operationId: operation?.operationId || "",
      status: "skipped",
      reason: "page_unloading_before_transaction",
      message: "页面生命周期切换，未开始同步事务",
      details: {
        mode,
        stage: operation?.stage || "acquired",
        lifecycleGenerationAtAcquire,
        lifecycleGeneration: s1pSyncPageLifecycleGeneration,
        lifecycleUnloading: s1pIsSyncPageLifecycleUnloading(),
      },
    });
    try {
      lockAdapter.release("page_unloading_before_transaction");
    } catch (error) {
      if (operation) {
        operation.active = false;
        operation.terminalEvent = "lock.release_failed";
        operation.terminalStatus = "failure";
        operation.terminalReason = "lock_release_exception";
        operation.releasedAt = Date.now();
      }
      syncLockExecutionAuthorityTokens.delete(mode);
      recordRunningSyncCleanupFailure({
        mode,
        operationId: operation?.operationId || "",
        phase: "lock_release",
        reason: "lock_release_exception",
        error,
      });
    }
    return {
      status: "skipped",
      reason: "page_unloading_before_transaction",
    };
  }

  syncExecutionSettlementDepth += 1;
  let heartbeatStarted = false;
  let result;
  try {
    lockAdapter.startHeartbeat();
    heartbeatStarted = true;
    const operation = s1pSyncOperations.get(mode);
    if (operation) operation.transactionStarted = true;
    result = await runTransaction();
    if (operation) operation.lastOutcome = result?.status || "settled";
  } catch (error) {
    const operation = s1pSyncOperations.get(mode);
    if (operation) operation.lastOutcome = "failure";
    s1pRecordDiagnosticEvent("sync.transaction_failed", { module: "sync", operationId: operation?.operationId,
      level: "error", status: "failure", reason: "transaction_threw", message: "同步事务异常退出",
      details: { stage: operation?.stage, error } });
    throw error;
  } finally {
    try {
      try {
        if (heartbeatStarted) {
          try {
            lockAdapter.stopHeartbeat();
          } catch (error) {
            recordRunningSyncCleanupFailure({
              mode,
              phase: "heartbeat_stop",
              reason: "heartbeat_stop_failed",
              error,
            });
            console.warn(
              "S1 Plus: Running Sync 停止锁心跳失败，已继续释放同步锁。",
              error
            );
          }
        }
      } finally {
        try {
          lockAdapter.release();
        } catch (error) {
          const operation = s1pSyncOperations.get(mode);
          if (operation) {
            operation.active = false;
            operation.terminalEvent = "lock.release_failed";
            operation.terminalStatus = "failure";
            operation.terminalReason = "lock_release_exception";
            operation.releasedAt = Date.now();
          }
          syncLockExecutionAuthorityTokens.delete(mode);
          recordRunningSyncCleanupFailure({
            mode,
            phase: "lock_release",
            reason: "lock_release_exception",
            error,
          });
          console.warn(
            "S1 Plus: Running Sync 释放同步锁调用失败，结果未知。",
            error
          );
        }
      }
      if (typeof afterRelease === "function") {
        try {
          await afterRelease();
        } catch (error) {
          recordRunningSyncCleanupFailure({
            mode,
            phase: "after_release",
            reason: "after_release_failed",
            error,
          });
          console.warn(
            "S1 Plus: Running Sync 锁后清理失败，已继续处理同步结果。",
            error
          );
        }
      }
    } finally {
      syncExecutionSettlementDepth = Math.max(
        0,
        syncExecutionSettlementDepth - 1
      );
    }
  }

  try {
    if (typeof handleResult === "function") {
      await handleResult(result);
    }
  } catch (error) {
    recordRunningSyncCleanupFailure({
      mode,
      phase: "result_handling",
      reason: "result_handling_failed",
      error,
    });
    throw error;
  } finally {
    if (typeof manualSyncIntentBoundaryHandler === "function") {
      try {
        await manualSyncIntentBoundaryHandler({
          reason: "running_sync_settled",
          mode,
          result,
        });
      } catch (error) {
        recordRunningSyncCleanupFailure({
          mode,
          phase: "manual_intent_boundary",
          reason: "manual_intent_boundary_failed",
          error,
        });
        console.warn(
          "S1 Plus: 手动同步意图在 Running Sync 边界收敛失败，保留本页面内存 pending 等待后续恢复。",
          error
        );
      }
    }
  }
  return result;
};

const clearLocalAutoSyncSchedulingForManualOverride = () => {
  hasPendingBackgroundSync = false;
  if (backgroundSyncRetryTimeout) {
    clearTimeout(backgroundSyncRetryTimeout);
    backgroundSyncRetryTimeout = null;
  }
  clearReadProgressSyncDebounceState();
  clearSharedBackgroundSyncDebounceHiddenFlushTimer();
  return pendingDirtyScheduler.handoff({
    tabId: SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    now: Date.now(),
  });
};

const preemptActiveSyncForManualOverride = (
  operation = "manual_override",
  { preemptScope = SYNC_PREEMPT_SCOPE_ALL } = {}
) => {
  const normalizedOperation =
    normalizeSyncDiagnosticText(operation, 80) || "manual_override";
  const automaticOnly =
    preemptScope === SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY;
  const cancelledRequestCount =
    cancelActiveRemoteSyncRequests(normalizedOperation, {
      abortActive: false,
    });

  clearPendingAutoPullReloadTimer();
  clearForegroundFollowUpSoftBlock();
  const schedulerHandoff = clearLocalAutoSyncSchedulingForManualOverride();
  syncDirtyDuringSync = false;
  syncDirtyNeedsFollowUpSync = false;
  syncDirtyTimestamp = 0;
  backgroundSyncRetryAttempts = 0;

  recordSyncTraceEvent("manual_override_preempted_sync", {
    scope: "manual_override",
    status: "skipped",
    message: automaticOnly
      ? "首次设置同步已接管本标签页尚未执行的自动调度"
      : "用户直接拉取/推送已接管本标签页尚未执行的自动调度",
    details: {
      operation: normalizedOperation,
      preemptScope: automaticOnly
        ? SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY
        : SYNC_PREEMPT_SCOPE_ALL,
      cancelledRequestCount,
      schedulerHandoffStatus: schedulerHandoff?.status || "",
      schedulerHandoffReason: schedulerHandoff?.reason || "",
    },
  });
  refreshAutoSyncIndicatorRuntimeDisplay("manual_override_preempted_sync");
  renderNavbarPersistentSyncAlert();
  return { cancelledRequestCount, schedulerHandoff };
};

const s1pScheduleBackgroundSyncRetry = (
  delayMs = BACKGROUND_SYNC_LOCK_RETRY_DELAY_MS,
  runtime = {}
) => {
  const normalizedDelayMs = Math.max(0, Number(delayMs) || 0);
  const getActiveConflictPauseFn =
    runtime.getActiveAutoSyncConflictPause || getActiveAutoSyncConflictPause;
  const clearRuntimeQueueFn =
    runtime.clearAutoSyncRuntimeQueue || clearAutoSyncRuntimeQueue;
  const pendingDirtySchedulerAdapter =
    runtime.pendingDirtyScheduler || pendingDirtyScheduler;
  if (getActiveConflictPauseFn()) {
    clearRuntimeQueueFn();
    setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_CONFLICT, {
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason: "conflict_paused",
    });
    recordSyncTraceEvent("background_retry_skipped", {
      scope: "background_auto_sync",
      status: "skipped",
      message: "后台同步重试被冲突暂停拦截",
      details: { delayMs: normalizedDelayMs },
    });
    return {
      status: "blocked",
      reason: "conflict_paused",
      delayMs: normalizedDelayMs,
    };
  }

  setAutoSyncIndicatorPendingPhase("background_retry");
  recordSyncTraceEvent("background_retry_scheduled", {
    scope: "background_auto_sync",
    status: "scheduled",
    message: "后台同步重试已排队",
    details: { delayMs: normalizedDelayMs },
  });
  let retryResult = null;
  try {
    retryResult = pendingDirtySchedulerAdapter.retry({
      delayMs: normalizedDelayMs,
      reason: "background_retry",
    });
  } catch (error) {
    clearRuntimeQueueFn();
    console.error("S1 Plus: 后台同步重试调度失败，已清理旧重试状态。", error);
    return {
      status: "blocked",
      reason: "scheduler_error",
      delayMs: normalizedDelayMs,
    };
  }
  if (retryResult?.strategy === "shared") {
    hasPendingBackgroundSync = false;
    if (backgroundSyncRetryTimeout) {
      clearTimeout(backgroundSyncRetryTimeout);
      backgroundSyncRetryTimeout = null;
    }
    return {
      status: "delegated",
      reason: "shared_scheduler",
      delayMs: normalizedDelayMs,
    };
  }
  if (retryResult?.strategy === "blocked") {
    clearRuntimeQueueFn();
    return {
      status: "blocked",
      reason: retryResult.reason || "scheduler_blocked",
      delayMs: normalizedDelayMs,
    };
  }
  if (retryResult?.status !== "scheduled") {
    clearRuntimeQueueFn();
    return {
      status: "blocked",
      reason: retryResult?.reason || "scheduler_rejected",
      delayMs: normalizedDelayMs,
    };
  }
  return {
    status: "scheduled",
    reason: "background_retry",
    delayMs: normalizedDelayMs,
  };
};

const s1pNotifyBackgroundSyncResultPhase = async (
  intent,
  result,
  runtime = {}
) => {
  const showMessageFn = runtime.showMessage || showMessage;
  const shouldShowConflictModalFn =
    runtime.shouldShowConflictModal || shouldShowConflictModal;
  const createAdvancedConfirmationModalFn =
    runtime.createAdvancedConfirmationModal || createAdvancedConfirmationModal;
  const handleManualSyncFn = runtime.handleManualSync || handleManualSync;
  switch (intent.kind) {
    case "conflict_local_changed_during_sync":
      showMessageFn(
        "检测到您在后台自动同步期间有本地操作，已暂停自动拉取以保护更改。请稍后发起全局手动同步。",
        false
      );
      return "notified";
    case "conflict":
      if (!(await shouldShowConflictModalFn("background_conflict"))) {
        showMessageFn(
          "再次检测到后台同步冲突，已进入提示冷却。请稍后发起全局手动同步。",
          false
        );
        return "cooldown_notified";
      }
      createAdvancedConfirmationModalFn(
        "检测到后台同步冲突",
        "<p>S1 Plus 在后台自动同步时发现，本地与云端备份可能都已更改。为防止数据丢失，自动同步已暂停。</p><p>接下来如果继续，将发起一次全局手动同步来决定保留哪一侧，而不是只处理当前帖子。</p>",
        [
          {
            text: "稍后处理",
            className: "s1p-cancel",
            action: () => {
              showMessageFn("同步已暂停，您可以稍后在导航栏发起全局手动同步。", null);
            },
          },
          {
            text: "发起全局同步",
            className: "s1p-confirm",
            action: () => {
              handleManualSyncFn();
            },
          },
        ],
        { allowBodyHtml: true }
      );
      return "popup_shown";
    case "failure":
      showMessageFn(`后台同步失败: ${result.error}`, false);
      return "notified";
    case "conflict_paused":
      console.log("S1 Plus: 后台自动同步因冲突暂停状态被门控。");
      return "logged";
    case "lock_lost":
      console.warn("S1 Plus: 后台自动同步因锁失效中止，稍后将自动重试。");
      return "logged";
    default:
      return null;
  }
};

const handleBackgroundAutoSyncResult = async (result) => {
  recordSyncTraceEvent("background_result_handling", {
    scope: "background_auto_sync",
    status: result?.status || "unknown",
    message: "后台同步结果进入 UI/刷新处理",
    details: {
      status: result?.status || "",
      action: result?.action || "",
      reason: result?.reason || "",
      error: result?.error || "",
    },
  });
  return s1pSyncResultPhasePolicy.handle(result, {
    source: "background",
    refreshOptions: {
      reason:
        result?.action === "merged_read_progress"
          ? "background_merge_refresh"
          : "background_auto_pull",
      messages: getAutoPullRefreshMessagesForSource(
        "background",
        result?.action,
        getSameDeviceRefreshMessageOptions(result)
      ),
    },
    notify: s1pNotifyBackgroundSyncResultPhase,
    scheduleRetry: (intent) =>
      s1pScheduleBackgroundSyncRetry(intent.delayMs),
  });
};

const runBackgroundAutoSyncIteration = async (options = {}) => {
  const {
    reason = "local_change",
    drainCount = 1,
    initialSchedulerContext = {},
    indicatorCycleToken = "",
    indicatorCompletionState = {},
    performAutoSync: performAutoSyncFn = performAutoSync,
    handleBackgroundAutoSyncResult:
      handleBackgroundAutoSyncResultFn = handleBackgroundAutoSyncResult,
    onLockUnavailable,
  } = options;
  let nextIndicatorCycleToken = indicatorCycleToken;
  let indicatorCompletion = null;
  let runSchedulerContext = null;

  const result = await runRunningSync({
    mode: SYNC_LOCK_MODE_BACKGROUND,
    lockUnavailableResult: {
      status: "skipped",
      reason: "background_lock_unavailable",
    },
    onLockUnavailable,
    runTransaction: async () => {
      if (!nextIndicatorCycleToken) {
        nextIndicatorCycleToken = startAutoSyncIndicatorCycle(
          AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
          { reason }
        );
      }
      console.log("S1 Plus: 检测到数据变更，触发后台同步检查...");
      recordSyncTraceEvent("background_run_start", {
        scope: "background_auto_sync",
        status: "running",
        message: "后台同步开始执行",
        details: { reason, drainCount },
      });
      runSchedulerContext = resolveBackgroundSyncSchedulerContextForRun(
        drainCount === 1 ? initialSchedulerContext : {}
      );
      const syncResult = await performAutoSyncFn(
        false,
        SYNC_LOCK_MODE_BACKGROUND,
        SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH
      );
      if (syncResult && typeof syncResult === "object") {
        syncResult.backgroundSchedulerContext = runSchedulerContext;
        if (syncResult.status === "success") {
          syncResult.backgroundSchedulerCleanup = pendingDirtyScheduler.complete(
            syncResult,
            runSchedulerContext
          );
          recordBackgroundSchedulerCleanupDiagnostics({
            schedulerContext: runSchedulerContext,
            cleanupResult: syncResult.backgroundSchedulerCleanup,
            drainLoopCount: drainCount,
          });
        }
      }
      return syncResult;
    },
    handleResult: async (syncResult) => {
      indicatorCompletion = resolveAutoSyncIndicatorDrainCompletion({
        currentPhase: indicatorCompletionState.currentPhase || "",
        currentReason: indicatorCompletionState.currentReason || "",
        result: syncResult,
        hadSuccessfulOperation:
          indicatorCompletionState.hadSuccessfulOperation === true,
        lastSuccessfulOperation:
          indicatorCompletionState.lastSuccessfulOperation || "",
      });
      await handleBackgroundAutoSyncResultFn(syncResult);
    },
  });

  return {
    result,
    indicatorCycleToken: nextIndicatorCycleToken,
    indicatorCompletion,
  };
};

// ---------------------------------------------------------------------------
// LAN 同步传输层（Stage 1，默认关闭）
//
// LAN hub 只负责快照存储、版本号与事件通知；合并/决策仍由 performAutoSync
// 复用现有逻辑。这里只在远端读写边界分流，并额外维护事件循环与版本状态。
// ---------------------------------------------------------------------------

const S1P_LAN_REMOTE_STATE_KEY = "s1p_lan_remote_state";
const S1P_LAN_VERSION_CONFLICT_CODE = "LAN_SYNC_VERSION_CONFLICT";
const S1P_LAN_POLL_INTERVAL_MS = 3000;
// 全量快照可能被一条坏掉的 keep-alive 连接卡住十几秒（TCP 重传等待）。
// 先用短超时试一次，失败就换一条新连接重试；GET 是幂等的，重试安全。
const S1P_LAN_SNAPSHOT_FIRST_TIMEOUT_MS = 8000;
const S1P_LAN_SNAPSHOT_RETRY_TIMEOUT_MS = 20000;
const S1P_LAN_WAIT_RETRY_BASE_MS = 1500;
const S1P_LAN_WAIT_RETRY_MAX_MS = 30000;

const s1pGetLanSyncBaseUrl = (settingsSnapshot = null) => {
  const settings =
    settingsSnapshot && typeof settingsSnapshot === "object"
      ? settingsSnapshot
      : getSettings();
  return String(settings.syncLanUrl || "")
    .trim()
    .replace(/\/+$/, "");
};

const isLanSyncTransportActive = (settingsSnapshot = null) => {
  const settings =
    settingsSnapshot && typeof settingsSnapshot === "object"
      ? settingsSnapshot
      : getSettings();
  const baseUrl = s1pGetLanSyncBaseUrl(settings);
  return (
    settings.syncLanEnabled === true &&
    /^https?:\/\//i.test(baseUrl) &&
    Boolean(String(settings.syncLanToken || "").trim())
  );
};

const s1pNormalizeLanRemoteVersion = (value) => {
  const version = Number(value);
  return Number.isInteger(version) && version >= 0 ? version : 0;
};

const s1pNormalizeLanRemoteUpdatedAt = (value) => {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0
      ? new Date(value).toISOString()
      : "";
  }
  const text = String(value || "").trim();
  if (!text) {
    return "";
  }
  if (/^\d+$/.test(text)) {
    const numeric = Number(text);
    return numeric > 0 ? new Date(numeric).toISOString() : "";
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : text;
};

const s1pReadLanRemoteState = () => {
  const saved = GM_getValue(S1P_LAN_REMOTE_STATE_KEY, null);
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
    return null;
  }
  return {
    version: s1pNormalizeLanRemoteVersion(saved.version),
    contentHash:
      typeof saved.contentHash === "string" ? saved.contentHash : "",
    updatedAt: s1pNormalizeLanRemoteUpdatedAt(saved.updatedAt),
  };
};

const s1pGetLanRemoteState = () =>
  s1pReadLanRemoteState() || {
    version: 0,
    contentHash: "",
    updatedAt: "",
  };

const s1pSetLanRemoteState = (nextState = {}) => {
  const current = s1pGetLanRemoteState();
  const source =
    nextState && typeof nextState === "object" ? nextState : {};
  const version =
    typeof source.version === "undefined"
      ? current.version
      : s1pNormalizeLanRemoteVersion(source.version);
  const updatedAt =
    typeof source.updatedAt === "undefined"
      ? current.updatedAt
      : s1pNormalizeLanRemoteUpdatedAt(source.updatedAt);
  const contentHash =
    typeof source.contentHash === "string"
      ? source.contentHash
      : version !== current.version
        ? ""
        : current.contentHash;
  const nextStateValue = { version, contentHash, updatedAt };
  if (JSON.stringify(nextStateValue) !== JSON.stringify(current)) {
    GM_setValue(S1P_LAN_REMOTE_STATE_KEY, nextStateValue);
  }
  return nextStateValue;
};

const createS1pLanSyncError = (
  message,
  { status = 0, response = null, retryable = false, code = "" } = {}
) => {
  const error = new Error(message);
  if (status) {
    error.status = status;
  }
  if (response) {
    error.response = response;
  }
  error.retryable = retryable === true;
  if (code) {
    error.code = code;
  }
  return error;
};

const createS1pLanSyncAuthRejectedError = (response = null) => {
  const error = new Error(
    "LAN 同步令牌无效或已过期，请更新 LAN 同步令牌后刷新页面。"
  );
  error.code = REMOTE_SYNC_AUTH_REJECTED_CODE;
  error.status = 401;
  error.response = response;
  error.operation = "lan_sync";
  return error;
};

const {
  s1pFetchGistMirrorStatus,
  s1pSaveGistMirrorConfig,
  s1pRunGistMirrorOnHub,
  s1pLanStartWaitLoop,
  s1pLanStopWaitLoop,
  fetchRemoteData,
  pushRemoteData,
} = createSyncTransportModule({
  AUTO_SYNC_MODE_BACKGROUND,
  AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP,
  REMOTE_SYNC_AUTH_REJECTED_CODE,
  REMOTE_SYNC_CANCELLED_CODE,
  REMOTE_SYNC_RETRYABLE_STATUS,
  REMOTE_VERSION_CONFLICT_CODE,
  S1P_LAN_POLL_INTERVAL_MS,
  S1P_LAN_SNAPSHOT_FIRST_TIMEOUT_MS,
  S1P_LAN_SNAPSHOT_RETRY_TIMEOUT_MS,
  S1P_LAN_VERSION_CONFLICT_CODE,
  S1P_LAN_WAIT_RETRY_BASE_MS,
  S1P_LAN_WAIT_RETRY_MAX_MS,
  attachRemoteSyncMetaToDataObject,
  buildRemoteSyncWriterMetadata,
  createRemoteSyncAuthRejectedError,
  createRemoteVersionConflictError,
  createS1pLanSyncAuthRejectedError,
  createS1pLanSyncError,
  getLocalSyncDeviceId,
  getSettings: () => getSettings(),
  gmRequestWithTimeout,
  isLanSyncTransportActive,
  migrateAndValidateRemoteData: (...args) => migrateAndValidateRemoteData(...args),
  recordSyncTraceEvent,
  requestBackgroundSyncRun,
  runRemoteRequestWithRetry,
  s1pGetLanRemoteState,
  s1pGetLanSyncBaseUrl,
  s1pNormalizeLanRemoteUpdatedAt,
  s1pNormalizeLanRemoteVersion,
  s1pReadLanRemoteState,
  s1pSetLanRemoteState,
  shortHashForLog,
});

// [MODIFIED] 触发式推送函数，加入 single-flight + pending + 跨标签锁
const triggerRemoteSyncPush = (reason = "local_change", options = {}) => {
  const initialSchedulerContext =
    normalizeBackgroundSyncSchedulerContext(options);
  const settings = getSettings();
  if (
    !settings.syncRemoteEnabled ||
    !settings.syncAutoEnabled ||
    !getLocalSyncDeviceId(settings) ||
    !settings.syncRemoteGistId ||
    !settings.syncRemotePat
  ) {
    clearAutoSyncRuntimeQueue();
    emitSyncCompletionLog({
      scope: "background_auto_sync",
      scopeLabel: "后台自动同步",
      outcome: "skipped",
      result: { status: "skipped", reason: "sync_not_ready" },
      details: { reason },
    });
    return;
  }
  const conflictPauseState = getActiveAutoSyncConflictPause();
  if (conflictPauseState) {
    clearAutoSyncRuntimeQueue();
    setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_CONFLICT, {
      source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
      reason: "conflict_paused",
    });
    console.log(
      `S1 Plus: 自动同步冲突暂停生效，已跳过后台同步触发(${reason})。`,
      {
        reason: conflictPauseState.reason || "generic",
        pausedAt: conflictPauseState.timestamp || 0,
      }
    );
    emitSyncCompletionLog({
      scope: "background_auto_sync",
      scopeLabel: "后台自动同步",
      outcome: "skipped",
      result: {
        status: "skipped",
        reason: "conflict_paused",
        conflictReason: conflictPauseState.reason || "generic",
      },
      details: {
        triggerReason: reason,
        pausedAt: conflictPauseState.timestamp || 0,
      },
    });
    return;
  }

  const cleanStateFence = shouldSkipAutoSyncDueToCleanState({
    direction: "push",
    triggerSource: SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH,
    reason,
    allowCoveredBackgroundDebounceState: true,
  });
  if (cleanStateFence.skip) {
    hasPendingBackgroundSync = false;
    return cleanStateFence.result;
  }

  if (!isInitialSyncInProgress && !isBackgroundAutoSyncInProgress) {
    backgroundSyncRetryAttempts = 0;
  }
  hasPendingBackgroundSync = true;
  setAutoSyncIndicatorPendingPhase(reason);
  if (isInitialSyncInProgress || isBackgroundAutoSyncInProgress) {
    console.log(
      `S1 Plus: 后台同步请求(${reason})已加入队列，等待当前同步完成。`
    );
    recordSyncTraceEvent("background_push_waiting", {
      scope: "background_auto_sync",
      status: "scheduled",
      message: "后台同步请求已入队，等待当前同步完成",
      details: {
        reason,
        isInitialSyncInProgress,
        isBackgroundAutoSyncInProgress,
      },
    });
    return;
  }

  (async () => {
    if (isBackgroundAutoSyncInProgress) {
      return;
    }

    let indicatorCycleToken = "";
    let indicatorFinalPhase = "";
    let indicatorFinalReason = "";
    let indicatorHadSuccessfulOperation = false;
    let indicatorLastSuccessfulOperation = "";
    isBackgroundAutoSyncInProgress = true;
    let drainCount = 0;

    try {
      while (
        hasPendingBackgroundSync &&
        drainCount < BACKGROUND_SYNC_MAX_DRAIN_LOOPS
      ) {
        hasPendingBackgroundSync = false;
        drainCount += 1;

        const iteration = await runBackgroundAutoSyncIteration({
          reason,
          drainCount,
          initialSchedulerContext,
          indicatorCycleToken,
          indicatorCompletionState: {
            currentPhase: indicatorFinalPhase,
            currentReason: indicatorFinalReason,
            hadSuccessfulOperation: indicatorHadSuccessfulOperation,
            lastSuccessfulOperation: indicatorLastSuccessfulOperation,
          },
          onLockUnavailable: () => {
            hasPendingBackgroundSync = true;
            emitSyncCompletionLog({
              scope: "background_auto_sync",
              scopeLabel: "后台自动同步",
              outcome: "skipped",
              result: {
                status: "skipped",
                reason: "background_lock_unavailable",
                lockReason: s1pLockRefusals.get(SYNC_LOCK_MODE_BACKGROUND)?.reason || "unknown",
              },
              details: { reason, drainCount, lockReason: s1pLockRefusals.get(SYNC_LOCK_MODE_BACKGROUND)?.reason || "unknown" },
            });
            s1pScheduleBackgroundSyncRetry();
          },
        });
        indicatorCycleToken = iteration.indicatorCycleToken;
        const indicatorCompletion = iteration.indicatorCompletion;
        if (indicatorCompletion) {
          indicatorFinalPhase = indicatorCompletion.phase;
          indicatorFinalReason = indicatorCompletion.reason;
          indicatorHadSuccessfulOperation =
            indicatorCompletion.hadSuccessfulOperation ||
            indicatorCompletion.hadSuccessfulWrite;
          indicatorLastSuccessfulOperation =
            indicatorCompletion.lastSuccessfulOperation ||
            indicatorCompletion.lastSuccessfulWriteAction;
        }
        const iterationResult = iteration.result;
        if (iterationResult?.reason === "background_lock_unavailable") {
          break;
        }
      }

      if (
        hasPendingBackgroundSync &&
        drainCount >= BACKGROUND_SYNC_MAX_DRAIN_LOOPS
      ) {
        s1pScheduleBackgroundSyncRetry(1500);
      }
    } finally {
      isBackgroundAutoSyncInProgress = false;
      if (
        hasPendingBackgroundSync &&
        !isInitialSyncInProgress &&
        !backgroundSyncRetryTimeout
      ) {
        s1pScheduleBackgroundSyncRetry(300);
      }

      const shouldStayQueued =
        hasPendingBackgroundSync ||
        Boolean(backgroundSyncRetryTimeout) ||
        isInitialSyncInProgress;
      if (shouldStayQueued) {
        setAutoSyncIndicatorPendingPhase("background_queue");
      } else if (indicatorCycleToken) {
        const currentIndicatorState = getAutoSyncIndicatorState();
        finishAutoSyncIndicatorCycle(
          indicatorCycleToken,
          indicatorFinalPhase ||
          currentIndicatorState.lastResolvedPhase ||
          AUTO_SYNC_INDICATOR_PHASE_IDLE,
          {
            source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
            reason: indicatorFinalReason || reason,
            operation: indicatorLastSuccessfulOperation,
          }
        );
      } else if (indicatorFinalPhase) {
        setAutoSyncIndicatorResolvedPhase(indicatorFinalPhase, {
          source: AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
          reason: indicatorFinalReason || reason,
          operation: indicatorLastSuccessfulOperation,
        });
      }
    }
  })();
};

/**
 * [新增] 迁移并校验远程数据
 * @param {object} remoteGistObject - 从 Gist 拉取的原始对象
 * @returns {Promise<object>} 返回一个包含 data, version, contentHash, lastUpdated 的规范化对象
 */
// [ARCH-INV-3/INV-4] 远端快照进入本地的唯一入口。
// - 只有经 migrateAndValidateRemoteData 产出的快照带 brand，未 brand 的入参直接抛错，
//   新增同步路径无法绕过校验/合并策略；
// - pull 的普通拉取在边界内合并阅读进度（设备本地进度不被整体覆盖），
//   并在合并结果领先云端时显式产出收敛推送（INV-4），而不是等页面回写偶然触发。
const SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE = "pull_merge_progress";
const SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE = "overwrite";
const SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD = "merged_payload";

const REMOTE_SYNC_SNAPSHOT_BRANDS = new WeakSet();

const isBrandedRemoteSyncSnapshot = (snapshot) =>
  Boolean(
    snapshot &&
      typeof snapshot === "object" &&
      REMOTE_SYNC_SNAPSHOT_BRANDS.has(snapshot)
  );

const getRemoteSnapshotReadProgress = (remoteDataObject) => {
  const data = isObjectRecord(remoteDataObject?.data)
    ? remoteDataObject.data
    : isObjectRecord(remoteDataObject?.full?.data)
      ? remoteDataObject.full.data
      : {};
  return isObjectRecord(data.read_progress) ? data.read_progress : {};
};

const computeReadProgressBusinessFingerprint = (readProgress) =>
  computeSyncBusinessFingerprint(
    projectReadProgressBusinessValue(readProgress)
  );

const applyRemoteSnapshotToLocal = ({
  remoteDataObject = null,
  origin = SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
  localDataObject = null,
  mergedPayload = null,
} = {}) => {
  let normalizedOrigin =
    origin === SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE ||
    origin === SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD
      ? origin
      : SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE;
  if (
    normalizedOrigin === SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD &&
    !isBrandedMergedSyncPayload(mergedPayload)
  ) {
    throw new TypeError(
      "S1 Plus (Sync): 合并载荷必须由 buildMergedReadProgressPayload 产出，禁止直接应用。"
    );
  }
  if (
    normalizedOrigin !== SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD &&
    !isBrandedRemoteSyncSnapshot(remoteDataObject)
  ) {
    throw new TypeError(
      "S1 Plus (Sync): 远端快照必须来自 migrateAndValidateRemoteData，禁止直接应用原始快照。"
    );
  }
  let appliedSnapshot = null;
  let mergedReadProgressChanged = false;
  let mergeFallback = "";
  if (normalizedOrigin === SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD) {
    appliedSnapshot = mergedPayload;
  } else if (normalizedOrigin === SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE) {
    // 只以 migrateAndValidateRemoteData 产出的规范化 data 为准（旧版扁平 gist 也已被
    // 规范化到 data）。full 的原始形状不可信，直接拼 full.data 会误读/清空本地数据。
    const remoteDataRecord = isObjectRecord(remoteDataObject?.data)
      ? remoteDataObject.data
      : null;
    if (!remoteDataRecord) {
      // 头部版本与载荷形状不一致（损坏/手改的 gist）：拒绝应用而不是退回覆盖，
      // 覆盖会把“载荷里缺失的 kind”写成空值，属于数据丢失风险。
      return {
        success: false,
        message:
          "云端载荷形状与版本不一致，已中止应用以保护本地数据（请手动同步检查云端备份）。",
        origin: SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE,
        mergedReadProgressChanged: false,
        mergeFallback: "unsupported_remote_shape",
      };
    } else {
      const localReadProgress = isObjectRecord(
        localDataObject?.data?.read_progress
      )
        ? localDataObject.data.read_progress
        : getReadProgress();
      const remoteReadProgress = isObjectRecord(
        remoteDataRecord.read_progress
      )
        ? remoteDataRecord.read_progress
        : {};
      const mergedReadProgress = mergeReadProgressMaps(
        localReadProgress,
        remoteReadProgress
      );
      mergedReadProgressChanged =
        computeReadProgressBusinessFingerprint(mergedReadProgress) !==
        computeReadProgressBusinessFingerprint(remoteReadProgress);
      appliedSnapshot = {
        ...(isObjectRecord(remoteDataObject.full)
          ? remoteDataObject.full
          : {}),
        // 固定走 v4 读取路径：导入的必须是规范化后的 data，而不是原始 gist 顶层字段。
        version: 5.0,
        data: { ...remoteDataRecord, read_progress: mergedReadProgress },
      };
    }
  }
  if (normalizedOrigin === SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE) {
    appliedSnapshot = remoteDataObject?.full || null;
  }
  if (!appliedSnapshot) {
    return {
      success: false,
      message: "远端快照为空，未应用。",
      origin: normalizedOrigin,
      mergedReadProgressChanged: false,
      mergeFallback,
    };
  }
  const result = importLocalData(JSON.stringify(appliedSnapshot), {
    suppressPostSync: true,
    origin:
      normalizedOrigin === SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD
        ? LOCAL_IMPORT_ORIGIN_MERGED_PAYLOAD
        : LOCAL_IMPORT_ORIGIN_VALIDATED_REMOTE,
  });
  return {
    ...result,
    origin: normalizedOrigin,
    mergedReadProgressChanged,
    mergeFallback,
    appliedSnapshot,
  };
};

const migrateAndValidateRemoteData = async (remoteGistObject) => {
  if (!remoteGistObject || typeof remoteGistObject !== "object") {
    throw new Error("远程数据为空或格式无效");
  }

  let data, version, contentHash, baseContentHash, lastUpdated;
  const syncMeta = normalizeRemoteSyncMeta(remoteGistObject.syncMeta);
  const lastWriter = syncMeta?.lastWriter || null;

  // 场景1: 新版数据结构 (v4.0+)
  if (remoteGistObject.data && remoteGistObject.version >= 4.0) {
    data = remoteGistObject.data;
    version = remoteGistObject.version;
    contentHash = remoteGistObject.contentHash;
    lastUpdated = remoteGistObject.lastUpdated;

    // --- 核心校验逻辑 ---
    const calculatedHash = await calculateDataHash(data);
    if (calculatedHash !== contentHash) {
      throw new Error(
        "云端备份已损坏 (哈希校验失败)，同步已暂停以保护您的本地数据。"
      );
    }

    // [新增 V5] 计算或获取 baseContentHash
    if (remoteGistObject.version >= 5.0 && remoteGistObject.baseContentHash) {
      baseContentHash = remoteGistObject.baseContentHash;
    } else {
      const dataForBaseHash = { ...data };
      delete dataForBaseHash.read_progress;
      baseContentHash = await calculateDataHash(dataForBaseHash);
    }

    // 场景2: 旧版扁平数据结构 (需要迁移)
  } else {
    console.log("S1 Plus: 检测到旧版云端数据格式，将进行自动迁移。");
    version = remoteGistObject.version || 3.2; // 假设旧版版本
    lastUpdated = remoteGistObject.lastUpdated || 0;
    // 从顶层属性中提取数据
    data = {
      settings: remoteGistObject.settings || defaultSettings,
      ...s1pCoreBusinessData.projectForSync({
        source: remoteGistObject,
        compactBookmarksForSync: false,
        compactBlockedPostsForSync: false,
      }),
    };
    // 旧版数据没有哈希，我们计算一个用于后续比较
    contentHash = await calculateDataHash(data);

    // [新增 V5] 为旧数据也计算 baseContentHash
    const dataForBaseHash = { ...data };
    delete dataForBaseHash.read_progress;
    baseContentHash = await calculateDataHash(dataForBaseHash);
  }

  const brandedRemoteSnapshot = {
    data,
    version,
    contentHash,
    baseContentHash,
    lastUpdated,
    syncMeta,
    lastWriter,
    full: remoteGistObject,
  };
  // 唯一写入点：只有本函数能给远端快照打 brand（静态检查锁定 .add 调用次数）。
  REMOTE_SYNC_SNAPSHOT_BRANDS.add(brandedRemoteSnapshot);
  return brandedRemoteSnapshot;
};

const getRemoteSyncExecutionSkipResult = (settingsSnapshot) => {
  if (
    !settingsSnapshot.syncRemoteEnabled ||
    !settingsSnapshot.syncRemoteGistId ||
    !settingsSnapshot.syncRemotePat
  ) {
    return { status: "skipped", reason: "disabled" };
  }

  const conflictPauseState = getActiveAutoSyncConflictPause();
  if (conflictPauseState) {
    return {
      status: "skipped",
      reason: "conflict_paused",
      conflictReason: conflictPauseState.reason || "generic",
      pausedAt: conflictPauseState.timestamp || 0,
    };
  }

  const circuitState = getAutoSyncCircuitState();
  if (circuitState.open) {
    return {
      status: "skipped",
      reason: "circuit_open",
      until: circuitState.until,
    };
  }

  return null;
};

const getAutoSyncCompletionActionDescription = (action = "") => {
  switch (String(action || "").trim()) {
    case "no_change":
      return "本地与远程一致，无需同步";
    case "manual_sync":
      return "手动同步已完成";
    case "pushed":
      return "已推送本地数据到云端";
    case "force_push":
      return "已强制推送本地数据到云端";
    case "manual_push":
      return "已按手动选择推送本地数据到云端";
    case "cleanup_shortcut_push":
      return "已按删除记录捷径推送本地数据到云端";
    case "smart_progress_push":
      return "已推送当前帖子的阅读进度";
    case "pushed_initial":
    case "initial_push_seed":
      return "远程为空，已初始化云端备份";
    case "initial_pull_recover":
      return "已从云端恢复初始化数据";
    case "pulled":
      return "已拉取云端数据并应用到本地";
    case "force_pull":
      return "已强制拉取云端数据并应用到本地";
    case "force_pulled":
      return "已按强制策略拉取云端数据";
    case "manual_pull":
      return "已按手动选择拉取云端数据";
    case "merged_read_progress":
    case "smart_merge_pull":
      return "已合并阅读进度并回写云端";
    case "merge_read_progress":
      return "合并阅读进度并回写云端";
    case "manual_force_push_repair":
      return "已使用本地数据修复云端备份";
    case "probe_gate_blocked":
      return "前台补同步被安全门禁暂缓";
    case "skip_push_on_startup":
      return "启动安全模式暂缓推送，等待手动同步";
    case "skip_push_on_foreground_followup":
      return "前台检查暂缓推送，等待更安全的同步入口";
    default:
      return normalizeSyncDiagnosticText(action, 80) || "已完成";
  }
};

const getAutoSyncCompletionReasonDescription = (reason = "") => {
  switch (String(reason || "").trim()) {
    case "disabled":
      return "远程同步配置未启用或不完整";
    case "conflict_paused":
      return "自动同步已因冲突暂停";
    case "generic":
      return "未提供具体原因";
    case "circuit_open":
      return "连续失败保护开启";
    case "lock_lost":
      return "同步锁失效";
    case "manual_sync_busy":
      return "已有手动同步正在进行";
    case "force_sync_busy":
      return "已有强制同步正在进行";
    case "manual_sync_cancelled":
      return "用户取消了本次手动同步";
    case "manual_override_cancelled":
      return "用户直接拉取/推送已接管";
    case "manual_sync_failed":
      return "手动同步失败";
    case "manual_conflict":
    case "manual_decision_required":
      return "手动同步需要用户决策";
    case "page_load_visible":
      return "页面加载后首次可见";
    case "foreground_resume":
    case "visibilitychange":
    case "visibility":
      return "页面回到前台";
    case "pageshow":
      return "页面显示或从缓存恢复";
    case "visible_poll":
    case "visible_poll_active":
      return "可见页定期检查";
    case "debounced_read_progress":
      return "阅读进度防抖同步";
    case "debounced_local_change":
      return "本地变更防抖同步";
    case "background_retry":
      return "后台同步重试";
    case "pending_recovery":
      return "跨页面遗留变更补发";
    case "not_due":
      return "尚未到计划执行时间";
    case "not_owner":
      return "当前标签页不是共享调度 owner";
    case "stale_generation":
      return "共享调度代次已过期";
    case "no_shared_debounce_state":
      return "共享后台调度状态不存在";
    case "initial_push":
      return "云端为空，准备初始化推送";
    case "startup_lock_unavailable":
      return "启动同步锁被其他标签页占用";
    case "daily_sync_already_completed":
      return "今日每日首次同步已经完成";
    case "startup_auto_sync_cooldown":
      return "启动同步冷却期内已有同步执行过";
    case "foreground_followup_lock_unavailable":
      return "前台补同步锁被其他任务占用";
    case "background_lock_unavailable":
      return "后台同步锁被其他任务占用";
    case "page_unloading":
      return "页面正在离开，未开始新的同步事务";
    case "page_unloading_before_transaction":
      return "页面离开时尚未开始同步事务";
    case "lifecycle_unload_before_lock_verified":
      return "页面离开时锁归属尚未确认，临时锁已取消";
    case "lifecycle_unload_before_transaction":
      return "页面离开时事务尚未开始，临时锁已释放";
    case "lifecycle_unload_running_lock_retained":
      return "页面离开时事务已开始，执行锁保留至收敛或 TTL";
    case "ttl_expired_before_release":
      return "释放时已确认同步锁 TTL 过期";
    case "lock_storage_write_failed":
      return "锁续租存储写入失败";
    case "lock_stage_persist_failed":
      return "同步锁阶段信息写入失败，已清理执行锁";
    case "lock_release_exception":
      return "同步锁释放调用抛出异常，结果未知";
    case "lock_storage_delete_failed":
      return "锁释放存储删除失败";
    case "lock_storage_read_failed":
      return "锁状态读取失败，无法确认是否仍持有";
    case "lock_snapshot_read_failed":
      return "生命周期收尾时读取锁快照失败";
    case "lock_snapshot_read_failed_after_fence":
      return "生命周期栅栏后读取锁快照失败";
    case "lock_cancellation_failed":
      return "生命周期收尾时取消临时锁失败";
    case "awaiting_ownership_verification":
      return "等待锁归属校验完成";
    case "ownership_verification_failed":
      return "锁归属校验失败";
    case "heartbeat_stop_failed":
      return "停止同步锁心跳失败";
    case "after_release_failed":
      return "同步锁后清理失败";
    case "result_handling_failed":
      return "同步结果处理失败";
    case "manual_intent_boundary_failed":
      return "手动同步边界收敛失败";
    case "foreground_check_disabled":
      return "前台自动拉取检查未启用";
    case "probe_in_flight":
      return "已有自动拉取检查正在执行";
    case "foreground_sync_in_flight":
      return "前台补同步正在执行";
    case "followup_retry_pending":
      return "前台补同步正在等待重试窗口";
    case "foreground_soft_block_waiting_for_change":
      return "前台检查已暂缓，等待本地或云端出现新事实";
    case "sync_lock_active":
      return "已有同步锁处于活动状态";
    case "local_cooldown":
      return "本标签页自动拉取检查仍在本地冷却期";
    case "shared_cooldown":
      return "其他标签页刚完成自动拉取检查，仍在共享冷却期";
    case "probe_lock_unavailable":
      return "自动拉取检查锁被其他标签页占用";
    case "remote_updated_at_missing":
      return "云端版本时间缺失，无法判断是否更新";
    case "skipped_active_sync":
      return "已有同步任务正在执行，自动拉取检查已跳过";
    case "skipped_probe_in_flight":
      return "已有自动拉取检查正在执行，本次已跳过";
    case "skipped_probe_lock_unavailable":
      return "自动拉取检查锁被其他标签页占用，本次已跳过";
    case "skipped_followup_retry_pending":
      return "前台补同步正在等待重试窗口，本次已跳过";
    case "skipped_remote_metadata_missing":
      return "云端版本时间缺失，本次已跳过";
    case "foreground_probe_sync_success":
      return "前台探测触发的安全同步成功";
    case "foreground_probe_failure":
      return "前台自动拉取检查失败";
    case "remote_already_synced":
      return "云端版本与本地已同步版本一致";
    case "remote_updated_at_equal_pending_verification":
      return "云端版本时间相同，已安排二次确认";
    case "baseline_synced_after_resync":
      return "本地快照收敛后确认已同步";
    case "hash_equal_after_resync":
      return "本地快照收敛后哈希一致";
    case "remote_changed":
      return "发现云端版本变化";
    case "remote_changed_since_baseline":
      return "云端数据较基线有变化";
    case "read_progress_pending_write":
      return "阅读进度仍有待写入内容";
    case "read_progress_auto_merge":
      return "仅阅读进度存在分歧，可自动合并";
    case "startup_read_progress_only_changed":
      return "启动时仅阅读进度本地较新";
    case "base_hash_equal_without_read_progress":
      return "除阅读进度外数据一致";
    case "base_hash_changed_without_read_progress":
      return "除阅读进度外也有数据变化";
    case "read_progress_sources_only":
      return "待同步来源仅包含阅读进度";
    case "missing_comparable_base_hash":
      return "缺少可比基础哈希";
    case "local_delta_unknown":
      return "本地变更类型未知";
    case "clean_state_fence":
      return "本地与调度状态干净，已由干净状态门禁跳过";
    case "no_pending_auto_sync":
      return "没有待补发的自动同步请求";
    case "sync_not_ready":
      return "远程同步配置未就绪";
    case "already_synced":
      return "已经由较新的同步覆盖";
    case "conflict_newer_than_pending":
      return "冲突状态比待同步请求更新";
    case "background_sync_busy":
      return "后台同步队列仍在执行或等待";
    case "covered_by_shared_debounce":
      return "待同步变更已由共享后台调度覆盖";
    case "covered_by_recovered_shared_debounce_owner":
      return "待同步变更已由恢复后的共享后台调度 owner 覆盖";
    case "local_changed_during_sync":
      return "同步期间检测到本地改动";
    case "local_changed_since_baseline":
      return "本地数据较新，前台检查已暂缓";
    case "local_newer":
    case "timestamp_local_newer":
      return "本地数据比云端新";
    case "remote_newer":
    case "timestamp_remote_newer":
      return "云端数据比本地新";
    case "both_changed_since_baseline":
      return "本地和云端都较基线有变化";
    case "both_changed_since_baseline_by_updated_at":
      return "本地和云端更新时间都晚于基线";
    case "version_conflict":
      return "本地与云端版本存在冲突";
    case "same_machine_write":
      return "同机或同会话刚写入云端";
    case "same_session_write":
      return "同一浏览会话刚写入云端";
    case "same_device_write":
      return "同设备刚写入云端";
    case "external_remote_change":
      return "其他设备或会话写入云端";
    case "not_applicable":
      return "当前结果不需要自动刷新";
    case "foreground_probe_suppressed":
      return "前台探测已抑制刷新";
    case "same_machine_suppressed":
      return "同机写入已抑制刷新";
    case "remote_change_suppressed":
      return "云端变化刷新已抑制";
    case "remote_changed_before_push":
      return "推送前检测到云端版本变化";
    case "remote_changed_before_initial_push":
      return "初始化推送前检测到云端版本变化";
    case "remote_changed_before_cleanup_push":
      return "删除记录捷径推送前检测到云端版本变化";
    case "remote_changed_before_smart_push":
      return "智能阅读进度推送前检测到云端版本变化";
    case "remote_changed_before_manual_push":
      return "手动推送前检测到云端版本变化";
    case "remote_changed_before_repair_push":
      return "修复推送前检测到云端版本变化";
    case "startup_local_newer":
      return "启动时检测到本地数据较新";
    case "startup_conflict":
      return "启动同步冲突";
    case "background_conflict":
      return "后台同步冲突";
    case "auto_conflict_paused":
      return "自动同步冲突暂停";
    default:
      return normalizeSyncDiagnosticText(reason, 120) || "未提供原因";
  }
};

const formatAutoSyncCompletionLogMessage = ({
  outcome = "unknown",
  result = null,
  scopeLabel = "同步检查",
} = {}) => {
  const normalizedResult = isObjectRecord(result) ? result : {};
  const status = String(normalizedResult.status || "").trim();
  const action = String(normalizedResult.action || "").trim();
  const reason = String(normalizedResult.reason || "").trim();
  const completionPrefix = `S1 Plus (Sync): ${
      normalizeSyncDiagnosticText(scopeLabel, 80) || "同步检查"
    }完成`;

  if (status === "success") {
    if (action === "skipped_push_on_startup") {
      const detail = getAutoSyncCompletionReasonDescription(
        reason || "startup_local_newer"
      );
      return `${completionPrefix}：已暂停（${detail}，等待手动同步）。`;
    }
    return `${completionPrefix}：成功（${getAutoSyncCompletionActionDescription(action)}）。`;
  }

  if (status === "failure") {
    const detail =
      normalizeSyncDiagnosticText(normalizedResult.error, 160) ||
      getAutoSyncCompletionReasonDescription(reason);
    return `${completionPrefix}：失败（${detail}）。`;
  }

  if (status === "conflict") {
    return `${completionPrefix}：冲突（${getAutoSyncCompletionReasonDescription(reason)}，已暂停自动同步）。`;
  }

  if (status === "blocked") {
    return `${completionPrefix}：已暂缓（${getAutoSyncCompletionReasonDescription(reason)}）。`;
  }

  if (status === "skipped") {
    if (reason === "background_lock_unavailable" || reason === "sync_lock_unavailable") {
      const detail = normalizedResult.lockReason === "manual_priority_pending"
        ? "本页面有优先手动请求，等待确认或执行"
        : "未取得同步锁，等待后续重试";
      return `S1 Plus (Sync): ${scopeLabel}未执行：${detail}。`;
    }
    if (reason === "lock_lost") {
      const stage = getSyncTraceStageLabel(normalizedResult.stage);
      return `${completionPrefix}：已中止（同步锁失效${stage ? `，阶段：${stage}` : ""}）。`;
    }
    return `${completionPrefix}：已跳过（${getAutoSyncCompletionReasonDescription(reason)}）。`;
  }

  if (status === "unchanged") {
    return `${completionPrefix}：无变化（${getAutoSyncCompletionReasonDescription(reason)}）。`;
  }

  if (status === "changed") {
    const syncRequestResult = isObjectRecord(normalizedResult.syncRequestResult)
      ? normalizedResult.syncRequestResult
      : null;
    let syncActionDescription = "";
    if (syncRequestResult) {
      const followupStatus = String(syncRequestResult.status || "").trim();
      if (followupStatus === "success") {
        syncActionDescription = getAutoSyncCompletionActionDescription(
          syncRequestResult.action || "success"
        );
      } else if (followupStatus === "blocked") {
        syncActionDescription = `后续同步已暂缓：${getAutoSyncCompletionReasonDescription(
            syncRequestResult.reason || syncRequestResult.action || "blocked"
          )}`;
      } else if (followupStatus === "skipped") {
        syncActionDescription = `后续同步已跳过：${getAutoSyncCompletionReasonDescription(
            syncRequestResult.reason || syncRequestResult.action || "skipped"
          )}`;
      } else if (followupStatus === "failure") {
        syncActionDescription = `后续同步失败：${
            normalizeSyncDiagnosticText(syncRequestResult.error, 120) ||
            getAutoSyncCompletionReasonDescription(syncRequestResult.reason)
          }`;
      } else {
        syncActionDescription = getAutoSyncCompletionActionDescription(
          syncRequestResult.action || followupStatus
        );
      }
    }
    return `${completionPrefix}：发现变化（${
        syncActionDescription || getAutoSyncCompletionReasonDescription(reason)
      }）。`;
  }

  if (status === "scheduled") {
    return `${completionPrefix}：已排队（${getAutoSyncCompletionReasonDescription(reason)}）。`;
  }

  if (status === "cleared") {
    return `${completionPrefix}：已清理（${getAutoSyncCompletionReasonDescription(reason)}）。`;
  }

  switch (String(outcome || "").trim()) {
    case "failure":
      return `${completionPrefix}：失败（未拿到明确错误信息）。`;
    case "conflict":
      return `${completionPrefix}：冲突（已暂停自动同步）。`;
    case "lock_lost":
      return `${completionPrefix}：已中止（同步锁失效）。`;
    case "soft_blocked":
      return `${completionPrefix}：已暂缓（等待后续安全处理）。`;
    case "success":
      return `${completionPrefix}：成功（已完成）。`;
    default:
      return `${completionPrefix}：状态未知（未拿到明确结果）。`;
  }
};

const emitSyncCompletionLog = ({
  scope = "sync",
  scopeLabel = "同步检查",
  outcome = "unknown",
  result = null,
  details = {},
  level = "",
} = {}) => {
  const normalizedResult = isObjectRecord(result) ? result : {};
  const status =
    normalizeSyncDiagnosticText(normalizedResult.status, 80) ||
    normalizeSyncDiagnosticText(outcome, 80) ||
    "unknown";
  const message = formatAutoSyncCompletionLogMessage({
    outcome,
    result: normalizedResult,
    scopeLabel,
  });
  const normalizedDetails = sanitizeRecordObject(details);
  const normalizedLevel =
    level ||
    (status === "failure" ? "error" : status === "conflict" ? "warn" : "log");
  return recordSyncTraceEvent("complete", {
    scope,
    status,
    message,
    details: {
      ...normalizedDetails,
      ...normalizedResult,
    },
    level: normalizedLevel,
    consoleMessage: message,
  });
};

// [MODIFIED] 自动同步控制器 (逻辑优化版)
const performAutoSync = async (
  modeOrIsStartupSync = false,
  syncLockMode = null,
  triggerSource = ""
) => {
  const executionOptions = resolveAutoSyncExecutionOptions(
    modeOrIsStartupSync,
    syncLockMode,
    triggerSource
  );
  const syncMode = executionOptions.syncMode;
  const isStartupSync = syncMode === AUTO_SYNC_MODE_STARTUP;
  const settings = getSettings();
  const skipResult = getRemoteSyncExecutionSkipResult(settings);
  if (skipResult) {
    emitSyncCompletionLog({
      scope: "auto_sync",
      scopeLabel: "同步检查",
      outcome: "skipped",
      result: skipResult,
      details: {
        mode: syncMode,
        triggerSource: executionOptions.triggerSource || "",
      },
    });
    return skipResult;
  }

  const resolvedTriggerSource =
    normalizeSyncTriggerSource(executionOptions.triggerSource) ||
    (syncMode === AUTO_SYNC_MODE_STARTUP
      ? SYNC_TRIGGER_SOURCE_DAILY_STARTUP
      : syncMode === AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP
        ? SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME
        : SYNC_TRIGGER_SOURCE_BACKGROUND_PUSH);
  const exportLocalDataOptions = executionOptions.useFreshLocalSnapshot
    ? { useFreshSnapshot: true }
    : {};
  const localSyncDeviceId = getLocalSyncDeviceId(settings);
  // [ARCH-INV-1] 本次同步“覆盖到的内容代数”：在读取待推送内容快照的那一刻抓取。
  // 之后任何写入都会推进代数，从而被判为“未被覆盖”并触发后续同步。
  let coveredLocalContentGeneration = 0;
  const captureCoveredContentGeneration = () => {
    coveredLocalContentGeneration = getLocalContentGeneration();
    return coveredLocalContentGeneration;
  };
  let syncDiagnosticsContext = {
    triggerSource: resolvedTriggerSource,
    localSyncDeviceId,
  };
  const updateSyncDiagnosticsContext = (partial = {}) => {
    syncDiagnosticsContext = {
      ...syncDiagnosticsContext,
      ...partial,
    };
  };
  const assertAutoSyncLockOwned = (stage) => {
    if (!executionOptions.syncLockMode) {
      return;
    }
    assertSyncLockOwned(
      executionOptions.syncLockMode,
      `auto_sync:${syncMode}:${stage}`
    );
  };
  const runWithAutoSyncLockGuard = async (stage, callback) => {
    assertAutoSyncLockOwned(`${stage}:before`);
    const result = await callback();
    assertAutoSyncLockOwned(`${stage}:after`);
    return result;
  };
  let syncOutcome = "unknown";
  let syncCompletionResult = null;
  const rememberSyncCompletionResult = (result) => {
    if (result && typeof result === "object" && !Array.isArray(result)) {
      syncCompletionResult = result;
    }
    return result;
  };
  const asSoftBlockedResult = (reason, extraResult = null) => {
    syncOutcome = "soft_blocked";
    const softBlockState = setForegroundFollowUpSoftBlock({
      reason,
      triggerSource: resolvedTriggerSource,
      triggerReason:
        extraResult && typeof extraResult === "object" ? extraResult.reason : "",
      syncAction:
        extraResult && typeof extraResult === "object"
          ? extraResult.action || ""
          : "",
    });
    recordSyncBlocked(reason, syncMode, "soft", syncDiagnosticsContext);
    const baseResult = {
      status: "blocked",
      blockLevel: "soft",
      blockScope: softBlockState?.scope || FOREGROUND_FOLLOWUP_SOFT_BLOCK_SCOPE_TAB,
      reason,
      softBlockState,
    };
    if (
      extraResult &&
      typeof extraResult === "object" &&
      !Array.isArray(extraResult)
    ) {
      return rememberSyncCompletionResult({ ...baseResult, ...extraResult });
    }
    return rememberSyncCompletionResult(baseResult);
  };
  const shouldRecordSuccessfulSyncTimestamp = (action) =>
    action !== "skipped_push_on_startup" &&
    action !== "skip_push_on_foreground_followup";
  const asSuccessResult = (action, syncBaseline = null, extraResult = null) => {
    syncOutcome = "success";
    if (shouldRecordSuccessfulSyncTimestamp(action)) {
      GM_setValue(LAST_SYNC_TIMESTAMP_KEY, Date.now());
    }
    if (action !== "skipped_push_on_startup") {
      if (syncMode !== AUTO_SYNC_MODE_BACKGROUND) {
        clearPendingAutoSyncRequest();
      }
    }
    // [ARCH-INV-1] 覆盖代数必须在写基线之前确定，并且取“被同步内容所属的代数”。
    // 若默认用写入此刻的代数，同步期间发生的写入会被基线误记为“已覆盖”→ false-clean。
    const effectiveCoveredContentGeneration = (() => {
      const explicit = Number(extraResult?.coveredLocalContentGeneration);
      if (Number.isFinite(explicit) && explicit > 0) {
        return Math.max(0, Math.floor(explicit));
      }
      return Math.max(0, Math.floor(Number(coveredLocalContentGeneration) || 0));
    })();
    if (syncBaseline) {
      // [ARCH-INV-1] 覆盖代数必填：
      // - 推送类动作 = 导出快照时捕获的代数（之后写入不会被吸收）；
      // - 导入类动作 = 导入完成后的代数（基线描述导入内容）。
      const baselineGenerationFromBuilder =
        syncBaseline?.localContentGeneration;
      const baselineCoveredGeneration = isImportBasedSyncAction(action)
        ? baselineGenerationFromBuilder !== null &&
          baselineGenerationFromBuilder !== undefined &&
          Number.isFinite(Number(baselineGenerationFromBuilder))
          ? Number(baselineGenerationFromBuilder)
          : getLocalContentGeneration()
        : effectiveCoveredContentGeneration;
      commitSyncedBaseline({
        syncBaseline,
        coveredContentGeneration: baselineCoveredGeneration,
        reason: action,
      });
    }
    recordSuccessfulRemoteWriteIfNeeded({
      action,
      remoteUpdatedAt:
        extraResult?.remoteUpdatedAt ?? syncBaseline?.remoteUpdatedAt ?? null,
      contentHash:
        extraResult?.contentHash ?? syncBaseline?.contentHash ?? "",
      threadId:
        normalizeNumericId(syncDiagnosticsContext.threadId) ||
        getCurrentThreadId() ||
        "",
      syncMode,
      deviceId: localSyncDeviceId,
      sessionId: SYNC_RUNTIME_SESSION_ID,
    });
    resetAutoSyncFailureState();
    recordSyncSuccess(action, syncMode, {
      ...syncDiagnosticsContext,
      reason:
        extraResult && typeof extraResult === "object" ? extraResult.reason : "",
      remoteWriter:
        extraResult && typeof extraResult === "object"
          ? extraResult.remoteWriter || null
          : null,
    });
    updateLastSyncTimeDisplay();
    const coveredLocalLastUpdated = Math.max(
      normalizeBackgroundSyncDebounceTimestamp(
        extraResult?.coveredLocalLastUpdated
      ),
      normalizeBackgroundSyncDebounceTimestamp(extraResult?.coveredLastModified)
    );
    const baseResult = { status: "success", action };
    if (coveredLocalLastUpdated > 0) {
      baseResult.coveredLocalLastUpdated = coveredLocalLastUpdated;
      baseResult.coveredLastModified = coveredLocalLastUpdated;
    }
    // 覆盖代数由本次同步统一写入，避免每个 action 各自漏传。
    if (effectiveCoveredContentGeneration > 0) {
      baseResult.coveredLocalContentGeneration = effectiveCoveredContentGeneration;
    }
    if (
      extraResult &&
      typeof extraResult === "object" &&
      !Array.isArray(extraResult)
    ) {
      return rememberSyncCompletionResult({ ...baseResult, ...extraResult });
    }
    return rememberSyncCompletionResult(baseResult);
  };
  const asConflictResult = (reason, extraDiagnosticsContext = {}) => {
    syncOutcome = "conflict";
    clearPendingAutoSyncRequest();
    resetAutoSyncFailureState();
    recordSyncConflict(reason, syncMode, {
      ...syncDiagnosticsContext,
      ...extraDiagnosticsContext,
    });
    updateLastSyncTimeDisplay();
    return rememberSyncCompletionResult({ status: "conflict", reason });
  };

  // 在进入自动同步临界区前，先执行一次本地旧数据结构迁移。
  // 这样可以避免“迁移写入发生在同步中，导致同时间戳内容变化”的假冲突。
  getUserTags();
  getTitleFilterRules();
  migrateLegacyReadProgressData();

  syncDirtyDuringSync = false;
  syncDirtyNeedsFollowUpSync = false;
  syncDirtyTimestamp = 0;
  isInitialSyncInProgress = true;
  recordSyncAttempt(syncMode, resolvedTriggerSource);
  console.log(`S1 Plus (Sync): 启动同步检查... (模式: ${syncMode})`);
  recordSyncTraceEvent("auto_sync_start", {
    scope: "auto_sync",
    status: "running",
    message: "自动同步检查开始",
    details: {
      mode: syncMode,
      triggerSource: resolvedTriggerSource,
      lockMode: executionOptions.syncLockMode || "",
      useFreshLocalSnapshot: executionOptions.useFreshLocalSnapshot === true,
    },
  });

  try {
    recordSyncTraceEvent("auto_sync_fetch_remote", {
      scope: "auto_sync",
      status: "running",
      message: "正在读取云端同步数据",
      details: { mode: syncMode, triggerSource: resolvedTriggerSource },
    });
    const { data: rawRemoteData, meta: remoteMeta } =
      await runWithAutoSyncLockGuard("fetch_remote_data", () =>
        fetchRemoteData()
      );
    recordSyncTraceEvent("auto_sync_fetch_remote_done", {
      scope: "auto_sync",
      status: "running",
      message: "云端同步数据读取完成",
      details: {
        mode: syncMode,
        remoteEmpty: Object.keys(rawRemoteData).length === 0,
        remoteUpdatedAt: remoteMeta?.updatedAt || "",
        fileTruncated: remoteMeta?.fileTruncated === true,
      },
    });
    if (Object.keys(rawRemoteData).length === 0) {
      console.log(`S1 Plus (Sync): 远程为空，推送本地数据...`);
      recordSyncTraceEvent("auto_sync_decision", {
        scope: "auto_sync",
        status: "running",
        message: "同步决策：云端为空，准备初始化推送",
        details: {
          mode: syncMode,
          action: "pushed_initial",
          remoteUpdatedAt: remoteMeta?.updatedAt || "",
        },
      });
      setAutoSyncIndicatorActiveOperation(AUTO_SYNC_INDICATOR_OPERATION_PUSH, {
        source: resolvedTriggerSource,
        reason: "initial_push",
      });
      // 同上：先抓代数，再在同一 tick 内读取快照。
      captureCoveredContentGeneration();
      const localData = await runWithAutoSyncLockGuard(
        "export_local_data_initial_push",
        () => exportLocalDataObject(exportLocalDataOptions)
      );
      updateSyncDiagnosticsContext({
        localHash: shortHashForLog(localData.contentHash),
        baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
      });
      const pushResult = await runWithAutoSyncLockGuard(
        "push_initial_data",
        () =>
          pushRemoteData(localData, {
            expectedRemoteUpdatedAt: remoteMeta.updatedAt,
            writerContext: {
              action: "pushed_initial",
              syncMode,
              threadId: getCurrentThreadId() || "",
            },
            settingsSnapshot: settings,
          })
      );
      GM_setValue("s1p_last_sync_timestamp", Date.now());
      return asSuccessResult(
        "pushed_initial",
        buildSyncBaselineStateForDataPair({
          localDataObject: localData,
          remoteUpdatedAt: pushResult?.updatedAt || null,
        }),
        {
          remoteUpdatedAt: pushResult?.updatedAt || null,
          remoteWriter: pushResult?.writerMetadata || null,
          coveredLocalLastUpdated: localData.lastUpdated,
        }
      );
    }

    const remote = await runWithAutoSyncLockGuard(
      "validate_remote_data",
      () => migrateAndValidateRemoteData(rawRemoteData)
    );
    // [ARCH-INV-1] 必须在同一 tick 内、读取快照之前抓取代数。
    // exportLocalDataObject 内部在克隆内容之后还有 await（哈希计算），
    // 若等它返回再抓，期间的写入会让“覆盖代数”比被推送的内容更新 → false-clean。
    captureCoveredContentGeneration();
    const localDataObject = await runWithAutoSyncLockGuard(
      "export_local_data",
      () => exportLocalDataObject(exportLocalDataOptions)
    );
    const localDeltaClassification = classifyLocalSyncDelta({
      localDataObject,
      remoteDataObject: remote,
    });
    const recentRemoteWriteMatch = resolveRecentRemoteWriteMatch({
      remoteUpdatedAt: remoteMeta.updatedAt,
      remoteWriter: remote.lastWriter,
      settingsSnapshot: settings,
    });
    const recentRemoteWriteResultContext =
      buildRecentRemoteWriteResultContext(recentRemoteWriteMatch);
    const recentRemoteWriteMatchKind =
      getRemoteWriteMatchKind(recentRemoteWriteMatch);
    const sameMachineRemoteWriteKind =
      getSameMachineRemoteWriteKind(recentRemoteWriteMatch);
    updateSyncDiagnosticsContext({
      localHash: shortHashForLog(localDataObject.contentHash),
      remoteHash: shortHashForLog(remote.contentHash),
      baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
      cleanupInfo: getPendingCleanupInfo(),
      threadId: getCurrentThreadId() || "",
      remoteWriter: recentRemoteWriteMatch.remoteWriter,
    });

    const versionDecision = decideSyncActionByVersion({
      localDataObject,
      remoteDataObject: remote,
      remoteUpdatedAt: remoteMeta.updatedAt,
      syncMode,
      forcePullOnStartup: settings.syncForcePullOnStartup,
      localDeltaClassification,
    });
    const syncAction = versionDecision.action;
    recordSyncTraceEvent("auto_sync_decision", {
      scope: "auto_sync",
      status: "running",
      message: "同步决策完成",
      details: {
        mode: syncMode,
        triggerSource: resolvedTriggerSource,
        action: syncAction,
        reason: versionDecision.reason || "",
        localHash: shortHashForLog(localDataObject.contentHash),
        remoteHash: shortHashForLog(remote.contentHash),
        baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
        localUpdatedAt: localDataObject.lastUpdated || 0,
        remoteUpdatedAt: remoteMeta.updatedAt || "",
        remoteChangeKind: recentRemoteWriteMatchKind,
        ...getLocalSyncDeltaTraceDetails(localDeltaClassification),
      },
    });
    const indicatorOperationForAction =
      getAutoSyncIndicatorOperationFromSyncAction(syncAction);
    if (indicatorOperationForAction) {
      setAutoSyncIndicatorActiveOperation(indicatorOperationForAction, {
        source: resolvedTriggerSource,
        reason: versionDecision.reason || syncAction,
      });
    }
    const guardAgainstDirtyPullOverwrite = (stage) => {
      if (!syncDirtyNeedsFollowUpSync) {
        return null;
      }
      console.warn(
        "S1 Plus (Sync): 同步期间检测到本地改动，已取消自动拉取以避免覆盖本地更改。",
        {
          stage,
          mode: syncMode,
        }
      );
      assertAutoSyncLockOwned(`return_${stage}_dirty_guard`);
      if (isStartupSync) {
        return asSuccessResult("skipped_push_on_startup", null, {
          reason: "local_changed_during_sync",
        });
      }
      if (syncMode === AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP) {
        return asSoftBlockedResult("local_changed_during_sync", {
          reason: "local_changed_during_sync",
          action: "foreground_followup_dirty_guard",
        });
      }
      return asConflictResult("local_changed_during_sync");
    };
    const mergeReadProgressAndPush = async ({
      reason = "",
      message = "开始自动合并阅读进度并回写云端",
    } = {}) => {
      const mergeReason =
        reason || versionDecision.reason || "read_progress_auto_merge";
      console.warn(
        "S1 Plus (Sync): 检测到仅阅读进度分歧，正在执行自动合并并回写云端。"
      );
      recordSyncTraceEvent("auto_sync_action_start", {
        scope: "auto_sync",
        status: "running",
        message,
        details: {
          mode: syncMode,
          action: "merged_read_progress",
          reason: mergeReason,
          ...getLocalSyncDeltaTraceDetails(localDeltaClassification),
        },
      });
      setAutoSyncIndicatorActiveOperation(AUTO_SYNC_INDICATOR_OPERATION_PUSH, {
        source: resolvedTriggerSource,
        reason: "read_progress_auto_merge",
      });
      const { payload: mergedPayload, contentHash: mergedContentHash } =
        await runWithAutoSyncLockGuard(
          "build_merged_read_progress_payload",
          () => buildMergedReadProgressPayload(localDataObject, remote)
        );

      const pushResult = await runWithAutoSyncLockGuard(
        "push_merged_read_progress",
        () =>
          pushRemoteData(mergedPayload, {
            expectedRemoteUpdatedAt: remoteMeta.updatedAt,
            writerContext: {
              action: "merged_read_progress",
              syncMode,
              threadId: getCurrentThreadId() || "",
            },
            settingsSnapshot: settings,
          })
      );
      assertAutoSyncLockOwned("apply_merged_payload");
      applyRemoteSnapshotToLocal({
        origin: SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
        mergedPayload,
      });
      GM_setValue("s1p_last_sync_timestamp", Date.now());
      const result = asSuccessResult(
        "merged_read_progress",
        buildSyncBaselineStateForDataPair({
          localDataObject: mergedPayload,
          remoteUpdatedAt: pushResult?.updatedAt || null,
        }),
        {
          reason: mergeReason,
          remoteUpdatedAt: pushResult?.updatedAt || null,
          ...recentRemoteWriteResultContext,
          remoteWriter:
            recentRemoteWriteResultContext.remoteWriter ||
            pushResult?.writerMetadata ||
            null,
          appliedRemoteWriter: pushResult?.writerMetadata || null,
          coveredLocalLastUpdated: localDataObject.lastUpdated,
          localChangeKind:
            localDeltaClassification.kind || LOCAL_SYNC_DELTA_KIND_UNKNOWN,
          localDeltaReason:
            localDeltaClassification.reason || "local_delta_unknown",
        }
      );
      if (syncMode !== AUTO_SYNC_MODE_BACKGROUND) {
        result.backgroundSchedulerCleanup = pendingDirtyScheduler.complete(result);
        recordBackgroundSchedulerCleanupDiagnostics({
          cleanupResult: result.backgroundSchedulerCleanup,
        });
      }
      return result;
    };

    // --- 执行阶段 ---
    switch (syncAction) {
      case "no_change":
        console.log(`S1 Plus (Sync): 本地与远程数据哈希一致，无需同步。`);
        assertAutoSyncLockOwned("return_no_change");
        return asSuccessResult(
          "no_change",
          buildSyncBaselineStateForDataPair({
            localDataObject,
            remoteDataObject: remote,
            remoteUpdatedAt: remoteMeta.updatedAt || null,
          }),
          {
            reason: versionDecision.reason || "hash_equal",
            remoteUpdatedAt: remoteMeta.updatedAt || null,
            remoteChangeKind: recentRemoteWriteMatchKind,
            foregroundRefreshSuppressReason: sameMachineRemoteWriteKind
              ? "same_machine_hash_equal"
              : "hash_equal_after_resync",
            ...recentRemoteWriteResultContext,
            coveredLocalLastUpdated: localDataObject.lastUpdated,
          }
        );

      case "force_pull":
        console.log(
          `S1 Plus (Sync): 检测到启动时强制拉取已开启，将使用云端数据覆盖本地。`
        );
        recordSyncTraceEvent("auto_sync_action_start", {
          scope: "auto_sync",
          status: "running",
          message: "开始强制应用云端数据",
          details: {
            mode: syncMode,
            action: "force_pull",
            remoteUpdatedAt: remoteMeta.updatedAt || "",
          },
        });
        {
          const dirtyGuardResult = guardAgainstDirtyPullOverwrite("force_pull");
          if (dirtyGuardResult) {
            return dirtyGuardResult;
          }
        }
        assertAutoSyncLockOwned("apply_force_pull_remote_data");
        applyRemoteSnapshotToLocal({
          remoteDataObject: remote,
          origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
        });
        const forcePullSyncBaseline = await runWithAutoSyncLockGuard(
          "export_imported_local_data_after_force_pull",
          () =>
            buildImportedSyncBaselineState({
              remoteDataObject: remote,
              remoteUpdatedAt: remoteMeta.updatedAt || null,
              exportOptions: exportLocalDataOptions,
            })
        );
        GM_setValue("s1p_last_sync_timestamp", Date.now());
        return asSuccessResult(
          "force_pulled",
          forcePullSyncBaseline,
          {
            reason: versionDecision.reason || "force_pull",
            remoteUpdatedAt: remoteMeta.updatedAt || null,
            ...recentRemoteWriteResultContext,
            coveredLocalLastUpdated: localDataObject.lastUpdated,
          }
        );

      case "pull":
        console.log(`S1 Plus (Sync): 远程数据比本地新，正在后台应用...`);
        recordSyncTraceEvent("auto_sync_action_start", {
          scope: "auto_sync",
          status: "running",
          message: "开始拉取并应用云端数据",
          details: {
            mode: syncMode,
            action: "pull",
            remoteUpdatedAt: remoteMeta.updatedAt || "",
          },
        });
        {
          const dirtyGuardResult = guardAgainstDirtyPullOverwrite("pull");
          if (dirtyGuardResult) {
            return dirtyGuardResult;
          }
        }
        assertAutoSyncLockOwned("apply_pull_remote_data");
        const pullApplyResult = applyRemoteSnapshotToLocal({
          remoteDataObject: remote,
          origin: SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE,
          localDataObject,
        });
        if (pullApplyResult.success !== true) {
          if (pullApplyResult.mergeFallback) {
            recordSyncTraceEvent("auto_sync_pull_merge_rejected", {
              scope: "auto_sync",
              status: "failure",
              message: "远端载荷形状不支持合并，已拒绝应用以保护本地数据",
              details: {
                mode: syncMode,
                reason: pullApplyResult.mergeFallback,
                remoteUpdatedAt: remoteMeta.updatedAt || "",
              },
            });
          }
          // 应用失败时必须中止，不能继续记录“云端内容”基线并登记回写任务，
          // 否则下一轮会拿未应用的本地快照覆盖云端。
          throw new Error(
            pullApplyResult.message || "应用云端数据失败，已中止本次拉取。"
          );
        }
        // [ARCH-INV-4] 合并式拉取保留了领先云端的本机阅读进度：基线记录“云端内容”，
        // 派生需求会显式产出 push；同时在这里直接排队一次收敛推送，不依赖页面回写。
        const pullSyncBaseline = pullApplyResult.mergedReadProgressChanged
          ? buildSyncBaselineStateForDataPair({
              localDataObject: remote,
              remoteDataObject: remote,
              remoteUpdatedAt: remoteMeta.updatedAt || null,
            })
          : await runWithAutoSyncLockGuard(
              "export_imported_local_data_after_pull",
              () =>
                buildImportedSyncBaselineState({
                  remoteDataObject: remote,
                  remoteUpdatedAt: remoteMeta.updatedAt || null,
                  exportOptions: exportLocalDataOptions,
                })
            );
        GM_setValue("s1p_last_sync_timestamp", Date.now());
        const pullResult = asSuccessResult(
          "pulled",
          pullSyncBaseline,
          {
            reason: versionDecision.reason || "pull",
            remoteUpdatedAt: remoteMeta.updatedAt || null,
            ...recentRemoteWriteResultContext,
            coveredLocalLastUpdated: localDataObject.lastUpdated,
          }
        );
        if (pullApplyResult.mergedReadProgressChanged) {
          // [ARCH-INV-4] 收敛推送必须“可跨刷新存活”：asSuccessResult 已经清掉旧的
          // pending 请求，这里在它之后重新登记**持久化**的 pending + 共享调度，
          // 而不是只排一个内存计时器（页面 3.2s 后自动刷新会把它带走）。
          //
          // 同时必须推进本地内容代数：这一步之后“本地内容(合并结果) ≠ 基线(云端内容)”
          // 是一个事实，若代数仍与基线相等，清洁门禁会把它判成干净并跳过回写。
          bumpLocalContentGeneration();
          const mergedLastModified =
            Number(GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0)) || Date.now();
          const outboundSchedule = debouncedTriggerRemoteSyncPush({
            source: "read_progress",
            lastModified: mergedLastModified,
            threadId: getCurrentThreadId() || "",
          });
          recordSyncTraceEvent("auto_sync_merge_pull_outbound", {
            scope: "auto_sync",
            status: "scheduled",
            message: "合并式拉取保留了本机阅读进度，已登记持久化回写任务",
            details: {
              mode: syncMode,
              action: "merged_read_progress_outbound",
              remoteUpdatedAt: remoteMeta.updatedAt || null,
              outboundStatus: outboundSchedule?.status || "",
              outboundReason: outboundSchedule?.reason || "",
            },
          });
        }
        return pullResult;

      case "merge_read_progress":
        recordSyncTraceEvent("auto_sync_read_progress_local_newer", {
          scope: "auto_sync",
          status: "running",
          message: "启动同步检测到仅阅读进度本地较新，转入自动合并",
          details: {
            mode: syncMode,
            action: syncAction,
            reason: versionDecision.reason || "startup_read_progress_only_changed",
            ...getLocalSyncDeltaTraceDetails(localDeltaClassification),
          },
        });
        return await mergeReadProgressAndPush({
          reason: versionDecision.reason || "startup_read_progress_only_changed",
          message: "开始自动合并启动期阅读进度并回写云端",
        });

      case "skip_push_on_startup":
        console.warn(
          `S1 Plus (Sync): 启动同步检测到本地数据较新，已跳过自动推送以确保数据安全。如有需要，请手动同步。`
        );
        recordSyncTraceEvent("auto_sync_safety_pause", {
          scope: "auto_sync",
          status: "success",
          message: "启动安全同步检测到本地较新，等待手动同步",
          details: {
            mode: syncMode,
            action: "skipped_push_on_startup",
            reason: versionDecision.reason || "startup_local_newer",
          },
        });
        assertAutoSyncLockOwned("return_skip_push_on_startup");
        return asSuccessResult("skipped_push_on_startup");

      case "skip_push_on_foreground_followup":
        console.warn(
          "S1 Plus (Sync): 前台 follow-up 命中本地较新，已记录为当前标签页 soft block，不升级为全局暂停。",
          {
            reason: versionDecision.reason || "local_changed_since_baseline",
            triggerSource: resolvedTriggerSource,
          }
        );
        recordSyncTraceEvent("auto_sync_soft_block", {
          scope: "auto_sync",
          status: "blocked",
          message: "前台补同步检测到本地较新，已软阻断",
          details: {
            mode: syncMode,
            action: "skip_push_on_foreground_followup",
            reason: versionDecision.reason || "local_changed_since_baseline",
            triggerSource: resolvedTriggerSource,
          },
        });
        assertAutoSyncLockOwned("return_skip_push_on_foreground_followup");
        return asSoftBlockedResult(
          versionDecision.reason || "local_changed_since_baseline",
          {
            action: "skip_push_on_foreground_followup",
          }
        );

      case "push":
        console.log(`S1 Plus (Sync): 本地数据比远程新，正在后台推送...`);
        recordSyncTraceEvent("auto_sync_action_start", {
          scope: "auto_sync",
          status: "running",
          message: "开始推送本地数据到云端",
          details: {
            mode: syncMode,
            action: "push",
            localHash: shortHashForLog(localDataObject.contentHash),
            remoteUpdatedAt: remoteMeta.updatedAt || "",
          },
        });
        {
          const pushResult = await runWithAutoSyncLockGuard(
            "push_latest_local_data",
            () =>
              pushRemoteData(localDataObject, {
                expectedRemoteUpdatedAt: remoteMeta.updatedAt,
                writerContext: {
                  action: "pushed",
                  syncMode,
                  threadId: getCurrentThreadId() || "",
                },
                settingsSnapshot: settings,
              })
          );
          GM_setValue("s1p_last_sync_timestamp", Date.now());
          return asSuccessResult(
            "pushed",
            // [ARCH-INV-1] 基线必须描述“真正推出去的快照”，而不是推送期间又被改动的实时快照。
            buildSyncBaselineStateForDataPair({
              localDataObject,
              remoteUpdatedAt: pushResult?.updatedAt || null,
            }),
            {
              remoteUpdatedAt: pushResult?.updatedAt || null,
              remoteWriter: pushResult?.writerMetadata || null,
              coveredLocalLastUpdated: localDataObject.lastUpdated,
            }
          );
        }

      case "conflict":
        console.warn("S1 Plus (Sync): 冲突判定明细", {
          reason: versionDecision.reason || "version_conflict",
          localHash: shortHashForLog(localDataObject.contentHash),
          remoteHash: shortHashForLog(remote.contentHash),
          baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
          localBaseHash: shortHashForLog(localDataObject.baseContentHash),
          remoteBaseHash: shortHashForLog(remote.baseContentHash),
          remoteUpdatedAt: remoteMeta.updatedAt || "n/a",
        });
        recordSyncTraceEvent("auto_sync_conflict_analysis", {
          scope: "auto_sync",
          status: "running",
          message: "进入自动同步冲突分析",
          details: {
            mode: syncMode,
            reason: versionDecision.reason || "version_conflict",
            localHash: shortHashForLog(localDataObject.contentHash),
            remoteHash: shortHashForLog(remote.contentHash),
            baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
            localBaseHash: shortHashForLog(localDataObject.baseContentHash),
            remoteBaseHash: shortHashForLog(remote.baseContentHash),
            remoteUpdatedAt: remoteMeta.updatedAt || "",
          },
        });
        {
          const isBothChangedReason =
            versionDecision.reason === "both_changed_since_baseline" ||
            versionDecision.reason === "both_changed_since_baseline_by_updated_at";
          let canAutoMergeReadProgress = false;
          if (isBothChangedReason) {
            const directBaseHashMatch =
              localDataObject.baseContentHash &&
              remote.baseContentHash &&
              localDataObject.baseContentHash === remote.baseContentHash;
            if (directBaseHashMatch) {
              canAutoMergeReadProgress = true;
            } else {
              const localComparableHash = await runWithAutoSyncLockGuard(
                "calc_local_comparable_hash",
                () =>
                  calculateComparableBaseHashWithoutReadProgress(
                    localDataObject.data
                  )
              );
              const remoteComparableHash = await runWithAutoSyncLockGuard(
                "calc_remote_comparable_hash",
                () =>
                  calculateComparableBaseHashWithoutReadProgress(remote.data)
              );
              canAutoMergeReadProgress =
                localComparableHash === remoteComparableHash;
              console.warn("S1 Plus (Sync): 冲突可比哈希判定", {
                localComparableHash: shortHashForLog(localComparableHash),
                remoteComparableHash: shortHashForLog(remoteComparableHash),
                canAutoMergeReadProgress,
              });
            }
          }

          if (!canAutoMergeReadProgress) {
            const sameMachineConflictKind = getSameMachineRemoteWriteKind(
              recentRemoteWriteResultContext
            );
            const shouldAnnotateSameMachineConflict =
              isBothChangedReason && sameMachineConflictKind;
            if (shouldAnnotateSameMachineConflict) {
              console.warn(
                "S1 Plus (Sync): 同设备/同会话归因冲突，自动同步仍暂停等待手动处理。",
                {
                  sameDevice:
                    recentRemoteWriteResultContext.sameDeviceRemoteWrite === true,
                  sameSession:
                    recentRemoteWriteResultContext.sameSessionRemoteWrite === true,
                  remoteWriter: recentRemoteWriteResultContext.remoteWriter,
                  localHash: shortHashForLog(localDataObject.contentHash),
                  remoteHash: shortHashForLog(remote.contentHash),
                  baselineHash: shortHashForLog(
                    getSyncBaselineState()?.contentHash
                  ),
                  localBaseHash: shortHashForLog(localDataObject.baseContentHash),
                  remoteBaseHash: shortHashForLog(remote.baseContentHash),
                }
              );
            }
            console.warn(
              `S1 Plus (Sync): 检测到同步冲突 (${versionDecision.reason})，自动同步已暂停。请手动同步以解决冲突。`
            );
            assertAutoSyncLockOwned("return_conflict");
            return asConflictResult(
              versionDecision.reason || "version_conflict",
              shouldAnnotateSameMachineConflict
                ? {
                    syncResultCode: `same_machine_conflict:${
                        versionDecision.reason || "version_conflict"
                      }`,
                    syncBlockReason: `same_machine_conflict:${
                        sameMachineConflictKind
                      }`,
                  }
                : {}
            );
          }

          return await mergeReadProgressAndPush({
            reason: versionDecision.reason || "read_progress_auto_merge",
          });
        }
    }
  } catch (error) {
    if (error?.code === REMOTE_VERSION_CONFLICT_CODE) {
      console.warn("S1 Plus (Sync): 推送前检测到远端版本变更，已转为冲突处理。");
      return asConflictResult("remote_changed_before_push");
    }
    if (error?.code === SYNC_LOCK_LOST_CODE) {
      syncOutcome = "lock_lost";
      console.warn("S1 Plus (Sync): 同步锁失效，当前任务已中止。", {
        mode: error?.syncLockMode || syncLockMode || syncMode,
        stage: error?.syncLockStage || "unknown",
      });
      return rememberSyncCompletionResult({
        status: "skipped",
        reason: "lock_lost",
        mode: error?.syncLockMode || syncLockMode || syncMode,
        stage: error?.syncLockStage || "unknown",
      });
    }
    if (error?.code === REMOTE_SYNC_CANCELLED_CODE) {
      syncOutcome = "cancelled";
      console.warn("S1 Plus (Sync): 同步请求已被用户直接拉取/推送取消。", {
        mode: syncMode,
        triggerSource: resolvedTriggerSource,
        reason: error.cancelReason || "",
      });
      return rememberSyncCompletionResult({
        status: "skipped",
        reason: "manual_override_cancelled",
        mode: syncMode,
      });
    }
    syncOutcome = "failure";
    console.error("S1 Plus: 自动同步失败:", error);
    recordSyncFailure(error.message, syncMode, syncDiagnosticsContext);
    const failureState = registerAutoSyncFailure(syncMode);
    updateLastSyncTimeDisplay();
    const failureResult = {
      status: "failure",
      error: error.message,
      failureState,
    };
    if (s1pIsRemoteSyncCredentialRejectionError(error)) {
      failureResult.retryable = false;
    }
    return rememberSyncCompletionResult(failureResult);
  } finally {
    isInitialSyncInProgress = false;
    if (syncOutcome === "conflict") {
      // 冲突时不应继续自动补同步，否则会在同一轮 drain 中反复触发冲突。
      hasPendingBackgroundSync = false;
      clearPendingAutoSyncRequest();
      syncDirtyDuringSync = false;
      syncDirtyNeedsFollowUpSync = false;
      syncDirtyTimestamp = 0;
      console.log(
        "S1 Plus (Sync): 冲突状态下已清空自动补同步队列，等待手动同步解决冲突。"
      );
    } else if (syncOutcome === "lock_lost") {
      console.warn("S1 Plus (Sync): 由于锁失效，当前自动同步已提前终止。");
    } else if (syncDirtyDuringSync) {
      const currentLastModified = GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0);
      const nextDirtyLastModified = Math.max(
        syncDirtyTimestamp || Date.now(),
        currentLastModified + 1
      );
      GM_setValue(
        LAST_LOCAL_MODIFIED_KEY,
        nextDirtyLastModified
      );
      if (syncDirtyNeedsFollowUpSync) {
        requestBackgroundSyncRun("dirty_during_sync", 300);
        console.log(
          "S1 Plus (Sync): 检测到同步期间的本地变更，已自动加入补同步队列。"
        );
      } else {
        console.log(
          "S1 Plus (Sync): 检测到同步期间仅时间戳修正，本轮不触发补同步。"
        );
      }
    }
    syncDirtyDuringSync = false;
    syncDirtyNeedsFollowUpSync = false;
    syncDirtyTimestamp = 0;
    emitSyncCompletionLog({
      scope: "auto_sync",
      scopeLabel: "同步检查",
      outcome: syncOutcome,
      result: syncCompletionResult,
      details: {
        mode: syncMode,
        triggerSource: resolvedTriggerSource,
      },
    });
  }
};

const finalizeStartupRunningSyncResult = (result, policy = {}) => {
  if (!result || typeof result !== "object") {
    return result;
  }
  const dailyDate = String(policy.dailyDate || "").trim();
  if (dailyDate) {
    if (
      result.status === "success" &&
      result.action !== "skipped_push_on_startup"
    ) {
      markDailyStartupSyncCompletedForToday(dailyDate);
    } else if (
      shouldClearDeferredStartupSyncOnResult(
        result,
        policy.shouldResumeDeferredStartupSync === true
      )
    ) {
      clearDeferredStartupSyncRequest();
    }
  }
  if (
    policy.refreshStartupAutoSyncCooldown === true &&
    shouldRefreshStartupAutoSyncCooldown(result)
  ) {
    GM_setValue(STARTUP_AUTO_SYNC_LAST_TS_KEY, Date.now());
  }
  return result;
};

const runStartupModeAutoSyncCheck = async (options = {}) => {
  const {
    acquireStartupSyncLock: acquireStartupSyncLockFn = acquireStartupSyncLock,
    startStartupSyncLockHeartbeat:
      startStartupSyncLockHeartbeatFn = startStartupSyncLockHeartbeat,
    stopStartupSyncLockHeartbeat:
      stopStartupSyncLockHeartbeatFn = stopStartupSyncLockHeartbeat,
    releaseStartupSyncLock: releaseStartupSyncLockFn = releaseStartupSyncLock,
    performAutoSync: performAutoSyncFn = performAutoSync,
    lockUnavailableResult = {
      status: "skipped",
      reason: "startup_lock_unavailable",
    },
    triggerSource = "",
    onLockUnavailable,
    beforePerform,
    onBeforePerform,
    completionPolicy = null,
    onAfterRelease,
  } = options;
  return runRunningSync({
    mode: SYNC_LOCK_MODE_STARTUP,
    lockAdapter: {
      acquire: acquireStartupSyncLockFn,
      startHeartbeat: startStartupSyncLockHeartbeatFn,
      stopHeartbeat: stopStartupSyncLockHeartbeatFn,
      release: releaseStartupSyncLockFn,
    },
    lockUnavailableResult,
    onLockUnavailable: async () => {
      if (typeof onLockUnavailable === "function") {
        await onLockUnavailable();
      }
      emitSyncCompletionLog({
        scope: "startup_auto_sync",
        scopeLabel: "每日首次同步",
        outcome: "skipped",
        result: lockUnavailableResult,
        details: { triggerSource },
      });
    },
    runTransaction: async () => {
      recordSyncTraceEvent("startup_lock_acquired", {
        scope: "startup_auto_sync",
        status: "running",
        message: "每日首次同步已取得启动同步锁",
        details: { triggerSource },
      });
      if (typeof beforePerform === "function") {
        const beforePerformResult = await beforePerform();
        if (
          beforePerformResult &&
          typeof beforePerformResult === "object" &&
          beforePerformResult.skip === true
        ) {
          const skipResult = finalizeStartupRunningSyncResult(
            beforePerformResult.result,
            completionPolicy || {}
          );
          emitSyncCompletionLog({
            scope: "startup_auto_sync",
            scopeLabel: "每日首次同步",
            outcome: skipResult?.status || "skipped",
            result: skipResult,
            details: {
              triggerSource,
              beforePerformReason: beforePerformResult.reason || "",
            },
          });
          return skipResult;
        }
      }

      if (typeof onBeforePerform === "function") {
        await onBeforePerform();
      }
      const result = await performAutoSyncFn(
        true,
        SYNC_LOCK_MODE_STARTUP,
        normalizeSyncTriggerSource(triggerSource) ||
          SYNC_TRIGGER_SOURCE_DAILY_STARTUP
      );
      return finalizeStartupRunningSyncResult(
        result,
        completionPolicy || {}
      );
    },
    afterRelease: async () => {
      recordSyncTraceEvent("startup_lock_released", {
        scope: "startup_auto_sync",
        status: "released",
        message: "每日首次同步已释放启动同步锁",
        details: { triggerSource },
      });
      if (typeof onAfterRelease === "function") {
        await onAfterRelease();
      }
    },
  });
};

const runStartupModeAutoSyncCheckWithIndicator = async ({
  source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
  reason = "",
  onIndicatorStart,
  startupOptions = {},
} = {}) => {
  const resolvedSource =
    normalizeAutoSyncIndicatorSource(source) ||
    AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
  const normalizedReason = normalizeAutoSyncIndicatorReason(reason);
  const startupOnBeforePerform = startupOptions.onBeforePerform;
  let indicatorCycleToken = "";
  let result = null;

  try {
    result = await runStartupModeAutoSyncCheck({
      ...startupOptions,
      triggerSource: resolvedSource,
      onBeforePerform: async () => {
        indicatorCycleToken = startAutoSyncIndicatorCycle(resolvedSource, {
          reason: normalizedReason,
          operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
        });
        if (typeof onIndicatorStart === "function") {
          await onIndicatorStart();
        }
        if (typeof startupOnBeforePerform === "function") {
          await startupOnBeforePerform();
        }
      },
    });
  } catch (error) {
    if (indicatorCycleToken) {
      finishAutoSyncIndicatorCycle(
        indicatorCycleToken,
        AUTO_SYNC_INDICATOR_PHASE_FAILURE,
        {
          source: resolvedSource,
          reason: normalizedReason,
        }
      );
    }
    throw error;
  }

  if (indicatorCycleToken) {
    const resultOperation = getAutoSyncIndicatorOperationFromSyncAction(
      result?.action
    );
    finishAutoSyncIndicatorCycle(
      indicatorCycleToken,
      getAutoSyncIndicatorPhaseFromResult(result),
      {
        source: resolvedSource,
        reason: getAutoSyncIndicatorReasonFromResult(result) || normalizedReason,
        operation: resultOperation,
      }
    );
  }

  return result;
};

const runForegroundFollowUpAutoSyncCheck = async (options = {}) => {
  const {
    acquireForegroundFollowUpSyncLock: acquireForegroundFollowUpSyncLockFn =
      options.acquireStartupSyncLock || acquireForegroundFollowUpSyncLock,
    startForegroundFollowUpSyncLockHeartbeat:
      startForegroundFollowUpSyncLockHeartbeatFn =
        options.startStartupSyncLockHeartbeat ||
        startForegroundFollowUpSyncLockHeartbeat,
    stopForegroundFollowUpSyncLockHeartbeat:
      stopForegroundFollowUpSyncLockHeartbeatFn =
        options.stopStartupSyncLockHeartbeat ||
        stopForegroundFollowUpSyncLockHeartbeat,
    releaseForegroundFollowUpSyncLock: releaseForegroundFollowUpSyncLockFn =
      options.releaseStartupSyncLock || releaseForegroundFollowUpSyncLock,
    performAutoSync: performAutoSyncFn = performAutoSync,
    lockUnavailableResult = {
      status: "skipped",
      reason: "foreground_followup_lock_unavailable",
    },
    triggerSource = "",
    onLockUnavailable,
    beforePerform,
    onBeforePerform,
    onAfterRelease,
  } = options;
  return runRunningSync({
    mode: SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP,
    lockAdapter: {
      acquire: acquireForegroundFollowUpSyncLockFn,
      startHeartbeat: startForegroundFollowUpSyncLockHeartbeatFn,
      stopHeartbeat: stopForegroundFollowUpSyncLockHeartbeatFn,
      release: releaseForegroundFollowUpSyncLockFn,
    },
    lockUnavailableResult,
    onLockUnavailable: async () => {
      if (typeof onLockUnavailable === "function") {
        await onLockUnavailable();
      }
      const activeSyncLock = getActiveSyncLockSnapshot();
      recordSyncTraceEvent("foreground_followup_lock_unavailable", {
        scope: "foreground_followup_sync",
        status: "skipped",
        message: "前台补同步未取得同步锁，等待其他上下文完成或过期",
        details: {
          triggerSource,
          lockMode: activeSyncLock?.mode || "",
          lockOwner: activeSyncLock?.owner || "",
          lockRemainingMs: activeSyncLock?.remainingMs || 0,
        },
      });
      emitSyncCompletionLog({
        scope: "foreground_followup_sync",
        scopeLabel: "前台补同步",
        outcome: "skipped",
        result: lockUnavailableResult,
        details: { triggerSource },
      });
    },
    runTransaction: async () => {
      recordSyncTraceEvent("foreground_followup_lock_acquired", {
        scope: "foreground_followup_sync",
        status: "running",
        message: "前台补同步已取得同步锁",
        details: { triggerSource },
      });
      if (typeof beforePerform === "function") {
        const beforePerformResult = await beforePerform();
        if (
          beforePerformResult &&
          typeof beforePerformResult === "object" &&
          beforePerformResult.skip === true
        ) {
          emitSyncCompletionLog({
            scope: "foreground_followup_sync",
            scopeLabel: "前台补同步",
            outcome: beforePerformResult.result?.status || "skipped",
            result: beforePerformResult.result,
            details: {
              triggerSource,
              beforePerformReason: beforePerformResult.reason || "",
            },
          });
          return beforePerformResult.result;
        }
      }

      clearForegroundFollowUpSoftBlock();
      if (typeof onBeforePerform === "function") {
        await onBeforePerform();
      }
      return performAutoSyncFn({
        mode: AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP,
        syncLockMode: SYNC_LOCK_MODE_FOREGROUND_FOLLOWUP,
        useFreshLocalSnapshot: true,
        triggerSource:
          normalizeSyncTriggerSource(triggerSource) ||
          SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
      });
    },
    afterRelease: async () => {
      recordSyncTraceEvent("foreground_followup_lock_released", {
        scope: "foreground_followup_sync",
        status: "released",
        message: "前台补同步已释放同步锁",
        details: { triggerSource },
      });
      if (typeof onAfterRelease === "function") {
        await onAfterRelease();
      }
    },
  });
};

const runForegroundFollowUpAutoSyncCheckWithIndicator = async ({
  source = AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME,
  reason = "",
  onIndicatorStart,
  followUpOptions = {},
} = {}) => {
  const resolvedSource =
    normalizeAutoSyncIndicatorSource(source) ||
    AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
  const normalizedReason = normalizeAutoSyncIndicatorReason(reason);
  const followUpOnBeforePerform = followUpOptions.onBeforePerform;
  let indicatorCycleToken = "";
  let result = null;

  try {
    result = await runForegroundFollowUpAutoSyncCheck({
      ...followUpOptions,
      triggerSource: resolvedSource,
      onBeforePerform: async () => {
        indicatorCycleToken = startAutoSyncIndicatorCycle(resolvedSource, {
          reason: normalizedReason,
          operation:
            getForegroundFollowUpInitialIndicatorOperation(normalizedReason),
        });
        if (typeof onIndicatorStart === "function") {
          await onIndicatorStart();
        }
        if (typeof followUpOnBeforePerform === "function") {
          await followUpOnBeforePerform();
        }
      },
    });
  } catch (error) {
    if (indicatorCycleToken) {
      finishAutoSyncIndicatorCycle(
        indicatorCycleToken,
        AUTO_SYNC_INDICATOR_PHASE_FAILURE,
        {
          source: resolvedSource,
          reason: normalizedReason,
        }
      );
    }
    throw error;
  }

  if (indicatorCycleToken) {
    const resultOperation = getAutoSyncIndicatorOperationFromSyncAction(
      result?.action
    );
    finishAutoSyncIndicatorCycle(
      indicatorCycleToken,
      getAutoSyncIndicatorPhaseFromResult(result),
      {
        source: resolvedSource,
        reason: getAutoSyncIndicatorReasonFromResult(result) || normalizedReason,
        operation: resultOperation,
      }
    );
  }

  return result;
};

const isEqualUpdatedAtProbeVerificationReason = (reason = "") =>
  normalizeRemoteProbeText(reason, 120).startsWith(
    "remote_probe_equal_ambiguous:"
  );

const isChangedUpdatedAtProbeFollowUpReason = (reason = "") =>
  normalizeRemoteProbeText(reason, 120).startsWith("remote_probe_changed:");

const getForegroundFollowUpInitialIndicatorOperation = (reason = "") =>
  isChangedUpdatedAtProbeFollowUpReason(reason)
    ? AUTO_SYNC_INDICATOR_OPERATION_PROBE
    : AUTO_SYNC_INDICATOR_OPERATION_SYNC;

const requestForegroundRemoteSyncCheck = async (
  reason = "remote_probe_changed",
  overrides = {}
) => {
  const settingsSnapshot = overrides.settingsSnapshot || getSettings();
  const skipResult = getRemoteSyncExecutionSkipResult(settingsSnapshot);
  if (skipResult) {
    return skipResult;
  }

  if (foregroundRemoteSyncCheckInFlightPromise) {
    return {
      status: "skipped",
      reason: "foreground_sync_in_flight",
    };
  }
  if (manualSyncPriorityGateEvaluator()) {
    return {
      status: "skipped",
      reason: "manual_sync_intent_pending",
    };
  }

  const normalizedReason =
    normalizeRemoteProbeText(reason, 120) || "remote_probe_changed";
  const resolvedSource =
    normalizeSyncTriggerSource(normalizedReason) ||
    AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
  const runPromise = runForegroundFollowUpAutoSyncCheckWithIndicator({
    source: resolvedSource,
    reason: normalizedReason,
    onIndicatorStart: () => {
      const message = isEqualUpdatedAtProbeVerificationReason(normalizedReason)
        ? "云端版本时间相同，正在执行前台二次确认同步检查"
        : "远端探测命中更新，正在执行前台 follow-up 同步检查";
      console.log(`S1 Plus: ${message}(${normalizedReason})...`);
    },
    followUpOptions: {
      acquireForegroundFollowUpSyncLock:
        overrides.acquireForegroundFollowUpSyncLock ||
        overrides.acquireStartupSyncLock,
      startForegroundFollowUpSyncLockHeartbeat:
        overrides.startForegroundFollowUpSyncLockHeartbeat ||
        overrides.startStartupSyncLockHeartbeat,
      stopForegroundFollowUpSyncLockHeartbeat:
        overrides.stopForegroundFollowUpSyncLockHeartbeat ||
        overrides.stopStartupSyncLockHeartbeat,
      releaseForegroundFollowUpSyncLock:
        overrides.releaseForegroundFollowUpSyncLock ||
        overrides.releaseStartupSyncLock,
      performAutoSync: overrides.performAutoSync,
      lockUnavailableResult: {
        status: "skipped",
        reason: "foreground_followup_lock_unavailable",
        activeSyncLock: getActiveSyncLockSnapshot(),
      },
      onLockUnavailable: () => {
        console.log(
          `S1 Plus: 前台远端检查(${normalizedReason})发现已有同步任务在执行，已跳过本轮 follow-up sync。`
        );
      },
    },
  });

  foregroundRemoteSyncCheckInFlightPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    if (foregroundRemoteSyncCheckInFlightPromise === runPromise) {
      foregroundRemoteSyncCheckInFlightPromise = null;
      refreshAutoSyncIndicatorRuntimeDisplay("foreground_followup_finished");
    }
  }
};

const clearForegroundRemoteSyncRetry = (ownerToken = null) => {
  if (
    !ownerToken ||
    foregroundRemoteSyncRetryOwnerToken !== ownerToken
  ) {
    if (ownerToken) {
      recordSyncTraceEvent("foreground_retry_cleanup_ignored", {
        scope: "foreground_probe",
        status: "ignored",
        message: "旧前台 retry continuation 没有当前 timer 的 owner 权限",
        details: {
          requestId: ownerToken.requestId || "",
          remoteUpdatedAt: ownerToken.remoteUpdatedAt || "",
          retryGeneration: ownerToken.retryGeneration || 0,
          timerIdentity: ownerToken.timerIdentity || "",
          retainedRequestId:
            foregroundRemoteSyncRetryOwnerToken?.requestId || "",
          retainedRemoteUpdatedAt:
            foregroundRemoteSyncRetryOwnerToken?.remoteUpdatedAt || "",
        },
      });
    }
    return false;
  }
  if (foregroundRemoteSyncRetryTimer) {
    clearTimeout(foregroundRemoteSyncRetryTimer);
    foregroundRemoteSyncRetryTimer = null;
  }
  foregroundRemoteSyncRetryDueAt = 0;
  foregroundRemoteSyncRetryAttempts = 0;
  foregroundRemoteSyncRetryReason = "";
  foregroundRemoteSyncRetryIndicatorReason = "";
  foregroundRemoteSyncRetryIndicatorOperation = "";
  foregroundRemoteSyncRetryExpectedRequestId = "";
  foregroundRemoteSyncRetryExpectedRemoteUpdatedAt = "";
  foregroundRemoteSyncRetryOwnerToken = null;
  foregroundRemoteSyncRetryGeneration += 1;
  return true;
};

const clearForegroundRemoteSyncRetryForCurrentOwner = () =>
  clearForegroundRemoteSyncRetry(foregroundRemoteSyncRetryOwnerToken);

const getForegroundRemoteSyncRetryRemainingMs = (now = Date.now()) => {
  const normalizedNow = normalizeRemoteProbeTimestamp(now) || Date.now();
  if (!foregroundRemoteSyncRetryDueAt) {
    return 0;
  }
  return Math.max(0, foregroundRemoteSyncRetryDueAt - normalizedNow);
};

const scheduleForegroundRemoteSyncRetry = (
  reason = "remote_probe_retry",
  options = {}
) => {
  const normalizedReason =
    normalizeRemoteProbeText(reason, 120) || "remote_probe_retry";
  const resolvedSource =
    normalizeSyncTriggerSource(normalizedReason) ||
    AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME;
  const indicatorReason =
    normalizeAutoSyncIndicatorReason(options.indicatorReason) ||
    "foreground_followup_retry";
  const indicatorOperation =
    normalizeAutoSyncIndicatorOperation(options.indicatorOperation) ||
    AUTO_SYNC_INDICATOR_OPERATION_SYNC;
  const expectedPendingRequest =
    normalizePendingForegroundRemoteSyncRequest(
      options.expectedPendingRequest
    );
  const expectedRequestId = expectedPendingRequest?.requestId || "";
  const expectedRemoteUpdatedAt =
    expectedPendingRequest?.remoteUpdatedAt || "";
  if (expectedPendingRequest) {
    const currentPending = getPendingForegroundRemoteSyncRequest();
    if (
      !currentPending ||
      !isSamePendingForegroundRemoteSyncRequest(
        currentPending,
        expectedPendingRequest
      )
    ) {
      const reason = currentPending
        ? "newer_pending_foreground_remote_sync"
        : "cancelled_foreground_remote_sync";
      recordSyncTraceEvent("foreground_pending_retry_ignored", {
        scope: "foreground_probe",
        status: "ignored",
        message: currentPending
          ? "旧前台远端结果不能替换新请求已安排的 retry"
          : "已取消或完成的旧前台远端结果不能重新安排 retry",
        details: {
          requestId: expectedPendingRequest.requestId,
          remoteUpdatedAt: expectedPendingRequest.remoteUpdatedAt,
          reason,
          retainedRequestId: currentPending?.requestId || "",
          retainedRemoteUpdatedAt: currentPending?.remoteUpdatedAt || "",
        },
      });
      return {
        status: "ignored",
        reason,
        requestId: currentPending?.requestId || "",
        remoteUpdatedAt: currentPending?.remoteUpdatedAt || "",
      };
    }
  }
  if (document.visibilityState !== "visible") {
    clearForegroundRemoteSyncRetryForCurrentOwner();
    GM_deleteValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY);
    return { status: "suppressed", reason: "document_hidden" };
  }
  const preferredDelayMs = Math.max(
    0,
    Math.floor(Number(options.preferredDelayMs) || 0)
  );
  if (
    foregroundRemoteSyncRetryTimer &&
    foregroundRemoteSyncRetryReason === normalizedReason &&
    foregroundRemoteSyncRetryExpectedRequestId === expectedRequestId &&
    foregroundRemoteSyncRetryExpectedRemoteUpdatedAt ===
      expectedRemoteUpdatedAt
  ) {
    return {
      status: "already_scheduled",
      attempt: foregroundRemoteSyncRetryAttempts,
      retryAfterMs: getForegroundRemoteSyncRetryRemainingMs(),
      reason: normalizedReason,
      ownerToken: foregroundRemoteSyncRetryOwnerToken,
    };
  }
  if (getActiveAutoSyncConflictPause()) {
    clearForegroundRemoteSyncRetryForCurrentOwner();
    GM_deleteValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY);
    return { status: "suppressed", reason: "conflict_paused" };
  }
  if (foregroundRemoteSyncRetryAttempts >= FOREGROUND_REMOTE_SYNC_RETRY_MAX_ATTEMPTS) {
    console.warn(
      "S1 Plus: 前台远端检查补偿重试达到上限，将等待下一次前台探测触发。"
    );
    clearForegroundRemoteSyncRetryForCurrentOwner();
    GM_deleteValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY);
    return { status: "dropped", reason: "retry_limit_reached" };
  }
  const retryDelayMs = resolveForegroundProbeRetryDelayMs(
    foregroundRemoteSyncRetryAttempts,
    preferredDelayMs
  );
  foregroundRemoteSyncRetryAttempts += 1;
  foregroundRemoteSyncRetryReason = normalizedReason;
  foregroundRemoteSyncRetryIndicatorReason = indicatorReason;
  foregroundRemoteSyncRetryIndicatorOperation = indicatorOperation;
  foregroundRemoteSyncRetryExpectedRequestId = expectedRequestId;
  foregroundRemoteSyncRetryExpectedRemoteUpdatedAt = expectedRemoteUpdatedAt;
  foregroundRemoteSyncRetryDueAt = Date.now() + retryDelayMs;
  setAutoSyncIndicatorPendingState(
    resolvedSource,
    indicatorReason,
    {
      operation: indicatorOperation,
    }
  );

  if (foregroundRemoteSyncRetryTimer) {
    clearTimeout(foregroundRemoteSyncRetryTimer);
    foregroundRemoteSyncRetryTimer = null;
    foregroundRemoteSyncRetryOwnerToken = null;
    foregroundRemoteSyncRetryGeneration += 1;
  }
  const retryGeneration = foregroundRemoteSyncRetryGeneration + 1;
  foregroundRemoteSyncRetryGeneration = retryGeneration;
  const retryOwnerToken = Object.freeze({
    requestId: expectedRequestId,
    remoteUpdatedAt: expectedRemoteUpdatedAt,
    retryGeneration,
    timerIdentity: `${SYNC_RUNTIME_CONTEXT_ID}:${
        ++foregroundRemoteSyncRetryOwnerSequence
      }`,
  });
  foregroundRemoteSyncRetryOwnerToken = retryOwnerToken;
  foregroundRemoteSyncRetryTimer = setTimeout(async () => {
    if (
      foregroundRemoteSyncRetryGeneration !== retryGeneration ||
      foregroundRemoteSyncRetryOwnerToken !== retryOwnerToken
    ) {
      return;
    }
    foregroundRemoteSyncRetryTimer = null;
    foregroundRemoteSyncRetryDueAt = 0;
    const clearOwnedRetry = () => {
      const cleared = clearForegroundRemoteSyncRetry(retryOwnerToken);
      if (cleared) {
        GM_deleteValue(EQUAL_UPDATED_AT_PROBE_VERIFY_STATE_KEY);
      }
      return cleared;
    };
    if (document.visibilityState !== "visible") {
      clearOwnedRetry();
      return;
    }

    const pendingBeforeSync = getPendingForegroundRemoteSyncRequest();
    if (
      expectedPendingRequest &&
      !isSamePendingForegroundRemoteSyncRequest(
        pendingBeforeSync,
        expectedPendingRequest
      )
    ) {
      clearOwnedRetry();
      refreshAutoSyncIndicatorRuntimeDisplay(
        "foreground_retry_pending_generation_changed"
      );
      return;
    }
    if (pendingBeforeSync && isTerminalForegroundRemoteSyncSoftBlock(pendingBeforeSync)) {
      clearOwnedRetry();
      recordForegroundPendingSoftBlockSuppressed(pendingBeforeSync, {
        source: "retry_timer",
        triggerSource: pendingBeforeSync.triggerSource,
        now: Date.now(),
      });
      refreshAutoSyncIndicatorRuntimeDisplay(
        "foreground_soft_block_waiting_for_change"
      );
      return;
    }
    try {
      const gateBlockResult = (
        options.getForegroundProbeGateBlockResult ||
        getForegroundProbeGateBlockResult
      )({
        triggerSource: resolvedSource,
        triggerReason: normalizedReason,
        now: Date.now(),
      });
      if (gateBlockResult) {
        scheduleForegroundRemoteSyncRetry(normalizedReason, {
          ...options,
          preferredDelayMs: gateBlockResult.retryAfterMs,
        });
        return;
      }

      const attempt = pendingBeforeSync
        ? markPendingForegroundRemoteSyncAttempt(pendingBeforeSync)
        : { status: "skipped", reason: "no_pending_foreground_remote_sync" };
      if (attempt.status !== "marked" && pendingBeforeSync) {
        clearOwnedRetry();
        refreshAutoSyncIndicatorRuntimeDisplay(
          "foreground_pending_attempt_generation_changed"
        );
        return;
      }

      const syncResult = await (
        options.requestForegroundRemoteSyncCheck ||
        requestForegroundRemoteSyncCheck
      )(
        normalizedReason,
        options.requestForegroundRemoteSyncCheckOverrides || {}
      );
      const pendingSettlement = pendingBeforeSync
        ? settlePendingForegroundRemoteSyncRequest(
            pendingBeforeSync,
            syncResult
          )
        : {
            status: "skipped",
            reason: "no_pending_foreground_remote_sync_before_retry",
          };
      if (
        isForegroundRemoteSyncCompletionStale(
          pendingBeforeSync,
          pendingSettlement
        )
      ) {
        recordForegroundRemoteSyncResultPhaseSkipped({
          source: "retry",
          pendingBeforeSync,
          pendingSettlement,
        });
        clearOwnedRetry();
        return;
      }
      const remoteChangeKind = getForegroundRemoteChangeKind({
        syncRequestResult: syncResult,
        sameSessionRemoteWrite: syncResult?.sameSessionRemoteWrite === true,
        sameDeviceRemoteWrite: syncResult?.sameDeviceRemoteWrite === true,
        remoteWriter: syncResult?.remoteWriter || null,
      });
      const resultPhasePolicy =
        options.syncResultPhasePolicy ||
        (typeof options.applyRefreshPolicyForSyncResult === "function"
          ? s1pCreateSyncResultPhasePolicy({
              applyRefresh: options.applyRefreshPolicyForSyncResult,
            })
          : s1pSyncResultPhasePolicy);
      const outcome = await resultPhasePolicy.handle(syncResult, {
        source: "foreground",
        remoteChangeContext: {
          remoteChangeKind,
          sameSessionRemoteWrite:
            syncResult?.sameSessionRemoteWrite === true,
          sameDeviceRemoteWrite:
            syncResult?.sameDeviceRemoteWrite === true,
          remoteWriter: syncResult?.remoteWriter || null,
        },
        refreshOptions: {
          reason: `foreground_retry:${normalizedReason}`,
          messages: getAutoPullRefreshMessagesForSource(
            "foreground",
            syncResult?.action,
            getSameDeviceRefreshMessageOptions(syncResult)
          ),
        },
        scheduleRetry: (intent) =>
          scheduleForegroundRemoteSyncRetry(normalizedReason, {
            ...options,
            preferredDelayMs: intent.delayMs || preferredDelayMs,
          }),
      });
      if (s1pHasScheduledSyncResultPhaseRetry(outcome.retryResult)) {
        return;
      }
      if (
        pendingSettlement.status === "retained" &&
        (syncResult?.status === "success" ||
          syncResult?.reason === "foreground_followup_lock_unavailable" ||
          syncResult?.reason === "sync_lock_active")
      ) {
        scheduleForegroundRemoteSyncRecovery(
          getPendingForegroundRemoteSyncRequest(),
          {
            ...options,
            now: Date.now(),
          }
        );
      }
      clearOwnedRetry();
      (
        options.maybeShowForegroundProbeFeedback ||
        maybeShowForegroundProbeFeedback
      )(
        { status: "changed", syncRequestResult: syncResult },
        {
          triggerReason: normalizedReason,
        }
      );
    } catch (error) {
      if (
        pendingBeforeSync &&
        !getPendingForegroundRemoteSyncRequest()
      ) {
        clearOwnedRetry();
        return;
      }
      console.error(
        `S1 Plus: 前台远端检查补偿重试失败(${normalizedReason}):`,
        error
      );
      clearOwnedRetry();
    }
  }, retryDelayMs);

  return {
    status: "scheduled",
    retryAfterMs: retryDelayMs,
    attempt: foregroundRemoteSyncRetryAttempts,
    reason: normalizedReason,
    ownerToken: retryOwnerToken,
  };
};

const checkRemoteFreshnessOnForeground = async (
  reason = "visibility",
  overrides = {}
) => {
  const now =
    Number.isFinite(overrides.now) && overrides.now > 0
      ? Math.floor(overrides.now)
      : Date.now();
  const normalizedReason =
    normalizeRemoteProbeText(reason, 120) || "visibility";
  let foregroundProbeCompletionLogged = false;
  const finalizeResult = (result, extraOptions = {}) => {
    const finalized = finalizeForegroundProbeResult(result, {
      timestamp: now,
      triggerReason: reason,
      showMessage: overrides.showMessage,
      ...extraOptions,
    });
    if (!foregroundProbeCompletionLogged) {
      foregroundProbeCompletionLogged = true;
      emitSyncCompletionLog({
        scope: "foreground_probe",
        scopeLabel: "自动拉取检查",
        outcome: finalized.status || result?.status || "unknown",
        result: finalized,
        details: {
          triggerReason: normalizedReason,
          remoteUpdatedAt:
            finalized.remoteUpdatedAt || extraOptions.remoteUpdatedAt || "",
          retryAfterMs: finalized.retryAfterMs || 0,
          triggeredSync: finalized.syncRequestResult ? true : false,
          triggeredSyncResult:
            finalized.syncRequestResult?.status ||
            finalized.syncRequestResult?.action ||
            "",
          lockMode: finalized.activeSyncLock?.mode || "",
          lockOwner: finalized.activeSyncLock?.owner || "",
          lockRemainingMs: finalized.activeSyncLock?.remainingMs || 0,
        },
      });
    }
    return finalized;
  };
  const settingsSnapshot = overrides.settingsSnapshot || getSettings();
  const skipResult = getRemoteSyncExecutionSkipResult(settingsSnapshot);
  if (skipResult) {
    return finalizeResult(skipResult);
  }
  if (settingsSnapshot.syncCheckOnReturnToForeground !== true) {
    return finalizeResult({
      status: "skipped",
      reason: "foreground_check_disabled",
    });
  }

  if (foregroundProbeInFlightPromise) {
    return finalizeResult({ status: "skipped", reason: "probe_in_flight" });
  }
  if (foregroundRemoteSyncCheckInFlightPromise) {
    return finalizeResult({
      status: "skipped",
      reason: "foreground_sync_in_flight",
    });
  }
  if (manualSyncPriorityGateEvaluator()) {
    return finalizeResult({
      status: "skipped",
      reason: "manual_sync_intent_pending",
    });
  }
  const foregroundRetryRemainingMs =
    getForegroundRemoteSyncRetryRemainingMs(now);
  if (foregroundRetryRemainingMs > 0) {
    return finalizeResult({
      status: "skipped",
      reason: "followup_retry_pending",
      retryAfterMs: foregroundRetryRemainingMs,
    });
  }
  if (hasAnyActiveSyncLock(now)) {
    const activeSyncLock = getActiveSyncLockSnapshot(now);
    return finalizeResult(
      {
        status: "skipped",
        reason: "sync_lock_active",
        activeSyncLock,
      },
      {
        lockMode: activeSyncLock?.mode || "",
        lockOwner: activeSyncLock?.owner || "",
        lockRemainingMs: activeSyncLock?.remainingMs || 0,
      }
    );
  }
  if (isForegroundProbeLocalCooldownActive(now)) {
    return finalizeResult({
      status: "skipped",
      reason: "local_cooldown",
      retryAfterMs: getForegroundProbeLocalCooldownRemainingMs(now),
    });
  }

  const sharedCooldownState = getRemoteProbeSharedCooldownState();
  if (isRemoteProbeSharedCooldownActive(now)) {
    return finalizeResult(
      {
        status: "skipped",
        reason: "shared_cooldown",
        retryAfterMs: getRemoteProbeSharedCooldownRemainingMs(now),
        checkedBy: sharedCooldownState.checkedBy || "",
        lastObservedRemoteUpdatedAt:
          sharedCooldownState.lastObservedRemoteUpdatedAt || null,
      },
      {
        remoteUpdatedAt: sharedCooldownState.lastObservedRemoteUpdatedAt || null,
      }
    );
  }

  const acquireRemoteProbeLockFn =
    overrides.acquireRemoteProbeLock || acquireRemoteProbeLock;
  const releaseRemoteProbeLockValueFn =
    overrides.releaseRemoteProbeLockValue || releaseRemoteProbeLockValue;
  const fetchRemoteDataFn = overrides.fetchRemoteData || fetchRemoteData;
  const requestForegroundRemoteSyncCheckFn =
    overrides.requestForegroundRemoteSyncCheck || requestForegroundRemoteSyncCheck;
  const getForegroundProbeGateBlockResultFn =
    overrides.getForegroundProbeGateBlockResult ||
    getForegroundProbeGateBlockResult;
  const retryOptions = {
    ...(overrides.foregroundRemoteSyncRetryOptions || {}),
  };
  if (overrides.syncResultPhasePolicy) {
    retryOptions.syncResultPhasePolicy = overrides.syncResultPhasePolicy;
  }
  if (!retryOptions.getForegroundProbeGateBlockResult) {
    retryOptions.getForegroundProbeGateBlockResult =
      getForegroundProbeGateBlockResultFn;
  }
  if (!retryOptions.requestForegroundRemoteSyncCheck) {
    retryOptions.requestForegroundRemoteSyncCheck =
      requestForegroundRemoteSyncCheckFn;
  }
  if (!retryOptions.requestForegroundRemoteSyncCheckOverrides) {
    retryOptions.requestForegroundRemoteSyncCheckOverrides =
      overrides.requestForegroundRemoteSyncCheckOverrides || {};
  }

  const probeTriggerSource =
    normalizeSyncTriggerSource(overrides.triggerSource, {
      reason: normalizedReason,
    }) ||
    normalizeSyncTriggerSource(normalizedReason) ||
    (isVisibleRemoteFreshnessPollingReason(normalizedReason)
      ? SYNC_TRIGGER_SOURCE_VISIBLE_POLL
      : SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME);

  markForegroundProbeLocalAttempt(now);
  recordSyncTraceEvent("foreground_probe_start", {
    scope: "foreground_probe",
    status: "running",
    message: "前台自动拉取检查开始",
    details: {
      reason: normalizedReason,
      triggerSource: probeTriggerSource,
    },
  });

  const runPromise = (async () => {
    const probeInfoBefore = getLastRemoteProbeInfo();
    const baselineState = getSyncBaselineState();
    const lastSyncedRemoteUpdatedAt =
      probeInfoBefore.lastSyncedRemoteUpdatedAt ||
      baselineState?.remoteUpdatedAt ||
      null;
    const lastObservedRemoteUpdatedAt =
      probeInfoBefore.lastObservedRemoteUpdatedAt || null;

    if (
      !(await acquireRemoteProbeLockFn({
        owner: BACKGROUND_SYNC_OWNER_ID,
        reason: normalizedReason,
      }))
    ) {
      return finalizeResult({
        status: "skipped",
        reason: "probe_lock_unavailable",
      });
    }
    recordSyncTraceEvent("foreground_probe_lock_acquired", {
      scope: "foreground_probe",
      status: "running",
      message: "前台自动拉取检查已取得探测锁",
      details: { reason: normalizedReason },
    });

    let remoteMeta = null;
    try {
      recordSyncTraceEvent("foreground_probe_fetch_metadata", {
        scope: "foreground_probe",
        status: "running",
        message: "正在读取云端更新时间",
        details: {
          reason: normalizedReason,
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
        },
      });
      const probeResult = await fetchRemoteDataFn({ metadataOnly: true });
      remoteMeta =
        probeResult && typeof probeResult === "object" ? probeResult.meta : null;
    } finally {
      releaseRemoteProbeLockValueFn(BACKGROUND_SYNC_OWNER_ID);
    }

    const remoteUpdatedAt = normalizeRemoteProbeUpdatedAt(
      remoteMeta?.updatedAt
    );
    recordRemoteProbeObservation({
      remoteUpdatedAt,
      observedAt: now,
    });
    recordSyncTraceEvent("foreground_probe_metadata_done", {
      scope: "foreground_probe",
      status: "running",
      message: "云端更新时间读取完成",
      details: {
        reason: normalizedReason,
        remoteUpdatedAt: remoteUpdatedAt || "",
        lastSyncedRemoteUpdatedAt: lastSyncedRemoteUpdatedAt || "",
        lastObservedRemoteUpdatedAt: lastObservedRemoteUpdatedAt || "",
      },
    });

    if (!remoteUpdatedAt) {
      return finalizeResult(
        {
          status: "skipped",
          reason: "remote_updated_at_missing",
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
        },
        {
          remoteUpdatedAt: null,
          lastSyncedRemoteUpdatedAt,
        }
      );
    }

    const blockedPendingForegroundRemoteSync =
      getPendingForegroundRemoteSyncRequest();
    if (
      blockedPendingForegroundRemoteSync &&
      blockedPendingForegroundRemoteSync.remoteUpdatedAt === remoteUpdatedAt &&
      isTerminalForegroundRemoteSyncSoftBlock(
        blockedPendingForegroundRemoteSync
      )
    ) {
      const suppressedSyncResult = {
        status: "blocked",
        blockLevel: "soft",
        blockScope: "tab",
        reason: FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON,
        action: "probe_soft_block_suppressed",
      };
      recordSyncTraceEvent("foreground_probe_soft_block_suppressed", {
        scope: "foreground_probe",
        status: "blocked",
        message: "远端版本未变化，沿用现有 soft block，跳过重复前台补同步",
        details: {
          reason: FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON,
          triggerSource: probeTriggerSource,
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
          requestId: blockedPendingForegroundRemoteSync.requestId,
          blockReason: blockedPendingForegroundRemoteSync.lastResultReason,
          blockAction: blockedPendingForegroundRemoteSync.lastResultAction,
          blockAt: blockedPendingForegroundRemoteSync.lastResultAt || 0,
          lastAttemptAt:
            blockedPendingForegroundRemoteSync.lastAttemptAt || 0,
        },
        timestamp: now,
        repeatKey: [
          "foreground_probe_soft_block_suppressed",
          blockedPendingForegroundRemoteSync.requestId,
          remoteUpdatedAt,
          blockedPendingForegroundRemoteSync.lastResultReason,
        ].join(":"),
      });
      return finalizeResult(
        {
          status: "blocked",
          blockLevel: "soft",
          blockScope: "tab",
          reason: FOREGROUND_PENDING_SOFT_BLOCK_WAIT_REASON,
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
          syncRequestResult: suppressedSyncResult,
        },
        {
          remoteUpdatedAt,
          triggeredSync: false,
          triggeredSyncResult:
            formatForegroundProbeSyncResultForDiagnostics(
              suppressedSyncResult
            ),
          lastSyncedRemoteUpdatedAt,
        }
      );
    }

    if (
      lastSyncedRemoteUpdatedAt &&
      remoteUpdatedAt === lastSyncedRemoteUpdatedAt
    ) {
      const verifyPlan = getEqualUpdatedAtProbeVerificationPlan({
        remoteUpdatedAt,
        now,
      });
      if (verifyPlan.shouldVerify) {
        scheduleForegroundRemoteSyncRetry(
          `remote_probe_equal_ambiguous:${normalizedReason}`,
          {
            ...retryOptions,
            preferredDelayMs: verifyPlan.delayMs,
            indicatorReason:
              AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY,
            indicatorOperation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
          }
        );
        return finalizeResult(
          {
            status: "unchanged",
            reason: "remote_updated_at_equal_pending_verification",
            remoteUpdatedAt,
            lastSyncedRemoteUpdatedAt,
            lastObservedRemoteUpdatedAt,
          },
          {
            remoteUpdatedAt,
            triggeredSync: false,
            lastSyncedRemoteUpdatedAt,
          }
        );
      }
      return finalizeResult(
        {
          status: "unchanged",
          reason: "remote_already_synced",
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
        },
        {
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
        }
      );
    }

    const sameSessionRemoteWrite = getMatchingLocalSessionRemoteWrite({
      remoteUpdatedAt,
      now,
    });
    const snapshotSyncResult = resyncForegroundStateFromStorageSnapshot(
      overrides,
      { includeSettings: true }
    );
    let snapshotResyncResult =
      snapshotSyncResult.coreDataSnapshotResyncResult;
    let settingsSnapshotResynced =
      snapshotSyncResult.settingsSnapshotResynced;
    const preSyncWriterMatchKind =
      getRemoteWriteMatchKind({
        sameSessionRemoteWrite,
      }) || "external_remote_change";
    const probeInfoAfterResync = getLastRemoteProbeInfo();
    const baselineStateAfterResync = getSyncBaselineState();
    const lastSyncedRemoteUpdatedAtAfterResync =
      baselineStateAfterResync?.remoteUpdatedAt ||
      probeInfoAfterResync.lastSyncedRemoteUpdatedAt ||
      null;
    if (
      lastSyncedRemoteUpdatedAtAfterResync &&
      remoteUpdatedAt === lastSyncedRemoteUpdatedAtAfterResync
    ) {
      return finalizeResult(
        {
          status: "unchanged",
          reason: "baseline_synced_after_resync",
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt: lastSyncedRemoteUpdatedAtAfterResync,
          lastObservedRemoteUpdatedAt,
          sameSessionRemoteWrite: Boolean(sameSessionRemoteWrite),
          writerMatchKind: preSyncWriterMatchKind,
          remoteChangeKind: preSyncWriterMatchKind,
          snapshotResyncResult,
          settingsSnapshotResynced,
        },
        {
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt: lastSyncedRemoteUpdatedAtAfterResync,
          sameSessionRemoteWrite: Boolean(sameSessionRemoteWrite),
          writerMatchKind: preSyncWriterMatchKind,
        }
      );
    }

    const gateBlockResult = getForegroundProbeGateBlockResultFn({
      triggerSource: normalizeSyncTriggerSource(normalizedReason) ||
        SYNC_TRIGGER_SOURCE_FOREGROUND_RESUME,
      triggerReason: normalizedReason,
      now,
    });
    const pendingForegroundRemoteSyncRequest =
      markPendingForegroundRemoteSyncRequest({
        reason: normalizedReason,
        triggerSource: probeTriggerSource,
        remoteUpdatedAt,
        now,
      });
    if (gateBlockResult) {
      const retryPlan = scheduleForegroundRemoteSyncRetry(
        `remote_probe_changed:${normalizedReason}`,
        {
          ...retryOptions,
          expectedPendingRequest: pendingForegroundRemoteSyncRequest,
          preferredDelayMs: gateBlockResult.retryAfterMs,
          indicatorReason:
            AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY,
          indicatorOperation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
        }
      );
      recordSyncTraceEvent("foreground_probe_followup_blocked", {
        scope: "foreground_probe",
        status: "blocked",
        message: "发现云端变化，但前台补同步门禁要求稍后重试",
        details: {
          reason: normalizedReason,
          remoteUpdatedAt,
          blockReason: gateBlockResult.reason || "",
          retryAfterMs: gateBlockResult.retryAfterMs || 0,
          requestId: pendingForegroundRemoteSyncRequest?.requestId || "",
        },
      });
      return finalizeResult(
        {
          status: "changed",
          reason: "remote_changed",
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
          syncRequestResult: gateBlockResult,
          retryPlan,
          sameSessionRemoteWrite: Boolean(sameSessionRemoteWrite),
          writerMatchKind: preSyncWriterMatchKind,
          remoteChangeKind: preSyncWriterMatchKind,
          snapshotResyncResult,
          settingsSnapshotResynced,
        },
        {
          remoteUpdatedAt,
          triggeredSync: false,
          triggeredSyncResult:
            formatForegroundProbeSyncResultForDiagnostics(gateBlockResult),
          lastSyncedRemoteUpdatedAt,
          sameSessionRemoteWrite: Boolean(sameSessionRemoteWrite),
          writerMatchKind: preSyncWriterMatchKind,
        }
      );
    }

    recordSyncTraceEvent("foreground_probe_followup_start", {
      scope: "foreground_probe",
      status: "running",
      message: "发现云端变化，开始触发前台补同步",
      details: {
        reason: normalizedReason,
        remoteUpdatedAt,
        lastSyncedRemoteUpdatedAt,
        writerMatchKind: preSyncWriterMatchKind,
        requestId: pendingForegroundRemoteSyncRequest?.requestId || "",
      },
    });
    markPendingForegroundRemoteSyncAttempt(pendingForegroundRemoteSyncRequest);
    const syncRequestResult = await requestForegroundRemoteSyncCheckFn(
      `remote_probe_changed:${normalizedReason}`,
      overrides.requestForegroundRemoteSyncCheckOverrides || {}
    );
    const pendingSettlement = settlePendingForegroundRemoteSyncRequest(
      pendingForegroundRemoteSyncRequest,
      syncRequestResult
    );
    recordSyncTraceEvent("foreground_probe_followup_result", {
      scope: "foreground_probe",
      status: syncRequestResult?.status || "unknown",
      message: "云端变化检查已触发前台补同步",
      details: {
        reason: normalizedReason,
        remoteUpdatedAt,
        followupStatus: syncRequestResult?.status || "",
        followupAction: syncRequestResult?.action || "",
        followupReason: syncRequestResult?.reason || "",
        requestId: pendingForegroundRemoteSyncRequest?.requestId || "",
        pendingSettlement: pendingSettlement.status,
      },
    });
    if (
      isForegroundRemoteSyncCompletionStale(
        pendingForegroundRemoteSyncRequest,
        pendingSettlement
      )
    ) {
      const completionDisposition =
        getForegroundRemoteSyncCompletionDisposition(
          pendingForegroundRemoteSyncRequest,
          pendingSettlement
        );
      recordForegroundRemoteSyncResultPhaseSkipped({
        source: "direct_followup",
        pendingBeforeSync: pendingForegroundRemoteSyncRequest,
        pendingSettlement,
      });
      return finalizeResult(
        {
          status: "skipped",
          reason:
            completionDisposition === "cancelled"
              ? "foreground_sync_request_cancelled"
              : "foreground_sync_request_superseded",
          remoteUpdatedAt,
          lastSyncedRemoteUpdatedAt,
          lastObservedRemoteUpdatedAt,
        },
        {
          remoteUpdatedAt,
          triggeredSync: false,
          lastSyncedRemoteUpdatedAt,
        }
      );
    }
    const hasAuthoritativeSyncAttribution = (syncResult) =>
      syncResult &&
      typeof syncResult === "object" &&
      (
        Object.prototype.hasOwnProperty.call(
          syncResult,
          "sameSessionRemoteWrite"
        ) ||
        Object.prototype.hasOwnProperty.call(
          syncResult,
          "sameDeviceRemoteWrite"
        ) ||
        Boolean(syncResult.remoteWriter)
      );
    let refreshPlan = null;
    const matchedSameSessionRemoteWrite =
      hasAuthoritativeSyncAttribution(syncRequestResult)
        ? syncRequestResult.sameSessionRemoteWrite === true
        : Boolean(sameSessionRemoteWrite);
    const matchedSameDeviceRemoteWrite =
      syncRequestResult?.sameDeviceRemoteWrite === true;
    const matchedRemoteWriter = syncRequestResult?.remoteWriter || null;
    const remoteChangeKind = getForegroundRemoteChangeKind({
      syncRequestResult,
      sameSessionRemoteWrite: matchedSameSessionRemoteWrite,
      sameDeviceRemoteWrite: matchedSameDeviceRemoteWrite,
      remoteWriter: matchedRemoteWriter,
    });
    const resultPhasePolicy =
      overrides.syncResultPhasePolicy || s1pSyncResultPhasePolicy;
    const retryOwnerBeforeResultPhase =
      foregroundRemoteSyncRetryOwnerToken &&
      pendingForegroundRemoteSyncRequest &&
      foregroundRemoteSyncRetryOwnerToken.requestId ===
        pendingForegroundRemoteSyncRequest.requestId &&
      foregroundRemoteSyncRetryOwnerToken.remoteUpdatedAt ===
        pendingForegroundRemoteSyncRequest.remoteUpdatedAt
        ? foregroundRemoteSyncRetryOwnerToken
        : null;
    const resultPhaseOwner = Object.freeze({
      requestId: pendingForegroundRemoteSyncRequest?.requestId || "",
      remoteUpdatedAt:
        pendingForegroundRemoteSyncRequest?.remoteUpdatedAt || "",
      retryGeneration: retryOwnerBeforeResultPhase?.retryGeneration || null,
      retryTimerIdentity: retryOwnerBeforeResultPhase?.timerIdentity || "",
      retryOwner: retryOwnerBeforeResultPhase,
    });
    let resultPhaseScheduledRetryOwner = null;
    const outcome = await resultPhasePolicy.handle(syncRequestResult, {
      source: "foreground",
      remoteChangeContext: {
        remoteChangeKind,
        sameSessionRemoteWrite: matchedSameSessionRemoteWrite,
        sameDeviceRemoteWrite: matchedSameDeviceRemoteWrite,
        remoteWriter: matchedRemoteWriter,
        showMessage: overrides.showMessage,
        locationObject: overrides.locationObject,
        setTimeoutFn: overrides.setTimeoutFn,
      },
      refreshOptions: {
        reason: `foreground_probe:${normalizedReason}`,
        showMessage: overrides.showMessage,
        messages: getAutoPullRefreshMessagesForSource(
          "foreground",
          syncRequestResult?.action,
          getSameDeviceRefreshMessageOptions(syncRequestResult)
        ),
        locationObject: overrides.locationObject,
        setTimeoutFn: overrides.setTimeoutFn,
      },
      scheduleRetry: (intent) => {
        const retryResult = scheduleForegroundRemoteSyncRetry(
          `remote_probe_changed:${normalizedReason}`,
          {
            ...retryOptions,
            expectedPendingRequest: pendingForegroundRemoteSyncRequest,
            preferredDelayMs: intent.delayMs,
            indicatorReason:
              AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY,
            indicatorOperation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
          }
        );
        if (s1pHasScheduledSyncResultPhaseRetry(retryResult)) {
          resultPhaseScheduledRetryOwner = retryResult.ownerToken || null;
        }
        return retryResult;
      },
    });
    refreshPlan = outcome.refreshPlan;
    const hasScheduledRetry = s1pHasScheduledSyncResultPhaseRetry(
      outcome.retryResult
    );
    if (!hasScheduledRetry) {
      const retryOwnerToClear =
        resultPhaseScheduledRetryOwner || resultPhaseOwner.retryOwner;
      if (retryOwnerToClear) {
        clearForegroundRemoteSyncRetry(retryOwnerToClear);
      }
    }
    if (
      pendingSettlement.status === "retained" &&
      !hasScheduledRetry &&
      (syncRequestResult?.status === "success" ||
        syncRequestResult?.reason === "foreground_followup_lock_unavailable" ||
        syncRequestResult?.reason === "sync_lock_active")
    ) {
      scheduleForegroundRemoteSyncRecovery(
        getPendingForegroundRemoteSyncRequest(),
        {
          now: Date.now(),
          requestForegroundRemoteSyncCheck: requestForegroundRemoteSyncCheckFn,
          requestForegroundRemoteSyncCheckOverrides:
            overrides.requestForegroundRemoteSyncCheckOverrides || {},
          syncResultPhasePolicy: overrides.syncResultPhasePolicy,
          showMessage: overrides.showMessage,
          locationObject: overrides.locationObject,
          setTimeoutFn: overrides.setTimeoutFn,
        }
      );
    }
    const isHashEqualAfterResync =
      remoteChangeKind === "hash_equal_after_resync";

    return finalizeResult(
      {
        status: isHashEqualAfterResync ? "unchanged" : "changed",
        reason: isHashEqualAfterResync
          ? "hash_equal_after_resync"
          : "remote_changed",
        remoteUpdatedAt,
        lastSyncedRemoteUpdatedAt,
        lastObservedRemoteUpdatedAt,
        syncRequestResult,
        refreshPlan,
        sameSessionRemoteWrite: matchedSameSessionRemoteWrite,
        sameDeviceRemoteWrite: matchedSameDeviceRemoteWrite,
        remoteWriter: matchedRemoteWriter,
        writerMatchKind: remoteChangeKind,
        remoteChangeKind,
        snapshotResyncResult,
        settingsSnapshotResynced,
      },
      {
        remoteUpdatedAt,
        triggeredSync: true,
        triggeredSyncResult:
          formatForegroundProbeSyncResultForDiagnostics(syncRequestResult),
        lastSyncedRemoteUpdatedAt: getLastRemoteProbeInfo()
          .lastSyncedRemoteUpdatedAt || lastSyncedRemoteUpdatedAt,
        sameSessionRemoteWrite: matchedSameSessionRemoteWrite,
        sameDeviceRemoteWrite: matchedSameDeviceRemoteWrite,
        remoteWriter: matchedRemoteWriter,
        writerMatchKind: remoteChangeKind,
      }
    );
  })();

  foregroundProbeInFlightPromise = runPromise;
  scheduleForegroundProbeIndicatorDisplay(
    probeTriggerSource,
    "foreground_probe_visible"
  );
  try {
    return await runPromise;
  } catch (error) {
    const errorMessage = error?.message || String(error);
    console.error(
      `S1 Plus: 前台远端更新探测执行失败(${normalizedReason}):`,
      error
    );
    return finalizeResult({
      status: "failure",
      reason: "probe_execution_error",
      error: errorMessage,
    });
  } finally {
    if (foregroundProbeInFlightPromise === runPromise) {
      foregroundProbeInFlightPromise = null;
      settleForegroundProbeIndicatorDisplay("foreground_probe_finished");
    }
  }
};

/*__S1P_TEST_HOOK_4__*/

const defaultSettings = {
  enablePostBlocking: true,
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
  blockThreadsOnUserBlock: true,
  syncWithNativeBlacklist: true,
  showBlockedByKeywordList: false,
  showManuallyBlockedList: false,
  hideImagesByDefault: false,
  limitImagesBySize: true,
  useS1PlusImageViewer: true,
  imageViewerDefaultFullDisplay: false,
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
  return s1pPageEnhancementProjection.project({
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
  const projection = s1pPageEnhancementProjection.project({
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

  s1pPageEnhancementProjection.project({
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
    s1pSyncSystem.recordLocalMutation();
  } else if (markDataChangedWhenSuppressed) {
    s1pSyncSystem.recordLocalMutation("general", { triggerSync: false });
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

const {
  refreshDocumentTitle,
  notifyTitleSyncStatusUnifiedStateChanged,
  refreshTitleSyncStatusPresenceAndDisplay,
  initializeTitleSyncStatusCrossTabSync,
} = createTitleSyncStatusModule({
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
  getAutoSyncIndicatorWriteInFlightCount: () => autoSyncIndicatorWriteInFlightCount,
  getS1pSyncSystem: () => s1pSyncSystem,
  getSettings,
  invalidateAutoSyncIndicatorDisplayPhaseCache,
  isAutoSyncIndicatorResultPhase,
  normalizeAutoSyncIndicatorPhase,
  normalizeAutoSyncIndicatorState,
});
// --- 界面定制功能 ---
const applyInterfaceCustomizations = () => {
  const settings = getSettings();
  const generalSettingsEnabled = settings.enableGeneralSettings === true;

  const logoLink = document.querySelector("#hd h2 a");
  if (logoLink) {
    if (!logoLink.dataset.s1pOriginalHref) {
      const originalHref = logoLink.getAttribute("href");
      if (typeof originalHref === "string") {
        logoLink.dataset.s1pOriginalHref = originalHref;
      }
    }
    const originalHref = logoLink.dataset.s1pOriginalHref || "./";
    if (generalSettingsEnabled && settings.changeLogoLink) {
      logoLink.setAttribute("href", "./forum.php");
    } else {
      logoLink.setAttribute("href", originalHref);
    }
  }

  const blacklistTip = document.getElementById("hiddenpoststip");
  if (blacklistTip) {
    if (generalSettingsEnabled && settings.hideBlacklistTip) {
      blacklistTip.style.removeProperty("display");
    } else {
      blacklistTip.style.setProperty("display", "block", "important");
    }
  }

  refreshDocumentTitle({ settingsSnapshot: settings });
};

/**
 * [NEW & EXTENDED V6 - SVG & ClassName Support] 创建一个更通用的行内动作菜单
 * @param {HTMLElement} anchorElement - 菜单定位的锚点元素
 * @param {Array<Object>} buttons - 按钮配置数组，例如 [{ label, title, action, className, callback }]
 * @param {Function} [onCloseCallback] - 菜单关闭时执行的回调函数
 */
const createInlineActionMenu = (
  anchorElement,
  buttons,
  onCloseCallback,
  options = {}
) => {
  // 确保同一时间只有一个菜单
  const existingMenu = document.querySelector(".s1p-inline-action-menu");
  if (existingMenu) {
    if (
      existingMenu.s1p_api &&
      typeof existingMenu.s1p_api.destroy === "function"
    ) {
      existingMenu.s1p_api.destroy();
    } else {
      existingMenu.remove();
    }
  }

  const menu = document.createElement("div");
  menu.className = "s1p-inline-action-menu";
  const isAnchorInAuthiActions = Boolean(
    anchorElement?.closest?.(".s1p-authi-actions-wrapper")
  );
  if (isAnchorInAuthiActions) {
    menu.dataset.s1pScope = POPUP_SCOPE_POST_TOOLBAR;
  }

  let isClosing = false;
  let hideTimeout = null;
  const detachHoverListeners = () => {
    anchorElement.removeEventListener("mouseleave", startHideTimer);
    menu.removeEventListener("mouseenter", cancelHideTimer);
    menu.removeEventListener("mouseleave", startHideTimer);
  };
  const notifyClose = () => {
    if (onCloseCallback) onCloseCallback();
  };
  const closeMenu = () => {
    if (isClosing) return;
    isClosing = true;
    cancelHideTimer();
    detachHoverListeners();
    menu.classList.remove("visible");
    setTimeout(() => {
      if (menu.parentNode) menu.remove();
      notifyClose();
    }, 200);
  };
  const destroyMenu = () => {
    if (isClosing) return;
    isClosing = true;
    cancelHideTimer();
    detachHoverListeners();
    if (menu.parentNode) menu.remove();
    notifyClose();
  };

  buttons.forEach((btnConfig) => {
    const button = document.createElement("button");
    button.className = "s1p-action-btn";
    // [新增] 支持自定义 className
    if (btnConfig.className) {
      button.classList.add(...btnConfig.className.split(" "));
    }

    button.dataset.action = btnConfig.action;
    const buttonLabel =
      btnConfig.label === undefined || btnConfig.label === null
        ? ""
        : String(btnConfig.label);
    if (btnConfig.allowLabelHtml === true) {
      button.innerHTML = sanitizeInlineActionLabelHtml(buttonLabel);
    } else {
      button.textContent = buttonLabel;
    }
    menu.appendChild(button);

    button.addEventListener("click", (e) => {
      e.stopPropagation();
      if (btnConfig.callback) {
        btnConfig.callback();
      }
      closeMenu();
    });

    const popover = document.getElementById("s1p-generic-display-popover");
    if (popover && popover.s1p_api && btnConfig.title) {
      button.addEventListener("mouseover", (e) =>
        popover.s1p_api.show(e.currentTarget, btnConfig.title)
      );
      button.addEventListener("mouseout", () => popover.s1p_api.hide());
    }
  });

  document.body.appendChild(menu);

  // --- 定位与显示 ---
  const positionAnchorElement =
    options.positionAnchorElement instanceof Element
      ? options.positionAnchorElement
      : anchorElement;
  const rawAnchorGapPx = Number(options.anchorGapPx);
  const anchorGapPx = Number.isFinite(rawAnchorGapPx)
    ? Math.max(0, rawAnchorGapPx)
    : 4;
  const anchorRect = positionAnchorElement.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();

  const top =
    anchorRect.top +
    window.scrollY +
    anchorRect.height / 2 -
    menuRect.height / 2;
  let left;

  const spaceOnRight = getS1pLayoutViewportWidth() - anchorRect.right;
  const requiredSpace = menuRect.width + 16;

  if (spaceOnRight >= requiredSpace) {
    left = anchorRect.right + window.scrollX + anchorGapPx;
  } else {
    left = anchorRect.left + window.scrollX - menuRect.width - anchorGapPx;
  }

  if (left < window.scrollX) {
    left = window.scrollX + 8;
  }

  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;

  // --- 交互逻辑 ---
  const startHideTimer = () => {
    clearTimeout(hideTimeout);
    hideTimeout = setTimeout(closeMenu, 300);
  };
  const cancelHideTimer = () => {
    clearTimeout(hideTimeout);
    hideTimeout = null;
  };

  anchorElement.addEventListener("mouseleave", startHideTimer);
  menu.addEventListener("mouseenter", cancelHideTimer);
  menu.addEventListener("mouseleave", startHideTimer);
  menu.s1p_api = {
    close: closeMenu,
    destroy: destroyMenu,
    startHideTimer,
    cancelHideTimer,
  };

  requestAnimationFrame(() => {
    menu.classList.add("visible");
  });

  return menu;
};

let navbarAutoSyncIndicatorExpiryTimer = null;
const stopNavbarAutoSyncIndicatorExpiryTimer = () => {
  if (navbarAutoSyncIndicatorExpiryTimer) {
    clearTimeout(navbarAutoSyncIndicatorExpiryTimer);
    navbarAutoSyncIndicatorExpiryTimer = null;
  }
};

const getAutoSyncIndicatorDisplayTimestamp = (stateInput = null) => {
  const source = sanitizeRecordObject(stateInput);
  return (
    Number(
      source.displayTimestamp ||
        source.timestamp ||
        source.lastResolvedTimestamp
    ) || 0
  );
};

const scheduleNavbarAutoSyncIndicatorExpiryTimer = (
  resolvedState,
  displayPhase,
  now = Date.now()
) => {
  stopNavbarAutoSyncIndicatorExpiryTimer();
  if (resolvedState?.displaySubstate === "settling") {
    const settlingStartedAt =
      Number(resolvedState.displaySessionSettlingStartedAt) || 0;
    const completedAt = Number(resolvedState.displaySessionCompletedAt) || 0;
    const settlingUntil =
      resolvedState.displayReason === "push_settling_verification" &&
      settlingStartedAt > 0
        ? settlingStartedAt + AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MAX_MS
        : completedAt + AUTO_SYNC_INDICATOR_DISPLAY_SESSION_SETTLING_MIN_MS;
    const remainingMs = settlingUntil - now;
    if (remainingMs > 0) {
      navbarAutoSyncIndicatorExpiryTimer = setTimeout(() => {
        navbarAutoSyncIndicatorExpiryTimer = null;
        renderNavbarAutoSyncIndicator();
      }, remainingMs + AUTO_SYNC_INDICATOR_EXIT_DURATION_MS + 25);
    }
    return;
  }
  if (!isAutoSyncIndicatorResultPhase(displayPhase)) {
    return;
  }
  const ttlMs = getAutoSyncIndicatorResolvedTtlMs(displayPhase);
  const timestamp = getAutoSyncIndicatorDisplayTimestamp(resolvedState);
  const remainingMs = ttlMs - (now - timestamp);
  if (remainingMs <= 0) {
    return;
  }
  navbarAutoSyncIndicatorExpiryTimer = setTimeout(() => {
    navbarAutoSyncIndicatorExpiryTimer = null;
    renderNavbarAutoSyncIndicator();
  }, remainingMs + AUTO_SYNC_INDICATOR_EXIT_DURATION_MS + 25);
};

/**
 * [NEW] 强制推送处理器，用于手动将本地数据覆盖到云端。
 */
const handleForcePush = async (options = {}) => {
  const icon = document.querySelector("#s1p-nav-sync-btn svg");
  if (icon) icon.classList.add("s1p-syncing");
  if (manualSyncInFlightPromise || forceSyncInFlight) {
    if (options.suppressBusyMessage !== true) {
      showMessage("手动同步正在进行，请稍候...", null);
    }
    if (icon) {
      icon.classList.remove("s1p-syncing");
    }
    emitSyncCompletionLog({
      scope: "force_push",
      scopeLabel: "强制推送",
      outcome: "skipped",
      result: { status: "skipped", reason: "force_sync_busy" },
    });
    return { status: "skipped", reason: "force_sync_busy" };
  }
  forceSyncInFlight = true;
  const manualExecutionAuthority =
    await acquireManualSyncExecutionAuthority({
      // A queued confirmation already crossed the execution boundary. A
      // competing run must win this race without being preempted.
      preemptActiveSync: false,
      operation: "force_push",
      operationId: options.operationId,
    });
  if (!manualExecutionAuthority) {
    if (options.suppressBusyMessage !== true) {
      showMessage("无法取得手动同步锁，请稍后重试。", false);
    }
    forceSyncInFlight = false;
    if (icon) {
      icon.classList.remove("s1p-syncing");
    }
    emitSyncCompletionLog({
      scope: "force_push",
      scopeLabel: "强制推送",
      outcome: "skipped",
      result: { status: "skipped", reason: "manual_sync_busy" },
    });
    return { status: "skipped", reason: "manual_sync_busy" };
  }
  startAutoSyncIndicatorCycle(AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC, {
    operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    reason: "force_push",
  });
  const assertManualSyncLockOwned = (stage) => {
    assertSyncLockOwned(
      SYNC_LOCK_MODE_MANUAL,
      `force_push:${stage}`,
      manualExecutionAuthority.token
    );
  };
  recordSyncAttempt("manual", "force_push");
  let completionResult = null;
  recordSyncTraceEvent("force_push_start", {
    scope: "force_push",
    status: "running",
    message: "强制推送开始",
    details: { triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC },
  });
  showMessage("正在向云端推送数据...", null);
  try {
    assertManualSyncLockOwned("before_export_local_data");
    // [ARCH-INV-1] 与内容读取同一 tick 抓取代数（导出内部有 await）。
    const forcePushCoveredContentGeneration = getLocalContentGeneration();
    const localData = await exportLocalDataObject();
    recordSyncTraceEvent("force_push_export_done", {
      scope: "force_push",
      status: "running",
      message: "强制推送已导出本地数据",
      details: {
        localHash: shortHashForLog(localData.contentHash),
        lastUpdated: localData.lastUpdated || 0,
      },
    });
    assertManualSyncLockOwned("before_push_remote_data");
    const forcePushResult = await pushRemoteData(localData, {
      transport: "gist",
      writerContext: {
        action: "force_push",
        syncMode: "manual",
        threadId: getCurrentThreadId() || "",
      },
    });
    assertManualSyncLockOwned("after_push_remote_data");
    // [FIX] 强制推送后清除残留的清理标记
    clearPendingCleanupInfo();
    clearPendingAutoSyncRequest();
    clearAutoSyncRuntimeQueue();
    clearAutoSyncConflictPause();
    GM_setValue("s1p_last_sync_timestamp", Date.now());
    // [ARCH-INV-1] 成功推送即代表“被推送内容已同步”：写基线并绑定导出代数，
    // 这样推送期间的写入仍会判脏（而不是把新内容吸收成已同步）。
    commitSyncedBaseline({
      syncBaseline: buildSyncBaselineStateForDataPair({
        localDataObject: localData,
        remoteUpdatedAt: forcePushResult?.updatedAt || null,
      }),
      coveredContentGeneration: forcePushCoveredContentGeneration,
      reason: "force_push",
    });
    setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_SUCCESS, {
      source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
      reason: "force_push",
      operation: AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    });
    recordSuccessfulRemoteWriteIfNeeded({
      action: "force_push",
      remoteUpdatedAt: forcePushResult?.updatedAt || null,
      contentHash: localData.contentHash,
      threadId: getCurrentThreadId() || "",
      syncMode: "manual",
      deviceId: getLocalSyncDeviceId(),
      sessionId: SYNC_RUNTIME_SESSION_ID,
    });
    resetAutoSyncFailureState();
    recordSyncSuccess("force_push", "manual", {
      triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
      localSyncDeviceId: getLocalSyncDeviceId(),
      remoteWriter: forcePushResult?.writerMetadata || null,
      localHash: shortHashForLog(localData.contentHash),
      baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
    });
    updateLastSyncTimeDisplay();
    completionResult = { status: "success", action: "force_push" };
    showMessage("推送成功！已更新云端备份。", true);
  } catch (e) {
    if (e?.code === SYNC_LOCK_LOST_CODE) {
      showMessage("手动同步锁已失效，本次任务已中止，请重新发起同步。", false);
      completionResult = {
        status: "skipped",
        reason: "lock_lost",
        stage: e?.syncLockStage || "unknown",
      };
      return completionResult;
    }
    if (e?.code === REMOTE_SYNC_CANCELLED_CODE) {
      completionResult = {
        status: "skipped",
        reason: "manual_override_cancelled",
      };
      showMessage("本次推送已被新的直接同步操作接管。", null);
      return completionResult;
    }
    setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_FAILURE);
    recordSyncFailure(e.message, "manual", {
      triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    });
    updateLastSyncTimeDisplay();
    completionResult = { status: "failure", error: e.message };
    showMessage(`推送失败: ${e.message}`, false);
  } finally {
    emitSyncCompletionLog({
      scope: "force_push",
      scopeLabel: "强制推送",
      outcome: completionResult?.status || "unknown",
      result: completionResult,
    });
    forceSyncInFlight = false;
    releaseManualSyncExecutionAuthority(manualExecutionAuthority);
    refreshAutoSyncIndicatorAfterManualLockRelease();
    if (icon) {
      icon.classList.remove("s1p-syncing");
      setTimeout(() => (icon.style.transform = ""), 1200); // 重置 transform
    }
  }
  return completionResult;
};

const handleForcePull = async (options = {}) => {
  const icon = document.querySelector("#s1p-nav-sync-btn svg");
  if (icon) icon.classList.add("s1p-syncing");
  if (manualSyncInFlightPromise || forceSyncInFlight) {
    if (options.suppressBusyMessage !== true) {
      showMessage("手动同步正在进行，请稍候...", null);
    }
    if (icon) {
      icon.classList.remove("s1p-syncing");
    }
    emitSyncCompletionLog({
      scope: "force_pull",
      scopeLabel: "强制拉取",
      outcome: "skipped",
      result: { status: "skipped", reason: "force_sync_busy" },
    });
    return { status: "skipped", reason: "force_sync_busy" };
  }
  forceSyncInFlight = true;
  const manualExecutionAuthority =
    await acquireManualSyncExecutionAuthority({
      // Do not preempt a run that started while confirmation was open.
      preemptActiveSync: false,
      operation: "force_pull",
      operationId: options.operationId,
    });
  if (!manualExecutionAuthority) {
    if (options.suppressBusyMessage !== true) {
      showMessage("无法取得手动同步锁，请稍后重试。", false);
    }
    forceSyncInFlight = false;
    if (icon) {
      icon.classList.remove("s1p-syncing");
    }
    emitSyncCompletionLog({
      scope: "force_pull",
      scopeLabel: "强制拉取",
      outcome: "skipped",
      result: { status: "skipped", reason: "manual_sync_busy" },
    });
    return { status: "skipped", reason: "manual_sync_busy" };
  }
  startAutoSyncIndicatorCycle(AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC, {
    operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
    reason: "force_pull",
  });
  const pendingForegroundRemoteSyncAtStart =
    getPendingForegroundRemoteSyncRequest();
  const assertManualSyncLockOwned = (stage) => {
    assertSyncLockOwned(
      SYNC_LOCK_MODE_MANUAL,
      `force_pull:${stage}`,
      manualExecutionAuthority.token
    );
  };
  recordSyncAttempt("manual", "force_pull");
  let completionResult = null;
  recordSyncTraceEvent("force_pull_start", {
    scope: "force_pull",
    status: "running",
    message: "强制拉取开始",
    details: { triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC },
  });
  showMessage("正在从云端拉取数据...", null);
  try {
    assertManualSyncLockOwned("before_fetch_remote_data");
    const { data: remoteData, meta: remoteMeta = {} } =
      await fetchRemoteData({ transport: "gist" });
    assertManualSyncLockOwned("after_fetch_remote_data");
    if (Object.keys(remoteData).length === 0) {
      throw new Error("云端没有数据，无法拉取。");
    }
    const validatedRemote = await migrateAndValidateRemoteData(remoteData);
    assertManualSyncLockOwned("before_import_local_data");
    // [S1P-FIX] 调用导入时，传入 suppressPostSync 选项来阻止不必要的二次同步
    const result = applyRemoteSnapshotToLocal({
      remoteDataObject: validatedRemote,
      origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
    });
    assertManualSyncLockOwned("after_import_local_data");
    if (result.success) {
      const syncBaseline = await buildImportedSyncBaselineState({
        remoteDataObject: validatedRemote,
        remoteUpdatedAt: remoteMeta.updatedAt || null,
      });
      // [FIX] 强制拉取成功后清除残留的清理标记
      clearPendingCleanupInfo();
      clearPendingAutoSyncRequest();
      clearAutoSyncRuntimeQueue();
      clearAutoSyncConflictPause();
      GM_setValue("s1p_last_sync_timestamp", Date.now());
      const forcePullBaselineGeneration =
        syncBaseline?.localContentGeneration;
      commitSyncedBaseline({
        syncBaseline,
        coveredContentGeneration:
          forcePullBaselineGeneration !== null &&
          forcePullBaselineGeneration !== undefined &&
          Number.isFinite(Number(forcePullBaselineGeneration))
            ? Number(forcePullBaselineGeneration)
            : getLocalContentGeneration(),
        reason: "force_pull",
      });
      settlePendingForegroundRemoteSyncRequestIfCovered(
        pendingForegroundRemoteSyncAtStart,
        "force_pull_success"
      );
      setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_SUCCESS, {
        source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
        reason: "force_pull",
        operation: AUTO_SYNC_INDICATOR_OPERATION_PULL,
      });
      resetAutoSyncFailureState();
      recordSyncSuccess("force_pull", "manual", {
        triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
        remoteHash: shortHashForLog(validatedRemote.contentHash),
        localHash: shortHashForLog(syncBaseline.localContentHash),
        baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
      });
      updateLastSyncTimeDisplay();
      completionResult = { status: "success", action: "force_pull" };
      showMessage("拉取成功！页面即将刷新以应用新数据。", true);
      setTimeout(() => {
        location.reload();
      }, 1500);
    } else {
      throw new Error(result.message);
    }
  } catch (e) {
    if (e?.code === SYNC_LOCK_LOST_CODE) {
      showMessage("手动同步锁已失效，本次任务已中止，请重新发起同步。", false);
      completionResult = {
        status: "skipped",
        reason: "lock_lost",
        stage: e?.syncLockStage || "unknown",
      };
      return completionResult;
    }
    if (e?.code === REMOTE_SYNC_CANCELLED_CODE) {
      completionResult = {
        status: "skipped",
        reason: "manual_override_cancelled",
      };
      showMessage("本次拉取已被新的直接同步操作接管。", null);
      return completionResult;
    }
    setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_FAILURE);
    recordSyncFailure(e.message, "manual", {
      triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    });
    updateLastSyncTimeDisplay();
    completionResult = { status: "failure", error: e.message };
    showMessage(`拉取失败: ${e.message}`, false);
  } finally {
    emitSyncCompletionLog({
      scope: "force_pull",
      scopeLabel: "强制拉取",
      outcome: completionResult?.status || "unknown",
      result: completionResult,
    });
    forceSyncInFlight = false;
    releaseManualSyncExecutionAuthority(manualExecutionAuthority);
    refreshAutoSyncIndicatorAfterManualLockRelease();
    if (icon) {
      icon.classList.remove("s1p-syncing");
      setTimeout(() => (icon.style.transform = ""), 1200); // 重置 transform
    }
  }
  return completionResult;
};

const getAutoSyncIndicatorSourceLabel = (source) => {
  switch (normalizeAutoSyncIndicatorSource(source)) {
    case AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND:
      return "后台自动同步";
    case AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP:
      return "每日首次同步";
    case AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD:
      return "每次加载检查";
    case AUTO_SYNC_INDICATOR_SOURCE_PAGE_LOAD_VISIBLE:
      return "首次可见检查";
    case AUTO_SYNC_INDICATOR_SOURCE_FOREGROUND_RESUME:
      return "回到前台检查";
    case AUTO_SYNC_INDICATOR_SOURCE_VISIBLE_POLL:
      return "可见页轮询检查";
    case AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC:
      return "手动同步";
    default:
      return "自动同步";
  }
};

const getAutoSyncIndicatorLocalChangeLabel = (sources = null) => {
  const normalizedSources = normalizeAutoSyncIndicatorLocalChangeSources(sources);
  const sourceNames = Object.keys(normalizedSources);
  if (
    sourceNames.length === 1 &&
    sourceNames[0] === "read_progress"
  ) {
    return "阅读进度";
  }
  if (
    sourceNames.length === 1 &&
    (
      sourceNames[0] === "cleanup" ||
      sourceNames[0] === "read_progress_cleanup"
    )
  ) {
    return "清理结果";
  }
  if (
    sourceNames.length > 0 &&
    sourceNames.every((sourceName) =>
      sourceName === "read_progress" ||
      sourceName === "cleanup" ||
      sourceName === "read_progress_cleanup"
    )
  ) {
    return "阅读记录变更";
  }
  return "本地变更";
};

const resolveAutoSyncIndicatorDisplayOperation = (stateInput = null) => {
  const phase =
    normalizeAutoSyncIndicatorPhase(stateInput?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  if (!isAutoSyncIndicatorActivePhase(phase)) {
    return "";
  }
  const reason = normalizeAutoSyncIndicatorReason(
    stateInput?.displayReason || stateInput?.reason
  );
  if (
    reason === "foreground_probe_in_flight" ||
    reason === AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY ||
    reason === AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY
  ) {
    return AUTO_SYNC_INDICATOR_OPERATION_PROBE;
  }
  if (
    stateInput?.displaySessionKind === "local_push_session" &&
    stateInput?.displaySubstate === "settling"
  ) {
    return AUTO_SYNC_INDICATOR_OPERATION_PROBE;
  }

  const explicitOperation =
    normalizeAutoSyncIndicatorOperation(stateInput?.displayOperation) ||
    normalizeAutoSyncIndicatorOperation(stateInput?.operation);
  if (explicitOperation) {
    return explicitOperation;
  }

  const source = normalizeAutoSyncIndicatorSource(
    stateInput?.displaySource || stateInput?.source
  );
  return getDefaultAutoSyncIndicatorOperationForSource(source, reason);
};

const getAutoSyncIndicatorTitle = (stateInput = null) => {
  const resolvedState =
    stateInput && typeof stateInput === "object" && "displayPhase" in stateInput
      ? stateInput
      : s1pSyncSystem.readState({
          surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
          state: stateInput,
        });
  const phase =
    normalizeAutoSyncIndicatorPhase(resolvedState.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const source = normalizeAutoSyncIndicatorSource(
    resolvedState.displaySource || resolvedState.source
  );
  const reason = normalizeAutoSyncIndicatorReason(
    resolvedState.displayReason || resolvedState.reason
  );
  const sourceLabel = getAutoSyncIndicatorSourceLabel(source);
  const displayOperation =
    resolveAutoSyncIndicatorDisplayOperation(resolvedState);
  const displaySubstate = String(resolvedState.displaySubstate || "");
  const displaySessionKind = String(resolvedState.displaySessionKind || "");
  const localChangeLabel = getAutoSyncIndicatorLocalChangeLabel(
    resolvedState.displayPendingSources
  );

  // [ARCH-INV-2] 双通道消费：拉取已结算与推送待办可以同时成立。
  // 单值 displayPhase 按优先级只会显示“待推送”，把“云端更新已拉取”完全遮蔽；
  // 这里用方向槽位补回另一半，避免导航栏再次出现“刚说拉取完成却只显示待推送”。
  const directionalSlots =
    resolvedState && typeof resolvedState === "object"
      ? resolvedState.directional
      : null;
  const pullSlot = directionalSlots?.pull || null;
  const pushSlot = directionalSlots?.push || null;
  if (
    pullSlot &&
    pushSlot &&
    pushSlot.active === true &&
    isAutoSyncIndicatorResultPhase(pullSlot.state) &&
    isAutoSyncIndicatorActivePhase(pushSlot.state)
  ) {
    const pullLabel =
      pullSlot.state === AUTO_SYNC_INDICATOR_PHASE_SUCCESS
        ? "云端更新已拉取"
        : pullSlot.state === AUTO_SYNC_INDICATOR_PHASE_CONFLICT
          ? "云端更新有冲突"
          : "云端更新拉取失败";
    const pushLabel =
      pushSlot.state === AUTO_SYNC_INDICATOR_PHASE_RUNNING
        ? `${localChangeLabel}推送中`
        : `${localChangeLabel}待推送`;
    return `自动同步：${pullLabel}；${pushLabel}`;
  }

  switch (phase) {
    case AUTO_SYNC_INDICATOR_PHASE_PENDING:
      if (
        reason === "manual_override_waiting_execution" ||
        reason === "manual_override_awaiting_confirmation"
      ) {
        if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH) {
          return "自动同步：推送待执行";
        }
        if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL) {
          return "自动同步：拉取待执行";
        }
      }
      if (
        displaySessionKind === "local_push_session" &&
        displaySubstate === "settling"
      ) {
        return "自动同步：推送完成，正在确认云端状态";
      }
      if (
        reason ===
        AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_VERIFICATION_RETRY
      ) {
        return "自动同步：确认云端状态中";
      }
      if (
        reason === AUTO_SYNC_INDICATOR_REASON_FOREGROUND_PROBE_CHANGED_RETRY
      ) {
        return "自动同步：云端有变化，等待本地状态稳定后复查";
      }
      if (
        reason === "foreground_followup_retry" &&
        displayOperation !== AUTO_SYNC_INDICATOR_OPERATION_PULL
      ) {
        return "自动同步：等待本地状态稳定后重试";
      }
      if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH) {
        return `自动同步：${localChangeLabel}待推送`;
      }
      if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL) {
        return "自动同步：云端更新待拉取";
      }
      return sourceLabel === "自动同步"
        ? "自动同步：待处理"
        : `自动同步：${sourceLabel}待处理`;
    case AUTO_SYNC_INDICATOR_PHASE_RUNNING:
      if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH) {
        return `自动同步：${localChangeLabel}推送中`;
      }
      if (displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL) {
        return "自动同步：云端更新拉取中";
      }
      if (
        reason === "foreground_probe_in_flight" ||
        displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PROBE
      ) {
        return "自动同步：正在检查云端更新";
      }
      return sourceLabel === "自动同步"
        ? "自动同步：同步中"
        : `自动同步：${sourceLabel}中`;
    case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
      if (displaySubstate === "done") {
        if (displaySessionKind === "local_push_session") {
          return "自动同步：本地变更已推送";
        }
        if (displaySessionKind === "remote_pull_session") {
          return "自动同步：云端更新已拉取";
        }
      }
      return sourceLabel === "自动同步"
        ? "自动同步：自动同步已完成"
        : `自动同步：${sourceLabel}已完成`;
    case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
      if (reason === "circuit_open") {
        return "自动同步：连续失败，已暂时暂停";
      }
      return sourceLabel === "自动同步"
        ? "自动同步：自动同步失败（待下次同步）"
        : `自动同步：${sourceLabel}失败（待下次同步）`;
    case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
      return sourceLabel === "自动同步"
        ? "自动同步：发现冲突，需全局手动同步"
        : `自动同步：${sourceLabel}发现冲突，需全局手动同步`;
    case AUTO_SYNC_INDICATOR_PHASE_IDLE:
    default:
      return "自动同步：待命";
  }
};

const getAutoSyncIndicatorTooltip = (stateInput = null) => {
  const resolvedState =
    stateInput && typeof stateInput === "object" && "displayPhase" in stateInput
      ? stateInput
      : s1pSyncSystem.readState({
          surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
          state: stateInput,
        });
  const title = getAutoSyncIndicatorTitle(resolvedState);
  const reason = normalizeAutoSyncIndicatorReason(
    resolvedState?.displayReason || resolvedState?.reason
  );
  if (
    reason === "manual_override_waiting_execution" ||
    reason === "manual_override_awaiting_confirmation"
  ) {
    return `${title}；当前同步完成后将再次确认`;
  }
  return title;
};

const getAutoSyncIndicatorDisplayKind = (stateInput = null) => {
  const phase =
    normalizeAutoSyncIndicatorPhase(stateInput?.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  if (isAutoSyncIndicatorActivePhase(phase)) {
    return (
      resolveAutoSyncIndicatorDisplayOperation(stateInput) ||
      AUTO_SYNC_INDICATOR_OPERATION_SYNC
    );
  }
  if (
    phase === AUTO_SYNC_INDICATOR_PHASE_SUCCESS &&
    stateInput?.displayDominantDirection
  ) {
    return normalizeAutoSyncIndicatorOperation(
      stateInput.displayDominantDirection
    ) || phase;
  }
  return phase;
};
const getAutoSyncIndicatorIconHtmlByPhase = (phase, displayKind = "") => {
  const normalizedDisplayKind =
    normalizeAutoSyncIndicatorOperation(displayKind) || displayKind;
  const syncDotsSvg =
    typeof S1P_STATIC_ICONS.sync?.pendingDots === "string"
      ? S1P_STATIC_ICONS.sync.pendingDots
      : "";
  const pushArrowPath = "M11.9999 10.8284L7.0502 15.7782L5.63599 14.364L11.9999 8L18.3639 14.364L16.9497 15.7782L11.9999 10.8284Z";
  const pullArrowPath = "M11.9999 13.1714L16.9497 8.22168L18.3639 9.63589L11.9999 15.9999L5.63599 9.63589L7.0502 8.22168L11.9999 13.1714Z";
  const buildArrowQueueSvg = (arrowPath) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path class="s1p-sync-flow-arrow" d="${arrowPath}"></path><path class="s1p-sync-flow-arrow" d="${arrowPath}"></path><path class="s1p-sync-flow-arrow" d="${arrowPath}"></path></svg>`;
  const pushArrowQueueSvg = buildArrowQueueSvg(pushArrowPath);
  const pullArrowQueueSvg = buildArrowQueueSvg(pullArrowPath);
  const probeSearchSvg =
    typeof S1P_STATIC_ICONS.sync?.probeSearch === "string"
      ? S1P_STATIC_ICONS.sync.probeSearch
      : "";
  const getOperationSvg = () => {
    switch (normalizedDisplayKind) {
      case AUTO_SYNC_INDICATOR_OPERATION_PUSH:
        return pushArrowQueueSvg;
      case AUTO_SYNC_INDICATOR_OPERATION_PULL:
        return pullArrowQueueSvg;
      case AUTO_SYNC_INDICATOR_OPERATION_PROBE:
        return probeSearchSvg;
      default:
        return syncDotsSvg;
    }
  };
  switch (phase) {
    case AUTO_SYNC_INDICATOR_PHASE_PENDING:
    case AUTO_SYNC_INDICATOR_PHASE_RUNNING:
      return getOperationSvg();
    case AUTO_SYNC_INDICATOR_PHASE_SUCCESS:
      return SVG_ICON_SYNC_SUCCESS;
    case AUTO_SYNC_INDICATOR_PHASE_FAILURE:
    case AUTO_SYNC_INDICATOR_PHASE_CONFLICT:
      return SVG_ICON_SYNC_FAILURE;
    case AUTO_SYNC_INDICATOR_PHASE_IDLE:
    default:
      return SVG_ICON_SYNC_IDLE;
  }
};

const createNavbarAutoSyncIndicatorLayer = (phase, displayKind = "") => {
  const layer = document.createElement("span");
  layer.className = "s1p-nav-auto-sync-indicator-layer";
  layer.dataset.phase = phase;
  layer.dataset.kind = displayKind || phase;
  if (displayKind) {
    layer.classList.add(`s1p-auto-sync-layer-kind-${displayKind}`);
  }
  setSanitizedIconHtml(
    layer,
    getAutoSyncIndicatorIconHtmlByPhase(phase, displayKind)
  );
  const svg = layer.querySelector("svg");
  if (svg) {
    svg.classList.add(`s1p-auto-sync-${phase}`);
    if (displayKind) {
      svg.classList.add(`s1p-auto-sync-kind-${displayKind}`);
    }
  }
  return layer;
};

let autoSyncIndicatorDebugOverrideState = null;
let autoSyncIndicatorDebugSequenceTimer = null;
let autoSyncIndicatorDebugSelectedSource =
  AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
let autoSyncIndicatorDebugSelectedOperation = "";

const normalizeAutoSyncIndicatorDebugPhase = (phase, fallback = "") =>
  normalizeAutoSyncIndicatorPhase(
    phase,
    AUTO_SYNC_INDICATOR_DEBUG_PHASE_OPTIONS
  ) || fallback;

const buildAutoSyncIndicatorDebugState = (
  phase,
  source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
  reason = "",
  operation = ""
) => {
  const normalizedPhase = normalizeAutoSyncIndicatorDebugPhase(
    phase,
    AUTO_SYNC_INDICATOR_PHASE_IDLE
  );
  const normalizedSource = normalizeAutoSyncIndicatorSource(source) || "";
  const normalizedReason = normalizeAutoSyncIndicatorReason(reason) || "";
  const normalizedOperation =
    normalizeAutoSyncIndicatorOperation(operation) ||
    getDefaultAutoSyncIndicatorOperationForSource(
      normalizedSource,
      normalizedReason
    );
  const now = Date.now();
  const isIdlePhase = normalizedPhase === AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const isPendingPhase = normalizedPhase === AUTO_SYNC_INDICATOR_PHASE_PENDING;
  if (isIdlePhase) {
    return {
      phase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
      timestamp: now,
      token: "",
      source: "",
      reason: "",
      operation: "",
      lastResolvedPhase: AUTO_SYNC_INDICATOR_PHASE_IDLE,
      lastResolvedTimestamp: now,
      lastResolvedSource: "",
      lastResolvedReason: "",
    };
  }
  return {
    phase: normalizedPhase,
    timestamp: now,
    token: `debug_${normalizedPhase}_${now}`,
    source: normalizedSource,
    reason: normalizedReason,
    operation: normalizedOperation,
    lastResolvedPhase:
      isPendingPhase ? AUTO_SYNC_INDICATOR_PHASE_IDLE : normalizedPhase,
    lastResolvedTimestamp: now,
    lastResolvedSource: isPendingPhase ? "" : normalizedSource,
    lastResolvedReason: isPendingPhase ? "" : normalizedReason,
  };
};

const stopAutoSyncIndicatorDebugSequence = () => {
  if (autoSyncIndicatorDebugSequenceTimer) {
    clearTimeout(autoSyncIndicatorDebugSequenceTimer);
    autoSyncIndicatorDebugSequenceTimer = null;
  }
};

const setAutoSyncIndicatorDebugOverride = (state) => {
  stopAutoSyncIndicatorDebugSequence();
  autoSyncIndicatorDebugOverrideState = state;
  renderNavbarAutoSyncIndicator(state);
};

const clearAutoSyncIndicatorDebugOverride = () => {
  stopAutoSyncIndicatorDebugSequence();
  autoSyncIndicatorDebugOverrideState = null;
  renderNavbarAutoSyncIndicator();
};

const normalizeAutoSyncIndicatorDebugSequenceStep = (
  step,
  {
    source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
    reason = "debug_sequence",
    operation = "",
  } = {}
) => {
  const rawStep =
    step && typeof step === "object" ? step : { phase: step };
  const normalizedPhase = normalizeAutoSyncIndicatorDebugPhase(rawStep.phase);
  if (!normalizedPhase) {
    return null;
  }
  const hasOwnSource = Object.prototype.hasOwnProperty.call(rawStep, "source");
  const hasOwnReason = Object.prototype.hasOwnProperty.call(rawStep, "reason");
  const hasOwnOperation = Object.prototype.hasOwnProperty.call(
    rawStep,
    "operation"
  );
  return {
    phase: normalizedPhase,
    source:
      normalizeAutoSyncIndicatorSource(hasOwnSource ? rawStep.source : source) ||
      AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
    reason:
      normalizeAutoSyncIndicatorReason(hasOwnReason ? rawStep.reason : reason) ||
      "debug_sequence",
    operation: hasOwnOperation
      ? normalizeAutoSyncIndicatorOperation(rawStep.operation)
      : normalizeAutoSyncIndicatorOperation(operation),
  };
};

const runAutoSyncIndicatorDebugSequence = (
  steps = AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_STEPS,
  {
    source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
    reason = "debug_sequence",
    operation = "",
    stepDelayMs = 700,
    loop = false,
  } = {}
) => {
  stopAutoSyncIndicatorDebugSequence();
  const rawSteps = Array.isArray(steps)
    ? steps
    : AUTO_SYNC_INDICATOR_DEBUG_DEFAULT_SEQUENCE_STEPS;
  const normalizedSteps = rawSteps
    .map((step) =>
      normalizeAutoSyncIndicatorDebugSequenceStep(step, {
        source,
        reason,
        operation,
      })
    )
    .filter(Boolean);
  if (normalizedSteps.length === 0) {
    clearAutoSyncIndicatorDebugOverride();
    return;
  }
  let index = 0;
  const renderNext = () => {
    const nextStep = normalizedSteps[index];
    autoSyncIndicatorDebugOverrideState = buildAutoSyncIndicatorDebugState(
      nextStep.phase,
      nextStep.source,
      `${nextStep.reason}:${nextStep.phase}`,
      nextStep.operation
    );
    renderNavbarAutoSyncIndicator(autoSyncIndicatorDebugOverrideState);
    index += 1;
    if (index >= normalizedSteps.length) {
      if (!loop) {
        autoSyncIndicatorDebugSequenceTimer = null;
        return;
      }
      index = 0;
    }
    autoSyncIndicatorDebugSequenceTimer = setTimeout(
      renderNext,
      Math.max(0, Number(stepDelayMs) || 0)
    );
  };
  renderNext();
};

const buildAutoSyncIndicatorDebugDisplayState = (stateInput) => {
  const previewState = normalizeAutoSyncIndicatorState(stateInput);
  const displayOperation =
    normalizeAutoSyncIndicatorOperation(previewState.operation) || "";
  return {
    ...previewState,
    displayPhase: normalizeAutoSyncIndicatorDebugPhase(
      previewState.phase,
      AUTO_SYNC_INDICATOR_PHASE_IDLE
    ),
    displaySource: normalizeAutoSyncIndicatorSource(previewState.source) || "",
    displayReason: normalizeAutoSyncIndicatorReason(previewState.reason) || "",
    displayOperation,
    displayDominantDirection:
      displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
      displayOperation === AUTO_SYNC_INDICATOR_OPERATION_PULL
        ? displayOperation
        : "",
  };
};

const formatAutoSyncIndicatorDebugDisplaySummary = (displayState) => {
  if (!displayState) {
    return "—";
  }
  const displayPhase =
    normalizeAutoSyncIndicatorPhase(displayState.displayPhase, {
      allowRunning: true,
      allowPending: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const displayOperation =
    resolveAutoSyncIndicatorDisplayOperation(displayState) || "";
  return displayOperation ? `${displayPhase} / ${displayOperation}` : displayPhase;
};

const updateAutoSyncIndicatorDebugPanelState = () => {
  const panel = document.getElementById(AUTO_SYNC_INDICATOR_DEBUG_PANEL_ID);
  if (!panel) {
    return;
  }
  const actualState = getAutoSyncIndicatorState();
  const previewState = autoSyncIndicatorDebugOverrideState;
  const actualDisplayState = s1pSyncSystem.readState({
    surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
    state: actualState,
  });
  const previewDisplayState = previewState
    ? buildAutoSyncIndicatorDebugDisplayState(previewState)
    : null;
  [
    ["actual-phase", actualState.phase || AUTO_SYNC_INDICATOR_PHASE_IDLE],
    ["actual-source", actualState.source || "—"],
    [
      "actual-operation",
      resolveAutoSyncIndicatorDisplayOperation(actualDisplayState) || "—",
    ],
    [
      "actual-display",
      formatAutoSyncIndicatorDebugDisplaySummary(actualDisplayState),
    ],
    ["preview-phase", previewState?.phase || "无"],
    ["preview-source", previewState?.source || "—"],
    [
      "preview-operation",
      previewDisplayState
        ? resolveAutoSyncIndicatorDisplayOperation(previewDisplayState) || "—"
        : "—",
    ],
    [
      "preview-display",
      formatAutoSyncIndicatorDebugDisplaySummary(previewDisplayState),
    ],
    [
      "selected-source",
      autoSyncIndicatorDebugSelectedSource || "—",
    ],
    [
      "selected-operation",
      autoSyncIndicatorDebugSelectedOperation || "自动",
    ],
  ].forEach(([statusKey, text]) => {
    const statusEl = panel.querySelector(
      `[data-s1p-auto-sync-debug-status='${statusKey}']`
    );
    if (statusEl) {
      statusEl.textContent = text;
    }
  });
  panel
    .querySelectorAll("[data-s1p-auto-sync-debug-source]")
    .forEach((button) => {
      const isActive =
        button.dataset.s1pAutoSyncDebugSource ===
        autoSyncIndicatorDebugSelectedSource;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  panel
    .querySelectorAll("[data-s1p-auto-sync-debug-operation]")
    .forEach((button) => {
      const isActive =
        (button.dataset.s1pAutoSyncDebugOperation || "") ===
        autoSyncIndicatorDebugSelectedOperation;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
};

const ensureS1pDebugPanelHost = () => {
  let host = document.getElementById("s1p-debug-panel-host");
  if (host) {
    return host;
  }
  host = document.createElement("div");
  host.id = "s1p-debug-panel-host";
  document.body.appendChild(host);
  return host;
};

const createS1pDebugButton = ({
  label = "",
  action = "",
  kind = "",
  sizeClassName = "",
  source = "",
  operation = null,
} = {}) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `s1p-btn ${sizeClassName || ""} s1p-debug-btn`.trim();
  button.textContent = label;
  if (action) {
    button.dataset.s1pDebugAction = action;
  }
  if (kind) {
    button.dataset.kind = kind;
  }
  if (source) {
    button.dataset.s1pAutoSyncDebugSource = source;
  }
  if (operation !== null) {
    button.dataset.s1pAutoSyncDebugOperation = operation || "";
  }
  return button;
};

const createS1pDebugPanelGroup = ({
  label = "",
  layoutClassName = "s1p-debug-panel-actions",
  buttons = [],
} = {}) => {
  const group = document.createElement("div");
  group.className = "s1p-debug-panel-group";

  if (label) {
    const labelEl = document.createElement("div");
    labelEl.className = "s1p-debug-panel-group-label";
    labelEl.textContent = label;
    group.appendChild(labelEl);
  }

  const actions = document.createElement("div");
  actions.className = layoutClassName;
  buttons.forEach((buttonConfig) => {
    actions.appendChild(createS1pDebugButton(buttonConfig));
  });
  group.appendChild(actions);
  return group;
};

const createS1pDebugPanelShell = ({
  id,
  title = "",
  note = "",
  statusMarkup = "",
  closeAriaLabel = "关闭调试面板",
  closeTooltipText = "关闭调试面板",
  onAction = null,
  onCollapse = null,
  onHide = null,
}) => {
  const panel = document.createElement("div");
  panel.id = id;
  panel.className = "s1p-debug-panel s1p-glass-panel";

  const head = document.createElement("div");
  head.className = "s1p-debug-panel-head";

  const titleEl = document.createElement("div");
  titleEl.className = "s1p-debug-panel-title";
  titleEl.textContent = title;
  head.appendChild(titleEl);

  const headActions = document.createElement("div");
  headActions.className = "s1p-debug-panel-head-actions";
  const collapseButton = document.createElement("button");
  collapseButton.type = "button";
  collapseButton.className =
    `${MODAL_CLOSE_BUTTON_BASE_CLASS} s1p-debug-collapse-btn`;
  collapseButton.setAttribute("aria-label", "收起调试面板");
  setCustomTooltip(collapseButton, "收起调试面板");
  setSanitizedIconHtml(collapseButton, DEBUG_COLLAPSE_ICON_SVG);
  headActions.appendChild(collapseButton);
  headActions.appendChild(
    createModalCloseButton({
      ariaLabel: closeAriaLabel,
      tooltipText: closeTooltipText,
    })
  );
  head.appendChild(headActions);
  panel.appendChild(head);

  if (note) {
    const noteEl = document.createElement("div");
    noteEl.className = "s1p-debug-panel-note";
    noteEl.textContent = note;
    panel.appendChild(noteEl);
  }

  if (statusMarkup) {
    const statusWrapper = document.createElement("div");
    statusWrapper.className = "s1p-debug-panel-status";
    statusWrapper.innerHTML = statusMarkup;
    panel.appendChild(statusWrapper);
  }

  panel.addEventListener("click", (event) => {
    if (event.target.closest(".s1p-debug-collapse-btn")) {
      if (typeof onCollapse === "function") {
        onCollapse(panel);
      }
      return;
    }
    if (event.target.closest(".s1p-settings-close-btn")) {
      panel.classList.add("s1p-hidden");
      if (typeof onHide === "function") {
        onHide(panel);
      }
      return;
    }
    const button = event.target.closest("[data-s1p-debug-action]");
    if (!(button instanceof HTMLButtonElement)) {
      return;
    }
    const action = String(button.dataset.s1pDebugAction || "");
    if (!action) {
      return;
    }
    if (typeof onAction === "function") {
      onAction(action, button);
    }
  });

  return panel;
};

const getDebugPanelFAB = () => document.getElementById(DEBUG_PANEL_FAB_ID);

const removeDebugPanelFAB = () => {
  const fab = getDebugPanelFAB();
  if (!fab) {
    return;
  }
  if (fab.__s1pDebugFabClearHoverTimer) {
    fab.__s1pDebugFabClearHoverTimer();
  }
  fab.remove();
};

const setDebugPanelFABCloseReady = (fab, closeReady) => {
  if (!fab) {
    return;
  }
  fab.classList.toggle("s1p-fab-close-ready", closeReady === true);
  fab.setAttribute(
    "aria-label",
    closeReady === true ? "关闭调试面板" : "展开调试面板"
  );
  setCustomTooltip(
    fab,
    closeReady === true ? "关闭调试面板" : "展开调试面板"
  );
};

const createDebugPanelFAB = ({ hidden = false } = {}) => {
  const existing = getDebugPanelFAB();
  if (existing) {
    existing.classList.toggle("s1p-fab-hidden", hidden === true);
    return existing;
  }

  const host = ensureS1pDebugPanelHost();
  const fab = document.createElement("button");
  fab.id = DEBUG_PANEL_FAB_ID;
  fab.type = "button";
  fab.className = `s1p-debug-fab s1p-glass-panel${hidden ? " s1p-fab-hidden" : ""}`;
  fab.setAttribute("aria-label", "展开调试面板");
  setCustomTooltip(fab, "展开调试面板");

  const bugIcon = document.createElement("span");
  bugIcon.className = "s1p-fab-icon";
  setSanitizedIconHtml(bugIcon, DEBUG_FAB_ICON_SVG);
  const closeIcon = document.createElement("span");
  closeIcon.className = "s1p-fab-x-icon";
  setSanitizedIconHtml(closeIcon, MODAL_CLOSE_BUTTON_ICON_SVG);
  fab.append(bugIcon, closeIcon);

  let hoverTimer = null;
  const clearHoverTimer = () => {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
  };
  fab.__s1pDebugFabClearHoverTimer = clearHoverTimer;
  fab.addEventListener("mouseenter", () => {
    clearHoverTimer();
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      setDebugPanelFABCloseReady(fab, true);
    }, DEBUG_HOVER_REVEAL_MS);
  });
  fab.addEventListener("mouseleave", () => {
    clearHoverTimer();
    setDebugPanelFABCloseReady(fab, false);
  });
  fab.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (fab.classList.contains("s1p-fab-close-ready")) {
      collapseDebugPanel(document.getElementById(DEBUG_UNIFIED_PANEL_ID), fab);
      return;
    }
    expandDebugPanel(document.getElementById(DEBUG_UNIFIED_PANEL_ID), fab);
  });

  host.appendChild(fab);
  return fab;
};

const finishDebugPanelTransition = (panel, fab) => {
  if (panel) {
    panel.classList.remove("s1p-collapsing", "s1p-expanding");
    panel.style.transform = "";
    panel.style.opacity = "";
    panel.style.removeProperty?.("--s1p-debug-panel-morph-scale-x");
    panel.style.removeProperty?.("--s1p-debug-panel-morph-scale-y");
  }
  if (fab) {
    fab.classList.remove("s1p-collapsing", "s1p-expanding");
    fab.style.transform = "";
    fab.style.opacity = "";
  }
};

const setDebugPanelMorphScale = (panel, fab) => {
  try {
    const panelRect = panel?.getBoundingClientRect?.();
    const fabRect = fab?.getBoundingClientRect?.();
    if (
      !panelRect ||
      !fabRect ||
      panelRect.width <= 0 ||
      panelRect.height <= 0 ||
      fabRect.width <= 0 ||
      fabRect.height <= 0
    ) {
      return;
    }
    const scaleX = Math.max(
      0.04,
      Math.min(1, fabRect.width / panelRect.width)
    );
    const scaleY = Math.max(
      0.04,
      Math.min(1, fabRect.height / panelRect.height)
    );
    panel.style.setProperty?.(
      "--s1p-debug-panel-morph-scale-x",
      scaleX.toFixed(4)
    );
    panel.style.setProperty?.(
      "--s1p-debug-panel-morph-scale-y",
      scaleY.toFixed(4)
    );
  } catch (error) {}
};

const clearDebugPanelTransitionTimer = (panel) => {
  if (!panel?.__s1pDebugPanelTransitionTimer) {
    return;
  }
  clearTimeout(panel.__s1pDebugPanelTransitionTimer);
  panel.__s1pDebugPanelTransitionTimer = null;
  panel.__s1pDebugPanelTransitionKind = "";
};

const collapseDebugPanel = (panel, fab = null) => {
  const targetPanel = panel || document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (!(targetPanel instanceof HTMLElement)) {
    setDebugConsoleState(DEBUG_CONSOLE_STATE_COLLAPSED);
    createDebugPanelFAB({ hidden: false });
    startLogCollector();
    return;
  }
  const targetFab = fab || createDebugPanelFAB({ hidden: false });
  setDebugConsoleState(DEBUG_CONSOLE_STATE_COLLAPSED);
  startLogCollector();
  setDebugPanelFABCloseReady(targetFab, false);
  setDebugPanelMorphScale(targetPanel, targetFab);
  targetPanel.classList.remove("s1p-hidden", "s1p-expanding");
  targetPanel.classList.add("s1p-collapsing", "s1p-collapsed");
  targetFab.classList.remove("s1p-fab-hidden", "s1p-expanding");
  targetFab.classList.add("s1p-collapsing");
  clearDebugPanelTransitionTimer(targetPanel);
  targetPanel.__s1pDebugPanelTransitionKind = "collapse";
  targetPanel.__s1pDebugPanelTransitionTimer = setTimeout(() => {
    if (
      targetPanel.__s1pDebugPanelTransitionKind === "collapse" &&
      getDebugConsoleState() === DEBUG_CONSOLE_STATE_COLLAPSED
    ) {
      targetPanel.classList.add("s1p-hidden");
    }
    targetPanel.__s1pDebugPanelTransitionTimer = null;
    targetPanel.__s1pDebugPanelTransitionKind = "";
    finishDebugPanelTransition(targetPanel, targetFab);
  }, DEBUG_PANEL_TRANSITION_MS);
};

const expandDebugPanel = (panel = null, fab = null) => {
  const targetFab = fab || getDebugPanelFAB();
  setDebugConsoleState(DEBUG_CONSOLE_STATE_EXPANDED);
  startLogCollector();
  setDebugPanelFABCloseReady(targetFab, false);

  let targetPanel = panel || document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (!(targetPanel instanceof HTMLElement)) {
    targetPanel = initializeDebugUnifiedPanel({
      persistVisible: true,
      activeTab: "log",
      forceState: DEBUG_CONSOLE_STATE_EXPANDED,
    });
  }
  if (!(targetPanel instanceof HTMLElement)) {
    return targetPanel;
  }
  clearDebugPanelTransitionTimer(targetPanel);
  if (targetFab) {
    setDebugPanelMorphScale(targetPanel, targetFab);
  }
  targetPanel.classList.remove("s1p-hidden", "s1p-collapsed", "s1p-collapsing");
  targetPanel.classList.add("s1p-expanding");
  if (targetFab) {
    targetFab.classList.remove("s1p-collapsing");
    targetFab.classList.add("s1p-expanding", "s1p-fab-hidden");
  }
  targetPanel.__s1pDebugPanelTransitionKind = "expand";
  targetPanel.__s1pDebugPanelTransitionTimer = setTimeout(() => {
    targetPanel.__s1pDebugPanelTransitionTimer = null;
    targetPanel.__s1pDebugPanelTransitionKind = "";
    finishDebugPanelTransition(targetPanel, targetFab);
  }, DEBUG_PANEL_TRANSITION_MS);
  return targetPanel;
};

const hideDebugUnifiedPanel = () => {
  const panel = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (panel) {
    clearDebugPanelTransitionTimer(panel);
    panel.classList.add("s1p-hidden");
    panel.classList.remove("s1p-collapsed", "s1p-collapsing", "s1p-expanding");
  }
  removeDebugPanelFAB();
  setDebugConsoleState(DEBUG_CONSOLE_STATE_CLOSED);
  stopLogCollector();
};

const DEBUG_UNIFIED_TABS = Object.freeze([
  { key: "log", label: "日志与诊断" },
  { key: "indicator", label: "指示器调试" },
  { key: "ui-components", label: "UI 组件" },
]);

const normalizeDebugUnifiedTabKey = (tabKey = "") =>
  DEBUG_UNIFIED_TABS.some((tab) => tab.key === tabKey) ? tabKey : "log";

const switchDebugUnifiedPanelTab = (tabKey = "log") => {
  const panel = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (!panel) {
    return;
  }
  const activeTab = normalizeDebugUnifiedTabKey(tabKey);
  panel.querySelectorAll("[data-tab]").forEach((button) => {
    const isActive = button.dataset.tab === activeTab;
    button.classList.toggle("active", isActive);
  });
  positionDebugUnifiedPanelTabSlider();
  panel.querySelectorAll("[data-s1p-debug-tab-pane]").forEach((pane) => {
    const isActive = pane.dataset.s1pDebugTabPane === activeTab;
    pane.classList.toggle("is-active", isActive);
    pane.classList.toggle("s1p-hidden", !isActive);
  });
  if (activeTab === "log") {
    markLogDirty();
    renderLogPanel();
    updateSyncDiagnosticsPanel();
  } else if (activeTab === "indicator") {
    updateAutoSyncIndicatorDebugPanelState();
  }
};

const positionDebugUnifiedPanelTabSlider = () => {
  const panel = document.getElementById(DEBUG_UNIFIED_PANEL_ID);
  if (!panel) return;
  const tabsDiv = panel.querySelector(".s1p-tabs");
  if (!tabsDiv) return;
  const slider = tabsDiv.querySelector(".s1p-tab-slider");
  const activeBtn = tabsDiv.querySelector(".s1p-tab-btn.active");
  if (!slider || !activeBtn) return;
  const tabsRect = tabsDiv.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  slider.style.left = `${btnRect.left - tabsRect.left}px`;
  slider.style.width = `${btnRect.width}px`;
  slider.style.transition =
    "left 0.25s ease, width 0.25s ease";
};

const getSelectedAutoSyncIndicatorDebugSource = () =>
  normalizeAutoSyncIndicatorSource(autoSyncIndicatorDebugSelectedSource) ||
  AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;

const getSelectedAutoSyncIndicatorDebugOperation = () =>
  normalizeAutoSyncIndicatorOperation(autoSyncIndicatorDebugSelectedOperation);

const triggerAutoSyncIndicatorDebugAction = (action) => {
  const normalizedAction = String(action || "");
  const phaseButton = AUTO_SYNC_INDICATOR_DEBUG_PHASE_BUTTONS.find(
    (buttonConfig) => buttonConfig.action === normalizedAction
  );
  if (phaseButton) {
    setAutoSyncIndicatorDebugOverride(
      buildAutoSyncIndicatorDebugState(
        phaseButton.phase,
        getSelectedAutoSyncIndicatorDebugSource(),
        phaseButton.reason,
        getSelectedAutoSyncIndicatorDebugOperation()
      )
    );
    return;
  }

  const sourceButton = AUTO_SYNC_INDICATOR_DEBUG_SOURCE_BUTTONS.find(
    (buttonConfig) => buttonConfig.action === normalizedAction
  );
  if (sourceButton) {
    autoSyncIndicatorDebugSelectedSource =
      normalizeAutoSyncIndicatorSource(sourceButton.source) ||
      AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND;
    updateAutoSyncIndicatorDebugPanelState();
    return;
  }

  const operationButton = AUTO_SYNC_INDICATOR_DEBUG_OPERATION_BUTTONS.find(
    (buttonConfig) => buttonConfig.action === normalizedAction
  );
  if (operationButton) {
    autoSyncIndicatorDebugSelectedOperation =
      normalizeAutoSyncIndicatorOperation(operationButton.operation) || "";
    updateAutoSyncIndicatorDebugPanelState();
    return;
  }

  const sequenceButton = AUTO_SYNC_INDICATOR_DEBUG_SEQUENCE_BUTTONS.find(
    (buttonConfig) => buttonConfig.action === normalizedAction
  );
  if (sequenceButton) {
    runAutoSyncIndicatorDebugSequence(sequenceButton.steps, {
      source: getSelectedAutoSyncIndicatorDebugSource(),
      operation: getSelectedAutoSyncIndicatorDebugOperation(),
      reason: sequenceButton.reason,
      stepDelayMs: 900,
      loop: false,
    });
    return;
  }

  if (normalizedAction === "stop") {
    stopAutoSyncIndicatorDebugSequence();
    return;
  }
  if (normalizedAction === "clear") {
    clearAutoSyncIndicatorDebugOverride();
  }
};

const createAutoSyncIndicatorDebugTabContent = () => {
  const panel = document.createElement("div");
  panel.id = AUTO_SYNC_INDICATOR_DEBUG_PANEL_ID;
  panel.className = "s1p-debug-tab-pane s1p-hidden s1p-debug-section";
  panel.dataset.s1pDebugTabPane = "indicator";

  const noteEl = document.createElement("div");
  noteEl.className = "s1p-debug-panel-note";
  noteEl.textContent = "只覆盖导航指示器显示，不修改真实同步状态。";
  panel.appendChild(noteEl);

  const statusWrapper = document.createElement("div");
  statusWrapper.className = "s1p-debug-panel-status";
  statusWrapper.innerHTML = `
      <span>实际 phase</span><strong data-s1p-auto-sync-debug-status="actual-phase">—</strong>
      <span>实际 source</span><strong data-s1p-auto-sync-debug-status="actual-source">—</strong>
      <span>实际 operation</span><strong data-s1p-auto-sync-debug-status="actual-operation">—</strong>
      <span>实际显示</span><strong data-s1p-auto-sync-debug-status="actual-display">—</strong>
      <span>预览 phase</span><strong data-s1p-auto-sync-debug-status="preview-phase">无</strong>
      <span>预览 source</span><strong data-s1p-auto-sync-debug-status="preview-source">—</strong>
      <span>预览 operation</span><strong data-s1p-auto-sync-debug-status="preview-operation">—</strong>
      <span>预览显示</span><strong data-s1p-auto-sync-debug-status="preview-display">—</strong>
      <span>选择 source</span><strong data-s1p-auto-sync-debug-status="selected-source">—</strong>
      <span>选择 operation</span><strong data-s1p-auto-sync-debug-status="selected-operation">自动</strong>
    `;
  panel.appendChild(statusWrapper);

  AUTO_SYNC_INDICATOR_DEBUG_PANEL_GROUPS.forEach((groupConfig) => {
    panel.appendChild(createS1pDebugPanelGroup(groupConfig));
  });
  return panel;
};

const initializeAutoSyncIndicatorDebugPanel = () => {
  initializeDebugUnifiedPanel({
    activeTab: "indicator",
    persistVisible: true,
  });
  updateAutoSyncIndicatorDebugPanelState();
  return document.getElementById(AUTO_SYNC_INDICATOR_DEBUG_PANEL_ID);
};

const getNavbarAutoSyncIndicatorTransitionClassNames = (
  fromPhase = "",
  toPhase = "",
  fromKind = "",
  toKind = ""
) => {
  const normalizedFrom =
    normalizeAutoSyncIndicatorPhase(fromPhase, {
      allowRunning: true,
    }) || "";
  const normalizedTo =
    normalizeAutoSyncIndicatorPhase(toPhase, {
      allowRunning: true,
    }) || "";
  const normalizedFromKind =
    normalizeAutoSyncIndicatorOperation(fromKind) || normalizedFrom;
  const normalizedToKind =
    normalizeAutoSyncIndicatorOperation(toKind) || normalizedTo;
  const result = {
    entering: "",
    exiting: "",
  };
  const addEntering = (className) => {
    if (!className) {
      return;
    }
    result.entering = [result.entering, className].filter(Boolean).join(" ");
  };
  const addExiting = (className) => {
    if (!className) {
      return;
    }
    result.exiting = [result.exiting, className].filter(Boolean).join(" ");
  };
  if (
    normalizedFrom === AUTO_SYNC_INDICATOR_PHASE_IDLE &&
    normalizedTo === AUTO_SYNC_INDICATOR_PHASE_PENDING
  ) {
    addEntering("s1p-auto-sync-transition-idle-to-pending");
    addExiting("s1p-auto-sync-transition-idle-to-pending-origin");
    return result;
  }
  if (
    normalizedFrom === AUTO_SYNC_INDICATOR_PHASE_PENDING &&
    normalizedTo === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
    normalizedFromKind === normalizedToKind &&
    (
      normalizedToKind === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
      normalizedToKind === AUTO_SYNC_INDICATOR_OPERATION_PULL
    )
  ) {
    addEntering("s1p-auto-sync-transition-pending-to-running");
    addExiting("s1p-auto-sync-transition-pending-to-running-origin");
    return result;
  }
  if (
    normalizedFrom === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
    normalizedTo === AUTO_SYNC_INDICATOR_PHASE_RUNNING &&
    normalizedFromKind === AUTO_SYNC_INDICATOR_OPERATION_PROBE &&
    (
      normalizedToKind === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
      normalizedToKind === AUTO_SYNC_INDICATOR_OPERATION_PULL
    )
  ) {
    addEntering("s1p-auto-sync-transition-probe-to-operation");
    addExiting("s1p-auto-sync-transition-probe-to-operation-origin");
    return result;
  }
  if (
    isAutoSyncIndicatorActivePhase(normalizedFrom) &&
    normalizedTo === AUTO_SYNC_INDICATOR_PHASE_IDLE
  ) {
    addEntering("s1p-auto-sync-transition-active-to-idle");
    addExiting("s1p-auto-sync-transition-soft-exit");
  } else if (
    isAutoSyncIndicatorActivePhase(normalizedFrom) &&
    isAutoSyncIndicatorResultPhase(normalizedTo)
  ) {
    addEntering("s1p-auto-sync-transition-soft-enter");
    addExiting("s1p-auto-sync-transition-soft-exit");
  } else if (
    isAutoSyncIndicatorResultPhase(normalizedFrom) &&
    normalizedTo === AUTO_SYNC_INDICATOR_PHASE_IDLE
  ) {
    addEntering("s1p-auto-sync-transition-active-to-idle");
    addExiting("s1p-auto-sync-transition-soft-exit");
  } else if (
    normalizedFrom &&
    normalizedTo &&
    normalizedFrom !== normalizedTo
  ) {
    addEntering("s1p-auto-sync-transition-soft-enter");
    addExiting("s1p-auto-sync-transition-soft-exit");
  }
  if (
    normalizedFromKind === AUTO_SYNC_INDICATOR_OPERATION_PROBE &&
    normalizedToKind !== AUTO_SYNC_INDICATOR_OPERATION_PROBE
  ) {
    addExiting("s1p-auto-sync-transition-probe-origin");
  }
  return result;
};

const addNavbarAutoSyncIndicatorClassNames = (element, classNames = "") => {
  if (!element || !classNames) {
    return;
  }
  String(classNames)
    .split(/\s+/)
    .filter(Boolean)
    .forEach((className) => element.classList.add(className));
};

const getNavbarAutoSyncIndicatorLayerDisplayKind = (layer) =>
  layer?.dataset?.kind || layer?.dataset?.phase || "";

const getNavbarAutoSyncIndicatorTransitionTargetLayer = (
  iconHost,
  displayPhase,
  displayKind
) => {
  if (!iconHost?.__s1pAutoSyncIndicatorCleanupTimer) {
    return null;
  }
  const layers = Array.from(
    iconHost.querySelectorAll(".s1p-nav-auto-sync-indicator-layer")
  );
  const targetLayer = layers[layers.length - 1];
  if (
    targetLayer &&
    targetLayer.dataset.phase === displayPhase &&
    getNavbarAutoSyncIndicatorLayerDisplayKind(targetLayer) === displayKind
  ) {
    return targetLayer;
  }
  return null;
};

const stabilizeNavbarAutoSyncIndicatorLayers = (iconHost) => {
  if (!iconHost) {
    return null;
  }
  if (iconHost.__s1pAutoSyncIndicatorCleanupTimer) {
    clearTimeout(iconHost.__s1pAutoSyncIndicatorCleanupTimer);
    iconHost.__s1pAutoSyncIndicatorCleanupTimer = null;
  }
  const layers = Array.from(
    iconHost.querySelectorAll(".s1p-nav-auto-sync-indicator-layer")
  );
  if (layers.length === 0) {
    delete iconHost.dataset.renderedPhase;
    delete iconHost.dataset.renderedKind;
    return null;
  }
  const activeLayer = layers[layers.length - 1];
  layers.slice(0, -1).forEach((layer) => layer.remove());
  activeLayer.classList.remove(
    "is-entering",
    "is-exiting"
  );
  activeLayer.classList.add("is-active");
  iconHost.dataset.renderedPhase = activeLayer.dataset.phase || "";
  iconHost.dataset.renderedKind =
    getNavbarAutoSyncIndicatorLayerDisplayKind(activeLayer);
  return activeLayer;
};

const getNavbarPersistentSyncAlertDescriptor = () => {
  const conflictPauseState = getActiveAutoSyncConflictPause();
  if (conflictPauseState) {
    const pauseReason = String(conflictPauseState.reason || "");
    const pauseTimestamp = Number(conflictPauseState.timestamp) || 0;
    if (pauseReason === "local_changed_during_sync") {
      return {
        type: "local_changed_during_sync",
        signature: `pause:${pauseReason}:${pauseTimestamp}`,
        text: "全局同步暂停：本地改动待确认",
        title:
          "自动同步期间检测到本地改动，已暂停全局自动处理。点击“全局同步”会比较整套 S1 Plus 数据，而不是只处理当前帖子。",
        preflightLeadHtml:
          "自动同步期间检测到本地改动，已暂停自动拉取，等待一次全局手动同步来决定整套数据的去向。",
        actionLabel: "全局同步",
        busyLabel: "全局同步中...",
        preflightConfirmLabel: "开始全局同步",
        dismissLabel: "忽略本次",
      };
    }
    if (pauseReason === "startup_local_newer") {
      return {
        type: "startup_local_newer",
        signature: `pause:${pauseReason}:${pauseTimestamp}`,
        text: "全局同步暂停：本地数据较新",
        title:
          "启动时发现本地数据比云端更新，已暂停自动推送。点击“全局同步”会比较整套 S1 Plus 数据，而不是只处理当前帖子。",
        preflightLeadHtml:
          "启动时发现本地数据比云端更新，自动推送已暂停，需要一次全局手动同步来决定保留本地还是云端。",
        actionLabel: "全局同步",
        busyLabel: "全局同步中...",
        preflightConfirmLabel: "开始全局同步",
        dismissLabel: "忽略本次",
      };
    }
    return {
      type: "conflict_paused",
      signature: `pause:${pauseReason || "generic"}:${pauseTimestamp}`,
      text: "全局同步暂停：冲突待决定",
      title:
        "自动同步检测到全局冲突，已暂停自动处理。点击“全局同步”会比较整套 S1 Plus 数据，而不是只处理当前帖子。",
      preflightLeadHtml:
        "自动同步检测到本地与云端可能同时有变化，需要一次全局手动同步来决定保留哪一侧。",
      actionLabel: "全局同步",
      busyLabel: "全局同步中...",
      preflightConfirmLabel: "开始全局同步",
      dismissLabel: "忽略本次",
    };
  }

  const circuitState = getAutoSyncCircuitState();
  if (circuitState.open) {
    const resumeTime = new Date(circuitState.until).toLocaleTimeString("zh-CN", {
      hour12: false,
    });
    return {
      type: "circuit_open",
      signature: `circuit_open:${Number(circuitState.until) || 0}`,
      text: "全局同步暂停：连续失败",
      title: `自动同步连续失败，预计 ${resumeTime} 后自动恢复。点击“全局同步”可立即改为一次手动比较。`,
      preflightLeadHtml:
        "自动同步已因连续失败进入暂停状态，这次会改为一次全局手动同步，重新检查云端与本地的整套差异。",
      actionLabel: "全局同步",
      busyLabel: "全局同步中...",
      preflightConfirmLabel: "开始全局同步",
      dismissLabel: "忽略本次",
    };
  }

  return null;
};

const ensureNavbarPersistentSyncAlertElement = () => {
  const settings = getSettings();
  const existingAlert = document.getElementById("s1p-nav-sync-sticky-alert");
  const managerLink = document.getElementById("s1p-nav-link");
  if (!settings.syncRemoteEnabled || !managerLink) {
    if (existingAlert) {
      existingAlert.remove();
    }
    return null;
  }

  if (existingAlert) {
    return existingAlert;
  }

  const li = document.createElement("li");
  li.id = "s1p-nav-sync-sticky-alert";
  li.classList.add("s1p-has-tooltip");
  li.setAttribute("aria-live", "polite");

  const wrap = document.createElement("span");
  wrap.className = "s1p-nav-sync-sticky-alert-wrap";

  const text = document.createElement("span");
  text.className = "s1p-nav-sync-sticky-alert-text";

  const actionButton = document.createElement("button");
  actionButton.type = "button";
  actionButton.className = "s1p-nav-sync-sticky-alert-action";

  const dismissButton = document.createElement("button");
  dismissButton.type = "button";
  dismissButton.className = "s1p-nav-sync-sticky-alert-dismiss";

  wrap.appendChild(text);
  wrap.appendChild(actionButton);
  wrap.appendChild(dismissButton);
  li.appendChild(wrap);

  const indicator = document.getElementById("s1p-nav-auto-sync-indicator");
  const syncButton = document.getElementById("s1p-nav-sync-btn");
  if (indicator) {
    indicator.insertAdjacentElement("afterend", li);
  } else if (syncButton) {
    syncButton.insertAdjacentElement("afterend", li);
  } else {
    managerLink.insertAdjacentElement("afterend", li);
  }

  return li;
};

const renderNavbarPersistentSyncAlert = () => {
  const descriptor = getNavbarPersistentSyncAlertDescriptor();
  if (!descriptor) {
    clearNavbarPersistentSyncAlertDismissedSignature();
    document.getElementById("s1p-nav-sync-sticky-alert")?.remove();
    requestNavbarLayoutReconcile();
    return;
  }
  const descriptorSignature = String(descriptor.signature || "");
  const dismissedSignature = getNavbarPersistentSyncAlertDismissedSignature();
  if (
    dismissedSignature &&
    descriptorSignature &&
    dismissedSignature !== descriptorSignature
  ) {
    clearNavbarPersistentSyncAlertDismissedSignature();
  } else if (
    dismissedSignature &&
    descriptorSignature &&
    dismissedSignature === descriptorSignature
  ) {
    document.getElementById("s1p-nav-sync-sticky-alert")?.remove();
    requestNavbarLayoutReconcile();
    return;
  }

  const alertLi = ensureNavbarPersistentSyncAlertElement();
  if (!alertLi) {
    return;
  }

  const textEl = alertLi.querySelector(".s1p-nav-sync-sticky-alert-text");
  const actionBtn = alertLi.querySelector(".s1p-nav-sync-sticky-alert-action");
  const dismissBtn = alertLi.querySelector(".s1p-nav-sync-sticky-alert-dismiss");
  if (
    !(textEl instanceof HTMLElement) ||
    !(actionBtn instanceof HTMLButtonElement) ||
    !(dismissBtn instanceof HTMLButtonElement)
  ) {
    return;
  }

  alertLi.dataset.alertType = descriptor.type;
  alertLi.dataset.alertSignature = descriptorSignature;
  textEl.textContent = descriptor.text;
  dismissBtn.textContent = descriptor.dismissLabel || "忽略本次";
  const applyActionButtonState = ({ busy }) => {
    const isBusy = Boolean(busy);
    actionBtn.textContent = isBusy
      ? descriptor.busyLabel || "同步中..."
      : descriptor.actionLabel || "全局同步";
    actionBtn.dataset.busy = isBusy ? "true" : "false";
    actionBtn.setAttribute("aria-busy", isBusy ? "true" : "false");
  };
  applyActionButtonState({ busy: isManualSyncActionBusy() });
  actionBtn.onclick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isManualSyncActionBusy()) {
      showMessage("手动同步正在进行，请稍候...", null);
      return;
    }
    createAdvancedConfirmationModal(
      "发起全局手动同步",
      createManualSyncPreflightHtml({
        currentThreadId: getCurrentThreadId() || "",
        pendingCleanupInfo: getPendingCleanupInfo(),
        triggerDescriptor: descriptor,
      }),
      [
        {
          text: "取消",
          className: "s1p-cancel",
          action: () => {},
        },
        {
          text: descriptor.preflightConfirmLabel || "开始全局同步",
          className: "s1p-confirm",
          action: async () => {
            if (isManualSyncActionBusy()) {
              showMessage("手动同步正在进行，请稍候...", null);
              return;
            }
            applyActionButtonState({ busy: true });
            try {
              clearNavbarPersistentSyncAlertDismissedSignature();
              await s1pSyncSystem.requestSync({ kind: "manual_sync" });
            } catch (error) {
              console.error("S1 Plus: 常驻同步提示触发手动同步失败:", error);
            } finally {
              renderNavbarPersistentSyncAlert();
            }
          },
        },
      ],
      {
        modalClassName: "s1p-sync-modal",
        contentSize: "expanded",
        allowBodyHtml: true,
      }
    );
  };
  dismissBtn.disabled = false;
  dismissBtn.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!descriptorSignature) {
      return;
    }
    setNavbarPersistentSyncAlertDismissedSignature(descriptorSignature);
    document.getElementById("s1p-nav-sync-sticky-alert")?.remove();
    requestNavbarLayoutReconcile();
  };

  setCustomTooltip(alertLi, descriptor.title || descriptor.text);
  requestNavbarLayoutReconcile();
};

const ensureNavbarAutoSyncIndicatorElement = () => {
  const settings = getSettings();
  const existingIndicator = document.getElementById("s1p-nav-auto-sync-indicator");
  const managerLink = document.getElementById("s1p-nav-link");
  if (
    !hasEnabledAutoSyncIndicatorPath(settings) ||
    !managerLink
  ) {
    if (existingIndicator) {
      existingIndicator.remove();
    }
    stopNavbarAutoSyncIndicatorExpiryTimer();
    return null;
  }

  if (existingIndicator) {
    return existingIndicator;
  }

  const li = document.createElement("li");
  li.id = "s1p-nav-auto-sync-indicator";
  li.setAttribute("aria-hidden", "true");
  li.classList.add("s1p-has-tooltip");
  const wrap = document.createElement("span");
  wrap.className = "s1p-nav-auto-sync-indicator-wrap";
  const icon = document.createElement("span");
  icon.className = "s1p-nav-auto-sync-indicator-icon";
  wrap.appendChild(icon);
  li.appendChild(wrap);

  const syncButton = document.getElementById("s1p-nav-sync-btn");
  if (syncButton) {
    syncButton.insertAdjacentElement("afterend", li);
  } else {
    managerLink.insertAdjacentElement("afterend", li);
  }

  return li;
};

const renderNavbarAutoSyncIndicator = (stateInput = null) => {
  const indicatorLi = ensureNavbarAutoSyncIndicatorElement();
  if (!indicatorLi) {
    return;
  }

  const iconHost = indicatorLi.querySelector(".s1p-nav-auto-sync-indicator-icon");
  if (!iconHost) {
    return;
  }

  const isDebugPreviewActive =
    autoSyncIndicatorDebugOverrideState &&
    typeof autoSyncIndicatorDebugOverrideState === "object";
  const effectiveStateInput = isDebugPreviewActive
    ? autoSyncIndicatorDebugOverrideState
    : stateInput;
  const resolvedState = isDebugPreviewActive
    ? buildAutoSyncIndicatorDebugDisplayState(effectiveStateInput)
    : s1pSyncSystem.readState({
        surface: SYNC_INDICATOR_STATE_PROJECTION_SURFACE_NAVBAR,
        state: effectiveStateInput,
      });
  const displayPhase =
    normalizeAutoSyncIndicatorPhase(resolvedState.displayPhase, {
      allowRunning: true,
    }) || AUTO_SYNC_INDICATOR_PHASE_IDLE;
  const displayKind = getAutoSyncIndicatorDisplayKind(resolvedState);
  const reducedMotion = isS1pReducedMotionPreferred();
  const currentLayer =
    getNavbarAutoSyncIndicatorTransitionTargetLayer(
      iconHost,
      displayPhase,
      displayKind
    ) || stabilizeNavbarAutoSyncIndicatorLayers(iconHost);
  const currentPhase = currentLayer?.dataset.phase || "";
  const currentKind = getNavbarAutoSyncIndicatorLayerDisplayKind(currentLayer);

  if (currentPhase !== displayPhase || currentKind !== displayKind) {
    const nextLayer = createNavbarAutoSyncIndicatorLayer(
      displayPhase,
      displayKind
    );
    const transitionClassNames = getNavbarAutoSyncIndicatorTransitionClassNames(
      currentPhase,
      displayPhase,
      currentKind,
      displayKind
    );
    if (!currentLayer || reducedMotion) {
      nextLayer.classList.add("is-active");
      iconHost.replaceChildren(nextLayer);
    } else {
      currentLayer.classList.remove("is-active");
      currentLayer.classList.add("is-exiting");
      addNavbarAutoSyncIndicatorClassNames(
        currentLayer,
        transitionClassNames.exiting
      );
      nextLayer.classList.add("is-entering");
      addNavbarAutoSyncIndicatorClassNames(
        nextLayer,
        transitionClassNames.entering
      );
      iconHost.appendChild(nextLayer);
      iconHost.__s1pAutoSyncIndicatorCleanupTimer = setTimeout(() => {
        if (!nextLayer.isConnected) {
          return;
        }
        iconHost.replaceChildren(nextLayer);
        nextLayer.classList.remove("is-entering");
        nextLayer.classList.add("is-active");
        iconHost.__s1pAutoSyncIndicatorCleanupTimer = null;
      }, AUTO_SYNC_INDICATOR_TRANSITION_CLEANUP_MS);
    }
    iconHost.dataset.renderedPhase = displayPhase;
    iconHost.dataset.renderedKind = displayKind;
  }

  indicatorLi.dataset.syncState = displayPhase;
  indicatorLi.dataset.syncKind = displayKind;
  indicatorLi.dataset.syncSource =
    normalizeAutoSyncIndicatorSource(resolvedState.displaySource) || "";
  indicatorLi.dataset.syncSession = resolvedState.displaySessionKind || "";
  indicatorLi.dataset.syncSubstate = resolvedState.displaySubstate || "";
  // [ARCH-INV-2] 双通道可观测：单图标只能显示一个方向，但两个槽位都必须对外可见，
  // 否则“拉取已成功但仍在待推送”这种组合在 DOM 和诊断里都无从查证。
  indicatorLi.dataset.syncPull = resolvedState.directional?.pull?.state || "";
  indicatorLi.dataset.syncPush = resolvedState.directional?.push?.state || "";
  indicatorLi.dataset.syncPullActive =
    resolvedState.directional?.pull?.active === true ? "yes" : "no";
  indicatorLi.dataset.syncPushActive =
    resolvedState.directional?.push?.active === true ? "yes" : "no";
  setCustomTooltip(indicatorLi, getAutoSyncIndicatorTooltip(resolvedState));
  if (isDebugPreviewActive) {
    stopNavbarAutoSyncIndicatorExpiryTimer();
  } else {
    scheduleNavbarAutoSyncIndicatorExpiryTimer(
      resolvedState,
      displayPhase
    );
  }
  renderNavbarPersistentSyncAlert();
  updateAutoSyncIndicatorDebugPanelState();
};

const registerAutoSyncIndicatorDebugApi = () => {
  const host = typeof globalThis !== "undefined" ? globalThis : window;
  if (!host) {
    return;
  }
  const debugApi = {
    getActualState: () => getAutoSyncIndicatorState(),
    getPreviewState: () => autoSyncIndicatorDebugOverrideState,
    showPanel: () => initializeAutoSyncIndicatorDebugPanel(),
    hidePanel: () => hideDebugUnifiedPanel(),
    clear: () => clearAutoSyncIndicatorDebugOverride(),
    stop: () => stopAutoSyncIndicatorDebugSequence(),
    show: (
      phase,
      {
        source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        reason = "debug_manual",
        operation = "",
      } = {}
    ) =>
      setAutoSyncIndicatorDebugOverride(
        buildAutoSyncIndicatorDebugState(phase, source, reason, operation)
      ),
    demo: (stepDelayMs = 700) =>
      runAutoSyncIndicatorDebugSequence(undefined, {
        stepDelayMs,
        source: getSelectedAutoSyncIndicatorDebugSource(),
        operation: getSelectedAutoSyncIndicatorDebugOperation(),
      }),
  };
  AUTO_SYNC_INDICATOR_DEBUG_PHASE_BUTTONS.forEach(
    ({ action, phase, reason }) => {
      debugApi[action] = (
        source = AUTO_SYNC_INDICATOR_SOURCE_BACKGROUND,
        operation = ""
      ) =>
        setAutoSyncIndicatorDebugOverride(
          buildAutoSyncIndicatorDebugState(phase, source, reason, operation)
        );
    }
  );
  AUTO_SYNC_INDICATOR_DEBUG_SEQUENCE_BUTTONS.forEach(
    ({ action, steps, reason }) => {
      if (action === "demo") {
        return;
      }
      debugApi[action] = (stepDelayMs = 800, loop = false) =>
        runAutoSyncIndicatorDebugSequence(steps, {
          stepDelayMs,
          loop,
          reason,
          source: getSelectedAutoSyncIndicatorDebugSource(),
          operation: getSelectedAutoSyncIndicatorDebugOperation(),
        });
    }
  );
  debugApi.pendingToRunning = (stepDelayMs = 800, loop = false) =>
    runAutoSyncIndicatorDebugSequence(
      [
        { phase: AUTO_SYNC_INDICATOR_PHASE_PENDING },
        { phase: AUTO_SYNC_INDICATOR_PHASE_RUNNING },
      ],
      {
        stepDelayMs,
        loop,
        reason: "debug_pending_to_running",
        source: getSelectedAutoSyncIndicatorDebugSource(),
        operation: getSelectedAutoSyncIndicatorDebugOperation(),
      }
    );
  host.__s1pAutoSyncIndicatorDebug = debugApi;
};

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
} = createDebugModule({
  SCRIPT_VERSION,
  S1P_UI_SHOWCASE_DATA,
  getS1pStaticIcon,
  getS1pDiagnosticConsoleWrite: () => s1pDiagnosticConsoleWrite,
  s1pSetSyncPageLifecycleUnloading,
  getS1pLayoutViewportWidth,
  getS1pLayoutViewportHeight,
  getPostHashTargetCandidateIds,
  getPostAnchorScrollOffsetPx,
  getPostHashAnchorScrollTop,
  setSanitizedIconHtml,
  getIsInitialSyncInProgress: () => isInitialSyncInProgress,
  getIsBackgroundAutoSyncInProgress: () => isBackgroundAutoSyncInProgress,
  getForegroundRemoteSyncRecoveryRequestId: () => foregroundRemoteSyncRecoveryRequestId,
  getDefaultManualSyncIntentCoordinator: () => defaultManualSyncIntentCoordinator,
  getSyncExecutionSettlementDepth: () => syncExecutionSettlementDepth,
  isManualSyncActionBusy,
  BACKGROUND_SYNC_OWNER_ID,
  GLOBAL_SYNC_LOCK_KEY,
  SVG_ICON_RESIZE_DIAGONAL,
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
  s1pImageViewer,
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

const initializeAutoSyncIndicatorCrossTabSync = () => {
  if (window.__s1pAutoSyncIndicatorCrossTabSyncBound) {
    return;
  }
  window.__s1pAutoSyncIndicatorCrossTabSyncBound = true;

  if (typeof GM_addValueChangeListener === "function") {
    GM_addValueChangeListener(
      AUTO_SYNC_INDICATOR_STATE_KEY,
      (_key, _oldValue, newValue, isCrossContextChange) => {
        const nextState = normalizeAutoSyncIndicatorState(newValue);
        const currentStateSnapshot = getAutoSyncIndicatorState();
        const differsFromCurrentCache = hasComparableValueChanged(
          currentStateSnapshot,
          nextState
        );
        if (
          !isCrossContextChange &&
          (autoSyncIndicatorWriteInFlightCount > 0 || !differsFromCurrentCache)
        ) {
          return;
        }
        renderNavbarAutoSyncIndicator(nextState);
      }
    );
    GM_addValueChangeListener(AUTO_SYNC_CONFLICT_PAUSE_KEY, () => {
      renderNavbarPersistentSyncAlert();
    });
    GM_addValueChangeListener(AUTO_SYNC_CIRCUIT_OPEN_UNTIL_KEY, () => {
      renderNavbarPersistentSyncAlert();
    });
  }

  const refreshIndicator = () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    renderNavbarAutoSyncIndicator();
    renderNavbarPersistentSyncAlert();
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      refreshIndicator();
    }
  });
  window.addEventListener("focus", refreshIndicator);
  window.addEventListener("pageshow", refreshIndicator);
};

const updateNavbarSyncButton = () => {
  const settings = getSettings();
  const existingBtnLi = document.getElementById("s1p-nav-sync-btn");
  const managerLink = document.getElementById("s1p-nav-link");
  if (!settings.syncRemoteEnabled) {
    if (existingBtnLi) existingBtnLi.remove();
    document.getElementById("s1p-nav-auto-sync-indicator")?.remove();
    document.getElementById("s1p-nav-sync-sticky-alert")?.remove();
    requestNavbarLayoutReconcile();
    return;
  }

  if (existingBtnLi || !managerLink) {
    renderNavbarAutoSyncIndicator();
    renderNavbarPersistentSyncAlert();
    requestNavbarLayoutReconcile();
    return;
  }

  const li = document.createElement("li");
  li.id = "s1p-nav-sync-btn";
  const a = document.createElement("a");
  a.href = "javascript:void(0);";
  // --- [核心修正] 恢复为原始的、基于“填充(fill)”的实心图标定义 ---
  setSanitizedIconHtml(
    a,
    SVG_ICON_SYNC_REFRESH
  );
  li.appendChild(a);

  let activeMenu = null;
  const pullIconSVG =
    typeof S1P_STATIC_ICONS.sync?.pull === "string"
      ? S1P_STATIC_ICONS.sync.pull
      : "";
  const pushIconSVG =
    typeof S1P_STATIC_ICONS.sync?.push === "string"
      ? S1P_STATIC_ICONS.sync.push
      : "";
  const openSyncChoiceMenu = () => {
    const existingMenu = document.querySelector(".s1p-inline-action-menu");
    if (existingMenu && existingMenu === activeMenu) {
      existingMenu.s1p_api?.cancelHideTimer?.();
      return;
    }
    activeMenu = createInlineActionMenu(
      li,
      [
        {
          label: `${pullIconSVG} <span>拉取</span>`,
          allowLabelHtml: true,
          action: "pull",
          title:
            "先比较云端与本地：云端更新就安全拉取，仅阅读进度分歧会自动合并，核心数据冲突会先让你选择；不会直接覆盖本地。",
          callback: () =>
            s1pSyncSystem.requestSync({
              kind: "manual_sync",
              options: { preferredDirection: "pull" },
            }),
        },
        {
          label: `${pushIconSVG} <span>推送</span>`,
          allowLabelHtml: true,
          action: "push",
          title:
            "先比较云端与本地：本地较新就推送，仅阅读进度分歧会自动合并，核心数据冲突会先让你选择；不会直接覆盖云端。",
          callback: () =>
            s1pSyncSystem.requestSync({
              kind: "manual_sync",
              options: { preferredDirection: "push" },
            }),
        },
      ],
      () => {
        activeMenu = null;
      },
      {
        positionAnchorElement: a.querySelector("svg"),
        anchorGapPx: 8,
      }
    );
  };
  a.addEventListener("click", (e) => {
    e.preventDefault();
    openSyncChoiceMenu();
  });
  li.addEventListener("mouseenter", openSyncChoiceMenu);
  setCustomTooltip(
    a,
    "点击或悬停选择全局比较后拉取或推送；两种方向都会先比较云端与本地，只有覆盖式操作保留在设置里。"
  );

  managerLink.insertAdjacentElement("afterend", li);
  renderNavbarAutoSyncIndicator();
  renderNavbarPersistentSyncAlert();
  requestNavbarLayoutReconcile();
};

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
} = createNavbarModule({
  getS1pLayoutViewportWidth,
  NARROW_SCREEN_MAX_WIDTH_PX,
  setCustomTooltip,
  getSettings,
  updateNavbarSyncButton,
  createManagementModal: (...args) => createManagementModal(...args),
});

// --- [NEW] Helper function for search component
/**
 * Escapes special characters in a string for use in a regular expression.
 * @param {string} str The string to escape.
 * @returns {string} The escaped string.
 */
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Recursively finds and highlights text in a DOM node without breaking HTML.
 * @param {Node} node The starting DOM node.
 * @param {RegExp} regex The regex to match text with.
 */
function highlightTextInNode(node, regex) {
  if (node.nodeType === 3) {
    // Text node
    const text = node.textContent;
    const matches = [...text.matchAll(regex)];
    if (matches.length > 0) {
      const fragment = document.createDocumentFragment();
      let lastIndex = 0;
      matches.forEach((match) => {
        if (match.index > lastIndex) {
          fragment.appendChild(
            document.createTextNode(text.substring(lastIndex, match.index))
          );
        }
        const mark = document.createElement("mark");
        mark.className = "s1p-highlight";
        mark.textContent = match[0];
        fragment.appendChild(mark);
        lastIndex = match.index + match[0].length;
      });
      if (lastIndex < text.length) {
        fragment.appendChild(
          document.createTextNode(text.substring(lastIndex))
        );
      }
      node.parentNode.replaceChild(fragment, node);
    }
  } else if (
    node.nodeType === 1 &&
    node.childNodes &&
    !/^(script|style)$/i.test(node.tagName)
  ) {
    // Element node
    const children = Array.from(node.childNodes);
    for (const child of children) {
      highlightTextInNode(child, regex);
    }
  }
}

// --- [NEW] 设置面板列表搜索：关键词解析、匹配与高亮 ---
function getSettingsModalSearchKeywords(rawQuery) {
  return String(rawQuery || "")
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((keyword) => keyword.length > 0);
}

function buildSettingsModalSearchTextFromParts(parts) {
  return (Array.isArray(parts) ? parts : [])
    .map((part) => String(part ?? ""))
    .join(" ")
    .toLowerCase();
}

function matchesSettingsModalSearchKeywords(searchText, keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return true;
  }
  const normalizedSearchText = String(searchText || "").toLowerCase();
  return keywords.every((keyword) => normalizedSearchText.includes(keyword));
}

function buildSettingsModalSearchHighlightRegex(keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return null;
  }
  return new RegExp(keywords.map(escapeRegExp).join("|"), "gi");
}

function highlightSettingsModalSearchMatches(scopeElement, selectors, keywords) {
  const highlightRegex = buildSettingsModalSearchHighlightRegex(keywords);
  if (
    !highlightRegex ||
    !scopeElement ||
    typeof scopeElement.querySelectorAll !== "function" ||
    !Array.isArray(selectors)
  ) {
    return;
  }
  selectors.forEach((selector) => {
    if (!selector) {
      return;
    }
    scopeElement.querySelectorAll(selector).forEach((node) => {
      highlightTextInNode(node, highlightRegex);
    });
  });
}

function filterSettingsModalBookmarkItemsByKeywords(bookmarkItems, keywords) {
  if (!Array.isArray(bookmarkItems) || bookmarkItems.length === 0) {
    return [];
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return bookmarkItems;
  }
  return bookmarkItems.filter((bookmarkItem) => {
    const rawPostId = String(bookmarkItem?.postId ?? "");
    const authorName = String(
      bookmarkItem?.authorName || `用户 #${bookmarkItem?.authorId ?? "?"}`
    );
    const threadTitle = String(bookmarkItem?.threadTitle || "");
    const localFullText = String(bookmarkItem?.postContent || "");
    const previewText = String(bookmarkItem?.contentPreview || "");
    return matchesSettingsModalSearchKeywords(
      buildSettingsModalSearchTextFromParts([
        rawPostId,
        authorName,
        threadTitle,
        localFullText || previewText,
      ]),
      keywords
    );
  });
}

function buildSettingsModalBlockedUserSearchText(userId, blockedUser) {
  return buildSettingsModalSearchTextFromParts([
    userId,
    blockedUser?.name || `用户 #${userId}`,
    blockedUser?.remark || "",
  ]);
}

function filterSettingsModalBlockedUserIds(blockedUsers, userIds, keywords) {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return [];
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return userIds;
  }
  const safeBlockedUsers =
    blockedUsers && typeof blockedUsers === "object" ? blockedUsers : {};
  return userIds.filter((userId) =>
    matchesSettingsModalSearchKeywords(
      buildSettingsModalBlockedUserSearchText(
        userId,
        safeBlockedUsers[userId]
      ),
      keywords
    )
  );
}

function buildSettingsModalTagItemSearchText(tagItem) {
  const userId = String(tagItem?.[0] ?? "");
  const tagData =
    tagItem?.[1] && typeof tagItem[1] === "object" ? tagItem[1] : {};
  return buildSettingsModalSearchTextFromParts([
    userId,
    tagData.name || `用户 #${userId}`,
    tagData.tag || "",
  ]);
}

function filterSettingsModalTagItems(tagItems, keywords) {
  if (!Array.isArray(tagItems) || tagItems.length === 0) {
    return [];
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return tagItems;
  }
  return tagItems.filter((tagItem) =>
    matchesSettingsModalSearchKeywords(
      buildSettingsModalTagItemSearchText(tagItem),
      keywords
    )
  );
}

function buildSettingsModalManualThreadSearchText(threadId, blockedThread) {
  return buildSettingsModalSearchTextFromParts([
    threadId,
    blockedThread?.title || "",
    blockedThread?.reason || "",
  ]);
}

function filterSettingsModalManualThreadIds(
  blockedThreads,
  threadIds,
  keywords
) {
  if (!Array.isArray(threadIds) || threadIds.length === 0) {
    return [];
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return threadIds;
  }
  const safeBlockedThreads =
    blockedThreads && typeof blockedThreads === "object"
      ? blockedThreads
      : {};
  return threadIds.filter((threadId) =>
    matchesSettingsModalSearchKeywords(
      buildSettingsModalManualThreadSearchText(
        threadId,
        safeBlockedThreads[threadId]
      ),
      keywords
    )
  );
}

function buildSettingsModalBlockedPostSearchText(post) {
  return buildSettingsModalSearchTextFromParts([
    post?.postId,
    post?.floor,
    post?.authorName,
    post?.authorId,
  ]);
}

function filterSettingsModalBlockedPostThreadGroups(threadGroups, keywords) {
  if (!Array.isArray(threadGroups) || threadGroups.length === 0) {
    return [];
  }
  if (!Array.isArray(keywords) || keywords.length === 0) {
    return threadGroups;
  }
  return threadGroups
    .map((threadGroup) => {
      const threadSearchText = buildSettingsModalSearchTextFromParts([
        threadGroup?.threadId,
        threadGroup?.threadTitle,
      ]);
      const posts = Array.isArray(threadGroup?.posts)
        ? threadGroup.posts
        : [];
      const matchedPosts = posts.filter((post) =>
        matchesSettingsModalSearchKeywords(
          `${threadSearchText} ${buildSettingsModalBlockedPostSearchText(
              post
            )}`,
          keywords
        )
      );
      if (matchedPosts.length === 0) {
        return null;
      }
      return { ...threadGroup, posts: matchedPosts };
    })
    .filter(Boolean);
}
/*__S1P_TEST_HOOK_20__*/

// --- UI 创建（由外部库 S1Plus-UI.lib.js 提供，仅 L44621–L58826） ---
if (typeof createS1pUiModule !== "function") {
  throw new Error("S1 Plus: 缺少依赖库 S1Plus-UI.lib.js（请检查外部库加载配置）。");
}
const s1pUiModule = createS1pUiModule({
  imageViewer: {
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
  },
  settings: {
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
    LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG,
    LINK_OPEN_MODE_HELP_TOOLTIP_TEXT,
    LINK_OPEN_MODE_TOOLTIP_TEMPLATE,
    LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID,
    NARROW_SCREEN_MAX_WIDTH_PX,
    normalizeBoundedIntegerValue,
    normalizeCustomNavLinks,
    OPEN_IN_NEW_TAB_CONTROL_CONFIGS,
    S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS,
    S1P_SETTINGS_SECONDARY_GLASS_CLASS,
    S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS,
    s1pSettingsSemantics,
    saveSettings,
    setNestedValue,
    SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG,
    SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT,
    SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE,
    SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID,
  },
  coreData: {
    blockPost,
    blockThread,
    blockUser,
    BOOKMARK_PANEL_PREVIEW_MAX_LENGTH,
    buildBookmarkContentPreview,
    buildMergedReadProgressPayload,
    buildReadProgressProvenance,
    buildUserBlockConfirmText,
    consumeBackgroundOpenThreadHint,
    deleteThreadReadProgress,
    getDynamicallyHiddenThreads: () => dynamicallyHiddenThreads,
    setDynamicallyHiddenThreads: (value) => {
      dynamicallyHiddenThreads = value;
    },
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
    getPendingReadProgressDataForRefresh: () => pendingReadProgressDataForRefresh,
    setPendingReadProgressDataForRefresh: (value) => {
      pendingReadProgressDataForRefresh = value;
    },
    READ_INDICATOR_CONTENT_GAP_PX,
    READ_INDICATOR_RIGHT_SAFE_GAP_PX,
    READ_PROGRESS_CONFIRM_VISIBLE_MS,
    READ_PROGRESS_DELETE_REVEAL_DELAY_MS,
    READ_PROGRESS_INTERACTION_CONFIRM_KEYS,
    READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS,
    READ_PROGRESS_PARSE_DEBUG,
    READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS,
    READ_PROGRESS_PERSIST_DEBOUNCE_MS,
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
  },
  syncLocksAndScheduler: {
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
    getIsInitialSyncInProgress: () => isInitialSyncInProgress,
    isManualSyncActionBusy,
    isSyncLockOwned,
    MANUAL_SYNC_LOCK_KEY,
    getReadProgressSyncDebounceDueAt: () => readProgressSyncDebounceDueAt,
    getReadProgressSyncDebounceReason: () => readProgressSyncDebounceReason,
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
    getSyncExecutionSettlementDepth: () => syncExecutionSettlementDepth,
  },
  syncIndicatorAndManual: {
    applyAutoPullRefreshPolicy,
    AUTO_SYNC_INDICATOR_OPERATION_PULL,
    AUTO_SYNC_INDICATOR_OPERATION_PUSH,
    AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
    AUTO_SYNC_INDICATOR_PHASE_FAILURE,
    AUTO_SYNC_INDICATOR_PHASE_IDLE,
    AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
    AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
    createAutoPullRefreshMessages,
    getDefaultManualSyncIntentCoordinatorRef: () => defaultManualSyncIntentCoordinator,
    setDefaultManualSyncIntentCoordinatorRef: (value) => {
      defaultManualSyncIntentCoordinator = value;
    },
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
  },
  syncTransport: {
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
    getForceSyncInFlight: () => forceSyncInFlight,
    getCleanupSyncMessageBundle,
    getLocalSyncDeviceId,
    getSyncBaselineState,
    getSyncDiagnostics,
    gmRequestWithTimeout,
    isLanSyncTransportActive,
    getManualSyncInFlightPromise: () => manualSyncInFlightPromise,
    setManualSyncInFlightPromise: (value) => {
      manualSyncInFlightPromise = value;
    },
    getManualSyncIntentBoundaryDeferred: () => manualSyncIntentBoundaryDeferred,
    setManualSyncIntentBoundaryDeferred: (value) => {
      manualSyncIntentBoundaryDeferred = value;
    },
    setManualSyncIntentBoundaryHandler: (value) => {
      manualSyncIntentBoundaryHandler = value;
    },
    setManualSyncPriorityGateEvaluator: (value) => {
      manualSyncPriorityGateEvaluator = value;
    },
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
    getS1pSyncSystem: () => s1pSyncSystem,
    saveSyncDiagnostics,
    getSettingsModalCrossTabSyncController: () => settingsModalCrossTabSyncController,
    setSettingsModalCrossTabSyncController: (value) => {
      settingsModalCrossTabSyncController = value;
    },
    SYNC_BASELINE_STATE_KEY,
    SYNC_PREEMPT_SCOPE_ALL,
    SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY,
    SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
    SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
    SYNC_RUNTIME_SESSION_ID,
    SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
    updateLastSyncTimeDisplay,
  },
  themeAndNux: {
    applyNuxSegmentedContrastFix,
    applyNuxTransitionIsolationFix,
    applyNuxVineTabToneFix,
    getIsS1NuxEnabled: () => isS1NuxEnabled,
  },
  tooltipsAndModals: {
    bindEscCloseForStyledModal,
    buildFirstLevelGlassClassName,
    buildModalCloseButtonHtml,
    buildS1pDialogContentClassName,
    buildS1pFullscreenModalClassName,
    buildS1pModalSurfaceClassName,
    closeS1pLayeredModalWithSequence,
    closeS1pModalSurface,
    createReadingProgressDetailModal: (...args) => createReadingProgressDetailModal(...args),
    createS1pModalBackdropClickGuard,
    DEFAULT_GENERIC_TOOLTIP_BEHAVIOR,
    DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS,
    GENERIC_TOOLTIP_ANCHOR_HEALTHCHECK_MS,
    GENERIC_TOOLTIP_GAP_PX,
    GENERIC_TOOLTIP_KIND_COMPACT,
    GENERIC_TOOLTIP_KIND_DOC,
    GENERIC_TOOLTIP_KIND_OVERFLOW,
    GENERIC_TOOLTIP_POSITION_SIDE,
    GENERIC_TOOLTIP_TARGET_SELECTOR,
    GENERIC_TOOLTIP_TEMPLATE_WIDTH_CACHE_LIMIT,
    GENERIC_TOOLTIP_VIEWPORT_PADDING_PX,
    mountS1pModalSurface,
    resolveS1pModalSurfaceContext,
    runS1pLayeredModalOpenSequence,
    S1P_DIALOG_CONTENT_CLASS,
    sanitizeAdvancedModalHtml,
    setCustomTooltip,
    setTemplateTooltip,
    setSettingsModalEscKeydownHandler: (value) => {
      settingsModalEscKeydownHandler = value;
    },
    unbindEscCloseForStyledModal,
  },
  iconsAndTemplates: {
    getS1pUiTemplate,
    S1P_STATIC_ICONS,
    SVG_ICON_CHECK,
    SVG_ICON_EXTERNAL_LINK,
    SVG_ICON_EYE,
    SVG_ICON_EYE_SLASH,
    SVG_ICON_GRID,
    SVG_ICON_HELP_CIRCLE,
    SVG_ICON_KEBAB,
    SVG_ICON_SEARCH,
    SVG_ICON_X_CIRCLE,
    TOOLBAR_ICONS,
  },
  domAndSanitize: {
    collectNodesByScope,
    escapeAttr,
    escapeHTML,
    getPostTableById,
    getS1pLayoutViewportHeight,
    getS1pLayoutViewportWidth,
    hasComparableValueChanged,
    highlightTextInNode,
    isObjectRecord,
    isS1pReducedMotionPreferred,
    normalizeScopeRoots,
    sanitizeRecordObject,
    sanitizeSubtitleHtml,
    setSanitizedIconHtml,
  },
  pageEffects: {
    applyGlobalLinkBehavior,
    applyImageSizeLimits,
    applyInterfaceCustomizations,
    applyUserThreadBlocklist,
    initializeNavbar,
    refreshDocumentTitle,
    restoreManagedVisibilityAfterDataImport,
    getS1pPageEnhancementProjection: () => s1pPageEnhancementProjection,
  },
  runtimeAndDiagnostics: {
    getIsAutoSignInFlight: () => isAutoSignInFlight,
    setIsAutoSignInFlight: (value) => {
      isAutoSignInFlight = value;
    },
    getReadProgressListRefreshTimer: () => readProgressListRefreshTimer,
    setReadProgressListRefreshTimer: (value) => {
      readProgressListRefreshTimer = value;
    },
    S1P_DEBUG_ENTRY_QUICK_ACCESS,
    getS1pAutoSignRetryTimer: () => s1pAutoSignRetryTimer,
    setS1pAutoSignRetryTimer: (value) => {
      s1pAutoSignRetryTimer = value;
    },
    s1pNewDiagnosticOperation,
    s1pRecordDiagnosticEvent,
    getS1pVerboseUntil,
    SCRIPT_RELEASE_DATE,
    SCRIPT_VERSION,
    shortHashForLog,
    toggleDebugUnifiedPanel,
    VERSION_HOVER_REVEAL_MS,
    IS_S1P_TEST_MODE,
  },
});
const {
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
} = s1pUiModule;
/*__S1P_TEST_HOOK_11__*/
const { manageFloatingControls } = createFloatingControlsManager({
  getSettings,
  createCustomFloatingControls,
  floatingControlsInteractionCleanupMap,
});

const {
  cleanupOldReadProgress,
  createReadingProgressDetailModal,
} = createReadingProgressUiModule({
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
  setReadingProgressModalEscHandler: (handler) => {
    readingProgressModalEscHandler = handler;
  },
  showMessage,
});

const { s1pSyncSystem } = createSyncSystemFacadeModule({
  AUTO_SYNC_INDICATOR_OPERATION_PULL,
  AUTO_SYNC_INDICATOR_OPERATION_PUSH,
  AUTO_SYNC_INDICATOR_OPERATION_SYNC,
  AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
  AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD,
  STARTUP_AUTO_SYNC_COOLDOWN_MS,
  STARTUP_AUTO_SYNC_LAST_TS_KEY,
  STARTUP_SYNC_DEFER_DELAY_MS,
  SYNC_TRIGGER_SOURCE_DAILY_STARTUP,
  checkRemoteFreshnessOnForeground,
  checkTokenExpiry: (...args) => checkTokenExpiry(...args),
  clearDeferredStartupSyncRequest,
  createAdvancedConfirmationModal,
  emitSyncCompletionLog,
  getAutoPullRefreshMessagesForSource,
  getCurrentDailySyncDateKey,
  getDefaultManualSyncIntentCoordinator,
  getDeferredStartupSyncRequest,
  getSameDeviceRefreshMessageOptions,
  getSettings,
  getStartupSyncOrchestratorDecision,
  getSyncRuntimeContextInfo,
  handleForcePull,
  handleForcePush,
  handleInitialForegroundRemoteFreshnessCheck,
  handleManualSync,
  handleNuxRecommendation,
  hasScheduledAutoPullReload,
  markDeferredStartupSyncRequest,
  normalizeManualSyncPreferredDirection,
  normalizeSyncTriggerSource,
  pendingDirtyScheduler,
  readSyncIndicatorStateProjection,
  recordSyncTraceEvent,
  recoverPendingAutoSyncIfNeeded,
  runStartupModeAutoSyncCheckWithIndicator,
  s1pLanStartWaitLoop,
  s1pLanStopWaitLoop,
  s1pRecordLocalMutation,
  s1pSyncLifecycleAdapter,
  s1pSyncResultPhasePolicy,
  setAutoSyncIndicatorPendingState,
  shouldShowConflictModal,
  showMessage,
  triggerRemoteSyncPush,
});

/**
 * [MODIFIED] 首次加载此版本时，显示更新亮点弹窗，并返回是否显示了弹窗。
 * @returns {boolean} 如果显示了弹窗则返回 true，否则返回 false。
 */
const showFirstTimeWelcomeIfNeeded = () => {
  // [OPTIMIZED] 动态生成欢迎标记的键，确保每个版本只显示一次
  const WELCOME_FLAG_KEY = `s1p_v${SCRIPT_VERSION.replace(
      /\./g,
      "_"
    )}_welcomed`;
  const hasSeenWelcome = GM_getValue(WELCOME_FLAG_KEY, false);

  if (hasSeenWelcome) {
    return false; // 已看过，不显示弹窗，返回 false
  }

  // [OPTIMIZED] 优化HTML结构以改善文本布局和换行
  const bodyHtml = `
    <p>已更新至 v${SCRIPT_VERSION}！</p>
    <p><strong>图片加载提示更清晰</strong>：弱网下帖子图片加载时，原来那个发糊的小转圈换成矢量图标，高分辨率屏幕上也依旧锐利。</p>
    <p><strong>「默认隐藏帖子图片」更稳</strong>：修复图片加载完成时论坛可能误删「显示图片」按钮、并把加载提示留在页面上的问题。</p>
  `;

  const buttons = [
    {
      text: "我明白了",
      className: "s1p-confirm",
      action: () => {
        GM_setValue(WELCOME_FLAG_KEY, true);
      },
    },
  ];

  // [OPTIMIZED] 动态获取版本号
  createAdvancedConfirmationModal(
    `S1 Plus v${SCRIPT_VERSION} 更新亮点`,
    bodyHtml,
    buttons,
    {
      modalClassName: "s1p-welcome-modal",
      allowBodyHtml: true,
    }
  );

  return true; // 确认显示了弹窗，返回 true
};

/**
 * [新增] 检查 Token 是否即将过期
 * @returns {boolean} 是否显示了提醒弹窗
 */
const checkTokenExpiry = () => {
  const settings = getSettings();
  if (!settings.syncRemoteEnabled || !settings.syncTokenExpiryEnabled) {
    return false;
  }

  const expiryTimestamp = normalizeS1pSyncTokenExpiryDate(
    settings.syncTokenExpiryDate
  );
  if (expiryTimestamp === null) {
    return false;
  }

  const today = new Date().toLocaleDateString("sv");
  const lastCheckDate = GM_getValue("s1p_last_token_check_date", null);

  if (today === lastCheckDate) return false;

  const daysLeft = getS1pTokenExpiryDaysLeft(expiryTimestamp);

  // Expired or within 3 days
  if (daysLeft <= 3) {
    GM_setValue("s1p_last_token_check_date", today); // Set checked today

    let title = "Sync Token 即将过期";
    let content = `<p>您的 GitHub Personal Access Token 将于 <strong>${daysLeft}</strong> 天后过期。</p><p>请及时更新 Token 以免影响同步功能。</p>`;

    if (daysLeft < 0) {
      title = "Sync Token 已过期";
      content = `<p>您的 GitHub Personal Access Token 已过期 <strong>${Math.abs(daysLeft)}</strong> 天。</p><p>同步功能可能已无法使用，请立即更新。</p>`;
    } else if (daysLeft === 0) {
      title = "Sync Token 今天过期";
      content = `<p>您的 GitHub Personal Access Token 将在今天过期。</p><p>请及时更新。</p>`;
    }

    createAdvancedConfirmationModal(
      title,
      content,
      [
        {
          text: "知道了",
          className: "s1p-btn", // Just a normal button
          action: () => { } // Do nothing, date already updated
        },
        {
          text: "生成新 Token",
          className: "s1p-btn",
          action: () => {
            GM_openInTab("https://github.com/settings/tokens", true);
          }
        },
        {
          text: "打开同步设置",
          className: "s1p-confirm",
          action: () => {
            const existingSettingsModal = document.querySelector(".s1p-modal");
            if (!existingSettingsModal) {
              createManagementModal();
            }
            const focusSyncSettings = () => {
              const settingsModal = document.querySelector(".s1p-modal");
              if (!settingsModal) {
                return;
              }
              settingsModal
                .querySelector('.s1p-tab-btn[data-tab="sync"]')
                ?.click();
              settingsModal
                .querySelector("#s1p-token-expiry-info-container")
                ?.scrollIntoView({ block: "center", behavior: "smooth" });
              showMessage(
                "请在“设置同步”中更新 Token 和有效期，并点击“保存设置”验证后生效。",
                null
              );
            };
            if (existingSettingsModal) {
              focusSyncSettings();
            } else {
              setTimeout(focusSyncSettings, 80);
            }
          }
        }
      ],
      { modalClassName: "s1p-token-expiry-modal", allowBodyHtml: true }
    );
    return true; // Shown
  }
  return false;
};


const {
  initializeReplyPopupImagePaste,
  initializeAdvancedEditorImagePaste,
} = createEditorPasteModule({
  IS_S1P_TEST_MODE,
  s1pRecordDiagnosticEvent,
  showMessage,
  getGlobalToastRoot,
});


const s1pClearKeywordHiddenThreadsForProjection = () => {
  document.querySelectorAll(".s1p-hidden-by-keyword").forEach((row) => {
    row.classList.remove("s1p-hidden-by-keyword");
  });
  dynamicallyHiddenThreads = {};
};
const s1pRefreshReadIndicatorFromProgressForProjection = () => {
  const currentThreadId = getCurrentThreadId();
  if (!currentThreadId) {
    updateReadIndicatorUI(null);
    return;
  }
  const currentThreadProgress = getReadProgress()[currentThreadId];
  updateReadIndicatorUI(
    normalizeNumericId(currentThreadProgress?.postId) || null
  );
};
const s1pPageEnhancementProjectionEffects = Object.freeze({
  manageFloatingControls,
  hideBlockedThreads,
  hideThreadsByTitleKeyword,
  addBlockButtonsToThreads,
  applyUserThreadBlocklist,
  hideBlockedPosts,
  restoreManagedVisibility: restoreManagedVisibilityAfterDataImport,
  removeBlockButtonsFromThreads,
  clearKeywordHiddenThreads: s1pClearKeywordHiddenThreadsForProjection,
  hideBlockedUsersPosts,
  hideBlockedUserQuotes,
  hideBlockedUserRatings,
  hideBlockedUserNotifications,
  hideSystemBlockedPosts,
  refreshPostActions: refreshAllAuthiActions,
  addProfileHeaderBlockButton: addBlockButtonToUserProfileHeader,
  scheduleProfileHeaderBlockButtonRefresh,
  renameAuthorLinks,
  initializeTaggingPopover,
  addProgressJumpButtons,
  removeProgressJumpButtons,
  clearReadIndicator: () => updateReadIndicatorUI(null),
  applyInterfaceCustomizations,
  applyImageHiding,
  manageImageToggleAllButtons,
  applyImageSizeLimits,
  applyImageViewerBehavior: applyS1pImageViewerBehavior,
  applyNuxDarkTextContrastFix,
  applyPlainTextUrlAutolinks,
  applyGlobalLinkBehavior,
  addNativeBlacklistImportButton: ensureNativeBlacklistImportButton,
  isNativeBlacklistPage,
  scheduleNativeBlacklistImportButtonRefresh: (delayMs) =>
    setTimeout(() => ensureNativeBlacklistImportButton(), delayMs),
  ensureMyThreadsQuickLink,
  attachReadingProgress: (scopeRoots) =>
    s1pReadingProgressSession.attach(scopeRoots),
  resetReadingProgress: () =>
    s1pReadingProgressSession.reset({
      clearObservedMarkers: true,
      flushPendingProgress: true,
    }),
  markRuntimeSnapshot: markSettingsRuntimeAppliedSnapshot,
  autoSign,
  logAutoSignError: (error) =>
    console.error("S1 Plus: Error caught while running autoSign():", error),
  isConnectedElement: (node) =>
    node instanceof Element && node.isConnected,
  addBlockButtonsToThreadRows,
  applyBlockedThreadVisibilityForRows,
  applyKeywordThreadHidingForRows,
  applyUserThreadBlocklistForRows,
  addProgressJumpButtonsForRows,
  hideBlockedUsersPostsInTables,
  hideBlockedPostsInTables,
  addActionsToSinglePost,
  addActionsToPostFooter,
  initializeNavbar,
  logNavbarReset: () =>
    console.log("S1 Plus: 检测到导航栏被重置，正在重新应用自定义设置。"),
  updateNavbarSyncButton,
  refreshTitleSyncStatus: refreshTitleSyncStatusPresenceAndDisplay,
  imageViewerDefaultTransform: () =>
    s1pImageViewer.refreshDefaultTransform(),
  scheduleProgressJumpButtonsRefresh,
  isThreadListPage,
  showBlockedPosts: () => Object.keys(getBlockedPosts()).forEach(showPost),
  showBlockedUsers: () => Object.keys(getBlockedUsers()).forEach(showUserPosts),
  hasPostTables: () => Boolean(document.querySelector('table[id^="pid"]')),
  refreshReadIndicatorFromProgress:
    s1pRefreshReadIndicatorFromProgressForProjection,
});
const s1pPageEnhancementProjection = s1pCreatePageEnhancementProjection({
  settingsSemantics: s1pSettingsSemantics,
  effects: s1pPageEnhancementProjectionEffects,
  scopeLimits: {
    threadRows: OBSERVER_INCREMENTAL_THREAD_ROW_LIMIT,
    postTables: OBSERVER_INCREMENTAL_POST_TABLE_LIMIT,
    quoteScopes: OBSERVER_INCREMENTAL_QUOTE_SCOPE_LIMIT,
    ratingsScopes: OBSERVER_INCREMENTAL_RATINGS_SCOPE_LIMIT,
    notificationScopes: OBSERVER_INCREMENTAL_NOTIFICATION_SCOPE_LIMIT,
  },
});
/*__S1P_TEST_HOOK_18__*/

function applyChanges() {
  return s1pPageEnhancementProjection.project({
    type: "full",
    settings: getSettings(),
  });
}

const { runS1PlusInitializer } = createInitModule({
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
});

if (!IS_S1P_TEST_MODE) {
  runS1PlusInitializer();
}
