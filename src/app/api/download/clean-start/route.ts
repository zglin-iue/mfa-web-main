import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import { readFileSync, existsSync, unlinkSync } from 'fs';
import path from 'path';

const STATUS_FILE = '/tmp/data-clean-pipeline-status.json';
const LOG_FILE = '/tmp/data-clean-pipeline-logs.json';
const PID_FILE = '/tmp/data-clean-pipeline.pid';
const CODE_DIR = path.resolve(process.cwd(), 'data-clean/code');
const FIRST_STEP = 1;
const LAST_STEP = 8;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const outputRoot = body.output_root;
    const rawStartStep = body.start_step;
    const hasStartStep = rawStartStep !== undefined && rawStartStep !== null && rawStartStep !== '';
    const startStep = hasStartStep ? Number(rawStartStep) : FIRST_STEP;

    if (!outputRoot) {
      return NextResponse.json({ error: '请指定输出目录' }, { status: 400 });
    }
    if (hasStartStep && (!Number.isInteger(startStep) || startStep < FIRST_STEP || startStep > LAST_STEP)) {
      return NextResponse.json({ error: `起始步骤必须在 ${FIRST_STEP}-${LAST_STEP} 之间` }, { status: 400 });
    }

    // 检查是否已有运行中的任务
    if (existsSync(PID_FILE)) {
      const pidStr = readFileSync(PID_FILE, 'utf-8').trim();
      if (pidStr) {
        try {
          process.kill(parseInt(pidStr), 0); // 检查进程是否存在
          return NextResponse.json({ error: '已有清洗任务在运行中' }, { status: 409 });
        } catch {
          // 进程不存在，清理旧文件
          try { unlinkSync(PID_FILE); } catch {}
          try { unlinkSync(STATUS_FILE); } catch {}
          try { unlinkSync(LOG_FILE); } catch {}
        }
      }
    }

    // 清理旧状态文件
    try { unlinkSync(STATUS_FILE); } catch {}
    try { unlinkSync(LOG_FILE); } catch {}

    // 启动流水线
    const scriptPath = path.join(CODE_DIR, 'run_pipeline.py');
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    const args = [scriptPath, '--output-root', outputRoot];
    if (hasStartStep) {
      const steps = Array.from(
        { length: LAST_STEP - startStep + 1 },
        (_, index) => String(startStep + index)
      );
      args.push('--steps', ...steps);
    }

    const child = spawn(pythonCmd, args, {
      cwd: CODE_DIR,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env },
    });

    child.unref();

    return NextResponse.json({ success: true, pid: child.pid });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: `启动清洗流水线失败: ${message}` },
      { status: 500 }
    );
  }
}
