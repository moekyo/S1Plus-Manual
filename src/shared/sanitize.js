/**
 * HTML 文本节点转义，避免将用户数据直接作为 HTML 解析。
 * @param {any} value
 * @returns {string}
 */
export const escapeHTML = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * HTML 属性值转义（当前与文本转义策略一致，语义上便于区分用途）。
 * @param {any} value
 * @returns {string}
 */
export const escapeAttr = (value) => escapeHTML(value);

// 绝对链接白名单策略（收紧版）：
// 1) 允许任意 https 链接；
// 2) 允许同源 http 链接（兼容极少数同源回退场景）；
// 3) 不允许 mailto/tel/ftp 等协议，降低钓鱼或非预期跳转面。
export const isAllowedAbsoluteUrl = (parsedUrl) => {
  if (parsedUrl.protocol === "https:") {
    return true;
  }
  if (parsedUrl.protocol === "http:") {
    return parsedUrl.origin === window.location.origin;
  }
  return false;
};

export const getSafeUrlAttributeValue = (
  value,
  { allowEmpty = true } = {}
) => {
  const trimmedValue = String(value ?? "").trim();
  if (!trimmedValue) {
    return allowEmpty ? "" : null;
  }

  // 协议相对 URL 会继承当前协议，容易引入不受控跳转，按不安全处理。
  if (/^\/\//.test(trimmedValue)) {
    return null;
  }

  // 锚点与站内相对路径默认允许。
  if (
    /^#/.test(trimmedValue) ||
    /^\//.test(trimmedValue) ||
    /^\?/.test(trimmedValue) ||
    /^\.\.?\//.test(trimmedValue)
  ) {
    return trimmedValue;
  }

  try {
    const parsedUrl = new URL(trimmedValue, window.location.origin);
    return isAllowedAbsoluteUrl(parsedUrl) ? trimmedValue : null;
  } catch (e) {
    return null;
  }
};

export const isSafeUrlAttributeValue = (value, options = undefined) =>
  getSafeUrlAttributeValue(value, options) !== null;
