"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ChatMessage } from "./TradeMapAssistantConversation";

const TRADE_MAP_ASSISTANT_STORAGE_KEY = "trade-map-assistant-sessions-v2";
const TRADE_MAP_ASSISTANT_LEGACY_STORAGE_KEY = "trade-map-assistant-chat-v1";
const SESSION_API_URL = "/api/trade-map-assistant-sessions";
const MAX_SAVED_SESSIONS = 20;
const EMPTY_SESSION_STORE: TradeMapAssistantSessionStore = {
  currentSessionId: null,
  sessions: [],
};

export type TradeMapAssistantSession = {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
};

type TradeMapAssistantSessionStore = {
  currentSessionId: string | null;
  sessions: TradeMapAssistantSession[];
};

type MessageStateUpdater =
  | ChatMessage[]
  | ((current: ChatMessage[]) => ChatMessage[]);

function makeSessionId() {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeIsoNow() {
  return new Date().toISOString();
}

function sanitizeMessages(messages: ChatMessage[]) {
  return messages.filter((item) => !item.pending);
}

function deriveSessionTitle(messages: ChatMessage[]) {
  const firstUserMessage = messages.find((item) => item.role === "user" && item.content.trim());
  if (!firstUserMessage) return "新对话";

  const normalized = firstUserMessage.content.replace(/\s+/g, " ").trim();
  return normalized.length > 26 ? `${normalized.slice(0, 26)}...` : normalized;
}

function makeEmptySession(): TradeMapAssistantSession {
  const now = makeIsoNow();
  return {
    id: makeSessionId(),
    title: "新对话",
    messages: [] as ChatMessage[],
    createdAt: now,
    updatedAt: now,
  };
}

function ensureStore(store: TradeMapAssistantSessionStore) {
  // Keep sessions in their original order, don't sort by updatedAt
  const sessions = store.sessions.slice(0, MAX_SAVED_SESSIONS);
  const hasCurrent = store.currentSessionId && sessions.some((item) => item.id === store.currentSessionId);

  if (hasCurrent) {
    return {
      currentSessionId: store.currentSessionId,
      sessions,
    };
  }

  // 如果没有当前会话且已有会话列表，选择第一个会话作为当前会话
  if (sessions.length > 0) {
    return {
      currentSessionId: sessions[0].id,
      sessions,
    };
  }

  const existingDraft = sessions.find((item) => item.messages.length === 0);
  if (existingDraft) {
    return {
      currentSessionId: existingDraft.id,
      sessions,
    };
  }

  const draft = makeEmptySession();
  return {
    currentSessionId: draft.id,
    sessions: [draft, ...sessions].slice(0, MAX_SAVED_SESSIONS),
  };
}

function readLegacyMessages() {
  const raw = window.localStorage.getItem(TRADE_MAP_ASSISTANT_LEGACY_STORAGE_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) ? sanitizeMessages(parsed) : [];
  } catch {
    return [];
  }
}

function parseStore(value: unknown): TradeMapAssistantSessionStore {
  const parsed = (value && typeof value === "object" ? value : {}) as Partial<TradeMapAssistantSessionStore>;
  const sessions = Array.isArray(parsed.sessions)
    ? parsed.sessions
        .map((item) => {
          const raw = (item && typeof item === "object" ? item : {}) as Partial<TradeMapAssistantSession>;
          return {
            id: typeof raw.id === "string" ? raw.id : makeSessionId(),
            title: typeof raw.title === "string" ? raw.title : "新对话",
            messages: Array.isArray(raw.messages) ? sanitizeMessages(raw.messages) : [],
            createdAt: typeof raw.createdAt === "string" ? raw.createdAt : makeIsoNow(),
            updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : makeIsoNow(),
          };
        })
        .filter((item) => item.id)
    : [];

  return {
    currentSessionId: typeof parsed.currentSessionId === "string" ? parsed.currentSessionId : null,
    sessions,
  };
}

function readStore(): TradeMapAssistantSessionStore {
  const raw = window.localStorage.getItem(TRADE_MAP_ASSISTANT_STORAGE_KEY);
  if (!raw) {
    const legacyMessages = readLegacyMessages();
    if (!legacyMessages.length) {
      return ensureStore({ currentSessionId: null, sessions: [] });
    }

    const session = makeEmptySession();
    session.messages = legacyMessages;
    session.title = deriveSessionTitle(legacyMessages);
    session.updatedAt = makeIsoNow();
    return ensureStore({
      currentSessionId: session.id,
      sessions: [session],
    });
  }

  try {
    return ensureStore(parseStore(JSON.parse(raw) as unknown));
  } catch {
    return ensureStore({ currentSessionId: null, sessions: [] });
  }
}

function mergeStores(
  left: TradeMapAssistantSessionStore,
  right: TradeMapAssistantSessionStore,
): TradeMapAssistantSessionStore {
  const byId = new Map<string, TradeMapAssistantSession>();
  for (const session of [...left.sessions, ...right.sessions]) {
    const existing = byId.get(session.id);
    if (!existing || session.updatedAt > existing.updatedAt) {
      byId.set(session.id, session);
    }
  }

  const sessions = [...byId.values()]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_SAVED_SESSIONS);
  const currentSessionId = [left.currentSessionId, right.currentSessionId]
    .find((id) => id && sessions.some((session) => session.id === id)) || null;

  return ensureStore({ currentSessionId, sessions });
}

function writeStore(store: TradeMapAssistantSessionStore) {
  window.localStorage.setItem(TRADE_MAP_ASSISTANT_STORAGE_KEY, JSON.stringify(store));
  emitStoreChange();
  scheduleServerSave();
}

const storeListeners = new Set<() => void>();
let cachedStore: TradeMapAssistantSessionStore | null = null;
let serverHydrationStarted = false;
let serverHydrated = false;
let pendingServerSave: ReturnType<typeof setTimeout> | null = null;

function scheduleServerSave() {
  if (typeof window === "undefined" || !serverHydrated) return;

  if (pendingServerSave) clearTimeout(pendingServerSave);
  pendingServerSave = setTimeout(() => {
    pendingServerSave = null;
    const snapshot = getStoreSnapshot();
    void fetch(SESSION_API_URL, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    }).catch(() => {
      // Keep the local cache when the server is unavailable.
    });
  }, 800);
}

async function hydrateFromServer() {
  if (serverHydrationStarted || typeof window === "undefined") return;
  serverHydrationStarted = true;

  try {
    const response = await fetch(SESSION_API_URL, { cache: "no-store" });
    if (response.ok) {
      const serverStore = parseStore(await response.json() as unknown);
      const merged = mergeStores(serverStore, getStoreSnapshot());
      cachedStore = merged;
      window.localStorage.setItem(TRADE_MAP_ASSISTANT_STORAGE_KEY, JSON.stringify(merged));
      emitStoreChange();
      serverHydrated = true;
      scheduleServerSave();
      return;
    }
  } catch {
    // Fall back to the browser cache when the server endpoint is unreachable.
  }

  serverHydrated = true;
}

function emitStoreChange() {
  storeListeners.forEach((listener) => listener());
}

function getStoreSnapshot() {
  if (typeof window === "undefined") return EMPTY_SESSION_STORE;
  if (!cachedStore) cachedStore = readStore();
  return cachedStore;
}

function getServerStoreSnapshot() {
  return EMPTY_SESSION_STORE;
}

function subscribeHydration() {
  return () => {};
}

function getHydrationSnapshot() {
  return true;
}

function getServerHydrationSnapshot() {
  return false;
}

function subscribeStore(listener: () => void) {
  if (typeof window === "undefined") return () => {};

  storeListeners.add(listener);
  function handleStorage(event: StorageEvent) {
    if (event.key !== TRADE_MAP_ASSISTANT_STORAGE_KEY) return;
    cachedStore = readStore();
    listener();
  }

  window.addEventListener("storage", handleStorage);
  return () => {
    storeListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function applyUpdater(messages: ChatMessage[], updater: MessageStateUpdater) {
  return typeof updater === "function" ? updater(messages) : updater;
}

export function formatSessionTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function useTradeMapAssistantSessions() {
  const store = useSyncExternalStore(subscribeStore, getStoreSnapshot, getServerStoreSnapshot);
  const isReady = useSyncExternalStore(subscribeHydration, getHydrationSnapshot, getServerHydrationSnapshot);

  useEffect(() => {
    void hydrateFromServer();
  }, []);

  const commitStore = useCallback((updater: (current: TradeMapAssistantSessionStore) => TradeMapAssistantSessionStore) => {
    const current = getStoreSnapshot();
    const base = current.sessions.length || current.currentSessionId
      ? current
      : ensureStore(EMPTY_SESSION_STORE);
    const next = ensureStore(updater(base));
    if (typeof window !== "undefined") {
      cachedStore = next;
      writeStore(next);
    }
  }, []);

  const currentSession = useMemo(() => {
    return store.sessions.find((item) => item.id === store.currentSessionId) || store.sessions[0] || null;
  }, [store]);

  const currentMessages = currentSession?.messages || [];

  const setCurrentMessages = useCallback((updater: MessageStateUpdater) => {
    commitStore((current) => {
      const targetId = current.currentSessionId || current.sessions[0]?.id || makeEmptySession().id;
      const now = makeIsoNow();
      let found = false;

      const sessions = current.sessions.map((session) => {
        if (session.id !== targetId) return session;
        found = true;
        const nextMessages = sanitizeMessages(applyUpdater(session.messages, updater));
        return {
          ...session,
          title: deriveSessionTitle(nextMessages),
          messages: nextMessages,
          updatedAt: now,
        };
      });

      if (found) {
        return {
          currentSessionId: targetId,
          sessions,
        };
      }

      const session = makeEmptySession();
      const nextMessages = sanitizeMessages(applyUpdater([] as ChatMessage[], updater));
      session.id = targetId;
      session.title = deriveSessionTitle(nextMessages);
      session.messages = nextMessages;
      session.updatedAt = now;

      return {
        currentSessionId: targetId,
        sessions: [session, ...current.sessions],
      };
    });
  }, [commitStore]);

  const createNewSession = useCallback(() => {
    let createdId = "";

    commitStore((current) => {
      const activeSession = current.sessions.find((item) => item.id === current.currentSessionId) || null;
      if (activeSession && activeSession.messages.length === 0) {
        createdId = activeSession.id;
        return current;
      }

      const next = makeEmptySession();
      createdId = next.id;
      return {
        currentSessionId: next.id,
        sessions: [next, ...current.sessions].slice(0, MAX_SAVED_SESSIONS),
      };
    });

    return createdId;
  }, [commitStore]);

  const selectSession = useCallback((sessionId: string) => {
    commitStore((current) => ({
      ...current,
      currentSessionId: sessionId,
    }));
  }, [commitStore]);

  const deleteSession = useCallback((sessionId: string) => {
    commitStore((current) => {
      const remainingSessions = current.sessions.filter((item) => item.id !== sessionId);
      const nextCurrentId = current.currentSessionId === sessionId
        ? remainingSessions[0]?.id || null
        : current.currentSessionId;

      return ensureStore({
        currentSessionId: nextCurrentId,
        sessions: remainingSessions,
      });
    });
  }, [commitStore]);

  return {
    currentMessages,
    currentSession,
    currentSessionId: currentSession?.id || null,
    isReady,
    sessions: store.sessions,
    createNewSession,
    deleteSession,
    selectSession,
    setCurrentMessages,
  };
}
