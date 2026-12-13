/**
 * 数据署名行（#attribution）限宽 + 右侧渐隐（2026-10-27）
 *
 * 用户反馈：底部这行署名太长，横穿整条底边，压到了右下角 HUD 最左边那颗按钮上。
 *
 * 做法：这行保持单行（CSS `white-space: nowrap`），宽度按「HUD 左边界 - 自身左边界 - 16px」实时算，
 * 这样无论窗口多宽、HUD 折几行，都不会和按钮相交；超出部分由 CSS 的 mask 渐隐（`.is-truncated`）。
 * 只有真的溢出才加 `.is-truncated`，短内容不会被切掉尾巴。窄屏（≤640px）域名行会挪到左上角
 * 并恢复自动换行，这里直接交还给媒体查询。
 */

const attribution = document.getElementById('attribution');
const hud = document.getElementById('hud');
const narrowQuery = window.matchMedia('(max-width: 640px)');

function fitAttribution() {
  if (!attribution) return;
  if (narrowQuery.matches) {
    attribution.style.removeProperty('max-width');
    attribution.classList.remove('is-truncated');
    return;
  }
  const selfLeft = attribution.getBoundingClientRect().left;
  const hudRect = hud ? hud.getBoundingClientRect() : null;
  const available =
    hudRect && hudRect.height > 0
      ? hudRect.left - selfLeft - 16
      : window.innerWidth - selfLeft - 30;
  attribution.style.maxWidth = `${Math.max(200, Math.round(available))}px`;
  attribution.classList.toggle(
    'is-truncated',
    attribution.scrollWidth > attribution.clientWidth + 1
  );
}

fitAttribution();
// 直接调用（不要套 requestAnimationFrame）：页面在软件渲染下只有 ~1fps，rAF 回调节奏太慢，
// 拖窗口时会看到署名行先被 HUD 压住、过一会儿才缩回来。
window.addEventListener('resize', fitAttribution);
window.addEventListener('load', fitAttribution);
if (typeof ResizeObserver === 'function' && hud) {
  new ResizeObserver(() => fitAttribution()).observe(hud);
}
