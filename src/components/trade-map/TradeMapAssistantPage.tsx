"use client";

import { useCallback, useMemo, useState } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import {
  TradeMapAssistantConversation,
  type ChatMessage,
  type TradeMapAssistantContext,
} from "./TradeMapAssistantConversation";
import {
  useTradeMapAssistantSessions,
} from "./useTradeMapAssistantSessions";
import TradeMapAssistantCapabilities from "./TradeMapAssistantCapabilities";

type TradeMapAssistantPageProps = TradeMapAssistantContext;

export default function TradeMapAssistantPage(props: TradeMapAssistantPageProps) {
  const [pendingQuestion, setPendingQuestion] = useState<{ question: string; timestamp: number } | null>(null);

  const {
    currentMessages: sessionMessages,
    currentSessionId,
    isReady,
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
    <div className="flex flex-1 min-h-0 overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(186,230,253,0.3),transparent_50%),linear-gradient(180deg,#f0f6fe_0%,#f8fbff_40%,#edf4fc_100%)]">
      {/* Left sidebar - ChatGPT style */}
      <aside className="flex min-h-0 w-[280px] shrink-0 flex-col border-r border-slate-200/30 bg-slate-50">
        {/* New chat button - positioned at top */}
        <div className="px-3 pt-3 pb-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200/50 bg-white/90 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300"
          >
            <MessageSquarePlus className="h-4 w-4" />
            新建对话
          </button>
        </div>

        {/* Recents title */}
        <div className="px-4 py-2">
          <h2 className="text-xs font-semibold uppercase text-slate-500">Recents</h2>
        </div>

        {/* Recent conversations - ChatGPT style */}
        <div className="flex-1 overflow-y-auto">
          <div className="space-y-0.5">
            {sessionPreview.length ? sessionPreview.map((session) => (
              <div
                key={session.id}
                className={`group relative transition-colors ${
                  session.id === currentSessionId
                    ? "bg-slate-200 rounded-lg mx-1"
                    : "hover:bg-slate-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectSession(session.id)}
                  className={`w-full px-4 py-3 text-left ${
                    session.id === currentSessionId
                      ? "text-slate-900"
                      : "text-slate-700"
                  }`}
                >
                  <div className="truncate text-sm leading-5">
                    {session.title}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteSession(session.id);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md opacity-0 transition-all hover:bg-red-100 hover:text-red-500 group-hover:opacity-100"
                  title="删除对话"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )) : (
              <div className="px-4 py-8 text-center text-sm text-slate-400">
                暂无历史对话
              </div>
            )}
          </div>
        </div>
        <TradeMapAssistantCapabilities />
      </aside>

      {/* Main chat area */}
      <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <TradeMapAssistantConversation
          key={isReady ? (currentSessionId || "full-aluminum-dataset") : "trade-map-assistant-loading"}
          {...props}
          variant="page"
          initialMessages={isReady ? sessionMessages : []}
          activeSessionId={isReady ? currentSessionId : null}
          onMessagesChange={isReady ? handleMessagesChange : undefined}
          pendingQuestion={pendingQuestion}
          simpleEmptyState
        />
      </main>
    </div>
  );
}
