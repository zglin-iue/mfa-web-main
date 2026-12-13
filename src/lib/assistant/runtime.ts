import "server-only";

import {
  Agent,
  MCPServerStreamableHttp,
  OpenAIProvider,
  Runner,
  createMCPToolStaticFilter,
} from "@openai/agents";
import type { MCPServer } from "@openai/agents";
import { getAssistantConfiguration } from "./config";
import { createAssistantTools, type AssistantToolCallbacks } from "./tools";

export type AssistantRuntimeOptions = {
  instructions: string;
  toolCallbacks?: AssistantToolCallbacks;
};

export async function createAssistantRuntime(options: AssistantRuntimeOptions) {
  const configuration = await getAssistantConfiguration();
  const provider = new OpenAIProvider({
    apiKey: configuration.model.apiKey,
    baseURL: configuration.model.baseURL,
    useResponses: false,
  });
  const runner = new Runner({
    modelProvider: provider,
    model: configuration.model.modelName,
    tracingDisabled: true,
  });
  const mcpServers: MCPServer[] = [];
  const unavailableMcpServers: string[] = [];

  for (const serverConfig of configuration.mcpServers) {
    const server = new MCPServerStreamableHttp({
      url: serverConfig.url,
      name: serverConfig.name,
      requestInit: { headers: serverConfig.headers },
      toolFilter: createMCPToolStaticFilter({ allowed: serverConfig.tools }),
      timeout: 10_000,
    });

    try {
      await server.connect();
      mcpServers.push(server);
    } catch {
      unavailableMcpServers.push(serverConfig.name);
      try {
        await server.close();
      } catch {
        // A failed connection may not have a session to close.
      }
      console.warn(`[assistant] MCP server unavailable: ${serverConfig.name}`);
    }
  }

  const agent = new Agent({
    name: "Trade Map Assistant",
    instructions: options.instructions,
    model: configuration.model.modelName,
    modelSettings: { temperature: 0.2 },
    tools: createAssistantTools(options.toolCallbacks),
    mcpServers,
    mcpConfig: { includeServerInToolNames: true },
  });

  return {
    agent,
    runner,
    mcpWarning: [configuration.mcpWarning, unavailableMcpServers.length
      ? `MCP 服务暂不可用：${unavailableMcpServers.join("、")}`
      : undefined].filter(Boolean).join(" ") || undefined,
    async close() {
      await Promise.allSettled([
        ...mcpServers.map((server) => server.close()),
        provider.close(),
      ]);
    },
  };
}
