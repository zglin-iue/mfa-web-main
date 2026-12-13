# Trade Map Assistant: Agents SDK、MCP 与 Skills

智能体运行在 Next.js Node.js 服务端，使用 `@openai/agents`。模型请求通过 Agents SDK 的 `OpenAIProvider` 发送到 Chat Completions 兼容端点，默认保留 DeepSeek 配置。运行环境需要 Node.js 22 或更高版本。

## 模型配置

在部署环境或本地 `.env.local` 中设置：

```dotenv
OPENAI_API_KEY=your_deepseek_api_key
OPENAI_MODEL=deepseek-v4-flash
OPENAI_BASE_URL=https://api.deepseek.com
```

也兼容 `DEEPSEEK_*` 和 `DASHSCOPE_*` 变量。服务端显式启用 Chat Completions 模式；模型端点必须支持 function/tool calling。不要把 API Key 放到 `NEXT_PUBLIC_*` 变量中。

## 配置远程 MCP

MCP 使用远程 Streamable HTTP。通过服务端环境变量 `MCP_SERVERS_JSON` 配置服务器名称、URL、请求 Header 和允许使用的只读工具：

```dotenv
MCP_SERVERS_JSON=[{"name":"research","url":"https://mcp.example.com/mcp","headers":{"Authorization":"Bearer replace-me"},"tools":["search","lookup"]}]
```

字段说明：

- `name`：页面展示的服务名称，只允许字母、数字、点、下划线和连字符。
- `url`：MCP Streamable HTTP 端点，必须是 HTTP 或 HTTPS 地址。
- `headers`：可选的请求 Header，用于授权或服务端要求的其他信息。也接受 `authHeaders`。
- `tools`：必填工具名白名单；只加入已确认只读的工具。也接受 `allowedTools`。

可以配置多个服务器。无法连接的 MCP 会被跳过，内置工具仍可使用。服务器 URL 和 Header 保留在服务端；能力列表只显示服务名称和白名单工具名。配置端点前，请确认它可信且只开放预期的只读操作。

## 添加 Skill

每个 Skill 放在 `skills/<skill-name>/SKILL.md`。目录名使用小写字母、数字、点、下划线或连字符。建议在 Markdown 开头提供 `name` 和 `description`：

```markdown
---
name: my-analysis
description: 按指定口径完成一类分析任务。
---

# 分析流程

说明何时使用此 Skill、需要调用哪些工具，以及如何组织结果。
```

Agent 通过 `list_skills` 发现技能，再用 `load_skill` 读取指定的 Markdown 内容。运行时只读取 `SKILL.md`，不会执行 Skill 目录中的脚本。能力清单会显示应用内可用的 Skills。

## 内置工具

- `query_trade_map_data`：调用现有贸易数据分析器，提供结构化证据和确定性兜底答案。
- `create_python_plot`：使用明确的类别和数值渲染 PNG，不接受缺少数据的猜测性图表。
- `list_skills` / `load_skill`：发现并读取应用 Skill。

需要扩展工具时，在 `src/lib/assistant/tools.ts` 注册 Agents SDK function tool；需要连接远程服务时，在 MCP 白名单中加入已确认只读的工具。
