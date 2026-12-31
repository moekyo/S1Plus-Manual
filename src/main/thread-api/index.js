import { getSafeUrlAttributeValue } from "../../shared/sanitize.js";

export const S1P_THREAD_API_POSTS_PER_PAGE = 40;
export const S1P_THREAD_API_SID_KEY = "s1p_app_sid";
export const S1P_THREAD_API_LEGACY_SID_KEY = "app_sid";
export const S1P_THREAD_API_APP_BASE = "/2b/api/app/";
const S1P_THREAD_API_LOGIN_QUESTIONS = Object.freeze([
  { value: "0", label: "安全提问（未设置请忽略）" },
  { value: "1", label: "母亲的名字" },
  { value: "2", label: "爷爷的名字" },
  { value: "3", label: "父亲出生的城市" },
  { value: "4", label: "您其中一位老师的名字" },
  { value: "5", label: "您个人计算机的型号" },
  { value: "6", label: "您最喜欢的餐馆名称" },
  { value: "7", label: "驾驶执照最后四位数字" },
]);
export const S1P_THREAD_API_MOBILE_BASE = "/2b/api/mobile/index.php";
export const S1P_THREAD_API_NOTICE_ID = "s1p-thread-api-notice";
export const S1P_THREAD_API_REVEALED_CLASS = "s1p-thread-api-revealed";
export const S1P_THREAD_API_BADGE_CLASS = "s1p-thread-api-badge";
const S1P_THREAD_API_CHROME_SELECTOR = [
  "#hd",
  "#nv",
  "#mu",
  "#um",
  "#scbar",
  "#pt",
  "#ft",
  ".s1p-nav-overflow-menu",
  ".s1p-nav-search-popover",
  "#s1p-nav-link",
  "#s1p-nav-sync-btn",
  "#s1p-floating-controls-wrapper",
  ".s1p-fullscreen-modal",
  ".s1p-modal",
  ".s1p-confirm-modal",
].join(", ");

const S1P_THREAD_API_CHROME_IDS = new Set([
  "hd",
  "nv",
  "mu",
  "um",
  "scbar",
  "pt",
  "ft",
  "s1p-nav-link",
  "s1p-nav-sync-btn",
  "s1p-floating-controls-wrapper",
]);
const S1P_THREAD_API_CHROME_CLASS_RE =
  /(?:^|\s)(?:s1p-nav-overflow-menu|s1p-nav-search-popover|s1p-fullscreen-modal|s1p-modal|s1p-confirm-modal)(?=\s|$)/;

const isS1pThreadApiChromeNode = (node) => {
  if (!node || typeof node !== "object") {
    return false;
  }
  try {
    if (S1P_THREAD_API_CHROME_IDS.has(String(node.id || ""))) {
      return true;
    }
    if (S1P_THREAD_API_CHROME_CLASS_RE.test(String(node.className || ""))) {
      return true;
    }
    if (node.matches?.(S1P_THREAD_API_CHROME_SELECTOR)) {
      return true;
    }
    if (node.querySelector?.(S1P_THREAD_API_CHROME_SELECTOR)) {
      return true;
    }
  } catch (_) {}
  return Array.from(node.children || []).some((child) =>
    isS1pThreadApiChromeNode(child)
  );
};

const S1P_THREAD_API_BADGE_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.2-2.8 7.7-7 9-4.2-1.3-7-4.8-7-9V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>';

const decodeThreadApiTextEntities = (value) => {
  let text = String(value ?? "");
  text = text
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");
  text = text.replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match;
  });
  text = text.replace(/&#(\d+);/g, (match, dec) => {
    const code = Number.parseInt(dec, 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match;
  });
  return text;
};

export const isS1pSystemBlockedPlaceholderMessage = (message) => {
  const text = decodeThreadApiTextEntities(
    String(message ?? "").replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
  if (!text) {
    return false;
  }
  return /^(?:提示[:：]\s*)?(?:作者被禁止或删除.*内容自动屏蔽|内容审核中.*即将开放)$/.test(
    text
  );
};

const S1P_THREAD_API_CONTENT_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "code",
  "del",
  "div",
  "em",
  "font",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

const S1P_THREAD_API_CONTENT_ATTRS = {
  a: ["class", "href", "rel", "target", "title"],
  abbr: ["title"],
  blockquote: ["class"],
  br: [],
  code: ["class"],
  div: ["align", "class"],
  font: ["color", "face", "size"],
  img: [
    "alt",
    "class",
    "file",
    "height",
    "smilieid",
    "src",
    "title",
    "width",
    "zoomfile",
  ],
  li: ["class"],
  ol: ["class", "start"],
  p: ["align", "class"],
  span: ["class"],
  table: [
    "border",
    "cellpadding",
    "cellspacing",
    "class",
    "width",
  ],
  td: [
    "align",
    "class",
    "colspan",
    "rowspan",
    "width",
  ],
  th: ["align", "class", "colspan", "rowspan", "width"],
  tr: ["class"],
  ul: ["class"],
};

const normalizeText = (value) => String(value ?? "").trim();

const normalizeNumericText = (value) => {
  const normalized = normalizeText(value);
  return /^\d+$/.test(normalized) ? normalized : "";
};

const normalizePageNumber = (value) => {
  const parsed = parseInt(normalizeText(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
};

const clampPageNumber = (value, totalPages) => {
  const page = normalizePageNumber(value);
  const max = Math.max(1, Number(totalPages) || 1);
  return Math.min(page, max);
};

export const parseS1pThreadApiLocation = (locationLike = {}) => {
  const href = String(locationLike?.href || "");
  const rawSearch = String(locationLike?.search || "");
  const search = rawSearch ||
    (href.includes("?") ? href.slice(href.indexOf("?")) : "");

  const rewriteMatch = href.match(/\/thread-(\d+)-(\d+)(?:-\d+)?\.html/i);
  if (rewriteMatch && rewriteMatch[1]) {
    return {
      tid: rewriteMatch[1],
      page: normalizePageNumber(rewriteMatch[2]),
      isThreadUrl: true,
    };
  }

  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  const mod = normalizeText(params.get("mod")).toLowerCase();
  const tid = normalizeNumericText(params.get("tid") || params.get("ptid"));
  if (!tid || (mod && mod !== "viewthread")) {
    return { tid: "", page: 1, isThreadUrl: false };
  }
  return {
    tid,
    page: normalizePageNumber(params.get("page")),
    isThreadUrl: mod === "viewthread",
  };
};

export const computeS1pThreadApiTotalPages = (
  replies,
  pageSize = S1P_THREAD_API_POSTS_PER_PAGE
) => {
  const parsedReplies = Math.max(0, Number(replies) || 0);
  const parsedPageSize = Number(pageSize);
  const safePageSize =
    Number.isFinite(parsedPageSize) && parsedPageSize > 0
      ? Math.round(parsedPageSize)
      : S1P_THREAD_API_POSTS_PER_PAGE;
  return Math.max(1, Math.ceil((parsedReplies + 1) / safePageSize));
};

export const readS1pThreadApiSid = (storage) => {
  try {
    if (!storage || typeof storage.getItem !== "function") {
      return "";
    }
    const ownSid = normalizeText(storage.getItem(S1P_THREAD_API_SID_KEY));
    if (ownSid) {
      return ownSid;
    }
    return normalizeText(storage.getItem(S1P_THREAD_API_LEGACY_SID_KEY));
  } catch (_) {
    return "";
  }
};

export const saveS1pThreadApiSid = (storage, sid) => {
  const normalizedSid = normalizeText(sid);
  if (!storage || typeof storage.setItem !== "function" || !normalizedSid) {
    return false;
  }
  try {
    storage.setItem(S1P_THREAD_API_SID_KEY, normalizedSid);
    return true;
  } catch (_) {
    return false;
  }
};

export const clearS1pThreadApiSid = (storage) => {
  if (
    !storage ||
    (typeof storage.removeItem !== "function" &&
      typeof storage.setItem !== "function")
  ) {
    return false;
  }
  try {
    if (typeof storage.removeItem === "function") {
      storage.removeItem(S1P_THREAD_API_SID_KEY);
      storage.removeItem(S1P_THREAD_API_LEGACY_SID_KEY);
    } else {
      storage.setItem(S1P_THREAD_API_SID_KEY, "");
      storage.setItem(S1P_THREAD_API_LEGACY_SID_KEY, "");
    }
    return true;
  } catch (_) {
    return false;
  }
};

const isS1pThreadApiRenderedNode = (node) => {
  let current = node;
  while (current) {
    if (
      current.getAttribute?.("data-s1p-thread-api") === "true" ||
      String(current.className || "")
        .split(/\s+/)
        .includes("s1p-thread-api-container")
    ) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
};

const hasNormalThreadPostDom = (doc) => {
  if (!doc || typeof doc.querySelector !== "function") {
    return false;
  }
  const postlist =
    (typeof doc.getElementById === "function" && doc.getElementById("postlist")) ||
    doc.querySelector("#postlist");
  if (!postlist) {
    return false;
  }
  let tables = [];
  if (typeof postlist.querySelectorAll === "function") {
    try {
      tables = Array.from(postlist.querySelectorAll('table[id^="pid"]'));
    } catch (_) {
      tables = [];
    }
  }
  if (tables.length === 0) {
    try {
      const table = doc.querySelector('#postlist table[id^="pid"]');
      if (table) {
        tables = [table];
      }
    } catch (_) {}
  }
  return tables.some((table) => !isS1pThreadApiRenderedNode(table));
};

const isS1pThreadApiChallengePage = (doc) => {
  if (!doc) {
    return false;
  }
  const title = normalizeText(doc.title);
  if (/verification/i.test(title)) {
    return true;
  }
  const bodyText = normalizeText(doc.body?.textContent || "");
  return (
    bodyText.includes("Alibaba Cloud ESA") ||
    bodyText.includes("verify that you are a real person")
  );
};

export const shouldS1pUseThreadApiFallback = ({
  doc = typeof document !== "undefined" ? document : null,
  locationLike = typeof window !== "undefined" ? window.location : null,
} = {}) => {
  if (!doc) {
    return false;
  }
  const parsed = parseS1pThreadApiLocation(locationLike || {});
  if (!parsed.tid || !parsed.isThreadUrl) {
    return false;
  }
  if (isS1pThreadApiChallengePage(doc)) {
    return false;
  }
  return !hasNormalThreadPostDom(doc);
};

export const resolveS1pSafeImageSrc = (
  value,
  baseUrl = "https://stage1st.com/2b/"
) => {
  const raw = normalizeText(value);
  if (!raw || /^data:/i.test(raw) || raw.startsWith("//")) {
    return "";
  }
  try {
    const baseOrigin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://stage1st.com";
    const base = new URL(baseUrl, baseOrigin);
    const parsed = new URL(raw, base);
    if (parsed.protocol === "https:") {
      return raw;
    }
    if (parsed.protocol === "http:" && parsed.origin === base.origin) {
      return raw;
    }
    return "";
  } catch (_) {
    return "";
  }
};

const normalizePostTime = (seconds) => {
  const timestamp = Number(seconds);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "";
  }
  const date = new Date(timestamp * 1000);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const normalizeThreadApiPost = (
  raw,
  index,
  pageNo,
  source,
  pageSize = S1P_THREAD_API_POSTS_PER_PAGE
) => {
  const post = raw && typeof raw === "object" ? raw : {};
  const pid = normalizeNumericText(post.pid);
  if (!pid) {
    return null;
  }
  const authorid = normalizeNumericText(post.authorid);
  const rawFloor =
    source === "app"
      ? post.position ?? post.floor ?? post.number
      : post.position ?? post.number ?? post.floor;
  const parsedFloor = parseInt(normalizeText(rawFloor), 10);
  const safePageSize =
    Number(pageSize) > 0 ? Math.round(Number(pageSize)) : S1P_THREAD_API_POSTS_PER_PAGE;
  const floor =
    Number.isFinite(parsedFloor) && parsedFloor > 0
      ? parsedFloor
      : (pageNo - 1) * safePageSize + index + 1;
  const rawDateline =
    source === "app"
      ? post.dateline ?? post.dbdateline
      : post.dbdateline ?? post.dateline;
  const dateline = Number(rawDateline);
  const message = String(post.message ?? "");
  const blocked =
    post.blocked === true ||
    post.blocked === 1 ||
    post.blocked === "1" ||
    isS1pSystemBlockedPlaceholderMessage(message);

  return {
    pid,
    tid: normalizeNumericText(post.tid),
    author: normalizeText(post.author || post.username) || "匿名用户",
    authorid,
    dateline: Number.isFinite(dateline) && dateline > 0 ? dateline : 0,
    datelineText: normalizePostTime(dateline),
    message,
    floor,
    blocked,
    status: post.status ?? "",
    avatarurl: normalizeText(post.avatarurl),
    source,
  };
};

const normalizeThreadApiPosts = (
  rawList,
  pageNo,
  source,
  pageSize = S1P_THREAD_API_POSTS_PER_PAGE
) =>
  (Array.isArray(rawList) ? rawList : [])
    .map((raw, index) =>
      normalizeThreadApiPost(raw, index, pageNo, source, pageSize)
    )
    .filter(Boolean);

const makeThreadApiError = (message, code = "", extra = {}) => {
  const error = new Error(String(message || "API 请求失败"));
  error.s1pCode = code;
  Object.assign(error, extra);
  return error;
};

const readResponseJson = async (response, label) => {
  const status = Number(response?.status) || 0;
  if (status && (status < 200 || status >= 300)) {
    throw makeThreadApiError(
      `${label} 返回 HTTP ${status}`,
      "http_status",
      { status }
    );
  }

  let raw;
  if (typeof response?.text === "function") {
    raw = await response.text();
  } else if (typeof response?.json === "function") {
    raw = await response.json();
  } else {
    throw makeThreadApiError(`${label} 响应不可读取`, "unreadable_response");
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw makeThreadApiError(`${label} 返回空响应`, "empty_response");
    }
    if (trimmed.startsWith("<")) {
      throw makeThreadApiError(
        `${label} 返回了验证页或 HTML，请先在浏览器完成站点验证`,
        "html_response"
      );
    }
    try {
      raw = JSON.parse(trimmed);
    } catch (_) {
      throw makeThreadApiError(`${label} 响应不是有效 JSON`, "invalid_json");
    }
  }

  if (!raw || typeof raw !== "object") {
    throw makeThreadApiError(`${label} 响应格式无效`, "invalid_payload");
  }
  return raw;
};

export const fetchThreadApiMetadata = async ({
  tid,
  fetchImpl,
}) => {
  const url = `${S1P_THREAD_API_APP_BASE}thread?tid=${encodeURIComponent(
    String(tid)
  )}`;
  const response = await fetchImpl(url, {
    method: "GET",
    credentials: "include",
    headers: { accept: "application/json" },
  });
  const json = await readResponseJson(response, "主题元信息接口");
  if (!json.success || !json.data || typeof json.data !== "object") {
    throw makeThreadApiError(
      normalizeText(json.message) || "主题元信息接口请求失败",
      "metadata_error",
      { code: json.code }
    );
  }
  const data = json.data;
  return {
    tid: normalizeNumericText(data.tid) || String(tid),
    fid: normalizeNumericText(data.fid),
    subject: normalizeText(data.subject),
    author: normalizeText(data.author),
    authorid: normalizeNumericText(data.authorid),
    replies: Math.max(0, Number(data.replies) || 0),
    dateline: Number(data.dateline) || 0,
    lastpost: Number(data.lastpost) || 0,
    views: Number(data.views) || 0,
    fname: normalizeText(data.fname),
    source: "app",
  };
};

const fetchAppThreadPage = async ({
  tid,
  pageNo,
  sid,
  fetchImpl,
}) => {
  const url = `${S1P_THREAD_API_APP_BASE}thread/page`;
  const body = new URLSearchParams({
    tid: String(tid),
    pageNo: String(pageNo),
    uid: "",
    sid: String(sid || ""),
  }).toString();
  const response = await fetchImpl(url, {
    method: "POST",
    credentials: "include",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const json = await readResponseJson(response, "App 帖子接口");
  if (!json.success || !json.data || !Array.isArray(json.data.list)) {
    throw makeThreadApiError(
      normalizeText(json.message) || "App 帖子接口请求失败",
      json.code === 503 ? "app_login_required" : "app_page_error",
      { code: json.code }
    );
  }
  const data = json.data;
  const resolvedPageNo = normalizePageNumber(data.pageNo || pageNo);
  const pageSize =
    Number(data.pageSize) > 0
      ? Number(data.pageSize)
      : S1P_THREAD_API_POSTS_PER_PAGE;
  const posts = normalizeThreadApiPosts(
    data.list,
    resolvedPageNo,
    "app",
    pageSize
  );
  if (posts.length === 0) {
    throw makeThreadApiError("帖子列表为空", "empty_posts");
  }
  return {
    source: "app",
    pageNo: resolvedPageNo,
    posts,
    totalCount: Math.max(0, Number(data.totalCount) || 0),
    pageSize,
  };
};

const fetchMobileThreadPage = async ({
  tid,
  pageNo,
  version,
  fetchImpl,
  credentials = "include",
}) => {
  const params = new URLSearchParams({
    module: "viewthread",
    version: String(version),
    ppp: String(S1P_THREAD_API_POSTS_PER_PAGE),
    tid: String(tid),
    page: String(pageNo),
  });
  const url = `${S1P_THREAD_API_MOBILE_BASE}?${params.toString()}`;
  const response = await fetchImpl(url, {
    method: "GET",
    credentials,
    headers: { accept: "application/json" },
  });
  const json = await readResponseJson(
    response,
    `移动版 v${version} 帖子接口`
  );
  const variables =
    json.Variables && typeof json.Variables === "object"
      ? json.Variables
      : null;
  if (!variables || !Array.isArray(variables.postlist)) {
    throw makeThreadApiError(
      normalizeText(variables?.error || variables?.message) ||
        `移动版 v${version} 帖子接口请求失败`,
      "mobile_page_error"
    );
  }
  const thread =
    variables.thread && typeof variables.thread === "object"
      ? variables.thread
      : {};
  const replies = Math.max(0, Number(thread.replies) || 0);
  const resolvedPageNo = normalizePageNumber(pageNo);
  const pageSize =
    Number(variables.ppp) > 0
      ? Number(variables.ppp)
      : S1P_THREAD_API_POSTS_PER_PAGE;
  const posts = normalizeThreadApiPosts(
    variables.postlist,
    resolvedPageNo,
    "mobile",
    pageSize
  );
  if (posts.length === 0) {
    throw makeThreadApiError("帖子列表为空", "empty_posts");
  }
  return {
    source: `mobile-v${version}`,
    pageNo: resolvedPageNo,
    posts,
    totalCount: replies,
    pageSize,
    thread: {
      tid: normalizeNumericText(thread.tid) || String(tid),
      subject: normalizeText(thread.subject),
      author: normalizeText(thread.author),
      authorid: normalizeNumericText(thread.authorid),
      fid: normalizeNumericText(variables.fid),
      replies,
      closed: normalizeText(thread.closed),
      status: normalizeText(thread.status),
    },
    version: Number(version) || 0,
  };
};

export const fetchS1pThreadApiPage = async ({
  tid,
  pageNo,
  sid,
  fetchImpl,
}) => {
  let appError = null;
  let appAuthExpired = false;
  if (sid) {
    try {
      return await fetchAppThreadPage({ tid, pageNo, sid, fetchImpl });
    } catch (error) {
      appError = error;
      appAuthExpired = error?.s1pCode === "app_login_required";
    }
  }

  let mobileError = null;
  for (const version of [4, 1]) {
    try {
      const mobilePage = await fetchMobileThreadPage({
        tid,
        pageNo,
        version,
        fetchImpl,
        credentials: "include",
      });
      return appAuthExpired
        ? { ...mobilePage, appAuthExpired: true }
        : mobilePage;
    } catch (error) {
      mobileError = error;
      if (version === 4 && Number(error?.status) === 503) {
        try {
          const guestPage = await fetchMobileThreadPage({
            tid,
            pageNo,
            version,
            fetchImpl,
            credentials: "omit",
          });
          return appAuthExpired
            ? { ...guestPage, appAuthExpired: true }
            : guestPage;
        } catch (guestError) {
          mobileError = guestError;
        }
      }
    }
  }

  throw makeThreadApiError(
    appError?.message || mobileError?.message || "帖子内容接口请求失败",
    appError?.s1pCode || mobileError?.s1pCode || "page_error",
    { appError, mobileError }
  );
};

export const fetchS1pThreadApiLogin = async ({
  username,
  password,
  questionId = "0",
  answer = "",
  fetchImpl,
}) => {
  const url = `${S1P_THREAD_API_APP_BASE}user/login`;
  const params = new URLSearchParams({
    username: String(username || ""),
    password: String(password || ""),
  });
  const normalizedQuestionId = normalizeText(questionId) || "0";
  if (normalizedQuestionId !== "0") {
    params.set("questionid", normalizedQuestionId);
    params.set("answer", String(answer || ""));
  }
  const body = params.toString();
  const response = await fetchImpl(url, {
    method: "POST",
    credentials: "include",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const json = await readResponseJson(response, "App 登录接口");
  const sid = normalizeText(json?.data?.sid);
  if (!json.success || !sid) {
    return {
      ok: false,
      message: normalizeText(json.message) || "App 账号或密码不正确",
    };
  }
  return {
    ok: true,
    sid,
    uid: normalizeNumericText(json?.data?.uid),
  };
};

const setElementAttribute = (element, name, value) => {
  if (!element) {
    return;
  }
  try {
    element.setAttribute(name, String(value));
  } catch (_) {
    // Ignore attribute failures on minimal DOM stubs.
  }
  if (name === "href") {
    element.href = String(value);
  } else if (name === "src") {
    element.src = String(value);
  }
};

const createSafeLink = (doc, rawHref, text, className = "") => {
  const link = doc.createElement("a");
  if (className) {
    link.className = className;
  }
  link.textContent = String(text ?? "");
  const safeHref = getSafeUrlAttributeValue(rawHref, { allowEmpty: false });
  if (safeHref !== null) {
    setElementAttribute(link, "href", safeHref);
  }
  return link;
};

const getSystemBlockedPostCandidates = (doc) => {
  if (!doc || typeof doc.querySelectorAll !== "function") {
    return [];
  }
  let tables = [];
  try {
    tables = Array.from(doc.querySelectorAll("table.plhin"));
  } catch (_) {
    return [];
  }
  const candidates = [];
  tables.forEach((postTable) => {
    if (!postTable || typeof postTable.querySelector !== "function") {
      return;
    }
    const tableIdMatch = String(postTable.id || "").match(/^pid(\d+)$/);
    let contentCell =
      postTable.querySelector("td.t_f") ||
      postTable.querySelector('[id^="postmessage_"]');
    if (!contentCell) {
      const contentWrapper = postTable.querySelector(".pct");
      if (contentWrapper) {
        contentCell =
          contentWrapper.querySelector(".pcb") || contentWrapper;
      } else {
        contentCell = postTable.querySelector(".pcb");
      }
    }
    const contentIdMatch = String(contentCell?.id || "").match(
      /^postmessage_(\d+)$/
    );
    const pid =
      (tableIdMatch && tableIdMatch[1]) ||
      (contentIdMatch && contentIdMatch[1]) ||
      "";
    if (!pid || !contentCell) {
      return;
    }
    const hasLockedMarker = Boolean(postTable.querySelector(".locked"));
    const hasPlaceholderMessage = isS1pSystemBlockedPlaceholderMessage(
      contentCell.textContent || ""
    );
    if (!hasLockedMarker && !hasPlaceholderMessage) {
      return;
    }
    candidates.push({ postTable, contentCell, pid });
  });
  return candidates;
};

const addThreadApiRevealedBadge = ({
  doc,
  postTable,
  setSanitizedIconHtml,
}) => {
  if (!postTable || postTable.querySelector?.(`.${S1P_THREAD_API_BADGE_CLASS}`)) {
    return null;
  }
  const badge = doc.createElement("span");
  badge.className = S1P_THREAD_API_BADGE_CLASS;
  badge.setAttribute("data-s1p-thread-api-badge", "true");
  badge.style.display = "inline-flex";
  badge.style.alignItems = "center";
  badge.style.gap = "4px";
  badge.style.padding = "1px 8px 1px 6px";
  badge.style.borderRadius = "999px";
  badge.style.background =
    "color-mix(in srgb, var(--s1p-pri, #d1d9c1) 52%, transparent)";
  badge.style.border =
    "1px solid color-mix(in srgb, var(--s1p-pri, #d1d9c1) 70%, var(--s1p-border, #d1d5db))";
  badge.style.color = "var(--s1p-t, #2f6b58)";
  badge.style.fontSize = "11px";
  badge.style.fontWeight = "600";
  badge.style.lineHeight = "1.6";
  badge.style.verticalAlign = "middle";
  badge.style.whiteSpace = "nowrap";

  const icon = doc.createElement("span");
  icon.className = "s1p-thread-api-badge-icon";
  icon.style.display = "inline-flex";
  icon.style.width = "12px";
  icon.style.height = "12px";
  if (typeof setSanitizedIconHtml === "function") {
    try {
      setSanitizedIconHtml(icon, S1P_THREAD_API_BADGE_ICON_SVG);
    } catch (_) {
      icon.textContent = "";
    }
  }
  badge.appendChild(icon);

  const label = doc.createElement("span");
  label.textContent = "封禁用户内容已还原";
  badge.appendChild(label);

  const plcCell = postTable.querySelector("td.plc") || postTable.querySelector(".plc");
  const pi = plcCell?.querySelector?.(".pi");
  const anchor = pi?.querySelector?.("strong") || pi || plcCell;
  if (!anchor) {
    return null;
  }
  if (anchor.parentNode && typeof anchor.parentNode.insertBefore === "function") {
    anchor.parentNode.insertBefore(badge, anchor.nextSibling || null);
  } else if (typeof anchor.appendChild === "function") {
    anchor.appendChild(badge);
  }
  return badge;
};

const hasMeaningfulThreadApiContent = (html) => {
  const raw = String(html ?? "").trim();
  if (!raw) {
    return false;
  }
  const text = decodeThreadApiTextEntities(
    raw.replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > 0) {
    return true;
  }
  return /<(?:img|video|audio|svg|picture)\b/i.test(raw);
};

const hasMeaningfulThreadApiElement = (element, sanitizedHtml = "") => {
  if (!element) {
    return false;
  }
  const text = decodeThreadApiTextEntities(
    String(element.textContent || "")
  )
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > 0) {
    return true;
  }
  const hasParsedChildren = Boolean(
    element.childNodes?.length || element.children?.length
  );
  if (!hasParsedChildren) {
    return hasMeaningfulThreadApiContent(sanitizedHtml);
  }
  const images = Array.from(element.querySelectorAll?.("img") || []);
  if (
    images.some(
      (image) =>
        Boolean(image.getAttribute?.("src")) || Boolean(image.src)
    )
  ) {
    return true;
  }
  return Boolean(element.querySelector?.("video, audio, svg, picture"));
};

const postProcessSanitizedContent = (content, baseUrl) => {
  if (!content || typeof content.querySelectorAll !== "function") {
    return;
  }
  let images = [];
  try {
    images = Array.from(content.querySelectorAll("img"));
  } catch (_) {
    images = [];
  }
  images.forEach((image) => {
    const candidates = [
      image.getAttribute?.("file"),
      image.getAttribute?.("zoomfile"),
      image.getAttribute?.("src"),
    ];
    let safeSrc = "";
    for (const candidate of candidates) {
      const resolved = resolveS1pSafeImageSrc(candidate, baseUrl);
      if (resolved && !safeSrc) {
        safeSrc = resolved;
      }
    }
    image.removeAttribute?.("file");
    image.removeAttribute?.("zoomfile");
    if (!safeSrc) {
      image.removeAttribute?.("src");
      return;
    }
    setElementAttribute(image, "src", safeSrc);
  });
};

const renderThreadApiPost = ({
  doc,
  post,
  tid,
  pageNo,
  sanitizeHtml,
  baseUrl,
}) => {
  const postWrap = doc.createElement("div");
  postWrap.id = `post_${post.pid}`;
  postWrap.className = "s1p-api-post";

  const table = doc.createElement("table");
  table.id = `pid${post.pid}`;
  table.className = "plhin";
  setElementAttribute(table, "summary", `pid${post.pid}`);
  setElementAttribute(table, "cellspacing", "0");
  setElementAttribute(table, "cellpadding", "0");

  const tbody = doc.createElement("tbody");
  const tr = doc.createElement("tr");

  const plsCell = doc.createElement("td");
  plsCell.className = "pls";
  setElementAttribute(plsCell, "rowspan", "2");

  const favatar = doc.createElement("div");
  favatar.className = "pls cl favatar";
  favatar.id = `favatar${post.pid}`;

  const plsPi = doc.createElement("div");
  plsPi.className = "pi";
  const plsAuthi = doc.createElement("div");
  plsAuthi.className = "authi";
  const profileHref = post.authorid
    ? `./space-uid-${post.authorid}.html`
    : `./home.php?mod=space&username=${encodeURIComponent(post.author)}`;
  plsAuthi.appendChild(
    createSafeLink(doc, profileHref, post.author, "xw1")
  );
  plsPi.appendChild(plsAuthi);
  favatar.appendChild(plsPi);

  if (post.avatarurl) {
    const safeAvatar = resolveS1pSafeImageSrc(post.avatarurl, baseUrl);
    if (safeAvatar) {
      const avatarWrap = doc.createElement("div");
      const avatar = doc.createElement("div");
      avatar.className = "avatar";
      const avatarLink = createSafeLink(doc, profileHref, "", "avtm");
      const avatarImg = doc.createElement("img");
      setElementAttribute(avatarImg, "src", safeAvatar);
      avatarImg.alt = "";
      avatarLink.appendChild(avatarImg);
      avatar.appendChild(avatarLink);
      avatarWrap.appendChild(avatar);
      favatar.appendChild(avatarWrap);
    }
  }
  plsCell.appendChild(favatar);

  const plcCell = doc.createElement("td");
  plcCell.className = "plc";

  const plcPi = doc.createElement("div");
  plcPi.className = "pi";
  const floorStrong = doc.createElement("strong");
  const floorLink = createSafeLink(
    doc,
    `./forum.php?mod=redirect&goto=findpost&ptid=${tid}&pid=${post.pid}`,
    String(post.floor || 1)
  );
  floorLink.id = `postnum${post.pid}`;
  floorStrong.appendChild(floorLink);
  plcPi.appendChild(floorStrong);

  const plcAuthi = doc.createElement("div");
  plcAuthi.className = "authi";
  const dateEm = doc.createElement("em");
  dateEm.id = `authorposton${post.pid}`;
  dateEm.textContent = post.datelineText
    ? `发表于 ${post.datelineText}`
    : `发表于 ${post.floor || 1} 楼`;
  plcAuthi.appendChild(dateEm);
  plcPi.appendChild(plcAuthi);
  plcCell.appendChild(plcPi);

  const pct = doc.createElement("div");
  pct.className = "pct";
  const pcb = doc.createElement("div");
  pcb.className = "pcb";
  const tfsz = doc.createElement("div");
  tfsz.className = "t_fsz";
  const contentTable = doc.createElement("table");
  contentTable.className = "t_f";
  const contentTbody = doc.createElement("tbody");
  const contentTr = doc.createElement("tr");
  const contentCell = doc.createElement("td");
  contentCell.className = post.blocked ? "t_f locked" : "t_f";
  contentCell.id = `postmessage_${post.pid}`;

  const sanitized = sanitizeHtml(
    post.message,
    S1P_THREAD_API_CONTENT_TAGS,
    S1P_THREAD_API_CONTENT_ATTRS
  );
  contentCell.innerHTML = String(sanitized || "");
  postProcessSanitizedContent(contentCell, baseUrl);

  contentTr.appendChild(contentCell);
  contentTbody.appendChild(contentTr);
  contentTable.appendChild(contentTbody);
  tfsz.appendChild(contentTable);
  pcb.appendChild(tfsz);
  pct.appendChild(pcb);
  plcCell.appendChild(pct);

  tr.appendChild(plsCell);
  tr.appendChild(plcCell);
  tbody.appendChild(tr);
  table.appendChild(tbody);
  postWrap.appendChild(table);

  return postWrap;
};

const createRevealedPostContent = ({
  doc,
  contentCell,
  pid,
  sanitized,
  baseUrl,
}) => {
  const container = doc.createElement("div");
  container.className = S1P_THREAD_API_REVEALED_CLASS;
  container.setAttribute("data-s1p-thread-api-revealed", "true");
  const isTableCell =
    /^(?:TD|TH)$/i.test(String(contentCell?.tagName || ""));
  let contentRoot = container;
  if (isTableCell) {
    contentCell.classList?.add?.("t_f");
    if (pid && !contentCell.id) {
      contentCell.id = `postmessage_${pid}`;
    }
    container.innerHTML = String(sanitized);
  } else {
    // 部分屏蔽楼层没有正常的 td.t_f/t_fsz 结构，补成与普通楼层一致的正文 DOM，
    // 让论坛样式和 S1 Plus 的正文相关功能（图片、补链、收藏预览等）都能按 td.t_f 复用。
    container.className = `${S1P_THREAD_API_REVEALED_CLASS} t_fsz`;
    const contentTable = doc.createElement("table");
    contentTable.className = "t_f";
    contentTable.setAttribute("cellspacing", "0");
    contentTable.setAttribute("cellpadding", "0");
    const contentTbody = doc.createElement("tbody");
    const contentTr = doc.createElement("tr");
    const contentTd = doc.createElement("td");
    contentTd.className = "t_f";
    if (pid) {
      contentTd.id = `postmessage_${pid}`;
    }
    contentTd.innerHTML = String(sanitized);
    contentTr.appendChild(contentTd);
    contentTbody.appendChild(contentTr);
    contentTable.appendChild(contentTbody);
    container.appendChild(contentTable);
    contentRoot = contentTd;
  }
  postProcessSanitizedContent(contentRoot, baseUrl);
  if (!hasMeaningfulThreadApiElement(contentRoot, sanitized)) {
    return null;
  }
  return { container, contentRoot };
};

const getVisiblePagerNumbers = (currentPage, totalPages) => {
  const total = Math.max(1, Number(totalPages) || 1);
  const current = clampPageNumber(currentPage, total);
  if (total <= 9) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  const numbers = new Set([1, total, current - 2, current - 1, current, current + 1, current + 2]);
  return Array.from(numbers)
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
};

const renderPager = ({ doc, tid, pageNo, totalPages }) => {
  const pager = doc.createElement("div");
  pager.className = "pg s1p-thread-api-pager";
  const visiblePages = getVisiblePagerNumbers(pageNo, totalPages);
  let previous = 0;
  visiblePages.forEach((page) => {
    if (previous && page - previous > 1) {
      const gap = doc.createElement("span");
      gap.className = "s1p-thread-api-pager-gap";
      gap.textContent = "…";
      pager.appendChild(gap);
    }
    const link = createSafeLink(
      doc,
      `./forum.php?mod=viewthread&tid=${tid}&page=${page}`,
      String(page),
      page === pageNo ? "curtype" : ""
    );
    if (page === pageNo) {
      link.setAttribute("aria-current", "page");
    }
    pager.appendChild(link);
    previous = page;
  });
  return pager;
};

const createNoticeElement = ({
  doc,
  message,
  actionLabel = "",
  onAction = null,
}) => {
  const notice = doc.createElement("div");
  notice.id = S1P_THREAD_API_NOTICE_ID;
  notice.className = "s1p-thread-api-notice";
  notice.setAttribute("data-s1p-thread-api-notice", "true");
  const text = doc.createElement("span");
  text.className = "s1p-thread-api-notice-text";
  text.textContent = message;
  notice.appendChild(text);
  if (actionLabel && typeof onAction === "function") {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "s1p-confirm-btn s1p-thread-api-login-btn";
    button.textContent = actionLabel;
    button.addEventListener("click", (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      onAction();
    });
    notice.appendChild(button);
  }
  return notice;
};

export const createThreadApiFallbackModule = ({
  sanitizeHtmlFragment,
  createAdvancedConfirmationModal,
  showMessage,
  getSettings,
  setSanitizedIconHtml,
  refreshPostTables = null,
  getDocument = () => (typeof document !== "undefined" ? document : null),
  getLocation = () => (typeof window !== "undefined" ? window.location : null),
  getStorage = () => {
    try {
      if (typeof localStorage !== "undefined") {
        return localStorage;
      }
    } catch (_) {}
    try {
      if (typeof window !== "undefined") {
        return window.localStorage;
      }
    } catch (_) {}
    return null;
  },
  getFetch = () => {
    if (typeof fetch === "function") {
      return fetch;
    }
    if (typeof window !== "undefined" && typeof window.fetch === "function") {
      return window.fetch.bind(window);
    }
    return null;
  },
} = {}) => {
  const state = {
    inFlight: null,
    inFlightKey: "",
    renderedKey: "",
    revealInFlight: null,
    revealInFlightKey: "",
    revealAttemptedKey: "",
    revealFailedKey: "",
    revealedRecords: [],
    fallbackRecords: [],
    fallbackGeneration: 0,
    revealGeneration: 0,
  };

  const resolveDependencies = (overrides = {}) => {
    const settings = overrides.settingsSnapshot || getSettings();
    return {
      settings,
      doc: overrides.doc || getDocument(),
      locationLike: overrides.locationLike || getLocation(),
      storage: overrides.storage || getStorage(),
      fetchImpl: overrides.fetchImpl || getFetch(),
      sanitizeHtml: overrides.sanitizeHtml || sanitizeHtmlFragment,
      showMessageFn: overrides.showMessageFn || showMessage,
      setSanitizedIconHtml:
        overrides.setSanitizedIconHtml || setSanitizedIconHtml,
      refreshPostTables:
        overrides.refreshPostTables || refreshPostTables,
    };
  };

  const readCurrentSettings = (fallbackSettings) => {
    try {
      const current =
        typeof getSettings === "function" ? getSettings() : null;
      if (current && typeof current === "object") {
        return current;
      }
    } catch (_) {}
    return fallbackSettings;
  };

  const isThreadApiFeatureEnabled = (settings) =>
    settings?.enableGeneralSettings === true &&
    settings?.restoreBlockedContent !== false;

  const prepareThreadApiRenderHost = (doc) => {
    if (!doc) {
      return null;
    }
    const ct = doc.querySelector?.("#ct");
    if (ct) {
      return { host: ct, shouldPreserveChrome: false };
    }
    const wp = doc.querySelector?.("#wp");
    if (wp) {
      return { host: wp, shouldPreserveChrome: true };
    }
    const body = doc.body || doc.documentElement;
    if (!body) {
      return null;
    }
    return { host: body, shouldPreserveChrome: true };
  };

  const getThreadApiOriginalHostContent = (doc, host) => {
    const existing = state.fallbackRecords.find(
      (record) => record.doc === doc && record.host === host
    );
    if (existing) {
      return {
        originalNodes: existing.originalNodes,
        originalText: existing.originalText,
        existingRecord: existing,
      };
    }
    const originalNodes = Array.from(
      host.childNodes || host.children || []
    );
    return {
      originalNodes,
      originalText:
        originalNodes.length === 0 ? String(host.textContent || "") : "",
      existingRecord: null,
    };
  };

  const restoreFallbackRecords = (doc = null) => {
    let restoredCount = 0;
    const remaining = [];
    state.fallbackRecords.forEach((record) => {
      if (doc && record.doc && record.doc !== doc) {
        remaining.push(record);
        return;
      }
      try {
        record.host.textContent = "";
        if (record.originalNodes.length > 0) {
          record.originalNodes.forEach((node) => {
            record.host.appendChild(node);
          });
        } else {
          record.host.textContent = record.originalText;
        }
        restoredCount += 1;
      } catch (_) {
        remaining.push(record);
      }
    });
    state.fallbackRecords = remaining;
    if (restoredCount > 0) {
      state.renderedKey = "";
    }
    return restoredCount;
  };

  const clearNotice = (doc) => {
    try {
      const existing =
        (typeof doc.getElementById === "function" &&
          doc.getElementById(S1P_THREAD_API_NOTICE_ID)) ||
        doc.querySelector?.(`#${S1P_THREAD_API_NOTICE_ID}`);
      if (existing) {
        if (typeof existing.remove === "function") {
          existing.remove();
        } else {
          existing.parentNode?.removeChild?.(existing);
        }
      }
    } catch (_) {}
  };

  const restoreRevealedBlockedPosts = (doc = null) => {
    let restoredCount = 0;
    const remainingRecords = [];
    state.revealedRecords.forEach((record) => {
      if (doc && record.postTable?.ownerDocument && record.postTable.ownerDocument !== doc) {
        remainingRecords.push(record);
        return;
      }
      try {
        const table = record.postTable;
        const isConnected =
          table?.isConnected === true ||
          (table?.isConnected !== false && Boolean(table?.parentNode));
        if (!isConnected) {
          return;
        }
        const contentMatches =
          !record.revealedContainer ||
          record.revealedContainer.parentNode === record.contentCell ||
          record.contentCell.contains?.(record.revealedContainer) === true;
        if (!contentMatches) {
          return;
        }
        record.contentCell.textContent = "";
        if (record.originalNodes.length > 0) {
          record.originalNodes.forEach((node) => {
            record.contentCell.appendChild(node);
          });
        } else {
          record.contentCell.textContent = record.originalText;
        }
        record.lockedElements.forEach((node) => {
          node.classList?.add?.("locked");
        });
        if (record.hadTableLocked) {
          record.postTable.classList?.add?.("locked");
        }
        const currentSettings = readCurrentSettings();
        const shouldFallbackHide =
          currentSettings?.enableGeneralSettings === true &&
          currentSettings?.hideSystemBlockedPosts === true &&
          (record.lockedElements.length > 0 || record.hadTableLocked === true);
        if (shouldFallbackHide) {
          record.postTable.classList?.add?.(
            "s1p-system-blocked-fallback-hidden"
          );
        } else {
          record.postTable.classList?.remove?.(
            "s1p-system-blocked-fallback-hidden"
          );
        }
        record.postTable.removeAttribute?.("data-s1p-thread-api-revealed");
        record.badge?.remove?.();
        restoredCount += 1;
      } catch (_) {
        // 还原失败时不丢弃记录，避免失去原状态引用。
        remainingRecords.push(record);
      }
    });
    state.revealedRecords = remainingRecords;
    if (restoredCount > 0) {
      state.revealAttemptedKey = "";
      state.revealFailedKey = "";
    }
    return restoredCount;
  };

  const appendNoticePreservingPage = (doc, notice) => {
    const host =
      doc.querySelector?.("#ct") ||
      doc.querySelector?.("#wp") ||
      doc.body ||
      doc.documentElement;
    if (!host) {
      return false;
    }
    if (typeof host.insertBefore === "function" && host.firstChild) {
      host.insertBefore(notice, host.firstChild);
    } else if (typeof host.appendChild === "function") {
      host.appendChild(notice);
    } else {
      return false;
    }
    return true;
  };

  const openLoginModal = ({
    doc = getDocument(),
    storage = getStorage(),
    locationLike = getLocation(),
    fetchImpl = getFetch(),
    settingsSnapshot = null,
    sanitizeHtml = sanitizeHtmlFragment,
    showMessageFn = showMessage,
    onLoggedIn = null,
    onLoginStateChange = null,
  } = {}) => {
    if (typeof createAdvancedConfirmationModal !== "function") {
      return null;
    }
    let usernameInput = null;
    let passwordInput = null;
    let selectedQuestionId = "0";
    let questionIdControl = null;
    let questionIdMenu = null;
    let questionIdOptions = [];
    let questionLabel = null;
    let closeQuestionMenu = () => {};
    let answerInput = null;
    let submitPromise = null;
    let cancelled = false;
    const targetDoc = doc || getDocument();

    const clearSensitiveInputs = () => {
      if (passwordInput) {
        passwordInput.value = "";
      }
      if (answerInput) {
        answerInput.value = "";
      }
      closeQuestionMenu();
    };

    const runLogin = async () => {
      const username = normalizeText(usernameInput?.value);
      const password = String(passwordInput?.value ?? "");
      const questionId = selectedQuestionId || "0";
      const answer = String(answerInput?.value ?? "");
      if (!username || !password) {
        showMessageFn?.("请输入用户名和密码", false);
        return { ok: false, message: "请输入用户名和密码" };
      }
      if (questionId !== "0" && !answer.trim()) {
        showMessageFn?.("请输入安全提问答案", false);
        return { ok: false, message: "请输入安全提问答案" };
      }
      const result = await fetchS1pThreadApiLogin({
        username,
        password,
        questionId,
        answer,
        fetchImpl: fetchImpl || getFetch(),
      }).catch((error) => ({
        ok: false,
        message: error?.message || "App 登录失败",
      }));
      if (cancelled) {
        return { ok: false, message: "已取消" };
      }
      if (!result.ok) {
        showMessageFn?.(result.message || "App 登录失败", false);
        return result;
      }
      const saved = saveS1pThreadApiSid(storage, result.sid);
      if (!saved) {
        showMessageFn?.("App 登录成功，但 sid 保存失败", false);
        return { ok: false, message: "sid 保存失败" };
      }
      clearSensitiveInputs();
      clearNotice(targetDoc);
      try {
        onLoginStateChange?.(true);
      } catch (_) {}
      showMessageFn?.("App 登录成功，正在读取帖子", true);
      if (typeof onLoggedIn === "function") {
        await onLoggedIn(result);
      } else {
        await ensureFallback({
          force: true,
          doc: targetDoc,
          locationLike,
          storage,
          fetchImpl,
          sanitizeHtml,
          showMessageFn,
        });
        await revealBlockedPosts({
          force: true,
          doc: targetDoc,
          locationLike,
          storage,
          fetchImpl,
          sanitizeHtml,
          showMessageFn,
        });
      }
      return result;
    };

    const modal = createAdvancedConfirmationModal(
      "S1Plus App 登录",
      "使用 Stage1st 账号登录 App 接口。只保存 sid，不保存密码与安全提问答案。",
      [
        {
          text: "取消",
          className: "s1p-cancel",
          action: () => {
            cancelled = true;
            clearSensitiveInputs();
          },
        },
        {
          text: "登录",
          className: "s1p-confirm",
          awaitAction: true,
          action: () => {
            submitPromise = runLogin();
            return submitPromise.then((result) => result?.ok === true);
          },
        },
      ],
      {
        modalClassName: "s1p-app-login-modal",
        onDismiss: () => {
          cancelled = true;
          clearSensitiveInputs();
        },
      }
    );

    if (modal && typeof modal.querySelector === "function") {
      const body = modal.querySelector(".s1p-confirm-body");
      if (body) {
        const fields = targetDoc.createElement("div");
        fields.className = "s1p-app-login-fields";

        usernameInput = targetDoc.createElement("input");
        usernameInput.type = "text";
        usernameInput.className = "s1p-input s1p-confirm-input-field";
        usernameInput.placeholder = "用户名";
        usernameInput.autocomplete = "username";

        passwordInput = targetDoc.createElement("input");
        passwordInput.type = "password";
        passwordInput.className = "s1p-input s1p-confirm-input-field";
        passwordInput.placeholder = "密码";
        passwordInput.autocomplete = "current-password";

        const questionField = targetDoc.createElement("div");
        questionField.className = "s1p-app-login-question";

        questionIdControl = targetDoc.createElement("button");
        questionIdControl.type = "button";
        questionIdControl.className = "s1p-input s1p-app-login-select-btn";
        questionIdControl.setAttribute("aria-haspopup", "listbox");
        questionIdControl.setAttribute("aria-expanded", "false");
        questionIdControl.setAttribute(
          "aria-controls",
          "s1p-app-login-question-menu"
        );

        questionLabel = targetDoc.createElement("span");
        questionLabel.className = "s1p-app-login-select-label";
        questionLabel.textContent = S1P_THREAD_API_LOGIN_QUESTIONS[0].label;
        questionIdControl.appendChild(questionLabel);

        questionIdMenu = targetDoc.createElement("div");
        questionIdMenu.id = "s1p-app-login-question-menu";
        questionIdMenu.className = "s1p-app-login-question-menu";
        questionIdMenu.setAttribute("role", "listbox");
        questionIdMenu.style.display = "none";

        answerInput = targetDoc.createElement("input");
        answerInput.type = "text";
        answerInput.className = "s1p-input s1p-confirm-input-field";
        answerInput.name = "answer";
        answerInput.placeholder = "安全提问答案";
        answerInput.autocomplete = "off";

        let focusedQuestionIndex = 0;
        let removeQuestionOutsideListener = () => {};
        let removeQuestionViewportListeners = () => {};
        let removeBackdropClickSuppressor = () => {};

        const getQuestionAriaLabel = (entry) =>
          entry.value === "0"
            ? "安全提问，未设置"
            : `安全提问：${entry.label}`;
        questionIdControl.setAttribute(
          "aria-label",
          getQuestionAriaLabel(S1P_THREAD_API_LOGIN_QUESTIONS[0])
        );

        const getSelectedQuestionIndex = () =>
          Math.max(
            0,
            S1P_THREAD_API_LOGIN_QUESTIONS.findIndex(
              (entry) => entry.value === selectedQuestionId
            )
          );

        const focusQuestionOption = (index) => {
          const count = questionIdOptions.length;
          if (!count) {
            return;
          }
          const nextIndex = Math.max(0, Math.min(count - 1, index));
          focusedQuestionIndex = nextIndex;
          questionIdOptions[nextIndex].focus?.();
        };

        const suppressNextBackdropClick = () => {
          removeBackdropClickSuppressor();
          const handleClick = (event) => {
            removeBackdropClickSuppressor();
            if (event?.target === modal) {
              event.stopPropagation?.();
              event.preventDefault?.();
            }
          };
          targetDoc.addEventListener?.("click", handleClick, true);
          removeBackdropClickSuppressor = () => {
            targetDoc.removeEventListener?.("click", handleClick, true);
            removeBackdropClickSuppressor = () => {};
          };
        };

        const positionQuestionMenu = () => {
          if (
            !questionIdControl ||
            typeof questionIdControl.getBoundingClientRect !== "function"
          ) {
            return;
          }
          const rect = questionIdControl.getBoundingClientRect();
          if (!rect) {
            return;
          }
          const view = targetDoc.defaultView || null;
          const viewportHeight =
            Number(view?.innerHeight) ||
            Number(targetDoc.documentElement?.clientHeight) ||
            0;
          const viewportWidth =
            Number(view?.innerWidth) ||
            Number(targetDoc.documentElement?.clientWidth) ||
            0;
          if (!viewportHeight) {
            return;
          }
          const gap = 6;
          const viewportInset = 12;
          const spaceBelow = Math.max(
            0,
            viewportHeight - rect.bottom - gap - viewportInset
          );
          const spaceAbove = Math.max(
            0,
            rect.top - gap - viewportInset
          );
          const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
          const availableHeight = openUp ? spaceAbove : spaceBelow;
          const maxHeight = Math.max(48, Math.min(300, availableHeight));
          let left = Math.max(viewportInset, rect.left);
          let width = Math.max(0, rect.width);
          if (viewportWidth > 0) {
            width = Math.min(
              width,
              Math.max(120, viewportWidth - left - viewportInset)
            );
            if (left + width > viewportWidth - viewportInset) {
              left = Math.max(
                viewportInset,
                viewportWidth - width - viewportInset
              );
            }
          }
          questionIdMenu.style.left = `${left}px`;
          questionIdMenu.style.width = `${width}px`;
          questionIdMenu.style.right = "auto";
          questionIdMenu.style.maxHeight = `${maxHeight}px`;
          if (openUp) {
            questionIdMenu.style.top = "auto";
            questionIdMenu.style.bottom = `${Math.max(
              viewportInset,
              viewportHeight - rect.top + gap
            )}px`;
          } else {
            questionIdMenu.style.bottom = "auto";
            questionIdMenu.style.top = `${Math.min(
              viewportHeight - viewportInset,
              rect.bottom + gap
            )}px`;
          }
        };

        const setQuestionMenuOpen = (open, { focusOption = false } = {}) => {
          const isOpen = Boolean(open);
          questionIdMenu.style.display = isOpen ? "" : "none";
          questionIdControl.setAttribute(
            "aria-expanded",
            isOpen ? "true" : "false"
          );
          modal.classList[isOpen ? "add" : "remove"](
            "s1p-app-login-question-open"
          );
          removeQuestionOutsideListener();
          removeQuestionViewportListeners();
          removeBackdropClickSuppressor();
          if (!isOpen) {
            return;
          }
          positionQuestionMenu();
          const view = targetDoc.defaultView || null;
          const reposition = () => positionQuestionMenu();
          view?.addEventListener?.("resize", reposition);
          body.addEventListener("scroll", reposition);
          removeQuestionViewportListeners = () => {
            view?.removeEventListener?.("resize", reposition);
            body.removeEventListener("scroll", reposition);
            removeQuestionViewportListeners = () => {};
          };
          const handleOutsideMouseDown = (event) => {
            const target = event?.target;
            if (
              questionField.contains?.(target) ||
              questionIdMenu.contains?.(target)
            ) {
              return;
            }
            setQuestionMenuOpen(false);
            if (target === modal) {
              suppressNextBackdropClick();
            }
          };
          targetDoc.addEventListener?.(
            "mousedown",
            handleOutsideMouseDown,
            true
          );
          removeQuestionOutsideListener = () => {
            targetDoc.removeEventListener?.(
              "mousedown",
              handleOutsideMouseDown,
              true
            );
            removeQuestionOutsideListener = () => {};
          };
          if (focusOption) {
            focusQuestionOption(focusedQuestionIndex);
          }
        };
        closeQuestionMenu = () => setQuestionMenuOpen(false);

        const handleQuestionKeyDown = (event) => {
          const key = event?.key;
          if (!key) {
            return;
          }
          const isOpen = questionIdMenu.style.display !== "none";
          if (key === "Escape") {
            if (isOpen) {
              event.preventDefault?.();
              event.stopPropagation?.();
              closeQuestionMenu();
              questionIdControl.focus?.();
            }
            return;
          }
          if (
            key !== "ArrowDown" &&
            key !== "ArrowUp" &&
            key !== "Home" &&
            key !== "End"
          ) {
            return;
          }
          event.preventDefault?.();
          const count = questionIdOptions.length;
          if (!count) {
            return;
          }
          if (!isOpen) {
            focusedQuestionIndex =
              key === "Home"
                ? 0
                : key === "End"
                  ? count - 1
                  : getSelectedQuestionIndex();
            setQuestionMenuOpen(true, { focusOption: true });
            return;
          }
          const current =
            focusedQuestionIndex >= 0 && focusedQuestionIndex < count
              ? focusedQuestionIndex
              : getSelectedQuestionIndex();
          let next = current;
          if (key === "ArrowDown") {
            next = (current + 1) % count;
          } else if (key === "ArrowUp") {
            next = (current - 1 + count) % count;
          } else if (key === "Home") {
            next = 0;
          } else if (key === "End") {
            next = count - 1;
          }
          focusQuestionOption(next);
        };

        const handleQuestionFocusOut = (event) => {
          if (questionIdMenu.style.display === "none") {
            return;
          }
          const nextTarget = event?.relatedTarget;
          if (
            nextTarget &&
            (questionField.contains?.(nextTarget) ||
              questionIdMenu.contains?.(nextTarget))
          ) {
            return;
          }
          closeQuestionMenu();
        };

        const selectQuestion = (value, { restoreFocus = true } = {}) => {
          const normalizedValue = normalizeText(value) || "0";
          const match =
            S1P_THREAD_API_LOGIN_QUESTIONS.find(
              (entry) => entry.value === normalizedValue
            ) || S1P_THREAD_API_LOGIN_QUESTIONS[0];
          selectedQuestionId = match.value;
          questionLabel.textContent = match.label;
          questionIdControl.setAttribute(
            "aria-label",
            getQuestionAriaLabel(match)
          );
          focusedQuestionIndex = getSelectedQuestionIndex();
          questionIdOptions.forEach((optionButton) => {
            const selected =
              optionButton.getAttribute("data-value") === selectedQuestionId;
            optionButton.setAttribute(
              "aria-selected",
              selected ? "true" : "false"
            );
            optionButton.classList[selected ? "add" : "remove"](
              "is-selected"
            );
          });
          answerInput.style.display =
            selectedQuestionId === "0" ? "none" : "";
          closeQuestionMenu();
          if (restoreFocus) {
            questionIdControl.focus?.();
          }
        };

        questionIdControl.addEventListener("click", () => {
          const willOpen = questionIdMenu.style.display === "none";
          setQuestionMenuOpen(willOpen);
        });
        questionField.addEventListener("keydown", handleQuestionKeyDown);
        questionIdMenu.addEventListener("keydown", handleQuestionKeyDown);
        questionField.addEventListener("focusout", handleQuestionFocusOut);
        questionIdMenu.addEventListener("focusout", handleQuestionFocusOut);

        questionIdOptions = S1P_THREAD_API_LOGIN_QUESTIONS.map((entry) => {
          const option = targetDoc.createElement("button");
          option.type = "button";
          option.className = "s1p-app-login-question-option";
          option.setAttribute("role", "option");
          option.setAttribute("data-value", entry.value);
          option.textContent = entry.label;
          option.addEventListener("click", () => selectQuestion(entry.value));
          questionIdMenu.appendChild(option);
          return option;
        });
        selectQuestion("0", { restoreFocus: false });

        questionField.appendChild(questionIdControl);

        fields.appendChild(usernameInput);
        fields.appendChild(passwordInput);
        fields.appendChild(questionField);
        fields.appendChild(answerInput);
        body.appendChild(fields);
        modal.appendChild(questionIdMenu);
      }
    }

    return {
      modal,
      usernameInput,
      passwordInput,
      questionIdControl,
      questionIdMenu,
      questionIdOptions,
      answerInput,
      getQuestionId: () => selectedQuestionId,
      submit: () => {
        submitPromise = runLogin();
        return submitPromise;
      },
      getSubmitPromise: () => submitPromise,
    };
  };

  const showThreadApiAuthExpiredNotice = ({
    doc,
    storage,
    locationLike,
    fetchImpl,
    sanitizeHtml,
    showMessageFn,
    expectedSid = null,
  }) => {
    if (
      expectedSid !== null &&
      readS1pThreadApiSid(storage) !== String(expectedSid || "")
    ) {
      return false;
    }
    clearS1pThreadApiSid(storage);
    state.revealAttemptedKey = "";
    state.revealFailedKey = "";
    clearNotice(doc);
    const notice = createNoticeElement({
      doc,
      message: "App 登录已过期，请重新登录",
      actionLabel: "重新登录",
      onAction: () =>
        openLoginModal({
          doc,
          storage,
          locationLike,
          fetchImpl,
          sanitizeHtml,
          showMessageFn,
        }),
    });
    appendNoticePreservingPage(doc, notice);
    try {
      showMessageFn?.("App 登录已过期，请重新登录", false);
    } catch (_) {}
    return true;
  };

  const renderSuccess = ({
    doc,
    metadata,
    pageData,
    tid,
    pageNo,
    sid,
    storage,
    locationLike,
    fetchImpl,
    settingsSnapshot,
    sanitizeHtml,
    showMessageFn,
    authExpired = false,
  }) => {
    const baseUrl = String(locationLike?.href || "https://stage1st.com/2b/");
    const pageSize =
      Number(pageData.pageSize) > 0
        ? Number(pageData.pageSize)
        : S1P_THREAD_API_POSTS_PER_PAGE;
    const metadataReplies = Number(metadata?.replies);
    const pageReplies = Number(pageData.totalCount ?? pageData.thread?.replies);
    const replies = Math.max(
      Number.isFinite(metadataReplies) && metadataReplies > 0
        ? metadataReplies
        : 0,
      Number.isFinite(pageReplies) && pageReplies > 0 ? pageReplies : 0
    );
    const totalPages = computeS1pThreadApiTotalPages(replies, pageSize);
    const resolvedPageNo = clampPageNumber(
      pageData.pageNo || pageNo,
      totalPages
    );
    const subject =
      metadata?.subject ||
      pageData.thread?.subject ||
      `帖子 #${tid}`;
    if (!Array.isArray(pageData.posts) || pageData.posts.length === 0) {
      return { status: "failed", reason: "empty_posts" };
    }
    const hostInfo = prepareThreadApiRenderHost(doc);
    const host = hostInfo?.host;
    if (!host) {
      return { status: "failed", reason: "no_host" };
    }
    const { originalNodes, originalText, existingRecord } =
      getThreadApiOriginalHostContent(doc, host);
    const preservedChromeNodes = hostInfo.shouldPreserveChrome
      ? originalNodes.filter((node) => isS1pThreadApiChromeNode(node))
      : [];

    let container;
    try {
      container = doc.createElement("div");
      container.className = "s1p-thread-api-container";
      container.setAttribute("data-s1p-thread-api", "true");

    const header = doc.createElement("div");
    header.className = "s1p-thread-api-header";
    const title = doc.createElement("h1");
    title.className = "ts";
    const subjectSpan = doc.createElement("span");
    subjectSpan.id = "thread_subject";
    subjectSpan.textContent = subject;
    title.appendChild(subjectSpan);
    header.appendChild(title);

    const meta = doc.createElement("div");
    meta.className = "s1p-thread-api-meta";
    const metaParts = [
      `第 ${resolvedPageNo} / ${totalPages} 页`,
      `本页 ${pageData.posts.length} 楼`,
    ];
    if (metadata?.fname) {
      metaParts.push(metadata.fname);
    }
    if (metadata?.author) {
      metaParts.push(`楼主 ${metadata.author}`);
    }
    meta.textContent = metaParts.join(" · ");
    header.appendChild(meta);

    const usedMobile = pageData.source !== "app";
    const noticeMessage = usedMobile
      ? authExpired
        ? `App 登录已过期，请重新登录，已通过移动版 API 加载（第 ${resolvedPageNo} / ${totalPages} 页，每页 ${pageSize} 楼）`
        : sid
          ? `App 接口暂不可用，已通过移动版 API 加载（第 ${resolvedPageNo} / ${totalPages} 页，每页 ${pageSize} 楼）`
          : `未检测到 App 登录态，已通过移动版 API 加载（第 ${resolvedPageNo} / ${totalPages} 页，每页 ${pageSize} 楼）`
      : `已通过 App API 加载（第 ${resolvedPageNo} / ${totalPages} 页，每页 ${pageSize} 楼）`;
    const showLoginAction = usedMobile;
    const notice = createNoticeElement({
      doc,
      message: noticeMessage,
      actionLabel: showLoginAction
        ? authExpired || sid
          ? "重新登录"
          : "App 登录"
        : "",
      onAction: showLoginAction
        ? () => {
            openLoginModal({
              doc,
              storage,
              locationLike,
              fetchImpl,
              sanitizeHtml,
              showMessageFn,
              onLoggedIn: () =>
                ensureFallback({
                  force: true,
                  doc,
                  locationLike,
                  storage,
                  fetchImpl,
                  sanitizeHtml,
                  showMessageFn,
                }),
            });
          }
        : null,
    });
    header.appendChild(notice);
    header.appendChild(
      renderPager({
        doc,
        tid,
        pageNo: resolvedPageNo,
        totalPages,
      })
    );
    container.appendChild(header);

      const postlist = doc.createElement("div");
      postlist.id = "postlist";
      postlist.className = "pl bm s1p-api-postlist";
      let renderedPostCount = 0;
      pageData.posts.forEach((post) => {
        try {
          postlist.appendChild(
            renderThreadApiPost({
              doc,
              post,
              tid,
              pageNo: resolvedPageNo,
              sanitizeHtml,
              baseUrl,
            })
          );
          renderedPostCount += 1;
        } catch (_) {
          // 单个楼层渲染失败时跳过，避免整页丢失。
        }
      });
      if (renderedPostCount === 0) {
        throw new Error("没有可渲染的楼层");
      }
      container.appendChild(postlist);
    } catch (error) {
      return { status: "failed", reason: "render_failed", error };
    }

    if (existingRecord) {
      state.fallbackRecords = state.fallbackRecords.filter(
        (record) => record !== existingRecord
      );
    }
    clearNotice(doc);
    host.textContent = "";
    preservedChromeNodes.forEach((node) => {
      host.appendChild(node);
    });
    host.appendChild(container);
    state.fallbackRecords.push({
      doc,
      host,
      originalNodes,
      originalText,
      container,
    });

    return {
      status: "rendered",
      source: pageData.source,
      tid,
      pageNo: resolvedPageNo,
      totalPages,
      postCount: pageData.posts.length,
      subject,
    };
  };

  const renderFailure = ({
    doc,
    tid,
    pageNo,
    sid,
    error,
    locationLike,
    storage,
    fetchImpl,
    settingsSnapshot,
    sanitizeHtml,
    showMessageFn,
    authExpired = false,
  }) => {
    clearNotice(doc);
    const reason = normalizeText(error?.message) || "未知错误";
    const message = authExpired
      ? `App 登录已过期，请重新登录：${reason}`
      : sid
        ? `读取帖子失败：${reason}`
        : `未找到 App 登录态，且移动版 API 加载失败：${reason}`;
    const notice = createNoticeElement({
      doc,
      message,
      actionLabel: authExpired || sid ? "重新登录" : "App 登录",
      onAction: () =>
        openLoginModal({
          doc,
          storage,
          locationLike,
          fetchImpl,
          sanitizeHtml,
          showMessageFn,
          onLoggedIn: () =>
            ensureFallback({
              force: true,
              doc,
              locationLike,
              storage,
              fetchImpl,
              sanitizeHtml,
              showMessageFn,
            }),
        }),
    });
    appendNoticePreservingPage(doc, notice);
    return {
      status: "failed",
      tid,
      pageNo,
      reason,
      error,
    };
  };

  const ensureFallback = async (overrides = {}) => {
    const {
      settings,
      doc,
      locationLike,
      storage,
      fetchImpl,
      sanitizeHtml,
      showMessageFn,
    } = resolveDependencies(overrides);

    if (!isThreadApiFeatureEnabled(settings)) {
      const restoredCount = restoreFallbackRecords(doc);
      clearNotice(doc);
      return {
        status: restoredCount > 0 ? "restored" : "skipped",
        reason:
          settings?.enableGeneralSettings !== true
            ? "general_settings_disabled"
            : "restore_blocked_content_disabled",
        restoredCount,
      };
    }
    if (!shouldS1pUseThreadApiFallback({ doc, locationLike })) {
      return { status: "skipped", reason: "not_eligible" };
    }
    const parsed = parseS1pThreadApiLocation(locationLike || {});
    if (!parsed.tid || !parsed.isThreadUrl) {
      return { status: "skipped", reason: "not_thread_url" };
    }
    const tid = parsed.tid;
    const pageNo = parsed.page;
    const key = `${tid}:${pageNo}`;
    if (!overrides.force && state.renderedKey === key) {
      return { status: "skipped", reason: "already_rendered" };
    }
    if (state.inFlight && state.inFlightKey === key && !overrides.force) {
      return state.inFlight;
    }
    if (!fetchImpl || typeof fetchImpl !== "function") {
      return {
        status: "failed",
        reason: "fetch_unavailable",
      };
    }

    const runGeneration = ++state.fallbackGeneration;
    const isStaleRun = () => state.fallbackGeneration !== runGeneration;
    const runPromise = (async () => {
      const sid = readS1pThreadApiSid(storage);
      let metadata = null;
      try {
        metadata = await fetchThreadApiMetadata({ tid, fetchImpl });
      } catch (_) {
        metadata = null;
      }
      if (isStaleRun()) {
        return { status: "skipped", reason: "stale_run" };
      }

      let pageData;
      let authExpired = false;
      let activeSid = sid;
      try {
        pageData = await fetchS1pThreadApiPage({
          tid,
          pageNo,
          sid,
          fetchImpl,
        });
        if (isStaleRun()) {
          return { status: "skipped", reason: "stale_run" };
        }
        if (readS1pThreadApiSid(storage) !== sid) {
          return { status: "skipped", reason: "auth_changed" };
        }
        authExpired = pageData.appAuthExpired === true;
        if (authExpired) {
          clearS1pThreadApiSid(storage);
          activeSid = "";
          state.revealAttemptedKey = "";
          state.revealFailedKey = "";
        }
      } catch (error) {
        if (isStaleRun()) {
          return { status: "skipped", reason: "stale_run" };
        }
        if (readS1pThreadApiSid(storage) !== sid) {
          return { status: "skipped", reason: "auth_changed" };
        }
        const currentSettings = readCurrentSettings(settings);
        if (!isThreadApiFeatureEnabled(currentSettings)) {
          const restoredCount = restoreFallbackRecords(doc);
          clearNotice(doc);
          return {
            status: restoredCount > 0 ? "restored" : "skipped",
            reason: "settings_disabled_after_fetch",
            restoredCount,
          };
        }
        authExpired = error?.s1pCode === "app_login_required";
        if (authExpired) {
          clearS1pThreadApiSid(storage);
          activeSid = "";
          state.revealAttemptedKey = "";
          state.revealFailedKey = "";
        }
        return renderFailure({
          doc,
          tid,
          pageNo,
          sid: activeSid,
          error,
          authExpired,
          locationLike,
          storage,
          fetchImpl,
          settingsSnapshot: currentSettings,
          sanitizeHtml,
          showMessageFn,
        });
      }

      if (isStaleRun()) {
        return { status: "skipped", reason: "stale_run" };
      }
      const currentSettings = readCurrentSettings(settings);
      if (!isThreadApiFeatureEnabled(currentSettings)) {
        const restoredCount = restoreFallbackRecords(doc);
        clearNotice(doc);
        return {
          status: restoredCount > 0 ? "restored" : "skipped",
          reason: "settings_disabled_after_fetch",
          restoredCount,
        };
      }
      if (!metadata) {
        metadata = {
          tid,
          subject: pageData.thread?.subject || `帖子 #${tid}`,
          author: pageData.thread?.author || "",
          authorid: pageData.thread?.authorid || "",
          replies: pageData.totalCount || pageData.thread?.replies || 0,
          fid: pageData.thread?.fid || "",
          fname: "",
          source: pageData.source,
        };
      }

      const result = renderSuccess({
        doc,
        metadata,
        pageData,
        tid,
        pageNo,
        sid: activeSid,
        storage,
        locationLike,
        fetchImpl,
        settingsSnapshot: currentSettings,
        sanitizeHtml,
        showMessageFn,
        authExpired,
      });
      if (result.status === "rendered") {
        state.renderedKey = key;
        return result;
      }
      return renderFailure({
        doc,
        tid,
        pageNo,
        sid,
        error:
          result.error ||
          makeThreadApiError(result.reason || "整页渲染失败", "render_failed"),
        authExpired,
        locationLike,
        storage,
        fetchImpl,
        settingsSnapshot: currentSettings,
        sanitizeHtml,
        showMessageFn,
      });
    })();

    state.inFlight = runPromise;
    state.inFlightKey = key;
    try {
      return await runPromise;
    } finally {
      if (state.inFlight === runPromise) {
        state.inFlight = null;
        state.inFlightKey = "";
      }
    }
  };

  const revealBlockedPosts = async (overrides = {}) => {
    const {
      settings,
      doc,
      locationLike,
      storage,
      fetchImpl,
      sanitizeHtml,
      showMessageFn,
      setSanitizedIconHtml: setIconHtml,
      refreshPostTables: refreshPostTablesFn,
    } = resolveDependencies(overrides);

    if (!isThreadApiFeatureEnabled(settings)) {
      const restoredCount = restoreRevealedBlockedPosts(doc);
      state.revealAttemptedKey = "";
      state.revealFailedKey = "";
      clearNotice(doc);
      return {
        status: restoredCount > 0 ? "restored" : "skipped",
        reason:
          settings?.enableGeneralSettings !== true
            ? "general_settings_disabled"
            : "restore_blocked_content_disabled",
        restoredCount,
      };
    }
    const parsed = parseS1pThreadApiLocation(locationLike || {});
    if (!parsed.tid || !parsed.isThreadUrl) {
      return { status: "skipped", reason: "not_thread_url" };
    }
    if (isS1pThreadApiChallengePage(doc)) {
      return { status: "skipped", reason: "challenge_page" };
    }
    if (!hasNormalThreadPostDom(doc)) {
      return { status: "skipped", reason: "no_normal_thread_dom" };
    }

    let candidates = getSystemBlockedPostCandidates(doc);
    if (candidates.length === 0) {
      return { status: "skipped", reason: "no_blocked_posts" };
    }

    let sid = readS1pThreadApiSid(storage);
    if (!sid || !fetchImpl || typeof fetchImpl !== "function") {
      return { status: "skipped", reason: "no_app_sid" };
    }

    let key = `${parsed.tid}:${parsed.page}:${candidates
      .map((candidate) => candidate.pid)
      .sort()
      .join(",")}`;
    let failedKey = `${key}:${sid}`;
    if (!overrides.force && state.revealAttemptedKey === key) {
      return { status: "skipped", reason: "already_attempted" };
    }
    if (!overrides.force && state.revealFailedKey === failedKey) {
      return { status: "skipped", reason: "already_failed" };
    }
    let lastWaitedSameKeyResult = null;
    while (state.revealInFlight) {
      const existing = state.revealInFlight;
      const existingKey = state.revealInFlightKey;
      if (!overrides.force && existingKey === key) {
        return existing;
      }
      const existingResult = await existing.catch(() => null);
      if (state.revealInFlight === existing) {
        state.revealInFlight = null;
        state.revealInFlightKey = "";
      }
      if (existingKey === key) {
        if (existingResult?.status === "revealed") {
          return existingResult;
        }
        if (lastWaitedSameKeyResult) {
          return existingResult || lastWaitedSameKeyResult;
        }
        lastWaitedSameKeyResult =
          existingResult || { status: "skipped", reason: "app_api_failed" };
      }
    }

    sid = readS1pThreadApiSid(storage);
    if (!sid || !fetchImpl || typeof fetchImpl !== "function") {
      return { status: "skipped", reason: "no_app_sid" };
    }
    const refreshedCandidates = getSystemBlockedPostCandidates(doc);
    if (refreshedCandidates.length > 0) {
      candidates = refreshedCandidates;
    }
    const settingsAfterWait = readCurrentSettings(settings);
    if (!isThreadApiFeatureEnabled(settingsAfterWait)) {
      const restoredCount = restoreRevealedBlockedPosts(doc);
      state.revealAttemptedKey = "";
      state.revealFailedKey = "";
      clearNotice(doc);
      return {
        status: restoredCount > 0 ? "restored" : "skipped",
        reason: "settings_disabled_after_wait",
        restoredCount,
      };
    }
    key = `${parsed.tid}:${parsed.page}:${candidates
      .map((candidate) => candidate.pid)
      .sort()
      .join(",")}`;
    failedKey = `${key}:${sid}`;
    if (!overrides.force && state.revealAttemptedKey === key) {
      return { status: "skipped", reason: "already_attempted" };
    }
    if (!overrides.force && state.revealFailedKey === failedKey) {
      return { status: "skipped", reason: "already_failed" };
    }

    const runPromise = (async () => {
      const runRevealGeneration = state.revealGeneration;
      const requestSid = sid;
      let pageData;
      try {
        pageData = await fetchAppThreadPage({
          tid: parsed.tid,
          pageNo: parsed.page,
          sid,
          fetchImpl,
        });
      } catch (error) {
        if (
          state.revealGeneration !== runRevealGeneration ||
          readS1pThreadApiSid(storage) !== requestSid
        ) {
          return { status: "skipped", reason: "auth_changed" };
        }
        if (error?.s1pCode === "app_login_required") {
          showThreadApiAuthExpiredNotice({
            doc,
            storage,
            locationLike,
            fetchImpl,
            sanitizeHtml,
            showMessageFn,
            expectedSid: requestSid,
          });
          return { status: "skipped", reason: "app_login_expired" };
        }
        // 瞬时失败不写入终态 key，后续投影/登录后仍可重试。
        return { status: "skipped", reason: "app_api_failed" };
      }
      if (
        state.revealGeneration !== runRevealGeneration ||
        readS1pThreadApiSid(storage) !== requestSid
      ) {
        return { status: "skipped", reason: "auth_changed" };
      }
      clearNotice(doc);

      const currentSettings = readCurrentSettings(settings);
      if (!isThreadApiFeatureEnabled(currentSettings)) {
        const restoredCount = restoreRevealedBlockedPosts(doc);
        state.revealAttemptedKey = "";
        state.revealFailedKey = "";
        clearNotice(doc);
        return {
          status: restoredCount > 0 ? "restored" : "skipped",
          reason: "settings_disabled_after_fetch",
          restoredCount,
        };
      }

      const postsByPid = new Map();
      (pageData.posts || []).forEach((post) => {
        if (post && post.pid) {
          postsByPid.set(post.pid, post);
        }
      });

      const baseUrl = String(
        locationLike?.href || "https://stage1st.com/2b/"
      );
      let revealedCount = 0;
      const revealedPostTables = [];
      candidates.forEach((candidate) => {
        const post = postsByPid.get(candidate.pid);
        if (!post) {
          return;
        }
        if (
          candidate.postTable.getAttribute?.(
            "data-s1p-thread-api-revealed"
          ) === "true" ||
          candidate.contentCell.querySelector?.(
            `.${S1P_THREAD_API_REVEALED_CLASS}`
          ) ||
          state.revealedRecords.some(
            (record) => record.postTable === candidate.postTable
          )
        ) {
          return;
        }
        const message = String(post.message || "");
        if (!message || isS1pSystemBlockedPlaceholderMessage(message)) {
          return;
        }
        let sanitized;
        try {
          sanitized = sanitizeHtml(
            message,
            S1P_THREAD_API_CONTENT_TAGS,
            S1P_THREAD_API_CONTENT_ATTRS
          );
        } catch (_) {
          return;
        }
        if (!sanitized) {
          return;
        }

        try {
          const revealedContent = createRevealedPostContent({
            doc,
            contentCell: candidate.contentCell,
            pid: candidate.pid,
            sanitized,
            baseUrl,
          });
          if (!revealedContent) {
            return;
          }
          const { container } = revealedContent;

          const originalNodes = Array.from(
            candidate.contentCell.childNodes ||
              candidate.contentCell.children ||
              []
          );
          const originalText =
            originalNodes.length === 0
              ? String(candidate.contentCell.textContent || "")
              : "";
          const lockedElements = Array.from(
            candidate.postTable.querySelectorAll?.(".locked") || []
          );
          const hadTableLocked =
            candidate.postTable.classList?.contains?.("locked") === true;
          const hadFallbackHidden =
            candidate.postTable.classList?.contains?.(
              "s1p-system-blocked-fallback-hidden"
            ) === true;

          candidate.contentCell.textContent = "";
          candidate.contentCell.appendChild(container);

          lockedElements.forEach((node) => {
            node.classList?.remove?.("locked");
          });
          if (hadTableLocked) {
            candidate.postTable.classList?.remove?.("locked");
          }
          candidate.postTable.classList?.remove?.(
            "s1p-system-blocked-fallback-hidden"
          );
          candidate.postTable.setAttribute?.(
            "data-s1p-thread-api-revealed",
            "true"
          );
          const badge = addThreadApiRevealedBadge({
            doc,
            postTable: candidate.postTable,
            setSanitizedIconHtml: setIconHtml,
          });
          state.revealedRecords.push({
            postTable: candidate.postTable,
            contentCell: candidate.contentCell,
            originalNodes,
            originalText,
            lockedElements,
            hadTableLocked,
            hadFallbackHidden,
            badge,
            revealedContainer: container,
            pid: candidate.pid,
          });
          revealedPostTables.push(candidate.postTable);
          revealedCount += 1;
        } catch (_) {
          // 单楼解析或渲染失败时保持原楼层隐藏状态。
        }
      });

      if (revealedPostTables.length > 0) {
        try {
          refreshPostTablesFn?.(revealedPostTables);
        } catch (_) {}
      }

      if (revealedCount > 0) {
        clearNotice(doc);
        state.revealAttemptedKey = key;
        state.revealFailedKey = "";
      } else {
        state.revealFailedKey = failedKey;
      }

      return {
        status: revealedCount > 0 ? "revealed" : "skipped",
        reason: revealedCount > 0 ? "revealed" : "parse_or_match_failed",
        revealedCount,
        totalCandidates: candidates.length,
      };
    })();

    state.revealInFlight = runPromise;
    state.revealInFlightKey = key;
    try {
      return await runPromise;
    } finally {
      if (state.revealInFlight === runPromise) {
        state.revealInFlight = null;
        state.revealInFlightKey = "";
      }
    }
  };

  const isLoggedIn = () => Boolean(readS1pThreadApiSid(getStorage()));

  const logout = ({ doc = null, storage = null } = {}) => {
    const targetStorage = storage || getStorage();
    const cleared = clearS1pThreadApiSid(targetStorage);
    state.fallbackGeneration += 1;
    state.revealGeneration += 1;
    state.inFlight = null;
    state.inFlightKey = "";
    state.revealInFlight = null;
    state.revealInFlightKey = "";
    const restoredCount = restoreRevealedBlockedPosts(doc || getDocument());
    state.revealAttemptedKey = "";
    state.revealFailedKey = "";
    return { cleared, restoredCount };
  };

  const resetState = () => {
    state.inFlight = null;
    state.inFlightKey = "";
    state.renderedKey = "";
    state.revealInFlight = null;
    state.revealInFlightKey = "";
    state.revealAttemptedKey = "";
    state.revealFailedKey = "";
    state.revealedRecords = [];
    state.fallbackRecords = [];
    state.fallbackGeneration += 1;
    state.revealGeneration += 1;
  };

  return {
    ensureFallback,
    revealBlockedPosts,
    openLoginModal,
    isLoggedIn,
    logout,
    resetState,
  };
};

export const threadApiFallbackInternals = Object.freeze({
  hasNormalThreadPostDom,
  isS1pThreadApiChallengePage,
  isS1pSystemBlockedPlaceholderMessage,
  hasMeaningfulThreadApiContent,
  getSystemBlockedPostCandidates,
  postProcessSanitizedContent,
  normalizeThreadApiPost,
  normalizeThreadApiPosts,
  fetchThreadApiMetadata,
  fetchAppThreadPage,
  fetchMobileThreadPage,
  fetchS1pThreadApiPage,
  fetchS1pThreadApiLogin,
  renderThreadApiPost,
  renderPager,
  createNoticeElement,
});
