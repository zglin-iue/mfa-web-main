// 图层裁剪：把「人口 / 交通 / 风场 / 电厂 / 台风」这几类图层从界面和场景里去掉。
// 做法：① 每次加载都把它们的总开关写死为关（main.js 读的就是这个键，所以图层创建后也不可见）；
//       ② 把对应的 tab、总开关按钮、右侧面板内容整块隐藏。
// 想恢复：把下面 PRUNED 里对应的字符串删掉即可（代码和数据都还在，没有删任何文件）。
const PRUNED = ['population', 'transport', 'flow', 'powerPlants', 'typhoon'];
const MASTERS_KEY = 'tianditu-earth-layer-masters-v1';

function forceMastersOff() {
  let states = {};
  try {
    states = JSON.parse(localStorage.getItem(MASTERS_KEY) || '{}') || {};
  } catch {
    states = {};
  }
  let changed = false;
  for (const category of PRUNED) {
    if (states[category] !== false) {
      states[category] = false;
      changed = true;
    }
  }
  if (!changed) return;
  try {
    localStorage.setItem(MASTERS_KEY, JSON.stringify(states));
  } catch {
    /* 写不进去也不影响隐藏 */
  }
}

// 注意：`.layer-tab-group` 在 style.css 里是 `display:flex`，作者样式优先级高于 UA 的 `[hidden]{display:none}`，
// 所以只设 `hidden` 属性在真实浏览器里根本不生效（无头探针读属性会误判成已隐藏）——必须同时写内联 display。
function hideElement(el) {
  if (!el) return;
  el.hidden = true;
  el.style.setProperty('display', 'none', 'important');
}

function hideDom() {
  for (const category of PRUNED) {
    const tab = document.querySelector(`#layer-tabs [data-layer-category="${category}"]`);
    hideElement(tab?.closest('.layer-tab-group'));
    hideElement(document.querySelector(`#layers-panel .layers-submenu[data-layer-content="${category}"]`));
  }

  // 顶部 tab 是单行布局，隐藏后重新算一遍「谁在最左」，避免默认高亮落在被隐藏的那颗上
  const tabs = [...document.querySelectorAll('#layer-tabs [data-layer-category]')].filter(
    (button) => !button.closest('.layer-tab-group')?.hidden
  );
  const active = tabs.find((button) => button.classList.contains('active'));
  if (!active && tabs.length) {
    tabs[0].classList.add('active');
    const title = document.getElementById('layers-panel-title');
    if (title) title.textContent = tabs[0].textContent.trim();
  }
}

forceMastersOff();
if (document.querySelector('#layer-tabs [data-layer-category]')) hideDom();
else document.addEventListener('DOMContentLoaded', hideDom, { once: true });

window.__earthLayerPrune = {
  pruned: [...PRUNED],
  visibleTabs() {
    return [...document.querySelectorAll('#layer-tabs [data-layer-category]')]
      .filter((button) => !button.closest('.layer-tab-group')?.hidden)
      .map((button) => button.dataset.layerCategory);
  },
  masters() {
    try {
      return JSON.parse(localStorage.getItem(MASTERS_KEY) || '{}');
    } catch {
      return {};
    }
  }
};
