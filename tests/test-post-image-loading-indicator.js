#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const {
  createHarness,
  cssSource,
  sourceCode,
} = require("./s1plus-test-helpers");

// 论坛的真实实现（forum_viewthread.js lazyload.showImage()）：
//   dom.innerHTML = '<div style="width:Wpx;height:Hpx;background:url(IMGDIR/loading.gif) no-repeat center center;"></div>';
//   img.parentNode.insertBefore(dom.childNodes[0], img);
//   img.onload = ... this.parentNode.removeChild(this.previousSibling);
// 占位图是 img 的兄弟节点，由论坛自己在 onload 时移除。
// 因此这里只允许用 CSS 接管该占位节点，不能包裹/隐藏 img。
const PLACEHOLDER_SELECTOR = 'div.t_fsz div[style*="loading.gif"]';

assert.ok(
  cssSource.includes(`${PLACEHOLDER_SELECTOR} {`),
  "缺少帖子正文占位节点的选择器（必须与 applyImageHiding 的 div.t_fsz 作用域一致）。"
);
assert.ok(
  !cssSource.includes('td.t_f div[style*="loading.gif"]'),
  "附件图不在 td.t_f 内（实测链路是 img → .savephotop → … → div.t_fsz），不要用 td.t_f 限定。"
);

const placeholderMatch = cssSource.match(
  /div\.t_fsz div\[style\*="loading\.gif"\] \{([\s\S]*?)\}/
);
assert.ok(placeholderMatch, "缺少占位节点的覆盖样式块。");
assert.ok(
  placeholderMatch[1].includes("background-image: none !important"),
  "必须用 !important 清掉论坛内联的 loading.gif 背景，否则位图仍然可见。"
);
assert.ok(
  placeholderMatch[1].includes("position: relative"),
  "占位节点需要成为定位上下文，供矢量环绝对定位居中。"
);

const spinnerMatch = cssSource.match(
  /div\.t_fsz div\[style\*="loading\.gif"\]::after \{([\s\S]*?)\}/
);
assert.ok(spinnerMatch, "缺少矢量 loading 环本体样式。");
const spinnerBlock = spinnerMatch[1];

// 回归护栏：这一层只允许作用于占位 div，不能出现任何 img 选择器。
assert.ok(
  !/::after \{[\s\S]*?\bimg\b/.test(spinnerBlock),
  "占位环样式里不应出现 img 选择器：论坛依赖 img 的兄弟节点结构。"
);
assert.ok(
  spinnerBlock.includes("inset: 0") && spinnerBlock.includes("margin: auto"),
  "loading 环需要用 inset + auto margin 在占位框内居中。"
);
assert.ok(
  spinnerBlock.includes("width: 18px") && spinnerBlock.includes("height: 18px"),
  "loading 环尺寸应为 18px（与论坛原本 16px 位图 loading.gif 的观感对齐，26px 在正文里偏大）。"
);
assert.ok(
  spinnerBlock.includes("max-width: 100%") &&
    spinnerBlock.includes("max-height: 100%"),
  "小图占位框小于 18px 时，加载环需要被夹在框内，不能溢出到正文。"
);
assert.ok(
  spinnerBlock.includes("background-color: var(--s1p-icon-arrow)"),
  "loading 环应使用 --s1p-icon-arrow：--s1p-icon-color 在浅色底上只有约 2.2:1。"
);
assert.match(
  cssSource,
  /^\s{6}--s1p-icon-arrow: #[0-9a-f]{6};$/m,
  "所用的图标色变量必须在 :root 里有定义。"
);

// 逐行锚定，避免只声明 -webkit- 前缀版本时断言依然通过。
assert.match(
  cssSource,
  /^\s{6}-webkit-mask-image: url\("data:image\/svg\+xml,[^"]+viewBox='0 0 24 24' fill='black'/m,
  "缺少 -webkit-mask-image 内联 SVG 遮罩。"
);
assert.match(
  cssSource,
  /^\s{6}mask-image: url\("data:image\/svg\+xml,[^"]+viewBox='0 0 24 24' fill='black'/m,
  "缺少标准 mask-image 内联 SVG 遮罩（只留 -webkit- 前缀会在部分引擎里变成空白框）。"
);
assert.ok(
  spinnerBlock.includes(
    "M12 4C14.7486 4 17.1749 5.38626 18.6156 7.5H16V9.5H22V3.5H20V5.99936"
  ),
  "SVG 遮罩应使用 Remix Icon 的 loop-right-line 双箭头环形路径。"
);
assert.match(
  cssSource,
  /^\s{6}-webkit-mask-size: contain;$/m,
  "缺少 -webkit-mask-size: contain。"
);
assert.match(
  cssSource,
  /^\s{6}mask-size: contain;$/m,
  "缺少 mask-size: contain。"
);
assert.ok(
  spinnerBlock.includes(
    "animation: s1p-image-loading-placeholder-spin 0.9s linear infinite"
  ),
  "loading 环应挂上匀速旋转动画。"
);
assert.ok(
  spinnerBlock.includes("pointer-events: none"),
  "loading 环不应拦截占位区域的指针事件。"
);

const keyframesMatch = cssSource.match(
  /@keyframes s1p-image-loading-placeholder-spin \{([\s\S]*?)\n    \}/
);
assert.ok(keyframesMatch, "缺少 loading 环的旋转关键帧。");
assert.ok(
  keyframesMatch[1].includes("rotate(0deg)") &&
    keyframesMatch[1].includes("rotate(360deg)"),
  "关键帧必须真的从 0deg 转到 360deg。"
);

// 逐块匹配：不能用宽泛正则去撞文件里更早的 prefers-reduced-motion 块。
const reducedMotionBlocks = cssSource.match(
  /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n    \}/g
) || [];
const placeholderReducedMotionBlock = reducedMotionBlocks.find(
  (block) =>
    block.includes('div.t_fsz div[style*="loading.gif"]::after') &&
    block.includes("animation: none")
);
assert.ok(
  placeholderReducedMotionBlock,
  "缺少针对占位环的 prefers-reduced-motion 停转规则。"
);
assert.ok(
  cssSource.indexOf(placeholderReducedMotionBlock) >
    cssSource.indexOf("@keyframes s1p-image-loading-placeholder-spin"),
  "停转规则要写在关键帧之后（声明顺序决定同优先级下的覆盖）。"
);

assert.ok(
  /\.s1p-image-container\.hidden div\[style\*="loading\.gif"\] \{[\s\S]{0,80}display: none/.test(
    cssSource
  ),
  "用户主动隐藏图片时，容器内的占位环也需要一起隐藏。"
);

// --- 行为：包装 img 时把论坛占位 div 一起搬进容器 ---
// 论坛 onload 里执行 img.parentNode.removeChild(img.previousSibling)，
// 如果包装后 previousSibling 变成「显示图片」按钮，论坛会删错节点并把占位 div 留在页面上。
const { hooks } = createHarness({
  hookErrorMessage: "未能从 S1Plus.js 暴露占位迁移的测试 seam。",
});

const {
  moveForumLazyloadPlaceholderIntoContainer,
  restoreForumLazyloadPlaceholderOnTeardown,
} = hooks;
assert.equal(typeof moveForumLazyloadPlaceholderIntoContainer, "function");
assert.equal(typeof restoreForumLazyloadPlaceholderOnTeardown, "function");

const createStubNode = ({ nodeName = "DIV", style = null } = {}) => ({
  nodeName,
  getAttribute: (name) => (name === "style" ? style : null),
});

const createStubContainer = (previousElementSibling) => {
  const inserted = [];
  return {
    previousElementSibling,
    inserted,
    insertBefore(node, reference) {
      inserted.push([node, reference]);
      return node;
    },
  };
};

const placeholderDiv = createStubNode({
  style:
    "width: 200px; height: 120px;background: url(static/image/common/loading.gif) no-repeat center center;",
});
const targetElement = createStubNode({ nodeName: "IMG" });
const containerWithPlaceholder = createStubContainer(placeholderDiv);

assert.equal(
  moveForumLazyloadPlaceholderIntoContainer(containerWithPlaceholder, targetElement),
  true,
  "容器前面存在论坛占位 div 时应迁移。"
);
assert.deepEqual(
  containerWithPlaceholder.inserted,
  [[placeholderDiv, targetElement]],
  "占位 div 必须插到 targetElement 之前，让 img.previousSibling 仍然是它。"
);

const otherDiv = createStubNode({ style: "width: 20px; height: 20px;" });
const containerWithOtherDiv = createStubContainer(otherDiv);
assert.equal(
  moveForumLazyloadPlaceholderIntoContainer(containerWithOtherDiv, targetElement),
  false,
  "不是 lazyload 占位 div 的兄弟节点不应被搬动。"
);
assert.deepEqual(containerWithOtherDiv.inserted, []);

const spanSibling = createStubNode({ nodeName: "SPAN", style: "color: red" });
const containerWithSpan = createStubContainer(spanSibling);
assert.equal(
  moveForumLazyloadPlaceholderIntoContainer(containerWithSpan, targetElement),
  false,
  "非 DIV 兄弟节点不应被搬动。"
);
assert.deepEqual(containerWithSpan.inserted, []);

const emptyContainer = createStubContainer(null);
assert.equal(
  moveForumLazyloadPlaceholderIntoContainer(emptyContainer, targetElement),
  false,
  "没有兄弟节点时不应抛错。"
);

assert.ok(
  sourceCode.includes(
    "moveForumLazyloadPlaceholderIntoContainer(container, targetElement)"
  ),
  "applyImageHiding 包装图片后必须调用占位迁移。"
);

// 取消隐藏（功能关闭）时：占位 div 必须跟着图片移出容器，否则论坛 onload 会删错节点。
const createTeardownContainer = (matchedNode) => {
  const inserted = [];
  return {
    parentNode: {
      insertBefore(node, reference) {
        inserted.push([node, reference]);
        return node;
      },
    },
    inserted,
    querySelector: () => matchedNode,
  };
};

const detachTarget = createStubNode({ nodeName: "IMG" });
const pendingPlaceholder = {
  parentNode: null,
  getAttribute: (name) => (name === "style" ? "background: url(loading.gif)" : null),
};
const teardownContainer = createTeardownContainer(pendingPlaceholder);
pendingPlaceholder.parentNode = teardownContainer;
assert.equal(
  restoreForumLazyloadPlaceholderOnTeardown(teardownContainer, detachTarget),
  true,
  "取消隐藏时应把容器里的占位 div 移到图片前面。"
);
assert.deepEqual(
  teardownContainer.inserted,
  [[pendingPlaceholder, detachTarget]],
  "占位 div 必须插在图片之前，恢复 img.previousSibling 约定。"
);

const nestedPlaceholder = {
  parentNode: { nodeName: "DIV" },
};
const nestedContainer = createTeardownContainer(nestedPlaceholder);
assert.equal(
  restoreForumLazyloadPlaceholderOnTeardown(nestedContainer, detachTarget),
  false,
  "占位 div 不是容器的直接子节点时不应搬动（避免把别处的占位拉走）。"
);
assert.deepEqual(nestedContainer.inserted, []);

const noPlaceholderContainer = createTeardownContainer(null);
assert.equal(
  restoreForumLazyloadPlaceholderOnTeardown(noPlaceholderContainer, detachTarget),
  false,
  "容器里没有占位 div 时应安全返回 false。"
);
assert.deepEqual(noPlaceholderContainer.inserted, []);

assert.ok(
  sourceCode.includes(
    "restoreForumLazyloadPlaceholderOnTeardown(container, originalElement)"
  ),
  "applyImageHiding 的关闭分支必须调用占位回迁。"
);

console.log("post image loading placeholder tests passed");
