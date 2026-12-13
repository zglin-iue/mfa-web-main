// 配置保险箱：把本机的 tianditu-earth-* 自动存到项目目录（data/page-states），
// 并在发现「本机配置是空的」时，主动把项目里最丰富的那份还回来。
//
// 背景：模板与图层参数全在 localStorage，而 localStorage 是按「origin + 浏览器配置」分区的。
// DSH 内嵌浏览器的存储有可能在重启 / 换版本后整块丢掉（Chrome 与它也是互不相通），
// 之前每次「模板、图层数据又没了」都是这个机制。所以这里补一层服务端保险：
//   · 页面每秒检查一次本机配置有没有变化，变了就 POST /api/page-state（服务端按浏览器实例分开存，不会互相覆盖）；
//   · 启动时如果本机一份模板都没有、而服务端有存档，就弹一条提示，一点就恢复，不用再人肉找备份。
const PREFIX = 'tianditu-earth-';
const TEMPLATES_KEY = 'tianditu-earth-style-templates-v1';
const PROFILE_KEY = 'tianditu-earth-profile-id-v1';
const DISMISS_KEY = 'tianditu-earth-restore-dismissed-v1';
// main.js 在「本机没有模板」时会写入内置兜底的 3 个老模板，并打这个标记；有它等于本机是空的
const BUNDLED_MARK_KEY = 'tianditu-earth-templates-from-bundled-v1';
const SAVE_INTERVAL = 90 * 1000;
const POLL_INTERVAL = 2500;

function readProfileId() {
  try {
    let id = localStorage.getItem(PROFILE_KEY);
    if (!id || !/^[A-Za-z0-9-]{6,64}$/.test(id)) {
      id = `p-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      localStorage.setItem(PROFILE_KEY, id);
    }
    return id;
  } catch {
    return 'unknown';
  }
}

function collectItems() {
  const items = {};
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key || !key.startsWith(PREFIX)) continue;
      // 天地图 Key 不进存档：用户要求每次打开重新填，存档里带上它就会被自动恢复回来
      if (key === 'tianditu-earth-tk') continue;
      const value = localStorage.getItem(key);
      if (typeof value === 'string') items[key] = value;
    }
  } catch {
    // 隐私模式：什么都不做
  }
  return items;
}

function countTemplates(items) {
  const raw = items['tianditu-earth-style-templates-v1'];
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.templates;
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

const profileId = readProfileId();
let lastSignature = '';
let lastSaveAt = 0;
let saving = false;
let banner = null;
let dismissed = false;
let autoRestoreTimer = null;

try {
  dismissed = localStorage.getItem(DISMISS_KEY) === '1';
} catch {
  dismissed = false;
}

function signatureOf(items) {
  const keys = Object.keys(items).sort();
  return `${keys.length}:${keys.join(',')}`;
}

async function saveSnapshot(force = false) {
  const items = collectItems();
  const signature = signatureOf(items);
  if (!Object.keys(items).length) return { skipped: 'empty' };
  if (!force && signature === lastSignature) return { skipped: 'unchanged' };
  if (saving) return { skipped: 'busy' };
  if (!force && Date.now() - lastSaveAt < SAVE_INTERVAL) return { skipped: 'throttled' };

  saving = true;
  try {
    const response = await fetch('/api/page-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: location.origin,
        profileId,
        items
      })
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.ok) {
      lastSignature = signature;
      lastSaveAt = Date.now();
      return { saved: payload.file, keys: payload.keys, templates: payload.templates };
    }
    return { error: `HTTP ${response.status}` };
  } catch (error) {
    return { error: error?.message || 'network' };
  } finally {
    saving = false;
  }
}

function formatWhen(iso) {
  if (!iso) return '未知时间';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知时间';
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function removeBanner() {
  banner?.remove();
  banner = null;
}

function showBanner(best, mode = 'empty') {
  removeBanner();
  const localTemplates = countTemplates(collectItems());
  const merging = mode === 'merge';
  const card = document.createElement('div');
  card.className = 'config-guard';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-live', 'polite');

  const title = document.createElement('div');
  title.className = 'config-guard-title';
  title.textContent = merging
    ? `项目存档里有 ${best.templates} 个模板，本机只有 ${localTemplates} 个`
    : '本机配置是空的，项目里有一份存档';

  const text = document.createElement('div');
  text.className = 'config-guard-text';
  text.textContent = merging
    ? `${formatWhen(best.savedAt)} · 合并恢复：本机现有的 ${localTemplates} 个模板和已有参数都不动，只把缺的补上。恢复后页面会自动刷新。`
    : `${formatWhen(best.savedAt)} · ${best.templates} 个模板 / ${best.keys} 项参数。恢复后页面会自动刷新。`;

  const actions = document.createElement('div');
  actions.className = 'config-guard-actions';

  const restore = document.createElement('button');
  restore.type = 'button';
  restore.className = 'config-guard-btn is-primary';
  restore.textContent = merging ? '合并恢复（保留现有的）' : '恢复这份配置';
  restore.addEventListener('click', async () => {
    restore.disabled = true;
    restore.textContent = '正在恢复…';
    const result = restoreSnapshot(best);
    if (result?.error) {
      restore.textContent = '恢复失败';
      text.textContent = result.error;
      restore.disabled = false;
      return;
    }
    location.replace(`./index.html?restored=${Date.now()}`);
  });

  const ignore = document.createElement('button');
  ignore.type = 'button';
  ignore.className = 'config-guard-btn';
  ignore.textContent = '忽略';
  ignore.addEventListener('click', () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* 忽略 */
    }
    dismissed = true;
    removeBanner();
  });

  actions.append(restore, ignore);
  card.append(title, text, actions);
  document.body.appendChild(card);
  banner = card;
  return card;
}

function readTemplateList(raw) {
  if (!raw) return { version: 3, templates: [] };
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.templates;
    return {
      version: Number.isFinite(parsed?.version) ? parsed.version : 3,
      templates: Array.isArray(list) ? list.filter((item) => item && typeof item === 'object') : []
    };
  } catch {
    return { version: 3, templates: [] };
  }
}

// 恢复：
//   · overwrite=true（本机是空的/被清空时用）→ 存档里的每一项都**直接覆盖**本机，
//     模板也整套替换。必须覆盖而不是"只补缺失"：页面启动时 main.js 会先写一批默认值（攻击 #ff5c6c、
//     光缆 0.9 等），"只补缺失"会把它们当成用户配置保留下来，恢复出来的参数就还是默认值。
//   · overwrite=false（本机只是模板比存档少时用）→ 只补缺失键，模板按 id 去重后追加，本机已有的不动。
function restoreSnapshot(best, options = {}) {
  const items = best?.items;
  if (!items || typeof items !== 'object') return { error: '存档内容不可用' };
  const overwrite = Boolean(options.overwrite);
  const replaceTemplates = Boolean(options.replaceTemplates) || overwrite;

  let filledKeys = 0;
  let addedTemplates = 0;
  try {
    for (const [key, value] of Object.entries(items)) {
      if (!key.startsWith(PREFIX) || typeof value !== 'string') continue;
      if (key === TEMPLATES_KEY) continue;
      if (!overwrite && localStorage.getItem(key) !== null) continue;
      localStorage.setItem(key, value);
      filledKeys += 1;
    }

    const local = readTemplateList(localStorage.getItem(TEMPLATES_KEY));
    const remote = readTemplateList(items[TEMPLATES_KEY]);
    if (remote.templates.length && replaceTemplates) {
      localStorage.setItem(
        TEMPLATES_KEY,
        JSON.stringify({ version: remote.version, templates: remote.templates })
      );
      addedTemplates = remote.templates.length - local.templates.length;
    } else if (remote.templates.length) {
      const existing = new Set(local.templates.map((template) => String(template.id || '')));
      const names = new Set(local.templates.map((template) => String(template.name || '')));
      const merged = [...local.templates];
      for (const template of remote.templates) {
        const id = String(template.id || '');
        if (id && existing.has(id)) continue;
        // 名字撞了就给个后缀，免得面板里两个一模一样的名字分不清
        const copy = { ...template };
        const name = String(copy.name || '未命名样式');
        if (names.has(name)) copy.name = `${name}（存档）`;
        else names.add(name);
        merged.push(copy);
        addedTemplates += 1;
      }
      if (addedTemplates || !local.templates.length) {
        localStorage.setItem(
          TEMPLATES_KEY,
          JSON.stringify({ version: Math.max(local.version, remote.version), templates: merged })
        );
      }
    }
    localStorage.removeItem(DISMISS_KEY);
    // 现在本机是「真配置」了，内置兜底标记要摘掉，免得以后误判成空
    localStorage.removeItem(BUNDLED_MARK_KEY);
  } catch (error) {
    return { error: `写入本机存储失败：${error?.message || error}` };
  }
  lastSignature = '';
  return {
    filledKeys,
    addedTemplates,
    templates: countTemplates(collectItems())
  };
}

const AUTO_INFO_KEY = 'tianditu-earth-auto-restored-info-v1';
const AUTO_SNAPSHOT_KEY = 'tianditu-earth-auto-restore-snapshot-v1';

function showNotice(text) {
  removeBanner();
  const card = document.createElement('div');
  card.className = 'config-guard is-notice';
  card.setAttribute('role', 'status');
  const line = document.createElement('div');
  line.className = 'config-guard-text';
  line.textContent = text;
  card.append(line);
  document.body.appendChild(card);
  banner = card;
  window.setTimeout(() => {
    if (card === banner) removeBanner();
  }, 9000);
}

// 上一次是「自动恢复」跳回来的话，告诉用户一声（不然配置凭空出现很怪）
function reportAutoRestore() {
  let info = null;
  try {
    const raw = sessionStorage.getItem(AUTO_INFO_KEY);
    sessionStorage.removeItem(AUTO_INFO_KEY);
    if (raw) info = JSON.parse(raw);
  } catch {
    return;
  }
  if (!info) return;
  showNotice(
    `本机配置是空的，已自动从项目存档恢复（${formatWhen(info.savedAt)} · ${info.templates ?? '?'} 个模板）。` +
      '存档每 90 秒自动更新，下次再丢同样会自动恢复。'
  );
}

async function checkRestorePoint() {
  if (dismissed) return null;
  const items = collectItems();
  const templates = countTemplates(items);
  const keyCount = Object.keys(items).filter((key) => key !== PROFILE_KEY).length;
  // main.js 在没有模板时会写入「内置兜底」的 3 个 2026-10-20 老模板（并打这个标记）。
  // 那种状态等于本机是空的，不能当成"用户调好的配置"，否则只会弹出合并卡、不会自动恢复。
  const fromBundled = (() => {
    try {
      return localStorage.getItem(BUNDLED_MARK_KEY) === '1';
    } catch {
      return false;
    }
  })();
  const looksEmpty = (templates === 0 && keyCount <= 3) || (fromBundled && keyCount <= 12);

  let best = null;
  try {
    const response = await fetch(
      `/api/page-state?origin=${encodeURIComponent(location.origin)}&t=${Date.now()}`
    );
    const payload = await response.json().catch(() => null);
    best = payload?.best || null;
  } catch {
    return null;
  }
  if (!best || !best.templates) return null;

  const alreadyRestored = new URLSearchParams(location.search).has('restored');

  // 本机彻底是空的、又没在恢复流程里 → 交给 restore-snapshot.html 去写。
  // 关键点：**不能在当前页写**。地球页的 main.js 在卸载/隐藏时会把内存里的默认参数再存一遍，
  // 我们刚写进去的值会被它盖回默认（实测光缆、航班就是这么被打回默认的）。
  // restore-snapshot.html 不加载 main.js，写完之后直接跳回地球页，地球页启动时读到的就是恢复后的值。
  if (looksEmpty && !alreadyRestored) {
    if (autoRestoreTimer) return null;
    autoRestoreTimer = window.setTimeout(() => {
      location.replace(`./restore-snapshot.html?t=${Date.now()}`);
    }, 1200);
    return best;
  }

  // 本机有模板但比存档少 → 合并找回（不删本机的东西）
  const mode = looksEmpty ? 'empty' : best.templates > templates ? 'merge' : null;
  if (!mode) return null;
  return showBanner(best, mode) ? best : null;
}

function startAutoSave() {
  const tick = () => {
    if (document.visibilityState === 'hidden') return;
    void saveSnapshot();
  };
  window.setInterval(tick, POLL_INTERVAL);
  window.addEventListener('pagehide', () => {
    void saveSnapshot(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void saveSnapshot(true);
  });
  // 首屏先存一份（新装的机器，或者刚恢复过）
  window.setTimeout(() => {
    void saveSnapshot(true);
  }, 4000);
}

// 手动「存进项目」：把当前这一版整套写成 data/user-state-backup-<时间>.json，
// 那个文件不会被 /api/page-state 的滚动清理删掉，也不占 10 份的名额。
async function pinNow() {
  const items = collectItems();
  const keys = Object.keys(items).length;
  if (keys < 2) {
    showNotice('本机还没有可保存的配置，先调好参数再试。');
    return { ok: false, error: '本机没有配置' };
  }
  try {
    const response = await fetch('/api/save-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: location.origin, items })
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
    showNotice(`已把当前 ${payload.keys ?? keys} 项配置存进项目：${payload.file}（不会自动清理）`);
    return payload;
  } catch (error) {
    showNotice(`保存到项目失败：${error?.message || error}`);
    return { ok: false, error: String(error?.message || error) };
  }
}

async function boot() {
  reportAutoRestore();
  await checkRestorePoint();
  // 再查一次：main.js 读内置模板备份是异步的，第一次检查时它可能还没写进去（或刚写完 3 个兜底模板），
  // 等 2.5s 让页面稳定后再判断一次，避免"本机看起来有 3 个老模板"而把自动恢复降级成合并卡。
  window.setTimeout(() => {
    if (document.querySelector('.config-guard.is-notice')) return;
    void checkRestorePoint();
  }, 2500);
  startAutoSave();
  // 打开 index.html?...&pin=1 时，等页面把参数应用完（约 3.5s）后把当前状态锁一份到项目
  if (new URLSearchParams(location.search).has('pin')) {
    window.setTimeout(() => {
      void pinNow();
    }, 3500);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void boot();
  });
} else {
  void boot();
}

window.__earthConfigGuard = {
  profileId,
  state() {
    const items = collectItems();
    return {
      profileId,
      origin: location.origin,
      keys: Object.keys(items).length,
      templates: countTemplates(items),
      dismissed,
      lastSaveAt,
      banner: Boolean(banner)
    };
  },
  saveNow: () => saveSnapshot(true),
  pin: () => pinNow(),
  check: () => checkRestorePoint(),
  restore: (best) => restoreSnapshot(best || { items: {} }),
  dismiss() {
    dismissed = true;
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* 忽略 */
    }
    removeBanner();
  }
};
