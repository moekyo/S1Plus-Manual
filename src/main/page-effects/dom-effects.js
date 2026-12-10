import { isSafeUrlAttributeValue } from "../../shared/sanitize.js";
import { isObjectRecord, normalizeNumericId } from "../../shared/utils.js";

export const getPostTableById = (postId) => {
  const normalizedPostId = normalizeNumericId(postId);
  return normalizedPostId ? document.getElementById(`pid${normalizedPostId}`) : null;
};
const PLAIN_URL_REGEX = /\b(?:https?:\/\/|www\.)[^\s<>"']*/gi;
const URL_DETECTOR_REGEX = /(?:https?:\/\/|www\.)/i;
const PLAIN_URL_TRAILING_PUNCTUATION_REGEX = /[.,!?;:，。！？；：、]/u;
const PLAIN_URL_AUTOLINK_CLASS_NAME = "s1p-autolink-url";
const PLAIN_URL_AUTOLINK_DATA_VALUE = "url";
const PLAIN_URL_AUTOLINK_FALLBACK_ROOT_IDS = ["postlist", "ct"];
const PLAIN_URL_AUTOLINK_SKIP_SELECTOR = [
  ".s1p-fullscreen-modal",
  "a",
  "script",
  "style",
  "textarea",
  "input",
  "button",
  "select",
  "option",
  "code",
  "pre",
  ".s1p-modal",
  ".s1p-confirm-modal",
  "[contenteditable='true']",
  ".tedt",
  ".edt",
].join(", ");
const AUTO_LINKED_URL_ANCHOR_SELECTOR =
  'a.s1p-autolink-url[data-s1p-autolink="url"], a.s1p-autolink-bilibili[data-s1p-autolink="bilibili"]';
const OPEN_IN_NEW_TAB_THREAD_LIST_SCOPE_SELECTOR = "#threadlist";
const OPEN_IN_NEW_TAB_NOTIFICATION_SCOPE_SELECTOR = ".xld.xlda";
const OPEN_IN_NEW_TAB_NAV_SCOPE_SELECTOR =
  "#nv, #mu, #um, #hd, .s1p-nav-overflow-menu, .s1p-nav-search-popover";
const OPEN_IN_NEW_TAB_THREAD_DETAIL_SCOPE_SELECTOR =
  '#postlist table[id^="pid"]';
export const OPEN_IN_NEW_TAB_CONTROL_CONFIGS = [
  {
    key: "threadList",
    backgroundKey: "threadListInBackground",
    label: "帖子/消息链接",
  },
  {
    key: "progress",
    backgroundKey: "progressInBackground",
    label: "阅读进度跳转",
  },
  {
    key: "nav",
    backgroundKey: "navInBackground",
    label: "顶部导航/菜单链接",
  },
  {
    key: "threadDetail",
    backgroundKey: "threadDetailInBackground",
    label: "帖子详情页链接（含自动补链）",
  },
  {
    key: "postContentLinks",
    backgroundKey: "postContentLinksInBackground",
    label: "其他论坛链接",
  },
];
const OPEN_IN_NEW_TAB_PRIMARY_KEYS = [
  ...OPEN_IN_NEW_TAB_CONTROL_CONFIGS.map((config) => config.key),
];
const OPEN_IN_NEW_TAB_LINK_TYPE_PRIORITY = [
  {
    type: "progress_jump",
    matches: (anchor) =>
      anchor.classList.contains("s1p-progress-jump-btn") &&
      Boolean(anchor.closest(OPEN_IN_NEW_TAB_THREAD_LIST_SCOPE_SELECTOR)),
  },
  {
    type: "thread_list",
    matches: (anchor) =>
      Boolean(anchor.closest(OPEN_IN_NEW_TAB_THREAD_LIST_SCOPE_SELECTOR)),
  },
  {
    type: "notification",
    matches: (anchor) =>
      Boolean(anchor.closest(OPEN_IN_NEW_TAB_NOTIFICATION_SCOPE_SELECTOR)),
  },
  {
    type: "header",
    matches: (anchor) =>
      Boolean(anchor.closest(OPEN_IN_NEW_TAB_NAV_SCOPE_SELECTOR)),
  },
  {
    type: "thread_detail",
    matches: (anchor) =>
      Boolean(anchor.closest(OPEN_IN_NEW_TAB_THREAD_DETAIL_SCOPE_SELECTOR)),
  },
];
const OPEN_IN_NEW_TAB_POST_TOOLBAR_SCOPE_SELECTOR =
  ".s1p-authi-actions-wrapper";
const OPEN_IN_NEW_TAB_EXCLUDED_SCOPE_SELECTOR =
  [
    ".s1p-fullscreen-modal",
    ".s1p-modal",
    ".s1p-confirm-modal",
    ".s1p-options-menu",
    ".s1p-tag-popover",
    OPEN_IN_NEW_TAB_POST_TOOLBAR_SCOPE_SELECTOR,
    ".pob",
    ".pgs",
    ".pgbtn",
    "#s1p-nav-link",
    "#s1p-nav-sync-btn",
  ].join(", ");
const isLikelyDownloadLink = (anchorElement, hrefValue) => {
  if (!(anchorElement instanceof HTMLAnchorElement)) {
    return false;
  }
  if (anchorElement.hasAttribute("download")) {
    return true;
  }
  const normalizedHref = String(hrefValue || "").trim().toLowerCase();
  if (!normalizedHref) {
    return false;
  }
  if (
    /(?:^|[?&])mod=attachment(?:&|$)/.test(normalizedHref) ||
    /(?:^|[?&])(?:action|op|do)=download(?:&|$)/.test(normalizedHref) ||
    /(?:^|\/)attachment\.php(?:[?#]|$)/.test(normalizedHref)
  ) {
    return true;
  }
  try {
    const parsedUrl = new URL(anchorElement.href || hrefValue, window.location.origin);
    const pathname = String(parsedUrl.pathname || "").toLowerCase();
    if (pathname.endsWith("/attachment.php") || pathname === "/attachment.php") {
      return true;
    }
    const mod = String(parsedUrl.searchParams.get("mod") || "").toLowerCase();
    if (mod === "attachment") {
      return true;
    }
    const action = String(parsedUrl.searchParams.get("action") || "").toLowerCase();
    if (action === "download") {
      return true;
    }
    const op = String(parsedUrl.searchParams.get("op") || "").toLowerCase();
    if (op === "download") {
      return true;
    }
    const doParam = String(parsedUrl.searchParams.get("do") || "").toLowerCase();
    return doParam === "download";
  } catch (e) {
    return false;
  }
};
const isLikelyLogoutLink = (anchorElement, hrefValue) => {
  if (!(anchorElement instanceof HTMLAnchorElement)) {
    return false;
  }
  const normalizedHref = String(hrefValue || "").trim().toLowerCase();
  if (!normalizedHref) {
    return false;
  }
  if (
    /(?:^|[?&])mod=logging(?:&|$)/.test(normalizedHref) &&
    /(?:^|[?&])action=logout(?:&|$)/.test(normalizedHref)
  ) {
    return true;
  }
  try {
    const parsedUrl = new URL(anchorElement.href || hrefValue, window.location.origin);
    if (parsedUrl.origin !== window.location.origin) {
      return false;
    }
    const pathname = String(parsedUrl.pathname || "").toLowerCase();
    const mod = String(parsedUrl.searchParams.get("mod") || "").toLowerCase();
    const action = String(parsedUrl.searchParams.get("action") || "").toLowerCase();
    const op = String(parsedUrl.searchParams.get("op") || "").toLowerCase();
    const doParam = String(parsedUrl.searchParams.get("do") || "").toLowerCase();
    if (mod === "logging" && action === "logout") {
      return true;
    }
    if (pathname.endsWith("/member.php") || pathname === "/member.php") {
      return action === "logout" || op === "logout" || doParam === "logout";
    }
    return false;
  } catch (e) {
    return false;
  }
};

export const createDomEffectsModule = ({
  setSanitizedIconHtml,
  OPEN_IN_NEW_TAB_RULE_BY_LINK_TYPE,
  TOOLBAR_ICONS,
  registerBackgroundOpenThreadHintForUrl,
  updatePostImageButtonState,
  isPrimaryUnmodifiedClick,
  getSettings,
}) => {
  const renameAuthorLinks = (scopeRoots = null) => {
    const roots = Array.isArray(scopeRoots)
      ? scopeRoots.filter((root) => root instanceof Element)
      : scopeRoots instanceof Element
        ? [scopeRoots]
        : [];
    const forEachScopedMatch = (selector, callback) => {
      if (roots.length === 0) {
        document.querySelectorAll(selector).forEach(callback);
        return;
      }
      const visited = new Set();
      roots.forEach((root) => {
        if (root.matches(selector) && !visited.has(root)) {
          visited.add(root);
          callback(root);
        }
        root.querySelectorAll(selector).forEach((node) => {
          if (visited.has(node)) return;
          visited.add(node);
          callback(node);
        });
      });
    };

    forEachScopedMatch("div.authi a, .s1p-authi-actions-wrapper a", (link) => {
      if (link.classList.contains("s1p-toolbar-icon-btn")) return; // 已处理过
      const linkText = link.textContent.trim();
      if (
        (linkText === "只看该作者" || linkText === "只看该用户") &&
        String(link.getAttribute("href") || "").includes("authorid=")
      ) {
        link.classList.add("s1p-toolbar-icon-btn", "s1p-has-tooltip");
        setSanitizedIconHtml(link, TOOLBAR_ICONS.viewAuthor);
        link.dataset.fullTag = "只看该用户";
        link.removeAttribute("title");
      } else if (linkText === "显示全部楼层") {
        link.classList.add("s1p-toolbar-icon-btn", "s1p-has-tooltip");
        setSanitizedIconHtml(link, TOOLBAR_ICONS.showAll);
        link.dataset.fullTag = "显示全部楼层";
        link.removeAttribute("title");
      } else if (linkText.includes("倒序")) {
        link.classList.add("s1p-toolbar-icon-btn", "s1p-has-tooltip");
        setSanitizedIconHtml(link, TOOLBAR_ICONS.sortDesc);
        link.dataset.fullTag = linkText;
        link.removeAttribute("title");
      } else if (linkText.includes("正序")) {
        link.classList.add("s1p-toolbar-icon-btn", "s1p-has-tooltip");
        setSanitizedIconHtml(link, TOOLBAR_ICONS.sortAsc);
        link.dataset.fullTag = linkText;
        link.removeAttribute("title");
      }
    });
  };

  // 论坛 lazyload 先把占位 div 插在 img 前面，图片 onload 时用
  // img.previousSibling 把它删掉。如果 S1Plus 先包装了 img（占位 div 已经插好），
  // 论坛删到的就会变成「显示图片」按钮，占位 div 则永远留在页面上。
  const S1P_FORUM_LAZYLOAD_PLACEHOLDER_STYLE_HINT = "loading.gif";
  const moveForumLazyloadPlaceholderIntoContainer = (container, targetElement) => {
    const candidate = container.previousElementSibling;
    if (
      !candidate ||
      candidate.nodeName !== "DIV" ||
      String(candidate.getAttribute("style") || "").indexOf(
        S1P_FORUM_LAZYLOAD_PLACEHOLDER_STYLE_HINT
      ) < 0
    ) {
      return false;
    }
    container.insertBefore(candidate, targetElement);
    return true;
  };

  // 取消「默认隐藏帖子图片」时，把容器里的占位 div 放回图片前面，
  // 让论坛 onload 的 removeChild(img.previousSibling) 仍然删到占位 div。
  const restoreForumLazyloadPlaceholderOnTeardown = (
    container,
    originalElement
  ) => {
    const forumPlaceholder = container.querySelector(
      `div[style*="${S1P_FORUM_LAZYLOAD_PLACEHOLDER_STYLE_HINT}"]`
    );
    if (!forumPlaceholder || forumPlaceholder.parentNode !== container) {
      return false;
    }
    container.parentNode.insertBefore(forumPlaceholder, originalElement);
    return true;
  };

  /*__S1P_TEST_HOOK_22__*/

  // [MODIFIED] 图片隐藏功能的核心逻辑 (支持实时切换)
  const applyImageHiding = (postTables = null) => {
    const settings = getSettings();
    const shouldHideImagesByDefault =
      settings.enableGeneralSettings === true &&
      settings.hideImagesByDefault === true;
    const targetPostTables = Array.isArray(postTables)
      ? postTables.filter((table) => table instanceof Element)
      : null;
    const collectBySelector = (selector) => {
      if (!targetPostTables) {
        return Array.from(document.querySelectorAll(selector));
      }
      const nodes = [];
      targetPostTables.forEach((table) => {
        if (table.matches(selector)) {
          nodes.push(table);
        }
        nodes.push(...table.querySelectorAll(selector));
      });
      return nodes;
    };

    // 如果功能未开启，则移除所有包装和占位符
    if (!shouldHideImagesByDefault) {
      collectBySelector(".s1p-image-container").forEach((container) => {
        const originalElement =
          container.querySelector("img.zoom")?.closest("a") ||
          container.querySelector("img.zoom");
        if (originalElement) {
          container.parentNode.insertBefore(originalElement, container);
          // 容器里可能还停着论坛的 lazyload 占位 div（见上方迁移）。取消隐藏时要把它
          // 放回图片前面，否则论坛 onload 的 removeChild(previousSibling) 会删错节点。
          restoreForumLazyloadPlaceholderOnTeardown(container, originalElement);
        }
        container.remove();
      });
      return;
    }

    // 步骤 1: 遍历所有帖子图片，确保它们都被容器包裹并绑定切换事件
    collectBySelector("div.t_fsz img.zoom").forEach((img) => {
      if (img.closest(".s1p-image-container")) return; // 如果已被包裹，则跳过

      const targetElement = img.closest("a") || img;
      const container = document.createElement("div");
      container.className = "s1p-image-container";

      const placeholder = document.createElement("span");
      placeholder.className = "s1p-image-placeholder";
      // 初始文本不重要，会在步骤2中被正确设置
      placeholder.textContent = "图片处理中...";

      targetElement.parentNode.insertBefore(container, targetElement);
      container.appendChild(placeholder);
      container.appendChild(targetElement);
      moveForumLazyloadPlaceholderIntoContainer(container, targetElement);

      placeholder.addEventListener("click", (e) => {
        e.preventDefault();
        const isHidden = container.classList.toggle("hidden");

        if (isHidden) {
          placeholder.textContent = "显示图片";
          delete container.dataset.manualShow;
        } else {
          placeholder.textContent = "隐藏图片";
          container.dataset.manualShow = "true";
        }

        const postContainer = container.closest("table.plhin");
        if (postContainer) {
          updatePostImageButtonState(postContainer);
        }
      });
    });

    // 步骤 2: 根据当前设置和图片状态，同步所有容器的 class 和占位符文本
    collectBySelector(".s1p-image-container").forEach((container) => {
      const placeholder = container.querySelector(".s1p-image-placeholder");
      if (!placeholder) return;

      const shouldBeHidden =
        shouldHideImagesByDefault && container.dataset.manualShow !== "true";

      container.classList.toggle("hidden", shouldBeHidden);

      if (shouldBeHidden) {
        placeholder.textContent = "显示图片";
      } else {
        placeholder.textContent = "隐藏图片";
      }
    });
  };

  const trimTrailingPunctuationFromPlainUrl = (rawUrlText) => {
    let urlText = String(rawUrlText || "");
    let trailingText = "";
    while (urlText && PLAIN_URL_TRAILING_PUNCTUATION_REGEX.test(urlText.slice(-1))) {
      trailingText = urlText.slice(-1) + trailingText;
      urlText = urlText.slice(0, -1);
    }
    return { urlText, trailingText };
  };

  const normalizePlainUrlAutolinkHref = (urlText) => {
    const normalizedInput = String(urlText || "").trim();
    if (!normalizedInput) {
      return null;
    }
    const hrefCandidate = /^www\./i.test(normalizedInput)
      ? `https://${normalizedInput}`
      : normalizedInput;
    try {
      const parsedUrl = new URL(hrefCandidate, window.location.origin);
      if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
        return parsedUrl.href;
      }
      return null;
    } catch (e) {
      return null;
    }
  };

  const resolvePlainUrlAutolinkRoots = (scopeRoots = null) => {
    const normalizedRoots = Array.isArray(scopeRoots)
      ? scopeRoots.filter((root) => root instanceof Element && root.isConnected)
      : [];
    if (normalizedRoots.length > 0) {
      return normalizedRoots;
    }

    const fallbackRoots = [];
    PLAIN_URL_AUTOLINK_FALLBACK_ROOT_IDS.forEach((rootId) => {
      const root = document.getElementById(rootId);
      if (!(root instanceof Element) || !root.isConnected) {
        return;
      }
      if (!fallbackRoots.includes(root)) {
        fallbackRoots.push(root);
      }
    });
    if (fallbackRoots.length === 0 && document.body instanceof Element) {
      fallbackRoots.push(document.body);
    }
    return fallbackRoots;
  };

  const S1P_PLAIN_URL_AUTOLINK_SKIP_TAGS = new Set([
    "A",
    "SCRIPT",
    "STYLE",
    "TEXTAREA",
    "INPUT",
    "BUTTON",
    "SELECT",
    "OPTION",
    "CODE",
    "PRE",
  ]);
  const collectPlainUrlAutolinkCandidateTextNodes = (root) => {
    if (
      !(root instanceof Element) ||
      S1P_PLAIN_URL_AUTOLINK_SKIP_TAGS.has(root.tagName) ||
      root.matches?.(PLAIN_URL_AUTOLINK_SKIP_SELECTOR) ||
      root.closest?.(PLAIN_URL_AUTOLINK_SKIP_SELECTOR)
    ) {
      return [];
    }
    const textWalker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === 1) {
            if (
              S1P_PLAIN_URL_AUTOLINK_SKIP_TAGS.has(node.tagName) ||
              node.matches?.(PLAIN_URL_AUTOLINK_SKIP_SELECTOR)
            ) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          const textContent = node.nodeValue || "";
          if (textContent.length < 4 || !URL_DETECTOR_REGEX.test(textContent)) {
            return NodeFilter.FILTER_REJECT;
          }
          const parentElement = node.parentElement;
          if (!parentElement) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );
    const candidateTextNodes = [];
    while (textWalker.nextNode()) {
      candidateTextNodes.push(textWalker.currentNode);
    }
    return candidateTextNodes;
  };

  const buildPlainUrlAutolinkFragment = (textContent) => {
    if (!URL_DETECTOR_REGEX.test(textContent)) {
      return null;
    }

    PLAIN_URL_REGEX.lastIndex = 0;
    let hasValidMatch = false;
    let previousIndex = 0;
    const fragment = document.createDocumentFragment();
    let match = PLAIN_URL_REGEX.exec(textContent);

    while (match) {
      const rawMatchedText = String(match[0] || "");
      const matchIndex = Number(match.index) || 0;

      if (matchIndex > previousIndex) {
        fragment.appendChild(
          document.createTextNode(textContent.slice(previousIndex, matchIndex))
        );
      }

      const { urlText, trailingText } =
        trimTrailingPunctuationFromPlainUrl(rawMatchedText);
      const safeHref = normalizePlainUrlAutolinkHref(urlText);
      if (urlText && safeHref) {
        const anchor = document.createElement("a");
        anchor.href = safeHref;
        anchor.textContent = urlText;
        anchor.className = PLAIN_URL_AUTOLINK_CLASS_NAME;
        anchor.dataset.s1pAutolink = PLAIN_URL_AUTOLINK_DATA_VALUE;
        fragment.appendChild(anchor);
        if (trailingText) {
          fragment.appendChild(document.createTextNode(trailingText));
        }
        hasValidMatch = true;
      } else {
        fragment.appendChild(document.createTextNode(rawMatchedText));
      }

      previousIndex = matchIndex + rawMatchedText.length;
      match = PLAIN_URL_REGEX.exec(textContent);
    }

    if (!hasValidMatch) {
      return null;
    }

    if (previousIndex < textContent.length) {
      fragment.appendChild(
        document.createTextNode(textContent.slice(previousIndex))
      );
    }
    return fragment;
  };

  const restorePlainTextUrlAutolinks = (scopeRoots = null) => {
    const rootsToScan = resolvePlainUrlAutolinkRoots(scopeRoots);
    if (rootsToScan.length === 0) {
      return;
    }

    rootsToScan.forEach((root) => {
      if (!(root instanceof Element)) {
        return;
      }
      root.querySelectorAll(AUTO_LINKED_URL_ANCHOR_SELECTOR).forEach((anchor) => {
        if (!(anchor instanceof HTMLAnchorElement)) {
          return;
        }
        anchor.replaceWith(document.createTextNode(anchor.textContent || ""));
      });
    });
  };

  const applyPlainTextUrlAutolinks = (scopeRoots = null) => {
    const settings = getSettings();
    if (
      settings.enableGeneralSettings !== true ||
      settings.autoLinkPlainTextUrls !== true
    ) {
      restorePlainTextUrlAutolinks(scopeRoots);
      return;
    }

    const rootsToScan = resolvePlainUrlAutolinkRoots(scopeRoots);

    if (rootsToScan.length === 0) {
      return;
    }

    rootsToScan.forEach((root) => {
      const candidateTextNodes = collectPlainUrlAutolinkCandidateTextNodes(root);

      candidateTextNodes.forEach((textNode) => {
        if (!(textNode instanceof Text) || !textNode.isConnected) {
          return;
        }
        const textContent = String(textNode.textContent || "");
        if (!textContent) {
          return;
        }
        const linkifiedFragment = buildPlainUrlAutolinkFragment(textContent);
        if (linkifiedFragment) {
          textNode.replaceWith(linkifiedFragment);
        }
      });
    });
  };

  const globalLinkClickHandler = (e) => {
    if (!isPrimaryUnmodifiedClick(e)) return;

    const settings = getSettings();
    const openTabSettings = settings.openInNewTab;

    if (settings.enableGeneralSettings !== true) return;
    if (!isObjectRecord(openTabSettings)) return;

    const eventTarget = e.target;
    if (!(eventTarget instanceof Element)) return;
    const anchor = eventTarget.closest("a[href]");
    if (!anchor) return;

    const href = String(anchor.getAttribute("href") || "");
    const normalizedHref = href.trim().toLowerCase();
    if (!href || normalizedHref.startsWith("#")) return;
    if (isLikelyDownloadLink(anchor, href)) return;
    const isPlainTextAutoLinkedAnchor = anchor.matches(
      AUTO_LINKED_URL_ANCHOR_SELECTOR
    );
    const isSafeForManagedOpen =
      isSafeUrlAttributeValue(href) ||
      (isPlainTextAutoLinkedAnchor && /^https?:\/\//i.test(normalizedHref));
    if (
      normalizedHref.startsWith("javascript:") ||
      normalizedHref.startsWith("vbscript:") ||
      normalizedHref.startsWith("data:text/html") ||
      isLikelyLogoutLink(anchor, href) ||
      !isSafeForManagedOpen ||
      anchor.closest(OPEN_IN_NEW_TAB_EXCLUDED_SCOPE_SELECTOR)
    ) {
      return;
    }

    const getLinkType = (targetAnchor) =>
      OPEN_IN_NEW_TAB_LINK_TYPE_PRIORITY.find(({ matches }) => matches(targetAnchor))
        ?.type || "sitewide_link";

    const linkType = getLinkType(anchor);
    const openRule = OPEN_IN_NEW_TAB_RULE_BY_LINK_TYPE[linkType];
    if (!openRule) {
      return;
    }

    let open = false;
    let background = false;
    let settingApplied = false;

    if (openTabSettings[openRule.openKey] === true) {
      open = true;
      background = openTabSettings[openRule.backgroundKey] === true;
      settingApplied = true;
    }

    if (open && settingApplied) {
      e.preventDefault();
      if (background) {
        registerBackgroundOpenThreadHintForUrl(anchor.href);
      }
      GM_openInTab(anchor.href, { active: !background });
    }
  };

  let isGlobalLinkBehaviorBound = false;
  let globalLinkBehaviorBoundTarget = null;
  const hasAnyOpenInNewTabRuleEnabled = (openInNewTabSettings) => {
    if (!openInNewTabSettings || typeof openInNewTabSettings !== "object") {
      return false;
    }
    return OPEN_IN_NEW_TAB_PRIMARY_KEYS.some(
      (key) => openInNewTabSettings[key] === true
    );
  };

  const applyGlobalLinkBehavior = () => {
    const settings = getSettings();
    const shouldBind =
      settings.enableGeneralSettings === true &&
      hasAnyOpenInNewTabRuleEnabled(settings.openInNewTab);
    const target = document.body;

    if (
      isGlobalLinkBehaviorBound &&
      (!shouldBind || globalLinkBehaviorBoundTarget !== target)
    ) {
      if (globalLinkBehaviorBoundTarget) {
        globalLinkBehaviorBoundTarget.removeEventListener(
          "click",
          globalLinkClickHandler
        );
      }
      isGlobalLinkBehaviorBound = false;
      globalLinkBehaviorBoundTarget = null;
    }

    if (!shouldBind || !target || isGlobalLinkBehaviorBound) {
      return;
    }

    target.addEventListener("click", globalLinkClickHandler);
    isGlobalLinkBehaviorBound = true;
    globalLinkBehaviorBoundTarget = target;
  };

  return {
    renameAuthorLinks,
    applyImageHiding,
    applyPlainTextUrlAutolinks,
    applyGlobalLinkBehavior,
  };
};
