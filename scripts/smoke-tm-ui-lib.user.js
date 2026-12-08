// ==UserScript==
// @name         S1 Plus UI Library Smoke Check (Local Mac)
// @namespace    http://tampermonkey.net/
// @version      99.9.11
// @description  真机 Tampermonkey 冒烟脚本：验证 @require UI Library 与主脚本在共享顶层作用域下正常加载与交互
// @author       Antigravity
// @match        https://stage1st.com/2b/*
// @require      file:///Users/rexxin/Development/S1Plus-Manual/S1Plus-UI.lib.js
// @require      file:///Users/rexxin/Development/S1Plus-Manual/S1Plus.js
// @resource     s1p-base-css file:///Users/rexxin/Development/S1Plus-Manual/S1Plus.css
// @resource     s1p-static-data file:///Users/rexxin/Development/S1Plus-Manual/S1Plus-static-data.json
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_getResourceText
// @grant        GM_addStyle
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_openInTab
// @grant        GM_download
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_listValues
// @connect      *
// @run-at       document-idle
// ==/UserScript==

/**
 * 真机 Tampermonkey 冒烟验证步骤（P2 拆库前/后通用）：
 *
 * 1. 前置准备：
 *    - 在浏览器扩展管理中为 Tampermonkey 开启「允许访问文件网址（Allow access to file URLs）」。
 *    - 临时禁用常规的「S1 Plus」或「S1 Plus (Local Mac)」脚本，避免重复注入。
 *    - 在 Tampermonkey 中新建脚本，粘贴本文件内容并保存。
 *
 * 2. 自动冒烟检查：
 *    - 打开 https://stage1st.com/2b/forum-75-1.html（板块列表页）与任意帖子页（thread-*-1-1.html）。
 *    - 打开 DevTools Console，查看 `[S1 Plus UI Library Smoke]` 日志组：
 *      - `createS1pUiModule` 在顶层词法作用域可见（typeof === "function"）；
 *      - 未泄漏禁用全局注册表（typeof globalThis.__S1P_MODULES__ === "undefined"）；
 *      - 导航栏 S1 Plus 设置入口按钮成功挂载；
 *      - 自动执行一次设置弹窗（`.s1p-modal`）打开与关闭冒烟，确认无未捕获异常。
 *
 * 3. 手动复核项（10 秒）：
 *    - 点击导航栏设置按钮，切换 2–3 个 Tab（常规 / 数据同步 / 屏蔽管理），确认渲染与关闭正常。
 *    - 触发一次 toast 提示（如保存设置或复制操作），确认浮层提示样式正常。
 */
(function () {
  "use strict";

  const LOG_PREFIX = "[S1 Plus UI Library Smoke]";
  const POLL_INTERVAL_MS = 250;
  const POLL_TIMEOUT_MS = 6000;

  const waitForElement = (selectors, timeoutMs = POLL_TIMEOUT_MS) =>
    new Promise((resolve) => {
      const findNow = () => {
        for (const selector of selectors) {
          const el = document.querySelector(selector);
          if (el) return el;
        }
        return null;
      };
      const immediate = findNow();
      if (immediate) {
        resolve(immediate);
        return;
      }
      const startedAt = Date.now();
      const timer = setInterval(() => {
        const found = findNow();
        if (found || Date.now() - startedAt >= timeoutMs) {
          clearInterval(timer);
          resolve(found || null);
        }
      }, POLL_INTERVAL_MS);
    });

  const runSmokeChecks = async () => {
    const results = [];
    const record = (name, passed, detail = "") => {
      results.push({ name, passed: Boolean(passed), detail });
    };

    // 1. 共享顶层词法作用域检查：@require 库工厂函数必须直接可见
    const factoryType =
      typeof createS1pUiModule === "function"
        ? "function"
        : typeof createS1pUiModule;
    record(
      "top-level createS1pUiModule factory visible",
      factoryType === "function",
      `typeof createS1pUiModule === "${factoryType}"`
    );

    // 2. 禁止 globalThis.__S1P_MODULES__ 全局注册表泄漏
    const registryType = typeof globalThis.__S1P_MODULES__;
    record(
      "no globalThis.__S1P_MODULES__ leakage",
      registryType === "undefined",
      `typeof globalThis.__S1P_MODULES__ === "${registryType}"`
    );

    // 3. 等待 S1 Plus 导航栏设置按钮挂载
    const settingsBtn = await waitForElement([
      "#s1p-settings-btn",
      ".s1p-settings-trigger",
      '[data-s1p-action="open-settings"]',
    ]);
    record(
      "S1 Plus settings trigger mounted in DOM",
      Boolean(settingsBtn),
      settingsBtn ? `tag=${settingsBtn.tagName} id=${settingsBtn.id || "(none)"}` : "timeout 6s"
    );

    // 4. 非破坏性打开并关闭设置弹窗冒烟
    if (settingsBtn && typeof settingsBtn.click === "function") {
      try {
        settingsBtn.click();
        const modal = await waitForElement([".s1p-modal"], 2000);
        const opened = Boolean(modal);
        record(
          "settings modal opens via trigger click",
          opened,
          opened ? "found .s1p-modal" : ".s1p-modal not found"
        );
        if (modal) {
          const closeBtn = modal.querySelector(
            ".s1p-modal-close, .s1p-close-btn, [data-s1p-close]"
          );
          if (closeBtn && typeof closeBtn.click === "function") {
            closeBtn.click();
          } else {
            document.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
            );
          }
          await new Promise((r) => setTimeout(r, 150));
          const closed = !document.querySelector(".s1p-modal");
          record(
            "settings modal closes cleanly",
            closed,
            closed ? "modal removed from DOM" : ".s1p-modal still present"
          );
        }
      } catch (err) {
        record("settings modal open/close smoke", false, String(err && err.message ? err.message : err));
      }
    }

    const failed = results.filter((r) => !r.passed);
    console.group(
      `${LOG_PREFIX} ${failed.length === 0 ? "ALL CHECKS PASSED" : `${failed.length} CHECK(S) FAILED`}`
    );
    results.forEach((r) => {
      const mark = r.passed ? "PASS" : "FAIL";
      const fn = r.passed ? console.log : console.error;
      fn(`[${mark}] ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
    });
    console.groupEnd();
  };

  runSmokeChecks().catch((err) => {
    console.error(`${LOG_PREFIX} unexpected error:`, err);
  });
})();
