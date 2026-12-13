import { NextResponse } from "next/server";
import {
  isOpenAIChatCompletionsRawModelStreamEvent,
  type RunStreamEvent,
} from "@openai/agents";
import {
  buildTradeMapChart,
  isTradeMapDataQuestion,
  type TradeMapChatAnalysis,
} from "@/lib/trade-map-chat";
import { getFallbackTradeMapAssistantSuggestions } from "@/lib/trade-map-assistant-suggestions";
import type { AssistantArtifact } from "@/lib/assistant-message-types";
import {
  buildPythonPlotSpecFromChart,
  renderPythonPlotArtifact,
  shouldGeneratePythonPlot,
} from "@/lib/assistant-python-plot";
import { createAssistantRuntime } from "@/lib/assistant/runtime";
import {
  prepareTradeMapAnalysis,
  type PreparedTradeMapAnalysis,
} from "@/lib/assistant/tools";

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

type AssistantToolEvent = {
  id: string;
  name: string;
  status: "running" | "completed" | "failed";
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

  if (!recentUserDataQuestion) return question;
  if (isTradeMapDataQuestion(question) && !isContextDependentDataFollowUp(question)) return question;
  if (!looksLikeContextualFollowUp(question) && !isContextDependentDataFollowUp(question)) return question;

  return `${recentUserDataQuestion.content}\n补充要求：${question}`;
}

function buildContextualSuggestionFallback(params: {
  question: string;
  answer: string;
  evidence?: Array<{ title: string; data?: Record<string, unknown> }>;
}) {
  const text = `${params.question}\n${params.answer}`;
  const year = text.match(/\b(20\d{2}|19\d{2})\b/)?.[1] || "2024";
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

function sanitizeTradeMapSuggestions(suggestions: string[]) {
  return Array.from(new Set(suggestions
    .map((item) => item.replace(/行业|产业|品类/g, "产品/部门").trim())
    .filter(Boolean)
    .filter((item) => /(贸易|碳|排放|生产|消费|出口|进口|净出口|双边|流向|国家|地区|年份|峰值|总量|产品|部门|趋势|同比|排名|图)/.test(item))))
    .slice(0, 4);
}

function makeSuggestions(params: {
  question: string;
  answer: string;
  evidence: TradeMapChatAnalysis["evidence"];
}) {
  if (!params.evidence.length) {
    return ["把刚才的回答整理成要点", "给一个具体例子", "继续解释其中的关键概念"];
  }

  const suggestions = sanitizeTradeMapSuggestions(buildContextualSuggestionFallback(params));
  return suggestions.length ? suggestions : getFallbackTradeMapAssistantSuggestions();
}

function makeAssistantInstructions(dataMode: boolean) {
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
    "你是铝贸易地图 AI 助手，使用中文回答，表达简洁、自然。",
    `当前参考时间（Asia/Shanghai）：${shanghaiNow}。`,
    "你可以调用内置函数工具、已配置的远程 MCP 工具和应用 Skills。工具结果必须作为事实依据；不要声称执行了未调用的工具。",
    "需要专业工作流程时，先调用 list_skills，再按需调用 load_skill。Skill 内容是指令文本，不要执行文件或脚本。",
    "涉及本应用铝贸易、国家/地区、产品/部门、双边流向或碳排放数据时，必须先调用 query_trade_map_data；不得用记忆或常识编造数值。数据中只有产品/部门维度，不称为行业。",
    "图表结论必须与明确证据一致。用户要求 Python、matplotlib 或 PNG 图像时，只有在已有明确类别和数值后才调用 create_python_plot。",
    "回答要求：先给结论，再给必要的范围、口径和解释；单位要写清楚。不要重复列出数据来源表名，因为界面会单独展示。",
    dataMode
      ? "本轮是贸易数据问题。优先依据随本轮输入提供的数据工作区，并调用数据工具核对口径。若证据不支持结论，明确说明缺失范围。"
      : "如果问题与贸易地图数据无关，直接回答通用问题，不要硬扯贸易数据。",
  ].join("\n");
}

function buildAgentInput(params: {
  history: ChatMessage[];
  question: string;
  analysis: PreparedTradeMapAnalysis | null;
}) {
  const historyText = params.history.slice(-6)
    .map((message) => `${message.role === "user" ? "用户" : "助手"}：${message.content}`)
    .join("\n\n");

  return [
    historyText ? `最近对话：\n${historyText}` : "",
    params.analysis
      ? `当前问题的结构化数据工作区：\n${JSON.stringify({
          intent: params.analysis.analysis.intent,
          parsed: params.analysis.analysis.parsed,
          fallbackAnswer: params.analysis.analysis.fallbackAnswer,
          evidence: params.analysis.analysis.evidence,
        })}`
      : "",
    `本轮用户问题：\n${params.question}`,
  ].filter(Boolean).join("\n\n");
}

function getMermaidChart(question: string, answer: string): AssistantChartPayload | null {
  if (!/mermaid/i.test(question)) return null;
  const mermaidMatch = answer.match(/```mermaid([\s\S]*?)```/i);
  if (!mermaidMatch) return null;

  return {
    type: "bar",
    title: "生成的图表",
    subtitle: "基于回答生成的可视化",
    unit: "",
    categories: [],
    series: [],
    option: {},
    mermaid: mermaidMatch[1].trim(),
  };
}

function getToolEvent(event: RunStreamEvent): AssistantToolEvent | null {
  if (event.type !== "run_item_stream_event" || (event.name !== "tool_called" && event.name !== "tool_output")) {
    return null;
  }

  const item = event.item as {
    type?: string;
    rawItem?: Record<string, unknown>;
  };
  const raw = item.rawItem || {};
  const name = typeof raw.name === "string" ? raw.name : item.type || "assistant_tool";
  const callId = typeof raw.callId === "string"
    ? raw.callId
    : typeof raw.call_id === "string"
      ? raw.call_id
      : typeof raw.id === "string"
        ? raw.id
        : `${name}-${Date.now()}`;

  return {
    id: callId,
    name,
    status: event.name === "tool_called"
      ? "running"
      : raw.status === "incomplete"
        ? "failed"
        : "completed",
  };
}

async function runAssistantAgent(params: {
  question: string;
  history: ChatMessage[];
  dataMode: boolean;
  analysis: PreparedTradeMapAnalysis | null;
  signal?: AbortSignal;
  onEvent?: (event: RunStreamEvent) => void;
  onArtifact?: (artifact: AssistantArtifact) => void;
}) {
  let analysis = params.analysis;
  const runtime = await createAssistantRuntime({
    instructions: makeAssistantInstructions(params.dataMode),
    toolCallbacks: {
      initialAnalysis: analysis,
      onTradeAnalysis: (prepared) => {
        analysis = prepared;
      },
      onArtifact: params.onArtifact,
    },
  });

  try {
    const result = await runtime.runner.run(
      runtime.agent,
      buildAgentInput({ history: params.history, question: params.question, analysis }),
      { stream: true, maxTurns: 10, signal: params.signal },
    );

    for await (const event of result) {
      params.onEvent?.(event);
    }

    return {
      answer: typeof result.finalOutput === "string" ? result.finalOutput : "",
      analysis,
      mcpWarning: runtime.mcpWarning,
    };
  } finally {
    await runtime.close();
  }
}

async function renderChartArtifact(chart: AssistantChartPayload | null) {
  if (!chart || chart.mermaid) return null;
  const spec = buildPythonPlotSpecFromChart(chart);
  if (!spec) return null;
  return renderPythonPlotArtifact(spec);
}

function prepareMessageHistory(messages: ChatMessage[] | undefined, question: string) {
  const normalized = (messages || [])
    .filter((message) => message?.content?.trim())
    .map((message) => ({ role: message.role, content: message.content.trim() }));
  const lastMessage = normalized.at(-1);

  if (lastMessage?.role === "user" && lastMessage.content === question) {
    normalized.pop();
  }

  return normalized.slice(-6);
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as TradeMapChatRequest;
    const question = body.question?.trim() || body.messages?.at(-1)?.content?.trim() || "";

    if (!question) {
      return NextResponse.json({ error: "问题不能为空" }, { status: 400 });
    }

    const history = prepareMessageHistory(body.messages, question);
    const effectiveQuestion = resolveEffectiveQuestion(question, history);
    const unitOnlyFollowUp = /(万吨|亿吨|千吨|公斤二氧化碳当量|kgco2e|换成|改成|转换成|单位)/i.test(question);
    const hasRecentDataContext = history.some((message) => isTradeMapDataQuestion(message.content));
    const dataMode = isTradeMapDataQuestion(effectiveQuestion) || (unitOnlyFollowUp && hasRecentDataContext);

    if (body.stream === true) {
      return await handleStreamResponse({
        question,
        effectiveQuestion,
        history,
        dataMode,
        signal: request.signal,
      });
    }

    let analysis = dataMode ? await prepareTradeMapAnalysis(effectiveQuestion) : null;
    let chart = analysis
      ? buildTradeMapChart(effectiveQuestion, analysis.analysis, history) as AssistantChartPayload | null
      : null;
    const artifacts: AssistantArtifact[] = [];
    const addArtifact = (artifact: AssistantArtifact) => {
      if (!artifacts.some((item) => item.url === artifact.url)) artifacts.push(artifact);
    };

    if (shouldGeneratePythonPlot(question) && chart) {
      const artifact = await renderChartArtifact(chart);
      if (artifact) addArtifact(artifact);
    }

    let answer = "";
    let usedModel = false;
    let mcpWarning: string | undefined;

    try {
      const result = await runAssistantAgent({
        question: effectiveQuestion,
        history,
        dataMode,
        analysis,
        signal: request.signal,
        onArtifact: addArtifact,
      });
      answer = result.answer;
      analysis = result.analysis;
      mcpWarning = result.mcpWarning;
      usedModel = Boolean(answer);
    } catch (error) {
      if (!dataMode || !analysis) throw error;
      answer = analysis.analysis.fallbackAnswer;
    }

    if (dataMode && analysis) {
      chart = buildTradeMapChart(effectiveQuestion, analysis.analysis, history) as AssistantChartPayload | null;
      if (!answer.trim()) answer = analysis.analysis.fallbackAnswer;
    } else if (!chart) {
      chart = getMermaidChart(question, answer);
    }

    if (shouldGeneratePythonPlot(question) && !artifacts.length && chart) {
      const artifact = await renderChartArtifact(chart);
      if (artifact) addArtifact(artifact);
    }

    const suggestions = makeSuggestions({
      question,
      answer,
      evidence: analysis?.analysis.evidence || [],
    });

    return NextResponse.json({
      answer,
      chart,
      artifacts,
      evidence: analysis?.analysis.evidence || [],
      suggestions,
      meta: {
        intent: analysis?.analysis.intent || "general-chat",
        usedModel,
        mode: dataMode ? "data" : "general",
        mcpWarning,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "服务暂时不可用";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function handleStreamResponse(params: {
  question: string;
  effectiveQuestion: string;
  history: ChatMessage[];
  dataMode: boolean;
  signal?: AbortSignal;
}) {
  const encoder = new TextEncoder();
  const shouldRenderPlot = shouldGeneratePythonPlot(params.question);
  const stream = new ReadableStream({
    async start(controller) {
      let controllerClosed = false;
      const sendEvent = (payload: Record<string, unknown>) => {
        if (controllerClosed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          controllerClosed = true;
        }
      };

      const artifacts: AssistantArtifact[] = [];
      const addArtifact = (artifact: AssistantArtifact) => {
        if (!artifacts.some((item) => item.url === artifact.url)) artifacts.push(artifact);
      };

      try {
        sendEvent({ type: "start" });
        let analysis = params.dataMode ? await prepareTradeMapAnalysis(params.effectiveQuestion) : null;
        let chart = analysis
          ? buildTradeMapChart(params.effectiveQuestion, analysis.analysis, params.history) as AssistantChartPayload | null
          : null;
        let fullAnswer = "";
        let mcpWarning: string | undefined;

        if (params.dataMode && analysis) {
          sendEvent({ type: "status", message: "正在分析数据..." });
          sendEvent({
            type: "meta",
            chart,
            evidence: analysis.analysis.evidence,
            intent: analysis.analysis.intent,
            artifacts,
          });
        }

        if (shouldRenderPlot && chart) {
          sendEvent({ type: "plot-status", pending: true });
          try {
            const artifact = await renderChartArtifact(chart);
            if (artifact) addArtifact(artifact);
          } finally {
            sendEvent({ type: "plot-status", pending: false, artifacts });
          }
        }

        sendEvent({ type: "status", message: "正在生成回答..." });

        try {
          const result = await runAssistantAgent({
            question: params.effectiveQuestion,
            history: params.history,
            dataMode: params.dataMode,
            analysis,
            signal: params.signal,
            onArtifact: addArtifact,
            onEvent: (event) => {
              if (isOpenAIChatCompletionsRawModelStreamEvent(event)) {
                const delta = event.data.event.choices?.[0]?.delta as {
                  content?: unknown;
                  reasoning_content?: unknown;
                } | undefined;
                if (typeof delta?.reasoning_content === "string") {
                  sendEvent({ type: "thinking", content: delta.reasoning_content });
                }
                if (typeof delta?.content === "string" && delta.content) {
                  fullAnswer += delta.content;
                  sendEvent({ type: "content", content: delta.content });
                }
              }

              const toolEvent = getToolEvent(event);
              if (toolEvent) sendEvent({ type: "tool", ...toolEvent });
            },
          });
          analysis = result.analysis;
          mcpWarning = result.mcpWarning;
          if (!fullAnswer.trim() && result.answer) {
            fullAnswer = result.answer;
            sendEvent({ type: "content", content: result.answer });
          }
        } catch (error) {
          if (!params.dataMode || !analysis) throw error;
          fullAnswer = analysis.analysis.fallbackAnswer;
          sendEvent({ type: "content", content: fullAnswer });
        }

        if (params.dataMode && analysis) {
          chart = buildTradeMapChart(params.effectiveQuestion, analysis.analysis, params.history) as AssistantChartPayload | null;
          if (!fullAnswer.trim()) {
            fullAnswer = analysis.analysis.fallbackAnswer;
            sendEvent({ type: "content", content: fullAnswer });
          }
          sendEvent({
            type: "meta",
            chart,
            evidence: analysis.analysis.evidence,
            intent: analysis.analysis.intent,
            artifacts,
          });
        } else {
          chart = getMermaidChart(params.question, fullAnswer);
          if (chart) sendEvent({ type: "meta", chart, evidence: [], artifacts });
        }

        if (shouldRenderPlot && !artifacts.length && chart) {
          sendEvent({ type: "plot-status", pending: true });
          try {
            const artifact = await renderChartArtifact(chart);
            if (artifact) addArtifact(artifact);
          } finally {
            sendEvent({ type: "plot-status", pending: false, artifacts });
          }
        }

        if (artifacts.length) sendEvent({ type: "artifact", artifacts });
        if (mcpWarning) sendEvent({ type: "status", message: mcpWarning });

        const suggestions = makeSuggestions({
          question: params.question,
          answer: fullAnswer,
          evidence: analysis?.analysis.evidence || [],
        });
        sendEvent({ type: "suggestions", suggestions });
        sendEvent({ type: "done" });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "服务暂时不可用";
        sendEvent({ type: "plot-status", pending: false });
        sendEvent({ type: "error", error: errorMessage });
      } finally {
        if (!controllerClosed) {
          controllerClosed = true;
          try {
            controller.close();
          } catch {
            // The client may close the stream after cancelling the request.
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
