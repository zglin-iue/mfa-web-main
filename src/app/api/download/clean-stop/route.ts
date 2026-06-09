import { NextResponse } from 'next/server';
import { readFileSync, existsSync, unlinkSync } from 'fs';

const PID_FILE = '/tmp/data-clean-pipeline.pid';

export async function POST() {
  try {
    // 先尝试 SIGTERM 终止进程，再删除 PID 文件
    if (existsSync(PID_FILE)) {
      const pidStr = readFileSync(PID_FILE, 'utf-8').trim();
      if (pidStr) {
        try {
          process.kill(parseInt(pidStr), 'SIGTERM');
        } catch {
          // 进程可能已结束
        }
      }
      try { unlinkSync(PID_FILE); } catch {}
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: `停止失败: ${err.message}` },
      { status: 500 }
    );
  }
}
