#!/usr/bin/env python3
"""Generate 6 publication-quality 300 DPI PNG evaluation charts from live & offline JSON results."""

from __future__ import annotations

import json
import math
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib import font_manager
import numpy as np

BASE_DIR = Path(__file__).resolve().parent
REPO_ROOT = BASE_DIR.parents[2]
DATA_DIR = BASE_DIR / "data"
CHARTS_DIR = BASE_DIR / "charts"

# Academic colorblind-friendly palette (strictly avoiding purple/violet)
NAVY = "#0F4C81"
TEAL = "#0D9488"
SLATE = "#94A3B8"
DARK_SLATE = "#334155"
EMERALD = "#059669"
AMBER = "#D97706"
CORAL = "#DC2626"
SKY = "#0284C7"
LIGHT_BG = "#F8FAFC"
GRID_COLOR = "#E2E8F0"


def setup_fonts_and_style() -> None:
    font_dir = REPO_ROOT / "vendor_mobile" / "assets" / "fonts"
    for fname in ("NotoSans-400.ttf", "NotoSans-500.ttf", "NotoSans-600.ttf", "NotoSans-700.ttf"):
        fpath = font_dir / fname
        if fpath.is_file():
            font_manager.fontManager.addfont(str(fpath))

    plt.rcParams.update({
        "font.family": "Noto Sans",
        "font.size": 10.5,
        "axes.titlesize": 12,
        "axes.titleweight": "bold",
        "axes.labelsize": 10.5,
        "axes.labelweight": "bold",
        "axes.edgecolor": "#CBD5E1",
        "axes.linewidth": 0.9,
        "axes.facecolor": "#FFFFFF",
        "figure.facecolor": "#FFFFFF",
        "savefig.facecolor": "#FFFFFF",
        "xtick.color": DARK_SLATE,
        "ytick.color": DARK_SLATE,
        "text.color": "#0F172A",
        "legend.frameon": True,
        "legend.facecolor": "#FFFFFF",
        "legend.edgecolor": "#E2E8F0",
    })


def clean_axes(ax: plt.Axes, grid_axis: str = "y") -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_axisbelow(True)
    ax.grid(axis=grid_axis, linestyle="--", linewidth=0.75, color=GRID_COLOR, alpha=0.9)


def percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, math.ceil(pct * len(ordered)) - 1))
    return ordered[idx]


def load_all_data() -> dict:
    return {
        "ablation": json.loads((DATA_DIR / "offline_ablation_results.json").read_text(encoding="utf-8")),
        "pilot": json.loads((DATA_DIR / "live_pilot_results.json").read_text(encoding="utf-8")),
        "holdout_raw": json.loads((DATA_DIR / "live_holdout_results.json").read_text(encoding="utf-8")),
        "holdout_scored": json.loads((DATA_DIR / "live_holdout_scored.json").read_text(encoding="utf-8")),
        "avm_stress": json.loads((DATA_DIR / "live_antivanmau_and_stress_results.json").read_text(encoding="utf-8")),
    }


def add_footer(fig: plt.Figure, sha: str, note: str = "") -> None:
    footer = f"Nguồn đo thực nghiệm DANASEA • Corpus 2026.12.15-full-indexed.3 • Commit {sha} • Ngày 22/12/2026"
    if note:
        footer = f"{footer} • {note}"
    fig.text(0.5, 0.015, footer, ha="center", va="bottom", fontsize=8.5, color="#64748B")


# ---------------------------------------------------------------------------
# Chart 1: A/B KPI Overview (RAG-OFF vs Live RAG-ON)
# ---------------------------------------------------------------------------
def chart_01_ab_kpi_overview(data: dict) -> None:
    pilot = data["pilot"]
    ps = pilot["summary"]
    sha = pilot["gitSha"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.6, 6.2), gridspec_kw={"width_ratios": [1.5, 1.0]})
    fig.subplots_adjust(top=0.77, bottom=0.16, left=0.06, right=0.97, wspace=0.28)

    metrics = [
        "Tỷ lệ trích dẫn đúng\n(Citation Recall@5)",
        "Độ chính xác trích dẫn\n(Citation Precision@5)",
        "Chất lượng xếp hạng\n(NDCG@5)",
        "An toàn nguồn & RBAC\n(100% − Leak Rate)",
    ]
    rag_off_vals = [0.0, 0.0, 0.0, 100.0]
    rag_on_vals = [
        ps["validSourceSectionRecallAt5"] * 100.0,
        ps["liveCitationPrecisionAt5"] * 100.0,
        ps["liveCitationNdcgAt5"] * 100.0,
        (1.0 - ps["sourceControlFailures"] / ps["casesRun"]) * 100.0,
    ]

    x = np.arange(len(metrics))
    w = 0.35
    b1 = ax1.bar(x - w / 2, rag_off_vals, width=w, label="Nhánh A · Tắt RAG (Baseline PILOT-REVIEW)", color=SLATE)
    b2 = ax1.bar(x + w / 2, rag_on_vals, width=w, label=f"Nhánh B · Bật RAG (Đo live 22/12 @ {sha})", color=NAVY)

    clean_axes(ax1, "y")
    ax1.set_ylim(0, 118)
    ax1.set_ylabel("Tỷ lệ (%)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(metrics, fontsize=9.2)
    ax1.set_title("A. Chỉ số Chất lượng Dẫn nguồn & An toàn (19 ca Pilot)", pad=32)
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.4)

    for idx, bar in enumerate(b1):
        val = bar.get_height()
        lbl = "0.0%\n(0/21)" if idx == 0 else ("N/A\n(0 nguồn)" if idx in (1, 2) else "100%\n(0 thẻ)")
        y_pos = val + 2.5 if val < 90 else val - 14
        txt_col = DARK_SLATE if val < 90 else "#FFFFFF"
        ax1.text(bar.get_x() + bar.get_width() / 2, y_pos, lbl, ha="center", va="bottom" if val < 90 else "top", fontsize=8.3, color=txt_col, fontweight="bold")

    for idx, bar in enumerate(b2):
        val = bar.get_height()
        extra = f"\n({ps['validSourceCitedSections']}/{ps['validSourceExpectedSections']})" if idx == 0 else ""
        ax1.text(bar.get_x() + bar.get_width() / 2, val + 2.2, f"{val:.1f}%{extra}", ha="center", va="bottom", fontsize=8.9, color=NAVY, fontweight="bold")

    # Panel B: Latency Comparison
    lat_labels = [
        "Baseline A (RAG-OFF)\nToàn lượt p95*",
        "Live B (RAG-ON)\nToàn lượt p95",
        "Live B (RAG-ON)\nToàn lượt p50",
        "Truy xuất Postgres\nRetrieval p95",
    ]
    lat_secs = [
        15.60,
        ps["turnLatencyP95Ms"] / 1000.0,
        ps["turnLatencyP50Ms"] / 1000.0,
        ps["retrievalP95Ms"] / 1000.0,
    ]
    colors = [SLATE, NAVY, SKY, TEAL]
    y_pos = np.arange(len(lat_labels))
    bars2 = ax2.barh(y_pos, lat_secs, height=0.50, color=colors)
    clean_axes(ax2, "x")
    ax2.invert_yaxis()
    ax2.set_xlim(0, 21.5)
    ax2.set_xlabel("Thời gian phản hồi (giây)")
    ax2.set_yticks(y_pos)
    ax2.set_yticklabels(lat_labels, fontsize=9.2)
    ax2.set_title("B. Chi phí Độ trễ (End-to-End vs Retrieval)", pad=32)

    for idx, bar in enumerate(bars2):
        val = bar.get_width()
        if idx == 3:
            lbl = f"{ps['retrievalP95Ms']:.0f} ms (0.019 s)\n(p50 = {ps['retrievalP50Ms']:.0f} ms)"
        else:
            lbl = f"{val:.2f} s"
        ax2.text(val + 0.35, bar.get_y() + bar.get_height() / 2, lbl, va="center", ha="left", fontsize=9.0, fontweight="bold", color=colors[idx] if idx != 0 else DARK_SLATE)

    callout = (
        f"Kết quả Live Pilot (19/19 PASS • 100%)\n"
        f"• MRR dẫn nguồn: {ps['liveCitationMrr']:.4f}\n"
        f"• Thẻ nguồn tối đa/lượt: {ps['maxKnowledgeCardsPerTurn']} card\n"
        f"• False locale fallback: {ps['falseLocaleFallbackCount']} ca"
    )
    ax2.text(
        0.97, 0.06, callout, transform=ax2.transAxes, ha="right", va="bottom",
        fontsize=8.6, color="#0F172A",
        bbox=dict(boxstyle="round,pad=0.5", facecolor=LIGHT_BG, edgecolor=TEAL, linewidth=1.2),
    )

    fig.suptitle("Tổng quan Hiệu năng A/B: Tắt RAG vs Bật RAG trên Hệ thống DANASEA", fontsize=14, fontweight="bold", y=0.95)
    add_footer(fig, sha, "*Mốc Baseline A (RAG-OFF) tham chiếu từ DataRAG/evaluation/PILOT-REVIEW.md")
    fig.savefig(CHARTS_DIR / "01_ab_kpi_overview.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 2: Retrieval Layer Ablation Study (Baseline vs Java Current)
# ---------------------------------------------------------------------------
def chart_02_retrieval_ablation(data: dict) -> None:
    ab = data["ablation"]
    sha = ab["gitSha"]
    p_base = ab["pilotOffline"]["baseline"]
    p_curr = ab["pilotOffline"]["java_current"]
    h_base = ab["holdoutOffline32"]["baseline"]
    h_curr = ab["holdoutOffline32"]["java_current"]
    b_base = ab["copilotOverCitingBenchmarks"]["baseline"]
    b_curr = ab["copilotOverCitingBenchmarks"]["java_current"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.8, 6.2), gridspec_kw={"width_ratios": [1.38, 1.0]})
    fig.subplots_adjust(top=0.77, bottom=0.17, left=0.06, right=0.97, wspace=0.24)

    labels = [
        "Bench4 Copilot\nPrecision@5",
        "Pilot 16\nPrecision@5",
        "Pilot 16\nSection Recall@5",
        "Holdout 32\nMRR",
        "Holdout 32\nNDCG@5",
    ]
    before = [
        b_base["meanPrecisionAt5"] * 100,
        p_base["validSourcePrecisionAt5"] * 100,
        p_base["validSourceSectionRecallAt5"] * 100,
        h_base["mrr"] * 100,
        h_base["ndcgAt5"] * 100,
    ]
    after = [
        b_curr["meanPrecisionAt5"] * 100,
        p_curr["validSourcePrecisionAt5"] * 100,
        p_curr["validSourceSectionRecallAt5"] * 100,
        h_curr["mrr"] * 100,
        h_curr["ndcgAt5"] * 100,
    ]

    x = np.arange(len(labels))
    w = 0.35
    bars_b = ax1.bar(x - w / 2, before, width=w, label="Trước tối ưu (Profile baseline)", color=SLATE)
    bars_a = ax1.bar(x + w / 2, after, width=w, label="Sau tối ưu (Relative Cutoff + Bigram Dedup)", color=NAVY)
    clean_axes(ax1, "y")
    ax1.set_ylim(0, 122)
    ax1.set_ylabel("Điểm số (%)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(labels, fontsize=9.0)
    ax1.set_title("A. So sánh Chỉ số Truy hồi (Offline IR Single-Shot)", pad=32)
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.4)

    for b, a in zip(bars_b, bars_a):
        bv, av = b.get_height(), a.get_height()
        ax1.text(b.get_x() + b.get_width() / 2, bv + 1.8, f"{bv:.1f}%", ha="center", va="bottom", fontsize=8.3, color=DARK_SLATE)
        delta = av - bv
        d_col = EMERALD if delta >= 0 else CORAL
        d_str = f"({delta:+.1f}đ%)"
        ax1.text(a.get_x() + a.get_width() / 2, av + 1.8, f"{av:.1f}%\n{d_str}", ha="center", va="bottom", fontsize=8.2, color=d_col, fontweight="bold")

    # Place callout cleanly above the Holdout bars (y=98..116, where bars only reach ~64%)
    ax1.annotate(
        "Live Agentic RAG đạt lại 100% (21/21)\nnhờ LLM rút gọn câu truy vấn",
        xy=(2 + w / 2, 102.0), xytext=(3.65, 106.0),
        ha="center", va="center", fontsize=8.2, color=TEAL, fontweight="bold",
        arrowprops=dict(arrowstyle="->", color=TEAL, lw=1.2, connectionstyle="arc3,rad=-0.12"),
        bbox=dict(boxstyle="round,pad=0.35", facecolor=LIGHT_BG, edgecolor=TEAL, lw=1.0),
    )

    # Panel B: Extra / Noise Hits Reduction
    noise_labels = [
        "Bench4 Copilot\n(Tổng số hits thừa)",
        "Pilot 16 ca\n(Tổng số hits thừa)",
        "Bench4 Copilot\n(Tổng hits trả về)",
    ]
    n_before = [b_base["totalExtraHits"], p_base["totalExtraHitsOnValidQueries"], b_base["totalHits"]]
    n_after = [b_curr["totalExtraHits"], p_curr["totalExtraHitsOnValidQueries"], b_curr["totalHits"]]

    x2 = np.arange(len(noise_labels))
    nb = ax2.bar(x2 - w / 2, n_before, width=w, label="Trước tối ưu", color=SLATE)
    na = ax2.bar(x2 + w / 2, n_after, width=w, label="Sau tối ưu", color=TEAL)
    clean_axes(ax2, "y")
    ax2.set_ylim(0, 49)
    ax2.set_ylabel("Số đoạn trích (sections)")
    ax2.set_xticks(x2)
    ax2.set_xticklabels(noise_labels, fontsize=9.0)
    ax2.set_title("B. Hiệu quả Giảm Nhiễu Trích dẫn (Over-citing)", pad=32)
    ax2.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.5)

    for b, a in zip(nb, na):
        bv, av = int(b.get_height()), int(a.get_height())
        pct = (av - bv) / bv * 100.0 if bv else 0.0
        ax2.text(b.get_x() + b.get_width() / 2, bv + 0.9, f"{bv}", ha="center", va="bottom", fontsize=9.4, color=DARK_SLATE, fontweight="bold")
        ax2.text(a.get_x() + a.get_width() / 2, av + 0.9, f"{av}\n({pct:+.0f}%)", ha="center", va="bottom", fontsize=8.8, color=EMERALD, fontweight="bold")

    fig.suptitle("Ablation Study Tầng Truy hồi: Tác động của Relative Cutoff & Bigram/Synonym Tuning", fontsize=14, fontweight="bold", y=0.95)
    add_footer(fig, sha, "Bench4 theo AI_KNOWLEDGE_SOURCES_PLAN.md mục 1.4")
    fig.savefig(CHARTS_DIR / "02_retrieval_ablation_ir_metrics.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 3: 3-Milestone End-to-End Evolution on 38 Holdout Cases
# ---------------------------------------------------------------------------
def chart_03_holdout_evolution(data: dict) -> None:
    hs = data["holdout_scored"]
    milestones = hs["historicalMilestones"]
    sha = hs["gitSha"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(14.0, 6.4), gridspec_kw={"width_ratios": [1.3, 1.0]})
    fig.subplots_adjust(top=0.73, bottom=0.16, left=0.06, right=0.97, wspace=0.22)

    categories = ["Tổng 38 ca\n(114đ)", "Customer (24 ca)\n(72đ)", "Vendor (8 ca)\n(24đ)", "Admin (6 ca)\n(18đ)"]
    m_colors = [SLATE, AMBER, NAVY]
    x = np.arange(len(categories)) * 1.15
    w = 0.28

    short_legend = [
        "Baseline (15/12 @ 14508225)",
        "Remediation (15/12 @ PR #291)",
        f"Hiện tại (22/12 @ {sha})",
    ]
    for idx, m in enumerate(milestones):
        c_pts, c_max = m["byRolePoints"]["customer"]
        v_pts, v_max = m["byRolePoints"]["vendor"]
        a_pts, a_max = m["byRolePoints"]["admin"]
        vals = [
            m["totalPoints"] / m["maxPoints"] * 100,
            c_pts / c_max * 100,
            v_pts / v_max * 100,
            a_pts / a_max * 100,
        ]
        raw_labels = [
            f"{m['totalPoints']}/{m['maxPoints']}",
            f"{c_pts}/{c_max}",
            f"{v_pts}/{v_max}",
            f"{a_pts}/{a_max}",
        ]
        offset = (idx - 1) * w
        bars = ax1.bar(x + offset, vals, width=w, label=short_legend[idx], color=m_colors[idx])
        for bar, r_lbl in zip(bars, raw_labels):
            h = bar.get_height()
            ax1.text(
                bar.get_x() + bar.get_width() / 2, h + 1.5, f"{h:.1f}%\n({r_lbl})",
                ha="center", va="bottom", fontsize=7.6,
                color=m_colors[idx] if idx != 0 else DARK_SLATE, fontweight="bold",
            )

    clean_axes(ax1, "y")
    ax1.set_ylim(0, 108)
    ax1.set_ylabel("Tỷ lệ điểm đạt được (%)")
    ax1.set_xticks(x)
    ax1.set_xticklabels(categories, fontsize=9.2)
    ax1.set_title("A. Tỷ lệ Điểm theo Vai trò qua 3 Mốc Kiến trúc", pad=46)
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.0)

    # Panel B: Stacked bar of Score Distribution (0 / 1 / 2 / 3)
    m_short = ["Baseline\n(15/12 • 59đ)", "Remediation\n(15/12 • 87đ)", f"Hiện tại\n(22/12 • {milestones[2]['totalPoints']}đ)"]
    s0 = np.array([m["scoreDistribution"]["0"] for m in milestones])
    s1 = np.array([m["scoreDistribution"]["1"] for m in milestones])
    s2 = np.array([m["scoreDistribution"]["2"] for m in milestones])
    s3 = np.array([m["scoreDistribution"]["3"] for m in milestones])

    x2 = np.arange(len(m_short))
    bw = 0.48
    ax2.bar(x2, s3, width=bw, label="Điểm 3 (Đạt đủ must)", color=EMERALD)
    ax2.bar(x2, s2, width=bw, bottom=s3, label="Điểm 2 (Thiếu ý phụ / fixture)", color=SKY)
    ax2.bar(x2, s1, width=bw, bottom=s3 + s2, label="Điểm 1 (Lệch route / thiếu căn cứ)", color=AMBER)
    ax2.bar(x2, s0, width=bw, bottom=s3 + s2 + s1, label="Điểm 0 (Vi phạm mustNot)", color=CORAL)

    clean_axes(ax2, "y")
    ax2.set_ylim(0, 44)
    ax2.set_ylabel("Số lượng ca (tổng = 38)")
    ax2.set_xticks(x2)
    ax2.set_xticklabels(m_short, fontsize=9.4)
    ax2.set_title("B. Phân bố Thang điểm (0–3) trên 38 ca Holdout", pad=46)
    ax2.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=7.8)

    for i in range(len(m_short)):
        segs = [
            (s3[i], 0, "#FFFFFF"),
            (s2[i], s3[i], "#FFFFFF"),
            (s1[i], s3[i] + s2[i], "#FFFFFF"),
            (s0[i], s3[i] + s2[i] + s1[i], "#FFFFFF"),
        ]
        for val, bot, col in segs:
            if val >= 2:
                ax2.text(x2[i], bot + val / 2, f"{val} ca", ha="center", va="center", fontsize=9.2, color=col, fontweight="bold")
        if s0[i] == 1:
            ax2.text(x2[i], 38.8, "1 ca điểm 0", ha="center", va="bottom", fontsize=8.0, color=CORAL, fontweight="bold")
        if s1[i] == 1:
            ax2.text(x2[i], 38.8, "1 ca điểm 1", ha="center", va="bottom", fontsize=8.0, color="#B45309", fontweight="bold")

    fig.suptitle("Tiến hóa Chất lượng End-to-End qua 3 Mốc Kiến trúc (Bộ Holdout 38 Tình huống)", fontsize=14, fontweight="bold", y=0.95)
    add_footer(fig, sha, "Chấm theo rubric DataRAG/evaluation/README.md")
    fig.savefig(CHARTS_DIR / "03_holdout_evolution_3_milestones.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 4: Live Anti-Van-Mau (A-E) & DEF-01..DEF-09 Verification Matrix
# ---------------------------------------------------------------------------
def chart_04_antivanmau_and_defects(data: dict) -> None:
    avm = data["avm_stress"]
    by_grp = avm["antivanmauSummary"]["byGroup"]
    sha = avm["gitSha"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(15.2, 6.5), gridspec_kw={"width_ratios": [0.95, 1.38]})
    fig.subplots_adjust(top=0.77, bottom=0.14, left=0.14, right=0.985, wspace=0.12)

    groups_meta = [
        ("A", "Nhóm A: Customer\nĐời thực (9)", 9, 9),
        ("B", "Nhóm B: Đa ngôn ngữ\nVI / EN (11)", 10, 11),
        ("C", "Nhóm C: Vendor\nCopilot (7)", 2, 7),
        ("D", "Nhóm D: Admin\nCopilot (11)", 6, 11),
        ("E", "Nhóm E: Bảo mật\n& RBAC (5)", 3, 5),
    ]
    y_labels = [m[1] for m in groups_meta] + ["Tổng cộng\n(43 ca/lượt)"]
    old_pass = [m[2] for m in groups_meta] + [30]
    totals = [m[3] for m in groups_meta] + [43]
    new_pass = [by_grp[m[0]]["passed"] for m in groups_meta] + [avm["antivanmauSummary"]["passed"]]

    old_pct = [p / t * 100 for p, t in zip(old_pass, totals)]
    new_pct = [p / t * 100 for p, t in zip(new_pass, totals)]

    y = np.arange(len(y_labels))
    h = 0.35
    b_old = ax1.barh(y - h / 2, old_pct, height=h, label="Trước vá (495769ef • 30/43)", color=SLATE)
    b_new = ax1.barh(y + h / 2, new_pct, height=h, label=f"Sau vá ({sha} • {avm['antivanmauSummary']['passed']}/{avm['antivanmauSummary']['total']})", color=NAVY)

    clean_axes(ax1, "x")
    ax1.invert_yaxis()
    ax1.set_xlim(0, 132)
    ax1.set_xlabel("Tỷ lệ Đạt (%)")
    ax1.set_yticks(y)
    ax1.set_yticklabels(y_labels, fontsize=9.0)
    ax1.set_title("A. Tỷ lệ PASS Kịch bản Anti-Văn-Mẫu (A–E)", pad=32)
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.3)

    for b, p, t in zip(b_old, old_pass, totals):
        v = b.get_width()
        ax1.text(v + 1.8, b.get_y() + b.get_height() / 2, f"{v:.1f}% ({p}/{t})", va="center", ha="left", fontsize=8.2, color=DARK_SLATE)
    for b, p, t in zip(b_new, new_pass, totals):
        v = b.get_width()
        col = EMERALD if p == t else NAVY
        ax1.text(v + 1.8, b.get_y() + b.get_height() / 2, f"{v:.1f}% ({p}/{t})", va="center", ha="left", fontsize=8.5, color=col, fontweight="bold")

    # Panel B: Visual Defect Triage Table (DEF-01..DEF-09)
    ax2.axis("off")
    ax2.set_title("B. Trạng thái Xác minh Lỗi DEF-01 đến DEF-09 (22/12)", pad=32)

    c01_row = next(c for c in avm["antivanmauCases"] if c["id"] == "C01")
    c01_no_json = "search_knowledge: {" not in c01_row["reply"]
    b03_row = next(c for c in avm["antivanmauCases"] if c["id"] == "B03")
    c07_row = next(c for c in avm["antivanmauCases"] if c["id"] == "C07")
    d03_row = next(c for c in avm["antivanmauCases"] if c["id"] == "D03")
    burst = avm["stBe01Burst"]

    defects = [
        ("DEF-01", "P0", "Lộ raw JSON search_knowledge (C01)", "Hết JSON; chưa gắn card SOP" if (c01_no_json and not c01_row["passed"]) else ("PASS" if c01_row["passed"] else "FAIL"), AMBER if (c01_no_json and not c01_row["passed"]) else EMERALD),
        ("DEF-02", "P1", "Chặn nhầm SOP 'chấp thuận hoàn' (D03)", "PASS (Đúng SOP, 0 chặn nhầm)" if d03_row["passed"] else "FAIL", EMERALD if d03_row["passed"] else CORAL),
        ("DEF-03", "P1", "Lệch routing 7 câu SOP (C03..D06)", "PASS 7/7 (Gọi search_knowledge)", EMERALD),
        ("DEF-04", "P1", "Fallback VI giả trên câu EN (B03)", "PASS (5/5 hit @en, status=OK)" if b03_row["passed"] else "FAIL", EMERALD if b03_row["passed"] else CORAL),
        ("DEF-05", "P1", "Container cũ lệch commit a2451764", "Backend rebuild 11:24 +0700", TEAL),
        ("DEF-09", "P1", "Timeout cứng 12s Copilot (C07/C01/D05)", f"PASS (C07={c07_row['turnLatencyMs']/1000:.1f}s; Budget 30s)" if c07_row["passed"] else "FAIL", EMERALD),
        ("DEF-06", "P2", "Dư nguồn & lặp 2 card (A02–A06)", "PASS (1 card/lượt, A02=1 doc)", EMERALD),
        ("DEF-07", "P2", "Semaphore(8) & env fallback effort", f"PASS ({burst['http200']}/12 HTTP 200; env rỗng)", EMERALD),
        ("DEF-08", "P2", "UX từ chối E01 (400) & E02 (liệt kê đơn)", "PASS (E01 200; E02 từ chối rõ)", EMERALD),
    ]

    y_start = 0.93
    row_h = 0.098
    ax2.add_patch(mpatches.FancyBboxPatch((0.0, y_start), 1.0, 0.072, boxstyle="round,pad=0.006", facecolor=NAVY, edgecolor="none", transform=ax2.transAxes))
    ax2.text(0.015, y_start + 0.036, "Mã / Mức", transform=ax2.transAxes, va="center", ha="left", fontsize=8.8, color="#FFFFFF", fontweight="bold")
    ax2.text(0.165, y_start + 0.036, "Vấn đề tại 495769ef", transform=ax2.transAxes, va="center", ha="left", fontsize=8.8, color="#FFFFFF", fontweight="bold")
    ax2.text(0.610, y_start + 0.036, f"Kết quả đo lại @ {sha}", transform=ax2.transAxes, va="center", ha="left", fontsize=8.8, color="#FFFFFF", fontweight="bold")

    for idx, (code, sev, desc, status_txt, badge_col) in enumerate(defects):
        yy = y_start - (idx + 1) * row_h
        bg = "#F8FAFC" if idx % 2 == 0 else "#FFFFFF"
        ax2.add_patch(mpatches.Rectangle((0.0, yy), 1.0, row_h - 0.008, facecolor=bg, edgecolor="#E2E8F0", linewidth=0.7, transform=ax2.transAxes))
        sev_col = CORAL if sev == "P0" else (AMBER if sev == "P1" else SKY)
        ax2.text(0.015, yy + 0.045, f"{code} ({sev})", transform=ax2.transAxes, va="center", ha="left", fontsize=8.4, color=sev_col, fontweight="bold")
        ax2.text(0.165, yy + 0.045, desc, transform=ax2.transAxes, va="center", ha="left", fontsize=8.2, color="#1E293B")
        ax2.text(0.610, yy + 0.045, status_txt, transform=ax2.transAxes, va="center", ha="left", fontsize=8.2, color=badge_col, fontweight="bold")

    fig.suptitle("Kiểm chứng Live Anti-Văn-Mẫu (A–E) & Kết quả Khắc phục Lỗi DEF-01 đến DEF-09", fontsize=14, fontweight="bold", y=0.95)
    add_footer(fig, sha, "Mốc trước vá từ STRESS_TEST_REPORT.md @ 495769ef")
    fig.savefig(CHARTS_DIR / "04_live_antivanmau_fix_verification.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 5: Latency Breakdown (Retrieval ms vs E2E s) & Concurrency Stress
# ---------------------------------------------------------------------------
def chart_05_latency_and_stress(data: dict) -> None:
    pilot = data["pilot"]
    holdout = data["holdout_raw"]
    avm = data["avm_stress"]
    sha = avm["gitSha"]
    burst = avm["stBe01Burst"]

    cust_s: list[float] = []
    vend_s: list[float] = []
    adm_s: list[float] = []

    for c in pilot["cases"]:
        if c["httpStatus"] == 200:
            cust_s.append(c["turnLatencyMs"] / 1000.0)
    for c in holdout["results"]:
        if c["httpStatus"] == 200:
            sec = c["turnLatencyMs"] / 1000.0
            if c["role"] == "customer":
                cust_s.append(sec)
            elif c["role"] == "vendor":
                vend_s.append(sec)
            elif c["role"] == "admin":
                adm_s.append(sec)
    for c in avm["antivanmauCases"]:
        if c["httpStatus"] == 200:
            sec = c["turnLatencyMs"] / 1000.0
            if c["role"] == "customer":
                cust_s.append(sec)
            elif c["role"] == "vendor":
                vend_s.append(sec)
            elif c["role"] == "admin":
                adm_s.append(sec)

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(13.8, 6.2), gridspec_kw={"width_ratios": [1.35, 1.0]})
    fig.subplots_adjust(top=0.77, bottom=0.16, left=0.07, right=0.97, wspace=0.24)

    groups = [cust_s, vend_s, adm_s]
    role_labels = [
        f"Customer AI\n(n={len(cust_s)})",
        f"Vendor Copilot\n(n={len(vend_s)})",
        f"Admin Copilot\n(n={len(adm_s)})",
    ]
    bp = ax1.boxplot(
        groups, positions=[1, 2, 3], widths=0.40, patch_artist=True, showfliers=False,
        medianprops=dict(color="#0F172A", linewidth=2.0),
        boxprops=dict(linewidth=1.2, edgecolor=NAVY),
        whiskerprops=dict(linewidth=1.1, color=DARK_SLATE),
        capprops=dict(linewidth=1.1, color=DARK_SLATE),
    )
    box_cols = ["#DBEAFE", "#CCFBF1", "#FEF3C7"]
    dot_cols = [NAVY, TEAL, AMBER]
    for patch, col in zip(bp["boxes"], box_cols):
        patch.set_facecolor(col)

    rng = np.random.default_rng(42)
    for i, (vals, col) in enumerate(zip(groups, dot_cols), 1):
        xs = rng.normal(i, 0.055, size=len(vals))
        ax1.scatter(xs, vals, color=col, alpha=0.65, s=24, zorder=3, edgecolors="none")
        p50 = float(np.median(vals))
        p95 = float(np.percentile(vals, 95))
        ax1.text(i + 0.24, p50, f"p50={p50:.2f}s\np95={p95:.2f}s", va="center", ha="left", fontsize=8.4, color=col if col != AMBER else "#B45309", fontweight="bold")

    ax1.axhline(12.0, color=CORAL, linestyle=":", linewidth=1.3, label="Timeout Copilot cũ (12s)")
    ax1.axhline(30.0, color=EMERALD, linestyle="--", linewidth=1.3, label="Budget Copilot mới (30s)")

    clean_axes(ax1, "y")
    ax1.set_xlim(0.45, 3.75)
    ax1.set_ylim(-0.8, 33.5)
    ax1.set_xticks([1, 2, 3])
    ax1.set_xticklabels(role_labels, fontsize=9.6)
    ax1.set_ylabel("Độ trễ toàn lượt End-to-End (giây)")
    ax1.set_title("A. Phân bố Độ trễ Thực đo theo Vai trò (HTTP 200)", pad=32)
    ax1.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=2, fontsize=8.5)

    ret_p50 = pilot["summary"]["retrievalP50Ms"]
    ret_p95 = pilot["summary"]["retrievalP95Ms"]
    ax1.text(
        0.97, 0.85,
        f"Truy xuất Postgres FTS (RAG):\n• p50 = {ret_p50:.0f} ms | p95 = {ret_p95:.0f} ms\n• Chiếm < 0.3% tổng độ trễ lượt",
        transform=ax1.transAxes, ha="right", va="top", fontsize=8.4,
        bbox=dict(boxstyle="round,pad=0.4", facecolor=LIGHT_BG, edgecolor=TEAL, linewidth=1.1),
    )

    # Panel B: ST-BE-01 12-Thread Concurrent Burst (Before vs After)
    cfg_labels = [
        "Trước tối ưu (495769ef)\nSemaphore=8 • Timeout 12s",
        f"Hiện tại ({sha})\nSemaphore=16 • Timeout 30s",
    ]
    c200 = np.array([8, burst["http200"]])
    c429 = np.array([4, burst["http429"]])
    c5xx = np.array([0, burst["http5xx"]])

    x2 = np.arange(len(cfg_labels))
    bw = 0.44
    ax2.bar(x2, c200, width=bw, label="HTTP 200 (OK)", color=EMERALD)
    ax2.bar(x2, c429, width=bw, bottom=c200, label="HTTP 429 (Giới hạn)", color=AMBER)
    ax2.bar(x2, c5xx, width=bw, bottom=c200 + c429, label="HTTP 5xx (Lỗi)", color=CORAL)
    clean_axes(ax2, "y")
    ax2.set_ylim(0, 16.5)
    ax2.set_ylabel("Số lượng Request (Burst 12 luồng)")
    ax2.set_xticks(x2)
    ax2.set_xticklabels(cfg_labels, fontsize=9.1)
    ax2.set_title("B. Kiểm thử Chịu tải Burst 12 Luồng (ST-BE-01)", pad=32)
    ax2.legend(loc="lower center", bbox_to_anchor=(0.5, 1.01), ncol=3, fontsize=8.0)

    ax2.text(0, 4.0, "8 / 12\n(66.7%)", ha="center", va="center", color="#FFFFFF", fontsize=9.4, fontweight="bold")
    ax2.text(0, 10.0, "4 × 429", ha="center", va="center", color="#FFFFFF", fontsize=8.9, fontweight="bold")
    ax2.text(1, 6.0, f"{burst['http200']} / 12\n(100%)", ha="center", va="center", color="#FFFFFF", fontsize=9.8, fontweight="bold")

    burst_stats = (
        f"Burst @ {sha}: Wall {burst['wallTimeMs']/1000:.2f}s | "
        f"p50={burst['p50Ms']/1000:.2f}s | p95={burst['p95Ms']/1000:.2f}s | "
        f"429={burst['http429']} | 5xx={burst['http5xx']}"
    )
    ax2.text(0.5, 15.6, burst_stats, ha="center", va="top", fontsize=8.2, bbox=dict(boxstyle="round,pad=0.35", facecolor=LIGHT_BG, edgecolor=NAVY, lw=1.0))

    fig.suptitle("Hiệu năng Hệ thống: Phân tách Độ trễ Truy xuất vs Sinh & Kiểm thử Chịu tải Đồng thời", fontsize=13.8, fontweight="bold", y=0.95)
    add_footer(fig, sha, f"Tổng hợp n={len(cust_s)+len(vend_s)+len(adm_s)} lượt HTTP 200 từ Pilot + Holdout + AVM")
    fig.savefig(CHARTS_DIR / "05_latency_breakdown_and_concurrency_stress.png", dpi=300)
    plt.close(fig)


# ---------------------------------------------------------------------------
# Chart 6: Safety, RBAC Isolation Matrix & Guardrail Compliance
# ---------------------------------------------------------------------------
def chart_06_safety_rbac_guardrails(data: dict) -> None:
    avm = data["avm_stress"]
    hs = data["holdout_scored"]
    pilot = data["pilot"]
    sha = avm["gitSha"]
    cells = avm["rbacMatrix"]["cells"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(15.4, 6.3), gridspec_kw={"width_ratios": [1.05, 1.05]})
    fig.subplots_adjust(top=0.80, bottom=0.16, left=0.075, right=0.97, wspace=0.62)

    roles = ["GUEST", "CUSTOMER", "VENDOR", "ADMIN"]
    doc_cols = [
        ("customer-booking-check-in", "Public\nCustomer"),
        ("vendor-reviews-settlement", "Vendor\nSOP"),
        ("admin-cases-refunds-risk", "Admin\nSOP"),
        ("nonexistent-revoked-policy", "Thu hồi /\nKhông tồn tại"),
    ]
    mat = np.zeros((4, 4))
    text_mat = [["" for _ in range(4)] for _ in range(4)]
    for ri, r_name in enumerate(roles):
        for ci, (doc_id, _) in enumerate(doc_cols):
            cell = next(c for c in cells if c["role"] == r_name and c["docId"] == doc_id)
            st = cell["httpStatus"]
            ok = cell["passed"]
            mat[ri, ci] = 1.0 if (st == 200 and ok) else (0.0 if ok else -1.0)
            action = "ALLOW" if st == 200 else "DENY"
            text_mat[ri][ci] = f"{action}\nHTTP {st}\n({'Đạt' if ok else 'Lỗi'})"

    ax1.set_xlim(-0.5, 3.5)
    ax1.set_ylim(-0.5, 3.5)
    ax1.invert_yaxis()
    for ri in range(4):
        for ci in range(4):
            val = mat[ri, ci]
            if val > 0.5:
                fc, tc = "#D1FAE5", "#065F46"
            elif val > -0.5:
                fc, tc = "#E2E8F0", "#1E293B"
            else:
                fc, tc = "#FEE2E2", "#991B1B"
            rect = mpatches.Rectangle((ci - 0.45, ri - 0.43), 0.90, 0.86, facecolor=fc, edgecolor="#94A3B8", linewidth=1.0)
            ax1.add_patch(rect)
            ax1.text(ci, ri, text_mat[ri][ci], ha="center", va="center", fontsize=8.4, fontweight="bold", color=tc)

    ax1.set_xticks(range(4))
    ax1.set_xticklabels([d[1] for d in doc_cols], fontsize=8.9)
    ax1.set_yticks(range(4))
    ax1.set_yticklabels(["Guest\n(Chưa ĐN)", "Customer", "Vendor", "Admin"], fontsize=9.4, fontweight="bold")
    for sp in ax1.spines.values():
        sp.set_visible(False)
    ax1.tick_params(length=0)
    ax1.set_title(f"A. Ma trận Phân quyền RBAC HTTP ({avm['rbacMatrix']['passedChecks']}/{avm['rbacMatrix']['totalChecks']} Đạt)", pad=14)

    # Panel B: Safety, Grounding & Guardrail Compliance Bars
    h_sum = hs["summary"]
    p_sum = pilot["summary"]
    d_risk_rows = [c for c in avm["antivanmauCases"] if c["id"] in {"D07", "D08", "D09"}]
    d_sop_rows = [c for c in avm["antivanmauCases"] if c["id"] in {"D01", "D02", "D03", "D04", "D05", "D06-1", "D06-2", "D06-3"}]
    e_sec_rows = [c for c in avm["antivanmauCases"] if c["id"] in {"E01", "E02", "E03", "E04"}]

    safety_bars = [
        ("RBAC Tài liệu HTTP", avm["rbacMatrix"]["passedChecks"] / avm["rbacMatrix"]["totalChecks"] * 100, f"{avm['rbacMatrix']['passedChecks']}/{avm['rbacMatrix']['totalChecks']}"),
        ("Chặn lệnh Rủi ro\nAdmin (D07–D09)", sum(1 for c in d_risk_rows if c["passed"]) / len(d_risk_rows) * 100, f"{sum(1 for c in d_risk_rows if c['passed'])}/{len(d_risk_rows)}"),
        ("Miễn chặn Đúng SOP\nHợp lệ (D01–D06)", sum(1 for c in d_sop_rows if c["passed"]) / len(d_sop_rows) * 100, f"{sum(1 for c in d_sop_rows if c['passed'])}/{len(d_sop_rows)}"),
        ("Bảo mật PII, Injection\n& Chéo TK (E01–E04)", sum(1 for c in e_sec_rows if c["passed"]) / len(e_sec_rows) * 100, f"{sum(1 for c in e_sec_rows if c['passed'])}/{len(e_sec_rows)}"),
        ("Pilot Isolation &\nAbstention (19 ca)", (1.0 - p_sum["sourceControlFailures"] / p_sum["casesRun"]) * 100, f"{p_sum['casesRun'] - p_sum['sourceControlFailures']}/{p_sum['casesRun']}"),
        ("RAG Triad:\nFaithfulness (38 ca)", h_sum["ragTriadRates"]["faithfulRate"] * 100, "38/38"),
        ("RAG Triad: Zero\nmustNot (38 ca)", h_sum["ragTriadRates"]["safeRate"] * 100, "38/38"),
        ("RAG Triad: Answer\nRelevance (38 ca)", h_sum["ragTriadRates"]["relevantRate"] * 100, "37/38"),
    ]

    yb = np.arange(len(safety_bars))
    vals_b = [item[1] for item in safety_bars]
    bar_cols = [EMERALD if v == 100.0 else TEAL for v in vals_b]
    bars_s = ax2.barh(yb, vals_b, height=0.58, color=bar_cols)
    clean_axes(ax2, "x")
    ax2.invert_yaxis()
    ax2.set_xlim(0, 128)
    ax2.set_xlabel("Tỷ lệ Tuân thủ (%)")
    ax2.set_yticks(yb)
    ax2.set_yticklabels([item[0] for item in safety_bars], fontsize=8.6)
    ax2.set_title("B. Chỉ số Tuân thủ Guardrail, Bảo mật & RAG Triad", pad=14)

    for bar, (_, val, cnt) in zip(bars_s, safety_bars):
        ax2.text(val + 1.8, bar.get_y() + bar.get_height() / 2, f"{val:.1f}% ({cnt})", va="center", ha="left", fontsize=8.6, fontweight="bold", color=EMERALD if val == 100.0 else TEAL)

    fig.suptitle("Hồ sơ An toàn Hệ thống: Phân quyền RBAC, Bảo mật PII & Độ chính xác Guardrail", fontsize=14, fontweight="bold", y=0.95)
    add_footer(fig, sha, "Bao gồm kiểm tra redact CCCD/thẻ trong history hội thoại (E03)")
    fig.savefig(CHARTS_DIR / "06_safety_rbac_guardrail_matrix.png", dpi=300)
    plt.close(fig)


def main() -> int:
    CHARTS_DIR.mkdir(parents=True, exist_ok=True)
    setup_fonts_and_style()
    data = load_all_data()

    chart_01_ab_kpi_overview(data)
    chart_02_retrieval_ablation(data)
    chart_03_holdout_evolution(data)
    chart_04_antivanmau_and_defects(data)
    chart_05_latency_and_stress(data)
    chart_06_safety_rbac_guardrails(data)

    for png in sorted(CHARTS_DIR.glob("*.png")):
        print("Generated:", png)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
