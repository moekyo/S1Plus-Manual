export const createUiAutoSignModule = ({
  REMOTE_SYNC_REQUEST_TIMEOUT_MS,
  createAdvancedConfirmationModal,
  getCurrentLoggedInUid,
  getIsAutoSignInFlight,
  getIsS1NuxEnabled,
  getS1pAutoSignRetryTimer,
  getSettings,
  getSettingsForWrite,
  saveSettings,
  setIsAutoSignInFlight,
  setS1pAutoSignRetryTimer,
  showMessage,
}) => {
  const handleNuxRecommendation = () => {
    // 1. 如果已启用 NUX，则不执行任何操作
    if (getIsS1NuxEnabled()) return false;

    // 2. 检查用户是否在设置中关闭了推荐
    const settings = getSettings();
    if (!settings.recommendS1Nux) return false;

    // 3. 频率控制：每7天最多推荐一次
    const LAST_REC_KEY = "s1p_last_nux_recommendation_timestamp";
    const lastRecommendationTimestamp = GM_getValue(LAST_REC_KEY, 0);
    const now = Date.now();
    const threeDaysInMillis = 7 * 24 * 60 * 60 * 1000;

    if (now - lastRecommendationTimestamp < threeDaysInMillis) {
      console.log(
        "S1 Plus: S1 NUX recommendation throttled (less than 7 days ago)."
      );
      return false;
    }

    // 4. 创建并显示推荐弹窗
    const bodyHtml = `
        <p>检测到您尚未安装 <strong>S1 NUX</strong> 论坛美化扩展。</p>
        <p>S1 Plus 与 S1 NUX 搭配使用可获得最佳论坛浏览体验，强烈推荐安装！</p>
        <div class="s1p-notice s1p-notice-top16 s1p-notice-gap8">
             <div class="s1p-notice-icon"></div>
             <div class="s1p-notice-content">
                <a href="https://stage1st.com/2b/thread-1826103-1-2.html" target="_blank" rel="noopener noreferrer">点击此处，了解 S1 NUX 详情</a>
                <p>一个由 S1 用户创作的、旨在优化论坛视觉和交互的 CSS 样式扩展。</p>
             </div>
        </div>
    `;

    const installButton = {
      text: "前往安装",
      className: "s1p-confirm",
      action: () => {
        GM_openInTab("https://userstyles.world/style/539", true);
        const currentSettings = getSettingsForWrite();
        if (currentSettings.recommendS1Nux) {
          currentSettings.recommendS1Nux = false;
          saveSettings(currentSettings);
        }
      },
    };

    const disableButton = {
      text: "不再提示",
      className: "s1p-cancel",
      action: () => {
        const currentSettings = getSettingsForWrite();
        currentSettings.recommendS1Nux = false;
        saveSettings(currentSettings);
        showMessage("好的，将不再为您推荐 S1 NUX。", true);
      },
    };

    // [核心修改] 调用时传入 modalClassName
    createAdvancedConfirmationModal(
      "S1 Plus 体验升级推荐",
      bodyHtml,
      [disableButton, installButton],
      { modalClassName: "s1p-nux-recommend-modal", allowBodyHtml: true }
    );

    // 5. 更新推荐时间戳
    GM_setValue(LAST_REC_KEY, now);
    return true;
  };

  const S1P_FORUM_TIMEZONE_OFFSET_MINUTES = 8 * 60;
  const getS1pForumDateKey = (timestamp = Date.now()) => {
    const forumNow = new Date(
      timestamp + S1P_FORUM_TIMEZONE_OFFSET_MINUTES * 60 * 1000
    );
    return forumNow.getUTCFullYear() + "-" + (forumNow.getUTCMonth() + 1) + "-" + forumNow.getUTCDate();
  };

  const normalizeS1pSignAttemptState = (rawAttemptState) =>
    rawAttemptState && typeof rawAttemptState === "object"
      ? rawAttemptState
      : typeof rawAttemptState === "string"
        ? { date: rawAttemptState, nextRetryAt: 0, failCount: 1 }
        : null;

  const getS1pAutoSignResponseText = (response) => {
    if (!response) return "";
    if (typeof response.responseText === "string") {
      return response.responseText;
    }
    if (typeof response.response === "string") {
      return response.response;
    }
    return "";
  };

  const isS1pAutoSignSuccessResponse = (response) => {
    const status = Number(response && response.status);
    if (!(status >= 200 && status < 300)) {
      return false;
    }
    const responseText = getS1pAutoSignResponseText(response).replace(
      /\s+/g,
      ""
    );
    if (!responseText) {
      return false;
    }
    if (
      /请先登录|請先登錄|需要登录|需要登錄|未登录|未登錄|抱歉|失败|失敗|错误|錯誤|非法|禁止/.test(
        responseText
      )
    ) {
      return false;
    }
    return /签到成功|簽到成功|已签到|已簽到|已經簽到|已经签到|今日已签|今天已签|今日簽到|今天簽到/.test(
      responseText
    );
  };

  const getS1pFormhash = () => {
    const formhashInput = document.querySelector('input[name="formhash"]');
    if (
      formhashInput instanceof HTMLInputElement &&
      formhashInput.value
    ) {
      return formhashInput.value;
    }
    const formhashLink = document.querySelector('a[href*="formhash="]');
    if (formhashLink instanceof HTMLAnchorElement) {
      try {
        const formhash = new URL(formhashLink.href).searchParams.get(
          "formhash"
        );
        if (formhash) {
          return formhash;
        }
      } catch (error) {
        // Ignore malformed links and fall through to the current URL.
      }
    }
    try {
      const formhash = new URL(window.location.href).searchParams.get(
        "formhash"
      );
      if (formhash) {
        return formhash;
      }
    } catch (error) {
      // Ignore malformed current URLs.
    }
    return "";
  };

  const getS1pAutoSignUrl = (checkinLink) => {
    let url = null;
    try {
      url = new URL(
        checkinLink
          ? checkinLink.href
          : "study_daily_attendance-daily_attendance.html",
        window.location.href
      );
    } catch (error) {
      return checkinLink ? checkinLink.href : "";
    }
    if (!url.searchParams.get("formhash")) {
      const formhash = getS1pFormhash();
      if (formhash) {
        url.searchParams.set("formhash", formhash);
      }
    }
    if (!checkinLink && !url.searchParams.get("formhash")) {
      return "";
    }
    if (url.searchParams.get("formhash") && !url.searchParams.get("inajax")) {
      url.searchParams.set("inajax", "1");
    }
    return url.href;
  };

  const clearS1pAutoSignRetryTimer = () => {
    if (getS1pAutoSignRetryTimer() !== null) {
      window.clearTimeout(getS1pAutoSignRetryTimer());
      setS1pAutoSignRetryTimer(null);
    }
  };

  const scheduleS1pAutoSignRetry = (delayMs = 0) => {
    clearS1pAutoSignRetryTimer();
    const safeDelayMs = Math.max(0, Number(delayMs) || 0);
    if (safeDelayMs <= 0) {
      return;
    }
    setS1pAutoSignRetryTimer(
      window.setTimeout(() => {
        setS1pAutoSignRetryTimer(null);
        autoSign();
      }, safeDelayMs + 250)
    );
  };

  /**
   * [修改] 自动签到 (V2 - 支持多账号)
   * 修正了多账号切换时，签到记录互相干扰的问题。
   */
  function autoSign() {
    if (getIsAutoSignInFlight()) {
      return;
    }

    const checkinLink = document.querySelector(
      'a[href*="study_daily_attendance-daily_attendance.html"]'
    );
    const hasLoginLink = Boolean(
      document.querySelector('#um strong.vwmy a[href*="space-uid-"]')
    );
    if (!checkinLink && !hasLoginLink) {
      return;
    }

    // --- [新增] 获取当前用户UID ---
    const uid = getCurrentLoggedInUid(true);
    if (!uid) {
      // 如果没有UID（未登录），则不执行签到
      return;
    }
    const signedDateKey = `signedDate_${uid}`; // <-- [修改] Key 变为 per-user
    const signAttemptDateKey = `signedAttemptDate_${uid}`;
    // ----------------------------

    const nowTs = Date.now();
    const date = getS1pForumDateKey(nowTs);
    const signedDate = GM_getValue(signedDateKey); // <-- [修改]
    const rawAttemptState = GM_getValue(signAttemptDateKey, null);
    const attemptState = normalizeS1pSignAttemptState(rawAttemptState);

    if (signedDate === date) {
      if (checkinLink) {
        checkinLink.style.display = "none";
      }
      return;
    }

    if (attemptState && attemptState.date === date) {
      const nextRetryAt = Number(attemptState.nextRetryAt) || 0;
      if (nextRetryAt > nowTs) {
        return;
      }
    }

    const signUrl = getS1pAutoSignUrl(checkinLink);
    if (!signUrl) {
      return;
    }

    const hideCheckinLink = () => {
      if (checkinLink) {
        checkinLink.style.display = "none";
      }
    };

    const setAttemptState = (failCount = 0, delayMs = 0) => {
      const safeFailCount = Math.max(0, Number(failCount) || 0);
      const nowForRetry = Date.now();
      GM_setValue(signAttemptDateKey, {
        date,
        failCount: safeFailCount,
        nextRetryAt: Math.max(0, nowForRetry + Math.max(0, delayMs)),
      });
    };

    const scheduleRetryAfterFailure = () => {
      const latestState = normalizeS1pSignAttemptState(
        GM_getValue(signAttemptDateKey, null)
      );
      const previousFailCount =
        latestState && latestState.date === date
          ? Number(latestState.failCount) || 0
          : 0;
      const nextFailCount = previousFailCount + 1;
      const baseDelay = 3 * 60 * 1000;
      const cappedDelay = 60 * 60 * 1000;
      const delayMs = Math.min(
        cappedDelay,
        baseDelay * Math.pow(2, Math.max(0, nextFailCount - 1))
      );
      setAttemptState(nextFailCount, delayMs);
      scheduleS1pAutoSignRetry(delayMs);
    };

    const requestAutoSign = (done) => {
      let settled = false;
      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (typeof done === "function") {
          done();
        }
      };

      const latestSignedDate = GM_getValue(signedDateKey);
      if (latestSignedDate === date) {
        hideCheckinLink();
        finish();
        return;
      }

      const latestAttemptState = normalizeS1pSignAttemptState(
        GM_getValue(signAttemptDateKey, null)
      );
      if (latestAttemptState && latestAttemptState.date === date) {
        const latestNextRetryAt =
          Number(latestAttemptState.nextRetryAt) || 0;
        if (latestNextRetryAt > Date.now()) {
          finish();
          return;
        }
      }

      clearS1pAutoSignRetryTimer();
      const previousFailCount =
        latestAttemptState && latestAttemptState.date === date
          ? Number(latestAttemptState.failCount) || 0
          : 0;
      setAttemptState(previousFailCount, 2 * 60 * 1000);

      try {
        GM_xmlhttpRequest({
          method: "GET",
          url: signUrl,
          timeout: REMOTE_SYNC_REQUEST_TIMEOUT_MS,
          onload: function (response) {
            if (isS1pAutoSignSuccessResponse(response)) {
              GM_setValue(signedDateKey, date);
              GM_deleteValue(signAttemptDateKey);
              hideCheckinLink();
              clearS1pAutoSignRetryTimer();
              console.log(
                `S1 Plus: Auto check-in for UID ${uid} confirmed. Status:`,
                response.status
              );
              finish();
              return;
            }
            const responseText = getS1pAutoSignResponseText(response);
            console.warn(
              `S1 Plus: Auto check-in for UID ${uid} returned unconfirmed response. Status:`,
              response.status,
              responseText ? responseText.slice(0, 160) : ""
            );
            scheduleRetryAfterFailure();
            finish();
          },
          onerror: function (response) {
            console.error(
              `S1 Plus: Auto check-in for UID ${uid} failed.`,
              response
            );
            scheduleRetryAfterFailure();
            finish();
          },
          ontimeout: function () {
            console.error(
              `S1 Plus: Auto check-in for UID ${uid} timed out.`
            );
            scheduleRetryAfterFailure();
            finish();
          },
        });
      } catch (error) {
        console.error(
          `S1 Plus: Auto check-in for UID ${uid} could not be started.`,
          error
        );
        scheduleRetryAfterFailure();
        finish();
      }
    };

    setIsAutoSignInFlight(true);
    const releaseAutoSignFlight = () => {
      setIsAutoSignInFlight(false);
    };

    if (
      typeof navigator !== "undefined" &&
      navigator.locks &&
      typeof navigator.locks.request === "function"
    ) {
      try {
        navigator.locks
          .request(
            `s1p_auto_sign_${uid}`,
            { ifAvailable: true },
            (lock) => {
              if (!lock) {
                releaseAutoSignFlight();
                return undefined;
              }
              return new Promise((resolve) => {
                requestAutoSign(() => {
                  releaseAutoSignFlight();
                  resolve();
                });
              });
            }
          )
          .catch((error) => {
            console.error(
              `S1 Plus: Auto check-in for UID ${uid} lock failed, falling back to direct request.`,
              error
            );
            requestAutoSign(releaseAutoSignFlight);
          });
      } catch (error) {
        console.error(
          `S1 Plus: Auto check-in for UID ${uid} lock failed, falling back to direct request.`,
          error
        );
        requestAutoSign(releaseAutoSignFlight);
      }
      return;
    }

    requestAutoSign(releaseAutoSignFlight);
  }

  /*__S1P_TEST_HOOK_12__*/

  return {
    handleNuxRecommendation,
    autoSign,
  };
};
