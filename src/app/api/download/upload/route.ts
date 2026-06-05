import { NextRequest, NextResponse } from 'next/server';

const FLASK_BASE = 'http://127.0.0.1:8081';

export async function POST(req: NextRequest) {
  const fd = await req.formData();
  const res = await fetch(`${FLASK_BASE}/upload`, {
    method: 'POST',
    body: fd,
  });
  const data = await res.json();
  return NextResponse.json(data);
}
