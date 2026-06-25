import { NextResponse } from 'next/server';
import { readFileSync, existsSync, unlinkSync, writeFileSync } from 'fs';

const PID_FILE = '/tmp/data-clean-pipeline.pid';
const STATUS_FILE = '/tmp/data-clean-pipeline-status.json';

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

    // 将状态文件标记为 stopped，使前端轮询能立即检测到已停止
    const stoppedStatus = {
      status: 'stopped',
      current_step: 0,
      step_id: 0,
      total_steps: 0,
      step_name: '',
      progress: 0,
      message: '已停止',
      output_root: '',
      error: null,
    };
    try {
      writeFileSync(STATUS_FILE, JSON.stringify(stoppedStatus), 'utf-8');
    } catch {
      // 忽略写入失败
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `停止失败: ${message}` },
      { status: 500 }
    );
  }
}
