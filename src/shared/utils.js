import { getSafeUrlAttributeValue } from "./sanitize.js";

export const isObjectRecord = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

// 避免通过导入数据中的特殊键污染对象原型链。
export const UNSAFE_RECORD_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export const isUnsafeRecordKey = (key) => UNSAFE_RECORD_KEYS.has(String(key));

export const hasUnsafeRecordKeys = (value) =>
  isObjectRecord(value) &&
  Object.keys(value).some((key) => isUnsafeRecordKey(key));

export const sanitizeRecordObject = (value) => {
  if (!isObjectRecord(value)) {
    return {};
  }
  const sanitized = {};
  Object.keys(value).forEach((key) => {
    if (isUnsafeRecordKey(key)) {
      return;
    }
    sanitized[key] = value[key];
  });
  return sanitized;
};

export const normalizeCustomNavLinks = (links = []) => {
  if (!Array.isArray(links)) {
    return [];
  }

  return links.reduce((acc, link) => {
    if (!isObjectRecord(link)) {
      return acc;
    }

    const name = String(link.name ?? "").trim();
    const href = getSafeUrlAttributeValue(link.href, { allowEmpty: false });
    if (!name || !href) {
      return acc;
    }

    acc.push({ name, href });
    return acc;
  }, []);
};

export const normalizeNumericId = (value) => {
  const normalized = String(value ?? "").trim();
  return /^\d+$/.test(normalized) ? normalized : "";
};

export const extractUidFromProfileHref = (href) => {
  const uidMatch = String(href || "").match(/space-uid-(\d+)/);
  return uidMatch && uidMatch[1] ? uidMatch[1] : "";
};

// 构建同步数据快照，确保导出期间不受后续就地写入影响。
export const deepCloneSyncValue = (value) => {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepCloneSyncValue(item));
  }
  const cloned = {};
  Object.keys(value).forEach((key) => {
    cloned[key] = deepCloneSyncValue(value[key]);
  });
  return cloned;
};
