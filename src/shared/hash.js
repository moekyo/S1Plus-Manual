// --- [新增] SHA-256 哈希计算库 (基于 Web Crypto API) ---
/**
 * 计算字符串的 SHA-256 哈希值。
 * @param {string} message - 要计算哈希的字符串。
 * @returns {Promise<string>} 64个字符的十六进制哈希字符串。
 */
export const sha256 = async (message) => {
  // 将消息编码为 Uint8Array
  const msgUint8 = new TextEncoder().encode(message);
  // 使用 subtle.digest 进行哈希计算
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgUint8);
  // 将 ArrayBuffer 转换为字节数组
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  // 将字节数组转换为十六进制字符串
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
};

// --- [新增] 确定性JSON序列化与哈希计算辅助函数 ---

/**
 * 对对象进行深度排序，确保键的顺序一致，以便生成稳定的哈希值。
 * @param {any} obj 要排序的对象。
 * @returns {any} 键已排序的对象。
 */
export const deterministicSort = (obj) => {
  if (typeof obj !== "object" || obj === null) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deterministicSort);
  }
  const sortedKeys = Object.keys(obj).sort();
  const newObj = Object.create(null);
  for (const key of sortedKeys) {
    newObj[key] = deterministicSort(obj[key]);
  }
  return newObj;
};
