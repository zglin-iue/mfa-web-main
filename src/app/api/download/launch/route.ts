import { NextResponse } from 'next/server';
import { spawn } from 'child_process';
import path from 'path';

const SCRIPT_PATH = path.resolve(
  process.cwd(),
  'data-clean/code/1-uncomtrade-downloader/web/download_web_light.py'
);
const FLASK_URL = 'http://127.0.0.1:8081';

let processRef: ReturnType<typeof spawn> | null = null;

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

  try {
    processRef = spawn('python3', [SCRIPT_PATH], {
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
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message },
      { status: 500 }
    );
  }
}
