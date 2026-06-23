import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  analyzeTradeMapQuestion,
  attachTradeMapEvidenceSemantics,
  buildTradeMapEvidenceContext,
  buildTradeMapChart,
  isTradeMapDataQuestion,
  type TradeMapChatAnalysis,
} from "@/lib/trade-map-chat";
import { getFallbackTradeMapAssistantSuggestions } from "@/lib/trade-map-assistant-suggestions";
import type { AssistantArtifact } from "@/lib/assistant-message-types";
import {
  buildPythonPlotSpecFromChart,
  isRenderablePythonPlotSpec,
  parseJsonObjectFromModel,
  renderPythonPlotArtifact,
  shouldGeneratePythonPlot,
  type PythonPlotSpec,
} from "@/lib/assistant-python-plot";

export const runtime = "nodejs";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type TradeMapChatRequest = {
  messages?: ChatMessage[];
  question?: string;
  stream?: boolean;
};

type AssistantChartPayload = {
  type: "bar" | "line";
  title: string;
  subtitle?: string;
  unit: string;
  categories: string[];
  series: Array<{
    name: string;
    data: number[];
    type?: "bar" | "line";
    yAxisIndex?: number;
  }>;
  option: Record<string, unknown>;
  mermaid?: string;
};

function looksLikeContextualFollowUp(question: string) {
  const trimmed = question.trim();
  if (!trimmed) return false;

  return (
    trimmed.length <= 24 ||
    /(美国的呢|中国的呢|那.*呢|.*的呢|换成|改成|改为|转换成|按.*显示|用.*显示|柱状图|折线图|同比|单位|万吨|亿吨|千吨|吨|美国|中国|日本|德国|澳大利亚|加拿大|英国|法国)/i.test(trimmed)
  );
}

function isContextDependentDataFollowUp(question: string) {
  const trimmed = question.trim();
  if (!trimmed) return false;

  return (
    trimmed.length <= 40 ||
    /(为什么|原因|驱动|拉动|贡献|占比|构成|结构|哪些产品|哪些部门|哪些国家|哪些地区|最高的是谁|最高的是哪些|哪几个|这[个些]|该|其中|上述|前者|后者|分别是多少|是否可以|能不能|能否)/i.test(trimmed)
  );
}

function resolveEffectiveQuestion(question: string, history: ChatMessage[]) {
  const recentUserDataQuestion = [...history]
    .reverse()
    .find((message) => message.role === "user" && isTradeMapDataQuestion(message.content));

  if (!recentUserDataQuestion) {
    return question;
  }

  if (isTradeMapDataQuestion(question) && !isContextDependentDataFollowUp(question)) {
    return question;
  }

  if (!looksLikeContextualFollowUp(question) && !isContextDependentDataFollowUp(question)) {
    return question;
  }

  return `${recentUserDataQuestion.content}\n补充要求：${question}`;
}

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

function buildContextualSuggestionFallback(params: {
  question: string;
  answer: string;
  evidence?: Array<{ title: string; summary: string; data?: Record<string, unknown> }>;
}) {
  const text = `${params.question}\n${params.answer}`;
  const yearMatch = text.match(/\b(20\d{2}|19\d{2})\b/);
  const year = yearMatch?.[1] || "2024";
  const mentionsExport = /出口|export/i.test(text);
  const mentionsImport = /进口|import/i.test(text);
  const mentionsRanking = /最高|最大|排名|排行|前\s*\d+|top/i.test(text);
  const mentionsCountry = /国家|地区|中国|美国|CHN|USA/i.test(text);
  const firstEvidence = params.evidence?.find((item) => item.title !== "全表数据覆盖检查");
  const hasYearlySeries = params.evidence?.some((item) => Array.isArray(item.data?.rawYearlySeries));
  const hasRanking = params.evidence?.some((item) => Array.isArray(item.data?.rawTopCountries));

  const suggestions = [
    mentionsRanking && mentionsExport ? `${year} 年出口端碳排放前 5 名分别是多少？` : "",
    mentionsExport ? `${year} 年出口端隐含碳排放为什么会出现这个排名？` : "",
    mentionsImport || mentionsExport ? `${year} 年进口端和出口端隐含碳排放如何对比？` : "",
    hasYearlySeries ? "把这个指标按历年趋势画成折线图" : "",
    hasRanking ? "用柱状图展示这个排名" : "",
    mentionsCountry ? "这些国家的产品结构差异是什么？" : "",
    firstEvidence ? `继续分析${firstEvidence.title}里的关键变化` : "",
  ].filter(Boolean);

  return Array.from(new Set(suggestions)).slice(0, 4);
}

function normalizeTradeMapSuggestion(question: string) {
  return question
    .replace(/行业/g, "产品/部门")
    .replace(/产业/g, "产品/部门")
    .replace(/品类/g, "产品/部门")
    .trim();
}

function sanitizeTradeMapSuggestions(suggestions: string[]) {
  const blockedTerms = /(行业|产业|品类)/;
  const normalized = suggestions
    .map(normalizeTradeMapSuggestion)
    .filter(Boolean)
    .filter((item) => !blockedTerms.test(item))
    .filter((item) => /(贸易|碳|排放|生产|消费|出口|进口|净出口|双边|流向|国家|地区|年份|峰值|总量|产品|部门|趋势|同比|排名|图)/.test(item));

  return Array.from(new Set(normalized)).slice(0, 4);
}

async function buildPythonPlotSpecForGeneralQuestion(params: {
  history: ChatMessage[];
  question: string;
  answer: string;
}) {
  const prompt = [
    "请根据用户问题和你的回答，判断是否能生成一个 Python matplotlib 图表。",
    "要求：",
    "1. 只输出 JSON 对象，不要 Markdown，不要解释。",
    "2. 如果无法从问题和回答中提取出明确的类别和数值，请输出 {\"renderable\":false,\"reason\":\"...\"}。",
    "3. 如果可以绘图，输出格式必须为：",
    "{\"renderable\":true,\"title\":\"...\",\"chartType\":\"bar或line\",\"categories\":[\"...\"],\"series\":[{\"name\":\"...\",\"data\":[1,2,3]}],\"xLabel\":\"...\",\"yLabel\":\"...\",\"unit\":\"...\",\"note\":\"...\",\"valuePrecision\":1}",
    "4. 每个 series.data 长度必须和 categories 完全一致，且只能包含数字。",
    "5. 不要凭空编造数据；只能使用用户明确提供或你刚刚在回答中明确列出的数值。",
    "6. 如果用户明确要求保留 N 位小数，valuePrecision 必须设置为 N，并把 data 中的数字也四舍五入到 N 位小数。",
    `最近对话: ${JSON.stringify(params.history.slice(-6), null, 2)}`,
    `用户问题: ${params.question}`,
    `当前回答: ${params.answer}`,
  ].join("\n\n");

  const raw = await callChatModel([
    {
      role: "system",
      content: "你是一个严格的图表结构化助手。输出必须是合法 JSON 对象。",
    },
    { role: "user", content: prompt },
  ]) as string;

  const parsed = parseJsonObjectFromModel(raw) as
    | (PythonPlotSpec & { renderable?: true })
    | { renderable?: false; reason?: string }
    | null;

  if (!parsed || (typeof parsed === "object" && "renderable" in parsed && parsed.renderable === false)) {
    return null;
  }

  if (!isRenderablePythonPlotSpec(parsed)) {
    return null;
  }

  return parsed;
}

async function maybeRenderPythonArtifact(params: {
  question: string;
  chart?: AssistantChartPayload | null;
  history: ChatMessage[];
  answer: string;
}) {
  if (!shouldGeneratePythonPlot(params.question)) {
    return [] as AssistantArtifact[];
  }

  try {
    if (params.chart) {
      const spec = buildPythonPlotSpecFromChart(params.chart);
      if (spec) {
        const artifact = await renderPythonPlotArtifact(spec);
        return artifact ? [artifact] : [];
      }
    }

    const generalSpec = await buildPythonPlotSpecForGeneralQuestion({
      history: params.history,
      question: params.question,
      answer: params.answer,
    });

    if (!generalSpec) {
      return [];
    }

    const artifact = await renderPythonPlotArtifact(generalSpec);
    return artifact ? [artifact] : [];
  } catch (error) {
    console.error("Python plot rendering failed:", error);
    return [];
  }
}

async function generateFollowUpSuggestions(params: {
  history: ChatMessage[];
  question: string;
  answer: string;
  evidence?: Array<{ title: string; summary: string; data?: Record<string, unknown> }>;
}) {
  const fallback = buildContextualSuggestionFallback(params);
  const staticFallback = getFallbackTradeMapAssistantSuggestions();

  try {
    const prompt = [
      "请根据完整铝贸易数据问答场景、最近对话和刚生成的回答，预测用户下一步最可能继续追问的 4 个问题。",
      "数据口径约束：本系统只有国家/地区、年份、出口/进口/净出口、生产端/消费端、双边流向、产品/部门（product_id / sector）这些维度。",
      "严禁生成包含“行业”“产业”“品类”的问题；涉及结构拆解时必须写“产品/部门”。",
      "要求：",
      "1. 只输出 JSON 字符串数组，不要 Markdown，不要解释。",
      "2. 每个问题都必须简短、自然、适合直接点击提问。",
      "3. 问题要紧扣刚才的回答，优先延展年份比较、峰值原因、双边对比、结构拆解、排名追问。",
      "4. 不要重复用户刚刚那句原问题。",
      "5. 不要基于前端页面选中状态生成局部问题。",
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
    ]) as string;

    const parsed = parseSuggestionList(content);
    const sanitized = sanitizeTradeMapSuggestions(parsed);
    return sanitized.length ? sanitized : fallback.length ? fallback : staticFallback;
  } catch {
    return fallback.length ? fallback : staticFallback;
  }
}

function makeSystemPrompt() {
  return [
    "你是“铝贸易地图 AI 助手”，负责回答用户关于贸易地图、双边贸易流和隐含碳排放的问题。",
    "服务端会给你一个 dataContext，它来自 al_result_v18.8.xlsx 派生出的 JSON/索引，包含：全表数据覆盖检查、相关数据工作区、以及若干已计算结果。",
    "不要把 dataContext 当成限制你思考的单一证据块；它是你的数据工作区。你必须先查看“相关数据工作区”，必要时使用 rawYearlySeries、rawTopCountries、rawTopProducts、countryAnnual、countryStructures、countryRoutes、global 等结构自行比较、排序、求和、找峰值和算变化率。",
    "不能因为某个已计算结果没有覆盖问题，就直接说数据不足；只有当全表目录和相关数据工作区都没有对应维度时，才说明数据不足。",
    "遇到国家排名、最高、最多、峰值、哪个国家、比较、差异、趋势等问题时，必须优先使用 dataContext 中的结构化数组自主计算，不要只复述某个分支摘要。",
    "遇到出口端问题时，必须同时参考 table2_trade_year、table5_export_structure_year 和 table6_bilateral_export_year 的证据；表 2/5 可给国家年度总量和结构，表 6 可给双边明细校验。",
    "数据里没有“行业”维度；只有产品/部门（product_id / sector）。如果用户说行业，应明确按产品/部门口径理解，不要把它说成行业数据。",
    "不要使用当前页面选中状态、地图交互状态或前端筛选上下文来限制检索范围。",
    "字段语义提示：production_based_emissions_kgco2e=生产端碳排放，consumption_based_emissions_kgco2e=消费端碳排放，embodied_exports_kgco2e=出口端隐含碳排放，embodied_imports_kgco2e=进口端隐含碳排放，net_embodied_exports_kgco2e=净出口隐含碳排放，export_qty_eq_t=出口量。",
    "如果 dataContext 里没有 products、productIds、scope 等字段，就不要自行说某个产品、某个部门、某个筛选口径。",
    "如果 dataContext 只有国家年度总量，就只能按国家年度总量回答。",
    "不要在正文里重复说明“数据来源”“来自哪张表”“基于哪张表”等来源信息，来源会由界面单独展示。",
    "回答要求：",
    "1. 使用中文。",
    "2. 优先直接回答结论，再补充范围、口径和必要说明。",
    "3. 如果 dataContext 中包含 peakYear、requestedYear、yearlySeries，就引用这些字段。",
    "4. 如果用户问“之间”，默认按 dataContext 里的 scope 解释，不自行改口径。",
    "5. 如果证据不足或问题超出数据范围，要明确说数据不足。",
    "6. 单位要写清楚，例如 吨、万吨、亿吨。",
    "7. 不要输出“数据来源：...”“来源：...”“基于表X...”这类来源句子。",
    "8. 如果用户要求图表（包括柱状图、折线图等），页面会根据 evidence 单独渲染图表；不要说“无法生成图形”“请自行绘制”“无法直接输出图形”等类似话语。",
  ].join("\n");
}

function reconcileAnswerWithChart(answer: string, hasChart: boolean) {
  if (!hasChart) return answer;

  return answer
    .replace(/由于无法直接输出图形[^。！？]*[。！？]?/g, "")
    .replace(/请根据上面的数值自行绘制[。！？]?/g, "")
    .replace(/你可以将上述数据复制到Excel或其他图表工具中[^。！？]*[。！？]?/g, "")
    .replace(/抱歉，作为文本助手，我无法直接绘制或显示图表[^。！？]*[。！？]?/g, "")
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
    "你是“铝贸易地图 AI 助手”，同时也是一个功能强大的通用人工智能助手。",
    "当用户问的是贸易、碳排放、双边流向时，应优先基于服务端数据检索结果回答，不要依赖前端页面上下文。",
    "当用户问的是普通通用问题时，你可以充分发挥你的全部能力，不受任何限制。",
    `当前参考时间（Asia/Shanghai）是：${shanghaiNow}。如果用户问今天、现在、星期几等时间相关问题，请基于这个时间回答。`,
    "回答要求：",
    "1. 使用中文。",
    "2. 回答简洁、自然。",
    "3. 如果问题不是数据问题，不要硬扯到贸易数据上。",
    "4. 对于图表请求，优先输出可被结构化渲染的数据和结论；除非用户明确要求 mermaid，否则不要输出 mermaid 代码。",
    "5. 不要说“无法生成图形”“请自行绘制”“无法直接输出图形”等类似话语。",
  ].join("\n");
}

async function callChatModel(messages: Array<{ role: string; content: string }>, stream = false) {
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
      stream,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Model API error ${response.status}: ${text}`);
  }

  if (stream) {
    return response;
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

    const effectiveQuestion = resolveEffectiveQuestion(question, history);
    const unitOnlyFollowUp = /(万吨|亿吨|千吨|公斤二氧化碳当量|kgco2e|换成|改成|转换成|单位)/i.test(question);
    const hasRecentDataContext = history.some((message) => isTradeMapDataQuestion(message.content));

    // 检查是否请求流式输出
    const useStream = body.stream === true;
    const dataMode = isTradeMapDataQuestion(effectiveQuestion) || (unitOnlyFollowUp && hasRecentDataContext);

    // 流式输出模式
    if (useStream) {
      return await handleStreamResponse(dataMode, question, effectiveQuestion, history);
    }

    // 非流式输出模式（保持原有逻辑）
    let answer = "";
    let usedModel = false;
    let artifacts: AssistantArtifact[] = [];

    if (dataMode) {
      const analysis = await analyzeTradeMapQuestion(effectiveQuestion);
      const enrichedAnalysis: TradeMapChatAnalysis = {
        ...analysis,
        evidence: attachTradeMapEvidenceSemantics(
          await buildTradeMapEvidenceContext(effectiveQuestion, analysis),
        ),
      };
      const userPrompt = [
        `问题解析: ${JSON.stringify(enrichedAnalysis.parsed, null, 2)}`,
        `dataContext（包含全表目录、相关数据工作区、已计算结果）: ${JSON.stringify(enrichedAnalysis.evidence, null, 2)}`,
        `请先使用 dataContext 中的“相关数据工作区”自行比较、统计和分析，再回答这个问题: ${effectiveQuestion}`,
      ].join("\n\n");

      try {
        answer = await callChatModel([
          { role: "system", content: makeSystemPrompt() },
          ...history.map((message) => ({ role: message.role, content: message.content })),
          { role: "user", content: userPrompt },
        ]) as string;
        usedModel = Boolean(answer);
      } catch {
        answer = enrichedAnalysis.fallbackAnswer;
      }

      if (!answer) {
        answer = enrichedAnalysis.fallbackAnswer;
      }

      const chart = buildTradeMapChart(effectiveQuestion, enrichedAnalysis, history);
      answer = reconcileAnswerWithChart(answer, Boolean(chart));
      artifacts = await maybeRenderPythonArtifact({
        question,
        chart: chart as AssistantChartPayload | null,
        history,
        answer,
      });
      const suggestions = await generateFollowUpSuggestions({
        history,
        question,
        answer,
        evidence: enrichedAnalysis.evidence,
      });

      return NextResponse.json({
        answer,
        chart,
        artifacts,
        evidence: enrichedAnalysis.evidence,
        suggestions,
        meta: {
          intent: enrichedAnalysis.intent,
          usedModel,
          mode: "data",
        },
      });
    }

      const generalPrompt = [
      `用户问题: ${effectiveQuestion}`,
      "如果这个问题与贸易地图数据无关，就直接按通用问题回答。",
      "你可以自由发挥你的能力，包括但不限于：",
      "1. 解释概念和原理",
      "2. 提供分析和建议",
      "3. 生成代码和脚本",
      "4. 创建图表和可视化（优先结构化图表描述，不要默认输出 mermaid）",
      "5. 回答任何通用问题",
    ].join("\n\n");

    answer = await callChatModel([
      { role: "system", content: makeGeneralSystemPrompt() },
      ...history.map((message) => ({ role: message.role, content: message.content })),
      { role: "user", content: generalPrompt },
    ]) as string;
    usedModel = Boolean(answer);
    
    // 如果用户要求图表，并且回答中包含mermaid代码，我们可以提取出来
    let chart = null;
    if (/mermaid/.test(question.toLowerCase())) {
      // 检查回答中是否包含mermaid代码
      const mermaidMatch = answer.match(/```mermaid([\s\S]*?)```/);
      if (mermaidMatch) {
        chart = {
          type: "bar", // 默认类型，实际会被mermaid代码覆盖
          title: "生成的图表",
          subtitle: "基于您的请求生成的可视化",
          unit: "",
          categories: [],
          series: [],
          option: {
            // 这里可以添加一个简单的默认图表，或者留空让前端处理mermaid代码
          },
          mermaid: mermaidMatch[1].trim(),
        };
      }
    }

    artifacts = await maybeRenderPythonArtifact({
      question,
      chart: chart as AssistantChartPayload | null,
      history,
      answer,
    });
    
    const suggestions = await generateFollowUpSuggestions({
      history,
      question,
      answer,
    });

    return NextResponse.json({
      answer,
      chart,
      artifacts,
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

// 流式响应处理函数
async function handleStreamResponse(
  dataMode: boolean,
  question: string,
  effectiveQuestion: string,
  history: ChatMessage[],
) {
  const encoder = new TextEncoder();
  const shouldRenderPlot = shouldGeneratePythonPlot(question);
  
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const sendEvent = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };

        const sendPlotStatus = (pending: boolean) => {
          if (!shouldRenderPlot) return;
          sendEvent({ type: "plot-status", pending });
        };

        const renderArtifactsWithProgress = async (params: {
          question: string;
          chart?: AssistantChartPayload | null;
          history: ChatMessage[];
          answer: string;
        }) => {
          if (!shouldRenderPlot) {
            return [] as AssistantArtifact[];
          }

          sendPlotStatus(true);
          try {
            return await maybeRenderPythonArtifact(params);
          } finally {
            sendPlotStatus(false);
          }
        };

        // 🔥 关键优化：立即发送 "开始" 信号，让前端知道请求已受理
        sendEvent({ type: "start" });

        let chart = null;
        let evidence: Array<{ title: string; summary: string; sourceTable?: string | string[]; data: Record<string, unknown> }> = [];
        let intent = "";
        let analysisResult: TradeMapChatAnalysis | null = null;
        let artifacts: AssistantArtifact[] = [];
        let fullAnswer = "";

        if (dataMode) {
          // 发送 "正在分析数据..." 状态，让用户感知到进度
          sendEvent({ type: "status", message: "正在分析数据..." });

          const rawAnalysis = await analyzeTradeMapQuestion(effectiveQuestion);
          analysisResult = {
            ...rawAnalysis,
            evidence: attachTradeMapEvidenceSemantics(
              await buildTradeMapEvidenceContext(effectiveQuestion, rawAnalysis),
            ),
          };
          chart = buildTradeMapChart(effectiveQuestion, analysisResult, history);
          evidence = analysisResult.evidence;
          intent = analysisResult.intent;
          artifacts = await renderArtifactsWithProgress({
            question,
            chart: chart as AssistantChartPayload | null,
            history,
            answer: "",
          });

          // 发送元数据
          sendEvent({ type: "meta", chart, evidence, intent, artifacts });
        }

        // 构建提示词
        let messages: Array<{ role: string; content: string }>;
        
        if (dataMode) {
          if (!analysisResult) throw new Error("数据分析结果为空");
          const userPrompt = [
            `问题解析: ${JSON.stringify(analysisResult.parsed, null, 2)}`,
            `dataContext（包含全表目录、相关数据工作区、已计算结果）: ${JSON.stringify(analysisResult.evidence, null, 2)}`,
            `请先使用 dataContext 中的“相关数据工作区”自行比较、统计和分析，再回答这个问题: ${effectiveQuestion}`,
          ].join("\n\n");

          messages = [
            { role: "system", content: makeSystemPrompt() },
            ...history.map((message) => ({ role: message.role, content: message.content })),
            { role: "user", content: userPrompt },
          ];
        } else {
          const generalPrompt = [
            `用户问题: ${question}`,
            "如果这个问题与贸易地图数据无关，就直接按通用问题回答。",
            "你可以自由发挥你的能力，包括但不限于：",
            "1. 解释概念和原理",
            "2. 提供分析和建议",
            "3. 生成代码和脚本",
            "4. 创建图表和可视化（优先结构化图表描述，不要默认输出 mermaid）",
            "5. 回答任何通用问题",
          ].join("\n\n");

          messages = [
            { role: "system", content: makeGeneralSystemPrompt() },
            ...history.map((message) => ({ role: message.role, content: message.content })),
            { role: "user", content: generalPrompt },
          ];
        }

        // 通知前端即将开始生成回答
        sendEvent({ type: "status", message: "正在生成回答..." });

        // 调用模型流式输出
        const response = await callChatModel(messages, true);
        
        if (response instanceof Response) {
          const reader = response.body?.getReader();
          const decoder = new TextDecoder();
          
          if (reader) {
            let buffer = "";
            
            while (true) {
              const { done, value } = await reader.read();
              
              if (done) break;
              
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() || "";
              
              for (const line of lines) {
                if (line.startsWith("data: ")) {
                  const data = line.slice(6);
                  
                  if (data === "[DONE]") {
                    break;
                  }
                  
                  try {
                    const parsed = JSON.parse(data);
                    const delta = parsed.choices?.[0]?.delta;
                    
                    // 🔥 关键：提取推理/思考过程（DeepSeek/Claude 等模型支持）
                    const reasoningContent = delta?.reasoning_content;
                    const content = delta?.content;
                    
                    if (reasoningContent) {
                      // 流式发送思考/推理过程
                      sendEvent({ type: "thinking", content: reasoningContent });
                    }
                    
                    if (content) {
                      fullAnswer += content;
                      // 流式发送最终答案内容
                      sendEvent({ type: "content", content });
                    }
                  } catch {
                    // 忽略解析错误
                  }
                }
              }
            }
          }
        } else {
          // 如果返回的是字符串（非流式响应），直接发送
          sendEvent({ type: "content", content: response });
          fullAnswer += response;
        }

        if (!fullAnswer.trim() && dataMode && analysisResult) {
          const fallbackAnswer = reconcileAnswerWithChart(
            analysisResult.fallbackAnswer,
            Boolean(chart),
          );
          if (fallbackAnswer.trim()) {
            fullAnswer = fallbackAnswer;
            sendEvent({ type: "content", content: fallbackAnswer });
          }
        }

        if (!artifacts.length) {
          artifacts = await renderArtifactsWithProgress({
            question,
            chart: chart as AssistantChartPayload | null,
            history,
            answer: fullAnswer,
          });

          if (artifacts.length) {
            sendEvent({ type: "artifact", artifacts });
          }
        }

        // 生成建议问题
        const suggestions = await generateFollowUpSuggestions({
          history,
          question,
          answer: fullAnswer,
          evidence: evidence as Array<{ title: string; summary: string }>,
        });

        sendEvent({ type: "suggestions", suggestions });
        sendEvent({ type: "done" });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "服务暂时不可用";
        controller.enqueue(encoder.encode(
          `data: ${JSON.stringify({ type: "plot-status", pending: false })}\n\n`
        ));
        controller.enqueue(encoder.encode(
          `data: ${JSON.stringify({ type: "error", error: errorMessage })}\n\n`
        ));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}
