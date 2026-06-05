import { NextRequest, NextResponse } from 'next/server';

const FLASK_BASE = 'http://127.0.0.1:8081';

export async function POST(req: NextRequest) {
  const body = await req.text();
  const res = await fetch(`${FLASK_BASE}/start_download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json();
  return NextResponse.json(data);
}
