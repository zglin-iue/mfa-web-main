import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  analyzeTradeMapQuestion,
  buildTradeMapChart,
  isTradeMapDataQuestion,
  type TradeMapChatContext,
} from "@/lib/trade-map-chat";
import { getFallbackTradeMapAssistantSuggestions } from "@/lib/trade-map-assistant-suggestions";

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

function summarizeEvidenceForSuggestions(evidence: Array<{ title: string; summary: string }>) {
  return evidence.slice(0, 3).map((item) => `${item.title}: ${item.summary}`).join("\n");
}

function parseSuggestionList(raw: string) {
  const normalized = raw
    .replace(/```json/g, "")
    .replace(/```/g, "")
    .trim();

  try {
    const parsed = JSON.parse(normalized) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 4);
  } catch {
    return normalized
      .split("\n")
      .map((line) => line.replace(/^[-*\d.\s]+/, "").trim())
      .filter(Boolean)
      .slice(0, 4);
  }
}

async function generateFollowUpSuggestions(params: {
  context?: TradeMapChatContext;
  history: ChatMessage[];
  question: string;
  answer: string;
  evidence?: Array<{ title: string; summary: string }>;
}) {
  const fallback = getFallbackTradeMapAssistantSuggestions(params.context || {});

  try {
    const prompt = [
      "请根据当前贸易地图页面上下文、最近对话和刚生成的回答，预测用户下一步最可能继续追问的 4 个问题。",
      "要求：",
      "1. 只输出 JSON 字符串数组，不要 Markdown，不要解释。",
      "2. 每个问题都必须简短、自然、适合直接点击提问。",
      "3. 问题要紧扣刚才的回答，优先延展年份比较、峰值原因、双边对比、结构拆解、排名追问。",
      "4. 不要重复用户刚刚那句原问题。",
      "5. 如果当前上下文里有国家、年份、方向，就尽量带上。",
      `页面上下文: ${JSON.stringify(params.context || {}, null, 2)}`,
      `最近对话: ${JSON.stringify(params.history.slice(-6), null, 2)}`,
      `当前问题: ${params.question}`,
      `当前回答: ${params.answer}`,
      `证据摘要: ${summarizeEvidenceForSuggestions(params.evidence || []) || "无"}`,
    ].join("\n\n");

    const content = await callChatModel([
      {
        role: "system",
        content: "你负责生成下一步追问建议。输出必须是合法 JSON 字符串数组。",
      },
      { role: "user", content: prompt },
    ]);

    const parsed = parseSuggestionList(content);
    return parsed.length ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function makeSystemPrompt() {
  return [
    "你是“铝贸易地图 AI 助手”，负责回答用户关于贸易地图、双边贸易流和隐含碳排放的问题。",
    "你必须严格基于提供给你的 evidence JSON 作答，不要编造数据。",
    "当前页面上下文只能作为辅助筛选线索，不能替代 evidence。",
    "如果 evidence 里没有 products、productIds、scope 等字段，就不要自行说某个产品、某个部门、某个筛选口径。",
    "如果 evidence 只有国家年度总量，就只能按国家年度总量回答，不要把当前页面的 selectedCommodity 写进答案。",
    "不要在正文里重复说明“数据来源”“来自哪张表”“基于哪张表”等来源信息，来源会由界面单独展示。",
    "回答要求：",
    "1. 使用中文。",
    "2. 优先直接回答结论，再补充范围、口径和必要说明。",
    "3. 如果 evidence 中包含 peakYear、requestedYear、yearlySeries，就引用这些字段。",
    "4. 如果用户问“之间”，默认按 evidence 里的 scope 解释，不自行改口径。",
    "5. 如果证据不足或问题超出数据范围，要明确说数据不足。",
    "6. 单位要写清楚，例如 吨、万吨、亿吨。",
    "7. 不要输出“数据来源：...”“来源：...”“基于表X...”这类来源句子。",
    "8. 如果用户要求图表，页面会根据 evidence 单独渲染图表；不要说“无法生成图形”“请自行绘制”。",
  ].join("\n");
}

function reconcileAnswerWithChart(answer: string, hasChart: boolean) {
  if (!hasChart) return answer;

  return answer
    .replace(/由于无法直接输出图形[^。！？]*[。！？]?/g, "")
    .replace(/请根据上面的数值自行绘制[。！？]?/g, "")
    .replace(/你可以将上述数据复制到Excel或其他图表工具中[^。！？]*[。！？]?/g, "")
    .trim();
}

function makeGeneralSystemPrompt() {
  const shanghaiNow = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());

  return [
    "你是“铝贸易地图 AI 助手”。",
    "当用户问的是贸易、碳排放、双边流向时，应优先结合页面上下文来回答。",
    "当用户问的是普通通用问题时，可以直接作为通用助手回答。",
    `当前参考时间（Asia/Shanghai）是：${shanghaiNow}。如果用户问今天、现在、星期几等时间相关问题，请基于这个时间回答。`,
    "回答要求：",
    "1. 使用中文。",
    "2. 回答简洁、自然。",
    "3. 如果问题不是数据问题，不要硬扯到贸易数据上。",
  ].join("\n");
}

async function callChatModel(messages: Array<{ role: string; content: string }>) {
  const localEnv = process.env.OPENAI_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.DASHSCOPE_API_KEY
    ? null
    : await loadLocalEnv();
  const apiKey =
    process.env.OPENAI_API_KEY ||
    process.env.DEEPSEEK_API_KEY ||
    process.env.DASHSCOPE_API_KEY ||
    localEnv?.OPENAI_API_KEY ||
    localEnv?.DEEPSEEK_API_KEY ||
    localEnv?.DASHSCOPE_API_KEY;
  const baseUrl =
    process.env.OPENAI_BASE_URL ||
    process.env.DEEPSEEK_BASE_URL ||
    process.env.DASHSCOPE_BASE_URL ||
    localEnv?.OPENAI_BASE_URL ||
    localEnv?.DEEPSEEK_BASE_URL ||
    localEnv?.DASHSCOPE_BASE_URL ||
    "https://api.deepseek.com";
  const model =
    process.env.OPENAI_MODEL ||
    process.env.DEEPSEEK_MODEL ||
    process.env.DASHSCOPE_MODEL ||
    localEnv?.OPENAI_MODEL ||
    localEnv?.DEEPSEEK_MODEL ||
    localEnv?.DASHSCOPE_MODEL ||
    "deepseek-v4-flash";

  if (!apiKey) {
    throw new Error("Missing model API key");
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
    throw new Error(`Model API error ${response.status}: ${text}`);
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

    const history = (body.messages || [])
      .slice(-6)
      .filter((message) => message.content?.trim())
      .map((message) => ({
        role: message.role,
        content: message.content.trim(),
      }));

    let answer = "";
    let usedModel = false;
    const dataMode = isTradeMapDataQuestion(question);

    if (dataMode) {
      const analysis = await analyzeTradeMapQuestion(question, body.context);
      const userPrompt = [
        `当前页面上下文: ${JSON.stringify(body.context || {}, null, 2)}`,
        `问题解析: ${JSON.stringify(analysis.parsed, null, 2)}`,
        `数据证据 evidence: ${JSON.stringify(analysis.evidence, null, 2)}`,
        `如果 evidence 足够，请基于 evidence 回答这个问题: ${question}`,
      ].join("\n\n");

      try {
        answer = await callChatModel([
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

      const chart = buildTradeMapChart(question, analysis);
      answer = reconcileAnswerWithChart(answer, Boolean(chart));
      const suggestions = await generateFollowUpSuggestions({
        context: body.context,
        history,
        question,
        answer,
        evidence: analysis.evidence,
      });

      return NextResponse.json({
        answer,
        chart,
        evidence: analysis.evidence,
        suggestions,
        meta: {
          intent: analysis.intent,
          usedModel,
          mode: "data",
        },
      });
    }

    const generalPrompt = [
      `当前页面上下文: ${JSON.stringify(body.context || {}, null, 2)}`,
      `用户问题: ${question}`,
      "如果这个问题与当前贸易地图页面无关，就直接按通用问题回答。",
    ].join("\n\n");

    answer = await callChatModel([
      { role: "system", content: makeGeneralSystemPrompt() },
      ...history.map((message) => ({ role: message.role, content: message.content })),
      { role: "user", content: generalPrompt },
    ]);
    usedModel = Boolean(answer);
    const suggestions = await generateFollowUpSuggestions({
      context: body.context,
      history,
      question,
      answer,
    });

    return NextResponse.json({
      answer,
      chart: null,
      evidence: [],
      suggestions,
      meta: {
        intent: "general-chat",
        usedModel,
        mode: "general",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "服务暂时不可用";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
