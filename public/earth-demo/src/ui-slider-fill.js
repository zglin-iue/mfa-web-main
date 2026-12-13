// ============================================================================
// 数值滑块的「颜色柱」同步（2026-10-26）
// 目的：让 input[type=range] 轨道上已选部分跟着滑钮染色。
// 原生 CSS 读不到 value，所以这里把「已选长度（px）」写进 --range-fill，
// 由 style.css 的 ::-webkit-slider-runnable-track / ::-moz-range-progress 使用。
// 纯展示层：不改业务逻辑、不写 localStorage、不碰 __earthDebug。
// ============================================================================

const CACHE = new WeakMap();
const SELECTOR = 'input[type="range"]';
const THUMB = 13; // 圆钮直径，和 style.css 的 ::-webkit-slider-thumb 保持一致

// --range-fill 写的是**像素**：圆钮半径 + 比例 ×(轨道宽 − 圆钮宽)。
// 滑到 0 时色柱从圆钮中心开始、滑到最右时停在圆钮中心，
// 和稿子「已选区 147 + 圆钮 13 + 未选区 204 = 364」的算法一致，最右端不会溢出到圆钮外面。
function measure(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = input.valueAsNumber;
  const width = input.clientWidth;
  let fill = 0;
  if (width > 0 && Number.isFinite(value) && Number.isFinite(max) && max > min) {
    const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
    fill = THUMB / 2 + ratio * Math.max(0, width - THUMB);
  }
  return Math.round(fill * 10) / 10;
}

function paint(input) {
  const fill = measure(input);
  if (CACHE.get(input) === fill) return;
  CACHE.set(input, fill);
  input.style.setProperty('--range-fill', fill + 'px');
}

// 先全部读宽度、再统一写：避免「写样式 → 强制重排 → 读宽度」的布局抖动
function paintAll() {
  const inputs = document.querySelectorAll(SELECTOR);
  const pending = [];
  for (const input of inputs) {
    const fill = measure(input);
    if (CACHE.get(input) !== fill) pending.push([input, fill]);
  }
  for (const [input, fill] of pending) {
    CACHE.set(input, fill);
    input.style.setProperty('--range-fill', fill + 'px');
  }
}

let sweepScheduled = false;
function scheduleSweep() {
  if (sweepScheduled) return;
  sweepScheduled = true;
  requestAnimationFrame(() => {
    sweepScheduled = false;
    paintAll();
  });
}

// 拖动、键盘方向键、程序化派发的 input/change
document.addEventListener('input', (event) => {
  if (event.target instanceof HTMLInputElement && event.target.type === 'range') paint(event.target);
}, true);
document.addEventListener('change', (event) => {
  if (event.target instanceof HTMLInputElement && event.target.type === 'range') paint(event.target);
}, true);

// 面板展开（改 class / hidden）会改变轨道宽度，而 --range-fill 是像素值，必须重算
new MutationObserver(scheduleSweep).observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['class', 'hidden', 'style'],
});

// 窗口缩放
window.addEventListener('resize', scheduleSweep, { passive: true });
let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(scheduleSweep, 80);
}).observe(document.documentElement);

// main.js 应用模板 / 恢复配置时直接改 .value（不触发事件），留一条低频兜底；
// --range-fill 没变化时 paint 里会直接 return。
setInterval(() => {
  if (!document.hidden) paintAll();
}, 700);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', paintAll, { once: true });
} else {
  paintAll();
}
window.addEventListener('load', paintAll, { once: true });
