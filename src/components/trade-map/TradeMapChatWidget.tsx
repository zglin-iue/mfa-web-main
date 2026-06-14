'use client';

import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Minimize2, Send, Sparkles } from "lucide-react";

type EvidenceBlock = {
  title: string;
  summary: string;
  sourceTable?: string | string[];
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

type ClawdMood = "idle" | "working" | "happy" | "notify" | "hover" | "error";

type PanelSize = {
  width: number;
  height: number;
};

type PanelRect = PanelSize & {
  left: number;
  top: number;
};

function makeMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getEvidenceSourceLabel(evidence: EvidenceBlock[]) {
  const tableRefs = new Set<string>();

  for (const item of evidence) {
    if (item.sourceTable) {
      const refs = Array.isArray(item.sourceTable) ? item.sourceTable : [item.sourceTable];
      for (const ref of refs) {
        tableRefs.add(ref);
      }
      continue;
    }
  }

  if (!tableRefs.size) return null;
  return `数据来源：${Array.from(tableRefs).join("、")}`;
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
const DEFAULT_PANEL_SIZE: PanelSize = { width: 430, height: 560 };
const MIN_PANEL_SIZE: PanelSize = { width: 340, height: 500 };
const PANEL_VIEWPORT_GAP = 24;
const RESIZE_EDGE_SIZE = 12;

function getDefaultPanelRect(): PanelRect {
  if (typeof window === "undefined") {
    return { ...DEFAULT_PANEL_SIZE, left: PANEL_VIEWPORT_GAP, top: PANEL_VIEWPORT_GAP };
  }

  const availableWidth = Math.max(280, window.innerWidth - PANEL_VIEWPORT_GAP * 2);
  const availableHeight = Math.max(360, window.innerHeight - PANEL_VIEWPORT_GAP * 2);
  const width = Math.min(DEFAULT_PANEL_SIZE.width, availableWidth);
  const height = Math.min(DEFAULT_PANEL_SIZE.height, availableHeight);

  return {
    width,
    height,
    left: Math.max(PANEL_VIEWPORT_GAP, window.innerWidth - width - PANEL_VIEWPORT_GAP),
    top: Math.max(PANEL_VIEWPORT_GAP, window.innerHeight - height - PANEL_VIEWPORT_GAP),
  };
}

function getBoundedPanelRect(rect: PanelRect): PanelRect {
  if (typeof window === "undefined") return rect;

  const availableWidth = Math.max(280, window.innerWidth - PANEL_VIEWPORT_GAP * 2);
  const availableHeight = Math.max(360, window.innerHeight - PANEL_VIEWPORT_GAP * 2);
  const minWidth = Math.min(MIN_PANEL_SIZE.width, availableWidth);
  const minHeight = Math.min(MIN_PANEL_SIZE.height, availableHeight);
  const width = Math.min(Math.max(rect.width, minWidth), availableWidth);
  const height = Math.min(Math.max(rect.height, minHeight), availableHeight);
  const left = Math.min(Math.max(rect.left, PANEL_VIEWPORT_GAP), window.innerWidth - width - PANEL_VIEWPORT_GAP);
  const top = Math.min(Math.max(rect.top, PANEL_VIEWPORT_GAP), window.innerHeight - height - PANEL_VIEWPORT_GAP);

  return { left, top, width, height };
}

function ClawdAvatar({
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
      className={`relative shrink-0 ${
        interactive ? "transition-transform duration-200 ease-out group-hover:scale-[1.12]" : ""
      }`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
      }}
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
          className="flex h-full w-full items-center justify-center"
          style={{
            transform: compact || centered ? "scale(1.18)" : "scale(1.34)",
            transformOrigin: "center center",
          }}
        >
          <object
            type="image/svg+xml"
            data={asset}
            aria-label={`Clawd avatar ${mood}`}
            className="pointer-events-none block h-full w-full object-contain"
          />
        </div>
      </div>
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [isHoveringLauncher, setIsHoveringLauncher] = useState(false);
  const [avatarMood, setAvatarMood] = useState<ClawdMood>("idle");
  const [idleMoodIndex, setIdleMoodIndex] = useState(0);
  const [panelRect, setPanelRect] = useState<PanelRect>(() => getDefaultPanelRect());
  const [isResizing, setIsResizing] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const resizeStateRef = useRef<{
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
    direction: string;
  } | null>(null);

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

    return Array.from(new Set(suggestions)).slice(0, 3);
  }, [selectedCountryName, selectedYear, selectedExporter, selectedImporter]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, isOpen]);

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
  }, [isSending, messages, idleMoodIndex]);

  useEffect(() => {
    if (isSending) return;

    const timer = window.setInterval(() => {
      setIdleMoodIndex((current) => (current + 1) % CLAWD_IDLE_MOODS.length);
    }, 3600);

    return () => window.clearInterval(timer);
  }, [isSending, messages]);

  useEffect(() => {
    if (!isOpen) return;

    setPanelRect((current) => getBoundedPanelRect(current));

    function handleWindowResize() {
      setPanelRect((current) => getBoundedPanelRect(current));
    }

    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [isOpen]);

  const launcherMood: ClawdMood = isHoveringLauncher ? "hover" : avatarMood;
  const headerMood: ClawdMood = "working";

  function startPanelResize(event: React.PointerEvent<HTMLButtonElement>, direction: string) {
    event.preventDefault();
    resizeStateRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startLeft: panelRect.left,
      startTop: panelRect.top,
      startWidth: panelRect.width,
      startHeight: panelRect.height,
      direction,
    };
    setIsResizing(true);

    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
  }

  function resizePanel(event: React.PointerEvent<HTMLButtonElement>) {
    const state = resizeStateRef.current;
    if (!state) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    let nextLeft = state.startLeft;
    let nextTop = state.startTop;
    let nextWidth = state.startWidth;
    let nextHeight = state.startHeight;

    if (state.direction.includes("e")) {
      nextWidth = state.startWidth + dx;
    }

    if (state.direction.includes("s")) {
      nextHeight = state.startHeight + dy;
    }

    if (state.direction.includes("w")) {
      const right = state.startLeft + state.startWidth;
      nextLeft = Math.min(state.startLeft + dx, right - MIN_PANEL_SIZE.width);
      nextWidth = right - nextLeft;
    }

    if (state.direction.includes("n")) {
      const bottom = state.startTop + state.startHeight;
      nextTop = Math.min(state.startTop + dy, bottom - MIN_PANEL_SIZE.height);
      nextHeight = bottom - nextTop;
    }

    setPanelRect(getBoundedPanelRect({
      left: nextLeft,
      top: nextTop,
      width: nextWidth,
      height: nextHeight,
    }));
  }

  function stopPanelResize(event: React.PointerEvent<HTMLButtonElement>) {
    resizeStateRef.current = null;
    setIsResizing(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function resetPanelSize() {
    setPanelRect(getDefaultPanelRect());
  }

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
          className="group fixed bottom-5 right-6 z-50 flex flex-col items-center gap-1.5 bg-transparent transition-transform hover:-translate-y-0.5"
        >
          <div className="flex h-[84px] items-end justify-center">
            <ClawdAvatar size={88} compact mood={launcherMood} interactive />
          </div>
          <span className="relative inline-flex min-w-[96px] items-center justify-center overflow-hidden rounded-full border border-sky-200/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.34),rgba(214,236,255,0.2))] px-3 py-1.5 text-sm font-semibold text-[#4b63f0] shadow-[0_10px_26px_rgba(79,111,245,0.16),inset_0_1px_0_rgba(255,255,255,0.72)] backdrop-blur-md">
            <span className="pointer-events-none absolute inset-[1px] rounded-full bg-[linear-gradient(135deg,rgba(255,255,255,0.36),rgba(191,219,254,0.14)_48%,rgba(125,211,252,0.22))]" />
            <span className="pointer-events-none absolute left-[10%] top-[10%] h-[38%] w-[72%] rounded-full bg-[linear-gradient(180deg,rgba(255,255,255,0.58),rgba(255,255,255,0.04))] blur-[1px]" />
            <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/28" />
            <span className="relative tracking-[0.08em]">AI 助手</span>
          </span>
        </button>
      )}

      {isOpen && (
        <div
          className={`fixed z-50 flex flex-col overflow-hidden rounded-[30px] border border-white/70 bg-[linear-gradient(180deg,rgba(251,254,255,0.98),rgba(237,247,255,0.96))] shadow-[0_28px_70px_rgba(15,23,42,0.18)] backdrop-blur-xl ${
            isResizing ? "select-none" : ""
          }`}
          style={{
            left: `${panelRect.left}px`,
            top: `${panelRect.top}px`,
            width: `${panelRect.width}px`,
            height: `${panelRect.height}px`,
            maxWidth: `calc(100vw - ${PANEL_VIEWPORT_GAP * 2}px)`,
            maxHeight: `calc(100vh - ${PANEL_VIEWPORT_GAP * 2}px)`,
          }}
        >
          <div className="flex items-center justify-between border-b border-sky-100/80 bg-[linear-gradient(135deg,rgba(225,242,255,0.95),rgba(255,255,255,0.9))] px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="group">
                <div className="flex h-[72px] items-center justify-center">
                  <ClawdAvatar size={84} mood={headerMood} interactive centered />
                </div>
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-950">AI助手</div>
                <div className="text-xs text-slate-500">
                  {selectedCountryName ? `当前聚焦: ${selectedCountryName}` : "可结合当前页面筛选上下文回答"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded-full border border-sky-100 bg-white/80 p-2 text-slate-500 transition-colors hover:text-slate-900"
              aria-label="最小化聊天面板"
            >
              <Minimize2 className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollerRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.length === 0 && (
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
                  <div className="markdown-content">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                  </div>
                  {message.evidence?.length ? (
                    <div className="mt-3 rounded-2xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-slate-600">
                      <div className="font-semibold text-slate-800">
                        {getEvidenceSourceLabel(message.evidence) || "数据来源：当前数据表"}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-sky-100/80 bg-white/70 p-4">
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

          <button
            type="button"
            onDoubleClick={resetPanelSize}
            onPointerDown={(event) => startPanelResize(event, "se")}
            onPointerMove={resizePanel}
            onPointerUp={stopPanelResize}
            onPointerCancel={stopPanelResize}
            className="absolute bottom-0 right-0 z-10 h-8 w-8 touch-none cursor-nwse-resize rounded-br-[30px]"
            aria-label="拖拽调整聊天窗口大小，双击恢复默认大小"
            title="拖拽调整大小，双击恢复默认"
          />
          {[
            ["n", "left-8 right-8 top-0 cursor-ns-resize"],
            ["s", "bottom-0 left-8 right-8 cursor-ns-resize"],
            ["e", "bottom-8 right-0 top-8 cursor-ew-resize"],
            ["w", "bottom-8 left-0 top-8 cursor-ew-resize"],
            ["nw", "left-0 top-0 h-8 w-8 cursor-nwse-resize rounded-tl-[30px]"],
            ["ne", "right-0 top-0 h-8 w-8 cursor-nesw-resize rounded-tr-[30px]"],
            ["sw", "bottom-0 left-0 h-8 w-8 cursor-nesw-resize rounded-bl-[30px]"],
          ].map(([direction, className]) => (
            <button
              key={direction}
              type="button"
              onDoubleClick={resetPanelSize}
              onPointerDown={(event) => startPanelResize(event, direction)}
              onPointerMove={resizePanel}
              onPointerUp={stopPanelResize}
              onPointerCancel={stopPanelResize}
              className={`absolute z-10 touch-none ${className}`}
              style={{
                width: direction === "e" || direction === "w" ? `${RESIZE_EDGE_SIZE}px` : undefined,
                height: direction === "n" || direction === "s" ? `${RESIZE_EDGE_SIZE}px` : undefined,
              }}
              aria-label="拖拽调整聊天窗口大小，双击恢复默认大小"
              title="拖拽调整大小，双击恢复默认"
            />
          ))}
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
