#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 mfa-web-main 项目“实际实现功能版”系统架构图 SVG
特点：
1. 仅基于项目真实实现的功能模块绘制，不做过度包装；
2. 把两张用户提供的图（大模型 Agent、数据清洗算法）作为详情面板嵌入；
3. 输出自包含的 SVG（图片使用 base64 内嵌），并生成 PNG 预览。
"""

import base64
import io
import os
from PIL import Image

SVG_PATH = "outputs/mfa-web-architecture-actual.svg"
PNG_PATH = "outputs/mfa-web-architecture-actual.png"

W, H = 2200, 1380

# 色彩配置
BG = "#f6fff8"
PANEL_BG = "#ffffff"
PANEL_BORDER = "#b7e4c7"
LABEL_BAR = "#52b788"
MODULE_BLUE = "#1677ff"
MODULE_LIGHT = "#40a9ff"
MODULE_TEAL = "#13c2c2"
MODULE_ORANGE = "#fa8c16"
MODULE_PURPLE = "#722ed1"
TEXT_WHITE = "#ffffff"
TEXT_DARK = "#1b4332"
ARROW = "#f4a261"
DASHED = "#8d99ae"
SHADOW = "rgba(0,0,0,0.08)"
DETAIL_BG = "#f8f9fa"


def _r(v):
    return round(v, 1)


def svg_escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def make_module(x, y, w, h, text, color=MODULE_BLUE, subtext=""):
    x, y, w, h = _r(x), _r(y), _r(w), _r(h)
    rx = 6
    shadow = f'<rect x="{_r(x+2)}" y="{_r(y+3)}" width="{w}" height="{h}" rx="{rx}" fill="{SHADOW}"/>'
    body = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{color}" stroke="#ffffff" stroke-width="1"/>'
    cx = _r(x + w / 2)
    if subtext:
        title_y = _r(y + h / 2 - 7)
        sub_y = _r(y + h / 2 + 11)
        t = (
            f'<text x="{cx}" y="{title_y}" text-anchor="middle" '
            f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="15" '
            f'font-weight="bold" fill="{TEXT_WHITE}">{svg_escape(text)}</text>'
            f'<text x="{cx}" y="{sub_y}" text-anchor="middle" '
            f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="11" '
            f'fill="rgba(255,255,255,0.9)">{svg_escape(subtext)}</text>'
        )
    else:
        t = (
            f'<text x="{cx}" y="{_r(y + h / 2 + 5)}" text-anchor="middle" '
            f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="15" '
            f'font-weight="bold" fill="{TEXT_WHITE}">{svg_escape(text)}</text>'
        )
    return shadow + body + t


def row_layout(items, start_x, y, total_w, gap, h, max_per_row=None):
    start_x, y, total_w, gap, h = _r(start_x), _r(y), _r(total_w), _r(gap), _r(h)
    if max_per_row is None or len(items) <= max_per_row:
        n = len(items)
        item_w = _r((total_w - gap * (n - 1)) / n)
        html = ""
        for i, (text, color, sub) in enumerate(items):
            x = _r(start_x + i * (item_w + gap))
            html += make_module(x, y, item_w, h, text, color, sub)
        return html, item_w, h
    rows = []
    for i in range(0, len(items), max_per_row):
        rows.append(items[i:i + max_per_row])
    row_h = h + 12
    html = ""
    item_w = 0
    for r_idx, row in enumerate(rows):
        n = len(row)
        item_w = _r((total_w - gap * (n - 1)) / n)
        yy = _r(y + r_idx * row_h)
        for i, (text, color, sub) in enumerate(row):
            x = _r(start_x + i * (item_w + gap))
            html += make_module(x, yy, item_w, h, text, color, sub)
    return html, item_w, h + (len(rows) - 1) * row_h


def make_layer_container(x, y, w, h):
    x, y, w, h = _r(x), _r(y), _r(w), _r(h)
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" '
        f'fill="{PANEL_BG}" stroke="{PANEL_BORDER}" stroke-width="2"/>'
    )


def make_vertical_label(x, y, h, text):
    x, y, h = _r(x), _r(y), _r(h)
    rect = f'<rect x="{x}" y="{y}" width="46" height="{h}" rx="4" fill="{LABEL_BAR}"/>'
    cx = _r(x + 23)
    cy = _r(y + h / 2)
    text_el = (
        f'<text x="{cx}" y="{cy}" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="18" '
        f'font-weight="bold" fill="{TEXT_WHITE}" transform="rotate(-90 {cx} {cy})">{svg_escape(text)}</text>'
    )
    return rect + text_el


def make_arrow_up(x, y1, y2, color=ARROW, dashed=False, label=""):
    x, y1, y2 = _r(x), _r(y1), _r(y2)
    stroke_dash = 'stroke-dasharray="6,4"' if dashed else ''
    line = f'<line x1="{x}" y1="{y1}" x2="{x}" y2="{_r(y2 - 8)}" stroke="{color}" stroke-width="3" stroke-linecap="round" marker-end="url(#arrowhead)" {stroke_dash}/>'
    label_html = ""
    if label:
        mid_y = _r((y1 + y2) / 2)
        label_html = (
            f'<rect x="{_r(x - 36)}" y="{_r(mid_y - 10)}" width="72" height="20" rx="10" fill="#ffffff" stroke="{color}" stroke-width="1"/>'
            f'<text x="{x}" y="{_r(mid_y + 4)}" text-anchor="middle" '
            f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="11" fill="{TEXT_DARK}">{svg_escape(label)}</text>'
        )
    return line + label_html


def make_bend_arrow(x1, y1, x2, y2, color=DASHED, label=""):
    """从 (x1,y1) 到 (x2,y2) 的 L 型折线箭头"""
    x1, y1, x2, y2 = _r(x1), _r(y1), _r(x2), _r(y2)
    mid_y = (y1 + y2) / 2
    path = f'<path d="M{x1} {y1} L{x1} {mid_y} L{x2} {mid_y} L{x2} {y2 - 8}" fill="none" stroke="{color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6,4" marker-end="url(#arrowhead-dashed)"/>'
    label_html = ""
    if label:
        label_html = (
            f'<rect x="{_r((x1 + x2) / 2 - 30)}" y="{_r(mid_y - 10)}" width="60" height="20" rx="10" fill="#ffffff" stroke="{color}" stroke-width="1"/>'
            f'<text x="{_r((x1 + x2) / 2)}" y="{_r(mid_y + 4)}" text-anchor="middle" '
            f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="11" fill="{TEXT_DARK}">{svg_escape(label)}</text>'
        )
    return path + label_html


def resize_image_to_base64(path, target_width):
    with Image.open(path) as im:
        # 转换为 RGBA 保留透明背景
        im = im.convert("RGBA")
        ratio = target_width / im.width
        target_height = int(im.height * ratio)
        im = im.resize((target_width, target_height), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return b64, target_width, target_height


def main():
    # 布局参数
    left_margin = 90
    main_x = left_margin + 30
    main_w = W - main_x - 80  # 右侧留空
    gap_y = 28

    # 主架构层配置
    layers = []
    layers.append(("应用层", [
        ("碳排监测大屏", MODULE_BLUE, "Dashboard"),
        ("贸易地图", MODULE_BLUE, "Trade Map"),
        ("3D 全球溯源", MODULE_PURPLE, "WebGL Globe"),
        ("数据下载任务", MODULE_TEAL, "Pipeline Jobs"),
        ("智能问答助手", MODULE_ORANGE, "Trade Map Assistant"),
    ], 1, 58))

    layers.append(("服务层", [
        ("助手对话 API", MODULE_ORANGE, "Assistant Chat"),
        ("数据任务 API", MODULE_BLUE, "Download / Clean"),
        ("统计查询 API", MODULE_LIGHT, "Stats Query"),
        ("静态数据服务", MODULE_TEAL, "JSON / CSV"),
    ], 1, 58))

    layers.append(("数据处理层", [
        ("UN Comtrade 采集", MODULE_BLUE, "Bulk Download"),
        ("数据清洗", MODULE_BLUE, "Cleaning & Validation"),
        ("HS 编码转换", MODULE_LIGHT, "HS Converter"),
        ("单位标准化", MODULE_LIGHT, "Unit Standardization"),
        ("双边镜像对账", MODULE_TEAL, "Mirror Reconcile"),
        ("可靠性评分", MODULE_TEAL, "Reliability Score"),
    ], 2, 62))

    layers.append(("基础设施层", [
        ("Next.js 运行时", MODULE_BLUE, "App Router"),
        ("Python 执行环境", MODULE_ORANGE, "Data Pipeline"),
        ("本地文件存储", MODULE_TEAL, "JSON / CSV / Logs"),
        ("外部 API", MODULE_PURPLE, "UN Comtrade / OpenAI"),
    ], 1, 58))

    # 计算主架构层位置
    y_cursor = 110
    layer_positions = []
    for title, items, rows, h in layers:
        if rows == 1:
            layer_h = h + 34
        else:
            layer_h = rows * h + (rows - 1) * 12 + 34
        layer_positions.append((title, items, rows, h, y_cursor, layer_h))
        y_cursor += layer_h + gap_y
    main_bottom = y_cursor - gap_y

    # 详情图参数
    agent_b64, agent_w, agent_h = resize_image_to_base64("outputs/agent-workflow.png", 840)
    clean_b64, clean_w, clean_h = resize_image_to_base64("outputs/自研数据治理算法架构图-v8.png", 840)

    detail_top = main_bottom + 55
    detail_gap = 60
    panel_title_h = 42
    panel_padding = 20
    panel_h = max(agent_h, clean_h) + panel_title_h + panel_padding * 2
    detail_y = detail_top + panel_title_h + panel_padding

    # 左侧面板：Agent
    agent_panel_x = 70
    agent_panel_w = 840 + panel_padding * 2
    # 右侧面板：数据清洗
    clean_panel_x = agent_panel_x + agent_panel_w + detail_gap
    clean_panel_w = 840 + panel_padding * 2

    # 收集 SVG 片段
    parts = []
    parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {W} {H}" width="{W}" height="{H}">')
    parts.append("<defs>")
    parts.append(
        f'<marker id="arrowhead" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="userSpaceOnUse">'
        f'<path d="M0,0 L8,3 L0,6 Z" fill="{ARROW}"/>'
        f'</marker>'
    )
    parts.append(
        f'<marker id="arrowhead-dashed" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="userSpaceOnUse">'
        f'<path d="M0,0 L8,3 L0,6 Z" fill="{DASHED}"/>'
        f'</marker>'
    )
    parts.append("</defs>")

    # 背景
    parts.append(f'<rect width="{W}" height="{H}" fill="{BG}"/>')

    # 标题
    parts.append(
        f'<text x="{W / 2}" y="58" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="32" '
        f'font-weight="bold" fill="#1b4332">全球铝消费端碳排放追踪溯源平台 — 实际功能架构</text>'
    )

    # 左侧公共标签背景
    parts.append(f'<rect x="28" y="{_r(layer_positions[0][4] - 8)}" width="64" height="{_r(main_bottom - layer_positions[0][4] + 16)}" rx="6" fill="#40916c" opacity="0.12"/>')

    # 绘制主架构层
    for idx, (title, items, rows, h, y, lh) in enumerate(layer_positions):
        parts.append(make_layer_container(main_x, y, main_w, lh))
        modules_html, _, _ = row_layout(items, main_x + 25, y + 17, main_w - 50, 18, h, max_per_row=4 if rows > 1 else None)
        parts.append(modules_html)
        parts.append(make_vertical_label(36, y - 8, lh + 16, title.replace("层", "")))

    # 层间向上箭头
    arrow_x_positions = [main_x + main_w * 0.2, main_x + main_w * 0.4, main_x + main_w * 0.6, main_x + main_w * 0.8]
    for i in range(len(layer_positions) - 1):
        y_top = layer_positions[i][4] + layer_positions[i][5]
        y_bottom = layer_positions[i + 1][4]
        for j, ax in enumerate(arrow_x_positions):
            ax_shift = ax + ((i % 2) - 0.5) * 50
            parts.append(make_arrow_up(ax_shift, y_top, y_bottom))

    # 详情区背景标题
    parts.append(
        f'<text x="{W / 2}" y="{_r(main_bottom + 35)}" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="20" '
        f'font-weight="bold" fill="#40916c">核心能力详解</text>'
    )

    # Agent 详情面板
    parts.append(
        f'<rect x="{agent_panel_x}" y="{detail_top}" width="{agent_panel_w}" height="{panel_h}" rx="10" '
        f'fill="{DETAIL_BG}" stroke="{PANEL_BORDER}" stroke-width="2"/>'
    )
    parts.append(
        f'<text x="{_r(agent_panel_x + agent_panel_w / 2)}" y="{_r(detail_top + 28)}" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="18" '
        f'font-weight="bold" fill="{TEXT_DARK}">大模型智能助手工作流</text>'
    )
    parts.append(
        f'<image x="{_r(agent_panel_x + panel_padding)}" y="{_r(detail_y)}" width="{agent_w}" height="{agent_h}" '
        f'xlink:href="data:image/png;base64,{agent_b64}"/>'
    )

    # 数据清洗详情面板
    parts.append(
        f'<rect x="{clean_panel_x}" y="{detail_top}" width="{clean_panel_w}" height="{panel_h}" rx="10" '
        f'fill="{DETAIL_BG}" stroke="{PANEL_BORDER}" stroke-width="2"/>'
    )
    parts.append(
        f'<text x="{_r(clean_panel_x + clean_panel_w / 2)}" y="{_r(detail_top + 28)}" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="18" '
        f'font-weight="bold" fill="{TEXT_DARK}">自研数据清洗算法流程</text>'
    )
    parts.append(
        f'<image x="{_r(clean_panel_x + panel_padding)}" y="{_r(detail_y)}" width="{clean_w}" height="{clean_h}" '
        f'xlink:href="data:image/png;base64,{clean_b64}"/>'
    )

    # 连接虚线：应用层“智能问答助手” -> Agent 面板
    assistant_module_idx = 4  # 第 5 个模块
    app_y = layer_positions[0][4]
    app_h = layer_positions[0][5]
    assistant_x = main_x + 25 + (assistant_module_idx + 0.5) * ((main_w - 50 - 18 * 4) / 5 + 18)
    assistant_bottom = app_y + app_h
    parts.append(make_bend_arrow(assistant_x, assistant_bottom, agent_panel_x + agent_panel_w / 2, detail_top, label=""))

    # 连接虚线：数据处理层“数据清洗” -> 数据清洗面板
    clean_module_idx = 1  # 第 2 个模块
    data_y = layer_positions[2][4]
    data_h = layer_positions[2][5]
    # 数据处理层有两行，第一行 4 个，第二行 2 个
    # “数据清洗”在第一行第 2 个
    data_item_w = (main_w - 50 - 18 * 3) / 4
    clean_x = main_x + 25 + clean_module_idx * (data_item_w + 18) + data_item_w / 2
    clean_bottom = data_y + data_h
    parts.append(make_bend_arrow(clean_x, clean_bottom, clean_panel_x + clean_panel_w / 2, detail_top, label=""))

    # 底部说明
    parts.append(
        f'<text x="{W / 2}" y="{H - 24}" text-anchor="middle" '
        f'font-family="PingFang SC, Hiragino Sans GB, Heiti SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="12" '
        f'fill="#52796f">Source: github.com/zglinchn/mfa-web-main  |  架构图仅反映当前已实现功能模块</text>'
    )

    parts.append("</svg>")

    svg_content = "\n".join(parts)
    with open(SVG_PATH, "w", encoding="utf-8") as f:
        f.write(svg_content)
    print(f"SVG 已生成: {SVG_PATH}")

    # 生成 PNG 预览
    try:
        import cairosvg
        cairosvg.svg2png(url=SVG_PATH, write_to=PNG_PATH, output_width=2400)
        print(f"PNG 预览已生成: {PNG_PATH}")
    except Exception as e:
        print(f"PNG 生成失败（不影响 SVG）: {e}")


if __name__ == "__main__":
    main()
