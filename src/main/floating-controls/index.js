// --- [新增] 悬浮控件管理器 ---
export const createFloatingControlsManager = ({
  getSettings,
  createCustomFloatingControls,
  floatingControlsInteractionCleanupMap,
}) => {
  const manageFloatingControls = () => {
    const settings = getSettings();
    const shouldEnableEnhancedControls =
      settings.enableGeneralSettings === true &&
      settings.enhanceFloatingControls === true;
    // 根据设置，切换body上的class，从而激活不同的CSS规则
    document.body.classList.toggle(
      "s1p-enhanced-controls-active",
      shouldEnableEnhancedControls
    );

    if (shouldEnableEnhancedControls) {
      // 如果设置为开启，则调用创建函数（它内部有防重复机制）
      createCustomFloatingControls();
    } else {
      // 如果设置为关闭，则确保移除脚本创建的控件
      const existingWrapper = document.getElementById("s1p-floating-controls-wrapper");
      if (existingWrapper instanceof HTMLElement) {
        const cleanupInteraction =
          floatingControlsInteractionCleanupMap.get(existingWrapper);
        if (typeof cleanupInteraction === "function") {
          cleanupInteraction();
        }
        existingWrapper.remove();
      }
    }
  };

  return { manageFloatingControls };
};
