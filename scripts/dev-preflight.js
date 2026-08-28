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
const http = require('node:http');
const path = require('node:path');

const TMP_PID = '/tmp/data-clean-pipeline.pid';
const TMP_FLASK_PID = '/tmp/data-download-flask.pid';
const TMP_STATUS = '/tmp/data-clean-pipeline-status.json';
const TMP_LOGS = '/tmp/data-clean-pipeline-logs.json';
const FLASK_PORT = 8081;

// Ragent 后端相关
const RAGENT_ROOT = path.resolve(__dirname, '..', 'ragent-main');
const RAGENT_BACKEND_STARTER = path.join(RAGENT_ROOT, 'start-ragent-dev.sh');
const RAGENT_BACKEND_PID_FILE = '/tmp/ragent-backend.pid';
const RAGENT_BACKEND_HEALTH = 'http://localhost:9090/api/ragent/actuator/health';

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
  // 用 lsof 检查前端端口，避免重复 npm run dev 引发端口冲突与误杀后端
  for (const port of [5173, 3000]) {
    try {
      const out = execSync(`lsof -ti tcp:${port} 2>/dev/null`, { encoding: 'utf-8' }).trim();
      if (out) return { port, pid: out.split('\n')[0].trim() };
    } catch (_) { /* 端口空闲 */ }
  }
  return null;
}

// === 3) Next.js 退出时清理本次会话启动的子进程 ===
// suppressBackendCleanup：当因「检测到已有会话」而提前退出时，本进程并未
// 启动过任何子进程/后端，exit 处理器不应去杀掉正在运行的另一会话的后端。
let suppressBackendCleanup = false;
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
    killRagentBackend();
    cleanTmpFiles();
    process.exit(0);
  });
}
process.on('exit', () => {
  killAllChildren('SIGTERM');
  if (!suppressBackendCleanup) killRagentBackend();
});

// === 3.1) 退出时清理 Ragent 后端进程 ===
function killRagentBackend() {
  try {
    const pid = fs.readFileSync(RAGENT_BACKEND_PID_FILE, 'utf-8').trim();
    if (pid) {
      try { process.kill(Number(pid), 'SIGTERM'); } catch (_) {}
      console.log(`[dev-preflight] 已停止 Ragent 后端进程 (PID ${pid})`);
    }
  } catch (_) { /* PID 文件不存在则忽略 */ }
}

// === 4) 启动 Ragent 前端 dev server (Vite, port 5173) ===
const RAGENT_FRONTEND_DIR = require('node:path').resolve(__dirname, '..', 'ragent-main', 'frontend');
function startRagentDev() {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'npx.cmd' : 'npx';
  const child = spawn(cmd, ['vite', '--port', '5173', '--host'], {
    stdio: 'inherit',
    env: process.env,
    cwd: RAGENT_FRONTEND_DIR,
  });
  trackChild(child);
  child.on('exit', (code) => {
    console.log(`[dev-preflight] Ragent Vite dev server exited with code ${code}`);
  });
}

// === 5) 真正的启动逻辑：spawn next dev ===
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
    killRagentBackend();
    cleanTmpFiles();
    process.exit(code ?? 0);
  });
}

// === 6) 启动 Ragent 后端（Docker 依赖 + jar）===
// 先快速探活，已运行则跳过；否则用后台脚本启动（不阻塞前端）
function isBackendUp() {
  return new Promise((resolve) => {
    const req = http.get(RAGENT_BACKEND_HEALTH, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

async function ensureRagentBackend() {
  console.log('[dev-preflight] 检查 Ragent 后端 (port 9090)...');
  let up = false;
  try { up = await isBackendUp(); } catch (_) { up = false; }
  if (up) {
    console.log('[dev-preflight] 后端已在运行，跳过启动。');
    return;
  }
  console.log('[dev-preflight] 后端未运行，启动 Ragent 后端（首次会编译，请稍候）...');
  const child = spawn('bash', [RAGENT_BACKEND_STARTER], {
    stdio: 'inherit',
    env: process.env,
  });
  trackChild(child);
  child.on('exit', (code) => {
    if (code !== 0) {
      console.log(`[dev-preflight] Ragent 后端启动脚本退出码 ${code}（后端可能未就绪，请查看 /tmp/ragent-backend.log）`);
    }
  });
}

// === 主流程 ===
(async () => {
  // 防重复启动：已有 dev 会话在跑则提示并退出，避免端口冲突与误杀后端
  const running = isDevSessionRunning();
  if (running) {
    console.log(`\n[dev-preflight] 检测到已有开发会话占用端口 :${running.port} (PID ${running.pid})。`);
    console.log('[dev-preflight] 请勿重复运行 npm run dev。如需重启，请先在原有会话按 Ctrl+C 退出，或直接执行：');
    console.log(`[dev-preflight]   kill ${running.pid}`);
    console.log('[dev-preflight] 然后再次 npm run dev。\n');
    // 本进程未启动任何子进程，exit 处理器不要误杀正在运行的会话后端
    suppressBackendCleanup = true;
    process.exit(1);
  }

  console.log('[dev-preflight] 清理残留的下载/清洗子进程...');
  killResidualProcesses();
  cleanTmpFiles();
  console.log('[dev-preflight] 启动 Ragent 前端 dev server (port 5173)...');
  startRagentDev();
  console.log('[dev-preflight] 启动 Next.js dev server (port 3000)...');
  startNextDev();
  // 后端启动为后台任务，不阻塞前端；就绪后即可在 5173 登录
  await ensureRagentBackend();
})();
