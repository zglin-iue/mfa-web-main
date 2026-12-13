import { NextResponse } from "next/server";
import { getAssistantConfiguration } from "@/lib/assistant/config";
import { assistantBuiltInToolCatalog } from "@/lib/assistant/tools";
import { listAssistantSkills } from "@/lib/assistant/skills";

export const runtime = "nodejs";

export async function GET() {
  try {
    const [configuration, skills] = await Promise.all([
      getAssistantConfiguration(),
      listAssistantSkills(),
    ]);

    return NextResponse.json({
      builtInTools: assistantBuiltInToolCatalog,
      skills,
      mcpServers: configuration.mcpServers.map((server) => ({
        name: server.name,
        tools: server.tools,
      })),
      warning: configuration.mcpWarning,
    });
  } catch {
    return NextResponse.json({
      builtInTools: assistantBuiltInToolCatalog,
      skills: await listAssistantSkills(),
      mcpServers: [],
      warning: "智能体尚未配置模型 API Key。",
    });
  }
}
