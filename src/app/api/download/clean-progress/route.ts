import { NextResponse } from 'next/server';
import { readFileSync, existsSync } from 'fs';

const STATUS_FILE = '/tmp/data-clean-pipeline-status.json';

export async function GET() {
  try {
    if (!existsSync(STATUS_FILE)) {
      return NextResponse.json({
        status: 'idle',
        current_step: 0,
        step_id: 0,
        total_steps: 0,
        step_name: '',
        progress: 0,
        message: '',
        output_root: '',
        error: null,
      });
    }

    const data = readFileSync(STATUS_FILE, 'utf-8');
    return NextResponse.json(JSON.parse(data));
  } catch {
    return NextResponse.json({
      status: 'idle',
      current_step: 0,
      step_id: 0,
      total_steps: 0,
      step_name: '',
      progress: 0,
      message: '',
      output_root: '',
      error: null,
    });
  }
}
