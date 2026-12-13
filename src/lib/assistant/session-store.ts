import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const STORE_DIR = path.join(process.cwd(), "data");
const STORE_PATH = path.join(STORE_DIR, "assistant-sessions.json");
const MAX_SESSIONS = 20;
const MAX_MESSAGES_PER_SESSION = 200;
const MAX_SERIALIZED_LENGTH = 8_000_000;

export type PersistedAssistantSession = {
  id: string;
  title: string;
  messages: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
};

export type PersistedAssistantSessionStore = {
  currentSessionId: string | null;
  sessions: PersistedAssistantSession[];
};

const EMPTY_STORE: PersistedAssistantSessionStore = {
  currentSessionId: null,
  sessions: [],
};

const MESSAGE_KEYS = [
  "id",
  "role",
  "content",
  "thinking",
  "evidence",
  "chart",
  "artifacts",
  "tools",
  "plotPending",
  "error",
] as const;

function normalizeMessage(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (input.role !== "user" && input.role !== "assistant") return null;
  if (typeof input.content !== "string") return null;

  const message: Record<string, unknown> = { role: input.role, content: input.content };
  for (const key of MESSAGE_KEYS) {
    if (key === "role" || key === "content" || input[key] === undefined) continue;
    message[key] = input[key];
  }
  if (message.id !== undefined && typeof message.id !== "string") delete message.id;
  return message;
}

function normalizeSession(value: unknown): PersistedAssistantSession | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) return null;

  const now = new Date().toISOString();
  const messages = Array.isArray(input.messages)
    ? input.messages.map(normalizeMessage).filter((item): item is Record<string, unknown> => item !== null).slice(-MAX_MESSAGES_PER_SESSION)
    : [];

  return {
    id,
    title: typeof input.title === "string" ? input.title.slice(0, 200) : "新对话",
    messages,
    createdAt: typeof input.createdAt === "string" ? input.createdAt : now,
    updatedAt: typeof input.updatedAt === "string" ? input.updatedAt : now,
  };
}

export function normalizeAssistantSessionStore(value: unknown): PersistedAssistantSessionStore {
  if (!value || typeof value !== "object" || Array.isArray(value)) return EMPTY_STORE;
  const input = value as Record<string, unknown>;
  const sessions = Array.isArray(input.sessions)
    ? input.sessions
        .map(normalizeSession)
        .filter((item): item is PersistedAssistantSession => item !== null)
        .slice(0, MAX_SESSIONS)
    : [];

  const requestedCurrentId = typeof input.currentSessionId === "string" ? input.currentSessionId : null;
  const currentSessionId = requestedCurrentId && sessions.some((session) => session.id === requestedCurrentId)
    ? requestedCurrentId
    : sessions[0]?.id ?? null;

  return { currentSessionId, sessions };
}

export async function readAssistantSessionStore(): Promise<PersistedAssistantSessionStore> {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    return normalizeAssistantSessionStore(JSON.parse(raw) as unknown);
  } catch {
    return EMPTY_STORE;
  }
}

export async function writeAssistantSessionStore(value: unknown): Promise<PersistedAssistantSessionStore> {
  const store = normalizeAssistantSessionStore(value);
  const serialized = JSON.stringify(store, null, 2);
  if (serialized.length > MAX_SERIALIZED_LENGTH) {
    throw new Error("会话记录过大，无法保存。");
  }

  await mkdir(STORE_DIR, { recursive: true });
  const temporaryPath = `${STORE_PATH}.${process.pid}.tmp`;
  await writeFile(temporaryPath, serialized, "utf8");
  await rename(temporaryPath, STORE_PATH);
  return store;
}
