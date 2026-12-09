#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-vars */
/**
 * dev-preflight.js
 * 在 npm run dev 启动前执行：
 *   1) 清理 /tmp 下残留的流水线状态文件 & PID
 *   2) 杀掉之前残留的 download_web_light.py / run_pipeline.py 进程
 *   3) 注册 SIGINT/SIGTERM/SIGHUP 钩子，当前 Next.js 进程退出时清理本次会话启动的子进程
 */

const { execSync, spawn } = require('node:child_process');
const fs = require('node:fs');

const TMP_PID = '/tmp/data-clean-pipeline.pid';
const TMP_FLASK_PID = '/tmp/data-download-flask.pid';
const TMP_STATUS = '/tmp/data-clean-pipeline-status.json';
const TMP_LOGS = '/tmp/data-clean-pipeline-logs.json';
const FLASK_PORT = 8081;

// === 1) 清理 /tmp 残留状态文件 ===
function cleanTmpFiles() {
  for (const f of [TMP_PID, TMP_STATUS, TMP_LOGS, TMP_FLASK_PID]) {
    try { fs.unlinkSync(f); } catch (_) { /* 文件不存在则忽略 */ }
  }
}

// === 2) 杀残留进程 ===
function killResidualProcesses() {
  // 用 pkill 匹配命令行关键字；忽略退出码
  const patterns = [
    'download_web_light.py',
    'run_pipeline.py',
    'data-clean/code/1-cmdCode-qtyUnitCode/',
    'data-clean/code/2-get-suv/',
    'data-clean/code/3-clean/',
    'data-clean/code/4-reflow/',
    'data-clean/code/5-hs-conversion/',
    'data-clean/code/6-bilateral-trade-reconcile/',
    'data-clean/code/7-keep-export/',
  ];
  for (const pat of patterns) {
    try { execSync(`pkill -f "${pat}" 2>/dev/null`, { stdio: 'ignore' }); } catch (_) {}
  }

  // 杀掉占用 FLASK_PORT 的进程（即使 cmdline 不带关键字）
  try {
    const out = execSync(`lsof -ti tcp:${FLASK_PORT} 2>/dev/null`, { encoding: 'utf-8' });
    for (const pid of out.split('\n').map((s) => s.trim()).filter(Boolean)) {
      try { process.kill(Number(pid), 'SIGTERM'); } catch (_) {}
    }
  } catch (_) {}
}

// === 2.5) 防重复启动：若已有 dev 会话占用关键端口，直接退出 ===
function isDevSessionRunning() {
  const port = 3000;
  try {
    const out = execSync(`lsof -ti tcp:${port} 2>/dev/null`, { encoding: 'utf-8' }).trim();
    if (out) return { port, pid: out.split('\n')[0].trim() };
  } catch (_) { /* 端口空闲 */ }
  return null;
}

// === 3) Next.js 退出时清理本次会话启动的子进程 ===
const childProcs = new Set();
function trackChild(child) {
  childProcs.add(child);
  child.on('exit', () => childProcs.delete(child));
}
function killAllChildren(signal = 'SIGTERM') {
  for (const child of childProcs) {
    try { child.kill(signal); } catch (_) {}
  }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    killAllChildren();
    cleanTmpFiles();
    process.exit(0);
  });
}
process.on('exit', () => {
  killAllChildren('SIGTERM');
});

// === 4) 真正的启动逻辑：spawn next dev ===
function startNextDev() {
  // 通过 npm 启动 next dev，这样 npm 的退出信号能正确传到 child
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'npx.cmd' : 'npx';
  const child = spawn(cmd, ['next', 'dev', '--webpack'], {
    stdio: 'inherit',
    env: process.env,
  });
  trackChild(child);
  child.on('exit', (code) => {
    killAllChildren();
    cleanTmpFiles();
    process.exit(code ?? 0);
  });
}

// === 主流程 ===
(async () => {
  // 防重复启动：已有 dev 会话在跑则提示并退出，避免端口冲突
  const running = isDevSessionRunning();
  if (running) {
    console.log(`\n[dev-preflight] 检测到已有开发会话占用端口 :${running.port} (PID ${running.pid})。`);
    console.log('[dev-preflight] 请勿重复运行 npm run dev。如需重启，请先在原有会话按 Ctrl+C 退出，或直接执行：');
    console.log(`[dev-preflight]   kill ${running.pid}`);
    console.log('[dev-preflight] 然后再次 npm run dev。\n');
    process.exit(1);
  }

  console.log('[dev-preflight] 清理残留的下载/清洗子进程...');
  killResidualProcesses();
  cleanTmpFiles();
  console.log('[dev-preflight] 启动 Next.js dev server (port 3000)...');
  startNextDev();
})();
