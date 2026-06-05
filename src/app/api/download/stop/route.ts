import { NextResponse } from 'next/server';

const FLASK_BASE = 'http://127.0.0.1:8081';

export async function POST() {
  const res = await fetch(`${FLASK_BASE}/stop_download`, { method: 'POST' });
  return NextResponse.json({ ok: true });
}
