'use client';

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Expand, MessageSquarePlus, Trash2, X } from "lucide-react";
import {
  buildTradeMapAssistantHref,
  ClawdAvatar,
  TradeMapAssistantConversation,
  type ClawdMood,
  type TradeMapAssistantContext,
} from "./TradeMapAssistantConversation";
import { useTradeMapAssistantSessions } from "./useTradeMapAssistantSessions";

type TradeMapChatWidgetProps = TradeMapAssistantContext;

type PanelSize = {
  width: number;
  height: number;
};

type PanelRect = PanelSize & {
  left: number;
  top: number;
};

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

export default function TradeMapChatWidget(props: TradeMapChatWidgetProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isHoveringLauncher, setIsHoveringLauncher] = useState(false);
  const [panelRect, setPanelRect] = useState<PanelRect>(() => getDefaultPanelRect());
  const [isResizing, setIsResizing] = useState(false);
  const { currentMessages, currentSessionId, createNewSession, deleteSession, setCurrentMessages } = useTradeMapAssistantSessions();
  const resizeStateRef = useRef<{
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
    direction: string;
  } | null>(null);

  const launcherMood: ClawdMood = isHoveringLauncher ? "hover" : "notify";

  useEffect(() => {
    if (!isOpen) return;

    function handleWindowResize() {
      setPanelRect((current) => getBoundedPanelRect(current));
    }

    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [isOpen]);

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

  function openFullPage() {
    router.push(buildTradeMapAssistantHref(props));
  }

  function openWidget() {
    setPanelRect(getBoundedPanelRect(getDefaultPanelRect()));
    setIsOpen(true);
  }

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={openWidget}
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
          className={`fixed z-50 flex flex-col overflow-hidden rounded-[30px] border border-white/70 bg-[linear-gradient(180deg,rgba(251,254,255,0.98),rgba(237,247,255,0.96))] shadow-[0_28px_70px_rgba(15,23,42,0.18)] backdrop-blur-xl ${isResizing ? "select-none" : ""}`}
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
                  <ClawdAvatar size={84} mood="working" interactive centered />
                </div>
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-950">AI助手</div>
                <div className="text-xs text-slate-500">
                  {props.selectedCountryName ? `当前聚焦: ${props.selectedCountryName}` : "可结合当前页面筛选上下文回答"}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={createNewSession}
                className="rounded-full border border-sky-100 bg-white/82 p-2 text-slate-500 transition-colors hover:text-slate-900"
                aria-label="新建对话"
                title="新建对话"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => currentSessionId && deleteSession(currentSessionId)}
                className="rounded-full border border-sky-100 bg-white/82 p-2 text-slate-500 transition-colors hover:text-rose-500"
                aria-label="删除当前对话"
                title="删除当前对话"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={openFullPage}
                className="rounded-full border border-sky-100 bg-white/82 p-2 text-slate-500 transition-colors hover:text-slate-900"
                aria-label="放大到独立助手页面"
                title="放大到独立助手页面"
              >
                <Expand className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-full border border-sky-100 bg-white/82 p-2 text-slate-500 transition-colors hover:text-slate-900"
                aria-label="关闭聊天面板"
                title="关闭聊天面板"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <TradeMapAssistantConversation
            {...props}
            messages={currentMessages}
            onMessagesChange={setCurrentMessages}
            variant="floating"
          />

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
    </>
  );
}
