"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  FileBarChart2,
  LayoutPanelLeft,
  MessageSquareMore,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import {
  ClawdAvatar,
  getTradeMapAssistantSuggestions,
  TRADE_MAP_ASSISTANT_STORAGE_KEY,
  TradeMapAssistantConversation,
  type ChatMessage,
  type TradeMapAssistantContext,
} from "./TradeMapAssistantConversation";
import {
  useTradeMapAssistantSessions,
  formatSessionTime,
  type TradeMapAssistantSession,
} from "./useTradeMapAssistantSessions";

type TradeMapAssistantPageProps = TradeMapAssistantContext;

function getMetricLabel(value: TradeMapAssistantContext["selectedDataField"]) {
  return value === "quantity" ? "出口量" : "碳排放";
}

function getDirectionLabel(value: TradeMapAssistantContext["tradeDirection"]) {
  if (value === "import") return "进口";
  if (value === "export") return "出口";
  return "双向";
}

export default function TradeMapAssistantPage(props: TradeMapAssistantPageProps) {
  const [pendingQuestion, setPendingQuestion] = useState<{ question: string; timestamp: number } | null>(null);
  const suggestions = useMemo(() => getTradeMapAssistantSuggestions(props), [props]);
  const contextKey = useMemo(
    () =>
      JSON.stringify([
        props.selectedCountryIso3,
        props.selectedCountryName,
        props.selectedYear,
        props.selectedCommodity,
        props.selectedDataField,
        props.tradeDirection,
        props.selectedExporter,
        props.selectedImporter,
      ]),
    [
      props.selectedCountryIso3,
      props.selectedCountryName,
      props.selectedYear,
      props.selectedCommodity,
      props.selectedDataField,
      props.tradeDirection,
      props.selectedExporter,
      props.selectedImporter,
    ],
  );
  const [modelSuggestionState, setModelSuggestionState] = useState<{ contextKey: string; items: string[] } | null>(null);
  const activeSuggestions =
    modelSuggestionState?.contextKey === contextKey && modelSuggestionState.items.length
      ? modelSuggestionState.items
      : suggestions;

  // 🔥 使用多会话管理 Hook（替代原来的扁平 history）
  const {
    currentMessages: sessionMessages,
    currentSessionId,
    sessions,
    createNewSession,
    selectSession,
    deleteSession,
    setCurrentMessages,
  } = useTradeMapAssistantSessions();

  // 当 contextKey 变化（筛选条件改变），自动创建新会话（跳过首次挂载）
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    createNewSession();
  }, [contextKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMessagesChange = useCallback(
    (messages: ChatMessage[]) => {
      setCurrentMessages(messages);
    },
    [setCurrentMessages],
  );

  const handleSuggestionsChange = useCallback(
    (items: string[]) => {
      setModelSuggestionState({ contextKey, items });
    },
    [contextKey],
  );

  // 🔥 最近提问 = 有消息的会话列表（按更新时间倒序）
  const sessionPreview = useMemo(
    () => sessions.filter((s) => s.messages.length > 0).slice(0, 8),
    [sessions],
  );

  const handleNewChat = () => {
    createNewSession();
  };

  const pageLead = (
    <header className="rounded-[34px] border border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(245,250,255,0.82))] p-6 shadow-[0_30px_80px_rgba(15,23,42,0.08)] backdrop-blur-xl">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-4">
          <div className="flex h-20 w-20 items-center justify-center rounded-[26px] bg-[linear-gradient(180deg,#eef6ff,#dbeafe)] shadow-[inset_0_1px_0_rgba(255,255,255,0.92)]">
            <ClawdAvatar size={72} mood="happy" centered />
          </div>
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-600">Trade Map Assistant</div>
            <h1 className="text-4xl font-semibold tracking-tight text-slate-950 md:text-5xl">
              贸易地图 AI 助手
            </h1>
            <p className="max-w-[52ch] text-base leading-8 text-slate-600">
              这里是更大的分析工作台。它会沿用地图页的当前筛选语境，帮你解释年度走势、比较双边流向，并把结果直接渲染成图表。
            </p>
          </div>
        </div>
        <Link
          href="/trade-map"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-slate-200/80 bg-white/88 text-slate-500 shadow-[0_10px_26px_rgba(15,23,42,0.06)] transition-colors hover:text-slate-900"
          aria-label="关闭助手页面"
          title="关闭助手页面"
        >
          <X className="h-5 w-5" />
        </Link>
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,rgba(186,230,253,0.42),transparent_28%),radial-gradient(circle_at_top_right,rgba(191,219,254,0.34),transparent_26%),linear-gradient(180deg,#eef5fb_0%,#f8fbff_36%,#edf5fc_100%)] px-4 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-[1680px] gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="rounded-[34px] border border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.94),rgba(248,251,255,0.84))] p-5 shadow-[0_26px_70px_rgba(15,23,42,0.08)] backdrop-blur-xl">
          <div className="flex items-center gap-3 rounded-[26px] border border-sky-100 bg-sky-50/80 px-4 py-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-[0_8px_18px_rgba(37,99,235,0.08)]">
              <ClawdAvatar size={48} compact mood="notify" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-base font-semibold text-slate-950">分析工作台</div>
              <div className="truncate text-sm text-slate-500">
                {props.selectedCountryName ? `当前聚焦: ${props.selectedCountryName}` : "全局视角"}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-5">
            <section className="rounded-[26px] border border-slate-200/80 bg-white/84 p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Compass className="h-4 w-4 text-sky-600" />
                当前筛选
              </div>
              <dl className="space-y-2 text-sm text-slate-600">
                <div className="flex items-center justify-between gap-3">
                  <dt>年份</dt>
                  <dd className="font-medium text-slate-900">{props.selectedYear}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt>指标</dt>
                  <dd className="font-medium text-slate-900">{getMetricLabel(props.selectedDataField)}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt>方向</dt>
                  <dd className="font-medium text-slate-900">{getDirectionLabel(props.tradeDirection)}</dd>
                </div>
                <div className="pt-2 text-xs leading-5 text-slate-500">
                  商品范围: {props.selectedCommodity || "全部铝相关产品"}
                </div>
              </dl>
            </section>

            <section className="rounded-[26px] border border-slate-200/80 bg-white/84 p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="h-4 w-4 text-sky-600" />
                建议深挖
              </div>
              <div className="space-y-2">
                {activeSuggestions.slice(0, 3).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPendingQuestion({ question: item, timestamp: Date.now() })}
                    className="w-full rounded-2xl bg-slate-50 px-3 py-3 text-left text-sm leading-6 text-slate-700 transition-colors hover:bg-sky-50 hover:text-sky-700"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-[26px] border border-slate-200/80 bg-white/84 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <LayoutPanelLeft className="h-4 w-4 text-sky-600" />
                  最近对话
                </div>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-sky-100 hover:text-sky-600"
                  title="新建对话"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2">
                {sessionPreview.length ? sessionPreview.map((session) => (
                  <div
                    key={session.id}
                    className={`group relative rounded-2xl transition-colors ${
                      session.id === currentSessionId
                        ? "border border-sky-200 bg-sky-50"
                        : "bg-slate-50 hover:bg-sky-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectSession(session.id)}
                      className="w-full px-3 py-3 pr-10 text-left text-sm leading-6"
                    >
                      <div className={`truncate ${session.id === currentSessionId ? "text-sky-800 font-medium" : "text-slate-700 hover:text-sky-700"}`}>
                        {session.title}
                      </div>
                      <div className={`mt-1 text-xs ${session.id === currentSessionId ? "text-sky-500" : "text-slate-400"}`}>
                        {formatSessionTime(session.updatedAt)}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSession(session.id);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-lg text-slate-300 opacity-0 transition-all hover:bg-red-100 hover:text-red-500 group-hover:opacity-100"
                      title="删除对话"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )) : (
                  <div className="rounded-2xl bg-slate-50 px-3 py-4 text-sm text-slate-500">
                    暂无历史对话。
                  </div>
                )}
              </div>
            </section>
          </div>
        </aside>

        <main className="flex min-h-0 flex-col gap-4">
          {pageLead}

          <section className="grid gap-4 xl:grid-cols-[1.15fr_1fr_1fr]">
            <div className="rounded-[30px] border border-white/70 bg-white/82 p-5 shadow-[0_24px_60px_rgba(15,23,42,0.06)] backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FileBarChart2 className="h-4 w-4 text-sky-600" />
                回答方式
              </div>
              <p className="text-sm leading-7 text-slate-600">
                先给结论，再补充口径说明。只要问题里提到柱状图、图表或趋势，页面会直接用真实数值渲染图，不靠模型自由发挥。
              </p>
            </div>
            <div className="rounded-[30px] border border-white/70 bg-white/82 p-5 shadow-[0_24px_60px_rgba(15,23,42,0.06)] backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <MessageSquareMore className="h-4 w-4 text-sky-600" />
                适合问什么
              </div>
              <p className="text-sm leading-7 text-slate-600">
                峰值年份、双边比较、历年走势、结构拆解、国家排名，这几类问题都能直接接住。
              </p>
            </div>
            <div className="rounded-[30px] border border-white/70 bg-white/82 p-5 shadow-[0_24px_60px_rgba(15,23,42,0.06)] backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Sparkles className="h-4 w-4 text-sky-600" />
                结果衔接
              </div>
              <p className="text-sm leading-7 text-slate-600">
                对话和小窗共用同一份会话历史。你从右下角放大过来，刚才的问题和图表都会接着在这里。
              </p>
            </div>
          </section>

          <div className="min-h-0 flex-1">
            <TradeMapAssistantConversation
              key={currentSessionId || contextKey}  // 🔥 用 sessionId 做 key 切换会话
              {...props}
              variant="page"
              initialMessages={sessionMessages}    // 🔥 传入当前会话消息
              activeSessionId={currentSessionId}   // 🔥 用于检测 session 变化
              onMessagesChange={handleMessagesChange}
              onSuggestionsChange={handleSuggestionsChange}
              pendingQuestion={pendingQuestion}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
