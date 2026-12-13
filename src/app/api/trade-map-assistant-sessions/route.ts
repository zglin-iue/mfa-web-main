import { NextResponse } from "next/server";
import {
  readAssistantSessionStore,
  writeAssistantSessionStore,
} from "@/lib/assistant/session-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const store = await readAssistantSessionStore();
  return NextResponse.json(store, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function PUT(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "请求内容不是有效的 JSON。" }, { status: 400 });
  }

  try {
    const store = await writeAssistantSessionStore(payload);
    return NextResponse.json(store, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "会话记录保存失败。";
    const status = message.includes("过大") ? 413 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
