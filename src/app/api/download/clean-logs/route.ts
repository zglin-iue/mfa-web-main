import { NextResponse } from 'next/server';
import { readFileSync, existsSync } from 'fs';

const LOG_FILE = '/tmp/data-clean-pipeline-logs.json';

export async function GET() {
  try {
    if (!existsSync(LOG_FILE)) {
      return NextResponse.json([]);
    }

    const data = readFileSync(LOG_FILE, 'utf-8');
    return NextResponse.json(JSON.parse(data));
  } catch {
    return NextResponse.json([]);
  }
}
