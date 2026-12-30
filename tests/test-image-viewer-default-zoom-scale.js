#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const { createHarness, sourceCode } = require("./s1plus-test-helpers");

assert.match(
  sourceCode,
  /const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT = 100;/,
  "铺满宽度比例默认值应保持当前铺满宽度行为。"
);
assert.match(
  sourceCode,
  /const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT = 60;/,
  "铺满宽度比例最小值应为 60%。"
);
assert.match(
  sourceCode,
  /const S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT = 100;/,
  "铺满宽度比例最大值应保持 100%。"
);

const { hooks } = createHarness();
const { buildNormalizedSettings, s1pSettingsSemantics } = hooks;

assert.equal(
  buildNormalizedSettings({}).settings.imageViewerDefaultMode,
  "max-width",
  "默认设置应补齐查看器默认打开模式。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultMode: "original" }).settings
    .imageViewerDefaultMode,
  "original",
  "合法原始大小模式应保持原值。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultMode: "bad" }).settings
    .imageViewerDefaultMode,
  "max-width",
  "非法默认模式应回退到放大显示。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultFullDisplay: true }).settings
    .imageViewerDefaultMode,
  "full",
  "旧版完整显示开关应迁移为完整显示模式。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultFullDisplay: false }).settings
    .imageViewerDefaultMode,
  "max-width",
  "旧版关闭完整显示应迁移为放大显示模式。"
);

assert.equal(
  buildNormalizedSettings({}).settings.imageViewerDefaultZoomScalePercent,
  100,
  "默认设置应补齐铺满宽度比例。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultZoomScalePercent: 42 }).settings
    .imageViewerDefaultZoomScalePercent,
  60,
  "低于最小值的铺满宽度比例应被夹到 60%。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultZoomScalePercent: 120 }).settings
    .imageViewerDefaultZoomScalePercent,
  100,
  "高于最大值的铺满宽度比例应被夹到 100%。"
);
assert.equal(
  buildNormalizedSettings({ imageViewerDefaultZoomScalePercent: 85 }).settings
    .imageViewerDefaultZoomScalePercent,
  85,
  "合法铺满宽度比例应保持原值。"
);
assert.ok(
  buildNormalizedSettings({ imageViewerDefaultZoomScalePercent: "bad" })
    .migrationReasons.includes(
      "image_viewer_default_zoom_scale_percent_normalized"
    ),
  "非法铺满宽度比例应记录 normalization 迁移原因。"
);

assert.match(
  sourceCode,
  /applyS1pImageViewerFitBySize = \([\s\S]*?\{ contain = false, allowUpscale = false, scaleRatio = 1 \}/,
  "图片查看器 fit 逻辑应支持铺满宽度比例。"
);
assert.match(
  sourceCode,
  /baseScale \*= safeScaleRatio;/,
  "非完整显示的宽度适配应乘以铺满宽度比例。"
);
assert.match(
  sourceCode,
  /settings\.imageViewerDefaultZoomScalePercent[\s\S]*?\) \/ 100/,
  "默认放大显示应从设置读取比例。"
);
assert.match(
  sourceCode,
  /label: "铺满宽度比例"/,
  "slider 标题应说明它控制铺满宽度比例，而不是查看器顶部的实际缩放百分比。"
);
assert.match(
  sourceCode,
  /顶部百分比显示图片实际缩放/,
  "slider 描述应说明查看器顶部百分比显示的是图片实际缩放。"
);
assert.match(
  sourceCode,
  /id="s1p-imageViewerDefaultZoomScaleContainer" class="s1p-image-viewer-default-scale-range \$\{imageViewerDefaultMode !== "max-width" \? "s1p-hidden" : ""\}"/,
  "非放大显示模式下铺满宽度比例 slider 应隐藏。"
);
assert.match(
  sourceCode,
  /data-value="original">原始大小<\/button>|data-value="original">原始大小<\/div>/,
  "默认模式分段控件应包含原始大小。"
);
assert.match(
  sourceCode,
  /const shouldShowOriginalSize = defaultMode === "original";/,
  "查看器默认变换应识别原始大小模式。"
);
assert.match(
  sourceCode,
  /allowUpscale: !shouldContain && !shouldShowOriginalSize,/,
  "原始大小模式应禁止放大。"
);
assert.match(
  sourceCode,
  /scaleRatio:\s*shouldContain \|\| shouldShowOriginalSize\s*\? 1\s*:/,
  "完整显示与原始大小模式应忽略铺满宽度比例。"
);
assert.match(
  sourceCode,
  /changedPaths: \["imageViewerDefaultMode"\],/,
  "默认模式切换应触发 imageViewerDefaultMode 运行时效果。"
);
assert.match(
  sourceCode,
  /mode !== "max-width"/,
  "非放大显示模式下铺满宽度比例 slider 应隐藏。"
);
assert.match(
  sourceCode,
  /<button id="s1p-imageViewerDefaultZoomScaleResetBtn" type="button" class="s1p-btn s1p-range-reset-btn">恢复默认<\/button>/,
  "铺满宽度比例 slider 应提供恢复默认按钮。"
);
assert.match(
  sourceCode,
  /syncImageViewerDefaultZoomScaleVisibility\(modeValue\);/,
  "默认模式切换应同步铺满宽度比例 slider 显隐。"
);
assert.match(
  sourceCode,
  /data-action="original">\\u539f\\u59cb\\u5927\\u5c0f<\/button>/,
  "查看器工具栏应提供原始大小按钮。"
);
assert.match(
  sourceCode,
  /fitS1pImageViewerOriginalToViewport = \(\) => \{[\s\S]*?allowUpscale: false,[\s\S]*?scaleRatio: 1,[\s\S]*?\};/,
  "原始大小应不放大、不按铺满宽度比例缩小，宽于视口时按宽度适配。"
);
assert.deepStrictEqual(
  Array.from(
    s1pSettingsSemantics.resolveChangedPaths([
      "imageViewerDefaultZoomScalePercent",
    ]).runtimeIntents
  ),
  ["image_viewer_transform"],
  "铺满宽度比例变更应投影为 viewer 默认缩放重算意图。"
);

console.log(
  "[image-viewer-default-zoom-scale] Image viewer default zoom scale verified."
);
