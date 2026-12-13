import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

export type AssistantMcpServerConfig = {
  name: string;
  url: string;
  headers: Record<string, string>;
  tools: string[];
};

export type AssistantConfiguration = {
  model: {
    apiKey: string;
    baseURL: string;
    modelName: string;
  };
  mcpServers: AssistantMcpServerConfig[];
  mcpWarning?: string;
};

async function readLocalEnv() {
  try {
    const text = await readFile(path.join(process.cwd(), ".env.local"), "utf8");
    const values: Record<string, string> = {};

    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const [key, ...parts] = trimmed.split("=");
      const value = parts.join("=").trim();
      values[key.trim()] = value.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted);
    }

    return values;
  } catch {
    return {};
  }
}

function parseMcpServerList(raw: string | undefined) {
  if (!raw?.trim()) return { servers: [] as AssistantMcpServerConfig[] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { servers: [] as AssistantMcpServerConfig[], warning: "MCP_SERVERS_JSON 不是有效的 JSON。" };
  }

  if (!Array.isArray(parsed)) {
    return { servers: [] as AssistantMcpServerConfig[], warning: "MCP_SERVERS_JSON 必须是服务器配置数组。" };
  }

  const servers: AssistantMcpServerConfig[] = [];
  const warnings: string[] = [];

  parsed.forEach((candidate, index) => {
    if (!candidate || typeof candidate !== "object") {
      warnings.push(`第 ${index + 1} 个 MCP 配置格式无效。`);
      return;
    }

    const entry = candidate as Record<string, unknown>;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const url = typeof entry.url === "string" ? entry.url.trim() : "";
    const rawTools = entry.tools ?? entry.allowedTools;
    const tools = Array.isArray(rawTools)
      ? rawTools.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
      : [];

    let validUrl = false;
    try {
      const parsedUrl = new URL(url);
      validUrl = parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:";
    } catch {
      validUrl = false;
    }

    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(name) || !validUrl || !tools.length) {
      warnings.push(`第 ${index + 1} 个 MCP 配置缺少有效名称、HTTP(S) 地址或只读工具白名单。`);
      return;
    }

    const rawHeaders = entry.headers ?? entry.authHeaders;
    const headers: Record<string, string> = {};
    if (rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)) {
      for (const [headerName, headerValue] of Object.entries(rawHeaders)) {
        if (
          /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(headerName) &&
          typeof headerValue === "string" &&
          !/[\r\n]/.test(headerValue)
        ) {
          headers[headerName] = headerValue;
        }
      }
    }

    servers.push({ name, url, headers, tools: Array.from(new Set(tools)) });
  });

  return {
    servers,
    warning: warnings.length ? warnings.join(" ") : undefined,
  };
}

export async function getAssistantConfiguration(): Promise<AssistantConfiguration> {
  const localEnv = await readLocalEnv();
  const getValue = (...keys: string[]) => {
    for (const key of keys) {
      const value = process.env[key] || localEnv[key];
      if (value?.trim()) return value.trim();
    }
    return undefined;
  };

  const apiKey = getValue("OPENAI_API_KEY", "DEEPSEEK_API_KEY", "DASHSCOPE_API_KEY");
  if (!apiKey) {
    throw new Error("缺少模型 API Key，请配置 OPENAI_API_KEY 或 DEEPSEEK_API_KEY。");
  }

  const baseURL = getValue("OPENAI_BASE_URL", "DEEPSEEK_BASE_URL", "DASHSCOPE_BASE_URL") || "https://api.deepseek.com";
  const modelName = getValue("OPENAI_MODEL", "DEEPSEEK_MODEL", "DASHSCOPE_MODEL") || "deepseek-v4-flash";
  const mcpConfig = parseMcpServerList(getValue("MCP_SERVERS_JSON"));

  return {
    model: { apiKey, baseURL, modelName },
    mcpServers: mcpConfig.servers,
    mcpWarning: mcpConfig.warning,
  };
}
