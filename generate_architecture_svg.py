#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 mfa-web-main 项目系统架构图 SVG
风格参考：企业级中台架构图（阿里云/华为云风格）
目标：重大课题创新汇报成果展示，扩展高大上计算机学科内容
"""

import math, re

SVG_PATH = "outputs/mfa-web-architecture.svg"

W = 1600

# ── 色彩配置 ──
BG = "#f4f8f6"
PANEL_BG = "#ffffff"
PANEL_BORDER = "#dce8e2"
PANEL_SHADOW = "rgba(0,0,0,0.05)"

LABEL_COLORS = [
    "#2563eb", "#0d9488", "#7c3aed", "#ea580c", "#0891b2", "#4d7c0f",
]

MC = {
    "blue": "#2563eb", "teal": "#0d9488", "purple": "#7c3aed",
    "orange": "#ea580c", "cyan": "#0891b2", "green": "#4d7c0f",
    "pink": "#be185d", "indigo": "#4f46e5", "amber": "#d97706",
    "lime": "#65a30d", "red": "#dc2626", "slate": "#475569",
}

TEXT_WHITE = "#ffffff"
TEXT_DARK = "#1e293b"
ARROW_COLOR = "#c0c8d0"


def _r(v):
    return round(v, 2)


def make_icon(cx, cy, kind, s=13):
    w = "rgba(255,255,255,0.7)"
    sw = 1.5
    if kind == "desktop":
        return (f'<rect x="{_r(cx-s*.55)}" y="{_r(cy-s*.45)}" w="{_r(s*1.1)}" h="{_r(s*.8)}" rx="2" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx-s*.3)}" y1="{_r(cy+s*.55)}" x2="{_r(cx+s*.3)}" y2="{_r(cy+s*.55)}" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{cx}" y1="{_r(cy+s*.35)}" x2="{cx}" y2="{_r(cy+s*.55)}" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "globe":
        return (f'<circle cx="{cx}" cy="{cy}" r="{_r(s*.5)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<ellipse cx="{cx}" cy="{cy}" rx="{_r(s*.22)}" ry="{_r(s*.5)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx-s*.5)}" y1="{cy}" x2="{_r(cx+s*.5)}" y2="{cy}" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "chat":
        return (f'<rect x="{_r(cx-s*.5)}" y="{_r(cy-s*.35)}" w="{_r(s*1)}" h="{_r(s*.7)}" rx="3" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<polygon points="{_r(cx-s*.15)},{_r(cy+s*.35)} {cx},{_r(cy+s*.65)} {_r(cx-s*.45)},{_r(cy+s*.35)}" fill="rgba(255,255,255,0.45)"/>')
    if kind == "chart":
        return (f'<rect x="{_r(cx-s*.45)}" y="{_r(cy+s*.05)}" w="{_r(s*.2)}" h="{_r(s*.4)}" rx="1" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<rect x="{_r(cx-s*.12)}" y="{_r(cy-s*.2)}" w="{_r(s*.2)}" h="{_r(s*.65)}" rx="1" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<rect x="{_r(cx+s*.2)}" y="{_r(cy-s*.08)}" w="{_r(s*.2)}" h="{_r(s*.52)}" rx="1" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "cpu":
        return (f'<rect x="{_r(cx-s*.4)}" y="{_r(cy-s*.4)}" w="{_r(s*.8)}" h="{_r(s*.8)}" rx="3" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<rect x="{_r(cx-s*.18)}" y="{_r(cy-s*.18)}" w="{_r(s*.36)}" h="{_r(s*.36)}" rx="1" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "database":
        return (f'<ellipse cx="{cx}" cy="{_r(cy-s*.25)}" rx="{_r(s*.4)}" ry="{_r(s*.13)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx-s*.4)}" y1="{_r(cy-s*.25)}" x2="{_r(cx-s*.4)}" y2="{_r(cy+s*.25)}" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx+s*.4)}" y1="{_r(cy-s*.25)}" x2="{_r(cx+s*.4)}" y2="{_r(cy+s*.25)}" stroke="{w}" stroke-width="{sw}"/>'
                f'<path d="M{_r(cx-s*.4)},{_r(cy+s*.25)} Q{cx},{_r(cy+s*.42)} {_r(cx+s*.4)},{_r(cy+s*.25)}" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "gear":
        return (f'<circle cx="{cx}" cy="{cy}" r="{_r(s*.28)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{cx}" cy="{cy}" r="{_r(s*.13)}" fill="none" stroke="{w}" stroke-width="1"/>')
    if kind == "cube":
        return (f'<polygon points="{cx},{_r(cy-s*.3)} {_r(cx+s*.35)},{_r(cy-s*.12)} {_r(cx+s*.35)},{_r(cy+s*.2)} {cx},{_r(cy+s*.38)} {_r(cx-s*.35)},{_r(cy+s*.2)} {_r(cx-s*.35)},{_r(cy-s*.12)}" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "layers":
        return (f'<rect x="{_r(cx-s*.35)}" y="{_r(cy-s*.25)}" w="{_r(s*.7)}" h="{_r(s*.3)}" rx="2" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<rect x="{_r(cx-s*.22)}" y="{_r(cy+s*0)}" w="{_r(s*.44)}" h="{_r(s*.26)}" rx="2" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "graph":
        return (f'<circle cx="{_r(cx-s*.28)}" cy="{_r(cy-s*.25)}" r="{_r(s*.11)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{_r(cx+s*.28)}" cy="{_r(cy-s*.18)}" r="{_r(s*.11)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{_r(cx-s*.08)}" cy="{_r(cy+s*.28)}" r="{_r(s*.11)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{_r(cx+s*.18)}" cy="{_r(cy+s*.1)}" r="{_r(s*.11)}" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "search":
        return (f'<circle cx="{_r(cx-s*.08)}" cy="{_r(cy-s*.08)}" r="{_r(s*.32)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx+s*.17)}" y1="{_r(cy+s*.17)}" x2="{_r(cx+s*.43)}" y2="{_r(cy+s*.43)}" stroke="{w}" stroke-width="{sw}" stroke-linecap="round"/>')
    if kind == "lock":
        return (f'<rect x="{_r(cx-s*.32)}" y="{_r(cy-s*.02)}" w="{_r(s*.64)}" h="{_r(s*.42)}" rx="2" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<path d="M{_r(cx-s*.18)},{_r(cy-s*.02)} V{_r(cy-s*.28)} a{_r(s*.18)},{_r(s*.18)} 0 0,1 {_r(s*.36)},0 V{_r(cy-s*.02)}" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "cloud":
        return (f'<path d="M{_r(cx-s*.45)},{cy} Q{_r(cx-s*.45)},{_r(cy-s*.22)} {_r(cx-s*.18)},{_r(cy-s*.3)} Q{_r(cx-s*.08)},{_r(cy-s*.48)} {_r(cx+s*.14)},{_r(cy-s*.35)} Q{_r(cx+s*.45)},{_r(cy-s*.48)} {_r(cx+s*.4)},{_r(cy-s*.18)} Q{_r(cx+s*.55)},{_r(cy)} {_r(cx+s*.3)},{_r(cy+s*.12)} L{_r(cx-s*.4)},{_r(cy+s*.12)} Q{_r(cx-s*.5)},{_r(cy+s*.04)} {_r(cx-s*.45)},{cy} Z" fill="none" stroke="{w}" stroke-width="{sw}"/>')
    if kind == "robot":
        return (f'<rect x="{_r(cx-s*.28)}" y="{_r(cy-s*.36)}" w="{_r(s*.56)}" h="{_r(s*.56)}" rx="3" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{_r(cx-s*.1)}" cy="{_r(cy-s*.13)}" r="{_r(s*.07)}" fill="rgba(255,255,255,0.7)"/>'
                f'<circle cx="{_r(cx+s*.1)}" cy="{_r(cy-s*.13)}" r="{_r(s*.07)}" fill="rgba(255,255,255,0.7)"/>'
                f'<rect x="{_r(cx-s*.1)}" y="{_r(cy+s*.06)}" w="{_r(s*.2)}" h="{_r(s*.07)}" rx="1" fill="rgba(255,255,255,0.7)"/>'
                f'<line x1="{cx}" y1="{_r(cy-s*.56)}" x2="{cx}" y2="{_r(cy-s*.36)}" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{cx}" cy="{_r(cy-s*.6)}" r="{_r(s*.06)}" fill="rgba(255,255,255,0.7)"/>')
    if kind == "pipeline":
        return (f'<rect x="{_r(cx-s*.38)}" y="{_r(cy-s*.22)}" w="{_r(s*.76)}" h="{_r(s*.44)}" rx="2" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx-s*.12)}" y1="{_r(cy-s*.22)}" x2="{_r(cx-s*.12)}" y2="{_r(cy+s*.22)}" stroke="{w}" stroke-width="1"/>'
                f'<line x1="{_r(cx+s*.12)}" y1="{_r(cy-s*.22)}" x2="{_r(cx+s*.12)}" y2="{_r(cy+s*.22)}" stroke="{w}" stroke-width="1"/>')
    if kind == "network":
        return (f'<circle cx="{_r(cx-s*.28)}" cy="{_r(cy-s*.18)}" r="{_r(s*.13)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{_r(cx+s*.28)}" cy="{_r(cy-s*.12)}" r="{_r(s*.13)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<circle cx="{cx}" cy="{_r(cy+s*.22)}" r="{_r(s*.18)}" fill="none" stroke="{w}" stroke-width="{sw}"/>'
                f'<line x1="{_r(cx-s*.22)}" y1="{_r(cy-s*.1)}" x2="{_r(cx-s*.06)}" y2="{_r(cy+s*.11)}" stroke="{w}" stroke-width="1"/>'
                f'<line x1="{_r(cx+s*.22)}" y1="{_r(cy-s*.05)}" x2="{_r(cx+s*.07)}" y2="{_r(cy+s*.11)}" stroke="{w}" stroke-width="1"/>')
    if kind == "server":
        return (f'<rect x="{_r(cx-s*.35)}" y="{_r(cy-s*.45)}" w="{_r(s*.7)}" h="{_r(s*.22)}" rx="1" fill="rgba(255,255,255,0.3)"/>'
                f'<rect x="{_r(cx-s*.35)}" y="{_r(cy-s*.1)}" w="{_r(s*.7)}" h="{_r(s*.22)}" rx="1" fill="rgba(255,255,255,0.3)"/>'
                f'<rect x="{_r(cx-s*.35)}" y="{_r(cy+s*.25)}" w="{_r(s*.7)}" h="{_r(s*.22)}" rx="1" fill="rgba(255,255,255,0.3)"/>'
                f'<circle cx="{_r(cx+s*.12)}" cy="{_r(cy-s*.34)}" r="{_r(s*.05)}" fill="rgba(255,255,255,0.6)"/>'
                f'<circle cx="{_r(cx+s*.12)}" cy="{_r(cy+s*.36)}" r="{_r(s*.05)}" fill="rgba(255,255,255,0.6)"/>')
    return ""


def card(x, y, w, h, title, sub, color, icon):
    rx = 7
    parts = []
    parts.append(f'<rect x="{_r(x+2)}" y="{_r(y+3)}" width="{_r(w)}" height="{_r(h)}" rx="{rx}" fill="{PANEL_SHADOW}"/>')
    parts.append(f'<rect x="{x}" y="{y}" width="{_r(w)}" height="{_r(h)}" rx="{rx}" fill="{color}" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>')
    parts.append(f'<rect x="{x}" y="{y}" width="{_r(w)}" height="{_r(h)}" rx="{rx}" fill="url(#cardShine)" opacity="0.35"/>')
    if icon:
        icx = x + 26
        icy = y + h / 2
        parts.append(f'<circle cx="{_r(icx)}" cy="{_r(icy)}" r="16" fill="rgba(255,255,255,0.12)"/>')
        parts.append(make_icon(icx, icy, icon, 12))
    tx = x + 50 if icon else x + w / 2
    ty = y + h / 2 - 5
    sy = y + h / 2 + 14
    parts.append(f'<text x="{_r(tx)}" y="{_r(ty)}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="14" font-weight="bold" fill="{TEXT_WHITE}">{title}</text>')
    if sub:
        parts.append(f'<text x="{_r(tx)}" y="{_r(sy)}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="10.5" fill="rgba(255,255,255,0.82)">{sub}</text>')
    return "".join(parts)


def layer_box(x, y, w, h, title, label_color, cards_html, num):
    rx = 10
    parts = []
    parts.append(f'<rect x="{_r(x+3)}" y="{_r(y+4)}" width="{_r(w)}" height="{_r(h)}" rx="{rx}" fill="{PANEL_SHADOW}"/>')
    parts.append(f'<rect x="{x}" y="{y}" width="{_r(w)}" height="{_r(h)}" rx="{rx}" fill="{PANEL_BG}" stroke="{PANEL_BORDER}" stroke-width="1.5"/>')
    br = 15
    parts.append(f'<circle cx="{_r(x+28)}" cy="{_r(y+28)}" r="{br}" fill="{label_color}" opacity="0.12"/>')
    parts.append(f'<text x="{_r(x+28)}" y="{_r(y+33)}" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="12" font-weight="bold" fill="{label_color}">L{num}</text>')
    parts.append(f'<text x="{_r(x+50)}" y="{_r(y+33)}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="17" font-weight="bold" fill="{TEXT_DARK}">{title}</text>')
    parts.append(cards_html)
    return "".join(parts)


def left_bar(x, y, h, color):
    return f'<rect x="{_r(x)}" y="{_r(y+52)}" width="5" height="{_r(h-52)}" rx="3" fill="{color}"/>'


def down_arrow(x, y1, y2):
    s = f'<line x1="{_r(x)}" y1="{_r(y1+12)}" x2="{_r(x)}" y2="{_r(y2-14)}" stroke="{ARROW_COLOR}" stroke-width="1.5" stroke-dasharray="6,4"/>'
    s += f'<polygon points="{_r(x-5)},{_r(y2-18)} {_r(x+5)},{_r(y2-18)} {x},{_r(y2-6)}" fill="{ARROW_COLOR}"/>'
    return s


def grid(items, sx, sy, aw, ch, gx, gy):
    n = len(items)
    cols = max(1, min(n, int((aw + gx) / (180 + gx))))
    cw = (aw - gx * (cols - 1)) / cols
    rows = math.ceil(n / cols)
    html_parts = []
    for i, (t, sub, ck, ic) in enumerate(items):
        col = i % cols
        row = i // cols
        cx = sx + col * (cw + gx)
        cy = sy + row * (ch + gy)
        html_parts.append(card(cx, cy, cw, ch, t, sub, MC[ck], ic))
    total_h = rows * ch + (rows - 1) * gy
    return "".join(html_parts), cw, total_h, cols


def main():
    main_w = W - 190
    main_x = 105
    left_x = 76
    card_h = 54
    gx, gy = 16, 14
    pad_top = 62
    pad_bot = 26
    pad_x = 32
    sidebar_w = 158
    sidebar_x = main_x + main_w + 24

    layers_data = [
        {
            "num": 1,
            "title": "用户交互层  User Interface",
            "color": LABEL_COLORS[0],
            "items": [
                ("碳排监测大屏", "Carbon Dashboard", "blue", "desktop"),
                ("贸易流向地图", "Trade Flow Map", "blue", "globe"),
                ("3D 地球可视化", "3D Globe Vis", "purple", "cube"),
                ("AI 智能分析助手", "LLM Copilot", "pink", "robot"),
                ("数据治理工作台", "DataOps Console", "teal", "pipeline"),
                ("移动端适配", "Mobile H5", "indigo", "desktop"),
            ],
        },
        {
            "num": 2,
            "title": "业务应用层  Business Application",
            "color": LABEL_COLORS[1],
            "items": [
                ("MFA 物质流分析引擎", "Material Flow Analysis", "teal", "chart"),
                ("碳足迹全生命周期核算", "LCA Carbon Footprint", "teal", "search"),
                ("贸易流重构与预测", "Trade Reconstruction", "blue", "graph"),
                ("结构分解分析 SDA", "Structural Decomposition", "purple", "layers"),
                ("双边贸易镜像对账", "Mirror Reconciliation", "amber", "network"),
                ("投入产出分析 IOA", "Input-Output Analysis", "blue", "chart"),
                ("情景模拟与政策推演", "Scenario Simulation", "green", "gear"),
                ("智能报告自动生成", "Report Generation", "pink", "robot"),
            ],
        },
        {
            "num": 3,
            "title": "核心算法与模型层  Algorithm & Model",
            "color": LABEL_COLORS[2],
            "items": [
                ("多区域投入产出 MRIO", "MRIO Modeling", "purple", "layers"),
                ("图神经网络碳流预测", "GNN Carbon Prediction", "purple", "graph"),
                ("时空序列异常检测", "Spatiotemporal Anomaly", "indigo", "chart"),
                ("贝叶斯不确定性量化", "Bayesian UQ", "indigo", "search"),
                ("多目标优化求解器", "Multi-Objective Opt", "pink", "gear"),
                ("因果推断与归因分析", "Causal Inference", "pink", "network"),
                ("NLP 贸易政策解析", "NLP Policy Parsing", "amber", "robot"),
                ("知识图谱推理引擎", "KG Reasoning Engine", "amber", "graph"),
            ],
        },
        {
            "num": 4,
            "title": "技术平台层  Technology Platform",
            "color": LABEL_COLORS[3],
            "items": [
                ("API 网关与微服务", "API Gateway", "orange", "server"),
                ("LLM / RAG 智能问答", "RAG Q&A Pipeline", "red", "chat"),
                ("向量检索引擎", "Vector Search", "red", "search"),
                ("WebGL / Three.js 渲染", "3D Rendering", "purple", "cube"),
                ("可视化引擎集群", "D3 / ECharts / Plotly", "cyan", "chart"),
                ("实时流计算平台", "Stream Processing", "orange", "pipeline"),
                ("分布式任务调度", "Distributed Scheduler", "amber", "gear"),
                ("CI/CD DevOps 流水线", "DevOps Pipeline", "green", "pipeline"),
            ],
        },
        {
            "num": 5,
            "title": "数据中台层  Data Middle Platform",
            "color": LABEL_COLORS[4],
            "items": [
                ("多源异构数据采集", "UN Comtrade / Customs", "cyan", "cloud"),
                ("ELT 数据治理管道", "Pipeline & Lineage", "teal", "pipeline"),
                ("HS 编码知识图谱", "HS Code KG", "purple", "graph"),
                ("碳排放因子库", "Emission Factor DB", "blue", "database"),
                ("向量化语义索引", "Semantic Vector Index", "indigo", "search"),
                ("数据血缘与质量监控", "Quality & Provenance", "orange", "gear"),
                ("联邦数据协作节点", "Federated Data Node", "green", "network"),
                ("元数据管理平台", "Metadata Management", "cyan", "layers"),
            ],
        },
        {
            "num": 6,
            "title": "云基础设施层  Cloud Infrastructure",
            "color": LABEL_COLORS[5],
            "items": [
                ("Kubernetes 容器编排", "Container Orchestration", "green", "server"),
                ("GPU 加速计算集群", "GPU Acceleration", "green", "cpu"),
                ("分布式对象存储", "MinIO / Ceph", "lime", "database"),
                ("图数据库 Neo4j", "Graph DB", "purple", "graph"),
                ("向量数据库 Milvus", "Vector DB", "indigo", "search"),
                ("时序数据库 TDengine", "Time-Series DB", "teal", "database"),
                ("消息队列 Kafka", "Message Queue", "orange", "pipeline"),
                ("边缘 CDN 加速", "Edge CDN", "slate", "cloud"),
            ],
        },
    ]

    # ── Phase 1: Compute all positions ──
    y_cursor = 155
    layer_info = []
    for ld in layers_data:
        aw = main_w - pad_x * 2
        _, _, items_h, _ = grid(ld["items"], 0, 0, aw, card_h, gx, gy)
        lh = pad_top + items_h + pad_bot
        layer_info.append((ld, y_cursor, lh, items_h))
        y_cursor += lh + 34

    # Security bar
    sec_y = layer_info[-1][1] + layer_info[-1][2] + 24
    sec_h = 44
    footer_padding = 40
    actual_H = int(sec_y + sec_h + footer_padding)

    # Center content vertically in available space
    offset_y = (actual_H - (y_cursor - 34) - 60) / 2
    final_info = [(ld, y + offset_y, lh, ih) for ld, y, lh, ih in layer_info]

    # ── Phase 2: Build SVG ──
    P = []
    P.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {actual_H}" width="100%" height="auto">')

    P.append('<defs>')
    P.append('<linearGradient id="titleGrad" x1="0" y1="0" x2="1" y2="0">'
             '<stop offset="0%" stop-color="#1e40af"/><stop offset="50%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#06b6d4"/>'
             '</linearGradient>')
    P.append('<linearGradient id="subGrad" x1="0" y1="0" x2="1" y2="0">'
             '<stop offset="0%" stop-color="#0f766e"/><stop offset="100%" stop-color="#14b8a6"/>'
             '</linearGradient>')
    P.append('<linearGradient id="cardShine" x1="0" y1="0" x2="0" y2="1">'
             '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="100%" stop-color="#000000" stop-opacity="0.12"/>'
             '</linearGradient>')
    P.append('<pattern id="dotGrid" width="50" height="50" patternUnits="userSpaceOnUse">'
             '<circle cx="25" cy="25" r="0.7" fill="#cdd5ce"/></pattern>')
    P.append('</defs>')

    # background
    P.append(f'<rect width="{W}" height="{actual_H}" fill="{BG}"/>')
    P.append(f'<rect width="{W}" height="{actual_H}" fill="url(#dotGrid)" opacity="0.45"/>')

    # ── Title ──
    P.append(f'<text x="{W/2}" y="48" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="34" font-weight="bold" fill="url(#titleGrad)">全球铝产业链隐含碳排放追踪溯源平台</text>')
    P.append(f'<text x="{W/2}" y="84" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="19" fill="url(#subGrad)">—— 基于多源异构数据融合与多区域投入产出模型的碳足迹智能分析系统 ——</text>')
    P.append(f'<line x1="{W/2-320}" y1="104" x2="{W/2+320}" y2="104" stroke="#3b82f6" stroke-width="1.5" opacity="0.28"/>')
    P.append(f'<circle cx="{W/2}" cy="104" r="3.5" fill="#3b82f6" opacity="0.45"/>')

    # ── Sidebar ──
    sy_top = final_info[0][1]
    sy_bot = final_info[-1][1] + final_info[-1][2]
    sh = sy_bot - sy_top
    P.append(f'<rect x="{_r(sidebar_x+3)}" y="{_r(sy_top+4)}" width="{_r(sidebar_w)}" height="{_r(sh)}" rx="10" fill="{PANEL_SHADOW}"/>')
    P.append(f'<rect x="{sidebar_x}" y="{sy_top}" width="{_r(sidebar_w)}" height="{_r(sh)}" rx="10" fill="{PANEL_BG}" stroke="{PANEL_BORDER}" stroke-width="1.5"/>')
    P.append(f'<rect x="{sidebar_x}" y="{sy_top}" width="{_r(sidebar_w)}" height="50" rx="10" fill="#1e40af" opacity="0.07"/>')
    P.append(f'<rect x="{sidebar_x}" y="{_r(sy_top+40)}" width="{_r(sidebar_w)}" height="10" fill="#1e40af" opacity="0.07"/>')
    P.append(f'<text x="{_r(sidebar_x+sidebar_w/2)}" y="{_r(sy_top+32)}" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="16" font-weight="bold" fill="#1e40af">能力开放平台</text>')

    s_items = [
        ("RESTful API", "Standard Interface", "blue", "server"),
        ("GraphQL 灵活查询", "Flexible Query", "teal", "search"),
        ("数据服务总线", "Data Service Bus", "purple", "network"),
        ("科研成果开放共享", "Open Science", "cyan", "cloud"),
        ("第三方系统集成", "3rd-party Integration", "orange", "gear"),
        ("开发者门户", "Developer Portal", "green", "desktop"),
    ]
    sch = 60
    sgap = 10
    s_total = len(s_items) * sch + (len(s_items) - 1) * sgap
    s_start = sy_top + (sh - s_total) / 2 + 8
    scw = sidebar_w - 26
    for i, (t, sub, ck, ic) in enumerate(s_items):
        P.append(card(sidebar_x + 13, s_start + i * (sch + sgap), scw, sch, t, sub, MC[ck], ic))

    # ── Layers ──
    for ld, ly, lh, items_h in final_info:
        P.append(left_bar(left_x, ly, lh, ld["color"]))
        aw = main_w - pad_x * 2
        mx = main_x + pad_x
        my = ly + pad_top
        cards_html, _, _, _ = grid(ld["items"], mx, my, aw, card_h, gx, gy)
        P.append(layer_box(main_x, ly, main_w, lh, ld["title"], ld["color"], cards_html, ld["num"]))

    # ── Arrows between layers ──
    n_arrows = 6
    arrow_xs = [main_x + main_w * (i + 0.5) / n_arrows for i in range(n_arrows)]
    for i in range(len(final_info) - 1):
        y1 = final_info[i][1] + final_info[i][2]
        y2 = final_info[i + 1][1]
        for ax in arrow_xs:
            P.append(down_arrow(ax, y1, y2))

    # ── Security bar ──
    sec_y = final_info[-1][1] + final_info[-1][2] + 24
    sec_h = 44
    P.append(f'<rect x="{_r(main_x+3)}" y="{_r(sec_y+3)}" width="{_r(main_w)}" height="{_r(sec_h)}" rx="8" fill="{PANEL_SHADOW}"/>')
    P.append(f'<rect x="{main_x}" y="{sec_y}" width="{_r(main_w)}" height="{_r(sec_h)}" rx="8" fill="{PANEL_BG}" stroke="{PANEL_BORDER}" stroke-width="1.5"/>')
    P.append(f'<text x="{_r(main_x+22)}" y="{_r(sec_y+28)}" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="14" font-weight="bold" fill="{TEXT_DARK}">安全保障</text>')
    sec_cards = [
        ("传输加密 TLS 1.3", "Data-in-Transit", "blue", "lock"),
        ("零信任访问控制", "RBAC / Zero Trust", "teal", "lock"),
        ("全链路审计追溯", "Audit Trail", "purple", "search"),
        ("高可用 99.99%", "HA Architecture", "green", "server"),
        ("两地三中心灾备", "Disaster Recovery", "orange", "cloud"),
        ("等保 2.0 / ISO 27001", "Compliance", "indigo", "lock"),
    ]
    scw2 = (main_w - 130) / len(sec_cards)
    for i, (t, sub, ck, ic) in enumerate(sec_cards):
        P.append(card(main_x + 110 + i * (scw2 + 4), sec_y + 7, scw2 - 4, sec_h - 14, t, sub, MC[ck], ic))

    # ── Footer ──
    P.append(f'<text x="{W/2}" y="{actual_H - 18}" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif" font-size="11" fill="#94a3b8">中国科学院城市环境研究所  |  Source: github.com/zglinchn/mfa-web-main  |  重大课题创新成果汇报</text>')

    P.append('</svg>')

    svg = "\n".join(P)
    with open(SVG_PATH, "w", encoding="utf-8") as f:
        f.write(svg)
    print(f"SVG saved: {SVG_PATH}")
    print(f"Size: {W}x{actual_H}")
    print("Done.")


if __name__ == "__main__":
    main()
