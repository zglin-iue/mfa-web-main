"use client";

import { useEffect, useState } from "react";
import { BookOpen, LoaderCircle, PlugZap, Wrench } from "lucide-react";

type AssistantCapabilities = {
  builtInTools: Array<{ name: string; label: string; description: string }>;
  skills: Array<{ name: string; description: string }>;
  mcpServers: Array<{ name: string; tools: string[] }>;
  warning?: string;
};

export default function TradeMapAssistantCapabilities() {
  const [capabilities, setCapabilities] = useState<AssistantCapabilities | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/trade-map-assistant-capabilities", { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<AssistantCapabilities> : null)
      .then((result) => {
        if (result) setCapabilities(result);
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  return (
    <section className="flex max-h-[40vh] min-h-[190px] shrink-0 flex-col border-t border-slate-200/70 bg-white/65">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">能力</h2>
        {!capabilities ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-slate-400" /> : null}
      </div>

      <div className="min-h-0 space-y-4 overflow-y-auto px-4 pb-4 text-xs">
        {capabilities?.warning ? (
          <p className="rounded-lg bg-amber-50 px-2.5 py-2 leading-5 text-amber-800">
            {capabilities.warning}
          </p>
        ) : null}

        <div>
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700">
            <Wrench className="h-3.5 w-3.5 text-sky-600" />
            内置工具
          </div>
          <div className="space-y-2">
            {(capabilities?.builtInTools || []).map((tool) => (
              <div key={tool.name}>
                <div className="font-medium text-slate-700">{tool.label}</div>
                <div className="mt-0.5 leading-5 text-slate-500">{tool.description}</div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700">
            <BookOpen className="h-3.5 w-3.5 text-violet-600" />
            Skills
          </div>
          {capabilities?.skills.length ? (
            <ul className="space-y-2">
              {capabilities.skills.map((skill) => (
                <li key={skill.name}>
                  <div className="font-medium text-slate-700">{skill.name}</div>
                  {skill.description ? <div className="mt-0.5 leading-5 text-slate-500">{skill.description}</div> : null}
                </li>
              ))}
            </ul>
          ) : capabilities ? (
            <p className="text-slate-400">暂无 Skill</p>
          ) : null}
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-700">
            <PlugZap className="h-3.5 w-3.5 text-emerald-600" />
            远程 MCP
          </div>
          {capabilities?.mcpServers.length ? (
            <ul className="space-y-2">
              {capabilities.mcpServers.map((server) => (
                <li key={server.name}>
                  <div className="font-medium text-slate-700">{server.name}</div>
                  <div className="mt-0.5 break-words leading-5 text-slate-500">
                    白名单：{server.tools.join("、")}
                  </div>
                </li>
              ))}
            </ul>
          ) : capabilities ? (
            <p className="text-slate-400">未配置 MCP 服务</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
