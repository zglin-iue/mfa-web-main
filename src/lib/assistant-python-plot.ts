import "server-only";

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AssistantArtifact } from "@/lib/assistant-message-types";

export type PythonPlotSeries = {
  name: string;
  data: number[];
  color?: string;
};

export type PythonPlotSpec = {
  title: string;
  chartType: "bar" | "line";
  categories: string[];
  series: PythonPlotSeries[];
  xLabel?: string;
  yLabel?: string;
  unit?: string;
  note?: string;
  valuePrecision?: number;
  width?: number;
  height?: number;
};

const PYTHON_PLOT_KEYWORD = /(python|matplotlib|seaborn|用\s*python|python绘图|python 作图|绘图|画图|作图|出图|生成一张图|做个可视化|做一个可视化)/i;

export function shouldGeneratePythonPlot(question: string) {
  return PYTHON_PLOT_KEYWORD.test(question);
}

export function isRenderablePythonPlotSpec(input: unknown): input is PythonPlotSpec {
  if (!input || typeof input !== "object") return false;

  const spec = input as Partial<PythonPlotSpec>;
  if (spec.chartType !== "bar" && spec.chartType !== "line") return false;
  if (!Array.isArray(spec.categories) || spec.categories.length === 0) return false;
  if (!Array.isArray(spec.series) || spec.series.length === 0) return false;

  return spec.series.every((series) => (
    series &&
    typeof series === "object" &&
    typeof series.name === "string" &&
    Array.isArray(series.data) &&
    series.data.length === spec.categories!.length &&
    series.data.every((value) => typeof value === "number" && Number.isFinite(value))
  ));
}

export function buildPythonPlotSpecFromChart(chart: {
  title: string;
  type: "bar" | "line";
  categories: string[];
  unit: string;
  series: Array<{ name: string; data: number[]; type?: "bar" | "line" }>;
  subtitle?: string;
}): PythonPlotSpec | null {
  if (!chart.categories.length || !chart.series.length) {
    return null;
  }

  const chartType = chart.type === "line" ? "line" : "bar";

  return {
    title: chart.title,
    chartType,
    categories: chart.categories,
    series: chart.series.map((item) => ({
      name: item.name,
      data: item.data.filter((value) => typeof value === "number" && Number.isFinite(value)),
    })).filter((item) => item.data.length === chart.categories.length),
    xLabel: "类别",
    yLabel: chart.unit ? `数值（${chart.unit}）` : "数值",
    unit: chart.unit,
    note: chart.subtitle,
  };
}

export function parseJsonObjectFromModel(raw: string) {
  const normalized = raw.replace(/```json/g, "").replace(/```/g, "").trim();
  const firstBrace = normalized.indexOf("{");
  const lastBrace = normalized.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  try {
    return JSON.parse(normalized.slice(firstBrace, lastBrace + 1)) as unknown;
  } catch {
    return null;
  }
}

export async function renderPythonPlotArtifact(spec: PythonPlotSpec): Promise<AssistantArtifact | null> {
  if (!isRenderablePythonPlotSpec(spec)) {
    return null;
  }

  const outputDir = path.join(process.cwd(), "public", "generated", "assistant");
  await mkdir(outputDir, { recursive: true });

  const filename = `${Date.now()}-${randomUUID()}.png`;
  const outputPath = path.join(outputDir, filename);
  const scriptPath = path.join(process.cwd(), "scripts", "render_assistant_plot.py");

  const pythonCmd = process.platform === "win32" ? "python" : "python3";

  await new Promise<void>((resolve, reject) => {
    const child = spawn(pythonCmd, [scriptPath, "--output", outputPath], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stderr = "";

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(stderr.trim() || `Python plot renderer exited with code ${code}`));
    });

    child.stdin.write(JSON.stringify(spec));
    child.stdin.end();
  });

  return {
    kind: "image",
    url: `/generated/assistant/${filename}`,
    alt: spec.title,
    title: spec.title,
    caption: spec.note || (spec.unit ? `Python 绘图产物，单位：${spec.unit}` : "Python 绘图产物"),
    mimeType: "image/png",
    width: spec.width ?? 1400,
    height: spec.height ?? 900,
    source: "python",
  };
}
