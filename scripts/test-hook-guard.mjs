export const validateTestHooksAcrossOutputs = (
  outputsByName,
  expectedTestHookCount
) => {
  const counts = new Map();
  for (const [name, code] of Object.entries(outputsByName)) {
    const matches = code.matchAll(/\/\*__S1P_TEST_HOOK_(\d+)__\*\//g);
    for (const m of matches) {
      const idx = Number(m[1]);
      if (!counts.has(idx)) counts.set(idx, []);
      counts.get(idx).push(name);
    }
  }
  const missing = [];
  const duplicated = [];
  const unexpected = [];
  for (let i = 0; i < expectedTestHookCount; i += 1) {
    const hits = counts.get(i) || [];
    if (hits.length === 0) missing.push(i);
    else if (hits.length > 1) duplicated.push(`${i}(${hits.join(",")})`);
  }
  for (const [idx, hits] of counts.entries()) {
    if (idx >= expectedTestHookCount) {
      unexpected.push(`${idx}(${hits.join(",")})`);
    }
  }
  if (missing.length > 0 || duplicated.length > 0 || unexpected.length > 0) {
    throw new Error(
      `Test hook integrity check failed: missing=[${missing.join(",")}], duplicated=[${duplicated.join(",")}], unexpected=[${unexpected.join(",")}]`
    );
  }
};
