import { NextResponse } from 'next/server';

const FLASK_BASE = 'http://127.0.0.1:8081';

export async function GET() {
  const res = await fetch(`${FLASK_BASE}/progress`);
  const data = await res.json();
  return NextResponse.json(data);
}
