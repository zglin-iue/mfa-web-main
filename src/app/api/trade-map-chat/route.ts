import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { analyzeTradeMapQuestion, type TradeMapChatContext } from "@/lib/trade-map-chat";

export const runtime = "nodejs";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type TradeMapChatRequest = {
  messages?: ChatMessage[];
  question?: string;
  context?: TradeMapChatContext;
};

function makeSystemPrompt() {
  return [
    "你是“铝贸易地图 AI 助手”，负责回答用户关于贸易地图、双边贸易流和隐含碳排放的问题。",
    "你必须严格基于提供给你的 evidence JSON 作答，不要编造数据。",
    "回答要求：",
    "1. 使用中文。",
    "2. 优先直接回答结论，再补充范围、口径和必要说明。",
    "3. 如果 evidence 中包含 peakYear、requestedYear、yearlySeries，就引用这些字段。",
    "4. 如果用户问“之间”，默认按 evidence 里的 scope 解释，不自行改口径。",
    "5. 如果证据不足或问题超出数据范围，要明确说数据不足。",
    "6. 单位要写清楚，例如 吨、万吨、亿吨。",
  ].join("\n");
}

async function callDashScope(messages: Array<{ role: string; content: string }>) {
  const localEnv = process.env.DASHSCOPE_API_KEY ? null : await loadLocalEnv();
  const apiKey = process.env.DASHSCOPE_API_KEY || localEnv?.DASHSCOPE_API_KEY;
  const baseUrl = process.env.DASHSCOPE_BASE_URL || localEnv?.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1";
  const model = process.env.DASHSCOPE_MODEL || localEnv?.DASHSCOPE_MODEL || "qwen3.7-plus";

  if (!apiKey) {
    throw new Error("Missing DASHSCOPE_API_KEY");
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`DashScope error ${response.status}: ${text}`);
  }

  const json = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content?.trim() || "";
}

async function loadLocalEnv() {
  try {
    const text = await readFile(path.join(process.cwd(), ".env.local"), "utf8");
    const parsed: Record<string, string> = {};
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const [key, ...rest] = trimmed.split("=");
      parsed[key.trim()] = rest.join("=").trim();
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as TradeMapChatRequest;
    const question = body.question?.trim() || body.messages?.at(-1)?.content?.trim() || "";

    if (!question) {
      return NextResponse.json({ error: "问题不能为空" }, { status: 400 });
    }

    const analysis = await analyzeTradeMapQuestion(question, body.context);

    const history = (body.messages || [])
      .slice(-6)
      .filter((message) => message.content?.trim())
      .map((message) => ({
        role: message.role,
        content: message.content.trim(),
      }));

    const userPrompt = [
      `当前页面上下文: ${JSON.stringify(body.context || {}, null, 2)}`,
      `问题解析: ${JSON.stringify(analysis.parsed, null, 2)}`,
      `数据证据 evidence: ${JSON.stringify(analysis.evidence, null, 2)}`,
      `如果 evidence 足够，请基于 evidence 回答这个问题: ${question}`,
    ].join("\n\n");

    let answer = "";
    let usedModel = false;

    try {
      answer = await callDashScope([
        { role: "system", content: makeSystemPrompt() },
        ...history.map((message) => ({ role: message.role, content: message.content })),
        { role: "user", content: userPrompt },
      ]);
      usedModel = Boolean(answer);
    } catch {
      answer = analysis.fallbackAnswer;
    }

    if (!answer) {
      answer = analysis.fallbackAnswer;
    }

    return NextResponse.json({
      answer,
      evidence: analysis.evidence,
      meta: {
        intent: analysis.intent,
        usedModel,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "服务暂时不可用";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
