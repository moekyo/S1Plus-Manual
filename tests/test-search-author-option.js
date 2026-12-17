#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const { createHarness } = require("./s1plus-test-helpers");

class FakeClassList {
  constructor() {
    this.tokens = new Set();
  }

  add(...tokens) {
    tokens.forEach((token) => this.tokens.add(String(token)));
  }

  remove(...tokens) {
    tokens.forEach((token) => this.tokens.delete(String(token)));
  }

  contains(token) {
    return this.tokens.has(String(token));
  }
}

const matchesSimpleSelector = (node, selector) => {
  const normalized = String(selector || "").trim();
  if (!normalized) return false;
  if (normalized === "*") return true;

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

  if (normalized.startsWith("#")) {
    return node.id === normalized.slice(1);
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
    this.classList = new FakeClassList();
    this.attributes = new Map();
    this.listeners = new Map();
    this.id = "";
    this.name = "";
    this.type = "";
    this.href = "";
    this.value = "";
    this.method = "";
    this.action = "";
    this.focused = false;
    this._textContent = "";
  }

  get parentElement() {
    return this.parentNode instanceof FakeNode ? this.parentNode : null;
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
  }

  getAttribute(name) {
    const normalizedName = String(name);
    return this.attributes.has(normalizedName)
      ? this.attributes.get(normalizedName)
      : null;
  }

  removeAttribute(name) {
    this.attributes.delete(String(name));
  }

  appendChild(child) {
    if (child.parentNode) {
      child.parentNode.removeChild(child);
    }
    this.children.push(child);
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

  addEventListener(type, listener, options) {
    if (typeof listener !== "function") return;
    const capture = Boolean(
      options === true || (options && options.capture === true)
    );
    const eventType = String(type);
    const entries = this.listeners.get(eventType) || [];
    entries.push({ listener, capture });
    this.listeners.set(eventType, entries);
  }

  removeEventListener() {}

  focus() {
    this.focused = true;
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  closest(selector) {
    let current = this;
    while (current) {
      if (matchesSimpleSelector(current, selector)) {
        return current;
      }
      current = current.parentNode;
    }
    return null;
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

  dispatchEvent(event) {
    const nextEvent = event || {};
    if (!nextEvent.target) {
      nextEvent.target = this;
    }
    const path = [];
    let node = this;
    while (node) {
      path.push(node);
      node = node.parentNode;
    }

    const invoke = (currentNode, capture) => {
      const entries = currentNode.listeners.get(nextEvent.type) || [];
      for (const entry of entries) {
        if (entry.capture !== capture) continue;
        if (nextEvent.immediatePropagationStopped) break;
        entry.listener.call(currentNode, nextEvent);
      }
    };

    for (let index = path.length - 1; index >= 0; index -= 1) {
      invoke(path[index], true);
      if (
        nextEvent.propagationStopped ||
        nextEvent.immediatePropagationStopped
      ) {
        return !nextEvent.defaultPrevented;
      }
    }
    for (let index = 0; index < path.length; index += 1) {
      invoke(path[index], false);
      if (
        nextEvent.propagationStopped ||
        nextEvent.immediatePropagationStopped
      ) {
        break;
      }
    }
    return !nextEvent.defaultPrevented;
  }
}

class FakeDocument {
  constructor() {
    this.body = new FakeNode("body", this);
    this.documentElement = this.body;
    this.activeElement = this.body;
    this.title = "";
    this.submittedForms = [];
  }

  createElement(tagName) {
    const node = new FakeNode(tagName, this);
    if (String(tagName).toLowerCase() === "form") {
      node.submit = () => {
        node.submitCalls = (node.submitCalls || 0) + 1;
        node.submittedWhileConnected = Boolean(node.parentNode);
        this.submittedForms.push(node);
      };
    }
    return node;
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

const createEvent = (type, target) => ({
  type,
  target,
  defaultPrevented: false,
  propagationStopped: false,
  immediatePropagationStopped: false,
  preventDefault() {
    this.defaultPrevented = true;
  },
  stopPropagation() {
    this.propagationStopped = true;
  },
  stopImmediatePropagation() {
    this.immediatePropagationStopped = true;
    this.propagationStopped = true;
  },
});

const createNativeLink = (doc, label, rel, selected = false) => {
  const link = doc.createElement("a");
  link.href = "javascript:;";
  link.textContent = label;
  link.setAttribute("rel", rel);
  if (selected) {
    link.classList.add("curtype");
  }
  return link;
};

const createMenu = (doc, withSelected = true) => {
  const menu = doc.createElement("ul");
  menu.id = "scbar_type_menu";
  const forumItem = doc.createElement("li");
  const forumLink = createNativeLink(doc, "帖子", "forum", withSelected);
  forumItem.appendChild(forumLink);
  menu.appendChild(forumItem);
  const userItem = doc.createElement("li");
  const userLink = createNativeLink(doc, "用户", "user");
  userItem.appendChild(userLink);
  menu.appendChild(userItem);
  return { menu, forumLink, userLink };
};

const getFormFields = (form) => {
  const fields = {};
  form.children.forEach((child) => {
    if (child.tagName === "INPUT") {
      fields[child.name] = child.value;
    }
  });
  return fields;
};

const waitForTimeout = (ms = 10) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const run = async () => {
  const { sandbox, hooks } = createHarness({
    hookErrorMessage: "未能从 S1Plus.js 暴露搜索栏作者主题选项测试钩子。",
  });
  const {
    initializeS1pSearchAuthorTypeOption,
    applyInterfaceCustomizations,
    getSettings,
    saveSettings,
  } = hooks;
  assert.equal(typeof initializeS1pSearchAuthorTypeOption, "function");
  assert.equal(typeof applyInterfaceCustomizations, "function");

  const originalSandboxSetTimeout = sandbox.setTimeout;
  sandbox.setTimeout = (callback, delay = 0) => {
    if (Number(delay) >= 50) {
      return 0;
    }
    return originalSandboxSetTimeout(callback, delay);
  };
  const getErrorToast = () => {
    const root = document.getElementById("s1p-global-toast-root");
    if (!root) return null;
    return (
      root.children.find((child) => {
        const className = String(child.className || "");
        return (
          className.includes("s1p-toast-notification") &&
          className.includes("error")
        );
      }) || null
    );
  };

  const document = new FakeDocument();
  const form = document.createElement("form");
  form.id = "scbar_form";
  form.setAttribute("target", "_blank");
  const modInput = document.createElement("input");
  modInput.type = "hidden";
  modInput.id = "scbar_mod";
  modInput.name = "mod";
  modInput.value = "forum";
  form.appendChild(modInput);
  const formhashInput = document.createElement("input");
  formhashInput.type = "hidden";
  formhashInput.name = "formhash";
  formhashInput.setAttribute("name", "formhash");
  formhashInput.value = "abc123";
  form.appendChild(formhashInput);
  const searchInput = document.createElement("input");
  searchInput.id = "scbar_txt";
  form.appendChild(searchInput);
  document.body.appendChild(form);

  const typeLabel = document.createElement("a");
  typeLabel.id = "scbar_type";
  typeLabel.textContent = "帖子";
  document.body.appendChild(typeLabel);

  const { menu, forumLink, userLink } = createMenu(document);
  let discuzMenuClicks = 0;
  menu.addEventListener("click", (event) => {
    discuzMenuClicks += 1;
    const anchor =
      typeof event.target?.closest === "function"
        ? event.target.closest("a")
        : null;
    if (anchor) {
      modInput.value = anchor.getAttribute("rel") ?? "undefined-rel";
      typeLabel.textContent = anchor.textContent;
    }
  });
  document.body.appendChild(menu);

  sandbox.document = document;

  assert.equal(initializeS1pSearchAuthorTypeOption(true), true);
  assert.equal(initializeS1pSearchAuthorTypeOption(true), true);

  const authorLink = menu.querySelector("#s1p-search-type-author");
  assert.ok(authorLink, "应添加作者搜索菜单项。");
  assert.equal(authorLink.textContent, "作者");
  assert.equal(authorLink.parentNode.tagName, "LI");
  assert.equal(authorLink.getAttribute("data-s1p-search-author"), "true");
  assert.equal(
    menu.querySelectorAll("a").length,
    3,
    "重复初始化不得追加重复菜单项。"
  );

  const nestedAuthorText = document.createElement("span");
  nestedAuthorText.textContent = "作者";
  authorLink.textContent = "";
  authorLink.appendChild(nestedAuthorText);
  const authorClickEvent = createEvent("click", nestedAuthorText);
  nestedAuthorText.dispatchEvent(authorClickEvent);
  assert.equal(authorClickEvent.defaultPrevented, true);
  assert.equal(authorClickEvent.immediatePropagationStopped, true);
  assert.equal(discuzMenuClicks, 0, "作者点击不得触发 Discuz 菜单处理器。");
  assert.equal(modInput.value, "forum", "作者点击不得改写原生 mod。");
  assert.equal(typeLabel.textContent, "作者");
  assert.equal(authorLink.getAttribute("aria-current"), "true");
  assert.equal(authorLink.classList.contains("curtype"), false);
  assert.equal(forumLink.classList.contains("curtype"), false);
  assert.equal(userLink.classList.contains("curtype"), false);
  assert.equal(menu.style.display, "none");
  assert.equal(searchInput.focused, true);

  discuzMenuClicks = 0;
  const blankClickEvent = createEvent("click", menu);
  menu.dispatchEvent(blankClickEvent);
  assert.equal(blankClickEvent.defaultPrevented, false);
  assert.equal(discuzMenuClicks, 1, "菜单空白点击不应被作者模式拦截。");
  assert.equal(typeLabel.textContent, "作者", "点击菜单空白不得复位模式。");

  searchInput.value = "  alice  ";
  const submitEvent = createEvent("submit", form);
  form.dispatchEvent(submitEvent);
  assert.equal(submitEvent.defaultPrevented, true);
  assert.equal(submitEvent.immediatePropagationStopped, true);
  assert.equal(document.submittedForms.length, 1);
  const firstForm = document.submittedForms[0];
  assert.equal(firstForm.method, "post");
  assert.equal(firstForm.action, "search.php?mod=forum");
  assert.equal(firstForm.getAttribute("target"), "_blank");
  assert.equal(firstForm.getAttribute("accept-charset"), "UTF-8");
  assert.equal(firstForm.style.display, "none");
  assert.equal(firstForm.submittedWhileConnected, true);
  assert.equal(firstForm.submitCalls, 1);
  assert.deepEqual(getFormFields(firstForm), {
    formhash: "abc123",
    srchtxt: "",
    srchuname: "alice",
    searchsubmit: "yes",
    "srchfid[]": "all",
  });
  await waitForTimeout();
  assert.equal(firstForm.parentNode, null, "提交后应移除隐藏表单。");

  discuzMenuClicks = 0;
  const nativeUserClick = createEvent("click", userLink);
  userLink.dispatchEvent(nativeUserClick);
  assert.equal(nativeUserClick.defaultPrevented, false);
  assert.equal(discuzMenuClicks, 1, "原生点击应触发 Discuz 菜单处理器。");
  assert.equal(modInput.value, "user");
  assert.equal(typeLabel.textContent, "用户");
  assert.equal(userLink.classList.contains("curtype"), true);
  assert.equal(forumLink.classList.contains("curtype"), false);
  assert.equal(authorLink.getAttribute("aria-current"), null);
  const nativeSubmitEvent = createEvent("submit", form);
  form.dispatchEvent(nativeSubmitEvent);
  assert.equal(nativeSubmitEvent.defaultPrevented, false);
  assert.equal(document.submittedForms.length, 1);

  const reselectClickEvent = createEvent("click", authorLink);
  authorLink.dispatchEvent(reselectClickEvent);
  searchInput.focused = false;
  searchInput.value = "   ";
  const emptySubmitEvent = createEvent("submit", form);
  form.dispatchEvent(emptySubmitEvent);
  assert.equal(emptySubmitEvent.defaultPrevented, true);
  assert.equal(searchInput.focused, true);
  assert.equal(document.submittedForms.length, 1);

  searchInput.focused = false;
  searchInput.value = "a".repeat(41);
  const overlongSubmitEvent = createEvent("submit", form);
  form.dispatchEvent(overlongSubmitEvent);
  assert.equal(overlongSubmitEvent.defaultPrevented, true);
  assert.equal(searchInput.focused, true);
  assert.equal(searchInput.value.length, 41, "超长用户名不得被静默截断。");
  const overlongToast = getErrorToast();
  assert.ok(overlongToast, "超长用户名应显示错误提示。");
  assert.equal(overlongToast.textContent, "用户名最多 40 个字符");
  assert.equal(document.submittedForms.length, 1);
  overlongToast.remove();

  searchInput.value = "b".repeat(40);
  form.setAttribute("target", "customTarget");
  const boundarySubmitEvent = createEvent("submit", form);
  form.dispatchEvent(boundarySubmitEvent);
  assert.equal(getErrorToast(), null, "成功提交不应显示错误提示。");
  assert.equal(document.submittedForms.length, 2);
  assert.equal(
    getFormFields(document.submittedForms[1]).srchuname,
    "b".repeat(40)
  );
  assert.equal(
    document.submittedForms[1].getAttribute("target"),
    "customTarget"
  );
  form.removeAttribute("target");

  form.removeChild(formhashInput);
  const fallbackFormhash = document.createElement("input");
  fallbackFormhash.type = "hidden";
  fallbackFormhash.name = "formhash";
  fallbackFormhash.setAttribute("name", "formhash");
  fallbackFormhash.value = "fallback789";
  document.body.appendChild(fallbackFormhash);
  searchInput.value = "carol";
  const fallbackSubmitEvent = createEvent("submit", form);
  form.dispatchEvent(fallbackSubmitEvent);
  assert.equal(document.submittedForms.length, 3);
  assert.equal(
    getFormFields(document.submittedForms[2]).formhash,
    "fallback789"
  );
  assert.equal(document.submittedForms[2].getAttribute("target"), "_blank");

  fallbackFormhash.remove();
  searchInput.focused = false;
  const missingFormhashEvent = createEvent("submit", form);
  form.dispatchEvent(missingFormhashEvent);
  assert.equal(missingFormhashEvent.defaultPrevented, true);
  assert.equal(searchInput.focused, true);
  const missingFormhashToast = getErrorToast();
  assert.ok(missingFormhashToast, "缺失 formhash 应显示错误提示。");
  assert.equal(
    missingFormhashToast.textContent,
    "搜索验证信息缺失，请刷新页面后重试"
  );
  assert.equal(document.submittedForms.length, 3);

  form.appendChild(formhashInput);
  formhashInput.value = "abc123";

  const replacementInput = document.createElement("input");
  replacementInput.id = "scbar_txt";
  replacementInput.value = "   ";
  form.removeChild(searchInput);
  form.appendChild(replacementInput);
  const replaceInputEmptyEvent = createEvent("submit", form);
  form.dispatchEvent(replaceInputEmptyEvent);
  assert.equal(replaceInputEmptyEvent.defaultPrevented, true);
  assert.equal(replacementInput.focused, true);
  assert.equal(document.submittedForms.length, 3);
  replacementInput.value = "dave";
  const replaceInputSubmitEvent = createEvent("submit", form);
  form.dispatchEvent(replaceInputSubmitEvent);
  assert.equal(document.submittedForms.length, 4);
  assert.equal(
    getFormFields(document.submittedForms[3]).srchuname,
    "dave"
  );

  const replacement = createMenu(document);
  menu.remove();
  document.body.appendChild(replacement.menu);
  assert.equal(initializeS1pSearchAuthorTypeOption(true), true);
  const replacementAuthorLink = replacement.menu.querySelector(
    "#s1p-search-type-author"
  );
  assert.ok(replacementAuthorLink);
  assert.equal(typeLabel.textContent, "用户");
  assert.equal(replacement.userLink.classList.contains("curtype"), true);
  assert.equal(replacement.forumLink.classList.contains("curtype"), false);
  replacementAuthorLink.dispatchEvent(
    createEvent("click", replacementAuthorLink)
  );
  assert.equal(typeLabel.textContent, "作者");
  replacementInput.value = "erin";
  form.dispatchEvent(createEvent("submit", form));
  assert.equal(document.submittedForms.length, 5);
  assert.equal(
    getFormFields(document.submittedForms[4]).srchuname,
    "erin"
  );

  saveSettings({ ...getSettings(), enableGeneralSettings: false });
  applyInterfaceCustomizations();
  assert.equal(
    replacement.menu.querySelector("#s1p-search-type-author"),
    null,
    "关闭通用设置后应移除作者菜单项。"
  );
  assert.equal(typeLabel.textContent, "用户");
  assert.equal(replacement.userLink.classList.contains("curtype"), true);
  assert.equal(replacement.forumLink.classList.contains("curtype"), false);
  const disabledSubmitEvent = createEvent("submit", form);
  form.dispatchEvent(disabledSubmitEvent);
  assert.equal(disabledSubmitEvent.defaultPrevented, false);

  saveSettings({ ...getSettings(), enableGeneralSettings: true });
  applyInterfaceCustomizations();
  const reenabledAuthorLink = replacement.menu.querySelector(
    "#s1p-search-type-author"
  );
  assert.ok(reenabledAuthorLink);
  const reenabledNativeSubmit = createEvent("submit", form);
  form.dispatchEvent(reenabledNativeSubmit);
  assert.equal(reenabledNativeSubmit.defaultPrevented, false);
  reenabledAuthorLink.dispatchEvent(
    createEvent("click", reenabledAuthorLink)
  );
  assert.equal(replacement.userLink.classList.contains("curtype"), false);
  assert.equal(replacement.forumLink.classList.contains("curtype"), false);
  assert.equal(modInput.value, "user");
  replacementInput.value = "frank";
  form.dispatchEvent(createEvent("submit", form));
  assert.equal(document.submittedForms.length, 6);
  assert.equal(
    getFormFields(document.submittedForms[5]).srchuname,
    "frank"
  );

  const newForm = document.createElement("form");
  newForm.id = "scbar_form";
  newForm.setAttribute("target", "_blank");
  const newModInput = document.createElement("input");
  newModInput.type = "hidden";
  newModInput.id = "scbar_mod";
  newModInput.name = "mod";
  newModInput.value = "forum";
  newForm.appendChild(newModInput);
  const newFormhashInput = document.createElement("input");
  newFormhashInput.type = "hidden";
  newFormhashInput.name = "formhash";
  newFormhashInput.setAttribute("name", "formhash");
  newFormhashInput.value = "newhash";
  newForm.appendChild(newFormhashInput);
  const newSearchInput = document.createElement("input");
  newSearchInput.id = "scbar_txt";
  newForm.appendChild(newSearchInput);
  form.remove();
  document.body.appendChild(newForm);

  assert.equal(initializeS1pSearchAuthorTypeOption(true), true);
  assert.equal(typeLabel.textContent, "帖子");
  assert.equal(replacement.forumLink.classList.contains("curtype"), true);
  assert.equal(replacement.userLink.classList.contains("curtype"), false);
  const formReplacedAuthorLink = replacement.menu.querySelector(
    "#s1p-search-type-author"
  );
  assert.ok(formReplacedAuthorLink);
  formReplacedAuthorLink.dispatchEvent(
    createEvent("click", formReplacedAuthorLink)
  );
  assert.equal(newModInput.value, "forum");
  assert.equal(replacement.forumLink.classList.contains("curtype"), false);
  assert.equal(replacement.userLink.classList.contains("curtype"), false);
  newSearchInput.value = "grace";
  newForm.dispatchEvent(createEvent("submit", newForm));
  assert.equal(newModInput.value, "forum");
  assert.equal(document.submittedForms.length, 7);
  assert.deepEqual(getFormFields(document.submittedForms[6]), {
    formhash: "newhash",
    srchtxt: "",
    srchuname: "grace",
    searchsubmit: "yes",
    "srchfid[]": "all",
  });

  console.log(
    "[search-author-option] settings wiring, propagation, validation, fallback, rebinding, and native-restore tests verified."
  );
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
