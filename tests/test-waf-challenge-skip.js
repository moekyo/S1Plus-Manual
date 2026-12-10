const assert = require("assert/strict");
const vm = require("vm");
const {
  createHarness,
  composeUserscriptRuntimeSource,
  mainSourceCode,
  uiLibSource,
} = require("./s1plus-test-helpers");

const runRuntimeScenario = ({
  title,
  bodyId = "",
  getElementById = () => null,
  querySelector = () => null,
}) => {
  const counts = {
    gmAddStyle: 0,
    gmGetValue: 0,
    gmSetValue: 0,
    gmGetResourceText: 0,
    gmXmlhttpRequest: 0,
    rootClassToggle: 0,
    bodyClassToggle: 0,
    windowAddEventListener: 0,
    documentAddEventListener: 0,
    elementsFromPoint: 0,
  };

  const noop = () => {};
  const createStubElement = () => ({
    id: "",
    className: "",
    // 若干初始化流程会读写 dataset（如 initializeGenericDisplayPopover 的
    // s1pInitialized 标记）；缺省会抛 TypeError 并从测试输出里冒出误导性的
    // “初始化失败”日志。这里给一个最小可写对象。
    dataset: {},
    style: { setProperty: noop, removeProperty: noop },
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild: noop,
    removeChild: noop,
    remove: noop,
    setAttribute: noop,
    getAttribute: () => "",
    hasAttribute: () => false,
    removeAttribute: noop,
    addEventListener: noop,
    removeEventListener: noop,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    innerHTML: "",
    textContent: "",
    value: "",
    content: { childNodes: [] },
  });

  const mockDocument = {
    title,
    readyState: "complete",
    visibilityState: "visible",
    documentElement: {
      style: { setProperty: noop, removeProperty: noop },
      classList: {
        add: () => {
          counts.rootClassToggle += 1;
        },
        remove: () => {
          counts.rootClassToggle += 1;
        },
        toggle: () => {
          counts.rootClassToggle += 1;
        },
        contains: () => false,
      },
      setAttribute: noop,
      getAttribute: () => "",
      removeAttribute: noop,
    },
    body: {
      id: bodyId,
      style: { setProperty: noop, removeProperty: noop },
      classList: {
        add: () => {
          counts.bodyClassToggle += 1;
        },
        remove: () => {
          counts.bodyClassToggle += 1;
        },
        toggle: () => {
          counts.bodyClassToggle += 1;
        },
        contains: () => false,
      },
      appendChild: noop,
      removeChild: noop,
      addEventListener: noop,
      removeEventListener: noop,
      contains: () => false,
    },
    getElementById,
    querySelector,
    querySelectorAll: () => [],
    createElement: createStubElement,
    addEventListener: () => {
      counts.documentAddEventListener += 1;
    },
    removeEventListener: noop,
    elementsFromPoint: () => {
      counts.elementsFromPoint += 1;
      return [];
    },
  };

  const locationStub = {
    href: "https://stage1st.com/2b/forum-75-1.html",
    origin: "https://stage1st.com",
    pathname: "/2b/forum-75-1.html",
    search: "",
    hash: "",
    reload: noop,
  };

  const timers = new Set();
  const trackedSetTimeout = (fn, delay, ...args) => {
    const id = setTimeout(() => {
      timers.delete(id);
    }, Math.min(Number(delay) || 0, 50));
    if (typeof id?.unref === "function") id.unref();
    timers.add(id);
    return id;
  };
  const trackedClearTimeout = (id) => {
    timers.delete(id);
    clearTimeout(id);
  };

  const mockWindow = {
    location: { ...locationStub },
    innerWidth: 1440,
    innerHeight: 900,
    pageXOffset: 0,
    pageYOffset: 0,
    CSS: { supports: () => false },
    document: mockDocument,
    navigator: { userAgent: "node" },
    performance: { now: () => Date.now() },
    addEventListener: () => {
      counts.windowAddEventListener += 1;
    },
    removeEventListener: noop,
    setTimeout: trackedSetTimeout,
    clearTimeout: trackedClearTimeout,
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: noop,
  };

  const runtimeSandbox = {
    window: mockWindow,
    document: mockDocument,
    location: locationStub,
    navigator: mockWindow.navigator,
    performance: mockWindow.performance,
    console,
    setTimeout: trackedSetTimeout,
    clearTimeout: trackedClearTimeout,
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: noop,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Node: { ELEMENT_NODE: 1, COMMENT_NODE: 8 },
    Element: function Element() {},
    HTMLElement: function HTMLElement() {},
    HTMLAnchorElement: function HTMLAnchorElement() {},
    HTMLInputElement: function HTMLInputElement() {},
    HTMLImageElement: function HTMLImageElement() {},
    MutationObserver: class MutationObserver {
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    },
    GM_addStyle: () => {
      counts.gmAddStyle += 1;
    },
    GM_getValue: (_key, defaultValue) => {
      counts.gmGetValue += 1;
      return defaultValue;
    },
    GM_setValue: () => {
      counts.gmSetValue += 1;
    },
    GM_deleteValue: noop,
    GM_getResourceText: () => {
      counts.gmGetResourceText += 1;
      return "";
    },
    GM_xmlhttpRequest: () => {
      counts.gmXmlhttpRequest += 1;
    },
    GM_openInTab: noop,
    GM_download: noop,
    GM_addValueChangeListener: noop,
    GM_removeValueChangeListener: noop,
    GM_listValues: () => [],
  };
  runtimeSandbox.globalThis = runtimeSandbox;
  runtimeSandbox.self = mockWindow;
  runtimeSandbox.global = runtimeSandbox;
  runtimeSandbox.unsafeWindow = mockWindow;
  vm.createContext(runtimeSandbox);

  const { combinedSource: runtimeSource } = composeUserscriptRuntimeSource({
    requireSources: [{ filename: "S1Plus-UI.lib.js", code: uiLibSource }],
    mainSource: mainSourceCode,
    injectHooks: false,
  });
  vm.runInContext(runtimeSource, runtimeSandbox, {
    filename: "S1Plus-verification-runtime-test.js",
  });

  for (const id of timers) {
    clearTimeout(id);
  }
  timers.clear();

  return { counts, mockDocument };
};

const runTests = () => {
  // 1. Unit tests for isS1pStandaloneVerificationPage via standard __S1P_TEST_HOOKS__
  const { hooks } = createHarness();
  const isS1pStandaloneVerificationPage =
    hooks.isS1pStandaloneVerificationPageForTest;
  assert.equal(
    typeof isS1pStandaloneVerificationPage,
    "function",
    "expected isS1pStandaloneVerificationPageForTest in __S1P_TEST_HOOKS__"
  );

  const makeMockDoc = ({
    ids = [],
    selectors = [],
    title = "",
    bodyId = "",
    bodyText = "",
  } = {}) => {
    const idSet = new Set(ids);
    const selectorSet = new Set(selectors);
    return {
      title,
      body: { id: bodyId, textContent: bodyText },
      getElementById: (id) => (idSet.has(id) ? { id } : null),
      querySelector: (sel) => {
        for (const candidate of selectorSet) {
          if (sel.includes(candidate)) {
            return { selector: candidate };
          }
        }
        return null;
      },
    };
  };

  // Positive cases: standalone Aliyun verification pages
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["aliyunCaptcha-window-embed"],
        title: "滑动验证页面 - STAGE1st",
      })
    ),
    true,
    "should detect #aliyunCaptcha-window-embed verification page"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["aliyunCaptcha-sliding-wrapper"],
        title: "STAGE1st",
      })
    ),
    true,
    "should detect #aliyunCaptcha-sliding-wrapper verification page"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        selectors: ["#captcha-element.nc-container"],
        title: "STAGE1st",
      })
    ),
    true,
    "should detect #captcha-element.nc-container verification page"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        selectors: ['script[src*="AliyunCaptcha"]'],
        title: "STAGE1st",
      })
    ),
    true,
    "should detect AliyunCaptcha script tag"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        title: "滑动验证页面 - STAGE1st",
      })
    ),
    true,
    "should detect standalone 滑动验证 title without forum shell"
  );

  // Positive cases: CDN rate-limit / blocked standalone pages (Aliyun WAF 403)
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        title: "STAGE1st",
        bodyText:
          "403\nSorry, you have been blocked\nDenied by http_ratelimit\nRequestID: abc\nRuleID: 23816383",
      })
    ),
    true,
    "should detect Aliyun http_ratelimit blocked page by body text"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        title: "STAGE1st",
        bodyText: "Sorry, you have been blocked",
      })
    ),
    true,
    "should detect blocked page by the Sorry-you-have-been-blocked marker"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        title: "403 Forbidden",
      })
    ),
    true,
    "should detect blocked page by a 403 title without forum shell"
  );

  // Negative cases: real Stage1st forum pages (must not be skipped)
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        bodyId: "nv_forum",
        ids: ["aliyunCaptcha-window-embed"],
        selectors: [
          "#captcha-element.nc-container",
          'script[src*="AliyunCaptcha"]',
        ],
        title: "滑动验证 - STAGE1st",
      })
    ),
    false,
    "must not skip real forum page with body#nv_forum even when verification markers and title match"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["hd"],
        title: "STAGE1st",
        bodyText: "Denied by http_ratelimit Sorry, you have been blocked",
      })
    ),
    false,
    "must not skip a page with forum shell even when body text looks like a rate-limit page"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        bodyId: "nv_home",
        ids: ["aliyunCaptcha-window-embed"],
      })
    ),
    false,
    "must not skip real forum page with body#nv_home when #aliyunCaptcha-window-embed is present"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["hd", "aliyunCaptcha-window-embed"],
        title: "发帖 - STAGE1st",
      })
    ),
    false,
    "must not skip forum page when #hd shell is present"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["wp"],
        selectors: ['script[src*="AliyunCaptcha"]'],
        title: "登录 - STAGE1st",
      })
    ),
    false,
    "must not skip forum page when #wp shell is present"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["nv", "postlist"],
        title: "为什么又弹出滑动验证了 - 外野 - STAGE1st",
      })
    ),
    false,
    "must not skip real forum thread whose title mentions 滑动验证"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        ids: ["ct", "threadlist"],
        selectors: ["#captcha-element.nc-container"],
        title: "外野 - STAGE1st",
      })
    ),
    false,
    "must not skip forum page when forum shell (#ct/#threadlist) is present"
  );
  assert.equal(
    isS1pStandaloneVerificationPage(
      makeMockDoc({
        title: "STAGE1st",
      })
    ),
    false,
    "must not skip generic non-verification document without bodyId, shell, or markers"
  );

  // 2. Positive E2E runtime test (IS_S1P_TEST_MODE = false): zero side effects on verification page
  const positiveRun = runRuntimeScenario({
    title: "滑动验证页面 - STAGE1st",
    getElementById: (id) =>
      id === "aliyunCaptcha-window-embed" || id === "captcha-element"
        ? { id }
        : null,
    querySelector: (sel) =>
      sel.includes("#captcha-element.nc-container")
        ? { id: "captcha-element" }
        : null,
  });

  assert.equal(positiveRun.mockDocument.title, "滑动验证页面 - STAGE1st");
  assert.deepEqual(
    positiveRun.counts,
    {
      gmAddStyle: 0,
      gmGetValue: 0,
      gmSetValue: 0,
      gmGetResourceText: 0,
      gmXmlhttpRequest: 0,
      rootClassToggle: 0,
      bodyClassToggle: 0,
      windowAddEventListener: 0,
      documentAddEventListener: 0,
      elementsFromPoint: 0,
    },
    "S1Plus must produce zero side effects on a standalone verification page"
  );

  // 3. Negative E2E runtime test (IS_S1P_TEST_MODE = false): normal forum page runs initialization
  const negativeRun = runRuntimeScenario({
    title: "外野 - STAGE1st",
    bodyId: "nv_forum",
    getElementById: (id) => (id === "nv" ? { id } : null),
  });

  assert.ok(
    negativeRun.counts.gmGetValue > 0,
    `expected normal forum page to read GM_getValue (> 0), got ${negativeRun.counts.gmGetValue}`
  );
  assert.ok(
    negativeRun.counts.rootClassToggle > 0,
    `expected normal forum page to update root classes (> 0), got ${negativeRun.counts.rootClassToggle}`
  );

  console.log("Standalone verification page early-exit guard tests passed.");
};

runTests();
