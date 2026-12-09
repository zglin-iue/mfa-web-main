import { NextResponse } from 'next/server';
import { execSync, spawn } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';

const SCRIPT_PATH = path.resolve(
  process.cwd(),
  'data-clean/code/uncomtrade-downloader/web/download_web_light.py'
);
const FLASK_URL = 'http://127.0.0.1:8081';

let processRef: ReturnType<typeof spawn> | null = null;

function resolvePythonExecutable() {
  if (process.env.COMTRADE_PYTHON) return process.env.COMTRADE_PYTHON;
  const anacondaPython = '/opt/anaconda3/bin/python3';
  return existsSync(anacondaPython) ? anacondaPython : 'python3';
}

function killProcessOnPort(port: number) {
  try {
    const output = execSync(`lsof -ti tcp:${port}`, {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim();

    if (!output) return;

    for (const pidText of output.split('\n')) {
      const pid = Number(pidText.trim());
      if (!Number.isFinite(pid)) continue;
      try {
        process.kill(pid, 'SIGTERM');
      } catch { /* ignore */ }
    }
  } catch {
    // 端口未被占用或 lsof 不可用时忽略
  }
}

export async function POST() {
  // 如果已有进程在运行，先杀掉再重启（确保代码变更生效）
  if (processRef && !processRef.killed) {
    try {
      processRef.kill('SIGTERM');
    } catch { /* ignore */ }
    processRef = null;
    // 等待端口释放
    await new Promise((r) => setTimeout(r, 500));
  }

  // 兜底清理 8081 上的旧 Flask 进程，避免页面继续连到旧版本后端。
  killProcessOnPort(8081);
  await new Promise((r) => setTimeout(r, 300));

  try {
    processRef = spawn(resolvePythonExecutable(), [SCRIPT_PATH], {
      cwd: path.dirname(SCRIPT_PATH),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    processRef.unref();

    processRef.stdout?.on('data', (data: Buffer) => {
      console.log(`[download-web] ${data.toString().trim()}`);
    });

    processRef.stderr?.on('data', (data: Buffer) => {
      console.error(`[download-web] ${data.toString().trim()}`);
    });

    processRef.on('exit', (code) => {
      console.log(`[download-web] 进程退出, code=${code}`);
      processRef = null;
    });

    // 等待 Flask 启动就绪
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 300));
      try {
        const res = await fetch(FLASK_URL);
        if (res.ok) break;
      } catch { /* not ready yet */ }
    }

    return NextResponse.json({
      success: true,
      message: '下载服务已启动',
      url: FLASK_URL,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
