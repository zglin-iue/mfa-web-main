#!/usr/bin/env python3
import argparse
import json
from pathlib import Path
import sys

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
from matplotlib import font_manager


CJK_FONT_CANDIDATES = [
    "PingFang SC",
    "Hiragino Sans GB",
    "Microsoft YaHei",
    "Noto Sans CJK SC",
    "Source Han Sans SC",
    "WenQuanYi Zen Hei",
    "Arial Unicode MS",
    "SimHei",
]


def load_spec() -> dict:
    raw = sys.stdin.read().strip()
    if not raw:
        raise ValueError("missing plot spec on stdin")
    return json.loads(raw)


def normalize_series(series_list: list[dict], categories_count: int) -> list[dict]:
    normalized: list[dict] = []
    for series in series_list:
        name = str(series.get("name", "Series"))
        values = series.get("data", [])
        if not isinstance(values, list) or len(values) != categories_count:
            continue
        cleaned = []
        for value in values:
            if isinstance(value, (int, float)):
                cleaned.append(float(value))
            else:
                raise ValueError(f"non-numeric value in series '{name}'")
        normalized.append(
            {
                "name": name,
                "data": cleaned,
                "color": series.get("color"),
            }
        )
    return normalized


def configure_fonts() -> None:
    installed = {font.name for font in font_manager.fontManager.ttflist}
    for font_name in CJK_FONT_CANDIDATES:
        if font_name in installed:
            plt.rcParams["font.sans-serif"] = [font_name, "DejaVu Sans", "Arial"]
            break
    plt.rcParams["axes.unicode_minus"] = False


def render_plot(spec: dict, output_path: Path) -> None:
    categories = [str(item) for item in spec.get("categories", [])]
    if not categories:
        raise ValueError("categories must not be empty")

    series_list = normalize_series(spec.get("series", []), len(categories))
    if not series_list:
        raise ValueError("series must not be empty")

    chart_type = spec.get("chartType", "bar")
    title = str(spec.get("title", "Python Plot"))
    unit = str(spec.get("unit", "")).strip()
    x_label = str(spec.get("xLabel", "")).strip()
    y_label = str(spec.get("yLabel", "")).strip() or ("数值" if not unit else f"数值（{unit}）")
    note = str(spec.get("note", "")).strip()
    width = float(spec.get("width", 1400)) / 100.0
    height = float(spec.get("height", 900)) / 100.0

    plt.style.use("seaborn-v0_8-whitegrid")
    configure_fonts()
    fig, ax = plt.subplots(figsize=(width, height), dpi=100)

    positions = list(range(len(categories)))

    if chart_type == "line":
        for series in series_list:
            ax.plot(
                positions,
                series["data"],
                marker="o",
                linewidth=2.5,
                label=series["name"],
                color=series["color"],
            )
    else:
        total = len(series_list)
        bar_width = 0.72 / max(total, 1)
        start = -((total - 1) * bar_width) / 2
        for index, series in enumerate(series_list):
            offsets = [pos + start + index * bar_width for pos in positions]
            ax.bar(
                offsets,
                series["data"],
                width=bar_width,
                label=series["name"],
                color=series["color"],
                alpha=0.9,
            )

    ax.set_title(title, fontsize=18, fontweight="bold", pad=18)
    ax.set_xlabel(x_label, fontsize=12)
    ax.set_ylabel(y_label, fontsize=12)
    ax.set_xticks(positions)
    ax.set_xticklabels(categories, rotation=30, ha="right")
    ax.legend(frameon=False)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)

    if note:
        fig.text(0.01, 0.01, note, fontsize=10, color="#475569")

    fig.tight_layout()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(output_path, bbox_inches="tight")
    plt.close(fig)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    spec = load_spec()
    render_plot(spec, Path(args.output))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
