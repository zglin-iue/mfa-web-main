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
  if (processRef && !processRef.killed) {
    return NextResponse.json({
      success: true,
      message: '下载服务已在运行',
      url: FLASK_URL,
    });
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
