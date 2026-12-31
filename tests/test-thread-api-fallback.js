#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const { createHarness, sourceCode } = require("./s1plus-test-helpers");

class FakeClassList {
  constructor(node) {
    this.node = node;
    this.tokens = new Set();
  }
  add(...tokens) {
    tokens.forEach((token) => {
      this.tokens.add(String(token));
      this.sync();
    });
  }
  remove(...tokens) {
    tokens.forEach((token) => this.tokens.delete(String(token)));
    this.sync();
  }
  contains(token) {
    return this.tokens.has(String(token));
  }
  sync() {
    if (this.node) {
      this.node.className = Array.from(this.tokens).join(" ");
    }
  }
}

const matchesSimpleSelector = (node, selector) => {
  const normalized = String(selector || "").trim();
  if (!normalized) return false;
  if (normalized === "*") return true;

  if (normalized.startsWith("#")) {
    return node.id === normalized.slice(1);
  }
  if (normalized.startsWith(".")) {
    return String(node.className || "")
      .split(/\s+/)
      .filter(Boolean)
      .includes(normalized.slice(1));
  }

  const tagClassMatch = normalized.match(/^([a-zA-Z]+)\.([\w-]+)$/);
  if (tagClassMatch) {
    const [, tagName, className] = tagClassMatch;
    return (
      node.tagName === tagName.toUpperCase() &&
      String(node.className || "")
        .split(/\s+/)
        .filter(Boolean)
        .includes(className)
    );
  }

  const prefixMatch =
    normalized.match(/^([a-zA-Z]+)?\[([^=\]^]+)\^="([^"]*)"\]$/) ||
    normalized.match(/^([a-zA-Z]+)?\[([^=\]^]+)\^='([^']*)'\]$/);
  if (prefixMatch) {
    const [, tagName, attrName, prefix] = prefixMatch;
    if (tagName && node.tagName !== tagName.toUpperCase()) return false;
    return String(node.getAttribute(attrName.trim()) || "").startsWith(prefix);
  }

  const equalsMatch =
    normalized.match(/^([a-zA-Z]+)?\[([^=\]]+)="([^"]*)"\]$/) ||
    normalized.match(/^([a-zA-Z]+)?\[([^=\]]+)='([^']*)'\]$/);
  if (equalsMatch) {
    const [, tagName, attrName, attrValue] = equalsMatch;
    if (tagName && node.tagName !== tagName.toUpperCase()) return false;
    return node.getAttribute(attrName.trim()) === attrValue;
  }

  const existsMatch = normalized.match(/^([a-zA-Z]+)?\[([^\]]+)\]$/);
  if (existsMatch) {
    const [, tagName, attrName] = existsMatch;
    if (tagName && node.tagName !== tagName.toUpperCase()) return false;
    return node.getAttribute(attrName.trim()) !== null;
  }

  if (/^[a-zA-Z]+$/.test(normalized)) {
    return node.tagName === normalized.toUpperCase();
  }
  return false;
};

class FakeNode {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName || "div").toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this._className = "";
    this.classList = new FakeClassList(this);
    this._id = "";
    this.name = "";
    this.type = "";
    this.href = "";
    this.src = "";
    this.value = "";
    this.placeholder = "";
    this.autocomplete = "";
    this.alt = "";
    this._innerHTML = "";
    this._textContent = "";
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(value) {
    this._innerHTML = String(value ?? "");
    this.children = [];
    const tagRegex = /<img\b([^>]*?)\/?>/gi;
    let match;
    while ((match = tagRegex.exec(this._innerHTML)) !== null) {
      const image = new FakeNode("img", this.ownerDocument);
      const attrs = match[1] || "";
      const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g;
      let attrMatch;
      while ((attrMatch = attrRegex.exec(attrs)) !== null) {
        let attrValue = attrMatch[2];
        if (
          (attrValue.startsWith('"') && attrValue.endsWith('"')) ||
          (attrValue.startsWith("'") && attrValue.endsWith("'"))
        ) {
          attrValue = attrValue.slice(1, -1);
        }
        image.setAttribute(attrMatch[1], attrValue);
      }
      this.appendChild(image);
    }
  }

  get id() {
    return this._id;
  }

  set id(value) {
    this._id = String(value ?? "");
    if (this.attributes) {
      this.attributes.set("id", this._id);
    }
  }

  get className() {
    return this._className;
  }

  set className(value) {
    this._className = String(value ?? "");
    this.classList.tokens = new Set(
      this._className.split(/\s+/).filter(Boolean)
    );
  }

  get parentElement() {
    return this.parentNode instanceof FakeNode ? this.parentNode : null;
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.children = [];
    this._textContent = String(value ?? "");
  }

  setAttribute(name, value) {
    const normalizedName = String(name);
    this.attributes.set(normalizedName, String(value));
    if (normalizedName === "id") {
      this.id = String(value);
    }
    if (normalizedName === "name") {
      this.name = String(value);
    }
    if (normalizedName === "class") {
      this.className = String(value);
    }
  }

  getAttribute(name) {
    const normalizedName = String(name);
    return this.attributes.has(normalizedName)
      ? this.attributes.get(normalizedName)
      : null;
  }

  removeAttribute(name) {
    this.attributes.delete(String(name));
    if (String(name) === "src") {
      this.src = "";
    }
  }

  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    this.children.push(child);
    child.parentNode = this;
    return child;
  }

  insertBefore(child, reference) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    const index = this.children.indexOf(reference);
    if (index === -1) {
      this.children.push(child);
    } else {
      this.children.splice(index, 0, child);
    }
    child.parentNode = this;
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) {
      this.children.splice(index, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove() {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type, listener) {
    if (typeof listener !== "function") return;
    const eventType = String(type);
    const entries = this.listeners.get(eventType) || [];
    entries.push(listener);
    this.listeners.set(eventType, entries);
  }

  removeEventListener(type, listener) {
    const eventType = String(type);
    const entries = this.listeners.get(eventType) || [];
    const nextEntries = entries.filter((entry) => entry !== listener);
    if (nextEntries.length === 0) {
      this.listeners.delete(eventType);
    } else {
      this.listeners.set(eventType, nextEntries);
    }
  }

  focus() {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode || null;
    }
    return false;
  }

  querySelectorAll(selector) {
    const matches = [];
    const visit = (node) => {
      node.children.forEach((child) => {
        if (matchesSimpleSelector(child, selector)) {
          matches.push(child);
        }
        visit(child);
      });
    };
    visit(this);
    return matches;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

class FakeDocument {
  constructor() {
    this.body = new FakeNode("body", this);
    this.documentElement = this.body;
    this.activeElement = this.body;
    this.title = "";
    this.listeners = new Map();
    this.defaultView = null;
  }

  addEventListener(type, listener) {
    if (typeof listener !== "function") return;
    const eventType = String(type);
    const entries = this.listeners.get(eventType) || [];
    entries.push(listener);
    this.listeners.set(eventType, entries);
  }

  removeEventListener(type, listener) {
    const eventType = String(type);
    const entries = this.listeners.get(eventType) || [];
    const nextEntries = entries.filter((entry) => entry !== listener);
    if (nextEntries.length === 0) {
      this.listeners.delete(eventType);
    } else {
      this.listeners.set(eventType, nextEntries);
    }
  }

  createElement(tagName) {
    return new FakeNode(tagName, this);
  }

  getElementById(id) {
    const targetId = String(id);
    const find = (node) => {
      if (node.id === targetId) return node;
      for (const child of node.children) {
        const found = find(child);
        if (found) return found;
      }
      return null;
    };
    return find(this.body);
  }

  querySelector(selector) {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector);
  }
}

const createMemoryStorage = (initial = {}) => {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    store,
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
  };
};

const jsonResponse = (json, status = 200) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: () => "application/json" },
  text: async () => JSON.stringify(json),
  json: async () => json,
});

const makePosts = (count, start = 1) =>
  Array.from({ length: count }, (_, index) => {
    const floor = start + index;
    const pid = String(69739280 + floor);
    return {
      pid,
      tid: "2282947",
      author: `用户${floor}`,
      authorid: String(547652 + floor),
      dateline: 1780892350 + floor,
      dbdateline: String(1780892350 + floor),
      position: String(floor),
      number: String(floor),
      status: "0",
      blocked: false,
      message:
        floor === 1
          ? '<p>首楼内容</p><script>alert("x")</script>'
          : `<p>第 ${floor} 楼内容</p>`,
    };
  });

const createThreadDocument = ({ closedText = "抱歉，当前主题已被关闭，无法访问" } = {}) => {
  const doc = new FakeDocument();
  const wp = doc.createElement("div");
  wp.id = "wp";
  const message = doc.createElement("div");
  message.className = "alert_error";
  message.textContent = closedText;
  wp.appendChild(message);
  doc.body.appendChild(wp);
  doc.title = "提示信息 - Stage1st";
  return { doc, wp };
};

const createNormalThreadDocument = () => {
  const doc = new FakeDocument();
  const wp = doc.createElement("div");
  wp.id = "wp";
  const postlist = doc.createElement("div");
  postlist.id = "postlist";
  const table = doc.createElement("table");
  table.id = "pid1001";
  table.className = "plhin";
  postlist.appendChild(table);
  wp.appendChild(postlist);
  doc.body.appendChild(wp);
  doc.title = "正常帖子";
  return { doc, wp, table };
};

const createLockedThreadDocument = () => {
  const doc = new FakeDocument();
  const wp = doc.createElement("div");
  wp.id = "wp";
  const postlist = doc.createElement("div");
  postlist.id = "postlist";
  const table = doc.createElement("table");
  table.id = "pid69739281";
  table.className = "plhin";
  const tbody = doc.createElement("tbody");
  const tr = doc.createElement("tr");
  const pls = doc.createElement("td");
  pls.className = "pls";
  const pi = doc.createElement("div");
  pi.className = "pi";
  const authi = doc.createElement("div");
  authi.className = "authi";
  const authorLink = doc.createElement("a");
  authorLink.className = "xw1";
  authorLink.textContent = "飞天猫";
  authorLink.setAttribute("href", "./space-uid-547652.html");
  authi.appendChild(authorLink);
  pi.appendChild(authi);
  pls.appendChild(pi);
  tr.appendChild(pls);

  const plc = doc.createElement("td");
  plc.className = "plc";
  const plcPi = doc.createElement("div");
  plcPi.className = "pi";
  const floorStrong = doc.createElement("strong");
  floorStrong.textContent = "楼主";
  plcPi.appendChild(floorStrong);
  const plcAuthi = doc.createElement("div");
  plcAuthi.className = "authi";
  plcPi.appendChild(plcAuthi);
  plc.appendChild(plcPi);
  const content = doc.createElement("td");
  content.className = "t_f locked";
  content.id = "postmessage_69739281";
  content.textContent = "提示: 作者被禁止或删除 内容自动屏蔽";
  plc.appendChild(content);
  tr.appendChild(plc);
  tbody.appendChild(tr);
  table.appendChild(tbody);
  postlist.appendChild(table);
  wp.appendChild(postlist);
  doc.body.appendChild(wp);
  doc.title = "正常帖子";
  return { doc, table, content };
};

const createThreadLocation = (page = 1) => ({
  href: `https://stage1st.com/2b/forum.php?mod=viewthread&tid=2282947&page=${page}`,
  search: `?mod=viewthread&tid=2282947&page=${page}`,
});

const createFakeFetch = ({
  posts = makePosts(40),
  replies = "108",
  appPage = null,
  appPageError = null,
  mobileV4 = null,
  mobileV1 = null,
  loginResponse = null,
} = {}) => {
  const calls = [];
  let mobileV4Error = null;
  let mobileV1Error = null;
  const defaultMobile = (version, pageNo) => ({
    Version: String(version),
    Charset: "UTF-8",
    Variables: {
      thread: {
        tid: "2282947",
        subject: "API 回退测试主题",
        replies: String(replies),
        closed: "0",
        status: "32",
      },
      fid: "157",
      ppp: "40",
      postlist:
        pageNo === 1
          ? posts
          : makePosts(40, (pageNo - 1) * 40 + 1).map((post) => ({
              ...post,
              message: `<p>第 ${post.position} 楼内容</p>`,
            })),
    },
  });
  const fetchImpl = async (url, options = {}) => {
    const method = String(options.method || "GET").toUpperCase();
    const body = String(options.body || "");
    calls.push({ url: String(url), method, body, headers: options.headers || {} });

    if (String(url).includes("/2b/api/app/thread?") && !String(url).includes("/thread/page")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          tid: 2282947,
          fid: 157,
          subject: "API 回退测试主题",
          author: "飞天猫",
          authorid: 547652,
          dateline: 1780892350,
          lastpost: 1781453407,
          views: 9264,
          replies: String(replies),
          fname: "归墟",
        },
      });
    }
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      if (appPageError) {
        return jsonResponse(appPageError);
      }
      if (appPage) {
        return jsonResponse(appPage);
      }
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          webpageurl: "https://stage1st.com/2b/forum.php?mod=viewthread&tid=2282947",
          totalCount: Number(replies),
          pageNo: 1,
          pageSize: 40,
          list: posts.map((post) => ({
            ...post,
            dateline: Number(post.dbdateline),
          })),
        },
      });
    }
    if (String(url).includes("/2b/api/app/user/login")) {
      if (loginResponse) {
        return jsonResponse(loginResponse);
      }
      return jsonResponse({
        success: false,
        message: "账号或密码错误",
        code: 503,
      });
    }
    if (String(url).includes("/2b/api/mobile/index.php")) {
      const parsed = new URL(String(url), "https://stage1st.com");
      const version = parsed.searchParams.get("version");
      const pageNo = Number(parsed.searchParams.get("page") || "1");
      if (version === "4") {
        if (mobileV4) return jsonResponse(mobileV4);
        if (mobileV4Error) throw new Error(mobileV4Error);
        return jsonResponse(defaultMobile(4, pageNo));
      }
      if (version === "1") {
        if (mobileV1) return jsonResponse(mobileV1);
        if (mobileV1Error) throw new Error(mobileV1Error);
        return jsonResponse(defaultMobile(1, pageNo));
      }
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  };
  fetchImpl.setMobileV4Error = (message) => {
    mobileV4Error = message;
  };
  fetchImpl.setMobileV1Error = (message) => {
    mobileV1Error = message;
  };
  fetchImpl.calls = calls;
  return fetchImpl;
};

const createSafeSanitizer = () => {
  const calls = [];
  const fn = (html, tags, attrs) => {
    calls.push({ html, tags, attrs });
    return String(html ?? "").replace(/<script[\s\S]*?<\/script>/gi, "");
  };
  fn.calls = calls;
  return fn;
};

const selectQuestionOption = (ui, value) => {
  if (ui.questionIdMenu.style.display === "none") {
    const controlListeners = ui.questionIdControl.listeners.get("click") || [];
    assert.ok(controlListeners.length > 0, "安全提问触发器缺少点击监听");
    controlListeners[0]();
  }
  const option = ui.questionIdOptions.find(
    (candidate) => candidate.getAttribute("data-value") === String(value)
  );
  assert.ok(option, `未找到安全提问选项 ${value}`);
  const listeners = option.listeners.get("click") || [];
  assert.ok(listeners.length > 0, `安全提问选项 ${value} 缺少点击监听`);
  listeners[0]();
};

const createFakeView = (innerWidth, innerHeight) => {
  const listeners = new Map();
  return {
    innerWidth,
    innerHeight,
    listeners,
    addEventListener(type, listener) {
      if (typeof listener !== "function") return;
      const entries = listeners.get(String(type)) || [];
      entries.push(listener);
      listeners.set(String(type), entries);
    },
    removeEventListener(type, listener) {
      const eventType = String(type);
      const entries = listeners.get(eventType) || [];
      const nextEntries = entries.filter((entry) => entry !== listener);
      if (nextEntries.length === 0) listeners.delete(eventType);
      else listeners.set(eventType, nextEntries);
    },
  };
};

const run = async () => {
  const { sandbox, hooks } = createHarness({
    href: "https://stage1st.com/2b/forum.php?mod=viewthread&tid=2282947",
    search: "?mod=viewthread&tid=2282947",
    hookErrorMessage: "未能从 S1Plus.js 暴露 API 进帖测试钩子。",
  });
  const {
    s1pThreadApiFallback,
    createThreadApiFallbackModule,
    parseS1pThreadApiLocation,
    shouldS1pUseThreadApiFallback,
    readS1pThreadApiSid,
    saveS1pThreadApiSid,
    computeS1pThreadApiTotalPages,
    fetchS1pThreadApiPage,
    resolveS1pSafeImageSrc,
    threadApiFallbackInternals,
    S1P_THREAD_API_SID_KEY,
    S1P_THREAD_API_LEGACY_SID_KEY,
    applyInterfaceCustomizations,
    defaultSettings,
    buildNormalizedSettings,
    s1pSettingsSemantics,
  } = hooks;

  assert.equal(typeof s1pThreadApiFallback.ensureFallback, "function");
  assert.equal(typeof createThreadApiFallbackModule, "function");
  assert.equal(typeof threadApiFallbackInternals.normalizeThreadApiPosts, "function");
  assert.equal(S1P_THREAD_API_SID_KEY, "s1p_app_sid");
  assert.equal(S1P_THREAD_API_LEGACY_SID_KEY, "app_sid");
  assert.equal(defaultSettings.restoreBlockedContent, true);
  assert.equal(buildNormalizedSettings({}).settings.restoreBlockedContent, true);
  assert.equal(
    buildNormalizedSettings({ restoreBlockedContent: false }).settings
      .restoreBlockedContent,
    false
  );
  assert.ok(
    s1pSettingsSemantics
      .resolveChangedPaths(["restoreBlockedContent"])
      .runtimeIntents.includes("restore_blocked_content")
  );

  // Location parsing and page math.
  const parsedQuery = parseS1pThreadApiLocation(createThreadLocation(2));
  assert.equal(parsedQuery.tid, "2282947");
  assert.equal(parsedQuery.page, 2);
  assert.equal(parsedQuery.isThreadUrl, true);
  const parsedRewrite = parseS1pThreadApiLocation({
    href: "https://stage1st.com/2b/thread-2282947-3-1.html",
    search: "",
  });
  assert.equal(parsedRewrite.tid, "2282947");
  assert.equal(parsedRewrite.page, 3);
  assert.equal(parsedRewrite.isThreadUrl, true);
  assert.equal(parseS1pThreadApiLocation({ href: "https://stage1st.com/2b/forum-157-1.html", search: "" }).tid, "");
  assert.equal(computeS1pThreadApiTotalPages(108), 3);
  assert.equal(computeS1pThreadApiTotalPages(39), 1);
  assert.equal(computeS1pThreadApiTotalPages(40), 2);
  assert.equal(computeS1pThreadApiTotalPages(108, 20), 6);

  // Normal thread DOM must not trigger fallback; closed/error page should.
  const normal = createNormalThreadDocument();
  assert.equal(
    shouldS1pUseThreadApiFallback({
      doc: normal.doc,
      locationLike: createThreadLocation(1),
    }),
    false
  );
  const closed = createThreadDocument();
  assert.equal(
    shouldS1pUseThreadApiFallback({
      doc: closed.doc,
      locationLike: createThreadLocation(1),
    }),
    true
  );
  const challenge = createThreadDocument({ closedText: "Alibaba Cloud ESA verify that you are a real person" });
  assert.equal(
    shouldS1pUseThreadApiFallback({
      doc: challenge.doc,
      locationLike: createThreadLocation(1),
    }),
    false
  );

  // Sid reading/writing keeps S1Plus prefix and reuses legacy app_sid.
  const legacyStorage = createMemoryStorage({ app_sid: "legacy-sid" });
  assert.equal(readS1pThreadApiSid(legacyStorage), "legacy-sid");
  saveS1pThreadApiSid(legacyStorage, "new-sid");
  assert.equal(legacyStorage.store.get("s1p_app_sid"), "new-sid");
  assert.equal(legacyStorage.store.get("app_sid"), "legacy-sid");
  assert.equal(readS1pThreadApiSid(legacyStorage), "new-sid");

  // Settings disabled -> skip without fetching or changing page.
  const disabledStorage = createMemoryStorage();
  const disabledFetch = createFakeFetch();
  const disabledResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: false },
    doc: closed.doc,
    locationLike: createThreadLocation(1),
    storage: disabledStorage,
    fetchImpl: disabledFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(disabledResult.status, "skipped");
  assert.equal(disabledFetch.calls.length, 0);
  assert.match(closed.doc.getElementById("wp").textContent, /当前主题已被关闭/);

  // Dedicated "还原屏蔽内容" switch off -> skip both API paths.
  s1pThreadApiFallback.resetState();
  const restoreDisabledDoc = createThreadDocument();
  const restoreDisabledFetch = createFakeFetch();
  const restoreDisabledResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: restoreDisabledDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: restoreDisabledFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(restoreDisabledResult.status, "skipped");
  assert.equal(restoreDisabledFetch.calls.length, 0);
  assert.match(
    restoreDisabledDoc.doc.getElementById("wp").textContent,
    /当前主题已被关闭/
  );

  // Normal page -> skip without fetching.
  const normalFetch = createFakeFetch();
  const normalResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: normal.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: normalFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(normalResult.status, "skipped");
  assert.equal(normalFetch.calls.length, 0);

  // Whole-page fallback must keep #ct (the S1Plus observer target) connected.
  s1pThreadApiFallback.resetState();
  const ctDoc = new FakeDocument();
  const ctWp = ctDoc.createElement("div");
  ctWp.id = "wp";
  const ct = ctDoc.createElement("div");
  ct.id = "ct";
  const oldCtNotice = ctDoc.createElement("div");
  oldCtNotice.textContent = "抱歉，当前主题已被关闭，无法访问";
  ct.appendChild(oldCtNotice);
  ctWp.appendChild(ct);
  ctDoc.body.appendChild(ctWp);
  const ctFetch = createFakeFetch();
  const ctResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: ctDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: ctFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(ctResult.status, "rendered");
  assert.equal(ctDoc.getElementById("ct"), ct, "#ct 观察器目标必须保持连接。");
  assert.ok(ct.querySelector("#postlist"), "帖子必须渲染在保留的 #ct 内。");

  // No sid -> mobile v4 succeeds, renders Discuz-like DOM, 40 posts, and shows login hint.
  s1pThreadApiFallback.resetState();
  const mobileDoc = createThreadDocument();
  const mobileStorage = createMemoryStorage();
  const mobileFetch = createFakeFetch();
  const sanitizer = createSafeSanitizer();
  const mobileResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: mobileDoc.doc,
    locationLike: createThreadLocation(1),
    storage: mobileStorage,
    fetchImpl: mobileFetch,
    sanitizeHtml: sanitizer,
  });
  assert.equal(mobileResult.status, "rendered");
  assert.equal(mobileResult.source, "mobile-v4");
  assert.equal(mobileResult.postCount, 40);
  assert.equal(mobileResult.totalPages, 3);
  assert.equal(sanitizer.calls.length, 40);
  assert.ok(sanitizer.calls[0].tags.includes("p"));
  assert.ok(sanitizer.calls[0].attrs.img.includes("src"));
  assert.equal(mobileFetch.calls[0].url, "/2b/api/app/thread?tid=2282947");
  assert.equal(
    mobileFetch.calls.filter((call) => call.url.includes("/thread/page")).length,
    0,
    "无 sid 时不应请求必然 503 的 thread/page。"
  );
  const mobileV4Call = mobileFetch.calls.find((call) =>
    call.url.includes("version=4")
  );
  assert.ok(mobileV4Call);
  assert.ok(mobileV4Call.url.includes("ppp=40"));
  assert.ok(mobileV4Call.url.includes("page=1"));
  const postlist = mobileDoc.doc.getElementById("postlist");
  assert.ok(postlist, "应创建 #postlist。");
  assert.equal(postlist.children.length, 40);
  const firstPostTable = postlist.children[0].children[0];
  assert.equal(firstPostTable.tagName, "TABLE");
  assert.equal(firstPostTable.id, "pid69739281");
  assert.equal(firstPostTable.className, "plhin");
  const firstPostCell = mobileDoc.doc.getElementById("postmessage_69739281");
  assert.ok(firstPostCell);
  assert.equal(/<script/i.test(firstPostCell.innerHTML), false, "渲染前必须经过 sanitizeHtml。");
  assert.match(firstPostCell.innerHTML, /首楼内容/);
  const notice = mobileDoc.doc.getElementById("s1p-thread-api-notice");
  assert.ok(notice);
  assert.match(notice.textContent, /未检测到 App 登录态/);
  assert.ok(notice.querySelector(".s1p-thread-api-login-btn"));
  assert.match(notice.textContent, /App 登录/);
  assert.equal(mobileDoc.doc.getElementById("postnum69739281").textContent, "1");
  assert.equal(
    mobileDoc.doc.getElementById("postnum69739281").getAttribute("href"),
    "./forum.php?mod=redirect&goto=findpost&ptid=2282947&pid=69739281"
  );
  assert.ok(
    mobileDoc.doc
      .getElementById("s1p-thread-api-notice")
      .parentNode.parentNode.querySelector(".s1p-thread-api-pager")
  );

  // Second call without force is deduped/skipped.
  const beforeSecondCall = mobileFetch.calls.length;
  const secondResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: mobileDoc.doc,
    locationLike: createThreadLocation(1),
    storage: mobileStorage,
    fetchImpl: mobileFetch,
    sanitizeHtml: sanitizer,
  });
  assert.equal(secondResult.status, "skipped");
  assert.equal(mobileFetch.calls.length, beforeSecondCall);

  // Sid provided -> App API thread/page is primary and renders without mobile fallback.
  s1pThreadApiFallback.resetState();
  const appDoc = createThreadDocument();
  const appStorage = createMemoryStorage({ app_sid: "legacy-sid" });
  const appFetch = createFakeFetch({
    appPage: {
      success: true,
      message: "",
      code: 200,
      data: {
        webpageurl: "https://stage1st.com/2b/forum.php?mod=viewthread&tid=2282947",
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: makePosts(40).map((post) => ({
          ...post,
          dateline: Number(post.dbdateline),
          blocked: false,
        })),
      },
    },
  });
  const appResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: appDoc.doc,
    locationLike: createThreadLocation(1),
    storage: appStorage,
    fetchImpl: appFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(appResult.status, "rendered");
  assert.equal(appResult.source, "app");
  assert.equal(appResult.postCount, 40);
  const appPageCall = appFetch.calls.find((call) =>
    call.url.endsWith("/2b/api/app/thread/page")
  );
  assert.ok(appPageCall);
  assert.equal(appPageCall.method, "POST");
  assert.ok(appPageCall.body.includes("tid=2282947"));
  assert.ok(appPageCall.body.includes("pageNo=1"));
  assert.ok(appPageCall.body.includes("sid=legacy-sid"));
  assert.equal(
    appFetch.calls.filter((call) => call.url.includes("/api/mobile/")).length,
    0
  );
  assert.match(
    appDoc.doc.getElementById("s1p-thread-api-notice").textContent,
    /已通过 App API 加载/
  );
  assert.equal(appDoc.doc.getElementById("s1p-thread-api-notice").querySelector(".s1p-thread-api-login-btn"), null);

  // App failure + mobile failure -> original page preserved and notice appended.
  s1pThreadApiFallback.resetState();
  const failureDoc = createThreadDocument({ closedText: "原始页面内容必须保留" });
  const failureStorage = createMemoryStorage({ app_sid: "expired-sid" });
  const failureFetch = createFakeFetch({
    appPageError: { success: false, code: 503, message: "请先登录..." },
  });
  failureFetch.setMobileV4Error("mobile v4 down");
  failureFetch.setMobileV1Error("mobile v1 down");
  const failureResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: failureDoc.doc,
    locationLike: createThreadLocation(1),
    storage: failureStorage,
    fetchImpl: failureFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(failureResult.status, "failed");
  const wpAfterFailure = failureDoc.doc.getElementById("wp");
  assert.match(wpAfterFailure.textContent, /原始页面内容必须保留/);
  const failureNotice = failureDoc.doc.getElementById("s1p-thread-api-notice");
  assert.ok(failureNotice);
  assert.match(failureNotice.textContent, /App 登录已过期/);
  assert.match(failureNotice.textContent, /重新登录/);
  const failureLoginBtn = failureNotice.querySelector(".s1p-thread-api-login-btn");
  assert.ok(failureLoginBtn);
  assert.equal(failureLoginBtn.textContent, "重新登录");
  assert.equal(failureStorage.store.has("app_sid"), false);
  assert.equal(failureStorage.store.has("s1p_app_sid"), false);
  assert.ok(failureFetch.calls.some((call) => call.url.includes("version=4")));
  assert.ok(failureFetch.calls.some((call) => call.url.includes("version=1")));

  // Transient whole-page failure is retried on a later apply, and success clears the stale failure notice.
  const failureCallCount = failureFetch.calls.length;
  const repeatedFailure = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: failureDoc.doc,
    locationLike: createThreadLocation(1),
    storage: failureStorage,
    fetchImpl: failureFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(repeatedFailure.status, "failed");
  assert.ok(failureFetch.calls.length > failureCallCount);
  failureFetch.setMobileV4Error(null);
  const retrySuccessResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: failureDoc.doc,
    locationLike: createThreadLocation(1),
    storage: failureStorage,
    fetchImpl: failureFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(retrySuccessResult.status, "rendered");
  assert.equal(
    /读取帖子失败|App 登录已过期/.test(
      failureDoc.doc.getElementById("s1p-thread-api-notice")?.textContent || ""
    ),
    false,
    "成功后不得残留旧失败提示。"
  );

  // Expired App sid + mobile fallback succeeds: clears sid and offers re-login.
  s1pThreadApiFallback.resetState();
  const expiredMobileDoc = createThreadDocument();
  const expiredMobileStorage = createMemoryStorage({ app_sid: "expired-mobile" });
  const expiredMobileFetch = createFakeFetch({
    appPageError: { success: false, code: 503, message: "请先登录..." },
  });
  const expiredMobileResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: expiredMobileDoc.doc,
    locationLike: createThreadLocation(1),
    storage: expiredMobileStorage,
    fetchImpl: expiredMobileFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(expiredMobileResult.status, "rendered");
  assert.equal(expiredMobileResult.source, "mobile-v4");
  assert.equal(expiredMobileStorage.store.has("app_sid"), false);
  assert.equal(expiredMobileStorage.store.has("s1p_app_sid"), false);
  const expiredMobileNotice = expiredMobileDoc.doc.getElementById("s1p-thread-api-notice");
  assert.match(expiredMobileNotice.textContent, /App 登录已过期/);
  assert.match(expiredMobileNotice.textContent, /重新登录/);
  const expiredMobileLoginBtn = expiredMobileNotice.querySelector(
    ".s1p-thread-api-login-btn"
  );
  assert.ok(expiredMobileLoginBtn);
  assert.equal(expiredMobileLoginBtn.textContent, "重新登录");

  // Pagination: page 2 fetches pageNo=2 / page=2 and renders pager for 3 pages.
  s1pThreadApiFallback.resetState();
  const page2Doc = createThreadDocument();
  const page2Fetch = createFakeFetch({ replies: "108" });
  const page2Result = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: page2Doc.doc,
    locationLike: createThreadLocation(2),
    storage: createMemoryStorage(),
    fetchImpl: page2Fetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(page2Result.status, "rendered");
  assert.equal(page2Result.pageNo, 2);
  assert.equal(page2Result.totalPages, 3);
  assert.equal(page2Result.postCount, 40);
  const page2MobileCall = page2Fetch.calls.find((call) =>
    call.url.includes("version=4")
  );
  assert.ok(page2MobileCall.url.includes("page=2"));
  const pager = page2Doc.doc
    .getElementById("s1p-thread-api-notice")
    .parentNode.querySelector(".s1p-thread-api-pager");
  assert.ok(pager);
  const pagerLinks = pager.querySelectorAll("a");
  assert.equal(pagerLinks.length, 3);
  assert.equal(pagerLinks[0].getAttribute("href"), "./forum.php?mod=viewthread&tid=2282947&page=1");
  assert.equal(pagerLinks[1].getAttribute("href"), "./forum.php?mod=viewthread&tid=2282947&page=2");
  assert.equal(pagerLinks[1].getAttribute("aria-current"), "page");
  assert.equal(pagerLinks[2].getAttribute("href"), "./forum.php?mod=viewthread&tid=2282947&page=3");

  // Login modal/flow: only stores sid, never password; failure shows message.
  let capturedModal = null;
  let capturedButtons = null;
  let messageShown = [];
  const loginDoc = new FakeDocument();
  const loginStorage = createMemoryStorage();
  const loginFetch = createFakeFetch({
    loginResponse: {
      success: true,
      message: "",
      code: 200,
      data: { uid: 12345, sid: "fresh-sid" },
    },
  });
  const loginModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: (title, body, buttons, options) => {
      const modal = loginDoc.createElement("div");
      modal.className = "s1p-confirm-modal";
      if (options?.modalClassName) {
        modal.classList.add(options.modalClassName);
      }
      const content = loginDoc.createElement("div");
      content.className = "s1p-dialog-content";
      const modalBody = loginDoc.createElement("div");
      modalBody.className = "s1p-confirm-body";
      content.appendChild(modalBody);
      modal.appendChild(content);
      loginDoc.body.appendChild(modal);
      capturedModal = { title, body, options, modal };
      capturedButtons = buttons;
      return modal;
    },
    showMessage: (message, success) => {
      messageShown.push({ message, success });
    },
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => loginDoc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => loginStorage,
    getFetch: () => loginFetch,
  });
  const loginUi = loginModule.openLoginModal();
  assert.ok(loginUi.modal);
  assert.ok(loginUi.usernameInput);
  assert.ok(loginUi.passwordInput);
  assert.equal(loginUi.usernameInput.type, "text");
  assert.equal(loginUi.passwordInput.type, "password");
  assert.ok(loginUi.questionIdControl);
  assert.ok(loginUi.questionIdMenu);
  assert.ok(loginUi.answerInput);
  assert.equal(capturedModal.options.modalClassName, "s1p-app-login-modal");
  assert.ok(loginUi.modal.classList.contains("s1p-app-login-modal"));
  assert.equal(loginUi.questionIdMenu.parentNode, loginUi.modal);
  assert.equal(loginUi.questionIdMenu.id, "s1p-app-login-question-menu");
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-controls"),
    "s1p-app-login-question-menu"
  );
  assert.equal(loginUi.getQuestionId(), "0");
  assert.equal(loginUi.questionIdOptions.length, 8);
  assert.deepEqual(
    Array.from(loginUi.questionIdOptions, (option) =>
      option.getAttribute("data-value")
    ),
    ["0", "1", "2", "3", "4", "5", "6", "7"]
  );
  assert.equal(
    loginUi.questionIdOptions[0].textContent,
    "安全提问（未设置请忽略）"
  );
  assert.equal(loginUi.questionIdOptions[1].textContent, "母亲的名字");
  assert.equal(
    loginUi.questionIdOptions[7].textContent,
    "驾驶执照最后四位数字"
  );
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-label"),
    "安全提问，未设置"
  );
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-expanded"),
    "false"
  );
  assert.equal(loginUi.questionIdMenu.style.display, "none");
  assert.equal(
    loginUi.questionIdOptions[0].getAttribute("aria-selected"),
    "true"
  );
  assert.ok(
    loginUi.questionIdOptions[0].classList.contains("is-selected")
  );

  loginDoc.defaultView = createFakeView(800, 320);
  loginUi.questionIdControl.getBoundingClientRect = () => ({
    left: 100,
    top: 200,
    right: 500,
    bottom: 240,
    width: 400,
    height: 40,
  });
  loginUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(loginUi.questionIdMenu.style.display, "");
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-expanded"),
    "true"
  );
  assert.ok(
    loginUi.modal.classList.contains("s1p-app-login-question-open")
  );
  assert.equal(loginUi.questionIdMenu.style.left, "100px");
  assert.equal(loginUi.questionIdMenu.style.width, "400px");
  assert.equal(loginUi.questionIdMenu.style.maxHeight, "182px");
  assert.equal(loginUi.questionIdMenu.style.top, "auto");
  assert.equal(loginUi.questionIdMenu.style.bottom, "126px");
  assert.equal(loginDoc.listeners.get("mousedown").length, 1);
  assert.equal(loginDoc.defaultView.listeners.get("resize").length, 1);
  const loginModalBody = loginUi.modal.querySelector(".s1p-confirm-body");
  assert.equal(loginModalBody.listeners.get("scroll").length, 1);
  loginDoc.listeners.get("mousedown")[0]({
    target: loginUi.questionIdControl,
  });
  assert.equal(loginUi.questionIdMenu.style.display, "");
  loginDoc.listeners.get("mousedown")[0]({ target: loginUi.modal });
  assert.equal(loginUi.questionIdMenu.style.display, "none");
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-expanded"),
    "false"
  );
  assert.equal(
    loginUi.modal.classList.contains("s1p-app-login-question-open"),
    false
  );
  assert.equal(loginDoc.listeners.has("mousedown"), false);
  assert.equal(loginDoc.defaultView.listeners.has("resize"), false);
  assert.equal(loginModalBody.listeners.has("scroll"), false);
  assert.equal(loginDoc.listeners.get("click").length, 1);
  const suppressedClickEvent = {
    target: loginUi.modal,
    stopped: false,
    prevented: false,
    stopPropagation() {
      this.stopped = true;
    },
    preventDefault() {
      this.prevented = true;
    },
  };
  loginDoc.listeners.get("click")[0](suppressedClickEvent);
  assert.equal(suppressedClickEvent.stopped, true);
  assert.equal(suppressedClickEvent.prevented, true);
  assert.equal(loginDoc.listeners.has("click"), false);

  loginDoc.defaultView = createFakeView(800, 700);
  loginUi.questionIdControl.getBoundingClientRect = () => ({
    left: 100,
    top: 100,
    right: 500,
    bottom: 140,
    width: 400,
    height: 40,
  });
  loginUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(loginUi.questionIdMenu.style.display, "");
  assert.equal(loginUi.questionIdMenu.style.top, "146px");
  assert.equal(loginUi.questionIdMenu.style.bottom, "auto");
  assert.equal(loginUi.questionIdMenu.style.maxHeight, "300px");
  loginUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(loginUi.questionIdMenu.style.display, "none");

  const loginQuestionField = loginUi.modal.querySelector(
    ".s1p-app-login-question"
  );
  assert.ok(loginQuestionField);
  loginQuestionField.listeners.get("keydown")[0]({
    key: "ArrowDown",
    preventDefault() {},
  });
  assert.equal(loginUi.questionIdMenu.style.display, "");
  assert.equal(loginDoc.activeElement, loginUi.questionIdOptions[0]);
  const escapeEvent = {
    key: "Escape",
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
  };
  loginUi.questionIdMenu.listeners.get("keydown")[0](escapeEvent);
  assert.equal(escapeEvent.prevented, true);
  assert.equal(escapeEvent.stopped, true);
  assert.equal(loginUi.questionIdMenu.style.display, "none");
  assert.equal(loginDoc.activeElement, loginUi.questionIdControl);

  loginUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(loginUi.questionIdMenu.style.display, "");
  loginQuestionField.listeners.get("focusout")[0]({
    relatedTarget: loginUi.modal,
  });
  assert.equal(loginUi.questionIdMenu.style.display, "none");

  assert.equal(loginUi.answerInput.style.display, "none");
  loginUi.usernameInput.value = "alice";
  loginUi.passwordInput.value = "secret-password";
  loginUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(loginUi.questionIdMenu.style.display, "");
  const loginActionButton = capturedButtons.find((button) => button.text === "登录");
  assert.ok(loginActionButton);
  const loginShouldClose = await loginActionButton.action();
  assert.equal(loginShouldClose, true);
  const loginResult = await loginUi.getSubmitPromise();
  assert.equal(loginResult.ok, true);
  assert.equal(loginStorage.store.get("s1p_app_sid"), "fresh-sid");
  assert.equal(loginStorage.store.get("app_sid"), undefined);
  assert.equal(loginUi.passwordInput.value, "");
  assert.equal(loginUi.questionIdMenu.style.display, "none");
  assert.equal(
    loginUi.questionIdControl.getAttribute("aria-expanded"),
    "false"
  );
  assert.equal(
    loginUi.modal.classList.contains("s1p-app-login-question-open"),
    false
  );
  assert.equal(
    Array.from(loginStorage.store.values()).some((value) =>
      String(value).includes("secret-password")
    ),
    false,
    "不得将密码持久化。"
  );
  const loginCalls = loginFetch.calls.filter((call) =>
    call.url.endsWith("/2b/api/app/user/login")
  );
  assert.equal(loginCalls.length, 1);
  const firstLoginBody = new URLSearchParams(loginCalls[0].body);
  assert.equal(firstLoginBody.get("username"), "alice");
  assert.equal(firstLoginBody.has("questionid"), false);
  assert.equal(firstLoginBody.has("answer"), false);
  assert.ok(messageShown.some((entry) => entry.success === true));
  assert.ok(
    loginFetch.calls.some((call) =>
      call.url.includes("/2b/api/app/thread?tid=2282947")
    )
  );
  assert.ok(
    loginFetch.calls.some((call) =>
      call.url.endsWith("/2b/api/app/thread/page")
    )
  );
  assert.ok(loginDoc.querySelector(".s1p-thread-api-container"));

  // Security question login sends questionid + answer; empty answer blocks request.
  const securityDoc = new FakeDocument();
  const securityStorage = createMemoryStorage();
  const securityFetch = createFakeFetch({
    loginResponse: {
      success: true,
      message: "",
      code: 200,
      data: { uid: 23456, sid: "security-sid" },
    },
  });
  let securityButtons = null;
  const securityMessages = [];
  const securityModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: (title, body, buttons) => {
      const modal = securityDoc.createElement("div");
      modal.className = "s1p-confirm-modal";
      const content = securityDoc.createElement("div");
      content.className = "s1p-dialog-content";
      const modalBody = securityDoc.createElement("div");
      modalBody.className = "s1p-confirm-body";
      content.appendChild(modalBody);
      modal.appendChild(content);
      securityDoc.body.appendChild(modal);
      securityButtons = buttons;
      return modal;
    },
    showMessage: (message, success) => {
      securityMessages.push({ message, success });
    },
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => securityDoc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => securityStorage,
    getFetch: () => securityFetch,
  });
  const securityUi = securityModule.openLoginModal();
  securityUi.usernameInput.value = "dave";
  securityUi.passwordInput.value = "question-pass";
  selectQuestionOption(securityUi, "1");
  assert.equal(securityUi.getQuestionId(), "1");
  assert.equal(securityDoc.activeElement, securityUi.questionIdControl);
  assert.equal(securityUi.answerInput.style.display, "");
  assert.equal(
    securityUi.questionIdControl.getAttribute("aria-label"),
    "安全提问：母亲的名字"
  );
  assert.equal(
    securityUi.questionIdControl.querySelector(
      ".s1p-app-login-select-label"
    ).textContent,
    "母亲的名字"
  );
  assert.equal(securityUi.questionIdMenu.style.display, "none");
  assert.equal(
    securityUi.modal.classList.contains("s1p-app-login-question-open"),
    false
  );
  assert.equal(
    securityUi.questionIdOptions[1].getAttribute("aria-selected"),
    "true"
  );
  assert.equal(
    securityUi.questionIdOptions[0].getAttribute("aria-selected"),
    "false"
  );
  assert.equal(
    securityUi.questionIdControl.getAttribute("aria-expanded"),
    "false"
  );
  const securityLoginButton = securityButtons.find(
    (button) => button.text === "登录"
  );
  const missingAnswerResult = await securityLoginButton.action();
  assert.equal(missingAnswerResult, false);
  assert.equal(
    securityFetch.calls.filter((call) =>
      call.url.endsWith("/2b/api/app/user/login")
    ).length,
    0
  );
  assert.ok(
    securityMessages.some(
      (entry) => entry.success === false && entry.message.includes("安全提问答案")
    )
  );
  securityUi.answerInput.value = "   ";
  const whitespaceAnswerResult = await securityLoginButton.action();
  assert.equal(whitespaceAnswerResult, false);
  assert.equal(
    securityFetch.calls.filter((call) =>
      call.url.endsWith("/2b/api/app/user/login")
    ).length,
    0
  );
  securityUi.answerInput.value = "mother-name";
  const securityOkResult = await securityLoginButton.action();
  assert.equal(securityOkResult, true);
  const securityLoginCall = securityFetch.calls.find((call) =>
    call.url.endsWith("/2b/api/app/user/login")
  );
  assert.ok(securityLoginCall);
  const securityLoginBody = new URLSearchParams(securityLoginCall.body);
  assert.equal(securityLoginBody.get("questionid"), "1");
  assert.equal(securityLoginBody.get("answer"), "mother-name");
  assert.equal(securityUi.answerInput.value, "");
  assert.equal(securityStorage.store.get("s1p_app_sid"), "security-sid");
  assert.equal(
    Array.from(securityStorage.store.values()).some((value) =>
      String(value).includes("mother-name")
    ),
    false,
    "不得将安全提问答案持久化。"
  );

  // Switching back to no question hides the answer and omits both fields.
  const switchBackUi = securityModule.openLoginModal();
  switchBackUi.usernameInput.value = "erin";
  switchBackUi.passwordInput.value = "switch-pass";
  selectQuestionOption(switchBackUi, "1");
  switchBackUi.answerInput.value = "stale-answer";
  selectQuestionOption(switchBackUi, "0");
  assert.equal(switchBackUi.getQuestionId(), "0");
  assert.equal(switchBackUi.answerInput.style.display, "none");
  assert.equal(
    switchBackUi.questionIdControl.getAttribute("aria-label"),
    "安全提问，未设置"
  );
  assert.equal(
    switchBackUi.questionIdControl.querySelector(
      ".s1p-app-login-select-label"
    ).textContent,
    "安全提问（未设置请忽略）"
  );
  const switchBackButton = securityButtons.find(
    (button) => button.text === "登录"
  );
  assert.ok(switchBackButton);
  assert.equal(await switchBackButton.action(), true);
  const switchBackLoginCall = securityFetch.calls
    .filter((call) => call.url.endsWith("/2b/api/app/user/login"))
    .slice(-1)[0];
  assert.ok(switchBackLoginCall);
  const switchBackLoginBody = new URLSearchParams(switchBackLoginCall.body);
  assert.equal(switchBackLoginBody.get("username"), "erin");
  assert.equal(switchBackLoginBody.has("questionid"), false);
  assert.equal(switchBackLoginBody.has("answer"), false);
  assert.equal(switchBackUi.answerInput.value, "");

  // Failed login returns false so modal stays open with entered credentials preserved.
  let loginFailButtons = null;
  const loginFailMessages = [];
  const loginFailStorage = createMemoryStorage();
  const loginFailFetch = createFakeFetch({
    loginResponse: { success: false, message: "账号或密码错误", code: 503 },
  });
  const loginFailModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: (title, body, buttons, options) => {
      const modal = loginDoc.createElement("div");
      const bodyEl = loginDoc.createElement("div");
      bodyEl.className = "s1p-confirm-body";
      modal.appendChild(bodyEl);
      loginFailButtons = buttons;
      return modal;
    },
    showMessage: (message, success) => {
      loginFailMessages.push({ message, success });
    },
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => loginDoc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => loginFailStorage,
    getFetch: () => loginFailFetch,
  });
  const loginFailUi = loginFailModule.openLoginModal();
  loginFailUi.usernameInput.value = "bob";
  loginFailUi.passwordInput.value = "wrong-password";
  selectQuestionOption(loginFailUi, "1");
  loginFailUi.answerInput.value = "wrong-answer";
  const loginFailButton = loginFailButtons.find((button) => button.text === "登录");
  const loginFailShouldClose = await loginFailButton.action();
  assert.equal(loginFailShouldClose, false);
  const loginFailSubmitResult = await loginFailUi.getSubmitPromise();
  assert.equal(loginFailSubmitResult.ok, false);
  assert.equal(loginFailUi.usernameInput.value, "bob");
  assert.equal(loginFailUi.passwordInput.value, "wrong-password");
  assert.equal(loginFailUi.getQuestionId(), "1");
  assert.equal(loginFailUi.answerInput.value, "wrong-answer");
  assert.equal(loginFailStorage.store.get("s1p_app_sid"), undefined);
  assert.ok(
    loginFailMessages.some(
      (entry) =>
        entry.success === false && entry.message === "账号或密码错误"
    )
  );

  // Cancelling pending login ignores late success and does not save sid.
  let cancelOptions = null;
  let cancelButtons = null;
  let resolveCancelLogin = null;
  const cancelStorage = createMemoryStorage();
  const cancelFetch = async (url) => {
    if (String(url).endsWith("/2b/api/app/user/login")) {
      return new Promise((resolve) => {
        resolveCancelLogin = () =>
          resolve(
            jsonResponse({
              success: true,
              message: "",
              code: 200,
              data: { uid: 123, sid: "should-not-save" },
            })
          );
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const cancelModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: (title, body, buttons, options) => {
      const modal = loginDoc.createElement("div");
      const bodyEl = loginDoc.createElement("div");
      bodyEl.className = "s1p-confirm-body";
      modal.appendChild(bodyEl);
      cancelOptions = options;
      cancelButtons = buttons;
      return modal;
    },
    showMessage: () => {},
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => loginDoc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => cancelStorage,
    getFetch: () => cancelFetch,
  });
  const cancelUi = cancelModule.openLoginModal();
  cancelUi.usernameInput.value = "carol";
  cancelUi.passwordInput.value = "cancel-pass";
  selectQuestionOption(cancelUi, "2");
  cancelUi.answerInput.value = "cancel-answer";
  cancelUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(cancelUi.questionIdMenu.style.display, "");
  assert.ok(
    cancelUi.modal.classList.contains("s1p-app-login-question-open")
  );
  const cancelLoginButton = cancelButtons.find((button) => button.text === "登录");
  const cancelPromise = cancelLoginButton.action();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(typeof cancelOptions.onDismiss, "function");
  const cancelButton = cancelButtons.find((button) => button.className.includes("s1p-cancel"));
  assert.ok(cancelButton);
  cancelButton.action();
  resolveCancelLogin();
  assert.equal(await cancelPromise, false);
  assert.equal(cancelStorage.store.get("s1p_app_sid"), undefined);
  assert.equal(cancelUi.passwordInput.value, "");
  assert.equal(cancelUi.answerInput.value, "");
  assert.equal(cancelUi.questionIdMenu.style.display, "none");
  assert.equal(
    cancelUi.questionIdControl.getAttribute("aria-expanded"),
    "false"
  );
  assert.equal(
    cancelUi.modal.classList.contains("s1p-app-login-question-open"),
    false
  );
  cancelUi.passwordInput.value = "dismiss-pass";
  cancelUi.answerInput.value = "dismiss-answer";
  cancelUi.questionIdControl.listeners.get("click")[0]();
  assert.equal(cancelUi.questionIdMenu.style.display, "");
  cancelOptions.onDismiss();
  assert.equal(cancelUi.passwordInput.value, "");
  assert.equal(cancelUi.answerInput.value, "");
  assert.equal(cancelUi.questionIdMenu.style.display, "none");
  assert.equal(
    cancelUi.modal.classList.contains("s1p-app-login-question-open"),
    false
  );

  // Missing username/password should not send login request.
  const missingLoginModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => {
      const modal = loginDoc.createElement("div");
      const body = loginDoc.createElement("div");
      body.className = "s1p-confirm-body";
      modal.appendChild(body);
      return modal;
    },
    showMessage: (message, success) => {
      messageShown.push({ message, success });
    },
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => loginDoc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => loginStorage,
    getFetch: () => loginFetch,
  });
  const beforeMissingCalls = loginFetch.calls.length;
  const missingUi = missingLoginModule.openLoginModal();
  const missingResult = await missingUi.submit();
  assert.equal(missingResult.ok, false);
  assert.equal(loginFetch.calls.length, beforeMissingCalls);

  // Low-level login helper: default omission, form encoding, empty question, and failure message.
  const loginHelperCalls = [];
  const loginHelperFetch = async (url, options = {}) => {
    loginHelperCalls.push({ url: String(url), options });
    return jsonResponse({
      success: true,
      code: 200,
      message: "",
      data: { uid: 9, sid: "helper-sid" },
    });
  };
  const helperDefaultResult =
    await threadApiFallbackInternals.fetchS1pThreadApiLogin({
      username: "helper",
      password: "helper-pass",
      fetchImpl: loginHelperFetch,
    });
  assert.equal(helperDefaultResult.ok, true);
  assert.equal(helperDefaultResult.sid, "helper-sid");
  assert.ok(loginHelperCalls[0].url.endsWith("/2b/api/app/user/login"));
  assert.equal(
    loginHelperCalls[0].options.headers["content-type"],
    "application/x-www-form-urlencoded"
  );
  const helperDefaultParams = new URLSearchParams(
    loginHelperCalls[0].options.body
  );
  assert.equal(helperDefaultParams.get("username"), "helper");
  assert.equal(helperDefaultParams.has("questionid"), false);
  assert.equal(helperDefaultParams.has("answer"), false);

  const helperEmptyQuestionResult =
    await threadApiFallbackInternals.fetchS1pThreadApiLogin({
      username: "helper",
      password: "helper-pass",
      questionId: "",
      answer: "ignored-answer",
      fetchImpl: loginHelperFetch,
    });
  assert.equal(helperEmptyQuestionResult.ok, true);
  const helperEmptyQuestionParams = new URLSearchParams(
    loginHelperCalls[1].options.body
  );
  assert.equal(helperEmptyQuestionParams.has("questionid"), false);
  assert.equal(helperEmptyQuestionParams.has("answer"), false);

  const specialAnswer = "外婆的名字 & 1990+年 = 答案";
  const helperQuestionResult =
    await threadApiFallbackInternals.fetchS1pThreadApiLogin({
      username: "helper",
      password: "p&ss=1",
      questionId: "3",
      answer: specialAnswer,
      fetchImpl: loginHelperFetch,
    });
  assert.equal(helperQuestionResult.ok, true);
  const helperQuestionParams = new URLSearchParams(
    loginHelperCalls[2].options.body
  );
  assert.equal(helperQuestionParams.get("username"), "helper");
  assert.equal(helperQuestionParams.get("password"), "p&ss=1");
  assert.equal(helperQuestionParams.get("questionid"), "3");
  assert.equal(helperQuestionParams.get("answer"), specialAnswer);

  const helperFailureResult =
    await threadApiFallbackInternals.fetchS1pThreadApiLogin({
      username: "helper",
      password: "helper-pass",
      questionId: "1",
      answer: "wrong-answer",
      fetchImpl: async () =>
        jsonResponse({
          success: false,
          code: 403,
          message: "安全提问回答错误",
        }),
    });
  assert.equal(helperFailureResult.ok, false);
  assert.equal(helperFailureResult.message, "安全提问回答错误");

  // Low-level fetch helpers: App page rejects non-JSON/HTML/empty responses; image URL guard.
  await assert.rejects(
    () =>
      fetchS1pThreadApiPage({
        tid: "2282947",
        pageNo: 1,
        sid: "sid",
        fetchImpl: async () => ({
          status: 200,
          text: async () => "<!doctype html><title>Verification</title>",
        }),
      }),
    /验证页或 HTML/
  );
  await assert.rejects(
    () =>
      threadApiFallbackInternals.fetchAppThreadPage({
        tid: "2282947",
        pageNo: 1,
        sid: "sid",
        fetchImpl: createFakeFetch({
          appPage: {
            success: true,
            code: 200,
            message: "",
            data: { totalCount: 0, pageNo: 1, pageSize: 40, list: [] },
          },
        }),
      }),
    /帖子列表为空/
  );
  assert.equal(resolveS1pSafeImageSrc("https://example.com/a.png"), "https://example.com/a.png");
  assert.equal(resolveS1pSafeImageSrc("javascript:alert(1)"), "");
  assert.equal(resolveS1pSafeImageSrc("data:image/png;base64,abc"), "");
  assert.equal(resolveS1pSafeImageSrc("//evil.com/x.png"), "");
  assert.equal(
    resolveS1pSafeImageSrc("static/image/smiley/face/1.png"),
    "static/image/smiley/face/1.png"
  );

  // Image post-processing validates and removes file/zoomfile, preferring real source over placeholder.
  const imageDoc = new FakeDocument();
  const imageContent = imageDoc.createElement("div");
  const lazyImage = imageDoc.createElement("img");
  lazyImage.setAttribute("src", "static/image/common/none.gif");
  lazyImage.setAttribute("file", "https://cdn.example.com/real.jpg");
  lazyImage.setAttribute("zoomfile", "javascript:alert(1)");
  imageContent.appendChild(lazyImage);
  const unsafeImage = imageDoc.createElement("img");
  unsafeImage.setAttribute("src", "//evil.com/tracker.png");
  unsafeImage.setAttribute("file", "javascript:alert(1)");
  imageContent.appendChild(unsafeImage);
  threadApiFallbackInternals.postProcessSanitizedContent(
    imageContent,
    "https://stage1st.com/2b/"
  );
  assert.equal(lazyImage.getAttribute("src"), "https://cdn.example.com/real.jpg");
  assert.equal(lazyImage.getAttribute("file"), null);
  assert.equal(lazyImage.getAttribute("zoomfile"), null);
  assert.equal(unsafeImage.getAttribute("src"), null);
  assert.equal(unsafeImage.getAttribute("file"), null);

  // Normal thread page: locked floor is revealed in place with App API,
  // original table/authi are preserved, .locked is removed, badge is added.
  s1pThreadApiFallback.resetState();
  const locked = createLockedThreadDocument();
  const lockedStorage = createMemoryStorage({ app_sid: "reveal-sid" });
  const lockedFetch = createFakeFetch();
  const lockedSanitizer = createSafeSanitizer();
  const lockedResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: locked.doc,
    locationLike: createThreadLocation(1),
    storage: lockedStorage,
    fetchImpl: lockedFetch,
    sanitizeHtml: lockedSanitizer,
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  });
  assert.equal(lockedResult.status, "revealed");
  assert.equal(lockedResult.revealedCount, 1);
  assert.ok(locked.doc.getElementById("pid69739281"), "原楼层 table 必须保留。");
  assert.ok(
    locked.doc.getElementById("pid69739281").querySelector(".xw1"),
    "原楼层 authi 必须保留。"
  );
  assert.equal(
    locked.doc.getElementById("pid69739281").querySelector(".locked"),
    null,
    "还原成功后应移除 .locked，避免被隐藏系统屏蔽楼层继续隐藏。"
  );
  assert.equal(
    locked.doc
      .getElementById("pid69739281")
      .getAttribute("data-s1p-thread-api-revealed"),
    "true"
  );
  const revealedContainer = locked.doc
    .getElementById("pid69739281")
    .querySelector(".s1p-thread-api-revealed");
  assert.ok(revealedContainer);
  assert.equal(revealedContainer.classList.contains("t_fsz"), false);
  assert.match(revealedContainer.innerHTML, /首楼内容/);
  assert.equal(/<script/i.test(revealedContainer.innerHTML), false);
  const lockedBadge = locked.doc
    .getElementById("pid69739281")
    .querySelector(".s1p-thread-api-badge");
  assert.ok(lockedBadge);
  assert.match(lockedBadge.textContent, /封禁用户内容已还原/);
  const lockedPageCall = lockedFetch.calls.find((call) =>
    call.url.endsWith("/2b/api/app/thread/page")
  );
  assert.ok(lockedPageCall);
  assert.ok(lockedPageCall.body.includes("sid=reveal-sid"));

  // General settings disabled: no in-place reveal request.
  s1pThreadApiFallback.resetState();
  const disabledReveal = createLockedThreadDocument();
  const disabledRevealFetch = createFakeFetch();
  const disabledRevealResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: false },
    doc: disabledReveal.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: disabledRevealFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(disabledRevealResult.status, "skipped");
  assert.equal(disabledRevealFetch.calls.length, 0);
  assert.ok(disabledReveal.table.querySelector(".locked"));

  // Dedicated switch off also blocks in-place reveal.
  s1pThreadApiFallback.resetState();
  const restoreOffReveal = createLockedThreadDocument();
  const restoreOffFetch = createFakeFetch();
  const restoreOffResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: restoreOffReveal.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: restoreOffFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(restoreOffResult.status, "skipped");
  assert.equal(restoreOffFetch.calls.length, 0);
  assert.ok(restoreOffReveal.table.querySelector(".locked"));

  // No sid on a normal page: keep original hidden state and do not fetch.
  s1pThreadApiFallback.resetState();
  const noSidLocked = createLockedThreadDocument();
  const noSidFetch = createFakeFetch();
  const noSidResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: noSidLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: noSidFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(noSidResult.status, "skipped");
  assert.equal(noSidFetch.calls.length, 0);
  assert.ok(noSidLocked.table.querySelector(".locked"));
  assert.match(
    noSidLocked.content.textContent,
    /作者被禁止或删除/
  );

  // Parse/match failure (missing pid or placeholder still returned): keep hidden.
  s1pThreadApiFallback.resetState();
  const parseFailLocked = createLockedThreadDocument();
  const parseFailFetch = createFakeFetch({
    appPage: {
      success: true,
      code: 200,
      message: "",
      data: {
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: [
          {
            pid: "999999",
            author: "飞天猫",
            authorid: 547652,
            dateline: 1780892350,
            message: "<p>其他楼层</p>",
            position: 2,
          },
        ],
      },
    },
  });
  const parseFailResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: parseFailLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: parseFailFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(parseFailResult.status, "skipped");
  assert.ok(parseFailLocked.table.querySelector(".locked"));
  assert.match(parseFailLocked.content.textContent, /作者被禁止或删除/);
  assert.equal(
    parseFailLocked.table.querySelector(".s1p-thread-api-badge"),
    null
  );

  // Same pid returning placeholder or empty sanitized content must keep original hidden state.
  s1pThreadApiFallback.resetState();
  const placeholderLocked = createLockedThreadDocument();
  const placeholderFetch = createFakeFetch({
    appPage: {
      success: true,
      code: 200,
      message: "",
      data: {
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: [
          {
            pid: "69739281",
            author: "飞天猫",
            authorid: 547652,
            dateline: 1780892350,
            message: "提示: 作者被禁止或删除 内容自动屏蔽",
            position: 1,
          },
        ],
      },
    },
  });
  const placeholderResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: placeholderLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: placeholderFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(placeholderResult.status, "skipped");
  assert.ok(placeholderLocked.table.querySelector(".locked"));
  assert.match(placeholderLocked.content.textContent, /作者被禁止或删除/);

  s1pThreadApiFallback.resetState();
  const emptyContentLocked = createLockedThreadDocument();
  const emptyContentFetch = createFakeFetch({
    appPage: {
      success: true,
      code: 200,
      message: "",
      data: {
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: [
          {
            pid: "69739281",
            author: "飞天猫",
            authorid: 547652,
            dateline: 1780892350,
            message: "<p>有内容</p>",
            position: 1,
          },
        ],
      },
    },
  });
  const emptyContentResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: emptyContentLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: emptyContentFetch,
    sanitizeHtml: () => "<p></p>",
    setSanitizedIconHtml: () => {},
  });
  assert.equal(emptyContentResult.status, "skipped");
  assert.ok(emptyContentLocked.table.querySelector(".locked"));
  assert.equal(
    emptyContentLocked.table.querySelector(".s1p-thread-api-badge"),
    null
  );

  // Transient App API failure must not poison retry state.
  s1pThreadApiFallback.resetState();
  const retryLocked = createLockedThreadDocument();
  const retryBaseFetch = createFakeFetch();
  let retryAttempt = 0;
  const retryFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      retryAttempt += 1;
      if (retryAttempt === 1) {
        return jsonResponse({ success: false, code: 503, message: "暂时不可用" });
      }
    }
    return retryBaseFetch(url, options);
  };
  retryFetch.calls = retryBaseFetch.calls;
  const retryFirstResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: retryLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: retryFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  });
  assert.equal(retryFirstResult.status, "skipped");
  assert.ok(retryLocked.table.querySelector(".locked"));
  const retrySecondResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: retryLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: retryFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  });
  assert.equal(retrySecondResult.status, "revealed");
  assert.equal(retryLocked.table.querySelector(".locked"), null);
  assert.ok(retryLocked.table.querySelector(".s1p-thread-api-badge"));

  // Turning restoreBlockedContent off restores original hidden floor.
  const restoredOnDisableResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: retryLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: retryFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(restoredOnDisableResult.status, "restored");
  assert.ok(retryLocked.table.querySelector(".locked"));
  assert.equal(
    retryLocked.table.querySelector(".s1p-thread-api-badge"),
    null
  );
  assert.match(retryLocked.content.textContent, /作者被禁止或删除/);
  const reRevealResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true, restoreBlockedContent: true },
    doc: retryLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: retryFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  });
  assert.equal(reRevealResult.status, "revealed");
  assert.equal(retryLocked.table.querySelector(".locked"), null);
  assert.ok(retryLocked.table.querySelector(".s1p-thread-api-badge"));

  // Metadata without replies must not mask mobile thread replies/total pages.
  s1pThreadApiFallback.resetState();
  const noRepliesDoc = createThreadDocument();
  const noRepliesCalls = [];
  const noRepliesFetch = async (url, options = {}) => {
    noRepliesCalls.push({ url: String(url), options });
    if (String(url).includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "无 replies 元信息", fname: "归墟" },
      });
    }
    if (String(url).includes("/2b/api/mobile/index.php")) {
      const parsed = new URL(String(url), "https://stage1st.com");
      const pageNo = Number(parsed.searchParams.get("page") || "1");
      return jsonResponse({
        Version: "4",
        Charset: "UTF-8",
        Variables: {
          thread: {
            tid: "2282947",
            subject: "无 replies 元信息",
            replies: "108",
            closed: "0",
            status: "32",
          },
          fid: "157",
          ppp: "40",
          postlist: makePosts(40, (pageNo - 1) * 40 + 1),
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const noRepliesResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: noRepliesDoc.doc,
    locationLike: createThreadLocation(2),
    storage: createMemoryStorage(),
    fetchImpl: noRepliesFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(noRepliesResult.status, "rendered");
  assert.equal(noRepliesResult.pageNo, 2);
  assert.equal(noRepliesResult.totalPages, 3);
  assert.ok(noRepliesCalls.some((call) => call.url.includes("page=2")));

  // Metadata with a lower stale replies count must not shrink total pages below page payload data.
  s1pThreadApiFallback.resetState();
  const lowerRepliesDoc = createThreadDocument();
  const lowerRepliesFetch = async (url) => {
    if (String(url).includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "过期 replies", replies: "39" },
      });
    }
    if (String(url).includes("/2b/api/mobile/index.php")) {
      return jsonResponse({
        Version: "4",
        Variables: {
          thread: {
            tid: "2282947",
            subject: "过期 replies",
            replies: "108",
          },
          ppp: "40",
          postlist: makePosts(40, 41),
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const lowerRepliesResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: lowerRepliesDoc.doc,
    locationLike: createThreadLocation(2),
    storage: createMemoryStorage(),
    fetchImpl: lowerRepliesFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(lowerRepliesResult.status, "rendered");
  assert.equal(lowerRepliesResult.pageNo, 2);
  assert.equal(lowerRepliesResult.totalPages, 3);

  // Mobile v4 503 retries as guest before falling back to v1.
  s1pThreadApiFallback.resetState();
  const guestDoc = createThreadDocument();
  const guestCalls = [];
  const guestFetch = async (url, options = {}) => {
    if (String(url).includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "guest retry", replies: "108" },
      });
    }
    if (String(url).includes("/2b/api/mobile/index.php")) {
      const parsed = new URL(String(url), "https://stage1st.com");
      guestCalls.push({
        version: parsed.searchParams.get("version"),
        credentials: options.credentials,
      });
      if (options.credentials === "include") {
        return { status: 503, ok: false, text: async () => "{}" };
      }
      return jsonResponse({
        Version: "4",
        Variables: {
          thread: {
            tid: "2282947",
            subject: "guest retry",
            replies: "108",
          },
          ppp: "40",
          postlist: makePosts(40),
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const guestResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: guestDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: guestFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(guestResult.status, "rendered");
  assert.deepEqual(
    guestCalls.map((call) => `${call.version}:${call.credentials}`),
    ["4:include", "4:omit"]
  );

  // API failure on normal page: silent fallback to original hidden state.
  s1pThreadApiFallback.resetState();
  const failLocked = createLockedThreadDocument();
  const failLockedFetch = async () => ({
    status: 200,
    text: async () => "<!doctype html><title>Verification</title>",
  });
  failLockedFetch.calls = [];
  const failLockedResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: failLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "expired" }),
    fetchImpl: failLockedFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(failLockedResult.status, "skipped");
  assert.ok(failLocked.table.querySelector(".locked"));
  assert.match(failLocked.content.textContent, /作者被禁止或删除/);

  // Normal post quoting the blocked phrase is not treated as a blocked candidate.
  s1pThreadApiFallback.resetState();
  const phraseLocked = createLockedThreadDocument();
  phraseLocked.content.classList.remove("locked");
  phraseLocked.content.className = "t_f";
  phraseLocked.content.textContent =
    "引用一下：作者被禁止或删除 内容自动屏蔽 这句话到底是什么意思？";
  const phraseFetch = createFakeFetch();
  const phraseResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: phraseLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: phraseFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(phraseResult.status, "skipped");
  assert.equal(phraseFetch.calls.length, 0);
  assert.equal(phraseLocked.table.querySelector(".s1p-thread-api-badge"), null);
  assert.match(phraseLocked.content.textContent, /这句话到底是什么意思/);

  // Image-only content whose image URL is removed must not reveal a blank floor.
  s1pThreadApiFallback.resetState();
  const imageOnlyLocked = createLockedThreadDocument();
  const imageOnlyFetch = createFakeFetch({
    appPage: {
      success: true,
      code: 200,
      message: "",
      data: {
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: [
          {
            pid: "69739281",
            author: "飞天猫",
            authorid: 547652,
            dateline: 1780892350,
            message: '<img src="//evil.com/tracker.png">',
            position: 1,
          },
        ],
      },
    },
  });
  const imageOnlyResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: imageOnlyLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: imageOnlyFetch,
    sanitizeHtml: (html) => String(html || ""),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(imageOnlyResult.status, "skipped");
  assert.ok(imageOnlyLocked.table.querySelector(".locked"));
  assert.equal(
    imageOnlyLocked.table.querySelector(".s1p-thread-api-badge"),
    null
  );
  assert.match(imageOnlyLocked.content.textContent, /作者被禁止或删除/);

  // Async toggle off during pending whole-page fetch must not mutate DOM.
  const raceFallbackDoc = createThreadDocument();
  let raceFallbackSettings = {
    enableGeneralSettings: true,
    restoreBlockedContent: true,
  };
  let resolveRaceFallbackPage = null;
  const raceFallbackFetch = async (url) => {
    if (String(url).includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "race", replies: "108" },
      });
    }
    return new Promise((resolve) => {
      resolveRaceFallbackPage = () =>
        resolve(
          jsonResponse({
            Version: "4",
            Variables: {
              thread: { tid: "2282947", subject: "race", replies: "108" },
              fid: "157",
              ppp: "40",
              postlist: makePosts(40),
            },
          })
        );
    });
  };
  const raceFallbackModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => null,
    showMessage: () => {},
    getSettings: () => raceFallbackSettings,
    getDocument: () => raceFallbackDoc.doc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => createMemoryStorage(),
    getFetch: () => raceFallbackFetch,
    setSanitizedIconHtml: () => {},
  });
  const raceFallbackPromise = raceFallbackModule.ensureFallback({
    doc: raceFallbackDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: raceFallbackFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  raceFallbackSettings = {
    enableGeneralSettings: true,
    restoreBlockedContent: false,
  };
  assert.ok(resolveRaceFallbackPage, "应已进入页面请求阶段。");
  resolveRaceFallbackPage();
  const raceFallbackResult = await raceFallbackPromise;
  assert.equal(raceFallbackResult.status, "skipped");
  assert.match(
    raceFallbackDoc.doc.getElementById("wp").textContent,
    /当前主题已被关闭/
  );

  // Async toggle off during pending reveal must keep original hidden floor.
  const raceRevealLocked = createLockedThreadDocument();
  let raceRevealSettings = {
    enableGeneralSettings: true,
    restoreBlockedContent: true,
  };
  let resolveRaceRevealPage = null;
  const raceRevealFetch = async () =>
    new Promise((resolve) => {
      resolveRaceRevealPage = () =>
        resolve(
          jsonResponse({
            success: true,
            code: 200,
            message: "",
            data: {
              totalCount: 108,
              pageNo: 1,
              pageSize: 40,
              list: [
                {
                  pid: "69739281",
                  author: "飞天猫",
                  authorid: 547652,
                  dateline: 1780892350,
                  message: "<p>不应显示</p>",
                  position: 1,
                },
              ],
            },
          })
        );
    });
  const raceRevealModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => null,
    showMessage: () => {},
    getSettings: () => raceRevealSettings,
    getDocument: () => raceRevealLocked.doc,
    getLocation: () => createThreadLocation(1),
    getStorage: () => createMemoryStorage({ app_sid: "sid" }),
    getFetch: () => raceRevealFetch,
    setSanitizedIconHtml: () => {},
  });
  const raceRevealPromise = raceRevealModule.revealBlockedPosts({
    doc: raceRevealLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: raceRevealFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  raceRevealSettings = {
    enableGeneralSettings: true,
    restoreBlockedContent: false,
  };
  assert.ok(resolveRaceRevealPage, "应已进入 Reveal 请求阶段。");
  resolveRaceRevealPage();
  const raceRevealResult = await raceRevealPromise;
  assert.equal(raceRevealResult.status, "skipped");
  assert.ok(raceRevealLocked.table.querySelector(".locked"));
  assert.match(raceRevealLocked.content.textContent, /作者被禁止或删除/);

  // Concurrent forced reveal is serialized; restore afterwards still works.
  s1pThreadApiFallback.resetState();
  const concurrentLocked = createLockedThreadDocument();
  const concurrentBaseFetch = createFakeFetch();
  let resolveConcurrentPage = null;
  const concurrentFetch = (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      return new Promise((resolve) => {
        resolveConcurrentPage = () =>
          resolve(concurrentBaseFetch(url, options));
      });
    }
    return Promise.resolve(concurrentBaseFetch(url, options));
  };
  concurrentFetch.calls = concurrentBaseFetch.calls;
  const concurrentBaseOptions = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: concurrentLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: concurrentFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  };
  const concurrentFirst = s1pThreadApiFallback.revealBlockedPosts(
    concurrentBaseOptions
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  const concurrentSecond = s1pThreadApiFallback.revealBlockedPosts({
    ...concurrentBaseOptions,
    force: true,
  });
  assert.ok(resolveConcurrentPage);
  resolveConcurrentPage();
  const [concurrentFirstResult, concurrentSecondResult] = await Promise.all([
    concurrentFirst,
    concurrentSecond,
  ]);
  assert.equal(concurrentFirstResult.status, "revealed");
  assert.equal(concurrentSecondResult.status, "revealed");
  assert.equal(
    concurrentFetch.calls.filter((call) =>
      call.url.endsWith("/2b/api/app/thread/page")
    ).length,
    1,
    "并发强制还原不应重复请求同一页。"
  );
  assert.equal(
    concurrentLocked.table.querySelectorAll(".s1p-thread-api-badge").length,
    1
  );
  const concurrentRestore = await s1pThreadApiFallback.revealBlockedPosts({
    ...concurrentBaseOptions,
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
  });
  assert.equal(concurrentRestore.status, "restored");
  assert.ok(concurrentLocked.table.querySelector(".locked"));
  assert.equal(
    concurrentLocked.table.querySelector(".s1p-thread-api-badge"),
    null
  );
  assert.match(concurrentLocked.content.textContent, /作者被禁止或删除/);

  // #wp > #ct failure notice is cleared on retry success (no duplicate stale notice).
  s1pThreadApiFallback.resetState();
  const noticeCtDoc = new FakeDocument();
  const noticeWp = noticeCtDoc.createElement("div");
  noticeWp.id = "wp";
  const noticeCt = noticeCtDoc.createElement("div");
  noticeCt.id = "ct";
  const noticeOld = noticeCtDoc.createElement("div");
  noticeOld.textContent = "旧提示";
  noticeCt.appendChild(noticeOld);
  noticeWp.appendChild(noticeCt);
  noticeCtDoc.body.appendChild(noticeWp);
  const noticeFetch = createFakeFetch();
  noticeFetch.setMobileV4Error("down");
  noticeFetch.setMobileV1Error("down");
  const noticeFail = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: noticeCtDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: noticeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(noticeFail.status, "failed");
  assert.equal(
    noticeCtDoc.querySelectorAll("#s1p-thread-api-notice").length,
    1
  );
  noticeFetch.setMobileV4Error(null);
  const noticeRetry = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: noticeCtDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: noticeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(noticeRetry.status, "rendered");
  assert.equal(noticeCtDoc.getElementById("ct"), noticeCt);
  assert.equal(
    noticeCtDoc.querySelectorAll("#s1p-thread-api-notice").length,
    1
  );
  assert.equal(
    /读取帖子失败/.test(
      noticeCtDoc.getElementById("s1p-thread-api-notice").textContent
    ),
    false
  );

  // No #ct: preserve site chrome/nav inside #wp; switch off restores original page.
  s1pThreadApiFallback.resetState();
  const chromeDoc = new FakeDocument();
  const chromeWp = chromeDoc.createElement("div");
  chromeWp.id = "wp";
  const chromeHeader = chromeDoc.createElement("div");
  chromeHeader.id = "hd";
  chromeHeader.textContent = "站点导航";
  const chromeAlert = chromeDoc.createElement("div");
  chromeAlert.textContent = "原始关闭提示";
  chromeWp.appendChild(chromeHeader);
  chromeWp.appendChild(chromeAlert);
  chromeDoc.body.appendChild(chromeWp);
  const chromeFetch = createFakeFetch();
  const chromeResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: chromeDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: chromeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(chromeResult.status, "rendered");
  assert.equal(chromeDoc.getElementById("hd"), chromeHeader);
  assert.equal(
    /原始关闭提示/.test(chromeDoc.getElementById("wp").textContent),
    false
  );
  const chromeRestore = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: chromeDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: chromeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(chromeRestore.status, "restored");
  assert.match(chromeDoc.getElementById("wp").textContent, /原始关闭提示/);
  assert.equal(chromeDoc.getElementById("hd"), chromeHeader);

  // Master switch off restores rendered whole-page fallback.
  s1pThreadApiFallback.resetState();
  const masterDoc = createThreadDocument({ closedText: "主开关原始内容" });
  const masterFetch = createFakeFetch();
  const masterRender = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: masterDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: masterFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(masterRender.status, "rendered");
  assert.equal(
    /主开关原始内容/.test(masterDoc.doc.getElementById("wp").textContent),
    false
  );
  const masterRestore = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: false },
    doc: masterDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: masterFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(masterRestore.status, "restored");
  assert.match(
    masterDoc.doc.getElementById("wp").textContent,
    /主开关原始内容/
  );

  // Disabling after failure removes stale failure notice.
  s1pThreadApiFallback.resetState();
  const staleNoticeDoc = createThreadDocument({ closedText: "失败页原始内容" });
  const staleNoticeFetch = createFakeFetch();
  staleNoticeFetch.setMobileV4Error("down");
  staleNoticeFetch.setMobileV1Error("down");
  const staleFail = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: staleNoticeDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: staleNoticeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(staleFail.status, "failed");
  assert.ok(staleNoticeDoc.doc.getElementById("s1p-thread-api-notice"));
  const staleDisabled = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: staleNoticeDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: staleNoticeFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(staleDisabled.status, "skipped");
  assert.equal(staleNoticeDoc.doc.getElementById("s1p-thread-api-notice"), null);
  assert.match(
    staleNoticeDoc.doc.getElementById("wp").textContent,
    /失败页原始内容/
  );

  // Rendered fallback must allow forced re-render after App login.
  s1pThreadApiFallback.resetState();
  const rerenderDoc = createThreadDocument();
  const rerenderFetch = createFakeFetch();
  const rerenderGuest = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: rerenderDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: rerenderFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(rerenderGuest.status, "rendered");
  assert.equal(rerenderGuest.source, "mobile-v4");
  const rerenderApp = await s1pThreadApiFallback.ensureFallback({
    force: true,
    settingsSnapshot: { enableGeneralSettings: true },
    doc: rerenderDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "fresh" }),
    fetchImpl: rerenderFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(rerenderApp.status, "rendered");
  assert.equal(rerenderApp.source, "app");
  assert.match(
    rerenderDoc.doc.getElementById("s1p-thread-api-notice").textContent,
    /已通过 App API 加载/
  );

  // Rendering exception preserves original page and shows failure notice.
  s1pThreadApiFallback.resetState();
  const rollbackDoc = createThreadDocument({ closedText: "渲染异常原始内容" });
  const rollbackFetch = createFakeFetch();
  const rollbackResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: rollbackDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: rollbackFetch,
    sanitizeHtml: () => {
      throw new Error("boom");
    },
  });
  assert.equal(rollbackResult.status, "failed");
  assert.match(
    rollbackDoc.doc.getElementById("wp").textContent,
    /渲染异常原始内容/
  );
  assert.ok(rollbackDoc.doc.getElementById("s1p-thread-api-notice"));

  // Entity-encoded placeholder is recognized as a blocked candidate without .locked.
  s1pThreadApiFallback.resetState();
  assert.equal(
    threadApiFallbackInternals.isS1pSystemBlockedPlaceholderMessage(
      "提示:&nbsp;作者被禁止或删除 内容自动屏蔽"
    ),
    true
  );
  const entityLocked = createLockedThreadDocument();
  entityLocked.content.className = "t_f";
  entityLocked.content.textContent =
    "提示:&nbsp;作者被禁止或删除 内容自动屏蔽";
  const entityResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: entityLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage(),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(entityResult.reason, "no_app_sid");

  // Non-thread URL with tid but no mod=viewthread must not trigger fallback.
  const nonThreadLocation = {
    href: "https://stage1st.com/2b/forum.php?tid=2282947",
    search: "?tid=2282947",
  };
  assert.equal(
    parseS1pThreadApiLocation(nonThreadLocation).isThreadUrl,
    false
  );
  assert.equal(
    shouldS1pUseThreadApiFallback({ doc: closed.doc, locationLike: nonThreadLocation }),
    false
  );
  s1pThreadApiFallback.resetState();
  const nonThreadFetch = createFakeFetch();
  const nonThreadResult = await s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: closed.doc,
    locationLike: nonThreadLocation,
    storage: createMemoryStorage(),
    fetchImpl: nonThreadFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  assert.equal(nonThreadResult.status, "skipped");
  assert.equal(nonThreadFetch.calls.length, 0);

  // Safe image-only content should reveal normally.
  s1pThreadApiFallback.resetState();
  const safeImageLocked = createLockedThreadDocument();
  const safeImageFetch = createFakeFetch({
    appPage: {
      success: true,
      code: 200,
      message: "",
      data: {
        totalCount: 108,
        pageNo: 1,
        pageSize: 40,
        list: [
          {
            pid: "69739281",
            author: "飞天猫",
            authorid: 547652,
            dateline: 1780892350,
            message: '<img src="https://cdn.example.com/safe.png">',
            position: 1,
          },
        ],
      },
    },
  });
  const safeImageResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: safeImageLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: safeImageFetch,
    sanitizeHtml: (html) => String(html || ""),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(safeImageResult.status, "revealed");
  assert.equal(safeImageLocked.table.querySelector(".locked"), null);
  assert.ok(safeImageLocked.table.querySelector(".s1p-thread-api-badge"));

  // Restoring a revealed floor must not re-add stale fallback-hidden class when hide setting is off.
  s1pThreadApiFallback.resetState();
  const hiddenClassLocked = createLockedThreadDocument();
  hiddenClassLocked.table.classList.add("s1p-system-blocked-fallback-hidden");
  const hiddenClassResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: hiddenClassLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  });
  assert.equal(hiddenClassResult.status, "revealed");
  const hiddenClassRestore = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: hiddenClassLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(hiddenClassRestore.status, "restored");
  assert.equal(
    hiddenClassLocked.table.classList.contains(
      "s1p-system-blocked-fallback-hidden"
    ),
    false
  );

  // Forced fallback supersedes older in-flight request; stale completion must not overwrite App render.
  s1pThreadApiFallback.resetState();
  const staleRunDoc = createThreadDocument();
  let oldMobileStartedResolve;
  const oldMobileStarted = new Promise((resolve) => {
    oldMobileStartedResolve = resolve;
  });
  let rejectOldMobile;
  let oldMobileCallCount = 0;
  const staleRunFetch = async (url) => {
    const urlText = String(url);
    if (urlText.includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "stale override", replies: "108" },
      });
    }
    if (urlText.endsWith("/2b/api/app/thread/page")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          totalCount: 108,
          pageNo: 1,
          pageSize: 40,
          list: [
            {
              pid: "69739281",
              author: "飞天猫",
              authorid: 547652,
              dateline: 1780892350,
              message: "<p>App 结果</p>",
              position: 1,
            },
          ],
        },
      });
    }
    if (urlText.includes("/2b/api/mobile/index.php")) {
      oldMobileCallCount += 1;
      if (oldMobileCallCount === 1) {
        oldMobileStartedResolve();
        return new Promise((_resolve, reject) => {
          rejectOldMobile = reject;
        });
      }
      return Promise.reject(new Error("old v1 failed"));
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const staleRunBase = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: staleRunDoc.doc,
    locationLike: createThreadLocation(1),
    fetchImpl: staleRunFetch,
    sanitizeHtml: createSafeSanitizer(),
  };
  const oldRunPromise = s1pThreadApiFallback.ensureFallback({
    ...staleRunBase,
    storage: createMemoryStorage(),
  });
  await oldMobileStarted;
  const forcedRunResult = await s1pThreadApiFallback.ensureFallback({
    ...staleRunBase,
    force: true,
    storage: createMemoryStorage({ app_sid: "sid" }),
  });
  assert.equal(forcedRunResult.status, "rendered");
  assert.equal(forcedRunResult.source, "app");
  rejectOldMobile(new Error("old mobile failed"));
  const oldRunResult = await oldRunPromise;
  assert.equal(oldRunResult.status, "skipped");
  assert.equal(oldRunResult.reason, "stale_run");
  assert.match(
    staleRunDoc.doc.getElementById("s1p-thread-api-notice").textContent,
    /已通过 App API 加载/
  );
  assert.equal(
    /读取帖子失败/.test(
      staleRunDoc.doc.getElementById("s1p-thread-api-notice").textContent
    ),
    false
  );

  // Multiple forced reveal waiters after initial failure share one retry.
  s1pThreadApiFallback.resetState();
  const multiForcedLocked = createLockedThreadDocument();
  let initialRevealStartedResolve;
  const initialRevealStarted = new Promise((resolve) => {
    initialRevealStartedResolve = resolve;
  });
  let rejectInitialReveal;
  let revealPageCallCount = 0;
  const multiForcedBaseFetch = createFakeFetch();
  const multiForcedFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      revealPageCallCount += 1;
      if (revealPageCallCount === 1) {
        initialRevealStartedResolve();
        return new Promise((_resolve, reject) => {
          rejectInitialReveal = reject;
        });
      }
    }
    return multiForcedBaseFetch(url, options);
  };
  multiForcedFetch.calls = multiForcedBaseFetch.calls;
  const multiForcedOptions = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: multiForcedLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: multiForcedFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  };
  const initialReveal = s1pThreadApiFallback.revealBlockedPosts(
    multiForcedOptions
  );
  await initialRevealStarted;
  const waiterOne = s1pThreadApiFallback.revealBlockedPosts({
    ...multiForcedOptions,
    force: true,
  });
  const waiterTwo = s1pThreadApiFallback.revealBlockedPosts({
    ...multiForcedOptions,
    force: true,
  });
  rejectInitialReveal(new Error("initial reveal failed"));
  const [initialRevealResult, waiterOneResult, waiterTwoResult] =
    await Promise.all([initialReveal, waiterOne, waiterTwo]);
  assert.equal(initialRevealResult.status, "skipped");
  assert.equal(waiterOneResult.status, "revealed");
  assert.equal(waiterTwoResult.status, "revealed");
  assert.equal(revealPageCallCount, 2);
  assert.equal(
    multiForcedLocked.table.querySelectorAll(".s1p-thread-api-badge").length,
    1
  );

  // Restore fallback-hidden class only when the restored floor actually had .locked.
  const hideSettings = {
    enableGeneralSettings: true,
    restoreBlockedContent: true,
    hideSystemBlockedPosts: true,
  };
  const hideModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => null,
    showMessage: () => {},
    getSettings: () => hideSettings,
    getDocument: () => null,
    getLocation: () => createThreadLocation(1),
    getStorage: () => createMemoryStorage({ app_sid: "sid" }),
    getFetch: () => createFakeFetch(),
    setSanitizedIconHtml: () => {},
  });
  const hidePlaceholderDoc = createLockedThreadDocument();
  hidePlaceholderDoc.content.className = "t_f";
  hidePlaceholderDoc.content.textContent =
    "提示: 作者被禁止或删除 内容自动屏蔽";
  const hidePlaceholderRev = await hideModule.revealBlockedPosts({
    doc: hidePlaceholderDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(hidePlaceholderRev.status, "revealed");
  const hidePlaceholderRestore = await hideModule.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: hidePlaceholderDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(hidePlaceholderRestore.status, "restored");
  assert.equal(
    hidePlaceholderDoc.table.classList.contains(
      "s1p-system-blocked-fallback-hidden"
    ),
    false
  );
  const hideLockedDoc = createLockedThreadDocument();
  const hideLockedRev = await hideModule.revealBlockedPosts({
    doc: hideLockedDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(hideLockedRev.status, "revealed");
  const hideLockedRestore = await hideModule.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: hideLockedDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(hideLockedRestore.status, "restored");
  assert.equal(
    hideLockedDoc.table.classList.contains("s1p-system-blocked-fallback-hidden"),
    true
  );

  // Stale successful in-flight fallback must not overwrite newer App render.
  s1pThreadApiFallback.resetState();
  const staleSuccessDoc = createThreadDocument();
  let staleSuccessMobileResolve;
  let staleSuccessStartedResolve;
  const staleSuccessStarted = new Promise((resolve) => {
    staleSuccessStartedResolve = resolve;
  });
  const staleSuccessFetch = async (url) => {
    const urlText = String(url);
    if (urlText.includes("/2b/api/app/thread?")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: { tid: 2282947, subject: "stale success", replies: "108" },
      });
    }
    if (urlText.endsWith("/2b/api/app/thread/page")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          totalCount: 108,
          pageNo: 1,
          pageSize: 40,
          list: [
            {
              pid: "69739281",
              author: "飞天猫",
              authorid: 547652,
              dateline: 1780892350,
              message: "<p>App 强制结果</p>",
              position: 1,
            },
          ],
        },
      });
    }
    if (urlText.includes("/2b/api/mobile/index.php")) {
      staleSuccessStartedResolve();
      return new Promise((resolve) => {
        staleSuccessMobileResolve = () =>
          resolve(
            jsonResponse({
              Version: "4",
              Variables: {
                thread: { tid: "2282947", subject: "旧 mobile", replies: "108" },
                ppp: "40",
                postlist: makePosts(40),
              },
            })
          );
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const staleSuccessBase = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: staleSuccessDoc.doc,
    locationLike: createThreadLocation(1),
    fetchImpl: staleSuccessFetch,
    sanitizeHtml: createSafeSanitizer(),
  };
  const staleOldPromise = s1pThreadApiFallback.ensureFallback({
    ...staleSuccessBase,
    storage: createMemoryStorage(),
  });
  await staleSuccessStarted;
  const staleForced = await s1pThreadApiFallback.ensureFallback({
    ...staleSuccessBase,
    force: true,
    storage: createMemoryStorage({ app_sid: "sid" }),
  });
  assert.equal(staleForced.status, "rendered");
  assert.equal(staleForced.source, "app");
  staleSuccessMobileResolve();
  const staleOldResult = await staleOldPromise;
  assert.equal(staleOldResult.status, "skipped");
  assert.equal(staleOldResult.reason, "stale_run");
  assert.match(
    staleSuccessDoc.doc.getElementById("s1p-thread-api-notice").textContent,
    /已通过 App API 加载/
  );

  // Co-waiters do not start extra sequential retry after a shared retry fails.
  s1pThreadApiFallback.resetState();
  const sharedFailLocked = createLockedThreadDocument();
  let sharedInitialStartedResolve;
  const sharedInitialStarted = new Promise((resolve) => {
    sharedInitialStartedResolve = resolve;
  });
  let rejectSharedInitial;
  let sharedCalls = 0;
  const sharedFailFetch = async () => {
    sharedCalls += 1;
    if (sharedCalls === 1) {
      sharedInitialStartedResolve();
      return new Promise((_resolve, reject) => {
        rejectSharedInitial = reject;
      });
    }
    throw new Error("retry failed");
  };
  const sharedFailOptions = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: sharedFailLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: sharedFailFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  };
  const sharedInitial = s1pThreadApiFallback.revealBlockedPosts(sharedFailOptions);
  await sharedInitialStarted;
  const sharedWaiterOne = s1pThreadApiFallback.revealBlockedPosts({
    ...sharedFailOptions,
    force: true,
  });
  const sharedWaiterTwo = s1pThreadApiFallback.revealBlockedPosts({
    ...sharedFailOptions,
    force: true,
  });
  rejectSharedInitial(new Error("initial failed"));
  const [sharedInitialResult, sharedOneResult, sharedTwoResult] =
    await Promise.all([sharedInitial, sharedWaiterOne, sharedWaiterTwo]);
  assert.equal(sharedInitialResult.status, "skipped");
  assert.equal(sharedOneResult.status, "skipped");
  assert.equal(sharedTwoResult.status, "skipped");
  assert.equal(sharedCalls, 2);
  assert.ok(sharedFailLocked.table.querySelector(".locked"));

  // Parse failure then disabling and re-enabling restoreBlockedContent retries reveal.
  s1pThreadApiFallback.resetState();
  const retryAfterParseFailLocked = createLockedThreadDocument();
  let parseFailRetryCalls = 0;
  const parseFailRetryFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      parseFailRetryCalls += 1;
      if (parseFailRetryCalls === 1) {
        return jsonResponse({
          success: true,
          code: 200,
          message: "",
          data: {
            totalCount: 108,
            pageNo: 1,
            pageSize: 40,
            list: [
              {
                pid: "69739281",
                author: "飞天猫",
                authorid: 547652,
                dateline: 1780892350,
                message: "提示: 作者被禁止或删除 内容自动屏蔽",
                position: 1,
              },
            ],
          },
        });
      }
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          totalCount: 108,
          pageNo: 1,
          pageSize: 40,
          list: [
            {
              pid: "69739281",
              author: "飞天猫",
              authorid: 547652,
              dateline: 1780892350,
              message: "<p>重试成功</p>",
              position: 1,
            },
          ],
        },
      });
    }
    return createFakeFetch()(url, options);
  };
  const parseFailRetryOptions = {
    settingsSnapshot: { enableGeneralSettings: true },
    doc: retryAfterParseFailLocked.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: parseFailRetryFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: (icon, html) => {
      icon.innerHTML = html;
    },
  };
  const parseFailFirst = await s1pThreadApiFallback.revealBlockedPosts(
    parseFailRetryOptions
  );
  assert.equal(parseFailFirst.status, "skipped");
  assert.equal(parseFailFirst.reason, "parse_or_match_failed");
  assert.ok(retryAfterParseFailLocked.table.querySelector(".locked"));
  const parseFailDisabled = await s1pThreadApiFallback.revealBlockedPosts({
    ...parseFailRetryOptions,
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
  });
  assert.equal(parseFailDisabled.status, "skipped");
  const parseFailReenabled = await s1pThreadApiFallback.revealBlockedPosts(
    parseFailRetryOptions
  );
  assert.equal(parseFailReenabled.status, "revealed");
  assert.equal(parseFailRetryCalls, 2);
  assert.equal(
    retryAfterParseFailLocked.table.querySelector(".locked"),
    null
  );
  assert.ok(
    retryAfterParseFailLocked.table.querySelector(".s1p-thread-api-badge")
  );

  // Expired App sid during in-place reveal: clears sid, keeps locked state, offers re-login.
  s1pThreadApiFallback.resetState();
  const expiredRevealDoc = createLockedThreadDocument();
  const expiredRevealStorage = createMemoryStorage({
    s1p_app_sid: "expired-reveal",
    app_sid: "legacy-expired-reveal",
  });
  const expiredRevealFetch = createFakeFetch({
    appPageError: { success: false, code: 503, message: "请先登录..." },
  });
  const expiredRevealResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: expiredRevealDoc.doc,
    locationLike: createThreadLocation(1),
    storage: expiredRevealStorage,
    fetchImpl: expiredRevealFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(expiredRevealResult.status, "skipped");
  assert.equal(expiredRevealResult.reason, "app_login_expired");
  assert.equal(expiredRevealStorage.store.has("app_sid"), false);
  assert.equal(expiredRevealStorage.store.has("s1p_app_sid"), false);
  assert.ok(expiredRevealDoc.table.querySelector(".locked"));
  const expiredRevealNotice = expiredRevealDoc.doc.getElementById("s1p-thread-api-notice");
  assert.ok(expiredRevealNotice);
  assert.match(expiredRevealNotice.textContent, /App 登录已过期/);
  const expiredRevealLoginBtn = expiredRevealNotice.querySelector(
    ".s1p-thread-api-login-btn"
  );
  assert.ok(expiredRevealLoginBtn);
  assert.equal(expiredRevealLoginBtn.textContent, "重新登录");
  assert.match(expiredRevealNotice.textContent, /重新登录/);

  // Discuz blocked floor without td.t_f: uses .pct/.pcb wrapper.
  s1pThreadApiFallback.resetState();
  const pctDoc = new FakeDocument();
  const pctWp = pctDoc.createElement("div");
  pctWp.id = "wp";
  const pctPostlist = pctDoc.createElement("div");
  pctPostlist.id = "postlist";
  const pctTable = pctDoc.createElement("table");
  pctTable.id = "pid69739281";
  pctTable.className = "plhin";
  const pctTbody = pctDoc.createElement("tbody");
  const pctTr = pctDoc.createElement("tr");
  const pctPls = pctDoc.createElement("td");
  pctPls.className = "pls";
  const pctPlc = pctDoc.createElement("td");
  pctPlc.className = "plc";
  const pctPi = pctDoc.createElement("div");
  pctPi.className = "pi";
  const pctStrong = pctDoc.createElement("strong");
  pctStrong.textContent = "楼主";
  pctPi.appendChild(pctStrong);
  const pct = pctDoc.createElement("div");
  pct.className = "pct";
  const pcb = pctDoc.createElement("div");
  pcb.className = "pcb";
  const pctLocked = pctDoc.createElement("div");
  pctLocked.className = "locked";
  pctLocked.textContent = "提示: 作者被禁止或删除 内容自动屏蔽";
  pcb.appendChild(pctLocked);
  pct.appendChild(pcb);
  pctPlc.appendChild(pctPi);
  pctPlc.appendChild(pct);
  pctTr.appendChild(pctPls);
  pctTr.appendChild(pctPlc);
  pctTbody.appendChild(pctTr);
  pctTable.appendChild(pctTbody);
  pctPostlist.appendChild(pctTable);
  pctWp.appendChild(pctPostlist);
  pctDoc.body.appendChild(pctWp);
  const refreshedPostTables = [];
  const pctResult = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: pctDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
    refreshPostTables: (postTables) => refreshedPostTables.push(...postTables),
  });
  assert.equal(pctResult.status, "revealed");
  const pcbRevealed = pcb.querySelector(".s1p-thread-api-revealed");
  assert.ok(pcbRevealed);
  assert.deepEqual(refreshedPostTables, [pctTable]);
  assert.ok(pcbRevealed.classList.contains("t_fsz"));
  const pcbTd = pcbRevealed.querySelector("td.t_f");
  assert.ok(pcbTd);
  assert.equal(pcbTd.id, "postmessage_69739281");
  assert.equal(pcb.querySelector(".locked"), null);
  assert.ok(pctTable.querySelector(".s1p-thread-api-badge"));
  const pctRestore = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: {
      enableGeneralSettings: true,
      restoreBlockedContent: false,
    },
    doc: pctDoc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "sid" }),
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(pctRestore.status, "restored");
  assert.ok(pcb.querySelector(".locked"));
  assert.equal(pcb.querySelector(".s1p-thread-api-revealed"), null);

  // Login state and logout clear both new and legacy sid keys.
  const logoutStorage = createMemoryStorage({
    s1p_app_sid: "sid-new",
    app_sid: "sid-legacy",
  });
  const logoutModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => null,
    showMessage: () => {},
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => null,
    getLocation: () => createThreadLocation(1),
    getStorage: () => logoutStorage,
    getFetch: () => createFakeFetch(),
  });
  assert.equal(logoutModule.isLoggedIn(), true);
  const logoutResult = logoutModule.logout();
  assert.equal(logoutResult.cleared, true);
  assert.equal(logoutStorage.store.has("s1p_app_sid"), false);
  assert.equal(logoutStorage.store.has("app_sid"), false);
  assert.equal(logoutModule.isLoggedIn(), false);

  // Logout restores previously revealed floors and clears login state.
  s1pThreadApiFallback.resetState();
  const logoutRestoreDoc = createLockedThreadDocument();
  const logoutRestoreStorage = createMemoryStorage({ app_sid: "sid-logout" });
  const logoutRestoreReveal = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: logoutRestoreDoc.doc,
    locationLike: createThreadLocation(1),
    storage: logoutRestoreStorage,
    fetchImpl: createFakeFetch(),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(logoutRestoreReveal.status, "revealed");
  const logoutRestoreResult = s1pThreadApiFallback.logout({
    doc: logoutRestoreDoc.doc,
    storage: logoutRestoreStorage,
  });
  assert.equal(logoutRestoreResult.cleared, true);
  assert.equal(logoutRestoreResult.restoredCount, 1);
  assert.ok(logoutRestoreDoc.table.querySelector(".locked"));
  assert.equal(
    logoutRestoreDoc.table.querySelector(".s1p-thread-api-revealed"),
    null
  );
  assert.equal(
    logoutRestoreDoc.table.querySelector(".s1p-thread-api-badge"),
    null
  );
  assert.equal(logoutRestoreStorage.store.has("app_sid"), false);
  assert.equal(logoutRestoreStorage.store.has("s1p_app_sid"), false);

  // Logout invalidates an in-flight reveal before its fetch resolves.
  s1pThreadApiFallback.resetState();
  const logoutRaceDoc = createLockedThreadDocument();
  const logoutRaceStorage = createMemoryStorage({ app_sid: "sid-race" });
  let logoutRaceStartedResolve;
  const logoutRaceStarted = new Promise((resolve) => {
    logoutRaceStartedResolve = resolve;
  });
  let resolveLogoutRaceFetch;
  const logoutRaceFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      logoutRaceStartedResolve();
      return new Promise((resolve) => {
        resolveLogoutRaceFetch = () =>
          resolve(
            jsonResponse({
              success: true,
              code: 200,
              message: "",
              data: {
                totalCount: 108,
                pageNo: 1,
                pageSize: 40,
                list: makePosts(40).map((post, index) =>
                  index === 0
                    ? { ...post, message: "<p>登出后不应还原</p>" }
                    : post
                ),
              },
            })
          );
      });
    }
    return createFakeFetch()(url, options);
  };
  const logoutRacePromise = s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: logoutRaceDoc.doc,
    locationLike: createThreadLocation(1),
    storage: logoutRaceStorage,
    fetchImpl: logoutRaceFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  await logoutRaceStarted;
  s1pThreadApiFallback.logout({
    doc: logoutRaceDoc.doc,
    storage: logoutRaceStorage,
  });
  resolveLogoutRaceFetch();
  const logoutRaceResult = await logoutRacePromise;
  assert.equal(logoutRaceResult.status, "skipped");
  assert.equal(logoutRaceResult.reason, "auth_changed");
  assert.ok(logoutRaceDoc.table.querySelector(".locked"));
  assert.equal(
    logoutRaceDoc.table.querySelector(".s1p-thread-api-revealed"),
    null
  );
  assert.equal(logoutRaceStorage.store.has("app_sid"), false);

  // Stale expired whole-page response cannot clear a freshly saved sid.
  s1pThreadApiFallback.resetState();
  const staleExpireDoc = createThreadDocument();
  const staleExpireStorage = createMemoryStorage({
    s1p_app_sid: "old-expired-sid",
    app_sid: "old-expired-legacy",
  });
  let staleExpireMobileStartedResolve;
  const staleExpireMobileStarted = new Promise((resolve) => {
    staleExpireMobileStartedResolve = resolve;
  });
  let resolveStaleExpireMobile;
  const staleExpireFetch = async (url, options) => {
    const urlText = String(url);
    if (urlText.endsWith("/2b/api/app/thread/page")) {
      return jsonResponse({ success: false, code: 503, message: "请先登录..." });
    }
    if (urlText.includes("/2b/api/mobile/index.php")) {
      staleExpireMobileStartedResolve();
      return new Promise((resolve) => {
        resolveStaleExpireMobile = () =>
          resolve(
            jsonResponse({
              Version: "4",
              Variables: {
                thread: { tid: "2282947", subject: "旧请求", replies: "108" },
                ppp: "40",
                postlist: makePosts(40),
              },
            })
          );
      });
    }
    return createFakeFetch()(url, options);
  };
  const staleExpirePromise = s1pThreadApiFallback.ensureFallback({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: staleExpireDoc.doc,
    locationLike: createThreadLocation(1),
    storage: staleExpireStorage,
    fetchImpl: staleExpireFetch,
    sanitizeHtml: createSafeSanitizer(),
  });
  await staleExpireMobileStarted;
  staleExpireStorage.setItem("s1p_app_sid", "fresh-sid");
  s1pThreadApiFallback.resetState();
  resolveStaleExpireMobile();
  const staleExpireResult = await staleExpirePromise;
  assert.equal(staleExpireResult.status, "skipped");
  assert.equal(staleExpireResult.reason, "stale_run");
  assert.equal(staleExpireStorage.getItem("s1p_app_sid"), "fresh-sid");
  const staleExpireNotice = staleExpireDoc.doc.getElementById(
    "s1p-thread-api-notice"
  );
  assert.equal(
    staleExpireNotice ? /App 登录已过期/.test(staleExpireNotice.textContent) : false,
    false
  );

  // In-flight expired reveal after fresh login cannot clear the new sid or show notice.
  s1pThreadApiFallback.resetState();
  const staleRevealExpireDoc = createLockedThreadDocument();
  const staleRevealExpireStorage = createMemoryStorage({
    s1p_app_sid: "old-reveal-sid",
    app_sid: "old-reveal-legacy",
  });
  let staleRevealStartedResolve;
  const staleRevealStarted = new Promise((resolve) => {
    staleRevealStartedResolve = resolve;
  });
  let resolveStaleRevealExpire;
  const staleRevealExpireFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      staleRevealStartedResolve();
      return new Promise((resolve) => {
        resolveStaleRevealExpire = () =>
          resolve(
            jsonResponse({ success: false, code: 503, message: "请先登录..." })
          );
      });
    }
    return createFakeFetch()(url, options);
  };
  const staleRevealExpirePromise = s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: staleRevealExpireDoc.doc,
    locationLike: createThreadLocation(1),
    storage: staleRevealExpireStorage,
    fetchImpl: staleRevealExpireFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  await staleRevealStarted;
  staleRevealExpireStorage.setItem("s1p_app_sid", "fresh-reveal-sid");
  resolveStaleRevealExpire();
  const staleRevealExpireResult = await staleRevealExpirePromise;
  assert.equal(staleRevealExpireResult.status, "skipped");
  assert.equal(staleRevealExpireResult.reason, "auth_changed");
  assert.equal(
    staleRevealExpireStorage.getItem("s1p_app_sid"),
    "fresh-reveal-sid"
  );
  assert.equal(staleRevealExpireDoc.doc.getElementById("s1p-thread-api-notice"), null);
  assert.ok(staleRevealExpireDoc.table.querySelector(".locked"));

  // Module login state reflects expiry clearing.
  const expiryStateStorage = createMemoryStorage({
    s1p_app_sid: "expire-state-sid",
    app_sid: "expire-state-legacy",
  });
  const expiryStateModule = createThreadApiFallbackModule({
    sanitizeHtmlFragment: createSafeSanitizer(),
    createAdvancedConfirmationModal: () => null,
    showMessage: () => {},
    getSettings: () => ({ enableGeneralSettings: true }),
    getDocument: () => null,
    getLocation: () => createThreadLocation(1),
    getStorage: () => expiryStateStorage,
    getFetch: () =>
      createFakeFetch({
        appPageError: { success: false, code: 503, message: "请先登录..." },
      }),
  });
  assert.equal(expiryStateModule.isLoggedIn(), true);
  const expiryStateDoc = createLockedThreadDocument();
  const expiryStateResult = await expiryStateModule.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: expiryStateDoc.doc,
    locationLike: createThreadLocation(1),
    storage: expiryStateStorage,
    fetchImpl: createFakeFetch({
      appPageError: { success: false, code: 503, message: "请先登录..." },
    }),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.equal(expiryStateResult.reason, "app_login_expired");
  assert.equal(expiryStateModule.isLoggedIn(), false);
  assert.equal(expiryStateStorage.store.has("s1p_app_sid"), false);
  assert.equal(expiryStateStorage.store.has("app_sid"), false);

  // Successful re-login clears expired notice even when reveal yields no posts.
  s1pThreadApiFallback.resetState();
  const reloginNoticeDoc = createLockedThreadDocument();
  await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: reloginNoticeDoc.doc,
    locationLike: createThreadLocation(1),
    storage: createMemoryStorage({ app_sid: "expired-notice-sid" }),
    fetchImpl: createFakeFetch({
      appPageError: { success: false, code: 503, message: "请先登录..." },
    }),
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
  });
  assert.ok(reloginNoticeDoc.doc.getElementById("s1p-thread-api-notice"));
  const reloginStorage = createMemoryStorage({ s1p_app_sid: "fresh-relogin-sid" });
  const reloginFetch = async (url, options) => {
    if (String(url).endsWith("/2b/api/app/thread/page")) {
      return jsonResponse({
        success: true,
        code: 200,
        message: "",
        data: {
          totalCount: 108,
          pageNo: 1,
          pageSize: 40,
          list: makePosts(40, 1000),
        },
      });
    }
    return createFakeFetch()(url, options);
  };
  const reloginReveal = await s1pThreadApiFallback.revealBlockedPosts({
    settingsSnapshot: { enableGeneralSettings: true },
    doc: reloginNoticeDoc.doc,
    locationLike: createThreadLocation(1),
    storage: reloginStorage,
    fetchImpl: reloginFetch,
    sanitizeHtml: createSafeSanitizer(),
    setSanitizedIconHtml: () => {},
    force: true,
  });
  assert.equal(reloginReveal.status, "skipped");
  assert.equal(reloginNoticeDoc.doc.getElementById("s1p-thread-api-notice"), null);

  // Wiring check: applyInterfaceCustomizations invokes both fallback paths.
  assert.match(
    sourceCode,
    /s1pThreadApiFallback\s*\.ensureFallback\(\{ settingsSnapshot: settings \}\)/m
  );
  assert.match(
    sourceCode,
    /s1pThreadApiFallback\s*\.revealBlockedPosts\(\{ settingsSnapshot: settings \}\)/m
  );
  assert.equal(typeof applyInterfaceCustomizations, "function");
  assert.match(sourceCode, /id="s1p-restoreBlockedContent"/);
  assert.match(sourceCode, /data-setting="restoreBlockedContent"/);
  assert.match(sourceCode, />还原屏蔽内容</);
  assert.match(sourceCode, /id="s1p-thread-api-login-btn"/);
  assert.match(
    sourceCode,
    /target\.closest\?\.\("#s1p-thread-api-login-btn"\)/
  );
  assert.match(sourceCode, /openThreadApiLogin\(\{/);
  assert.match(sourceCode, /id="s1p-thread-api-logout-btn"/);
  assert.match(sourceCode, /id="s1p-thread-api-login-status"/);
  assert.match(sourceCode, /id="s1p-restore-blocked-content-help-btn"/);
  assert.match(sourceCode, /id="s1p-hide-system-blocked-posts-help-btn"/);
  assert.match(sourceCode, /restore-blocked-content-help/);
  assert.match(sourceCode, /hide-system-blocked-posts-help/);
  assert.match(sourceCode, /RESTORE_BLOCKED_CONTENT_HELP_TOOLTIP_CONFIG/);
  assert.match(sourceCode, /HIDE_SYSTEM_BLOCKED_POSTS_HELP_TOOLTIP_CONFIG/);
  assert.equal(
    /openThreadApiLogin: \(\.\.\.args\) => openThreadApiLogin\?\.\(\.\.\.args\)/.test(
      sourceCode
    ),
    false,
    "UI 库不应把缺失的登录回调包装成恒为 function。"
  );

  console.log(
    "[thread-api-fallback] trigger, in-place reveal, settings, login prompt, App/mobile render, failure preservation, pagination, and login storage tests verified."
  );
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
