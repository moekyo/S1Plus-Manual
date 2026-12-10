export const createSyncResultPhasePolicyModule = ({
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
}) => {
  const s1pCreateSyncResultPhasePolicy = (adapters = {}) => {
    const decideRemoteChange =
      typeof adapters.decideRemoteChange === "function"
        ? adapters.decideRemoteChange
        : decideWhatToDoWithRemoteChange;
    const applyRefresh =
      typeof adapters.applyRefresh === "function"
        ? adapters.applyRefresh
        : applyRefreshPolicyForSyncResult;
    const logSuppressed =
      typeof adapters.logSuppressed === "function"
        ? adapters.logSuppressed
        : logSuppressedRemoteChangeDecision;
    const pauseConflict =
      typeof adapters.pauseConflict === "function"
        ? adapters.pauseConflict
        : setAutoSyncConflictPause;
    const clearConflictPause =
      typeof adapters.clearConflictPause === "function"
        ? adapters.clearConflictPause
        : clearAutoSyncConflictPause;

    const resolve = (result = null, options = {}) => {
      const source = s1pNormalizeSyncResultPhaseSource(options.source);
      let refreshIntent = { kind: "none", decision: null };
      if (result?.status === "success") {
        const decision = decideRemoteChange(result, {
          source,
          ...(options.remoteChangeContext || {}),
        });
        refreshIntent = {
          kind:
            decision.shouldApply ||
            decision.shouldReload ||
            decision.shouldNotify
              ? "apply"
              : "suppress",
          decision,
        };
      }
      return {
        source,
        status: normalizeRemoteProbeText(result?.status, 80) || "unknown",
        action: normalizeRemoteProbeText(result?.action, 80) || "",
        refreshIntent,
        conflictPauseIntent: s1pGetSyncResultPhaseConflictPauseIntent(result),
        retryIntent: s1pGetSyncResultPhaseRetryIntent(result, { source }),
        notificationIntent: s1pGetSyncResultPhaseNotificationIntent(result, {
          source,
          refreshIntent,
        }),
      };
    };

    const handle = async (result = null, options = {}) => {
      const policy = resolve(result, options);
      let conflictPauseResult = null;
      let refreshPlan = null;
      let notificationResult = null;
      let retryResult = null;
      const intentErrors = [];
      const runBestEffortIntent = async (intent, callback) => {
        try {
          return await callback();
        } catch (error) {
          const message = error?.message || String(error);
          intentErrors.push({ intent, message });
          console.error(
            `S1 Plus: Result Phase ${intent} 处理失败，已继续执行其它结果意图。`,
            error
          );
          return null;
        }
      };

      if (policy.conflictPauseIntent) {
        conflictPauseResult = await runBestEffortIntent(
          "conflict_pause",
          () =>
            policy.conflictPauseIntent.kind === "clear"
              ? clearConflictPause(result, policy)
              : pauseConflict(
                  policy.conflictPauseIntent.reason,
                  result,
                  policy
                )
        );
      }
      if (policy.refreshIntent.kind === "apply") {
        refreshPlan = await runBestEffortIntent("refresh", () =>
          applyRefresh(result, {
            ...(options.refreshOptions || {}),
            remoteChangeDecision: policy.refreshIntent.decision,
          })
        );
      } else if (policy.refreshIntent.kind === "suppress") {
        await runBestEffortIntent("refresh_suppression", () =>
          logSuppressed(policy.refreshIntent.decision, result, {
            source: policy.source,
            ...(options.remoteChangeContext || {}),
          })
        );
        refreshPlan = policy.refreshIntent.decision?.refreshPlan || null;
      }
      if (
        policy.notificationIntent.kind !== "none" &&
        typeof options.notify === "function"
      ) {
        notificationResult = await runBestEffortIntent(
          "notification",
          () => options.notify(policy.notificationIntent, result)
        );
      }
      if (policy.retryIntent && typeof options.scheduleRetry === "function") {
        retryResult = await runBestEffortIntent(
          "retry",
          () => options.scheduleRetry(policy.retryIntent, result, policy)
        );
      }

      return {
        ...policy,
        conflictPauseResult,
        refreshPlan,
        notificationResult,
        retryResult,
        intentErrors,
      };
    };

    return { resolve, handle };
  };

  return { s1pCreateSyncResultPhasePolicy };
};
