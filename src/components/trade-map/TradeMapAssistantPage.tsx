"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  ClawdAvatar,
  TradeMapAssistantConversation,
  type ChatMessage,
  type TradeMapAssistantContext,
} from "./TradeMapAssistantConversation";
import {
  useTradeMapAssistantSessions,
  formatSessionTime,
} from "./useTradeMapAssistantSessions";

type TradeMapAssistantPageProps = TradeMapAssistantContext;

export default function TradeMapAssistantPage(props: TradeMapAssistantPageProps) {
  const [pendingQuestion, setPendingQuestion] = useState<{ question: string; timestamp: number } | null>(null);

  const {
    currentMessages: sessionMessages,
    currentSessionId,
    sessions,
    createNewSession,
    selectSession,
    deleteSession,
    setCurrentMessages,
  } = useTradeMapAssistantSessions();

  const handleMessagesChange = useCallback(
    (messages: ChatMessage[]) => {
      setCurrentMessages(messages);
    },
    [setCurrentMessages],
  );

  const sessionPreview = useMemo(
    () => sessions.filter((s) => s.messages.length > 0).slice(0, 20),
    [sessions],
  );

  const handleNewChat = () => {
    createNewSession();
    setPendingQuestion(null);
  };

  return (
    <div className="flex h-screen bg-[radial-gradient(ellipse_at_top,rgba(186,230,253,0.3),transparent_50%),linear-gradient(180deg,#f0f6fe_0%,#f8fbff_40%,#edf4fc_100%)]">
      {/* Left sidebar - Claude 风格 */}
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-white/50 bg-white/60 backdrop-blur-xl">
        {/* Header with avatar */}
        <div className="flex items-center gap-3 border-b border-slate-200/50 px-4 py-4">
          <div className="flex h-10 w-10 items-center justify-center">
            <ClawdAvatar size={40} mood="happy" centered />
          </div>
          <span className="text-base font-semibold text-slate-900">最近对话</span>
        </div>

        {/* New chat button */}
        <div className="px-4 pt-3 pb-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-sky-50 hover:border-sky-200 hover:text-sky-700"
          >
            <Plus className="h-4 w-4" />
            新对话
          </button>
        </div>

        {/* Recent conversations */}
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <div className="space-y-1">
            {sessionPreview.length ? sessionPreview.map((session) => (
              <div
                key={session.id}
                className={`group relative rounded-xl transition-colors ${
                  session.id === currentSessionId
                    ? "bg-sky-100/70"
                    : "hover:bg-slate-100/60"
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectSession(session.id)}
                  className="w-full px-3 py-2.5 pr-8 text-left"
                >
                  <div className={`truncate text-sm leading-5 ${
                    session.id === currentSessionId
                      ? "font-medium text-sky-800"
                      : "text-slate-700"
                  }`}>
                    {session.title}
                  </div>
                  <div className={`mt-0.5 text-xs ${
                    session.id === currentSessionId ? "text-sky-500" : "text-slate-400"
                  }`}>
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
              <div className="px-3 py-8 text-center text-sm text-slate-400">
                暂无历史对话
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main chat area */}
      <main className="flex h-full flex-1 flex-col min-w-0">
        <TradeMapAssistantConversation
          key={currentSessionId || "full-aluminum-dataset"}
          {...props}
          variant="page"
          initialMessages={sessionMessages}
          activeSessionId={currentSessionId}
          onMessagesChange={handleMessagesChange}
          pendingQuestion={pendingQuestion}
          simpleEmptyState
        />
      </main>
    </div>
  );
}