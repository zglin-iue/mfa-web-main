"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
// 引入KaTeX样式
import "katex/dist/katex.min.css";
import remarkMath from "remark-math";
import {
  BarChart3,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  LoaderCircle,
  MessagesSquare,
  Send,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { getFallbackTradeMapAssistantSuggestions } from "@/lib/trade-map-assistant-suggestions";
import type { AssistantArtifact } from "@/lib/assistant-message-types";
import mermaid from "mermaid";

const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });

export const TRADE_MAP_ASSISTANT_STORAGE_KEY = "trade-map-assistant-chat-v1";

export type EvidenceBlock = {
  title: string;
  summary: string;
  sourceTable?: string | string[];
  data: Record<string, unknown>;
};

export type ChartSeriesItem = {
  name: string;
  data: number[];
  type?: "bar" | "line";
  yAxisIndex?: number;
};

export type ChartPayload = {
  type: "bar" | "line";
  title: string;
  subtitle?: string;
  unit: string;
  categories: string[];
  series: ChartSeriesItem[];
  option: Record<string, unknown>;
  mermaid?: string;
};

export type AssistantToolActivity = {
  id: string;
  name: string;
  status: "running" | "completed" | "failed";
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** AI 思考/推理过程内容（流式） */
  thinking?: string;
  evidence?: EvidenceBlock[];
  chart?: ChartPayload | null;
  artifacts?: AssistantArtifact[];
  tools?: AssistantToolActivity[];
  plotPending?: boolean;
  pending?: boolean;
  error?: boolean;
};

export type TradeMapAssistantContext = {
  selectedCountryIso3: string | null;
  selectedCountryName: string | null;
  selectedYear: number;
  selectedCommodity: string;
  selectedDataField: "emissions" | "quantity";
  tradeDirection: "export" | "import" | "both";
  selectedExporter: string | null;
  selectedImporter: string | null;
};

export type ClawdMood = "idle" | "working" | "happy" | "notify" | "hover" | "error";

type TradeMapAssistantConversationProps = TradeMapAssistantContext & {
  variant: "floating" | "page";
  onMessagesChange?: (messages: ChatMessage[]) => void;
  onSuggestionsChange?: (suggestions: string[]) => void;
  pageLead?: React.ReactNode;
  pendingQuestion?: { question: string; timestamp: number } | null;
  /** 外部传入的初始消息（用于会话切换时恢复上下文） */
  initialMessages?: ChatMessage[];
  /** 当前活跃会话 ID（用于检测会话是否发生切换） */
  activeSessionId?: string | null;
  /** Claude 风格简约空状态（只有居中头像 + 欢迎语 + 建议问题） */
  simpleEmptyState?: boolean;
};

function makeMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getEvidenceSourceLabel(evidence: EvidenceBlock[]) {
  const tableRefs = new Set<string>();
  const substantiveEvidence = evidence.filter((item) => item.title !== "全表数据覆盖检查");
  const sourceEvidence = substantiveEvidence.length ? substantiveEvidence : evidence;

  for (const item of sourceEvidence) {
    if (!item.sourceTable) continue;
    const refs = Array.isArray(item.sourceTable) ? item.sourceTable : [item.sourceTable];
    for (const ref of refs) {
      tableRefs.add(ref);
    }
  }

  if (!tableRefs.size) return null;
  return `数据来源：${Array.from(tableRefs).join("、")}`;
}

function formatAssistantToolName(name: string) {
  const labels: Record<string, string> = {
    query_trade_map_data: "查询贸易数据",
    create_python_plot: "生成 Python 图表",
    list_skills: "查看可用 Skills",
    load_skill: "读取 Skill",
  };
  if (labels[name]) return labels[name];

  const [server, toolName] = name.split("__", 2);
  const readableName = (toolName || server).replace(/[_-]+/g, " ");
  return toolName ? `${server} · ${readableName}` : readableName;
}

export function buildTradeMapAssistantHref() {
  return "/trade-map/assistant";
}

export function getTradeMapAssistantSuggestions() {
  return getFallbackTradeMapAssistantSuggestions();
}

const markdownComponents: Components = {
  a: (props) => (
    <a {...props} target="_blank" rel="noreferrer" />
  ),
  img: ({ alt, src, ...props }) => {
    if (!src) return null;

    return (
      <span className="markdown-image-wrap">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...props} src={src} alt={alt || "assistant image"} className="markdown-image" loading="lazy" />
        {alt ? <span className="markdown-image-caption">{alt}</span> : null}
      </span>
    );
  },
};

type EChartsTooltipParam = {
  axisValueLabel?: string;
  seriesName?: string;
  value?: number;
  color?: string;
  seriesType?: string;
};

type AssistantChartOption = Record<string, unknown> & {
  assistantValuePrecision?: number | null;
  yAxis?: Array<Record<string, unknown>>;
};

function formatChartNumber(value: number, precision?: number | null) {
  if (!Number.isFinite(value)) return "0";
  if (typeof precision === "number") {
    return value.toLocaleString("zh-CN", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
  }

  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2,
  });
}

function buildRenderableChartOption(chart: ChartPayload) {
  const option = chart.option as AssistantChartOption;
  const precision = option.assistantValuePrecision ?? null;
  const unit = chart.unit || "";
  const yAxis = Array.isArray(option.yAxis) ? option.yAxis : [];

  return {
    ...option,
    tooltip: {
      ...(typeof option.tooltip === "object" && option.tooltip ? option.tooltip : {}),
      trigger: "axis",
      formatter: (rawParams: EChartsTooltipParam | EChartsTooltipParam[]) => {
        const params = Array.isArray(rawParams) ? rawParams : [rawParams];
        if (!params.length) return "";

        const lines = params
          .filter((item) => typeof item.value === "number")
          .map((item) => {
            const isPercent = unit === "%" || item.seriesName === "同比";
            const formatted = `${formatChartNumber(Number(item.value), precision)}${isPercent ? "%" : unit ? ` ${unit}` : ""}`;
            return `<div style="display:flex;align-items:center;gap:8px;margin-top:4px">
              <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${item.color || "#2563eb"}"></span>
              <span style="color:#334155">${item.seriesName || "数值"}</span>
              <strong style="margin-left:8px">${formatted}</strong>
            </div>`;
          });

        return `<div style="font-weight:700;margin-bottom:4px">${params[0]?.axisValueLabel || ""}</div>${lines.join("")}`;
      },
    },
    yAxis: yAxis.map((axis, index) => ({
      ...axis,
      axisLabel: {
        ...(typeof axis.axisLabel === "object" && axis.axisLabel ? axis.axisLabel : {}),
        formatter: (value: number) => {
          const axisName = typeof axis.name === "string" ? axis.name : index === 1 ? "%" : unit;
          return axisName === "%" ? `${formatChartNumber(value, precision)}%` : formatChartNumber(value, precision);
        },
      },
    })),
  };
}

const CLAWD_ASSET_BY_MOOD: Record<ClawdMood, string> = {
  idle: "/clawd/clawd-idle-follow.svg",
  working: "/clawd/clawd-working-typing.svg",
  happy: "/clawd/clawd-happy.svg",
  notify: "/clawd/clawd-notification.svg",
  hover: "/clawd/clawd-working-typing.svg",
  error: "/clawd/clawd-error.svg",
};

const CLAWD_BUTTON_ASSET_BY_MOOD: Record<ClawdMood, string> = {
  idle: "/clawd/clawd-idle-follow-button.svg",
  working: "/clawd/clawd-working-typing-button.svg",
  happy: "/clawd/clawd-happy-button.svg",
  notify: "/clawd/clawd-notification-button.svg",
  hover: "/clawd/clawd-working-typing-button.svg",
  error: "/clawd/clawd-working-typing-button.svg",
};

export function ClawdAvatar({
  size = 58,
  compact = false,
  mood = "idle",
  interactive = false,
  centered = false,
}: {
  size?: number;
  compact?: boolean;
  mood?: ClawdMood;
  interactive?: boolean;
  centered?: boolean;
}) {
  const asset = compact || centered ? CLAWD_BUTTON_ASSET_BY_MOOD[mood] : CLAWD_ASSET_BY_MOOD[mood];

  return (
    <div
      className={`relative shrink-0 ${interactive ? "transition-transform duration-200 ease-out group-hover:scale-[1.08]" : ""}`}
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <div
        className="absolute inset-0"
        style={{
          animation: mood === "working" ? "clawdThinkFloat 2.2s ease-in-out infinite" : "clawdFloat 3s ease-in-out infinite",
          filter: compact
            ? "drop-shadow(0 10px 18px rgba(59,130,246,0.16))"
            : "drop-shadow(0 14px 24px rgba(59,130,246,0.18))",
        }}
      >
        <div
          className="relative flex h-full w-full items-center justify-center"
          style={{
            transform: compact || centered ? "scale(1.18)" : "scale(1.34)",
            transformOrigin: "center center",
          }}
        >
          <Image
            src={asset}
            alt={`Clawd avatar ${mood}`}
            fill
            sizes={`${size}px`}
            className="pointer-events-none object-contain"
          />
        </div>
      </div>
    </div>
  );
}

/** AI 思考过程可折叠组件（ChatGPT 风格） */
function ThinkingBlock({ thinking }: { thinking: string }) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="my-2 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/80 to-purple-50/60 px-4 py-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center gap-2 text-left transition-colors hover:text-indigo-700"
      >
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-indigo-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-indigo-400" />
        )}
        <BrainCircuit className="h-4 w-4 shrink-0 text-indigo-500" />
        <span className="text-xs font-semibold tracking-wide text-indigo-600">
          AI 思考过程
        </span>
      </button>
      {expanded && (
        <div className="mt-2 overflow-hidden">
          <div className="rounded-xl border border-indigo-100 bg-white/70 px-3 py-2.5 text-xs leading-6 text-slate-500 shadow-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>{thinking}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyFloatingState({
  suggestions,
  onAsk,
}: {
  suggestions: string[];
  onAsk: (question: string) => void;
}) {
  return (
    <div className="rounded-[26px] border border-sky-100 bg-white/75 p-4 shadow-[0_10px_30px_rgba(14,165,233,0.08)]">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Sparkles className="h-4 w-4 text-sky-500" />
        你可以这样问
      </div>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((question) => (
          <button
            key={question}
            type="button"
            onClick={() => onAsk(question)}
            className="rounded-full border border-sky-100 bg-sky-50/80 px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-100/70"
          >
            {question}
          </button>
        ))}
      </div>
    </div>
  );
}

function EmptyPageState({
  pageLead,
  suggestions,
  onAsk,
}: {
  pageLead?: React.ReactNode;
  suggestions: string[];
  onAsk: (question: string) => void;
}) {
  return (
    <div className="space-y-6">
      {pageLead}
      <section className="grid gap-4 xl:grid-cols-[1.15fr_1fr_1fr]">
        <div className="rounded-[28px] border border-white/70 bg-white/88 p-6 shadow-[0_24px_60px_rgba(15,23,42,0.08)] backdrop-blur-xl">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[linear-gradient(180deg,#eef6ff,#dbeafe)] text-sky-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
              <MessagesSquare className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-sky-600">完整数据检索</div>
              <h2 className="text-2xl font-semibold text-slate-950">基于 6 个数据表回答问题</h2>
              <p className="max-w-[42ch] text-sm leading-7 text-slate-600">
                助手不会被当前地图选中状态限制，会按用户问题读取服务端数据工作区并生成答案和图表。
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-[28px] border border-white/70 bg-white/78 p-6 shadow-[0_20px_48px_rgba(15,23,42,0.06)] backdrop-blur-xl">
          <div className="mb-4 text-sm font-semibold text-slate-900">分析面板</div>
          <dl className="space-y-3 text-sm text-slate-600">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/80 px-4 py-3">
              <dt>数据来源</dt>
              <dd className="font-medium text-slate-900">完整 JSON</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/80 px-4 py-3">
              <dt>检索范围</dt>
              <dd className="font-medium text-slate-900">全量数据</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/80 px-4 py-3">
              <dt>回答形态</dt>
              <dd className="font-medium text-slate-900">结论 + 图表</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-[28px] border border-white/70 bg-white/78 p-6 shadow-[0_20px_48px_rgba(15,23,42,0.06)] backdrop-blur-xl">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <BarChart3 className="h-4 w-4 text-sky-600" />
            推荐提问
          </div>
          <div className="space-y-3">
            {suggestions.map((question) => (
              <button
                key={question}
                type="button"
                onClick={() => onAsk(question)}
                className="w-full rounded-[22px] border border-slate-200/80 bg-slate-50/90 px-4 py-3 text-left text-sm leading-6 text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50"
              >
                {question}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

/** Claude 风格简约空状态：居中头像 + 欢迎语 */
function ClaudeEmptyState() {
  return (
    <div className="flex flex-col items-center">
      <div className="mb-4">
        <Image
          src="/clawd/clawd-working-typing.svg"
          alt="AI 助手"
          width={180}
          height={128}
          className="h-32 w-auto"
        />
      </div>
    </div>
  );
}

function InputArea({
  variant,
  input,
  setInput,
  isSending,
  onSend,
  suggestionQuestions,
  onAsk,
  isSimpleEmpty = false,
}: {
  variant: "floating" | "page";
  input: string;
  setInput: (v: string) => void;
  isSending: boolean;
  onSend: () => void;
  suggestionQuestions: string[];
  onAsk: (q: string) => void;
  isSimpleEmpty?: boolean;
}) {
  return (
    <div className={isSimpleEmpty ? "w-full" : undefined}>
      {variant === "page" && !isSimpleEmpty ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {suggestionQuestions.slice(0, 3).map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => onAsk(question)}
              className="rounded-full border border-slate-200/70 bg-white/80 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-600"
            >
              {question}
            </button>
          ))}
        </div>
      ) : null}

      <div className={`rounded-2xl border ${variant === "page" ? (isSimpleEmpty ? "border-slate-200/80 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.06)] focus-within:border-sky-400 focus-within:shadow-[0_0_0_2px_rgba(56,189,248,0.15)]" : "border-slate-200/80 bg-white shadow-sm focus-within:border-sky-400 focus-within:shadow-[0_0_0_2px_rgba(56,189,248,0.15)]") : "border-sky-200 bg-white shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"} px-4 py-2.5 transition-all`}>
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSend();
              }
            }}
            rows={1}
            placeholder="输入你的问题..."
            className="flex-1 resize-none bg-transparent text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400"
            style={{ minHeight: variant === "page" ? "52px" : "48px" }}
          />
          <button
            type="button"
            onClick={onSend}
            disabled={isSending || !input.trim()}
            className={`flex shrink-0 items-center justify-center rounded-full transition-all disabled:cursor-not-allowed disabled:opacity-40 ${variant === "page" ? "h-9 w-9 bg-sky-500 text-white hover:bg-sky-600 shadow-sm" : "h-12 w-12 bg-[linear-gradient(135deg,#7dd3fc,#2563eb)] text-white shadow-[0_14px_26px_rgba(37,99,235,0.22)]"}`}
            aria-label="发送消息"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
        {variant === "page" && !isSimpleEmpty ? (
          <div className="mt-2 flex items-center justify-end gap-3 text-xs text-slate-400">
            <Link href="/trade-map" prefetch={false} className="transition-colors hover:text-sky-600">
              返回地图
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function TradeMapAssistantConversation({
  variant,
  onMessagesChange,
  onSuggestionsChange,
  pageLead,
  pendingQuestion,
  initialMessages,
  activeSessionId,
  simpleEmptyState = false,
}: TradeMapAssistantConversationProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const hasSyncedInitialMessagesRef = useRef(false);

  // 🔥 用于检测会话是否切换
  const prevSessionIdRef = useRef<string | null | undefined>(activeSessionId);

  // 🔥 会话切换时，恢复该会话的消息（核心：不触发 sendQuestion）
  useEffect(() => {
    const prevId = prevSessionIdRef.current;
    prevSessionIdRef.current = activeSessionId;

    // 首次挂载或会话 ID 变化时同步消息
    if (activeSessionId && initialMessages) {
      if (prevId !== activeSessionId) {
        // 会话发生了切换 → 直接替换消息列表
        hasSyncedInitialMessagesRef.current = true;
        setMessages(initialMessages);
      }
      // 同一个会话但外部有更新（比如从其他窗口同步过来）
      else if (prevId === activeSessionId && initialMessages.length > messages.length) {
        hasSyncedInitialMessagesRef.current = true;
        setMessages(initialMessages);
      } else if (!hasSyncedInitialMessagesRef.current) {
        hasSyncedInitialMessagesRef.current = true;
      }
    } else if (!activeSessionId && initialMessages && initialMessages.length > messages.length) {
      // 无 sessionId 但有初始消息（兼容旧模式），首次加载时同步
      if (!prevId && messages.length === 0) {
        hasSyncedInitialMessagesRef.current = true;
        setMessages(initialMessages);
      }
    } else if (!hasSyncedInitialMessagesRef.current) {
      hasSyncedInitialMessagesRef.current = true;
    }
  }, [activeSessionId, initialMessages]); // eslint-disable-line react-hooks/exhaustive-deps

  const fallbackSuggestionQuestions = useMemo(() => getTradeMapAssistantSuggestions(), []);
  const [suggestionQuestions, setSuggestionQuestions] = useState<string[]>(fallbackSuggestionQuestions);

  const onMessagesChangeRef = useRef(onMessagesChange);
  onMessagesChangeRef.current = onMessagesChange;
  const onSuggestionsChangeRef = useRef(onSuggestionsChange);
  onSuggestionsChangeRef.current = onSuggestionsChange;

  // 初始化mermaid
  useEffect(() => {
    mermaid.initialize({
      startOnLoad: false,
      theme: "default",
    });
  }, []);

  // 处理从外部传入的待发送问题（例如点击最近提问）
  useEffect(() => {
    if (pendingQuestion && pendingQuestion.question.trim() && !isSending) {
      sendQuestion(pendingQuestion.question.trim());
    }
    // pendingQuestion is an external trigger; sendQuestion intentionally uses the latest render state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  useEffect(() => {
    const visibleSuggestionQuestions = messages.length === 0 ? fallbackSuggestionQuestions : suggestionQuestions;
    onSuggestionsChangeRef.current?.(visibleSuggestionQuestions);
  }, [fallbackSuggestionQuestions, messages.length, suggestionQuestions]);

  useEffect(() => {
    if (!hasSyncedInitialMessagesRef.current) {
      return;
    }
    onMessagesChangeRef.current?.(messages.filter((item) => !item.pending));
  }, [messages]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, variant]);

  async function sendQuestion(question: string) {
    const trimmed = question.trim();
    if (!trimmed || isSending) return;

    const userMessage: ChatMessage = {
      id: makeMessageId(),
      role: "user",
      content: trimmed,
    };
    const pendingId = makeMessageId();

    setMessages((current) => [
      ...current,
      userMessage,
      { id: pendingId, role: "assistant", content: "", pending: true },
    ]);
    setInput("");
    setIsSending(true);

    try {
      // 立即发起请求，不设占位文字——后续由 thinking/content 事件驱动内容

      const response = await fetch("/api/trade-map-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          stream: true, // 启用流式输出
          messages: [...messages, userMessage].map((message) => ({
            role: message.role,
            content: message.content,
          })),
        }),
      });

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({ error: "请求失败" }));
        throw new Error(errorPayload.error || "请求失败");
      }

      // 处理SSE流式响应
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      
      if (!reader) {
        throw new Error("无法读取响应流");
      }

      let fullAnswer = "";
      let fullThinking = "";  // 累积思考内容
      let toolActivities: AssistantToolActivity[] = [];
      let chart: ChartPayload | null = null;
      let evidence: EvidenceBlock[] = [];
      let artifacts: AssistantArtifact[] = [];
      let plotPending = false;
      let buffer = "";
      let hasReceivedContent = false;

      // 更新消息内容（含思考过程）
      const updateMessage = (content: string, isComplete = false, thinking?: string) => {
        setMessages((current) =>
          current.map((message) =>
            message.id === pendingId
              ? {
                  id: pendingId,
                  role: "assistant",
                  content,
                  thinking: thinking ?? message.thinking,
                  tools: toolActivities.length ? [...toolActivities] : (message.tools ?? []),
                  chart: chart ?? message.chart ?? null,
                  evidence: evidence.length ? evidence : (message.evidence ?? []),
                  artifacts: artifacts.length ? artifacts : (message.artifacts ?? []),
                  plotPending: plotPending && !artifacts.length,
                  pending: !isComplete,
                }
              : message,
          ),
        );
      };

      // 初始状态：显示"思考中"占位符（类似ChatGPT）
      updateMessage("");

      while (true) {
        const { done, value } = await reader.read();
        
        if (done) break;
        
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            
            if (!data) continue;
            
            try {
              const parsed = JSON.parse(data);
              
              if (parsed.type === "start") {
                // 请求已受理 - 保持空内容，等待思考过程
              } else if (parsed.type === "status") {
                // 已有 ThinkingBlock 展示思考过程，不再显示文字状态
              } else if (parsed.type === "meta") {
                chart = parsed.chart;
                evidence = parsed.evidence || [];
                artifacts = Array.isArray(parsed.artifacts) ? parsed.artifacts : artifacts;
                if (chart && !artifacts.length) {
                  plotPending = true;
                }
                updateMessage(fullAnswer, false, fullThinking);
              } else if (parsed.type === "artifact") {
                if (Array.isArray(parsed.artifacts)) {
                  artifacts = parsed.artifacts;
                  plotPending = false;
                  updateMessage(fullAnswer, false, fullThinking);
                }
              } else if (parsed.type === "plot-status") {
                plotPending = Boolean(parsed.pending);
                if (Array.isArray(parsed.artifacts)) {
                  artifacts = parsed.artifacts;
                  plotPending = false;
                }
                updateMessage(fullAnswer, false, fullThinking);
              } else if (parsed.type === "tool") {
                const toolName = typeof parsed.name === "string" ? parsed.name : "assistant_tool";
                const toolId = typeof parsed.id === "string" ? parsed.id : `${toolName}-${toolActivities.length}`;
                const toolStatus: AssistantToolActivity["status"] = parsed.status === "completed" || parsed.status === "failed"
                  ? parsed.status
                  : "running";
                const existingIndex = toolActivities.findIndex((item) => item.id === toolId);
                if (existingIndex >= 0) {
                  toolActivities = toolActivities.map((item, index) => index === existingIndex
                    ? { ...item, name: toolName, status: toolStatus }
                    : item);
                } else {
                  toolActivities = [...toolActivities, { id: toolId, name: toolName, status: toolStatus }];
                }
                updateMessage(fullAnswer, false, fullThinking);
              } else if (parsed.type === "thinking") {
                // 🔥 核心：实时追加 AI 思考/推理过程
                fullThinking += parsed.content;
                // 思考过程中，content 保持为空或显示省略号
                updateMessage("", false, fullThinking);
              } else if (parsed.type === "content") {
                // 🔥 实时追加最终答案内容（流式输出）
                if (!hasReceivedContent) {
                  hasReceivedContent = true;
                }
                fullAnswer += parsed.content;
                updateMessage(fullAnswer, false, fullThinking);
              } else if (parsed.type === "suggestions") {
                if (Array.isArray(parsed.suggestions) && parsed.suggestions.length) {
                  const nextSuggestions = parsed.suggestions
                    .filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0)
                    .slice(0, 4);
                  if (nextSuggestions.length) {
                    setSuggestionQuestions(nextSuggestions);
                  }
                }
              } else if (parsed.type === "done") {
                plotPending = false;
                break;
              } else if (parsed.type === "error") {
                const streamError = new Error(parsed.error || "聊天服务暂时不可用");
                streamError.name = "AssistantStreamError";
                throw streamError;
              }
            } catch (error) {
              if (error instanceof Error && error.name === "AssistantStreamError") {
                throw error;
              }
              if (error instanceof Error && error.message !== "无法读取响应流") {
                console.error("解析SSE数据失败:", error);
              }
            }
          }
        }
      }

      // 最终更新完整消息
      updateMessage(fullAnswer || "我拿到数据了，但这次没有生成文字回答。", true, fullThinking);
    } catch (error) {
      const errorText = error instanceof Error ? error.message : "聊天服务暂时不可用";
      
      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? {
                id: pendingId,
                role: "assistant",
                content: errorText,
                error: true,
                pending: false,
              }
            : message,
        ),
      );
    } finally {
      setIsSending(false);
    }
  }

  const shellClassName = variant === "page"
    ? "flex h-full min-h-0 flex-col"
    : "flex h-full min-h-0 flex-col";

  const scrollClassName = variant === "page"
    ? "flex-1 space-y-4 overflow-y-auto px-6 py-6"
    : "flex-1 space-y-4 overflow-y-auto px-4 py-4";

  // When in simple empty state, the input goes in the centered block
  const isSimpleEmpty = variant === "page" && simpleEmptyState && messages.length === 0;
  const visibleSuggestionQuestions = messages.length === 0 ? fallbackSuggestionQuestions : suggestionQuestions;

  const inputWrapClassName = isSimpleEmpty
    ? "w-full max-w-2xl"
    : variant === "page"
      ? "border-t border-slate-200/50 bg-white/50 px-6 py-4"
      : "border-t border-sky-100/80 bg-white/70 p-4";

  return (
    <div className={shellClassName}>
      {/* Simple empty state: centered hero + input together */}
      {isSimpleEmpty ? (
        <div className="flex flex-1 min-h-0 items-center justify-center px-6 py-10">
          <div className="flex w-full max-w-2xl flex-col items-center gap-5">
            <ClaudeEmptyState />
            <InputArea
              variant="page"
              input={input}
              setInput={setInput}
              isSending={isSending}
              onSend={() => sendQuestion(input)}
              suggestionQuestions={visibleSuggestionQuestions}
              onAsk={sendQuestion}
              isSimpleEmpty
            />
          </div>
        </div>
      ) : null}

      {/* Empty state (non-simple) */}
      {messages.length === 0 && variant === "page" && !simpleEmptyState ? (
        <div ref={scrollerRef} className={scrollClassName}>
          <EmptyPageState
            pageLead={pageLead}
            suggestions={visibleSuggestionQuestions}
            onAsk={sendQuestion}
          />
        </div>
      ) : null}

      {messages.length === 0 && variant !== "page" ? (
        <div ref={scrollerRef} className={scrollClassName}>
          <EmptyFloatingState suggestions={visibleSuggestionQuestions} onAsk={sendQuestion} />
        </div>
      ) : null}

      {/* Messages scrollable area */}
      {messages.length > 0 ? (
        <div ref={scrollerRef} className={scrollClassName}>
          {messages.map((message) => (
          <div
            key={message.id}
            className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`text-sm leading-7 ${
                variant === "page"
                  ? message.role === "user"
                    ? "max-w-[62%] rounded-3xl px-5 py-3.5 bg-slate-200 text-slate-800"
                    : message.error
                      ? "w-full rounded-3xl border border-rose-200 bg-rose-50 px-5 py-4 text-rose-700"
                      : "w-full px-5 py-5 text-slate-800"
                  : message.role === "user"
                    ? "max-w-[88%] rounded-3xl px-4 py-3 bg-slate-200 text-slate-800"
                    : message.error
                      ? "max-w-[88%] rounded-3xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-700"
                      : "max-w-[88%] px-4 py-3 text-slate-800"
              }`}
            >
              {/* 🔥 AI 思考过程（ChatGPT 风格可折叠） */}
              {message.thinking ? (
                <ThinkingBlock thinking={message.thinking} />
              ) : null}

              {message.tools?.length ? (
                <div className="my-3 space-y-1.5" aria-live="polite">
                  {message.tools.map((activity) => (
                    <div
                      key={activity.id}
                      className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white/75 px-3 py-2 text-xs text-slate-600"
                    >
                      {activity.status === "running" ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin text-sky-600" />
                      ) : activity.status === "completed" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <X className="h-3.5 w-3.5 text-rose-600" />
                      )}
                      <Wrench className="h-3.5 w-3.5 text-slate-400" />
                      <span className="font-medium text-slate-700">{formatAssistantToolName(activity.name)}</span>
                      <span className="ml-auto text-slate-400">
                        {activity.status === "running" ? "运行中" : activity.status === "completed" ? "已完成" : "失败"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* pending 且无内容且无思考过程时显示打字动画 */}
              {message.pending && !message.content && !message.thinking && !message.tools?.length ? (
                <div className="flex items-center py-6">
                  <Image
                    src="/clawd/clawd-working-typing.svg"
                    alt="思考中..."
                    width={180}
                    height={128}
                    className="h-32 w-auto"
                  />
                </div>
              ) : null}

              {message.content && (
              <div className="markdown-content">
                <ReactMarkdown
                  components={markdownComponents}
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                >
                  {message.content}
                </ReactMarkdown>
              </div>
              )}

              {message.artifacts?.length && !message.plotPending ? (
                <div className="mt-4 space-y-3">
                  {message.artifacts.map((artifact) => (
                    artifact.kind === "image" ? (
                      <figure
                        key={artifact.url}
                        className="overflow-hidden rounded-[24px] border border-sky-100 bg-white/95 shadow-[0_12px_30px_rgba(14,165,233,0.08)]"
                      >
                        <div className="border-b border-sky-100/80 px-4 py-3">
                          <div className="text-sm font-semibold text-slate-900">
                            {artifact.title || "图像产物"}
                          </div>
                          {artifact.caption ? (
                            <div className="mt-1 text-xs leading-5 text-slate-500">{artifact.caption}</div>
                          ) : null}
                        </div>
                        <Image
                          src={artifact.url}
                          alt={artifact.alt}
                          width={artifact.width || 1400}
                          height={artifact.height || 900}
                          className="block h-auto max-h-[560px] w-full object-contain bg-slate-50"
                        />
                        <figcaption className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-slate-500">
                          <span>{artifact.source === "python" ? "Python 绘图" : "图像附件"}</span>
                          <a
                            href={artifact.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-sky-600 transition-colors hover:text-sky-700"
                          >
                            <Download className="h-3.5 w-3.5" />
                            打开原图
                          </a>
                        </figcaption>
                      </figure>
                    ) : null
                  ))}
                </div>
              ) : null}

              {message.plotPending && !message.artifacts?.length ? (
                <div className="mt-4 rounded-[24px] border border-sky-100 bg-[linear-gradient(180deg,rgba(255,255,255,0.96),rgba(240,249,255,0.92))] px-4 py-4 shadow-[0_12px_30px_rgba(14,165,233,0.08)]">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-50 text-sky-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                      <LoaderCircle className="h-5 w-5 animate-spin" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">正在绘图中...</div>
                      <div className="mt-0.5 text-xs leading-5 text-slate-500">图表生成完成后会自动显示在这里</div>
                    </div>
                  </div>
                </div>
              ) : null}

              {message.evidence?.length ? (
                <div className="mt-3 rounded-2xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-slate-600">
                  <div className="font-semibold text-slate-800">
                    {getEvidenceSourceLabel(message.evidence) || "数据来源：当前数据表"}
                  </div>
                </div>
              ) : null}

              {message.chart && !message.plotPending ? (
                <div className={`mt-3 overflow-hidden rounded-[24px] border border-sky-100 bg-white/95 ${variant === "page" ? "p-5" : "p-3"}`}>
                  <div className="px-2 pb-2 pt-1">
                    <div className="text-sm font-semibold text-slate-900">{message.chart.title}</div>
                    {message.chart.subtitle ? (
                      <div className="mt-1 text-xs leading-5 text-slate-500">{message.chart.subtitle}</div>
                    ) : null}
                  </div>
                  {message.chart.mermaid ? (
                    <div 
                      className="mermaid" 
                      style={{ width: "100%", height: variant === "page" ? 440 : 280 }}
                      ref={(el) => {
                        if (el && message.chart?.mermaid) {
                          mermaid.render(`mermaid-${message.id}`, message.chart.mermaid).then((result) => {
                            el.innerHTML = result.svg;
                          });
                        }
                      }}
                    />
                  ) : (
                    <ReactECharts
                      option={buildRenderableChartOption(message.chart)}
                      style={{ width: "100%", height: variant === "page" ? 440 : 280 }}
                      notMerge
                      lazyUpdate
                    />
                  )}
                </div>
              ) : null}
            </div>
          </div>
        ))}
        </div>
      ) : null}

      {!isSimpleEmpty ? (
        <div className={inputWrapClassName}>
          <InputArea
            variant={variant}
            input={input}
            setInput={setInput}
            isSending={isSending}
            onSend={() => sendQuestion(input)}
            suggestionQuestions={visibleSuggestionQuestions}
            onAsk={sendQuestion}
          />
        </div>
      ) : null}


    </div>
  );
}
