export const createSyncTransportModule = ({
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
  getSettings,
  gmRequestWithTimeout,
  isLanSyncTransportActive,
  migrateAndValidateRemoteData,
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
}) => {
  const s1pLanRequest = async ({
    method = "GET",
    path = "/",
    body,
    timeoutMs = 12000,
  } = {}) => {
    const settings = getSettings();
    const baseUrl = s1pGetLanSyncBaseUrl(settings);
    const token = String(settings.syncLanToken || "").trim();
    if (!baseUrl || !token) {
      throw createS1pLanSyncError("LAN 同步配置不完整。", {
        retryable: false,
        code: "LAN_CONFIG_INCOMPLETE",
      });
    }
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    let response;
    try {
      response = await gmRequestWithTimeout({
        method,
        url: `${baseUrl}${normalizedPath}`,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(typeof body === "undefined"
            ? {}
            : { "Content-Type": "application/json" }),
        },
        data: typeof body === "undefined" ? undefined : JSON.stringify(body),
        timeout: Math.max(1000, Number(timeoutMs) || 12000),
      });
    } catch (error) {
      if (error?.code === REMOTE_SYNC_CANCELLED_CODE) {
        throw error;
      }
      throw createS1pLanSyncError(
        `LAN 同步请求失败：${error?.message || "网络错误"}`,
        {
          status: error?.status,
          response: error?.response,
          retryable: true,
          code: error?.code || "LAN_REQUEST_FAILED",
        }
      );
    }
    let json = null;
    const responseText = String(response?.responseText || "");
    if (responseText.trim()) {
      try {
        json = JSON.parse(responseText);
      } catch (_) {
        throw createS1pLanSyncError("解析 LAN 同步响应失败。", {
          status: response?.status,
          response,
          retryable: true,
          code: "LAN_RESPONSE_PARSE_FAILED",
        });
      }
    }
    if (response?.status === 401) {
      throw createS1pLanSyncAuthRejectedError(response);
    }
    return { status: response?.status, json, response };
  };

  const s1pFetchLanHealth = async () => {
    const response = await s1pLanRequest({
      method: "GET",
      path: "/health",
      timeoutMs: 12000,
    });
    if (
      response.status !== 200 ||
      !response.json ||
      typeof response.json !== "object"
    ) {
      throw createS1pLanSyncError(
        `LAN Hub 健康检查失败 (状态码: ${response.status})。`,
        {
          status: response.status,
          response: response.response,
          retryable: REMOTE_SYNC_RETRYABLE_STATUS.has(response.status),
          code: "LAN_HEALTH_FAILED",
        }
      );
    }
    return s1pSetLanRemoteState({
      version: response.json.version,
      updatedAt: response.json.updatedAt,
    });
  };

  // 记录本标签页最近一次“全量读取”得到的 hub 版本。push 必须用它做
  // baseVersion：事件循环/前台探测会在同步合并期间推进 GM 里的 version，
  // 若 push 临时读取最新 version，就会把基于旧 payload 的合并结果写到新版本上。
  let s1pLanPayloadVersion = null;

  const s1pLanFetchSnapshot = async () => {
    try {
      return await s1pLanRequest({
        method: "GET",
        path: "/snapshot",
        timeoutMs: S1P_LAN_SNAPSHOT_FIRST_TIMEOUT_MS,
      });
    } catch (error) {
      const status = Number(error?.status);
      if (
        error?.code === REMOTE_SYNC_CANCELLED_CODE ||
        error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE ||
        (status >= 400 && error?.retryable !== true)
      ) {
        throw error;
      }
      recordSyncTraceEvent("remote_fetch_retry", {
        scope: "remote_fetch",
        status: "retry",
        message: "LAN 快照读取超时或连接异常，换新连接重试",
        details: {
          transport: "lan",
          error: error?.message || String(error),
          firstTimeoutMs: S1P_LAN_SNAPSHOT_FIRST_TIMEOUT_MS,
        },
      });
      return await s1pLanRequest({
        method: "GET",
        path: "/snapshot",
        timeoutMs: S1P_LAN_SNAPSHOT_RETRY_TIMEOUT_MS,
      });
    }
  };

  const fetchRemoteDataViaLan = async ({ metadataOnly = false } = {}) => {
    const scope = metadataOnly ? "remote_probe" : "remote_fetch";
    const startedAt = Date.now();
    recordSyncTraceEvent("remote_fetch_start", {
      scope,
      status: "running",
      message: metadataOnly
        ? "开始读取 LAN Hub 元数据"
        : "开始读取 LAN Hub 同步快照",
      details: { metadataOnly, transport: "lan" },
    });
    try {
      let result;
      if (metadataOnly) {
        const health = await s1pFetchLanHealth();
        result = {
          data: {},
          meta: { updatedAt: health.updatedAt || undefined, fileTruncated: false },
        };
      } else {
        // 不带 since：事件循环/健康检查会先推进本地 version，但那不代表本地
        // 已持有该版本 payload。带 since 会把“远端已变”误判为 unchanged，
        // 让自动同步把远端当成空数据而覆盖它。全量读取始终由 hub 返回 payload。
        const response = await s1pLanFetchSnapshot();
        if (
          response.status !== 200 ||
          !response.json ||
          typeof response.json !== "object"
        ) {
          throw createS1pLanSyncError(
            `LAN Hub 读取失败 (状态码: ${response.status})。`,
            {
              status: response.status,
              response: response.response,
              retryable: REMOTE_SYNC_RETRYABLE_STATUS.has(response.status),
              code: "LAN_SNAPSHOT_FETCH_FAILED",
            }
          );
        }
        const updatedAt = s1pNormalizeLanRemoteUpdatedAt(
          response.json.updatedAt
        );
        s1pSetLanRemoteState({
          version: response.json.version,
          contentHash: response.json.contentHash,
          updatedAt: response.json.updatedAt,
        });
        s1pLanPayloadVersion = s1pNormalizeLanRemoteVersion(
          response.json.version
        );
        const payload = response.json.payload;
        const data =
          response.json.unchanged === true
            ? {}
            : payload && typeof payload === "object" && !Array.isArray(payload)
              ? payload
              : {};
        result = {
          data,
          meta: { updatedAt: updatedAt || undefined, fileTruncated: false },
        };
      }
      recordSyncTraceEvent("remote_fetch_done", {
        scope,
        status: "success",
        message: metadataOnly
          ? "LAN Hub 元数据读取完成"
          : "LAN Hub 同步快照读取完成",
        details: {
          metadataOnly,
          transport: "lan",
          elapsedMs: Math.max(0, Date.now() - startedAt),
          remoteEmpty: metadataOnly
            ? undefined
            : Object.keys(result.data).length === 0,
          updatedAt: result.meta.updatedAt || "",
        },
      });
      return result;
    } catch (error) {
      recordSyncTraceEvent("remote_fetch_error", {
        scope,
        status: "failure",
        message: "LAN Hub 读取失败",
        details: {
          metadataOnly,
          transport: "lan",
          elapsedMs: Math.max(0, Date.now() - startedAt),
          status: error?.status || "",
          error: error?.message || String(error),
        },
        level: "error",
      });
      throw error;
    }
  };

  const s1pFetchGistMirrorStatus = async () => {
    const response = await s1pLanRequest({
      method: "GET",
      path: "/mirror",
      timeoutMs: 8000,
    });
    if (response.status === 404) {
      return { supported: false, status: null };
    }
    if (
      response.status !== 200 ||
      !response.json ||
      typeof response.json.gistMirror !== "object"
    ) {
      throw createS1pLanSyncError("读取 NAS Gist 镜像状态失败。", {
        status: response.status,
        retryable: REMOTE_SYNC_RETRYABLE_STATUS.has(response.status),
        code: "LAN_MIRROR_STATUS_FAILED",
      });
    }
    return { supported: true, status: response.json.gistMirror };
  };

  const s1pSaveGistMirrorConfig = async (patch = {}) => {
    const response = await s1pLanRequest({
      method: "PUT",
      path: "/mirror/config",
      body: patch,
      timeoutMs: 8000,
    });
    if (
      response.status !== 200 ||
      !response.json ||
      typeof response.json.gistMirror !== "object"
    ) {
      throw createS1pLanSyncError("保存 NAS Gist 镜像配置失败。", {
        status: response.status,
        retryable: REMOTE_SYNC_RETRYABLE_STATUS.has(response.status),
        code: "LAN_MIRROR_CONFIG_FAILED",
      });
    }
    return response.json.gistMirror;
  };

  const s1pRunGistMirrorOnHub = async () => {
    const response = await s1pLanRequest({
      method: "POST",
      path: "/mirror/run",
      timeoutMs: 30000,
    });
    const result = response.json?.result || null;
    if (response.status >= 400 || response.json?.ok === false) {
      const serverMessage = String(result?.message || "").trim();
      const fallbackMessage =
        response.status === 404
          ? "NAS Hub 未提供镜像执行接口（请更新 NAS 上的 server.js）。"
          : `NAS Gist 镜像执行失败（HTTP ${response.status}）。`;
      throw createS1pLanSyncError(serverMessage || fallbackMessage, {
        status: response.status,
        retryable: false,
        code: "LAN_MIRROR_RUN_FAILED",
      });
    }
    return response.json?.gistMirror || null;
  };

  let s1pLanConflictRetryTimer = null;
  const s1pScheduleLanConflictRetry = (writerContext = null) => {
    const syncMode = String(writerContext?.syncMode || "");
    if (
      syncMode === AUTO_SYNC_MODE_BACKGROUND ||
      syncMode === AUTO_SYNC_MODE_FOREGROUND_FOLLOWUP
    ) {
      // 后台/前台同步的失败结果阶段已经会调度重试，这里不再重复入队。
      return;
    }
    if (s1pLanConflictRetryTimer) {
      return;
    }
    s1pLanConflictRetryTimer = setTimeout(() => {
      s1pLanConflictRetryTimer = null;
      requestBackgroundSyncRun("lan_version_conflict", 0);
    }, 0);
  };

  const pushRemoteDataViaLan = async (dataObject, options = {}) => {
    const { writerContext = null, settingsSnapshot = null } = options;
    const settings =
      settingsSnapshot && typeof settingsSnapshot === "object"
        ? settingsSnapshot
        : getSettings();
    const writerMetadata = buildRemoteSyncWriterMetadata(
      writerContext || {},
      settings
    );
    const payloadDataObject = attachRemoteSyncMetaToDataObject(
      dataObject,
      writerMetadata
    );
    recordSyncTraceEvent("remote_push_start", {
      scope: "remote_push",
      status: "running",
      message: "开始推送同步快照到 LAN Hub",
      details: {
        action: writerContext?.action || "",
        syncMode: writerContext?.syncMode || "",
        threadId: writerContext?.threadId || "",
        contentHash: shortHashForLog(dataObject?.contentHash),
        lastUpdated: dataObject?.lastUpdated || 0,
        transport: "lan",
      },
    });
    try {
      let baseVersion = s1pLanPayloadVersion;
      if (baseVersion === null) {
        let state = s1pReadLanRemoteState();
        if (!state) {
          state = await s1pFetchLanHealth();
        }
        baseVersion = state.version;
      }
      const response = await s1pLanRequest({
        method: "POST",
        path: "/snapshot",
        body: {
          baseVersion,
          deviceId: getLocalSyncDeviceId(settings),
          payload: payloadDataObject,
        },
        timeoutMs: 20000,
      });
      if (response.status === 200) {
        const nextState = s1pSetLanRemoteState({
          version: response.json?.version,
          contentHash: response.json?.contentHash,
          updatedAt: response.json?.updatedAt,
        });
        s1pLanPayloadVersion = nextState.version;
        recordSyncTraceEvent("remote_push_done", {
          scope: "remote_push",
          status: "success",
          message: "同步快照已推送到 LAN Hub",
          details: {
            action: writerContext?.action || "",
            syncMode: writerContext?.syncMode || "",
            updatedAt: nextState.updatedAt || "",
            contentHash: shortHashForLog(payloadDataObject?.contentHash),
            transport: "lan",
          },
        });
        return {
          success: true,
          message: "数据已成功推送到 LAN Hub。",
          updatedAt: nextState.updatedAt || null,
          writerMetadata,
        };
      }
      if (response.status === 409) {
        const conflictState = s1pSetLanRemoteState({
          version: response.json?.version,
          contentHash: response.json?.contentHash,
          updatedAt: response.json?.updatedAt,
        });
        s1pLanPayloadVersion = null;
        recordSyncTraceEvent("remote_push_conflict", {
          scope: "remote_push",
          status: "conflict",
          message: "LAN Hub 版本已变化，已安排重新拉取并合并",
          details: {
            action: writerContext?.action || "",
            expectedBaseVersion: baseVersion,
            actualVersion: conflictState.version,
          },
          level: "warn",
        });
        s1pScheduleLanConflictRetry(writerContext);
        const conflictError = createS1pLanSyncError(
          "LAN Hub 版本已变化，正在重新拉取并合并。",
          {
            status: 409,
            response: response.response,
            retryable: true,
            code: S1P_LAN_VERSION_CONFLICT_CODE,
          }
        );
        conflictError.remoteVersion = conflictState.version;
        throw conflictError;
      }
      throw createS1pLanSyncError(
        `LAN Hub 更新失败 (状态码: ${response.status})。`,
        {
          status: response.status,
          response: response.response,
          retryable: REMOTE_SYNC_RETRYABLE_STATUS.has(response.status),
          code: "LAN_SNAPSHOT_PUSH_FAILED",
        }
      );
    } catch (error) {
      if (error?.code !== S1P_LAN_VERSION_CONFLICT_CODE) {
        recordSyncTraceEvent("remote_push_error", {
          scope: "remote_push",
          status: "failure",
          message: "推送同步快照到 LAN Hub 失败",
          details: {
            action: writerContext?.action || "",
            status: error?.status || "",
            error: error?.message || String(error),
            transport: "lan",
          },
          level: "error",
        });
      }
      throw error;
    }
  };

  let s1pLanWaitLoopStarted = false;
  let s1pLanWaitLoopGeneration = 0;
  let s1pLanWaitLoopTimer = null;
  let s1pLanWaitLoopBackoffMs = 0;
  let s1pLanWaitLoopVisibilityBound = false;

  const s1pLanClearWaitLoopTimer = () => {
    if (s1pLanWaitLoopTimer) {
      clearTimeout(s1pLanWaitLoopTimer);
      s1pLanWaitLoopTimer = null;
    }
  };

  const s1pLanHandleVisibilityChange = () => {
    if (!s1pLanWaitLoopStarted || document.visibilityState !== "visible") {
      return;
    }
    const generation = s1pLanWaitLoopGeneration;
    const previousVersion = s1pGetLanRemoteState().version;
    void (async () => {
      try {
        const health = await s1pFetchLanHealth();
        if (
          !s1pLanWaitLoopStarted ||
          generation !== s1pLanWaitLoopGeneration
        ) {
          return;
        }
        if (health.version > previousVersion) {
          requestBackgroundSyncRun("lan_visibility_update", 0);
        }
      } catch (error) {
        if (error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE) {
          console.warn(
            "S1 Plus (LAN Sync): 前台校验发现 LAN 令牌无效，事件循环已停止。"
          );
          s1pLanStopWaitLoop();
        }
      }
    })();
  };

  const s1pLanScheduleWaitLoop = (delayMs = 0) => {
    if (!s1pLanWaitLoopStarted) {
      return;
    }
    s1pLanClearWaitLoopTimer();
    s1pLanWaitLoopTimer = setTimeout(() => {
      s1pLanWaitLoopTimer = null;
      void s1pLanRunWaitLoopIteration();
    }, Math.max(0, Number(delayMs) || 0));
  };

  const s1pLanRunWaitLoopIteration = async () => {
    if (!s1pLanWaitLoopStarted) {
      return;
    }
    const generation = s1pLanWaitLoopGeneration;
    if (!isLanSyncTransportActive()) {
      s1pLanStopWaitLoop();
      return;
    }
    const previousVersion = s1pGetLanRemoteState().version;
    try {
      // 用短轮询 /health 而不是 /wait 长连接：GM_xmlhttpRequest 的长连接会
      // 占住请求通道，同步拉取/推送排在它后面，实测要等满一个长轮询周期
      // （25s）才发得出去。/health 只要几毫秒，轮询不会阻塞其它 LAN 请求。
      const health = await s1pFetchLanHealth();
      if (!s1pLanWaitLoopStarted || generation !== s1pLanWaitLoopGeneration) {
        return;
      }
      s1pLanWaitLoopBackoffMs = 0;
      if (health.version !== previousVersion) {
        requestBackgroundSyncRun("lan_remote_update", 0);
      }
      s1pLanScheduleWaitLoop(S1P_LAN_POLL_INTERVAL_MS);
    } catch (error) {
      if (
        !s1pLanWaitLoopStarted ||
        generation !== s1pLanWaitLoopGeneration
      ) {
        return;
      }
      if (error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE) {
        console.warn(
          "S1 Plus (LAN Sync): LAN 令牌无效或已过期，事件循环已停止。"
        );
        s1pLanStopWaitLoop();
        return;
      }
      if (error?.code === REMOTE_SYNC_CANCELLED_CODE) {
        s1pLanScheduleWaitLoop(S1P_LAN_WAIT_RETRY_BASE_MS);
        return;
      }
      if (s1pLanWaitLoopBackoffMs === 0) {
        console.warn(
          "S1 Plus (LAN Sync): 事件循环连接失败，将指数退避重试。",
          error?.message || String(error)
        );
      }
      s1pLanWaitLoopBackoffMs =
        s1pLanWaitLoopBackoffMs > 0
          ? Math.min(S1P_LAN_WAIT_RETRY_MAX_MS, s1pLanWaitLoopBackoffMs * 2)
          : S1P_LAN_WAIT_RETRY_BASE_MS;
      s1pLanScheduleWaitLoop(s1pLanWaitLoopBackoffMs);
    }
  };

  const s1pLanStartWaitLoop = () => {
    if (!isLanSyncTransportActive()) {
      return { status: "skipped", reason: "lan_disabled" };
    }
    if (s1pLanWaitLoopStarted) {
      return { status: "skipped", reason: "already_started" };
    }
    if (typeof document === "undefined") {
      return { status: "skipped", reason: "no_document" };
    }
    s1pLanWaitLoopStarted = true;
    s1pLanWaitLoopGeneration += 1;
    s1pLanWaitLoopBackoffMs = 0;
    if (!s1pLanWaitLoopVisibilityBound) {
      document.addEventListener(
        "visibilitychange",
        s1pLanHandleVisibilityChange
      );
      s1pLanWaitLoopVisibilityBound = true;
    }
    s1pLanScheduleWaitLoop(0);
    return { status: "started" };
  };

  const s1pLanStopWaitLoop = () => {
    if (!s1pLanWaitLoopStarted && !s1pLanWaitLoopVisibilityBound) {
      return { status: "skipped", reason: "not_started" };
    }
    s1pLanWaitLoopStarted = false;
    s1pLanWaitLoopGeneration += 1;
    s1pLanClearWaitLoopTimer();
    if (s1pLanWaitLoopVisibilityBound) {
      document.removeEventListener(
        "visibilitychange",
        s1pLanHandleVisibilityChange
      );
      s1pLanWaitLoopVisibilityBound = false;
    }
    if (s1pLanConflictRetryTimer) {
      clearTimeout(s1pLanConflictRetryTimer);
      s1pLanConflictRetryTimer = null;
    }
    return { status: "stopped" };
  };

  const fetchRemoteData = async (options = {}) => {
    const {
      metadataOnly = false,
      settingsSnapshot = null,
      transport = "",
    } = options;
    if (
      transport !== "gist" &&
      isLanSyncTransportActive(settingsSnapshot)
    ) {
      return fetchRemoteDataViaLan({ metadataOnly });
    }
    recordSyncTraceEvent("remote_fetch_start", {
      scope: metadataOnly ? "remote_probe" : "remote_fetch",
      status: "running",
      message: metadataOnly ? "开始读取云端元数据" : "开始读取云端同步文件",
      details: { metadataOnly },
    });
    const syncSettings =
      settingsSnapshot && typeof settingsSnapshot === "object"
        ? settingsSnapshot
        : getSettings();
    const { syncRemoteGistId, syncRemotePat } = syncSettings;
    if (!syncRemoteGistId || !syncRemotePat) {
      recordSyncTraceEvent("remote_fetch_error", {
        scope: metadataOnly ? "remote_probe" : "remote_fetch",
        status: "failure",
        message: "云端读取配置不完整",
        details: { metadataOnly },
        level: "error",
      });
      throw new Error("配置不完整");
    }

    const syncRemoteApiUrl = `https://api.github.com/gists/${syncRemoteGistId}`;
    let gistData;
    try {
      const response = await runRemoteRequestWithRetry({
        method: "GET",
        url: syncRemoteApiUrl,
        headers: {
          Authorization: `Bearer ${syncRemotePat}`,
          Accept: "application/vnd.github.v3+json",
          "Cache-Control": "no-cache",
        },
      });
      gistData = JSON.parse(response.responseText);
    } catch (error) {
      if (error instanceof SyntaxError) {
        recordSyncTraceEvent("remote_fetch_error", {
          scope: metadataOnly ? "remote_probe" : "remote_fetch",
          status: "failure",
          message: "解析 Gist 元数据失败",
          details: { metadataOnly, error: error.message },
          level: "error",
        });
        throw new Error("解析Gist元数据失败。");
      }
      if (error?.code === REMOTE_SYNC_CANCELLED_CODE) {
        recordSyncTraceEvent("remote_fetch_cancelled", {
          scope: metadataOnly ? "remote_probe" : "remote_fetch",
          status: "skipped",
          message: metadataOnly
            ? "读取云端元数据请求已被用户直接拉取/推送取消"
            : "读取云端同步文件请求已被用户直接拉取/推送取消",
          details: {
            metadataOnly,
            cancelReason: error.cancelReason || "",
          },
        });
        throw error;
      }
      if (typeof error.status === "number") {
        recordSyncTraceEvent("remote_fetch_error", {
          scope: metadataOnly ? "remote_probe" : "remote_fetch",
          status: "failure",
          message: "GitHub API 读取请求失败",
          details: { metadataOnly, status: error.status },
          level: "error",
        });
        if (
          error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE ||
          error?.status === 401
        ) {
          throw createRemoteSyncAuthRejectedError(error, metadataOnly ? "remote_probe" : "remote_fetch");
        }
        const requestError = new Error(
          `GitHub API请求失败，状态码: ${error.status}`
        );
        requestError.status = error.status;
        requestError.response = error.response;
        requestError.retryable = error.retryable === true;
        requestError.credentialRejected = error.credentialRejected === true;
        throw requestError;
      }
      recordSyncTraceEvent("remote_fetch_error", {
        scope: metadataOnly ? "remote_probe" : "remote_fetch",
        status: "failure",
        message: "云端读取请求失败",
        details: { metadataOnly, error: error.message || String(error) },
        level: "error",
      });
      throw error;
    }

    const syncFile = gistData.files?.["s1plus_sync.json"];
    let parsedData = {};

    if (!metadataOnly && syncFile) {
      let fileContent = syncFile.content;

      if ((syncFile.truncated || !fileContent) && syncFile.raw_url) {
        const rawResponse = await runRemoteRequestWithRetry({
          method: "GET",
          url: syncFile.raw_url,
          headers: {
            Authorization: `Bearer ${syncRemotePat}`,
            "Cache-Control": "no-cache",
          },
        });
        fileContent = rawResponse.responseText;
      } else if (syncFile.truncated && !syncFile.raw_url) {
        throw new Error("Gist 文件内容被截断且缺少 raw_url。");
      }

      if (fileContent && fileContent.trim()) {
        try {
          parsedData = JSON.parse(fileContent);
        } catch (error) {
          throw new Error(`解析Gist数据失败: ${error.message}`);
        }
      }
    }

    const result = {
      data: parsedData,
      meta: {
        updatedAt:
          typeof gistData.updated_at === "string"
            ? gistData.updated_at
            : undefined,
        fileTruncated: Boolean(syncFile?.truncated),
      },
    };
    recordSyncTraceEvent("remote_fetch_done", {
      scope: metadataOnly ? "remote_probe" : "remote_fetch",
      status: "success",
      message: metadataOnly ? "云端元数据读取完成" : "云端同步文件读取完成",
      details: {
        metadataOnly,
        hasSyncFile: Boolean(syncFile),
        remoteEmpty: metadataOnly ? undefined : Object.keys(parsedData).length === 0,
        updatedAt: result.meta.updatedAt || "",
        fileTruncated: result.meta.fileTruncated === true,
      },
    });
    return result;
  };

  const isRemotePushFailureOutcomeUncertain = (error) => {
    if (!error || typeof error !== "object") {
      return false;
    }
    if (error.code === "REQUEST_TIMEOUT") {
      return true;
    }
    const status = Number(error.status);
    if (Number.isFinite(status) && REMOTE_SYNC_RETRYABLE_STATUS.has(status)) {
      return true;
    }
    return error.retryable === true && !Number.isFinite(status);
  };

  const confirmRemotePushAfterUncertainFailure = async ({
    payloadDataObject,
    writerContext = null,
    writerMetadata = null,
  } = {}) => {
    if (!payloadDataObject?.contentHash) {
      return null;
    }
    try {
      const { data: rawRemoteData, meta } = await fetchRemoteData({
        transport: "gist",
      });
      if (!rawRemoteData || Object.keys(rawRemoteData).length === 0) {
        return null;
      }
      const remoteDataObject = await migrateAndValidateRemoteData(rawRemoteData);
      if (remoteDataObject.contentHash !== payloadDataObject.contentHash) {
        return null;
      }
      recordSyncTraceEvent("remote_push_confirmed_after_error", {
        scope: "remote_push",
        status: "success",
        message: "推送请求结果不确定，但复查确认云端内容已更新",
        details: {
          action: writerContext?.action || "",
          syncMode: writerContext?.syncMode || "",
          updatedAt: meta?.updatedAt || "",
          contentHash: shortHashForLog(payloadDataObject.contentHash),
        },
      });
      return {
        success: true,
        message: "数据已成功推送到Gist。",
        updatedAt: meta?.updatedAt || null,
        writerMetadata,
        confirmedAfterError: true,
      };
    } catch (_) {
      return null;
    }
  };

  const pushRemoteData = async (dataObject, options = {}) => {
    const {
      expectedRemoteUpdatedAt,
      writerContext = null,
      settingsSnapshot = null,
      transport = "",
    } = options;
    if (transport !== "gist" && isLanSyncTransportActive(settingsSnapshot)) {
      return pushRemoteDataViaLan(dataObject, {
        writerContext,
        settingsSnapshot,
      });
    }
    recordSyncTraceEvent("remote_push_start", {
      scope: "remote_push",
      status: "running",
      message: "开始推送同步文件到云端",
      details: {
        action: writerContext?.action || "",
        syncMode: writerContext?.syncMode || "",
        threadId: writerContext?.threadId || "",
        expectedRemoteUpdatedAt:
          typeof expectedRemoteUpdatedAt === "undefined"
            ? ""
            : expectedRemoteUpdatedAt || "",
        contentHash: shortHashForLog(dataObject?.contentHash),
        lastUpdated: dataObject?.lastUpdated || 0,
      },
    });
    const { syncRemoteGistId, syncRemotePat } = getSettings();
    if (!syncRemoteGistId || !syncRemotePat) {
      recordSyncTraceEvent("remote_push_error", {
        scope: "remote_push",
        status: "failure",
        message: "云端推送配置不完整",
        details: { action: writerContext?.action || "" },
        level: "error",
      });
      throw new Error("配置不完整");
    }
    const writerMetadata = buildRemoteSyncWriterMetadata(
      writerContext,
      settingsSnapshot
    );
    const payloadDataObject = attachRemoteSyncMetaToDataObject(
      dataObject,
      writerMetadata
    );

    if (typeof expectedRemoteUpdatedAt !== "undefined") {
      const { meta } = await fetchRemoteData({
        metadataOnly: true,
        transport,
        settingsSnapshot,
      });
      if (meta.updatedAt !== expectedRemoteUpdatedAt) {
        recordSyncTraceEvent("remote_push_conflict", {
          scope: "remote_push",
          status: "conflict",
          message: "推送前发现云端版本变化，已停止覆盖",
          details: {
            action: writerContext?.action || "",
            expectedRemoteUpdatedAt,
            actualRemoteUpdatedAt: meta.updatedAt || "",
          },
          level: "warn",
        });
        throw createRemoteVersionConflictError(
          "云端数据在推送前已发生变化，已停止自动覆盖。",
          {
            expectedRemoteUpdatedAt,
            actualRemoteUpdatedAt: meta.updatedAt,
          }
        );
      }
    }

    const syncRemoteApiUrl = `https://api.github.com/gists/${syncRemoteGistId}`;
    const payload = {
      files: {
        "s1plus_sync.json": {
          // 紧凑序列化：两空格缩进会把 payload 撑大 ~31%，越过 GitHub Gist
          // 单文件 1MB 上限后 API 会返回 truncated，读取端还得再下载一次
          // raw_url，在慢链路上直接拖过单请求超时。
          content: JSON.stringify(payloadDataObject),
        },
      },
    };

    try {
      const response = await runRemoteRequestWithRetry({
        method: "PATCH",
        url: syncRemoteApiUrl,
        headers: {
          Authorization: `Bearer ${syncRemotePat}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        data: JSON.stringify(payload),
      });

      let updatedAt = null;
      try {
        updatedAt = JSON.parse(response.responseText)?.updated_at || null;
      } catch (_) {
        updatedAt = null;
      }

      recordSyncTraceEvent("remote_push_done", {
        scope: "remote_push",
        status: "success",
        message: "同步文件已推送到云端",
        details: {
          action: writerContext?.action || "",
          syncMode: writerContext?.syncMode || "",
          updatedAt: updatedAt || "",
          contentHash: shortHashForLog(payloadDataObject?.contentHash),
        },
      });
      return {
        success: true,
        message: "数据已成功推送到Gist。",
        updatedAt,
        writerMetadata,
      };
    } catch (error) {
      if (error.code === REMOTE_VERSION_CONFLICT_CODE) {
        recordSyncTraceEvent("remote_push_conflict", {
          scope: "remote_push",
          status: "conflict",
          message: "推送请求被云端版本保护拦截",
          details: {
            action: writerContext?.action || "",
            error: error.message || String(error),
          },
          level: "warn",
        });
        throw error;
      }
      if (error.code === REMOTE_SYNC_CANCELLED_CODE) {
        recordSyncTraceEvent("remote_push_cancelled", {
          scope: "remote_push",
          status: "skipped",
          message: "推送请求已被用户直接拉取/推送取消",
          details: {
            action: writerContext?.action || "",
            cancelReason: error.cancelReason || "",
          },
        });
        throw error;
      }

      if (
        error?.code === REMOTE_SYNC_AUTH_REJECTED_CODE ||
        error?.status === 401
      ) {
        throw createRemoteSyncAuthRejectedError(error, "remote_push");
      }

      if (isRemotePushFailureOutcomeUncertain(error)) {
        const confirmedPush = await confirmRemotePushAfterUncertainFailure({
          payloadDataObject,
          writerContext,
          writerMetadata,
        });
        if (confirmedPush) {
          return confirmedPush;
        }
      }

      let errorMessage = `Gist 更新失败${typeof error.status === "number" ? ` (状态码: ${error.status})` : ""
          }。`;
      try {
        const apiResponse = JSON.parse(error.response?.responseText || "{}");
        if (apiResponse && apiResponse.message) {
          errorMessage += `原因: ${apiResponse.message}`;
        } else {
          errorMessage += "请检查网络连接或 Gist 配置。";
        }
      } catch (_) {
        errorMessage += "请检查网络连接或 Gist 配置。";
      }
      recordSyncTraceEvent("remote_push_error", {
        scope: "remote_push",
        status: "failure",
        message: "推送同步文件到云端失败",
        details: {
          action: writerContext?.action || "",
          status: error.status || "",
          error: errorMessage,
        },
        level: "error",
      });
      const pushError = new Error(errorMessage);
      pushError.status = error.status;
      pushError.response = error.response;
      pushError.retryable = error.retryable === true;
      pushError.credentialRejected = error.credentialRejected === true;
      throw pushError;
    }
  };

  return {
    s1pFetchGistMirrorStatus,
    s1pSaveGistMirrorConfig,
    s1pRunGistMirrorOnHub,
    s1pLanStartWaitLoop,
    s1pLanStopWaitLoop,
    fetchRemoteData,
    pushRemoteData,
  };
};
