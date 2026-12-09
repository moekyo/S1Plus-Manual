#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const {
  createHarness: createBaseHarness,
  mainSourceCode,
  toPlainObject,
} = require("./s1plus-test-helpers");

const createHarness = () =>
  createBaseHarness({
    hookErrorMessage: "未能从 S1Plus.js 暴露 idle 初始化延后测试钩子。",
  });

const testIdleSchedulerUsesRequestIdleCallbackWithTimeout = () => {
  const { hooks, sandbox } = createHarness();
  assert.equal(typeof hooks.scheduleInitializationIdleCallbackForTest, "function");
  assert.equal(hooks.S1P_INIT_IDLE_TIMEOUT_MS_FOR_TEST, 1500);

  const scheduled = [];
  sandbox.window.requestIdleCallback = (callback, options) => {
    scheduled.push({ callback, options });
    return 42;
  };
  let setTimeoutCalls = 0;
  sandbox.window.setTimeout = () => {
    setTimeoutCalls += 1;
    return 99;
  };

  let ran = 0;
  const handle = hooks.scheduleInitializationIdleCallbackForTest(() => {
    ran += 1;
  });

  assert.equal(handle, 42);
  assert.equal(setTimeoutCalls, 0);
  assert.equal(scheduled.length, 1);
  assert.deepEqual(toPlainObject(scheduled[0].options), { timeout: 1500 });
  assert.equal(ran, 0, "idle 回调未触发前不应同步执行任务。");

  scheduled[0].callback();
  assert.equal(ran, 1);

  hooks.scheduleInitializationIdleCallbackForTest(
    () => {
      ran += 1;
    },
    { timeoutMs: 3000 }
  );
  assert.equal(scheduled.length, 2);
  assert.deepEqual(toPlainObject(scheduled[1].options), { timeout: 3000 });
};

const testIdleSchedulerFallsBackToSetTimeout = () => {
  const { hooks, sandbox } = createHarness();
  delete sandbox.window.requestIdleCallback;

  const timers = [];
  sandbox.window.setTimeout = (callback, delay) => {
    timers.push({ callback, delay });
    return 77;
  };

  let ran = 0;
  const handle = hooks.scheduleInitializationIdleCallbackForTest(() => {
    ran += 1;
  });

  assert.equal(handle, 77);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 0);
  assert.equal(ran, 0);

  timers[0].callback();
  assert.equal(ran, 1);
};

const testDeferredTaskDoesNotBlockPhaseAndTracksBackgroundLifecycle = async () => {
  const { hooks, sandbox } = createHarness();
  const idleQueue = [];
  sandbox.window.requestIdleCallback = (callback, options) => {
    idleQueue.push({ callback, options });
    return idleQueue.length;
  };

  const context = hooks.createS1PlusInitializationContextForTest();
  const order = [];

  await hooks.runInitializationPhaseForTest(
    "services-ready",
    [
      {
        name: "deferred debug task",
        optional: true,
        deferToIdle: true,
        contextKey: "deferredDebugTaskPromise",
        run: () => {
          order.push("idle-task");
          return "done";
        },
      },
      {
        name: "sync critical task",
        run: () => {
          order.push("sync-task");
        },
      },
    ],
    context
  );

  assert.deepEqual(
    order,
    ["sync-task"],
    "deferToIdle 任务不得在主初始化阶段同步执行或阻塞后续任务。"
  );
  assert.equal(idleQueue.length, 1);
  assert.equal(
    context.backgroundTasks.has("services-ready/deferred debug task"),
    true,
    "未触发的 idle 任务应登记在 context.backgroundTasks 中。"
  );
  assert.ok(context.deferredDebugTaskPromise);

  idleQueue[0].callback();
  const result = await context.deferredDebugTaskPromise;
  assert.equal(result, "done");
  assert.deepEqual(order, ["sync-task", "idle-task"]);
  assert.equal(
    context.backgroundTasks.has("services-ready/deferred debug task"),
    false,
    "idle 任务完成后应从 context.backgroundTasks 清理。"
  );
};

const testDeferredTaskFailureIsGuarded = async () => {
  const { hooks, sandbox } = createHarness();
  const idleQueue = [];
  sandbox.window.requestIdleCallback = (callback) => {
    idleQueue.push(callback);
    return idleQueue.length;
  };

  const consoleErrors = [];
  sandbox.console = {
    log: () => {},
    warn: () => {},
    debug: () => {},
    error: (...args) => consoleErrors.push(args),
  };

  const context = hooks.createS1PlusInitializationContextForTest();

  await hooks.runInitializationTaskForTest(
    "deferred",
    {
      name: "failing optional idle task",
      optional: true,
      deferToIdle: true,
      contextKey: "optionalIdlePromise",
      run: () => {
        throw new Error("optional idle boom");
      },
    },
    context
  );

  await hooks.runInitializationTaskForTest(
    "deferred",
    {
      name: "failing non-optional idle task",
      deferToIdle: true,
      contextKey: "nonOptionalIdlePromise",
      run: () => {
        throw new Error("non-optional idle boom");
      },
    },
    context
  );

  assert.equal(idleQueue.length, 2);
  idleQueue[0]();
  idleQueue[1]();

  assert.equal(await context.optionalIdlePromise, undefined);
  assert.equal(await context.nonOptionalIdlePromise, undefined);
  assert.equal(context.backgroundTasks.size, 0);
  assert.equal(consoleErrors.length, 2);
  assert.match(String(consoleErrors[0][0]), /failing optional idle task/);
  assert.match(String(consoleErrors[1][0]), /初始化任务失败（空闲延后）/);
};

const testStaticWiringForBatch1TasksAndSyncBoundaries = () => {
  const expectTaskHasIdleDeferral = (taskName) => {
    const escaped = taskName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = mainSourceCode.match(
      new RegExp(`\\{\\s*name:\\s*"${escaped}"[\\s\\S]{0,800}?run:`, "m")
    );
    assert.ok(match, `未在 S1Plus.js 中找到初始化任务：${taskName}`);
    assert.match(
      match[0],
      /\bdeferToIdle:\s*true\b/,
      `纯调试/UI 任务 ${taskName} 应声明 deferToIdle: true。`
    );
    assert.match(
      match[0],
      /\boptional:\s*true\b/,
      `idle 延后任务 ${taskName} 应声明 optional: true。`
    );
  };

  const expectTaskDoesNotDeferToIdle = (taskName) => {
    const escaped = taskName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = mainSourceCode.match(
      new RegExp(`\\{\\s*name:\\s*"${escaped}"[\\s\\S]{0,800}?run:`, "m")
    );
    assert.ok(match, `未在 S1Plus.js 中找到初始化任务：${taskName}`);
    assert.doesNotMatch(
      match[0],
      /\bdeferToIdle:\s*true\b/,
      `牵动同步时序的任务 ${taskName} 不得在第一批直接延后到 idle。`
    );
  };

  // P0-4 第一批：纯调试/UI 零时序风险任务
  expectTaskHasIdleDeferral("start debug log collector");
  expectTaskHasIdleDeferral("register auto-sync indicator debug api");
  expectTaskHasIdleDeferral("auto-show debug panel if enabled");

  // 边界守卫：同步与跨标签初始化维持原时序
  expectTaskDoesNotDeferToIdle("bind startup sync freshness activity hooks");
  expectTaskDoesNotDeferToIdle("initialize sync system");
  expectTaskDoesNotDeferToIdle("initialize auto-sync indicator cross-tab sync");
  expectTaskDoesNotDeferToIdle("initialize title sync status cross-tab sync");
  expectTaskDoesNotDeferToIdle("schedule startup sync flow");
};

(async () => {
  testIdleSchedulerUsesRequestIdleCallbackWithTimeout();
  testIdleSchedulerFallsBackToSetTimeout();
  await testDeferredTaskDoesNotBlockPhaseAndTracksBackgroundLifecycle();
  await testDeferredTaskFailureIsGuarded();
  testStaticWiringForBatch1TasksAndSyncBoundaries();
  console.log("[init-idle-deferral] Idle initialization deferral verified.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
