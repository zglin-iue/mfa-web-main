"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowLeft,
  BarChart3,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  MessagesSquare,
  Send,
  Sparkles,
} from "lucide-react";
import { getFallbackTradeMapAssistantSuggestions } from "@/lib/trade-map-assistant-suggestions";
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

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** AI 思考/推理过程内容（流式） */
  thinking?: string;
  evidence?: EvidenceBlock[];
  chart?: ChartPayload | null;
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
};

function makeMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getEvidenceSourceLabel(evidence: EvidenceBlock[]) {
  const tableRefs = new Set<string>();

  for (const item of evidence) {
    if (!item.sourceTable) continue;
    const refs = Array.isArray(item.sourceTable) ? item.sourceTable : [item.sourceTable];
    for (const ref of refs) {
      tableRefs.add(ref);
    }
  }

  if (!tableRefs.size) return null;
  return `数据来源：${Array.from(tableRefs).join("、")}`;
}

export function buildTradeMapAssistantHref(context: TradeMapAssistantContext) {
  const params = new URLSearchParams();

  if (context.selectedCountryIso3) params.set("countryIso3", context.selectedCountryIso3);
  if (context.selectedCountryName) params.set("countryName", context.selectedCountryName);
  if (context.selectedYear) params.set("year", String(context.selectedYear));
  if (context.selectedCommodity) params.set("commodity", context.selectedCommodity);
  if (context.selectedDataField) params.set("dataField", context.selectedDataField);
  if (context.tradeDirection) params.set("tradeDirection", context.tradeDirection);
  if (context.selectedExporter) params.set("exporter", context.selectedExporter);
  if (context.selectedImporter) params.set("importer", context.selectedImporter);

  const query = params.toString();
  return query ? `/trade-map/assistant?${query}` : "/trade-map/assistant";
}

export function getTradeMapAssistantSuggestions(context: TradeMapAssistantContext) {
  return getFallbackTradeMapAssistantSuggestions(context);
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

const CLAWD_IDLE_MOODS: ClawdMood[] = ["idle", "happy", "notify"];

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
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{thinking}</ReactMarkdown>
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
  selectedCountryName,
  selectedYear,
  pageLead,
  suggestions,
  onAsk,
}: {
  selectedCountryName: string | null;
  selectedYear: number;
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
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-sky-600">当前上下文</div>
              <h2 className="text-2xl font-semibold text-slate-950">围绕贸易地图当前筛选继续深挖</h2>
              <p className="max-w-[42ch] text-sm leading-7 text-slate-600">
                助手会优先读取你当前聚焦的国家、年份和方向，用同一套证据回答问题并生成图表。
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-[28px] border border-white/70 bg-white/78 p-6 shadow-[0_20px_48px_rgba(15,23,42,0.06)] backdrop-blur-xl">
          <div className="mb-4 text-sm font-semibold text-slate-900">分析面板</div>
          <dl className="space-y-3 text-sm text-slate-600">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/80 px-4 py-3">
              <dt>聚焦国家</dt>
              <dd className="font-medium text-slate-900">{selectedCountryName || "全局视角"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50/80 px-4 py-3">
              <dt>默认年份</dt>
              <dd className="font-medium text-slate-900">{selectedYear}</dd>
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

export function TradeMapAssistantConversation({
  selectedCountryIso3,
  selectedCountryName,
  selectedYear,
  selectedCommodity,
  selectedDataField,
  tradeDirection,
  selectedExporter,
  selectedImporter,
  variant,
  onMessagesChange,
  onSuggestionsChange,
  pageLead,
  pendingQuestion,
  initialMessages,
  activeSessionId,
}: TradeMapAssistantConversationProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [avatarMood, setAvatarMood] = useState<ClawdMood>("idle");
  const [idleMoodIndex, setIdleMoodIndex] = useState(0);
  const scrollerRef = useRef<HTMLDivElement>(null);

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
        setMessages(initialMessages);
      }
      // 同一个会话但外部有更新（比如从其他窗口同步过来）
      else if (prevId === activeSessionId && initialMessages.length > messages.length) {
        setMessages(initialMessages);
      }
    } else if (!activeSessionId && initialMessages && initialMessages.length > messages.length) {
      // 无 sessionId 但有初始消息（兼容旧模式），首次加载时同步
      if (!prevId && messages.length === 0) {
        setMessages(initialMessages);
      }
    }
  }, [activeSessionId, initialMessages]); // eslint-disable-line react-hooks/exhaustive-deps

  const context = useMemo<TradeMapAssistantContext>(() => ({
    selectedCountryIso3,
    selectedCountryName,
    selectedYear,
    selectedCommodity,
    selectedDataField,
    tradeDirection,
    selectedExporter,
    selectedImporter,
  }), [
    selectedCommodity,
    selectedCountryIso3,
    selectedCountryName,
    selectedDataField,
    selectedExporter,
    selectedImporter,
    selectedYear,
    tradeDirection,
  ]);

  const fallbackSuggestionQuestions = useMemo(() => getTradeMapAssistantSuggestions(context), [context]);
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

  useEffect(() => {
    setSuggestionQuestions(fallbackSuggestionQuestions);
  }, [fallbackSuggestionQuestions]);

  // 处理从外部传入的待发送问题（例如点击最近提问）
  useEffect(() => {
    if (pendingQuestion && pendingQuestion.question.trim() && !isSending) {
      sendQuestion(pendingQuestion.question.trim());
    }
  }, [pendingQuestion]);

  useEffect(() => {
    onSuggestionsChangeRef.current?.(suggestionQuestions);
  }, [suggestionQuestions]);

  useEffect(() => {
    onMessagesChangeRef.current?.(messages.filter((item) => !item.pending));
  }, [messages]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, variant]);

  useEffect(() => {
    if (isSending) {
      setAvatarMood("working");
      return;
    }

    const lastAssistantMessage = [...messages].reverse().find((message) => message.role === "assistant");
    if (lastAssistantMessage?.error) {
      setAvatarMood("error");
      const timer = window.setTimeout(() => setAvatarMood("idle"), 2800);
      return () => window.clearTimeout(timer);
    }

    setAvatarMood(CLAWD_IDLE_MOODS[idleMoodIndex]);
  }, [idleMoodIndex, isSending, messages]);

  useEffect(() => {
    if (isSending) return;
    const timer = window.setInterval(() => {
      setIdleMoodIndex((current) => (current + 1) % CLAWD_IDLE_MOODS.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [isSending]);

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
          context: {
            selectedCountryIso3,
            selectedCountryName,
            selectedYear,
            selectedCommodity,
            selectedDataField,
            tradeDirection,
            selectedExporter,
            selectedImporter,
          },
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
      let chart: ChartPayload | null = null;
      let evidence: EvidenceBlock[] = [];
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
                  chart: isComplete ? chart : null,
                  evidence: isComplete ? evidence : [],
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
                break;
              } else if (parsed.type === "error") {
                throw new Error(parsed.error);
              }
            } catch (error) {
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
    ? "flex h-full min-h-0 flex-col rounded-[32px] border border-white/70 bg-white/74 shadow-[0_28px_70px_rgba(15,23,42,0.08)] backdrop-blur-xl"
    : "flex h-full min-h-0 flex-col";

  const scrollClassName = variant === "page"
    ? "flex-1 space-y-4 overflow-y-auto px-6 py-6"
    : "flex-1 space-y-4 overflow-y-auto px-4 py-4";

  const inputWrapClassName = variant === "page"
    ? "border-t border-slate-200/70 bg-white/68 px-6 py-5"
    : "border-t border-sky-100/80 bg-white/70 p-4";

  const inputMinHeightStyle = { minHeight: variant === "page" ? "128px" : "48px" };

  return (
    <div className={shellClassName}>
      <div ref={scrollerRef} className={scrollClassName}>
        {messages.length === 0 && (
          variant === "page" ? (
            <EmptyPageState
              selectedCountryName={selectedCountryName}
              selectedYear={selectedYear}
              pageLead={pageLead}
              suggestions={suggestionQuestions}
              onAsk={sendQuestion}
            />
          ) : (
            <EmptyFloatingState suggestions={suggestionQuestions} onAsk={sendQuestion} />
          )
        )}

        {messages.map((message) => (
          <div
            key={message.id}
            className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`text-sm leading-7 shadow-sm ${
                variant === "page"
                  ? message.role === "user"
                    ? "max-w-[62%] rounded-[24px] px-4 py-3 bg-[linear-gradient(135deg,#0ea5e9,#2563eb)] text-white"
                    : message.error
                      ? "w-full rounded-[28px] border border-rose-200 bg-rose-50 px-5 py-4 text-rose-700"
                      : "w-full rounded-[28px] border border-slate-200/80 bg-white/96 px-5 py-5 text-slate-800 shadow-[0_20px_50px_rgba(15,23,42,0.05)]"
                  : message.role === "user"
                    ? "max-w-[88%] rounded-[24px] px-4 py-3 bg-[linear-gradient(135deg,#0ea5e9,#2563eb)] text-white"
                    : message.error
                      ? "max-w-[88%] rounded-[24px] border border-rose-200 bg-rose-50 px-4 py-3 text-rose-700"
                      : "max-w-[88%] rounded-[24px] border border-white/70 bg-white/92 px-4 py-3 text-slate-800"
              }`}
            >
              {/* 🔥 AI 思考过程（ChatGPT 风格可折叠） */}
              {message.thinking ? (
                <ThinkingBlock thinking={message.thinking} />
              ) : null}

              {/* pending 且无内容时显示打字动画 */}
              {message.pending && !message.content ? (
                <div className="flex items-center gap-2 py-1">
                  <span className="inline-flex gap-0.5">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:0ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:300ms]" />
                  </span>
                </div>
              ) : null}

              {message.content && (
              <div className="markdown-content">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
              </div>
              )}

              {message.evidence?.length ? (
                <div className="mt-3 rounded-2xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-slate-600">
                  <div className="font-semibold text-slate-800">
                    {getEvidenceSourceLabel(message.evidence) || "数据来源：当前数据表"}
                  </div>
                </div>
              ) : null}

              {message.chart ? (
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
                      option={message.chart.option}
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

      <div className={inputWrapClassName}>
        {variant === "page" ? (
          <div className="mb-3 flex flex-wrap gap-2">
            {suggestionQuestions.slice(0, 4).map((question) => (
              <button
                key={question}
                type="button"
                onClick={() => sendQuestion(question)}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50"
              >
                {question}
              </button>
            ))}
          </div>
        ) : null}

        <div className={`rounded-[28px] border ${variant === "page" ? "border-sky-300/80 bg-white shadow-[0_16px_42px_rgba(37,99,235,0.08)]" : "border-sky-200 bg-white shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"} px-4 py-3`}>
          <div className="flex items-end gap-3">
            {variant === "page" ? (
              <div className="hidden self-stretch md:flex">
                <div className="flex w-14 items-start justify-center pt-2">
                  <ClawdAvatar size={52} mood={avatarMood} centered />
                </div>
              </div>
            ) : null}
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  sendQuestion(input);
                }
              }}
              rows={variant === "page" ? 4 : 1}
              placeholder="输入你的问题"
              className="flex-1 resize-none bg-transparent text-sm leading-7 text-slate-800 outline-none placeholder:text-slate-400"
              style={inputMinHeightStyle}
            />
            <button
              type="button"
              onClick={() => sendQuestion(input)}
              disabled={isSending || !input.trim()}
              className={`flex shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#7dd3fc,#2563eb)] text-white shadow-[0_14px_26px_rgba(37,99,235,0.22)] transition-opacity disabled:cursor-not-allowed disabled:opacity-45 ${variant === "page" ? "h-14 w-14" : "h-12 w-12"}`}
              aria-label="发送消息"
            >
              <Send className={variant === "page" ? "h-5 w-5" : "h-4 w-4"} />
            </button>
          </div>
          {variant === "page" ? (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                输出会严格基于当前页面证据生成，不会编造不存在的数据口径。
              </div>
              <Link href="/trade-map" prefetch={false} className="hidden items-center gap-1 text-slate-500 transition-colors hover:text-slate-900 sm:inline-flex">
                <ArrowLeft className="h-3.5 w-3.5" />
                返回地图
              </Link>
            </div>
          ) : null}
        </div>
      </div>


    </div>
  );
}
