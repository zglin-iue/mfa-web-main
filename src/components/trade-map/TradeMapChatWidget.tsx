'use client';

import { useEffect, useMemo, useRef, useState } from "react";
import { Minimize2, Send, Sparkles, X } from "lucide-react";

type EvidenceBlock = {
  title: string;
  summary: string;
  data: Record<string, unknown>;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  evidence?: EvidenceBlock[];
  pending?: boolean;
  error?: boolean;
};

type TradeMapChatWidgetProps = {
  selectedCountryIso3: string | null;
  selectedCountryName: string | null;
  selectedYear: number;
  selectedCommodity: string;
  selectedDataField: "emissions" | "quantity";
  tradeDirection: "export" | "import" | "both";
  selectedExporter: string | null;
  selectedImporter: string | null;
};

type ClawdMood = "idle" | "thinking" | "replying" | "hover" | "error";

function makeMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const CLAWD_ASSET_BY_MOOD: Record<ClawdMood, string> = {
  idle: "/clawd/clawd-working-typing.svg",
  thinking: "/clawd/clawd-working-typing.svg",
  replying: "/clawd/clawd-working-typing.svg",
  hover: "/clawd/clawd-working-typing.svg",
  error: "/clawd/clawd-working-typing.svg",
};

function ClawdAvatar({
  size = 58,
  compact = false,
  mood = "idle",
  interactive = false,
}: {
  size?: number;
  compact?: boolean;
  mood?: ClawdMood;
  interactive?: boolean;
}) {
  const asset = CLAWD_ASSET_BY_MOOD[mood];

  return (
    <div
      className={`relative shrink-0 ${
        interactive ? "transition-transform duration-200 ease-out group-hover:scale-[1.08]" : ""
      }`}
      style={{
        width: size,
        height: size,
        animation: mood === "thinking" ? "clawdThinkFloat 2.2s ease-in-out infinite" : "clawdFloat 3s ease-in-out infinite",
        filter: compact
          ? "drop-shadow(0 10px 18px rgba(59,130,246,0.16))"
          : "drop-shadow(0 14px 24px rgba(59,130,246,0.18))",
      }}
    >
      <object
        type="image/svg+xml"
        data={asset}
        aria-label={`Clawd avatar ${mood}`}
        className={`pointer-events-none h-full w-full object-contain ${compact ? "scale-[1.4] -translate-y-[1px]" : "scale-[1.3]"}`}
      >
        <img
          src={asset}
          alt={`Clawd avatar ${mood}`}
          className="h-full w-full object-contain"
        />
      </object>
    </div>
  );
}

export default function TradeMapChatWidget({
  selectedCountryIso3,
  selectedCountryName,
  selectedYear,
  selectedCommodity,
  selectedDataField,
  tradeDirection,
  selectedExporter,
  selectedImporter,
}: TradeMapChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content: "我是贸易地图 AI 助手，既能基于项目里的贸易与碳排放数据回答问题，也能处理普通通用问题。你可以直接问“中美之间碳排放最高的年份是哪一年，总量是多少？”或“今天星期几？”。",
    },
  ]);
  const [isSending, setIsSending] = useState(false);
  const [isHoveringLauncher, setIsHoveringLauncher] = useState(false);
  const [isHoveringHeaderAvatar, setIsHoveringHeaderAvatar] = useState(false);
  const [avatarMood, setAvatarMood] = useState<ClawdMood>("idle");
  const scrollerRef = useRef<HTMLDivElement>(null);

  const suggestionQuestions = useMemo(() => {
    const selectedCountryLabel = selectedCountryName || "当前国家";
    const suggestions = [
      "中美之间的碳排放最高的年份是哪一年，总量是多少？",
      `${selectedCountryLabel}在 ${selectedYear} 年的出口隐含碳排放是多少？`,
      `${selectedCountryLabel}的碳排放峰值出现在什么年份？`,
      "全球出口隐含碳排放最高的年份是哪一年？",
    ];

    if (selectedExporter && selectedImporter) {
      suggestions.unshift(`在当前筛选口径下，${selectedExporter} 到 ${selectedImporter} 的峰值年份是哪一年？`);
    }

    return Array.from(new Set(suggestions)).slice(0, 4);
  }, [selectedCountryName, selectedYear, selectedExporter, selectedImporter]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, isOpen]);

  useEffect(() => {
    if (isSending) {
      setAvatarMood("thinking");
      return;
    }

    const lastAssistantMessage = [...messages].reverse().find((message) => message.role === "assistant" && message.id !== "welcome");
    if (lastAssistantMessage?.error) {
      setAvatarMood("error");
      const timer = window.setTimeout(() => setAvatarMood("idle"), 2800);
      return () => window.clearTimeout(timer);
    }

    if (lastAssistantMessage && !lastAssistantMessage.pending) {
      setAvatarMood("replying");
      const timer = window.setTimeout(() => setAvatarMood("idle"), 3200);
      return () => window.clearTimeout(timer);
    }

    setAvatarMood("idle");
  }, [isSending, messages]);

  const launcherMood: ClawdMood = isHoveringLauncher ? "hover" : avatarMood;
  const headerMood: ClawdMood = isHoveringHeaderAvatar ? "hover" : avatarMood;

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
      { id: pendingId, role: "assistant", content: "正在思考中...", pending: true },
    ]);
    setInput("");
    setIsSending(true);

    try {
      const response = await fetch("/api/trade-map-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          messages: [...messages, userMessage].map((message) => ({
            role: message.role,
            content: message.content,
          })),
          context: {
            selectedCountryIso3,
            selectedYear,
            selectedCommodity,
            selectedDataField,
            tradeDirection,
          },
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "请求失败");
      }

      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? {
                id: pendingId,
                role: "assistant",
                content: payload.answer || "我拿到数据了，但这次没有生成文字回答。",
                evidence: payload.evidence || [],
              }
            : message,
        ),
      );
    } catch (error) {
      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? {
                id: pendingId,
                role: "assistant",
                content: error instanceof Error ? error.message : "聊天服务暂时不可用",
                error: true,
              }
            : message,
        ),
      );
    } finally {
      setIsSending(false);
    }
  }

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          onMouseEnter={() => setIsHoveringLauncher(true)}
          onMouseLeave={() => setIsHoveringLauncher(false)}
          className="group fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-full border border-sky-200/80 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.95),rgba(216,239,255,0.92))] px-5 py-3.5 shadow-[0_18px_50px_rgba(14,165,233,0.22)] backdrop-blur-md transition-transform hover:-translate-y-0.5"
        >
          <div className="flex h-[76px] items-center justify-center">
            <ClawdAvatar size={82} compact mood={launcherMood} interactive />
          </div>
          <span className="flex flex-col items-start">
            <span className="text-[0.68rem] font-semibold uppercase tracking-[0.28em] text-sky-600">AI Agent</span>
            <span className="text-sm font-semibold text-slate-900">数据问答助手</span>
          </span>
        </button>
      )}

      {isOpen && (
        <div className="fixed bottom-6 right-6 z-50 flex h-[min(78vh,680px)] w-[min(92vw,430px)] flex-col overflow-hidden rounded-[30px] border border-white/70 bg-[linear-gradient(180deg,rgba(251,254,255,0.98),rgba(237,247,255,0.96))] shadow-[0_28px_70px_rgba(15,23,42,0.18)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-sky-100/80 bg-[linear-gradient(135deg,rgba(225,242,255,0.95),rgba(255,255,255,0.9))] px-5 py-4">
            <div className="flex items-center gap-3">
              <div
                className="group"
                onMouseEnter={() => setIsHoveringHeaderAvatar(true)}
                onMouseLeave={() => setIsHoveringHeaderAvatar(false)}
              >
                <ClawdAvatar size={72} mood={headerMood} interactive />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-950">贸易地图数据助手</div>
                <div className="text-xs text-slate-500">
                  {selectedCountryName ? `当前聚焦: ${selectedCountryName}` : "可结合当前页面筛选上下文回答"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-full border border-sky-100 bg-white/80 p-2 text-slate-500 transition-colors hover:text-slate-900"
                aria-label="最小化聊天面板"
              >
                <Minimize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMessages((current) => current.slice(0, 1))}
                className="rounded-full border border-sky-100 bg-white/80 p-2 text-slate-500 transition-colors hover:text-slate-900"
                aria-label="清空聊天记录"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div ref={scrollerRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.length === 1 && (
              <div className="rounded-[26px] border border-sky-100 bg-white/75 p-4 shadow-[0_10px_30px_rgba(14,165,233,0.08)]">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Sparkles className="h-4 w-4 text-sky-500" />
                  你可以这样问
                </div>
                <div className="flex flex-wrap gap-2">
                  {suggestionQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => sendQuestion(question)}
                      className="rounded-full border border-sky-100 bg-sky-50/80 px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-100/70"
                    >
                      {question}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-[24px] px-4 py-3 text-sm leading-7 shadow-sm ${
                    message.role === "user"
                      ? "bg-[linear-gradient(135deg,#0ea5e9,#2563eb)] text-white"
                      : message.error
                        ? "border border-rose-200 bg-rose-50 text-rose-700"
                        : "border border-white/70 bg-white/90 text-slate-800"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{message.content}</div>
                  {message.evidence?.length ? (
                    <div className="mt-3 rounded-2xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-slate-600">
                      <div className="mb-2 font-semibold text-slate-800">数据依据</div>
                      <div className="space-y-2">
                        {message.evidence.slice(0, 2).map((item) => (
                          <div key={item.title}>
                            <div className="font-medium text-slate-700">{item.title}</div>
                            <div>{item.summary}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-sky-100/80 bg-white/70 p-4">
            <div className="mb-3 flex flex-wrap gap-2">
              {suggestionQuestions.slice(0, 3).map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => sendQuestion(question)}
                  className="rounded-full border border-sky-100 bg-white px-3 py-1.5 text-xs text-slate-600 transition-colors hover:border-sky-300 hover:text-slate-900"
                >
                  {question}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-3 rounded-[24px] border border-sky-200 bg-white px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    sendQuestion(input);
                  }
                }}
                rows={3}
                placeholder="输入你的问题，比如：中美之间的碳排放最高年份是哪一年？"
                className="min-h-[72px] flex-1 resize-none bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => sendQuestion(input)}
                disabled={isSending || !input.trim()}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[linear-gradient(135deg,#38bdf8,#2563eb)] text-white shadow-[0_12px_24px_rgba(37,99,235,0.28)] transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
                aria-label="发送消息"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx>{`
        @keyframes clawdFloat {
          0%, 100% {
            transform: translateY(0px) rotate(0deg);
          }
          50% {
            transform: translateY(-4px) rotate(-1.6deg);
          }
        }

        @keyframes clawdThinkFloat {
          0%, 100% {
            transform: translateY(0px) rotate(0deg) scale(1);
          }
          35% {
            transform: translateY(-5px) rotate(-1.4deg) scale(1.02);
          }
          70% {
            transform: translateY(-2px) rotate(1deg) scale(1.015);
          }
        }
      `}</style>
    </>
  );
}
