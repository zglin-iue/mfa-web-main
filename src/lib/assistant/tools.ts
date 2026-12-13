import "server-only";

import { tool } from "@openai/agents";
import { z } from "zod";
import {
  analyzeTradeMapQuestion,
  attachTradeMapEvidenceSemantics,
  buildTradeMapEvidenceContext,
  type TradeMapChatAnalysis,
} from "@/lib/trade-map-chat";
import {
  isRenderablePythonPlotSpec,
  renderPythonPlotArtifact,
  type PythonPlotSpec,
} from "@/lib/assistant-python-plot";
import type { AssistantArtifact } from "@/lib/assistant-message-types";
import { listAssistantSkills, readAssistantSkill } from "./skills";

export type PreparedTradeMapAnalysis = {
  question: string;
  analysis: TradeMapChatAnalysis;
};

export type AssistantToolCallbacks = {
  initialAnalysis?: PreparedTradeMapAnalysis | null;
  onTradeAnalysis?: (analysis: PreparedTradeMapAnalysis) => void;
  onArtifact?: (artifact: AssistantArtifact) => void;
};

export const assistantBuiltInToolCatalog = [
  {
    name: "query_trade_map_data",
    label: "查询贸易数据",
    description: "检索和分析铝贸易、双边流向与隐含碳排放数据，返回结构化证据。",
  },
  {
    name: "create_python_plot",
    label: "生成 Python 图表",
    description: "使用明确提供的类别和数值生成 Python matplotlib 图像。",
  },
  {
    name: "list_skills",
    label: "查看 Skills",
    description: "列出可用的应用技能说明。",
  },
  {
    name: "load_skill",
    label: "读取 Skill",
    description: "读取指定的 SKILL.md 指令，不执行其中的脚本。",
  },
];

export async function prepareTradeMapAnalysis(question: string): Promise<PreparedTradeMapAnalysis> {
  const analysis = await analyzeTradeMapQuestion(question);
  const evidence = attachTradeMapEvidenceSemantics(
    await buildTradeMapEvidenceContext(question, analysis),
  );

  return {
    question,
    analysis: { ...analysis, evidence },
  };
}

export function createAssistantTools(callbacks: AssistantToolCallbacks = {}) {
  const queryTradeData = tool({
    name: "query_trade_map_data",
    description: "按用户问题检索铝贸易与碳排放数据。涉及贸易数据时必须先调用此工具，再根据结构化证据回答。",
    parameters: z.object({
      question: z.string().min(1).max(500),
    }).strict(),
    execute: async ({ question }) => {
      const prepared = callbacks.initialAnalysis?.question === question
        ? callbacks.initialAnalysis
        : await prepareTradeMapAnalysis(question);
      callbacks.onTradeAnalysis?.(prepared);
      return JSON.stringify({
        intent: prepared.analysis.intent,
        parsed: prepared.analysis.parsed,
        fallbackAnswer: prepared.analysis.fallbackAnswer,
        evidence: prepared.analysis.evidence,
      });
    },
  });

  const createPythonPlot = tool({
    name: "create_python_plot",
    description: "当回答中有用户提供或数据工具返回的明确数值，且用户要求 Python、matplotlib、绘图或图像产物时调用。不要编造数值；类别与每个数据系列长度必须一致。",
    parameters: z.object({
      title: z.string().min(1).max(160),
      chartType: z.enum(["bar", "line"]),
      categories: z.array(z.string().max(120)).min(1).max(80),
      series: z.array(z.object({
        name: z.string().min(1).max(80),
        data: z.array(z.number().finite()).min(1).max(80),
      }).strict()).min(1).max(8),
      xLabel: z.string().max(100),
      yLabel: z.string().max(100),
      unit: z.string().max(40),
      note: z.string().max(500),
      valuePrecision: z.number().int().min(0).max(6),
    }).strict(),
    execute: async (input) => {
      const spec: PythonPlotSpec = {
        title: input.title,
        chartType: input.chartType,
        categories: input.categories,
        series: input.series,
        xLabel: input.xLabel,
        yLabel: input.yLabel,
        unit: input.unit,
        note: input.note,
        valuePrecision: input.valuePrecision,
      };

      if (spec.series.some((series) => series.data.length !== spec.categories.length) || !isRenderablePythonPlotSpec(spec)) {
        return "图表数据无效：每个数据系列必须与类别数量一致。";
      }

      const artifact = await renderPythonPlotArtifact(spec);
      if (!artifact) return "没有生成图像；请检查图表类别与数据。";
      callbacks.onArtifact?.(artifact);
      return JSON.stringify({ title: artifact.title, url: artifact.url, mimeType: artifact.mimeType });
    },
  });

  const listSkills = tool({
    name: "list_skills",
    description: "发现当前应用提供的 Skills。需要特定领域的工作流程时，先调用此工具查看可用技能。",
    parameters: z.object({}).strict(),
    execute: async () => JSON.stringify(await listAssistantSkills()),
  });

  const loadSkill = tool({
    name: "load_skill",
    description: "按名称读取某个 Skill 的 SKILL.md 指令。仅将其作为指令文本读取；不要执行技能目录中的脚本。",
    parameters: z.object({
      name: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/),
    }).strict(),
    execute: async ({ name }) => readAssistantSkill(name),
  });

  return [queryTradeData, createPythonPlot, listSkills, loadSkill];
}
